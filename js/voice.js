// เสียง: ฟังเสียงผู้ใช้ (Speech-to-Text) และพูดตอบ (Text-to-Speech) ฟรีผ่านเบราว์เซอร์
import { geminiTTS } from './llm.js?v=202612102212';

/** ตัดส่วนท่าทาง *...* / emoji / markdown ออกก่อนอ่านออกเสียง */
export function speakableText(text) {
  return text
    .replace(/\*[^*]*\*/g, ' ')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[#_`~>|]/g, ' ')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '')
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

function splitSentences(text) {
  // Chrome ตัดเสียงเมื่อประโยคยาวมาก จึงแบ่งเป็นท่อนสั้น ๆ
  const parts = text.match(/[^.!?。！？\n]+[.!?。！？]*|\n/g) || [text];
  const out = [];
  for (let p of parts) {
    p = p.trim();
    while (p.length > 180) {
      let cut = p.lastIndexOf(' ', 180);
      if (cut < 60) cut = 180;
      out.push(p.slice(0, cut));
      p = p.slice(cut).trim();
    }
    if (p) out.push(p);
  }
  return out;
}

export class Speaker {
  constructor() {
    this.ctx = null;
    this.source = null;
    this.raf = 0;
    this.onLevel = () => {};
    this.abort = null;
    this.speaking = false;
  }

  /** ต้องเรียกตอนผู้ใช้กดปุ่ม (นโยบาย autoplay ของเบราว์เซอร์) */
  unlockAudio() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx?.state === 'suspended') this.ctx.resume();
    if ('speechSynthesis' in window) {
      const u = new SpeechSynthesisUtterance(' ');
      u.volume = 0;
      speechSynthesis.speak(u);
    }
  }

  stop() {
    this.speaking = false;
    this.abort?.abort();
    this.abort = null;
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    try { this.source?.stop(); } catch { /* ignore */ }
    this.source = null;
    cancelAnimationFrame(this.raf);
    this.onLevel(0);
  }

  /** พูดข้อความ คืน Promise เมื่อพูดจบ */
  async speak(text, { settings, voice }) {
    this.stop();
    const clean = speakableText(text);
    if (!clean) return;
    this.speaking = true;
    if (settings.ttsEngine === 'gemini' && this.ctx) {
      try {
        await this._speakGemini(clean, settings, voice);
        return;
      } catch (e) {
        if (e.name === 'AbortError' || !this.speaking) return;
        console.warn('Gemini TTS ล้มเหลว ใช้เสียงเบราว์เซอร์แทน:', e.message);
        this.onFallback?.(e.message);
      }
    }
    await this._speakBrowser(clean, settings, voice);
  }

  async _speakGemini(text, settings, voice) {
    this.abort = new AbortController();
    const { samples, rate } = await geminiTTS({ settings, text, voice: voice?.gemini, signal: this.abort.signal });
    if (!this.speaking) return;
    const buffer = this.ctx.createBuffer(1, samples.length, rate);
    buffer.copyToChannel(samples, 0);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = voice?.rate || 1;
    const analyser = this.ctx.createAnalyser();
    analyser.fftSize = 512;
    src.connect(analyser).connect(this.ctx.destination);
    this.source = src;
    const data = new Uint8Array(analyser.fftSize);
    const tick = () => {
      analyser.getByteTimeDomainData(data);
      let sum = 0;
      for (const v of data) sum += ((v - 128) / 128) ** 2;
      this.onLevel(Math.min(1, Math.sqrt(sum / data.length) * 4));
      this.raf = requestAnimationFrame(tick);
    };
    await new Promise(resolve => {
      src.onended = resolve;
      src.start();
      tick();
    });
    cancelAnimationFrame(this.raf);
    this.onLevel(0);
    this.speaking = false;
  }

  _speakBrowser(text, settings, voice) {
    if (!('speechSynthesis' in window)) { this.speaking = false; return Promise.resolve(); }
    const voices = speechSynthesis.getVoices();
    const lang = settings.speechLang || 'th-TH';
    const chosen = voices.find(v => v.name === voice?.browser)
      || voices.find(v => v.lang === lang)
      || voices.find(v => v.lang.startsWith(lang.slice(0, 2)));
    const chunks = splitSentences(text);
    let pulse = 0;
    const tick = () => {
      // ไม่มีข้อมูลความดังจากเสียงเบราว์เซอร์ จึงจำลองการขยับปาก
      pulse = speechSynthesis.speaking ? 0.35 + Math.random() * 0.5 : 0;
      this.onLevel(pulse);
      this.raf = setTimeout(tick, 110);
    };
    return new Promise(resolve => {
      let i = 0;
      const done = () => { clearTimeout(this.raf); this.onLevel(0); this.speaking = false; resolve(); };
      const next = () => {
        if (!this.speaking || i >= chunks.length) return done();
        const u = new SpeechSynthesisUtterance(chunks[i++]);
        if (chosen) u.voice = chosen;
        u.lang = chosen?.lang || lang;
        u.rate = voice?.rate || 1;
        u.pitch = voice?.pitch || 1;
        u.onend = next;
        u.onerror = next;
        speechSynthesis.speak(u);
      };
      tick();
      next();
    });
  }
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
