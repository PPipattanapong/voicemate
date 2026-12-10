// เชื่อมต่อ AI: Google Gemini (ฟรี) หรือ API แบบ OpenAI (Groq / OpenRouter)
import { fromB64 } from './crypto.js';

const GEMINI = 'https://generativelanguage.googleapis.com/v1beta';

export const PROVIDERS = {
  gemini: { label: 'Google Gemini (ฟรี แนะนำ)', model: 'gemini-3.5-flash' },
  groq: { label: 'Groq (ฟรี เร็วมาก)', model: 'llama-3.3-70b-versatile', base: 'https://api.groq.com/openai/v1' },
  openrouter: { label: 'OpenRouter (มีโมเดลฟรี)', model: 'meta-llama/llama-3.3-70b-instruct:free', base: 'https://openrouter.ai/api/v1' },
};

/** ข้อผิดพลาดเมื่อโมเดลถูกปิด/ไม่มีแล้ว พร้อมชื่อโมเดลที่ Google แนะนำ (ถ้ามี) */
export class ModelGoneError extends Error {
  constructor(message, suggest) {
    super(message);
    this.name = 'ModelGoneError';
    this.suggest = suggest || null;
  }
}

async function failure(res) {
  const msg = await errorText(res);
  if (res.status === 404 || /no longer available|not found for API version|is not supported for generateContent/i.test(msg)) {
    const suggest = msg.match(/use (?:models\/)?(gemini-[\w.-]+)/i)?.[1]?.replace(/\.$/, '');
    return new ModelGoneError(msg, suggest);
  }
  return new Error(msg);
}

async function errorText(res) {
  let msg = `${res.status}`;
  try {
    const j = await res.json();
    msg += ' ' + (j.error?.message || JSON.stringify(j).slice(0, 300));
  } catch { /* ignore */ }
  if (res.status === 429) msg = 'ใช้เกินโควตาฟรีชั่วคราว รอสักครู่แล้วลองใหม่ (' + msg + ')';
  if (res.status === 400 && /API key/i.test(msg)) msg = 'API key ไม่ถูกต้อง (' + msg + ')';
  return msg;
}

async function* readSSE(res, pick) {
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line.startsWith('data:')) continue;
      const data = line.slice(5).trim();
      if (data === '[DONE]') return;
      let json;
      try { json = JSON.parse(data); } catch { continue; }
      if (json.error) throw new Error(json.error.message || 'เกิดข้อผิดพลาดจาก AI');
      const t = pick(json);
      if (t) yield t;
    }
  }
}

/**
 * ส่งข้อความแบบสตรีม คืนค่าเป็นข้อความทีละท่อน
 * history: [{ role: 'user' | 'model', text }]
 */
