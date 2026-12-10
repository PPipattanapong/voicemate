// เสียงคุณภาพสูงจากคลาวด์: Azure (ฟรี 500,000 ตัวอักษร/เดือน), ElevenLabs (อารมณ์สุด), Gemini TTS
import { fromB64 } from './crypto.js?v=202612102305';

const GEMINI = 'https://generativelanguage.googleapis.com/v1beta';
const ELEVEN = 'https://api.elevenlabs.io/v1';

export const MOODS = ['happy', 'shy', 'teasing', 'love', 'sad', 'angry', 'surprised', 'excited', 'calm', 'sleepy', 'whisper'];

export const ENGINES = {
  browser: 'เสียงเบราว์เซอร์ (ฟรี ไม่ต้องสมัคร)',
  azure: 'Azure Neural (ฟรี 500,000 ตัวอักษร/เดือน แนะนำ)',
  eleven: 'ElevenLabs (อารมณ์สมจริงที่สุด ฟรี ~10 นาที/เดือน)',
  gemini: 'Gemini TTS (ฟรีแค่ ~10 ครั้ง/วัน)',
};

export const AZURE_REGIONS = ['southeastasia', 'eastasia', 'japaneast', 'koreacentral', 'centralindia', 'australiaeast', 'eastus', 'westus2', 'westeurope'];

export class TTSError extends Error {
  constructor(message, kind) { super(message); this.name = 'TTSError'; this.kind = kind; }
}

async function fail(res, who) {
  let detail = '';
  try { detail = (await res.text()).slice(0, 300); } catch { /* ignore */ }
  const kind = res.status === 401 || res.status === 403 ? 'key' : res.status === 429 ? 'quota' : 'other';
  const msg = kind === 'key' ? `${who}: key ไม่ถูกต้องหรือไม่มีสิทธิ์`
    : kind === 'quota' ? `${who}: ใช้เกินโควตาฟรีแล้ว`
      : `${who}: ${res.status} ${detail}`;
  return new TTSError(msg, kind);
}

