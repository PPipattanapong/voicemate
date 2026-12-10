// เสียง: ฟังเสียงผู้ใช้ (Speech-to-Text) และพูดตอบ (Text-to-Speech) ฟรีผ่านเบราว์เซอร์
import { azureSynth, pickAzure, elevenSynth, pickEleven, geminiSynth, actionsToTags, MOOD_PROSODY } from './tts.js?v=202612102305';

/** ตัดส่วนท่าทาง *...* / emoji / markdown ออกก่อนอ่านออกเสียง */
export function speakableText(text) {
  return text
    .replace(/\*[^*]*\*/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[~～]+/g, '')
    .replace(/…+|\.{2,}/g, ', ')
    .replace(/[#_`>|]/g, ' ')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '')
    .replace(/\s*,\s*(,\s*)+/g, ', ')
    .replace(/^[\s,]+|[\s,]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getBrowserVoices() {
  return 'speechSynthesis' in window ? speechSynthesis.getVoices() : [];
}

export function onVoicesReady(cb) {
  if (!('speechSynthesis' in window)) return;
  cb(speechSynthesis.getVoices());
  speechSynthesis.addEventListener('voiceschanged', () => cb(speechSynthesis.getVoices()));
}

/* ---------- เลือกเสียงอัตโนมัติ ---------- */

const FEMALE = /premwadee|achara|kanya|narisa|google ไทย|google thai|female|woman|ayumi|nanami|haruka|sayaka|mayu|kyoko|aria|jenny|ana\b|emma|sonia|libby|zira|samantha|ava|allison|susan|karen|moira|tessa|sun-?hi|yuna|xiaoxiao|xiaoyi|mei-?jia|ting-?ting|hoaimy|siri.*(female|voice 2)|hiruni|clara|natasha|michelle|sara|elsa/i;
const MALE = /niwat|pattara|male|\bman\b|david|mark|guy|keita|ichiro|ryan|thomas|daniel|alex\b|fred|kenji|naoki|injoon|yunxi|yunyang|eric|brian|christopher|roger|steffan|william|james|george/i;
const QUALITY = /natural|online|neural|premium|enhanced|wavenet/i;

function voiceScore(v, lang) {
  let s = 0;
  if (v.lang === lang || v.lang.replace('_', '-') === lang) s += 100;
  else if (v.lang.slice(0, 2) === lang.slice(0, 2)) s += 70;
  else return -1;
  if (QUALITY.test(v.name)) s += 30;
  if (/google/i.test(v.name)) s += 15;
  if (FEMALE.test(v.name)) s += 25;
  if (MALE.test(v.name)) s -= 60;
  return s;
}

function hashStr(str) {
  let h = 2166136261;
  for (const ch of String(str || '')) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  return Math.abs(h);
}

/** เลือกเสียงผู้หญิงที่ดีที่สุดสำหรับภาษานี้ ตัวละครต่างกันจะได้เสียงต่างกัน (ถ้ามีหลายเสียง) */
export function autoVoice(voices, lang, seed) {
  const ranked = voices
    .map(v => ({ v, s: voiceScore(v, lang) }))
    .filter(x => x.s >= 0)
    .sort((a, b) => b.s - a.s);
  if (!ranked.length) return null;
  const best = ranked[0].s;
  // เสียงที่คุณภาพใกล้เคียงอันดับหนึ่ง และไม่ใช่เสียงผู้ชาย
  const pool = ranked.filter(x => x.s >= best - 20 && !MALE.test(x.v.name)).map(x => x.v);
  const list = pool.length ? pool : [ranked[0].v];
  return list[hashStr(seed) % list.length];
}

export function resolveVoice(voiceCfg, lang, seed) {
  const voices = getBrowserVoices();
  const picked = voices.find(v => v.name === voiceCfg?.browser);
  // เสียงที่เลือกไว้ต้องเป็นภาษาเดียวกับข้อความ ไม่งั้นจะเงียบหรืออ่านเพี้ยน
  if (picked && picked.lang.slice(0, 2) === lang.slice(0, 2)) return picked;
  return autoVoice(voices, lang, seed);
}

/** ภาษาของข้อความ: ไทยหรืออังกฤษ */
export function detectLocale(text) {
  const th = (text.match(/[฀-๿]/g) || []).length;
  const en = (text.match(/[A-Za-z]/g) || []).length;
  return th >= en * 0.3 && th > 0 ? 'th-TH' : en > 0 ? 'en-US' : 'th-TH';
}

/** แยกข้อความที่ปนไทย-อังกฤษ ให้แต่ละภาษาได้เสียงของตัวเอง (คำอังกฤษสั้น ๆ ในประโยคไทยยังอ่านด้วยเสียงไทย) */
export function splitByScript(text) {
  const kind = w => (/[\u0E00-\u0E7F]/.test(w) ? 'th' : /[A-Za-z]/.test(w) ? 'en' : null);
  const runs = [];
  for (const w of text.split(/(\s+)/)) {
    const k = kind(w);
    const last = runs.at(-1);
    if (!last || (k && last.k !== k)) runs.push({ k: k || 'th', t: w });
    else last.t += w;
  }
  // รวมช่วงภาษาอังกฤษสั้น ๆ (ไม่ถึง 3 คำ) เข้ากับข้อความไทยรอบข้าง
  const merged = [];
  for (const r of runs) {
    const words = r.t.trim().split(/\s+/).filter(Boolean).length;
    const prev = merged.at(-1);
    if (prev && (r.k === prev.k || (r.k === 'en' && words < 3) || !r.t.trim())) prev.t += r.t;
    else if (prev && prev.k === 'en' && prev.t.trim().split(/\s+/).length < 3 && merged.length === 1) { prev.t += r.t; prev.k = r.k; }
    else merged.push({ ...r });
  }
  return merged.map(r => r.t.trim()).filter(t => /[\p{L}\p{N}]/u.test(t));
}

/** รอให้รายชื่อเสียงของเบราว์เซอร์โหลดเสร็จ (ถ้าไม่รอ Chrome จะใช้เสียงเริ่มต้นซึ่งมักเป็นเสียงผู้ชาย) */
let voicesReady = null;
export function waitVoices(timeout = 2500) {
  if (!('speechSynthesis' in window)) return Promise.resolve([]);
  if (speechSynthesis.getVoices().length) return Promise.resolve(speechSynthesis.getVoices());
  voicesReady ||= new Promise(resolve => {
    const done = () => resolve(speechSynthesis.getVoices());
    speechSynthesis.addEventListener('voiceschanged', done, { once: true });
    setTimeout(done, timeout);
  });
  return voicesReady;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** หาจุดตัดประโยคที่ปลอดภัย (ไม่ตัดกลาง *ท่าทาง*) */
function cutPoint(text, final) {
  if (final) return text.length;
  const re = /[.!?。！？…\n]+["')\]]*\s*|~\s+/g;
  let m;
  let cut = -1;
  while ((m = re.exec(text))) {
    const end = m.index + m[0].length;
    if (end >= 25) { cut = end; break; }
  }
  if (cut < 0 && text.length > 110) {
    const sp = text.indexOf(' ', 80);
    if (sp > 0) cut = sp + 1;
  }
  if (cut < 0) return -1;
  // ถ้า * ยังไม่ปิดคู่ รอข้อความเพิ่ม
  return (text.slice(0, cut).match(/\*/g) || []).length % 2 ? -1 : cut;
}

class SpeechStream {
  constructor(speaker, opts, gen) {
    this.sp = speaker;
    this.opts = opts;
    this.gen = gen;
    this.text = '';
    this.flushed = 0;
    this.queue = [];
    this.ended = false;
    this.wake = null;
    this.done = new Promise(r => { this.resolve = r; });
    this.running = false;
  }

  get alive() { return this.sp.gen === this.gen; }

  setMood(m) { this.opts.mood = m; }

  /** ส่งข้อความทั้งหมดที่มีตอนนี้ (สะสมเรื่อย ๆ ระหว่าง AI กำลังพิมพ์) */
  push(fullText) {
    if (!this.alive || this.ended) return;
    this.text = fullText;
    if (!this.sp.wholeOnly(this.opts.settings)) this._flush(false);
  }

  end(finalText) {
    if (finalText != null) this.text = finalText;
    if (this.alive && !this.ended) this._flush(true);
    this.ended = true;
    this._wakeUp();
    this._start();
    return this.done;
  }

  _flush(final) {
    for (;;) {
      const rest = this.text.slice(this.flushed);
      if (!rest.trim()) { this.flushed = this.text.length; return; }
      const cut = cutPoint(rest, final);
      if (cut < 0) return;
      this.flushed += cut;
      this._enqueue(rest.slice(0, cut));
      if (final) return;
    }
  }

  _enqueue(raw) {
    const segs = this.sp.prepare(raw, this.opts);
    if (!segs.length) return;
    this.queue.push(...segs);
    this.sp.prefetch(this.queue, this.opts);
    this._wakeUp();
    this._start();
  }

  _wakeUp() { this.wake?.(); this.wake = null; }

  async _start() {
    if (this.running) return;
    this.running = true;
    try {
      while (this.alive) {
        const seg = this.queue.shift();
        if (!seg) {
          if (this.ended) break;
          await new Promise(r => { this.wake = r; });
          continue;
        }
        this.sp.prefetch(this.queue, this.opts);
        this.sp._setSpeaking(true);
        await this.sp.play(seg, this.opts, () => this.alive);
      }
    } catch (e) {
      console.warn('speech error', e);
    } finally {
      if (this.alive) this.sp._setSpeaking(false);
      this.resolve();
    }
  }
}

export class Speaker {
  constructor() {
    this.ctx = null;
    this.gen = 0;
    this.speaking = false;
    this.onLevel = () => {};
    this.onSpeaking = () => {};
    this.onFallback = null;
    this.source = null;
    this.raf = 0;
    this.ctrl = null;
    this.lastCancel = 0;
    this.disabled = {}; // engine -> เวลาที่จะลองใหม่ได้ (เช่น โควตาเต็ม)
    this.streams = new Set();
  }

  /** ต้องเรียกตอนผู้ใช้แตะหน้าจอ (นโยบาย autoplay ของเบราว์เซอร์) */
  unlockAudio() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx?.state === 'suspended') this.ctx.resume().catch(() => {});
    if ('speechSynthesis' in window && !this._primed) {
      this._primed = true;
      const u = new SpeechSynthesisUtterance(' ');
      u.volume = 0;
      speechSynthesis.speak(u);
    }
  }

  _setSpeaking(on) {
    if (this.speaking === on) return;
    this.speaking = on;
    if (!on) this.onLevel(0);
    this.onSpeaking(on);
  }

  stop() {
    this.gen++;
    this.ctrl?.abort();
    this.ctrl = new AbortController();
    if ('speechSynthesis' in window && (speechSynthesis.speaking || speechSynthesis.pending)) {
      speechSynthesis.cancel();
      this.lastCancel = performance.now();
    }
    try { this.source?.stop(); } catch { /* ignore */ }
    this.source = null;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.raf);
    this._wakePlay?.();
    this._setSpeaking(false);
    this.onLevel(0);
  }

  /** เริ่มสตรีมเสียง: ส่งข้อความเข้ามาเรื่อย ๆ แล้วจะพูดทีละประโยคทันที */
  stream(opts) {
    this.stop();
    if (!this.ctrl) this.ctrl = new AbortController();
    const s = new SpeechStream(this, { ...opts }, this.gen);
    return s;
  }

  speak(text, opts) {
    const s = this.stream(opts);
    return s.end(text);
  }

  engineFor(settings) {
    const e = settings.ttsEngine || 'browser';
    if (e === 'browser') return 'browser';
    if ((this.disabled[e] || 0) > Date.now()) return 'browser';
    if (e === 'azure' && settings.azureKey && settings.azureRegion) return 'azure';
    if (e === 'eleven' && settings.elevenKey) return 'eleven';
    if (e === 'gemini' && geminiKey(settings)) return 'gemini';
    return 'browser';
  }

  /** Gemini TTS มีโควตาต่อครั้ง จึงส่งทั้งข้อความรวดเดียว */
  wholeOnly(settings) { return this.engineFor(settings) === 'gemini'; }

  prepare(raw, opts) {
    const engine = this.engineFor(opts.settings);
    let text = engine === 'eleven' && /v[3-9]/.test(opts.settings.ttsCache?.elevenModel || 'eleven_v3')
      ? speakableText(actionsToTags(raw)).replace(/\s+/g, ' ')
      : speakableText(raw);
    if (!text || !/[\p{L}\p{N}]/u.test(text)) return [];
    return splitByScript(text).map(t => ({ raw, text: t, locale: detectLocale(t), audio: null, engine }));
  }

  prefetch(queue, opts) {
    // โหลดเสียงล่วงหน้า 2 ท่อน ให้พูดต่อเนื่องไม่สะดุด
    for (const seg of queue.slice(0, 2)) {
      if (seg.engine !== 'browser' && !seg.audio) {
        seg.audio = this.synth(seg, opts).catch(e => e);
      }
    }
  }

  async synth(seg, { settings, voice, mood }) {
    const cache = settings.ttsCache || {};
    const signal = this.ctrl?.signal;
    if (seg.engine === 'azure') {
      const name = seg.locale.startsWith('th') ? (voice?.azureTh || pickAzure(cache.azure, 'th-TH', voice?.seed))
        : (voice?.azureEn || pickAzure(cache.azure, 'en-US', voice?.seed));
      const styles = (cache.azure || []).find(v => v.n === name)?.s;
      return azureSynth({
        key: settings.azureKey, region: settings.azureRegion, voice: name, locale: name.slice(0, 5),
        text: seg.text, mood, rate: (voice?.rate || 1) * (settings.speechRate || 1), pitch: voice?.pitch || 1, styles, signal,
      });
    }
    if (seg.engine === 'eleven') {
      return elevenSynth({
        key: settings.elevenKey, model: cache.elevenModel || 'eleven_v3',
        voiceId: voice?.eleven || pickEleven(cache.eleven, voice?.seed), text: seg.text, mood, signal,
      });
    }
    if (seg.engine === 'gemini') {
      return geminiSynth({
        key: geminiKey(settings), model: cache.geminiTts || settings.ttsModel || 'gemini-3.8-flash-tts',
        voiceName: voice?.gemini, text: seg.text, mood, tone: voice?.tone, signal,
      });
    }
    throw new Error('unknown engine');
  }

  async play(seg, opts, alive) {
    if (seg.engine !== 'browser') {
      const audio = await (seg.audio || this.synth(seg, opts).catch(e => e));
      if (!alive()) return;
      if (!(audio instanceof Error)) {
        try { return await this._playAudio(audio, alive); } catch (e) { console.warn(e); }
      } else if (audio.name !== 'AbortError') {
        // คลาวด์ใช้ไม่ได้ -> ใช้เสียงเบราว์เซอร์แทน (ถ้าโควตาเต็ม พักไว้ 1 ชั่วโมง)
        const wait = audio.kind === 'quota' ? 3600e3 : audio.kind === 'key' ? 24 * 3600e3 : 60e3;
        this.disabled[seg.engine] = Date.now() + wait;
        this.onFallback?.(audio.message);
      } else return;
    }
    if (alive()) await this._playBrowser(seg, opts, alive);
  }

  async _playAudio(audio, alive) {
    if (!this.ctx) this.unlockAudio();
    if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => {});
    let buffer;
    if (audio.mp3) {
      buffer = await this.ctx.decodeAudioData(audio.mp3.slice(0));
    } else {
      buffer = this.ctx.createBuffer(1, audio.samples.length, audio.rate);
      buffer.copyToChannel(audio.samples, 0);
    }
    if (!alive()) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const analyser = this.ctx.createAnalyser();
    analyser.fftSize = 512;
    src.connect(analyser).connect(this.ctx.destination);
    this.source = src;
    const data = new Uint8Array(analyser.fftSize);
    const tick = () => {
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (const v of data) sum += ((v - 128) / 128) ** 2;
      this.onLevel(Math.min(1, Math.sqrt(sum / data.length) * 4.5));
      this.raf = requestAnimationFrame(tick);
    };
    await new Promise(resolve => {
      this._wakePlay = resolve;
      src.onended = resolve;
      src.start();
      tick();
    });
    cancelAnimationFrame(this.raf);
    this.onLevel(0);
  }

  async _playBrowser(seg, { settings, voice, mood }, alive) {
    if (!('speechSynthesis' in window)) return;
    await waitVoices();
    // Chrome: พูดทันทีหลัง cancel บางครั้งจะเงียบ จึงเว้นจังหวะเล็กน้อย
    const since = performance.now() - this.lastCancel;
    if (since < 150) await sleep(150 - since);
    if (!alive()) return;
    const locale = seg.locale;
    const cfg = locale.startsWith('th') ? { browser: voice?.browser } : { browser: voice?.browserEn };
    const chosen = resolveVoice(cfg, locale, voice?.seed);
    if (!chosen) {
      this._warned ||= (this.onFallback?.(`เครื่องนี้ไม่มีเสียง${locale.startsWith('th') ? 'ภาษาไทย' : 'ภาษาอังกฤษ'}ในเบราว์เซอร์ — แนะนำใช้ Edge หรือเปิดเสียง Azure ในตั้งค่า`), true);
    }
    const [mr, mp] = MOOD_PROSODY[mood] || [0, 0];
    const rate = clamp((voice?.rate || 1) * (settings.speechRate || 1) * (1 + mr / 100), 0.8, 1.25);
    const natural = chosen && QUALITY.test(chosen.name);
    const male = chosen && MALE.test(chosen.name);
    let pitch = (voice?.pitch || 1) * (1 + mp / 100);
    pitch = natural ? 1 + (pitch - 1) * 0.4 : clamp(pitch, 0.8, 1.4);
    if (male) pitch = Math.max(pitch, 1.35); // มีแต่เสียงผู้ชาย: ยกเสียงให้สูงขึ้น
    const u = new SpeechSynthesisUtterance(seg.text);
    if (chosen) u.voice = chosen;
    u.lang = chosen?.lang || locale;
    u.rate = rate;
    u.pitch = pitch;
    await new Promise(resolve => {
      let started = false;
      const finish = () => { clearTimeout(watch); clearTimeout(maxT); clearTimeout(this.raf); this.onLevel(0); resolve(); };
      this._wakePlay = finish;
      // ถ้า 4 วินาทียังไม่เริ่มพูด (บั๊กเสียงเงียบของ Chrome) ให้ข้ามไป
      const watch = setTimeout(() => { if (!started) { speechSynthesis.cancel(); finish(); } }, 4000);
      const maxT = setTimeout(finish, 8000 + seg.text.length * 180);
      u.onstart = () => { started = true; };
      u.onboundary = () => this.onLevel(0.55 + Math.random() * 0.45);
      u.onend = finish;
      u.onerror = finish;
      const tick = () => {
        if (speechSynthesis.speaking) this.onLevel(0.2 + Math.random() * 0.55);
        this.raf = setTimeout(tick, 110);
      };
      tick();
      speechSynthesis.resume(); // แก้บั๊ก Chrome ค้างสถานะ pause
      speechSynthesis.speak(u);
    });
  }
}

function geminiKey(settings) {
  return settings.geminiTtsKey || (settings.provider === 'gemini' ? settings.apiKey : '');
}

export class Listener {
  static supported() {
    return !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  }

  constructor() {
    this.rec = null;
  }

  /** ฟังหนึ่งประโยค คืนข้อความที่ได้ยิน ('' ถ้าเงียบ) */
  listen({ lang = 'th-TH', onInterim } = {}) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return Promise.reject(new Error('เบราว์เซอร์นี้ไม่รองรับการฟังเสียง ใช้ Chrome หรือ Edge'));
    this.abort();
    const rec = new SR();
    this.rec = rec;
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    return new Promise((resolve, reject) => {
      let finalText = '';
      let latest = '';
      rec.onresult = e => {
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) finalText += r[0].transcript;
          else interim += r[0].transcript;
        }
        latest = (finalText + interim).trim();
        onInterim?.(latest);
      };
      rec.onerror = e => {
        if (e.error === 'no-speech' || e.error === 'aborted') return;
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
          reject(new Error('ไม่ได้รับอนุญาตให้ใช้ไมโครโฟน'));
        } else {
          reject(new Error('ฟังเสียงไม่สำเร็จ: ' + e.error));
        }
      };
      rec.onend = () => {
        if (this.rec === rec) this.rec = null;
        resolve((finalText || latest).trim());
      };
      try { rec.start(); } catch (err) { reject(err); }
    });
  }

  abort() {
    if (this.rec) {
      const r = this.rec;
      this.rec = null;
      try { r.abort(); } catch { /* ignore */ }
    }
  }
}