export async function* streamChat({ settings, system, history, signal }) {
  const provider = settings.provider || 'gemini';
  const apiKey = settings.apiKey;
  if (!apiKey) throw new Error('ยังไม่ได้ใส่ API key — ไปที่ ⚙ ตั้งค่า');
  const model = settings.model || PROVIDERS[provider].model;

  if (provider === 'gemini') {
    const contents = history.map(m => ({ role: m.role === 'model' ? 'model' : 'user', parts: [{ text: m.text }] }));
    if (contents.length && contents[0].role === 'model') {
      contents.unshift({ role: 'user', parts: [{ text: '(เริ่มบทสนทนา)' }] });
    }
    const generationConfig = { temperature: settings.temperature ?? 0.9, maxOutputTokens: 1024 };
    // ปิดโหมด "คิด" ของ 2.5 Flash เพื่อให้ตอบไวขึ้นตอนคุยเสียง
    if (/2\.5-flash/.test(model)) generationConfig.thinkingConfig = { thinkingBudget: 0 };
    const res = await fetch(`${GEMINI}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents, generationConfig }),
      signal,
    });
    if (!res.ok) throw await failure(res);
    yield* readSSE(res, j => {
      const cand = j.candidates?.[0];
      if (cand?.finishReason === 'SAFETY' || j.promptFeedback?.blockReason) {
        return '\n(ข้อความถูกบล็อกโดยตัวกรองของผู้ให้บริการ)';
      }
      return (cand?.content?.parts || []).filter(p => !p.thought).map(p => p.text || '').join('');
    });
    return;
  }

  const base = PROVIDERS[provider]?.base;
  const messages = [{ role: 'system', content: system }].concat(
    history.map(m => ({ role: m.role === 'model' ? 'assistant' : 'user', content: m.text }))
  );
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ model, messages, stream: true, temperature: settings.temperature ?? 0.9, max_tokens: 1024 }),
    signal,
  });
  if (!res.ok) throw await failure(res);
  yield* readSSE(res, j => j.choices?.[0]?.delta?.content || '');
}

/** เลือกโมเดลแชทที่ดีที่สุดที่ key นี้ใช้ได้ (ใหม่สุด, flash ก่อน flash-lite) */
export async function pickBestModel(settings) {
  const models = await listModels(settings);
  if (!models.length) throw new Error('ไม่พบโมเดลที่ใช้ได้กับ API key นี้');
  if ((settings.provider || 'gemini') !== 'gemini') return models[0];
  const ver = m => Number(m.match(/gemini-(\d+(?:\.\d+)?)/)?.[1] || 0);
  const score = m => ver(m) * 10
    + (/flash/.test(m) ? 5 : 0) - (/lite/.test(m) ? 2 : 0)
    - (/preview|exp|latest/.test(m) ? 3 : 0) - (/pro/.test(m) ? 4 : 0);
  return [...models].sort((a, b) => score(b) - score(a))[0];
}

/** ดึงรายชื่อโมเดลที่ใช้ได้จริงกับ key นี้ */
export async function listModels(settings) {
  const provider = settings.provider || 'gemini';
  if (provider === 'gemini') {
    const res = await fetch(`${GEMINI}/models?pageSize=200`, { headers: { 'x-goog-api-key': settings.apiKey } });
    if (!res.ok) throw new Error(await errorText(res));
    const j = await res.json();
    return (j.models || [])
      .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map(m => m.name.replace(/^models\//, ''))
      .filter(n => /gemini/.test(n) && !/(tts|image|embed|vision|audio|live)/.test(n));
  }
  const res = await fetch(`${PROVIDERS[provider].base}/models`, { headers: { authorization: `Bearer ${settings.apiKey}` } });
  if (!res.ok) throw new Error(await errorText(res));
  const j = await res.json();
  return (j.data || []).map(m => m.id);
}

/** เสียงคุณภาพสูงจาก Gemini TTS (โควตาฟรีน้อยมาก) คืนค่า Float32 PCM */
export async function geminiTTS({ settings, text, voice, signal }) {
  const model = settings.ttsModel || 'gemini-2.5-flash-preview-tts';
  const res = await fetch(`${GEMINI}/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': settings.apiKey },
    body: JSON.stringify({
      contents: [{ parts: [{ text }] }],
      generationConfig: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice || 'Kore' } } },
      },
    }),
    signal,
  });
  if (!res.ok) throw new Error(await errorText(res));
  const j = await res.json();
  const part = j.candidates?.[0]?.content?.parts?.find(p => p.inlineData);
  if (!part) throw new Error('ไม่ได้รับเสียงจาก Gemini');
  const rate = Number((part.inlineData.mimeType || '').match(/rate=(\d+)/)?.[1] || 24000);
  const bytes = fromB64(part.inlineData.data);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const samples = new Float32Array(Math.floor(bytes.byteLength / 2));
  for (let i = 0; i < samples.length; i++) samples[i] = view.getInt16(i * 2, true) / 32768;
  return { samples, rate };
}

export const GEMINI_VOICES = [
  'Kore', 'Puck', 'Zephyr', 'Leda', 'Aoede', 'Callirrhoe', 'Autonoe', 'Despina', 'Erinome', 'Laomedeia',
  'Achernar', 'Gacrux', 'Pulcherrima', 'Sulafat', 'Vindemiatrix', 'Charon', 'Fenrir', 'Orus', 'Enceladus',
  'Iapetus', 'Umbriel', 'Algieba', 'Algenib', 'Rasalgethi', 'Alnilam', 'Schedar', 'Achird',
  'Zubenelgenubi', 'Sadachbia', 'Sadaltager',
];