const xml = s => s.replace(/[<>&'"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));

function hashStr(str) {
  let h = 2166136261;
  for (const ch of String(str || '')) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  return Math.abs(h);
}

/* ======================= Azure ======================= */

// รูปแบบอารมณ์ของ Azure (ใช้ได้กับเสียงอังกฤษที่รองรับ เช่น Jenny / Aria / Sara)
const AZURE_STYLE = {
  happy: 'cheerful', excited: 'excited', love: 'affectionate', shy: 'gentle', teasing: 'friendly',
  sad: 'sad', angry: 'angry', surprised: 'excited', calm: 'friendly', sleepy: 'whispering', whisper: 'whispering',
};
// ปรับจังหวะ/ระดับเสียงตามอารมณ์ (ใช้กับทุกเสียง รวมถึงเสียงไทย)
export const MOOD_PROSODY = {
  happy: [6, 4], excited: [12, 8], shy: [-4, 3], teasing: [3, 3], love: [-6, 2], sad: [-10, -4],
  angry: [6, -2], surprised: [8, 10], calm: [-4, 0], sleepy: [-15, -5], whisper: [-8, 0],
};

export async function azureVoices({ key, region }) {
  const res = await fetch(`https://${region}.tts.speech.microsoft.com/cognitiveservices/voices/list`, {
    headers: { 'Ocp-Apim-Subscription-Key': key },
  });
  if (!res.ok) throw await fail(res, 'Azure');
  const list = await res.json();
  return list
    .filter(v => v.Gender === 'Female' && /^(th-TH|en-US|en-GB)$/.test(v.Locale))
    .map(v => ({ n: v.ShortName, l: v.Locale, s: v.StyleList || [], d: v.LocalName || v.DisplayName }));
}

/** เลือกเสียงผู้หญิง Azure ตามภาษา ตัวละครต่างกันได้เสียงต่างกัน */
export function pickAzure(list, locale, seed) {
  const lang = locale.slice(0, 2);
  const pool = (list || []).filter(v => v.l.startsWith(lang));
  const preferred = lang === 'th'
    ? ['th-TH-PremwadeeNeural', 'th-TH-AcharaNeural']
    : ['en-US-JennyNeural', 'en-US-AriaNeural', 'en-US-SaraNeural', 'en-US-AvaMultilingualNeural', 'en-US-EmmaMultilingualNeural', 'en-US-AshleyNeural'];
  const good = preferred.filter(n => !pool.length || pool.some(v => v.n === n));
  const options = good.length ? good : pool.map(v => v.n);
  return options.length ? options[hashStr(seed) % options.length] : (lang === 'th' ? 'th-TH-PremwadeeNeural' : 'en-US-JennyNeural');
}

export async function azureSynth({ key, region, voice, locale, text, mood, rate = 1, pitch = 1, styles, signal }) {
  const [mr, mp] = MOOD_PROSODY[mood] || [0, 0];
  const r = Math.round((rate - 1) * 100 + mr);
  const p = Math.round((pitch - 1) * 50 + mp);
  const style = AZURE_STYLE[mood];
  const canStyle = style && (styles || []).includes(style);
  let inner = `<prosody rate="${r >= 0 ? '+' : ''}${r}%" pitch="${p >= 0 ? '+' : ''}${p}%">${xml(text)}</prosody>`;
  if (canStyle) inner = `<mstts:express-as style="${style}" styledegree="1.3">${inner}</mstts:express-as>`;
  const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="${locale}"><voice name="${voice}">${inner}</voice></speak>`;
  const res = await fetch(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: 'POST',
    headers: {
      'Ocp-Apim-Subscription-Key': key,
      'Content-Type': 'application/ssml+xml',
      'X-Microsoft-OutputFormat': 'audio-24khz-96kbitrate-mono-mp3',
    },
    body: ssml,
    signal,
  });
  if (!res.ok) throw await fail(res, 'Azure');
  return { mp3: await res.arrayBuffer() };
}

/* ======================= ElevenLabs ======================= */

// เสียงผู้หญิงสำเร็จรูปของ ElevenLabs (ใช้ได้กับบัญชีฟรี)
const ELEVEN_DEFAULT = [
  'cgSgspJ2msm6clMCkdW9', // Jessica
  'EXAVITQu4vr4xnSDxMaL', // Sarah
  'pFZP5JQG7iQjIQuC4Bku', // Lily
  'Xb7hH8MSUJpSbSDYk0k2', // Alice
  'XrExE9yKIg1WjnnlVkGX', // Matilda
  'FGY2WhTYpPnrIDTdsKH5', // Laura
];

export async function elevenVoices({ key }) {
  const res = await fetch(`${ELEVEN}/voices`, { headers: { 'xi-api-key': key } });
  if (!res.ok) throw await fail(res, 'ElevenLabs');
  const j = await res.json();
  return (j.voices || [])
    .filter(v => (v.labels?.gender || '').toLowerCase() === 'female')
    .map(v => ({ id: v.voice_id, name: v.name, desc: [v.labels?.age, v.labels?.accent, v.labels?.descriptive || v.labels?.description].filter(Boolean).join(' · ') }));
}

/** เลือกโมเดลที่พูดไทยได้และใหม่สุด (v4 > v3 > ...) */
export async function elevenPickModel({ key }) {
  const res = await fetch(`${ELEVEN}/models`, { headers: { 'xi-api-key': key } });
  if (!res.ok) throw await fail(res, 'ElevenLabs');
  const models = (await res.json()).filter(m => m.can_do_text_to_speech !== false);
  const speaksThai = m => (m.languages || []).some(l => /^th\b|thai/i.test(l.language_id || l.name || ''));
  const ver = m => Number((m.model_id.match(/v(\d+(?:\.\d+)?)/) || [])[1] || 0);
  const ranked = models.filter(speaksThai).sort((a, b) => ver(b) - ver(a));
  return (ranked[0] || models.sort((a, b) => ver(b) - ver(a))[0])?.model_id || 'eleven_v3';
}

export function pickEleven(list, seed) {
  const ids = list?.length ? list.map(v => v.id) : ELEVEN_DEFAULT;
  return ids[hashStr(seed) % ids.length];
}

// แท็กอารมณ์ของ Eleven v3+ ทำให้เสียงมีชีวิต
const ELEVEN_TAG = {
  happy: '[cheerfully]', excited: '[excited]', shy: '[shyly]', teasing: '[mischievously]', love: '[softly]',
  sad: '[sad]', angry: '[angry]', surprised: '[surprised]', calm: '', sleepy: '[sleepily]', whisper: '[whispers]',
};
const ACTION_TAGS = [
  [/หัวเราะคิก|คิกคัก|giggl/i, '[giggles]'], [/หัวเราะ|laugh/i, '[laughs]'], [/กระซิบ|whisper/i, '[whispers]'],
  [/ถอนหายใจ|sigh/i, '[sighs]'], [/ร้องไห้|สะอื้น|cry|sob/i, '[crying]'], [/หาว|yawn/i, '[yawns]'],
  [/ฮัมเพลง|hum/i, '[hums]'], [/อ้าปากค้าง|ตกใจ|gasp/i, '[gasps]'],
];

/** แปลง *ท่าทาง* เป็นแท็กเสียง เช่น *หัวเราะ* -> [laughs] (เฉพาะ ElevenLabs v3+) */
export function actionsToTags(raw) {
  return raw.replace(/\*([^*]+)\*/g, (_, act) => {
    const hit = ACTION_TAGS.find(([re]) => re.test(act));
    return hit ? ` ${hit[1]} ` : ' ';
  });
}

export async function elevenSynth({ key, model, voiceId, text, mood, signal }) {
  const expressive = /v[3-9]/.test(model || '');
  const tag = expressive ? (ELEVEN_TAG[mood] || '') : '';
  const body = {
    text: (tag ? tag + ' ' : '') + text,
    model_id: model || 'eleven_v3',
    voice_settings: expressive
      ? { stability: 0.5 }
      : { stability: 0.38, similarity_boost: 0.8, style: 0.45, use_speaker_boost: true },
  };
  let res = await fetch(`${ELEVEN}/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`, {
    method: 'POST',
    headers: { 'xi-api-key': key, 'content-type': 'application/json', accept: 'audio/mpeg' },
    body: JSON.stringify(body),
    signal,
  });
  if (res.status === 400 || res.status === 422) {
    // บางโมเดลไม่รับค่าเสียงบางอย่าง ลองใหม่แบบพื้นฐาน
    delete body.voice_settings;
    res = await fetch(`${ELEVEN}/text-to-speech/${encodeURIComponent(voiceId)}?output_format=mp3_44100_128`, {
      method: 'POST',
      headers: { 'xi-api-key': key, 'content-type': 'application/json', accept: 'audio/mpeg' },
      body: JSON.stringify(body),
      signal,
    });
  }
  if (!res.ok) throw await fail(res, 'ElevenLabs');
  return { mp3: await res.arrayBuffer() };
}

/* ======================= Gemini TTS ======================= */

export async function geminiTtsModel({ key }) {
  const res = await fetch(`${GEMINI}/models?pageSize=200`, { headers: { 'x-goog-api-key': key } });
  if (!res.ok) throw await fail(res, 'Gemini TTS');
  const names = ((await res.json()).models || []).map(m => m.name.replace(/^models\//, '')).filter(n => /tts/.test(n));
  const ver = n => Number((n.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || 0);
  names.sort((a, b) => ver(b) - ver(a) || (/pro/.test(a) - /pro/.test(b)) || (/lite/.test(b) - /lite/.test(a)));
  if (!names.length) throw new TTSError('Gemini TTS: ไม่พบโมเดลเสียงที่ key นี้ใช้ได้', 'other');
  return names[0];
}

const GEMINI_MOOD = {
  happy: 'ร่าเริงสดใส', excited: 'ตื่นเต้นมาก', shy: 'เขินอาย เสียงเบา', teasing: 'ขี้เล่น ยั่ว ๆ แซว ๆ', love: 'อ่อนหวาน อบอุ่น ใกล้ชิด',
  sad: 'เศร้า', angry: 'งอน ไม่พอใจ', surprised: 'ตกใจ', calm: 'สบาย ๆ ผ่อนคลาย', sleepy: 'ง่วง ๆ', whisper: 'กระซิบใกล้หู',
};

export async function geminiSynth({ key, model, voiceName, text, mood, tone, signal }) {
  const how = [tone, GEMINI_MOOD[mood]].filter(Boolean).join(', ');
  const prompt = how ? `พูดด้วยน้ำเสียง${how} เป็นธรรมชาติเหมือนคนจริง:\n${text}` : text;
  const res = await fetch(`${GEMINI}/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voiceName || 'Leda' } } },
      },
    }),
    signal,
  });
  if (!res.ok) throw await fail(res, 'Gemini TTS');
  const j = await res.json();
  const part = j.candidates?.[0]?.content?.parts?.find(p => p.inlineData);
  if (!part) throw new TTSError('Gemini TTS: ไม่ได้รับเสียงกลับมา', 'other');
  const rate = Number((part.inlineData.mimeType || '').match(/rate=(\d+)/)?.[1] || 24000);
  const bytes = fromB64(part.inlineData.data);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const samples = new Float32Array(Math.floor(bytes.byteLength / 2));
  for (let i = 0; i < samples.length; i++) samples[i] = view.getInt16(i * 2, true) / 32768;
  return { samples, rate };
}

export const GEMINI_VOICES = [
  'Leda', 'Kore', 'Aoede', 'Zephyr', 'Despina', 'Callirrhoe', 'Autonoe', 'Erinome', 'Laomedeia', 'Achernar',
  'Gacrux', 'Pulcherrima', 'Sulafat', 'Vindemiatrix',
];
