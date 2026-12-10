// เชื่อมต่อ AI: Google Gemini (ฟรี) หรือ API แบบ OpenAI (Groq / OpenRouter)
import { fromB64 } from './crypto.js?v=202612102305';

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

const SAFETY_CATEGORIES = ['HARM_CATEGORY_HARASSMENT', 'HARM_CATEGORY_HATE_SPEECH', 'HARM_CATEGORY_SEXUALLY_EXPLICIT', 'HARM_CATEGORY_DANGEROUS_CONTENT'];

/** ตัวกรองของ Gemini: 'relaxed' = ปิดตัวกรองที่ปรับได้ (ค่าเริ่มต้น), 'standard' = ค่าปกติของ Google */
function safetyFor(settings) {
  if (settings.safety === 'standard') return undefined;
  return SAFETY_CATEGORIES.map(category => ({ category, threshold: 'BLOCK_NONE' }));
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
    const generationConfig = { temperature: settings.temperature ?? 0.9, maxOutputTokens: settings.maxTokens || 2048 };
    // ปิดโหมด "คิด" ของ 2.5 Flash เพื่อให้ตอบไวขึ้นตอนคุยเสียง
    if (/2\.5-flash/.test(model)) generationConfig.thinkingConfig = { thinkingBudget: 0 };
    const res = await fetch(`${GEMINI}/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents, generationConfig, safetySettings: safetyFor(settings) }),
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
    body: JSON.stringify({ model, messages, stream: true, temperature: settings.temperature ?? 0.9, max_tokens: settings.maxTokens || 2048 }),
    signal,
  });
  if (!res.ok) throw await failure(res);
  yield* readSSE(res, j => j.choices?.[0]?.delta?.content || '');
}

/** เรียงโมเดลจากดีสุด (ใหม่สุด, flash ก่อน lite, ไม่เอา preview/pro) */
export function rankModels(models, provider = 'gemini') {
  if (provider !== 'gemini') return [...models];
  const ver = m => Number(m.match(/gemini-(\d+(?:\.\d+)?)/)?.[1] || 0);
  const score = m => ver(m) * 10
    + (/flash/.test(m) ? 5 : 0) - (/lite/.test(m) ? 2 : 0)
    - (/preview|exp|latest/.test(m) ? 3 : 0) - (/pro/.test(m) ? 4 : 0);
  return [...models].sort((a, b) => score(b) - score(a));
}

export async function pickBestModel(settings) {
  const models = await listModels(settings);
  if (!models.length) throw new Error('ไม่พบโมเดลที่ใช้ได้กับ API key นี้');
  return rankModels(models, settings.provider || 'gemini')[0];
}

const KEY_FORMAT = {
  gemini: { re: /^AIza[0-9A-Za-z_-]{30,}$/, hint: 'key ของ Gemini ปกติขึ้นต้นด้วย AIza และยาวประมาณ 39 ตัว' },
  groq: { re: /^gsk_[0-9A-Za-z]{20,}$/, hint: 'key ของ Groq ขึ้นต้นด้วย gsk_' },
  openrouter: { re: /^sk-or-[\w-]{20,}$/, hint: 'key ของ OpenRouter ขึ้นต้นด้วย sk-or-' },
};

/** แปลข้อผิดพลาดให้คนอ่านเข้าใจ */
export function explainError(e, settings) {
  const m = String(e?.message || e);
  if (e?.name === 'TypeError' || /Failed to fetch|NetworkError|Load failed/i.test(m)) {
    return { kind: 'network', text: 'เชื่อมต่อผู้ให้บริการ AI ไม่ได้ — ตรวจอินเทอร์เน็ต หรือถ้าตั้งจำกัดเว็บไซต์ให้ key ไว้ ต้องเพิ่ม ' + location.origin + '/* ด้วย' };
  }
  if (/referer|referrer|blocked/i.test(m)) {
    return { kind: 'key', text: 'key นี้ถูกจำกัดเว็บไซต์ไว้ — ใน Google Cloud ให้เพิ่ม ' + location.origin + '/* ใน Website restrictions' };
  }
  if (/API key not valid|API_KEY_INVALID|invalid api key|Invalid API Key|401|unauthorized|API key expired/i.test(m)) {
    return { kind: 'key', text: 'API key ไม่ถูกต้องหรือหมดอายุ — ' + (KEY_FORMAT[settings.provider || 'gemini']?.hint || 'คัดลอกใหม่ให้ครบ') };
  }
  if (/PERMISSION_DENIED|403/.test(m)) {
    return { kind: 'key', text: 'key นี้ไม่มีสิทธิ์ใช้ Gemini API — สร้าง key ใหม่ที่ aistudio.google.com/apikey' };
  }
  if (/429|quota|RESOURCE_EXHAUSTED|rate/i.test(m)) {
    return { kind: 'quota', text: 'key ใช้ได้ แต่โควตาฟรีเต็มชั่วคราว รอสักครู่ (หรือถึงพรุ่งนี้) แล้วลองใหม่' };
  }
  return { kind: 'other', text: m };
}

/**
 * ตรวจครบวงจร: รูปแบบ key -> key ใช้ได้ไหม -> เลือกโมเดลที่ใช้ได้ -> ลองคุยจริง 1 ครั้ง
 * คืน { ok, kind, text, model, models }
 */
export async function checkConnection(settings, onStep = () => {}, { deep = true } = {}) {
  const provider = settings.provider || 'gemini';
  const key = (settings.apiKey || '').trim();
  if (!key) return { ok: false, kind: 'key', text: 'ยังไม่ได้ใส่ API key' };
  if (/\s/.test(key)) return { ok: false, kind: 'key', text: 'API key มีช่องว่างหรือขึ้นบรรทัดใหม่ปนอยู่ ลองคัดลอกใหม่' };
  const fmt = KEY_FORMAT[provider];
  const formatWarn = fmt && !fmt.re.test(key) ? `(รูปแบบ key ดูแปลก ๆ: ${fmt.hint}) ` : '';

  let models;
  try {
    onStep('กำลังตรวจ API key…');
    models = await listModels(settings);
  } catch (e) {
    const x = explainError(e, settings);
    return { ok: false, kind: x.kind, text: (x.kind === 'key' ? '' : formatWarn) + x.text };
  }
  if (!models.length) return { ok: false, kind: 'model', text: 'key ใช้ได้ แต่ไม่พบโมเดลแชทที่ใช้ได้เลย' };

  const ranked = rankModels(models, provider);
  let model = models.includes(settings.model) ? settings.model : ranked[0];
  if (!deep) return { ok: true, kind: 'ok', model, models, text: `key ใช้ได้ ✓ โมเดล ${model} (มีให้เลือก ${models.length} โมเดล)` };
  const tryOrder = [model, ...ranked.filter(m => m !== model)].slice(0, 4);
  let lastErr = null;
  for (const m of tryOrder) {
    onStep(`กำลังลองคุยกับโมเดล ${m}…`);
    try {
      let out = '';
      for await (const p of streamChat({ settings: { ...settings, model: m }, system: 'ตอบสั้นที่สุด', history: [{ role: 'user', text: 'ตอบว่า OK' }] })) out += p;
      return { ok: true, kind: 'ok', model: m, models, text: `ใช้งานได้ ✓ โมเดล ${m} (key นี้มีให้เลือก ${models.length} โมเดล)` };
    } catch (e) {
      lastErr = e;
      const x = explainError(e, settings);
      if (x.kind === 'quota') return { ok: true, kind: 'quota', model: m, models, text: x.text };
      if (e.name !== 'ModelGoneError' && x.kind !== 'other') return { ok: false, kind: x.kind, text: x.text, models };
      if (e.suggest && !tryOrder.includes(e.suggest)) tryOrder.splice(tryOrder.indexOf(m) + 1, 0, e.suggest);
    }
  }
  return { ok: false, kind: 'model', models, text: 'key ใช้ได้ แต่คุยกับโมเดลไม่สำเร็จ: ' + explainError(lastErr, settings).text };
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
