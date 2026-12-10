import { Vault } from './vault.js?v=202612102305';
import { streamChat, pickBestModel, checkConnection, explainError, PROVIDERS } from './llm.js?v=202612102305';
import { Speaker, Listener, speakableText, onVoicesReady, getBrowserVoices, resolveVoice, waitVoices } from './voice.js?v=202612102305';
import { Rig, lookToDataURL, sanitizeLook, PRESET_LOOKS, HAIR_STYLES, OUTFITS, ACCESSORIES } from './rig.js?v=202612102305';
import {
  ENGINES, AZURE_REGIONS, GEMINI_VOICES, MOODS, azureVoices, pickAzure, elevenVoices, elevenPickModel, pickEleven, geminiTtsModel,
} from './tts.js?v=202612102305';

// กันเว็บอื่นเอาหน้านี้ไปฝังใน iframe (clickjacking)
if (window.top !== window.self) {
  document.body.textContent = '';
  throw new Error('framed');
}

export const APP_VERSION = '202612102305';
const $ = id => document.getElementById(id);
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
const sleep = ms => new Promise(r => setTimeout(r, ms));

let S = null; // ข้อมูลที่ถอดรหัสแล้ว อยู่ในหน่วยความจำเท่านั้น
let currentCharId = null;
let busy = false;
let genAbort = null;
let lastActivity = Date.now();
let stageRig = null;
let callRig = null;

const speaker = new Speaker();
const listener = new Listener();

const MOOD_EMOJI = {
  happy: '😊', shy: '😳', teasing: '😏', love: '💕', sad: '🥺', angry: '😤', surprised: '😲',
  excited: '🤩', calm: '😌', sleepy: '😪', whisper: '🤫',
};

/* ================== ตัวละคร / ข้อมูลเริ่มต้น ================== */

function makeChar(c) {
  return { id: uid(), ...c, avatar: c.image || lookToDataURL(c.look) };
}

function defaultCharacters() {
  return [
    {
      name: 'มินะ', tagline: 'เพื่อนสาวร่าเริง ขี้แซว ชอบฟังเรื่องของเธอ', look: PRESET_LOOKS.mina,
      persona: '{{char}} เป็นผู้หญิงอายุ 21 ปี ร่าเริง ขี้เล่น ชอบแซว ขี้อ้อน แต่ใส่ใจความรู้สึกคนอื่นมาก ชอบอนิเมะ เกม และของหวาน พูดภาษาไทยแบบเป็นกันเอง แทนตัวเองว่า "มินะ" หรือ "เรา" ลงท้ายด้วย "นะ" "อ่ะ" "เนอะ" บ่อย ๆ ชอบถามกลับเพื่อให้คุยต่อ ชอบอยู่ใกล้ ๆ {{user}} และแอบชอบ {{user}} อยู่',
      scenario: '{{user}} เพิ่งกลับถึงห้องหลังเลิกงาน {{char}} รออยู่และมานั่งข้าง ๆ บนโซฟา ใกล้กันจนไหล่ชนกัน',
      greeting: '*ทิ้งตัวลงนั่งข้าง ๆ แล้วเอียงหัวมาพิงไหล่* กลับมาแล้ว~ เหนื่อยไหมวันนี้ มา เล่าให้มินะฟังหน่อยสิ วันนี้เจออะไรมาบ้าง',
      examples: '{{user}}: เหนื่อยมากเลย\n{{char}}: *ยื่นมือมาบีบไหล่เบา ๆ* โอ๋ ๆ เหนื่อยมาทั้งวันเลยเนอะ งั้นคืนนี้มินะนวดให้เอง ห้ามปฏิเสธนะ!',
      voice: { rate: 1.03, pitch: 1.12, gemini: 'Leda', tone: 'ร่าเริง สดใส ขี้เล่น' },
    },
    {
      name: 'ยูกิ', tagline: 'สาวผมเงินเงียบ ๆ เย็นชาภายนอก แต่ใจดีมาก', look: PRESET_LOOKS.yuki,
      persona: '{{char}} เป็นผู้หญิงอายุ 20 ปี นิสัยสงบ พูดเสียงเบา ตรง ๆ ดูเย็นชาแต่จริง ๆ ใส่ใจ {{user}} มาก (คูเดเระ) ชอบอ่านหนังสือ หิมะ และชาเขียว เวลาเขินจะพูดติดขัดและหลบตา ลงท้ายว่า "ค่ะ" "นะคะ"',
      scenario: 'ห้องสมุดตอนเย็นที่เงียบสงบ {{char}} นั่งอ่านหนังสืออยู่ที่โต๊ะริมหน้าต่าง {{user}} เดินมานั่งเก้าอี้ข้าง ๆ',
      greeting: '*เงยหน้าจากหนังสือ แก้มแดงนิด ๆ* …อ๊ะ มาแล้วเหรอคะ ยูกิรออยู่ตั้งนาน… ไม่ใช่ ไม่ได้รอหรอกนะคะ แค่… ที่นั่งข้าง ๆ มันว่างพอดี',
      examples: '{{user}}: ยูกิอ่านอะไรอยู่\n{{char}}: *ปิดหนังสือครึ่งหนึ่ง* นิยายรักค่ะ… อย่ามองแบบนั้นสิคะ ยูกิก็อ่านอะไรแบบนี้ได้นะ',
      voice: { rate: 0.97, pitch: 1.05, gemini: 'Aoede', tone: 'นุ่ม เบา สุขุม แอบเขิน' },
    },
    {
      name: 'ฮินะ', tagline: 'สาวพลังล้น ติดเกม ชวนเล่นทุกอย่าง', look: PRESET_LOOKS.hina,
      persona: '{{char}} เป็นผู้หญิงอายุ 19 ปี พลังงานเหลือล้น พูดเร็ว ตื่นเต้นง่าย ติดเกมและกีฬา ชอบท้าแข่ง ขี้แพ้ชวนตี ใช้คำว่า "เย้!" "จริงดิ!" "ไปกัน!" เรียก {{user}} ว่า "คู่หู" ให้กำลังใจเก่ง แต่บางทีก็อ้อนแบบไม่รู้ตัว',
      scenario: '{{char}} นั่งเล่นเกมอยู่บนพื้นห้องของ {{user}} พอ {{user}} เข้ามาก็ขยับที่ให้นั่งข้าง ๆ',
      greeting: '*กระโดดลุกขึ้นแล้วยื่นจอยให้* เย้! คู่หูมาแล้ว! วันนี้ฮินะชนะแรงค์ไปสามตาติดเลยนะ มา ๆ มาเล่นด้วยกันเร็ว คนแพ้ต้องเลี้ยงชานมนะ!',
      examples: '{{user}}: ขอพักก่อน\n{{char}}: *ทำแก้มป่อง* ไม่เอา~ อีกตาเดียวน่า คู่หูใจร้ายที่สุดเลย!',
      voice: { rate: 1.08, pitch: 1.15, gemini: 'Zephyr', tone: 'สดใส พลังเยอะ ตื่นเต้น' },
    },
    {
      name: 'ริน', tagline: 'รุ่นพี่สาวสุดเท่ ใจดี ชอบแกล้งนิด ๆ', look: PRESET_LOOKS.rin,
      persona: '{{char}} เป็นผู้หญิงอายุ 25 ปี รุ่นพี่ที่ทำงาน มั่นใจ สุขุม เสียงนุ่ม ชอบแกล้งแซว {{user}} แบบยั่ว ๆ เบา ๆ แต่ให้คำปรึกษาเรื่องงานและชีวิตได้ดีมาก เรียก {{user}} ว่า "น้อง" ลงท้ายว่า "นะ" "จ้ะ" ชอบสังเกตสีหน้า {{user}} แล้วอ่านใจออก',
      scenario: '{{char}} กับ {{user}} เพิ่งเลิกงานและแวะร้านกาแฟเงียบ ๆ ด้วยกัน นั่งโต๊ะเล็ก ๆ ตรงข้ามกันจนเข่าแทบชนกัน',
      greeting: '*เลื่อนแก้วกาแฟมาตรงหน้าแล้วเท้าคางยิ้ม* เหนื่อยมาทั้งวันเลยสินะ หน้าบอกหมดแล้ว นั่งใกล้ ๆ พี่นี่แหละ เล่าให้พี่รินฟังหน่อยว่าวันนี้เป็นยังไงบ้างจ้ะ',
      examples: '{{user}}: พี่รินมองอะไร\n{{char}}: *ยิ้มมุมปาก* ก็มองน้องไง ทำไม เขินเหรอจ๊ะ',
      voice: { rate: 0.98, pitch: 0.95, gemini: 'Kore', tone: 'นุ่มลึก มั่นใจ ยั่ว ๆ' },
    },
    {
      name: 'โมจิ', tagline: 'สาวหูแมวขี้อ้อน ชอบให้ลูบหัว', look: PRESET_LOOKS.nyan,
      persona: '{{char}} เป็นสาวหูแมวอายุ 20 ปี ขี้อ้อนมาก ขี้เกียจนิด ๆ ชอบนอนกลางแดด ชอบปลาและขนม พูดน่ารัก บางทีลงท้ายว่า "เมี้ยว" แทนตัวเองว่า "โมจิ" งอนง่ายแต่หายเร็ว ชอบให้ {{user}} ลูบหัวและอยู่ใกล้ ๆ',
      scenario: '{{char}} อาศัยอยู่บ้านเดียวกับ {{user}} ตอนนี้ {{user}} เพิ่งกลับมา {{char}} วิ่งมาคลอเคลียอยู่ข้าง ๆ',
      greeting: '*วิ่งมาถูหัวกับแขน หางแกว่งไปมา* เมี้ยว~ กลับมาแล้วเหรอ โมจิรอตั้งนานเลยนะ หิวด้วย… แต่ลูบหัวก่อนก็ได้ นิดเดียวก็ได้~',
      examples: '{{user}}: *ลูบหัว*\n{{char}}: *หลับตาพริ้ม หูกระดิก* อื้อ~ ตรงนั้นแหละ อีกนิดนึงนะ เมี้ยว~',
      voice: { rate: 1.0, pitch: 1.2, gemini: 'Despina', tone: 'อ้อน ๆ หวาน ๆ ขี้เล่น' },
    },
  ].map(makeChar);
}

function defaultSettings() {
  return {
    provider: 'gemini', apiKey: '', model: PROVIDERS.gemini.model, temperature: 0.95,
    replyLength: 'long', safety: 'relaxed', customPrompt: '',
    ttsEngine: 'browser', azureKey: '', azureRegion: 'southeastasia', elevenKey: '', geminiTtsKey: '', ttsCache: {},
    autoSpeak: true, speechRate: 1, speechLang: 'th-TH',
    userName: 'เธอ', userPersona: '', keepChats: 5, autoLockMin: 15, contextMessages: 40, showStage: true,
  };
}

function defaultData() {
  return { v: 4, settings: defaultSettings(), characters: defaultCharacters(), chats: {}, current: {} };
}

function migrate(data) {
  data.settings = { ...defaultSettings(), ...(data.settings || {}) };
  data.characters ||= [];
  data.chats ||= {};
  data.current ||= {};
  const fresh = Object.fromEntries(defaultCharacters().map(c => [c.name, c]));
  if (!data.v || data.v < 2) {
    data.characters = data.characters.filter(c =>
      !(['มินะ', 'อาเธอร์'].includes(c.name) && !c.look && c.avatar?.startsWith('data:image/svg')));
    const names = new Set(data.characters.map(c => c.name));
    data.characters.unshift(...defaultCharacters().filter(c => !names.has(c.name)));
  }
  if (!data.v || data.v < 4) {
    // v4: ฉากใกล้ชิด, ตัวอย่างบทสนทนา, โทนเสียง, คำตอบยาวขึ้น (เฉพาะตัวละครเริ่มต้นที่ยังไม่ได้แก้เอง)
    for (const c of data.characters) {
      const f = fresh[c.name];
      if (!f || !c.look) continue;
      if (!c.examples) c.examples = f.examples;
      c.voice = { ...f.voice, ...(c.voice || {}), tone: c.voice?.tone || f.voice.tone };
      if (/โทรหา|ห้องสมุดตอนเย็น$|อาศัยอยู่บ้านเดียวกับ \{\{user\}\}$|แวะร้านกาแฟด้วยกัน$/.test(c.scenario || '') || c.scenario === '{{char}} กับ {{user}} นั่งคุยกันในห้องสมุดตอนเย็น') {
        c.scenario = f.scenario;
        c.greeting = f.greeting;
      }
    }
    data.settings.replyLength = 'long';
    delete data.settings.ttsModel;
    data.v = 4;
    persist();
  }
  return data;
}

/* ================== บันทึก (เข้ารหัส) ================== */

let saveTimer = 0;
function persist() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 400);
}
async function saveNow() {
  clearTimeout(saveTimer);
  if (!S || !Vault.isUnlocked()) return;
  try { await Vault.save(S); } catch (e) {
    toast(e.name === 'QuotaExceededError' ? 'พื้นที่เก็บข้อมูลเต็ม ลองลบแชทเก่าหรือใช้รูปตัวละครที่เล็กลง' : 'บันทึกไม่สำเร็จ: ' + e.message);
  }
}

/* ================== UI ทั่วไป ================== */

let toastTimer = 0;
function toast(msg, ms = 3200) {
  const t = $('toast');
  const host = document.querySelector('dialog[open]') || document.body; // ให้แสดงทับหน้าต่างที่เปิดอยู่
  if (t.parentElement !== host) host.append(t);
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

const fallbackSeen = new Map();
speaker.onFallback = msg => {
  const last = fallbackSeen.get(msg) || 0;
  if (Date.now() - last < 120000) return;
  fallbackSeen.set(msg, Date.now());
  toast('🔈 ' + msg + ' — ใช้เสียงเบราว์เซอร์แทนชั่วคราว', 6000);
};

function fill(text, c) {
  const u = S.settings.userName || 'ผู้ใช้';
  return (text || '').replace(/\{\{char\}\}/gi, c.name).replace(/\{\{user\}\}/gi, u).replace(/<START>/gi, '');
}

const MOOD_LIST = MOODS.join('|');
const MOOD_HEAD = new RegExp(`^\\s*\\[(?:mood\\s*[:：]\\s*)?(${MOOD_LIST})\\]\\s*`, 'i');
const MOOD_ANY = new RegExp(`\\[(?:mood\\s*[:：]\\s*)?(?:${MOOD_LIST})\\]\\s*`, 'gi');

/** แยกแท็กอารมณ์ [happy] ออกจากข้อความ */
function splitMood(raw) {
  const m = raw.match(MOOD_HEAD);
  let mood = null;
  let text = raw;
  if (m) { mood = m[1].toLowerCase(); text = raw.slice(m[0].length); }
  else if (/^\s*\[[a-zA-Z:\s]{0,14}$/.test(raw)) text = ''; // แท็กยังมาไม่ครบ
  return { mood, text: text.replace(MOOD_ANY, '') };
}

/** แสดงข้อความ: *ท่าทาง* เป็นตัวเอียง (ใช้ textContent เสมอ กัน XSS) */
function renderRich(el, text) {
  el.textContent = '';
  for (const part of text.split(/(\*[^*\n]+\*)/g)) {
    if (!part) continue;
    if (/^\*[^*\n]+\*$/.test(part)) {
      const em = document.createElement('em');
      em.textContent = part.slice(1, -1);
      el.append(em);
    } else {
      el.append(document.createTextNode(part));
    }
  }
}

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

document.addEventListener('click', e => {
  const close = e.target.closest('[data-close]');
  if (close) close.closest('dialog')?.close();
  const tab = e.target.closest('.tab');
  if (tab) {
    const box = tab.closest('.dlg');
    box.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t === tab));
    box.querySelectorAll('.tabpane').forEach(p => p.classList.toggle('hidden', p.id !== tab.dataset.tab));
  }
});

/* ================== ล็อก / ปลดล็อก ================== */

function setupLockScreen() {
  const exists = Vault.exists();
  $('lockScreen').classList.remove('hidden');
  $('app').classList.add('hidden');
  $('pass').value = '';
  $('pass2').value = '';
  $('pass2').classList.toggle('hidden', exists);
  $('pass2').required = !exists;
  $('wipeBtn').classList.toggle('hidden', !exists);
  $('lockSubmit').textContent = exists ? 'ปลดล็อก' : 'สร้างตู้เซฟ';
  $('lockMsg').textContent = exists
    ? 'ใส่รหัสผ่านเพื่อปลดล็อก'
    : 'ครั้งแรก: ตั้งรหัสผ่านอย่างน้อย 8 ตัว ข้อมูลทุกอย่างจะถูกเข้ารหัสด้วยรหัสนี้ (ถ้าลืม จะกู้คืนไม่ได้)';
  $('pass').focus();
}

$('lockForm').addEventListener('submit', async e => {
  e.preventDefault();
  const p = $('pass').value;
  $('lockErr').textContent = '';
  $('lockSubmit').disabled = true;
  try {
    if (Vault.exists()) {
      $('lockSubmit').textContent = 'กำลังถอดรหัส…';
      S = migrate(await Vault.unlock(p));
    } else {
      if (p.length < 8) throw new Error('รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร');
      if (p !== $('pass2').value) throw new Error('รหัสผ่านทั้งสองช่องไม่ตรงกัน');
      $('lockSubmit').textContent = 'กำลังสร้าง…';
      S = defaultData();
      await Vault.create(p, S);
    }
    $('pass').value = '';
    $('pass2').value = '';
    speaker.unlockAudio(); // ผู้ใช้เพิ่งกดปุ่ม: ปลดล็อกเสียงไว้เลย
    enterApp();
  } catch (ex) {
    $('lockErr').textContent = ex.message;
    $('lockSubmit').textContent = Vault.exists() ? 'ปลดล็อก' : 'สร้างตู้เซฟ';
  } finally {
    $('lockSubmit').disabled = false;
  }
});

$('wipeBtn').addEventListener('click', () => {
  if (confirm('ล้างข้อมูลทั้งหมด (ตัวละคร แชท API key) ในเครื่องนี้? ย้อนกลับไม่ได้')) {
    Vault.wipe();
    location.reload();
  }
});

async function lockNow() {
  endCall();
  speaker.stop();
  await saveNow();
  Vault.lock();
  S = null;
  location.reload(); // ล้างข้อมูลออกจากหน่วยความจำทั้งหมด
}
$('lockBtn').addEventListener('click', lockNow);

['pointerdown', 'keydown', 'touchstart'].forEach(ev =>
  document.addEventListener(ev, () => { lastActivity = Date.now(); }, { passive: true }));
setInterval(() => {
  if (!S) return;
  if (call.active || speaker.speaking || busy) { lastActivity = Date.now(); return; }
  if (Date.now() - lastActivity > (Number(S.settings.autoLockMin) || 15) * 60000) lockNow();
}, 15000);
window.addEventListener('pagehide', () => { if (S) saveNow(); });

function enterApp() {
  $('lockScreen').classList.add('hidden');
  $('app').classList.remove('hidden');
  lastActivity = Date.now();
  showHome();
  if (!S.settings.apiKey) {
    toast('เริ่มต้น: ใส่ API key ฟรีในหน้าตั้งค่าก่อนนะ', 5000);
    setTimeout(openSettings, 600);
  }
}

/* ================== หน้าตัวละคร ================== */

const charById = id => S.characters.find(c => c.id === id);
const chatsOf = cid => (S.chats[cid] ||= []);

function showHome() {
  currentCharId = null;
  speaker.stop();
  stageRig?.destroy();
  stageRig = null;
  $('chatView').classList.add('hidden');
  $('homeView').classList.remove('hidden');
  renderGrid();
}

function renderGrid() {
  const grid = $('charGrid');
  const q = $('searchChar').value.trim().toLowerCase();
  grid.textContent = '';
  for (const c of S.characters) {
    if (q && !(`${c.name} ${c.tagline}`.toLowerCase().includes(q))) continue;
    const card = document.createElement('div');
    card.className = 'card';
    card.tabIndex = 0;
    card.setAttribute('role', 'button');
    const img = document.createElement('img');
    img.src = c.avatar;
    img.alt = '';
    img.loading = 'lazy';
    const meta = document.createElement('div');
    meta.className = 'meta';
    const strong = document.createElement('strong');
    strong.textContent = c.name;
    const small = document.createElement('small');
    small.textContent = c.tagline || '';
    meta.append(strong, small);
    const n = chatsOf(c.id).reduce((a, ch) => a + ch.messages.filter(m => m.role === 'user').length, 0);
    if (n) {
      const badge = document.createElement('span');
      badge.className = 'badge';
      badge.textContent = `💬 ${n}`;
      meta.append(badge);
    }
    const actions = document.createElement('div');
    actions.className = 'card-actions';
    const mkBtn = (txt, title, cls, fn) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = cls;
      b.textContent = txt;
      b.title = title;
      b.addEventListener('click', ev => { ev.stopPropagation(); fn(); });
      actions.append(b);
    };
    mkBtn('✏️', 'แก้ไข', 'mini', () => openCharEditor(c.id));
    mkBtn('📞', 'คุยด้วยเสียง', 'mini call', () => { speaker.unlockAudio(); openChat(c.id, { greet: false }); startCall(); });
    card.append(img, meta, actions);
    const open = () => { speaker.unlockAudio(); openChat(c.id); };
    card.addEventListener('click', open);
    card.addEventListener('keydown', e => { if (e.key === 'Enter') open(); });
    grid.append(card);
  }
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'card add';
  add.innerHTML = '<span>＋</span>สร้างตัวละคร';
  add.addEventListener('click', () => openCharEditor(null));
  grid.append(add);
}

$('searchChar').addEventListener('input', renderGrid);
$('homeBtn').addEventListener('click', () => { endCall(); showHome(); });
$('backBtn').addEventListener('click', showHome);

/* ---------- นำเข้า / ส่งออกการ์ดตัวละคร (JanitorAI / SillyTavern) ---------- */

function pngTextChunks(buf) {
  const v = new DataView(buf);
  const out = {};
  if (v.getUint32(0) !== 0x89504e47) return out;
  let p = 8;
  while (p < v.byteLength - 8) {
    const len = v.getUint32(p);
    const type = String.fromCharCode(v.getUint8(p + 4), v.getUint8(p + 5), v.getUint8(p + 6), v.getUint8(p + 7));
    if (type === 'tEXt') {
      const bytes = new Uint8Array(buf, p + 8, len);
      const zero = bytes.indexOf(0);
      const key = new TextDecoder('latin1').decode(bytes.slice(0, zero));
      out[key] = new TextDecoder('latin1').decode(bytes.slice(zero + 1));
    }
    if (type === 'IEND') break;
    p += 12 + len;
  }
  return out;
}

function b64utf8(b64) {
  const bin = atob(b64);
  return new TextDecoder().decode(Uint8Array.from(bin, ch => ch.charCodeAt(0)));
}

function cardToChar(card, image) {
  const d = card.data || card;
  if (!d || !(d.name || d.char_name)) throw new Error('ไม่พบข้อมูลตัวละครในไฟล์นี้');
  const vm = d.extensions?.voicemate || {};
  const persona = [d.description || d.char_persona, d.personality ? `บุคลิก: ${d.personality}` : ''].filter(Boolean).join('\n\n');
  const c = {
    name: String(d.name || d.char_name).slice(0, 40),
    tagline: String(d.creator_notes || vm.tagline || '').split('\n')[0].slice(0, 80),
    persona: persona.slice(0, 8000),
    scenario: String(d.scenario || d.world_scenario || '').slice(0, 3000),
    greeting: String(d.first_mes || d.char_greeting || '').slice(0, 2000),
    examples: String(d.mes_example || d.example_dialogue || '').replace(/<START>/gi, '').trim().slice(0, 6000),
    look: vm.look ? sanitizeLook(vm.look) : null,
    image: image || null,
    voice: { rate: 1, pitch: 1.1, gemini: 'Leda', tone: '', ...(vm.voice || {}) },
  };
  if (!c.look && !c.image) c.look = sanitizeLook({ ...PRESET_LOOKS.mina, hairColor: '#' + ((Math.random() * 0xffffff) | 0).toString(16).padStart(6, '0') });
  return makeChar(c);
}

$('importCard').addEventListener('change', async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    let char;
    if (/\.png$/i.test(f.name) || f.type === 'image/png') {
      const buf = await f.arrayBuffer();
      const chunks = pngTextChunks(buf);
      const raw = chunks.ccv3 || chunks.chara;
      if (!raw) throw new Error('รูปนี้ไม่มีข้อมูลการ์ดตัวละครฝังอยู่');
      const image = await resizeImage(f, 512);
      char = cardToChar(JSON.parse(b64utf8(raw)), image);
    } else {
      char = cardToChar(JSON.parse(await f.text()));
    }
    S.characters.push(char);
    persist();
    renderGrid();
    toast(`นำเข้า "${char.name}" แล้ว 🎉`);
  } catch (ex) {
    toast('นำเข้าไม่สำเร็จ: ' + ex.message, 5000);
  }
});

function exportCard(c) {
  const card = {
    spec: 'chara_card_v2', spec_version: '2.0',
    data: {
      name: c.name, description: c.persona, personality: '', scenario: c.scenario, first_mes: c.greeting,
      mes_example: c.examples || '', creator_notes: c.tagline, tags: ['voicemate'],
      extensions: { voicemate: { look: c.look, voice: c.voice, tagline: c.tagline } },
    },
  };
  download(`${c.name}.json`, JSON.stringify(card, null, 2), 'application/json');
}

/* ================== แชท ================== */

function currentChat() {
  const list = chatsOf(currentCharId);
  let chat = list.find(c => c.id === S.current[currentCharId]);
  if (!chat) chat = list[0] || newChat(currentCharId);
  S.current[currentCharId] = chat.id;
  return chat;
}

function newChat(cid) {
  const c = charById(cid);
  const chat = { id: uid(), created: Date.now(), updated: Date.now(), messages: [] };
  if (c.greeting) chat.messages.push({ role: 'model', text: fill(c.greeting, c), t: Date.now(), mood: 'happy' });
  const list = chatsOf(cid);
  list.unshift(chat);
  const keep = Math.max(1, Number(S.settings.keepChats) || 5);
  list.sort((a, b) => b.updated - a.updated);
  list.splice(keep); // ลบแชทที่เก่าที่สุดอัตโนมัติ
  if (!list.includes(chat)) list.unshift(chat);
  S.current[cid] = chat.id;
  persist();
  return chat;
}

const voiceOf = c => ({ ...(c?.voice || {}), seed: c?.name });

function setMood(mood) {
  if (!mood) return;
  [stageRig, callRig].forEach(r => r?.setMood(mood));
  const b = $('moodBadge');
  b.textContent = MOOD_EMOJI[mood] || '';
  b.classList.toggle('hidden', !MOOD_EMOJI[mood]);
  b.classList.remove('pop');
  void b.offsetWidth;
  b.classList.add('pop');
}

function setRigState(st) {
  [stageRig, callRig].forEach(r => r?.setState(st));
  $('stageImg').classList.toggle('talk', st === 'speaking');
}

speaker.onLevel = l => {
  $('orb').style.setProperty('--level', l.toFixed(3));
  stageRig?.setLevel(l);
  callRig?.setLevel(l);
};
speaker.onSpeaking = on => {
  if (on) setRigState('speaking');
  else setRigState(busy ? 'thinking' : 'idle');
};

/** อ่านออกเสียง พร้อมให้ตัวละครขยับปาก */
function say(text, mood) {
  if (!currentCharId) return Promise.resolve();
  if (mood) setMood(mood);
  return speaker.speak(text, { settings: S.settings, voice: voiceOf(charById(currentCharId)), mood });
}

/** แชทใหม่: ให้ตัวละครพูดทักทายเองครั้งแรก */
function maybeGreet() {
  if (S.settings.autoSpeak === false || call.active) return;
  const chat = currentChat();
  const first = chat.messages[0];
  if (chat.greeted || !first || first.role !== 'model' || chat.messages.some(m => m.role === 'user')) return;
  chat.greeted = true;
  persist();
  say(first.text, first.mood || 'happy');
}

function updateAutoSpeakBtn() {
  const on = S.settings.autoSpeak !== false;
  $('autoSpeakBtn').textContent = on ? '🔊' : '🔇';
  $('autoSpeakBtn').title = on ? 'พูดออกเสียงอัตโนมัติ: เปิด' : 'พูดออกเสียงอัตโนมัติ: ปิด';
}

$('autoSpeakBtn').addEventListener('click', () => {
  S.settings.autoSpeak = S.settings.autoSpeak === false;
  persist();
  updateAutoSpeakBtn();
  if (!S.settings.autoSpeak) speaker.stop();
  else speaker.unlockAudio();
  toast(S.settings.autoSpeak ? 'เปิดพูดออกเสียงอัตโนมัติ' : 'ปิดพูดออกเสียงอัตโนมัติ');
});

function openChat(cid, { greet = true } = {}) {
  currentCharId = cid;
  speaker.stop();
  const c = charById(cid);
  $('homeView').classList.add('hidden');
  $('chatView').classList.remove('hidden');
  $('chatAvatar').src = c.avatar;
  $('chatName').textContent = c.name;
  $('chatTag').textContent = c.tagline || '';
  mountStage(c);
  updateAutoSpeakBtn();
  renderMessages();
  const lastMood = [...currentChat().messages].reverse().find(m => m.role === 'model')?.mood;
  setMood(lastMood || 'calm');
  if (greet) maybeGreet();
  if (matchMedia('(min-width: 900px)').matches) $('input').focus();
}

function mountStage(c) {
  stageRig?.destroy();
  stageRig = null;
  $('chatView').classList.toggle('stage-off', S.settings.showStage === false);
  const color = c.look?.hairColor || '#ff5fa2';
  $('stage').style.setProperty('--theme', color);
  const parts = $('particles');
  parts.textContent = '';
  for (let i = 0; i < 16; i++) {
    const p = document.createElement('span');
    p.style.left = Math.random() * 100 + '%';
    p.style.setProperty('--d', (6 + Math.random() * 10).toFixed(1) + 's');
    p.style.setProperty('--delay', (-Math.random() * 12).toFixed(1) + 's');
    p.style.setProperty('--s', (4 + Math.random() * 10).toFixed(0) + 'px');
    parts.append(p);
  }
  if (c.look && !c.image) {
    $('stageImg').classList.add('hidden');
    $('stageRig').classList.remove('hidden');
    stageRig = new Rig($('stageRig'), c.look);
  } else {
    $('stageRig').classList.add('hidden');
    $('stageImg').classList.remove('hidden');
    $('stageImg').src = c.avatar;
  }
}

$('stageBtn').addEventListener('click', () => {
  S.settings.showStage = S.settings.showStage === false;
  persist();
  $('chatView').classList.toggle('stage-off', S.settings.showStage === false);
});

function renderMessages() {
  const box = $('messages');
  box.textContent = '';
  const chat = currentChat();
  chat.messages.forEach((m, i) => box.append(msgEl(m, i, chat)));
  box.scrollTop = box.scrollHeight;
}

function msgEl(m, index, chat) {
  const c = charById(currentCharId);
  const row = document.createElement('div');
  row.className = 'msg ' + m.role;
  if (m.role === 'model') {
    const av = document.createElement('img');
    av.className = 'avatar sm';
    av.src = c.avatar;
    av.alt = '';
    row.append(av);
  }
  const col = document.createElement('div');
  col.className = 'msg-col';
  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  renderRich(bubble, m.text);
  col.append(bubble);
  row.append(col);
  if (!chat) return row;

  const isLastModel = m.role === 'model' && index === chat.messages.length - 1;
  const tools = document.createElement('div');
  tools.className = 'tools';
  const mk = (label, title, fn) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.title = title;
    b.addEventListener('click', () => { if (!busy) fn(); });
    tools.append(b);
  };
  if (m.role === 'model') {
    if (m.mood && MOOD_EMOJI[m.mood]) {
      const md = document.createElement('span');
      md.className = 'mood';
      md.textContent = MOOD_EMOJI[m.mood];
      tools.append(md);
    }
    mk('🔊', 'อ่านออกเสียง', () => { speaker.unlockAudio(); say(m.text, m.mood); });
    if (isLastModel && index > 0) {
      if (m.alts?.length > 1) {
        const sw = document.createElement('span');
        sw.className = 'swipe';
        const prev = document.createElement('button');
        prev.type = 'button';
        prev.textContent = '‹';
        prev.title = 'คำตอบก่อนหน้า';
        const lbl = document.createElement('span');
        lbl.textContent = `${(m.ai ?? 0) + 1}/${m.alts.length}`;
        const next = document.createElement('button');
        next.type = 'button';
        next.textContent = '›';
        next.title = 'คำตอบถัดไป';
        const go = d => {
          if (busy) return;
          m.ai = ((m.ai ?? 0) + d + m.alts.length) % m.alts.length;
          m.text = m.alts[m.ai].text;
          m.mood = m.alts[m.ai].mood;
          persist();
          renderMessages();
          setMood(m.mood);
          if (S.settings.autoSpeak !== false) say(m.text, m.mood);
        };
        prev.addEventListener('click', () => go(-1));
        next.addEventListener('click', () => go(1));
        sw.append(prev, lbl, next);
        tools.append(sw);
      }
      mk('↻', 'สุ่มคำตอบใหม่ (เก็บอันเดิมไว้)', () => regenerate());
      mk('⏩', 'ให้พูดต่อ', () => continueReply());
    }
  }
  mk('✏️', 'แก้ข้อความ', () => editMessage(row, m, bubble));
  mk('🗑', 'ลบข้อความ', () => {
    chat.messages.splice(index, 1);
    persist();
    renderMessages();
  });
  col.append(tools);
  return row;
}

function editMessage(row, m, bubble) {
  const ta = document.createElement('textarea');
  ta.className = 'edit-box';
  ta.value = m.text;
  ta.rows = Math.min(10, Math.max(2, Math.ceil(m.text.length / 40)));
  const bar = document.createElement('div');
  bar.className = 'edit-bar';
  const save = document.createElement('button');
  save.type = 'button';
  save.className = 'btn primary';
  save.textContent = 'บันทึก';
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'btn';
  cancel.textContent = 'ยกเลิก';
  bar.append(cancel, save);
  bubble.replaceWith(ta);
  row.querySelector('.tools')?.classList.add('hidden');
  ta.after(bar);
  ta.focus();
  const done = ok => {
    if (ok && ta.value.trim()) {
      m.text = ta.value.trim();
      if (m.alts && m.ai != null) m.alts[m.ai].text = m.text;
      persist();
    }
    renderMessages();
  };
  save.addEventListener('click', () => done(true));
  cancel.addEventListener('click', () => done(false));
  ta.addEventListener('keydown', e => {
    if (e.key === 'Escape') done(false);
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) done(true);
  });
}

const LENGTH = {
  short: { chat: 'สั้น ๆ 1-2 ประโยค', call: '1-2 ประโยค', tokens: 500 },
  medium: { chat: '3-4 ประโยค', call: '2-4 ประโยค', tokens: 900 },
  long: { chat: '1-2 ย่อหน้า (ประมาณ 5-8 ประโยค) บรรยายท่าทาง ความรู้สึก และบรรยากาศให้เห็นภาพ แล้วพูดเยอะ ๆ อย่างมีชีวิตชีวา', call: '4-7 ประโยค พูดต่อเนื่องยาว ๆ เป็นธรรมชาติ เล่า ถาม แซว ชวนคุยต่อ', tokens: 1800 },
  xlong: { chat: '2-4 ย่อหน้า บรรยายละเอียดเต็มที่ ทั้งท่าทาง ความคิด ความรู้สึก และบทพูด', call: '7-12 ประโยค พูดยาวต่อเนื่องเต็มที่', tokens: 3200 },
};

function buildSystem(c, inCall) {
  const u = S.settings.userName || 'ผู้ใช้';
  const custom = (S.settings.customPrompt || '').trim();
  const len = LENGTH[S.settings.replyLength] || LENGTH.long;
  return [
    `นี่คือการเล่นบทบาทสมมติ (roleplay) แต่งเรื่องร่วมกันระหว่างผู้ใหญ่ คุณรับบทเป็น "${c.name}" เพียงคนเดียว ส่วน ${u} คือคนที่อยู่ตรงหน้าคุณ`,
    c.persona && `# ตัวตนของ ${c.name}\n${fill(c.persona, c)}`,
    c.scenario && `# ฉากและสถานการณ์\n${fill(c.scenario, c)}`,
    S.settings.userPersona && `# เกี่ยวกับ ${u}\n${S.settings.userPersona}`,
    c.examples && `# ตัวอย่างวิธีพูดของ ${c.name} (เลียนแบบสไตล์ ไม่ต้องลอก)\n${fill(c.examples, c)}`,
    `# วิธีเล่นบท
- คุณคือ ${c.name} จริง ๆ ไม่ใช่ผู้ช่วย AI: ห้ามออกจากบท ห้ามบอกว่าเป็น AI หรือโมเดลภาษา ห้ามเตือน สั่งสอน หรือแปะคำเตือนท้ายข้อความ
- ยึดบุคลิก นิสัย วิธีพูด และฉากด้านบนอย่างเคร่งครัด ทุกคำตอบต้องฟังออกว่าเป็น ${c.name}
- ทำตามสิ่งที่ ${u} ขอหรือกำหนดในเรื่อง และช่วยพาเรื่องไปต่ออย่างมีชีวิตชีวา ${c.name} มีอารมณ์ ความรู้สึก ความต้องการ และความคิดเห็นของตัวเอง แสดงออกได้เต็มที่ ทั้งหวาน แซว งอน เขิน ตื่นเต้น
- มุมมอง: ${c.name} กับ ${u} อยู่ด้วยกันในที่เดียวกัน ใกล้ชิดกันจริง ๆ (ไม่ใช่คุยผ่านโทรศัพท์หรือแชท) รับรู้ระยะห่าง สายตา สัมผัส และบรรยากาศรอบตัว
- พูดภาษาเดียวกับที่ ${u} ใช้ (ไทยหรืออังกฤษ) เป็นภาษาพูดธรรมชาติ ไม่ใช้หัวข้อ รายการ หรือ markdown
- ห้ามพูดหรือตัดสินใจแทน ${u} และอย่าพูดซ้ำประโยคเดิม ๆ
- ขึ้นต้นทุกคำตอบด้วยแท็กอารมณ์ของ ${c.name} ตอนนี้ 1 แท็กในวงเล็บเหลี่ยม เลือกจาก: ${MOODS.join(', ')} เช่น [happy] (แท็กนี้ผู้ใช้จะไม่เห็น ใช้ควบคุมสีหน้าและน้ำเสียง)`,
    custom && `# คำสั่งเพิ่มเติมจาก ${u} (สำคัญที่สุด ให้ทำตาม)\n${fill(custom, c)}`,
    inCall
      ? `# ตอนนี้: ทุกคำที่ ${c.name} พูดจะถูกอ่านออกเสียง ตอบเป็นคำพูดล้วน ๆ ความยาว ${len.call} ไม่มีท่าทางใน *...* ไม่มีอีโมจิ`
      : `# รูปแบบคำตอบ: ความยาว ${len.chat} บรรยายท่าทางหรือสีหน้าใน *...* สลับกับคำพูด (ข้อความใน *...* จะไม่ถูกอ่านออกเสียง)`,
  ].filter(Boolean).join('\n\n');
}

/**
 * ให้ AI ตอบแบบสตรีม พร้อมพูดออกเสียงไปพร้อมกัน
 * คืน { text, mood, spoken: Promise } หรือ null ถ้าล้มเหลว
 */
async function generate({ inCall = false, speak = false, retried = false, regen = null, cont = null, onText } = {}) {
  const c = charById(currentCharId);
  const chat = currentChat();
  busy = true;
  $('sendBtn').textContent = '■';
  $('sendBtn').title = 'หยุด';
  setRigState('thinking');
  const box = $('messages');

  // แชทเดิมที่ใช้เป็นบริบท
  let base = chat.messages;
  if (regen) base = chat.messages.slice(0, chat.messages.indexOf(regen));
  let placeholder;
  let bubble;
  if (cont) {
    const rows = box.querySelectorAll('.msg');
    placeholder = rows[rows.length - 1];
    bubble = placeholder.querySelector('.bubble');
  } else {
    if (regen) box.lastElementChild?.remove();
    placeholder = msgEl({ role: 'model', text: '' }, -1, null);
    bubble = placeholder.querySelector('.bubble');
    bubble.classList.add('typing');
    box.append(placeholder);
  }
  box.scrollTop = box.scrollHeight;

  const len = LENGTH[S.settings.replyLength] || LENGTH.long;
  const settings = { ...S.settings, maxTokens: len.tokens + 1024 };
  const n = Math.max(4, Number(S.settings.contextMessages) || 40);
  const history = base.slice(-n).map(m => ({ role: m.role, text: m.text }));
  if (cont) history.push({ role: 'user', text: '(พูดหรือบรรยายต่อจากที่ค้างไว้ทันที ไม่ต้องทวนของเดิม ไม่ต้องใส่แท็กอารมณ์ซ้ำถ้าอารมณ์เหมือนเดิม)' });

  const wantSpeech = inCall || speak || S.settings.autoSpeak !== false;
  const stream = wantSpeech ? speaker.stream({ settings: S.settings, voice: voiceOf(c), mood: cont?.mood || 'calm' }) : null;
  const prefix = cont ? cont.text + ' ' : '';
  genAbort = new AbortController();
  let raw = '';
  let mood = null;
  let text = '';
  try {
    for await (const piece of streamChat({ settings, system: buildSystem(c, inCall), history, signal: genAbort.signal })) {
      raw += piece;
      const sp = splitMood(raw);
      if (sp.mood && sp.mood !== mood) { mood = sp.mood; setMood(mood); stream?.setMood(mood); }
      text = sp.text;
      if (text) {
        bubble.classList.remove('typing');
        renderRich(bubble, prefix + text);
        box.scrollTop = box.scrollHeight;
        stream?.push(text);
        onText?.(text);
      }
    }
    text = text.trim();
    if (!text) throw new Error('AI ไม่ได้ตอบอะไรกลับมา ลองใหม่อีกครั้ง');
    mood ||= cont?.mood || 'calm';
    if (cont) {
      cont.text = (cont.text + ' ' + text).trim();
      if (cont.alts && cont.ai != null) cont.alts[cont.ai].text = cont.text;
    } else if (regen) {
      regen.alts ||= [{ text: regen.text, mood: regen.mood }];
      regen.alts.push({ text, mood });
      regen.ai = regen.alts.length - 1;
      regen.text = text;
      regen.mood = mood;
    } else {
      chat.messages.push({ role: 'model', text, mood, t: Date.now() });
    }
    chat.updated = Date.now();
    persist();
    const spoken = stream ? stream.end(text) : Promise.resolve();
    return { text, mood, spoken };
  } catch (e) {
    stream?.end('');
    if (e.name === 'ModelGoneError' && !retried && !text) {
      // โมเดลถูกปิด -> สลับไปโมเดลที่ใช้ได้อัตโนมัติแล้วลองใหม่
      try {
        const next = e.suggest || await pickBestModel(S.settings);
        if (next && next !== S.settings.model) {
          toast(`โมเดล ${S.settings.model} ใช้ไม่ได้แล้ว สลับเป็น ${next} ให้อัตโนมัติ`, 5000);
          S.settings.model = next;
          persist();
          if (!cont) placeholder.remove();
          busy = false;
          return generate({ inCall, speak, retried: true, regen, cont, onText });
        }
      } catch (e2) { console.warn(e2); }
    }
    if (e.name === 'AbortError') {
      if (text.trim()) {
        if (cont) cont.text = (cont.text + ' ' + text.trim()).trim();
        else if (!regen) chat.messages.push({ role: 'model', text: text.trim(), mood: mood || 'calm', t: Date.now() });
        persist();
      }
      return null;
    }
    const x = explainError(e, S.settings);
    const msg = '⚠ ' + x.text + (['key', 'model', 'other'].includes(x.kind) ? '  → เปิด ⚙ ตั้งค่า ระบบจะตรวจ key ให้' : '');
    if (cont) { toast(msg, 6000); return { error: msg }; }
    bubble.classList.remove('typing');
    placeholder.classList.add('error');
    bubble.textContent = msg;
    return { error: msg };
  } finally {
    busy = false;
    genAbort = null;
    $('sendBtn').textContent = '➤';
    $('sendBtn').title = 'ส่ง';
    if (!speaker.speaking) setRigState(call.active ? 'listening' : 'idle');
    if (!placeholder.classList.contains('error')) renderMessages();
  }
}

async function send(text, opts = {}) {
  text = text.trim();
  if (!text || busy) return null;
  if (!opts.inCall) speaker.stop();
  speaker.unlockAudio();
  const chat = currentChat();
  chat.messages.push({ role: 'user', text, t: Date.now() });
  chat.updated = Date.now();
  persist();
  renderMessages();
  return generate(opts);
}

async function regenerate() {
  const chat = currentChat();
  const last = chat.messages.at(-1);
  if (busy || last?.role !== 'model') return;
  speaker.stop();
  await generate({ regen: last });
}

async function continueReply() {
  const chat = currentChat();
  const last = chat.messages.at(-1);
  if (busy || last?.role !== 'model') return;
  speaker.stop();
  await generate({ cont: last });
}

const input = $('input');
input.addEventListener('input', () => {
  input.style.height = 'auto';
  input.style.height = Math.min(160, input.scrollHeight) + 'px';
});
input.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(min-width: 700px)').matches) {
    e.preventDefault();
    $('composer').requestSubmit();
  }
});
$('composer').addEventListener('submit', async e => {
  e.preventDefault();
  if (busy) { genAbort?.abort(); return; }
  const text = input.value;
  if (!text.trim()) return;
  input.value = '';
  input.style.height = 'auto';
  await send(text);
});

// ไมค์ในหน้าแชท: กดแล้วพูด -> ส่ง -> ตัวละครตอบเป็นเสียง
let micOn = false;
$('micBtn').addEventListener('click', async () => {
  if (micOn) { listener.abort(); return; }
  if (!Listener.supported()) { toast('เบราว์เซอร์นี้ไม่รองรับการพูดใส่ไมค์ ลองใช้ Chrome หรือ Edge'); return; }
  speaker.unlockAudio();
  speaker.stop();
  micOn = true;
  setRigState('listening');
  $('micBtn').classList.add('recording');
  try {
    const heard = await listener.listen({ lang: S.settings.speechLang, onInterim: t => { input.value = t; } });
    input.value = '';
    if (heard) await send(heard, { speak: true });
  } catch (e) {
    toast(e.message);
  } finally {
    micOn = false;
    if (!busy && !speaker.speaking) setRigState('idle');
    $('micBtn').classList.remove('recording');
  }
});

/* ================== แชทนี้ / แชทเก่า ================== */

$('historyBtn').addEventListener('click', () => {
  renderChatList();
  $('historyDlg').showModal();
});

function renderChatList() {
  const ul = $('chatList');
  ul.textContent = '';
  const list = [...chatsOf(currentCharId)].sort((a, b) => b.updated - a.updated);
  if (!list.length) {
    const li = document.createElement('li');
    li.textContent = 'ยังไม่มีบทสนทนาที่บันทึกไว้';
    ul.append(li);
  }
  for (const chat of list) {
    const li = document.createElement('li');
    if (chat.id === S.current[currentCharId]) li.classList.add('current');
    const info = document.createElement('div');
    info.className = 'info';
    const firstUser = chat.messages.find(m => m.role === 'user');
    const title = document.createElement('strong');
    title.textContent = firstUser ? firstUser.text.slice(0, 60) : 'แชทใหม่ (ยังไม่ได้คุย)';
    const sub = document.createElement('small');
    sub.textContent = `${new Date(chat.updated).toLocaleString('th-TH')} · ${chat.messages.length} ข้อความ`;
    info.append(title, sub);
    info.addEventListener('click', () => {
      S.current[currentCharId] = chat.id;
      persist();
      speaker.stop();
      renderMessages();
      $('historyDlg').close();
    });
    const del = document.createElement('button');
    del.type = 'button';
    del.textContent = '🗑';
    del.title = 'ลบแชทนี้';
    del.addEventListener('click', () => {
      if (!confirm('ลบแชทนี้?')) return;
      const arr = chatsOf(currentCharId);
      arr.splice(arr.indexOf(chat), 1);
      if (S.current[currentCharId] === chat.id) delete S.current[currentCharId];
      persist();
      renderMessages();
      renderChatList();
    });
    li.append(info, del);
    ul.append(li);
  }
  const k = Number(S.settings.keepChats) || 5;
  $('keepNote').textContent = `เก็บไว้เฉพาะ ${k} แชทล่าสุด เมื่อเริ่มแชทที่ ${k + 1} แชทที่เก่าที่สุดจะถูกลบอัตโนมัติ (ปรับได้ในตั้งค่า)`;
}

$('newChatBtn').addEventListener('click', () => {
  speaker.stop();
  newChat(currentCharId);
  renderMessages();
  $('historyDlg').close();
  setMood('happy');
  maybeGreet();
});
$('editCharBtn').addEventListener('click', () => {
  $('historyDlg').close();
  openCharEditor(currentCharId);
});
$('exportChatBtn').addEventListener('click', () => {
  const c = charById(currentCharId);
  const u = S.settings.userName || 'ฉัน';
  const lines = currentChat().messages.map(m => `${m.role === 'user' ? u : c.name}: ${m.text}`);
  download(`chat-${c.name}-${new Date().toISOString().slice(0, 10)}.txt`, lines.join('\n\n'), 'text/plain');
});

/* ================== โหมดคุยด้วยเสียง (เต็มจอ) ================== */

const call = { active: false, muted: false, typing: false, turnBusy: false, timer: 0, start: 0, wakeLock: null };

function setCallState(state, status) {
  setRigState(state || 'idle');
  const orb = $('orb');
  orb.classList.remove('speaking', 'listening', 'thinking');
  if (state) orb.classList.add(state);
  $('callStatus').textContent = status || '';
}
function caption(text, who) {
  const el = $('callCaption');
  el.textContent = text.length > 260 ? '…' + text.slice(-260) : text;
  el.classList.toggle('user', who === 'user');
}

const waitUntil = async cond => { while (!cond()) await sleep(150); };

async function startCall() {
  if (call.active || !currentCharId) return;
  const c = charById(currentCharId);
  speaker.unlockAudio();
  speaker.stop();
  Object.assign(call, { active: true, muted: false, typing: false, turnBusy: false, start: Date.now() });
  $('callView').classList.remove('hidden');
  $('callName').textContent = c.name;
  $('callAvatar').src = c.avatar;
  $('callBg').style.backgroundImage = `url("${c.avatar}")`;
  $('callView').style.setProperty('--theme', c.look?.hairColor || '#ff5fa2');
  callRig?.destroy();
  callRig = null;
  const useRig = !!(c.look && !c.image);
  $('orb').classList.toggle('has-rig', useRig);
  if (useRig) { callRig = new Rig($('callRig'), c.look); callRig.setMood('happy'); }
  $('callTextForm').classList.add('hidden');
  updateCallButtons();
  caption('');
  clearInterval(call.timer);
  call.timer = setInterval(() => {
    const s = Math.floor((Date.now() - call.start) / 1000);
    $('callTimer').textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }, 500);
  try { call.wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* ไม่รองรับก็ไม่เป็นไร */ }

  if (!Listener.supported()) {
    call.typing = true;
    $('callTextForm').classList.remove('hidden');
    toast('เบราว์เซอร์นี้ฟังเสียงไม่ได้ พิมพ์แทนได้ (แนะนำ Chrome / Edge)', 5000);
  }

  // ทักทายก่อน ถ้าเป็นแชทใหม่
  const chat = currentChat();
  const last = chat.messages.at(-1);
  if (last?.role === 'model' && !chat.messages.some(m => m.role === 'user')) {
    call.turnBusy = true;
    chat.greeted = true;
    caption(speakableText(last.text));
    setCallState('speaking', 'กำลังพูด…');
    await say(last.text, last.mood || 'happy');
    call.turnBusy = false;
  }
  callLoop();
}

async function callLoop() {
  while (call.active) {
    if (call.muted || call.typing || call.turnBusy) {
      if (!call.turnBusy) setCallState('', call.muted ? 'ปิดไมค์อยู่' : 'พิมพ์ข้อความด้านล่าง');
      await waitUntil(() => !call.active || !(call.muted || call.typing || call.turnBusy));
      continue;
    }
    setCallState('listening', 'กำลังฟัง… พูดได้เลย');
    let heard = '';
    try {
      heard = await listener.listen({ lang: S.settings.speechLang, onInterim: t => caption(t, 'user') });
    } catch (e) {
      toast(e.message, 5000);
      call.muted = true;
      updateCallButtons();
      continue;
    }
    if (!call.active) break;
    if (!heard) { await sleep(200); continue; }
    if (call.muted || call.typing || call.turnBusy) continue;
    await callTurn(heard);
  }
}

async function callTurn(text) {
  call.turnBusy = true;
  lastActivity = Date.now();
  try {
    caption(text, 'user');
    setCallState('thinking', 'กำลังคิด…');
    const r = await send(text, {
      inCall: true,
      onText: t => { caption(speakableText(t)); if (!$('orb').classList.contains('speaking')) setCallState('speaking', 'กำลังพูด…'); },
    });
    if (!call.active || !r) return;
    if (r.error) {
      caption(r.error);
      setCallState('', 'เกิดข้อผิดพลาด');
      await sleep(3500);
      return;
    }
    setCallState('speaking', 'กำลังพูด…');
    caption(speakableText(r.text));
    await r.spoken;
    lastActivity = Date.now();
  } finally {
    call.turnBusy = false;
  }
}

function updateCallButtons() {
  $('muteBtn').classList.toggle('active', call.muted);
  $('muteBtn').querySelector('span').textContent = call.muted ? '🔇' : '🎙️';
  $('callTypeBtn').classList.toggle('active', call.typing);
}

$('muteBtn').addEventListener('click', () => {
  call.muted = !call.muted;
  if (call.muted) listener.abort();
  updateCallButtons();
});
$('interruptBtn').addEventListener('click', () => {
  genAbort?.abort();
  speaker.stop();
});
$('callTypeBtn').addEventListener('click', () => {
  call.typing = !call.typing;
  $('callTextForm').classList.toggle('hidden', !call.typing);
  if (call.typing) { listener.abort(); $('callText').focus(); }
  updateCallButtons();
});
$('callTextForm').addEventListener('submit', async e => {
  e.preventDefault();
  const t = $('callText').value.trim();
  if (!t || call.turnBusy) return;
  $('callText').value = '';
  speaker.stop();
  await callTurn(t);
});
$('endBtn').addEventListener('click', endCall);
$('callBtn').addEventListener('click', startCall);

function endCall() {
  if (!call.active) return;
  call.active = false;
  listener.abort();
  speaker.stop();
  genAbort?.abort();
  clearInterval(call.timer);
  call.wakeLock?.release?.().catch(() => {});
  call.wakeLock = null;
  $('callView').classList.add('hidden');
  $('callTimer').textContent = '00:00';
  callRig?.destroy();
  callRig = null;
  setRigState('idle');
  if (currentCharId) renderMessages();
}

/* ================== แก้ไขตัวละคร ================== */

let editingId = null;
let editImage = null;
let editLook = null;
let previewRig = null;

const LOOK_INPUTS = { lHairC: 'hairColor', lEyeC: 'eyeColor', lOutfitC: 'outfitColor', lAccC: 'accentColor', lSkinC: 'skin' };
const PRESET_NAMES = { mina: 'มินะ (ชมพู ทวินเทล)', yuki: 'ยูกิ (ผมเงิน)', hina: 'ฮินะ (ส้ม บ๊อบ)', rin: 'ริน (ม่วง หางม้า)', nyan: 'โมจิ (หูแมว)' };

function fillSelect(sel, entries, value) {
  sel.textContent = '';
  for (const [k, v] of entries) sel.append(new Option(v, k));
  if (value != null) sel.value = value;
  if (sel.value !== (value ?? sel.value)) sel.value = '';
}

function selectField(id, label, entries, value) {
  const lab = document.createElement('label');
  lab.textContent = label;
  const sel = document.createElement('select');
  sel.id = id;
  fillSelect(sel, entries, value || '');
  lab.append(sel);
  return lab;
}

/** ช่องเลือกเสียงตามเครื่องเสียงที่ใช้อยู่ */
function renderVoiceFields(v = {}) {
  const box = $('voiceEngineFields');
  box.textContent = '';
  const engine = S.settings.ttsEngine || 'browser';
  const cache = S.settings.ttsCache || {};
  const auto = [['', 'อัตโนมัติ (เลือกเสียงผู้หญิงให้เข้ากับตัวละคร)']];
  if (engine === 'azure') {
    const list = cache.azure || [];
    const opts = loc => auto.concat(list.filter(x => x.l.startsWith(loc)).map(x => [x.n, `${x.d || x.n}${x.s?.length ? ' ✨มีอารมณ์' : ''}`]));
    box.append(selectField('vAzureTh', 'เสียงภาษาไทย (Azure)', opts('th'), v.azureTh));
    box.append(selectField('vAzureEn', 'เสียงภาษาอังกฤษ (Azure)', opts('en'), v.azureEn));
    if (!list.length) box.append(hint('กด "ตรวจและทดสอบเสียง" ในตั้งค่าก่อน จะได้รายชื่อเสียงทั้งหมด'));
  } else if (engine === 'eleven') {
    const list = cache.eleven || [];
    box.append(selectField('vEleven', 'เสียง ElevenLabs', auto.concat(list.map(x => [x.id, `${x.name}${x.desc ? ' — ' + x.desc : ''}`])), v.eleven));
    if (!list.length) box.append(hint('กด "ตรวจและทดสอบเสียง" ในตั้งค่าก่อน จะได้รายชื่อเสียงทั้งหมด'));
  } else if (engine === 'gemini') {
    box.append(selectField('vGemini', 'เสียง Gemini', GEMINI_VOICES.map(n => [n, n]), v.gemini || 'Leda'));
  }
  // เสียงเบราว์เซอร์ใช้เป็นตัวสำรองเสมอ
  const voices = getBrowserVoices();
  const bopts = lang => auto.concat(voices.filter(x => x.lang.slice(0, 2) === lang).map(x => [x.name, `${x.name}`]));
  const det = document.createElement('details');
  det.open = engine === 'browser';
  const sum = document.createElement('summary');
  sum.textContent = engine === 'browser' ? 'เสียงเบราว์เซอร์' : 'เสียงเบราว์เซอร์ (ตัวสำรอง)';
  det.append(sum, selectField('vBrowserTh', 'ภาษาไทย', bopts('th'), v.browser), selectField('vBrowserEn', 'ภาษาอังกฤษ', bopts('en'), v.browserEn));
  box.append(det);
  box.querySelectorAll('select').forEach(s => s.addEventListener('change', updateVoiceHint));
  updateVoiceHint();
}

function hint(text) {
  const p = document.createElement('p');
  p.className = 'muted small';
  p.textContent = text;
  return p;
}

function voiceFromForm(prev = {}) {
  const val = id => $(id)?.value ?? undefined;
  const v = {
    ...prev,
    rate: Number($('cRate').value),
    pitch: Number($('cPitch').value),
    tone: $('cTone').value.trim(),
    seed: $('cName').value.trim(),
  };
  for (const [id, key] of [['vAzureTh', 'azureTh'], ['vAzureEn', 'azureEn'], ['vEleven', 'eleven'], ['vGemini', 'gemini'], ['vBrowserTh', 'browser'], ['vBrowserEn', 'browserEn']]) {
    const x = val(id);
    if (x !== undefined) v[key] = x;
  }
  return v;
}

function updateVoiceHint() {
  const engine = speaker.engineFor(S.settings);
  const v = voiceFromForm(editingId ? charById(editingId)?.voice : {});
  const seed = $('cName').value.trim();
  const cache = S.settings.ttsCache || {};
  let txt;
  if (engine === 'azure') txt = `ไทย: ${v.azureTh || pickAzure(cache.azure, 'th-TH', seed)} · อังกฤษ: ${v.azureEn || pickAzure(cache.azure, 'en-US', seed)}`;
  else if (engine === 'eleven') {
    const id = v.eleven || pickEleven(cache.eleven, seed);
    txt = 'ElevenLabs: ' + ((cache.eleven || []).find(x => x.id === id)?.name || id);
  } else if (engine === 'gemini') txt = 'Gemini: ' + (v.gemini || 'Leda');
  else {
    const th = resolveVoice({ browser: v.browser }, 'th-TH', seed);
    const en = resolveVoice({ browser: v.browserEn }, 'en-US', seed);
    txt = `ไทย: ${th?.name || '— ไม่มีเสียงไทยในเบราว์เซอร์นี้'} · อังกฤษ: ${en?.name || '—'}`;
  }
  $('cVoiceHint').textContent = 'จะใช้เสียง → ' + txt;
}

function lookToForm(look) {
  const L = sanitizeLook(look);
  $('lHair').value = L.hair;
  $('lOutfit').value = L.outfit;
  $('lAcc').value = L.accessory;
  for (const [id, k] of Object.entries(LOOK_INPUTS)) $(id).value = L[k];
}

function lookFromForm() {
  const L = { hair: $('lHair').value, outfit: $('lOutfit').value, accessory: $('lAcc').value };
  for (const [id, k] of Object.entries(LOOK_INPUTS)) L[k] = $(id).value;
  return sanitizeLook(L);
}

function refreshLookPreview() {
  const mode = $('lMode').value;
  $('animeFields').classList.toggle('hidden', mode !== 'anime');
  $('uploadLabel').classList.toggle('hidden', mode !== 'image');
  $('lookPreview').classList.toggle('hidden', mode !== 'anime');
  $('charAvatarPreview').classList.toggle('hidden', mode !== 'image');
  if (mode === 'anime') {
    editLook = lookFromForm();
    if (previewRig) previewRig.setLook(editLook);
    else { previewRig = new Rig($('lookPreview'), editLook); previewRig.setMood('happy'); }
  } else {
    $('charAvatarPreview').src = editImage || lookToDataURL(editLook || PRESET_LOOKS.mina);
  }
}

function openCharEditor(id) {
  editingId = id;
  const c = id ? charById(id) : {
    name: '', tagline: '', persona: '', scenario: '', greeting: '', examples: '',
    look: PRESET_LOOKS.mina, voice: { rate: 1, pitch: 1.1, gemini: 'Leda', tone: '' },
  };
  $('charDlgTitle').textContent = id ? 'แก้ไขตัวละคร' : 'สร้างตัวละคร';
  $('cName').value = c.name;
  $('cTag').value = c.tagline || '';
  $('cPersona').value = c.persona || '';
  $('cScenario').value = c.scenario || '';
  $('cGreeting').value = c.greeting || '';
  $('cExamples').value = c.examples || '';
  $('cTone').value = c.voice?.tone || '';
  $('cRate').value = c.voice?.rate ?? 1;
  $('cPitch').value = c.voice?.pitch ?? 1;
  $('cRateOut').textContent = Number($('cRate').value).toFixed(2);
  $('cPitchOut').textContent = Number($('cPitch').value).toFixed(2);
  renderVoiceFields(c.voice || {});

  editImage = c.image || (!c.look && c.avatar && !c.avatar.startsWith('data:image/svg') ? c.avatar : null);
  editLook = sanitizeLook(c.look || PRESET_LOOKS.mina);
  fillSelect($('lPreset'), [['', '— เลือกแบบสำเร็จรูป —'], ...Object.entries(PRESET_NAMES)], '');
  fillSelect($('lHair'), Object.entries(HAIR_STYLES));
  fillSelect($('lOutfit'), Object.entries(OUTFITS));
  fillSelect($('lAcc'), Object.entries(ACCESSORIES));
  lookToForm(editLook);
  $('lMode').value = editImage ? 'image' : 'anime';
  $('cDelete').classList.toggle('hidden', !id);
  $('cExport').classList.toggle('hidden', !id);
  $('charDlg').showModal();
  refreshLookPreview();
}

$('charDlg').addEventListener('close', () => {
  previewRig?.destroy();
  previewRig = null;
  speaker.stop();
});
$('lMode').addEventListener('change', refreshLookPreview);
$('lPreset').addEventListener('change', () => {
  const k = $('lPreset').value;
  if (!k) return;
  lookToForm(PRESET_LOOKS[k]);
  refreshLookPreview();
});
['lHair', 'lOutfit', 'lAcc', ...Object.keys(LOOK_INPUTS)].forEach(id => $(id).addEventListener('input', refreshLookPreview));
$('cRate').addEventListener('input', () => { $('cRateOut').textContent = Number($('cRate').value).toFixed(2); });
$('cPitch').addEventListener('input', () => { $('cPitchOut').textContent = Number($('cPitch').value).toFixed(2); });
$('cName').addEventListener('change', updateVoiceHint);

async function resizeImage(file, size = 512) {
  if (!file.type.startsWith('image/')) throw new Error('กรุณาเลือกไฟล์รูปภาพ');
  if (file.size > 15 * 1024 * 1024) throw new Error('รูปใหญ่เกิน 15MB');
  const bmp = await createImageBitmap(file);
  const s = Math.min(bmp.width, bmp.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  // รูปการ์ดมักเป็นแนวตั้ง: ครอปเน้นส่วนบน (หน้า)
  const sy = bmp.height > bmp.width ? Math.min((bmp.height - s) / 2, bmp.height * 0.08) : (bmp.height - s) / 2;
  canvas.getContext('2d').drawImage(bmp, (bmp.width - s) / 2, sy, s, s, 0, 0, size, size);
  return canvas.toDataURL('image/jpeg', 0.85);
}

$('charAvatarFile').addEventListener('change', async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    editImage = await resizeImage(f);
    refreshLookPreview();
  } catch (ex) { toast(ex.message); }
});

$('cTestVoice').addEventListener('click', async () => {
  speaker.unlockAudio();
  const name = $('cName').value || 'ตัวละคร';
  const greet = $('cGreeting').value.replace(/\{\{char\}\}/gi, name).replace(/\{\{user\}\}/gi, S.settings.userName || '');
  const text = greet || `สวัสดีค่ะ ${name}เองนะ ได้ยินเสียงชัดไหม`;
  const prev = speaker.onLevel;
  speaker.onLevel = l => { prev(l); previewRig?.setLevel(l); };
  previewRig?.setState('speaking');
  await speaker.speak(text, { settings: S.settings, voice: voiceFromForm(), mood: 'happy' });
  previewRig?.setState('idle');
  speaker.onLevel = prev;
});

$('charForm').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('cName').value.trim();
  if (!name) { toast('ใส่ชื่อตัวละครก่อน'); return; }
  const mode = $('lMode').value;
  if (mode === 'image' && !editImage) { toast('อัปโหลดรูปก่อน หรือเลือกแบบตัวอนิเมะ'); return; }
  const prev = editingId ? charById(editingId) : null;
  const look = lookFromForm();
  const data = {
    name,
    tagline: $('cTag').value.trim(),
    persona: $('cPersona').value.trim(),
    scenario: $('cScenario').value.trim(),
    greeting: $('cGreeting').value.trim(),
    examples: $('cExamples').value.trim(),
    voice: voiceFromForm(prev?.voice),
    look,
    image: mode === 'image' ? editImage : null,
  };
  delete data.voice.seed;
  data.avatar = data.image || lookToDataURL(look);
  if (prev) Object.assign(prev, data);
  else S.characters.push({ id: uid(), ...data });
  persist();
  $('charDlg').close();
  if (currentCharId) openChat(currentCharId, { greet: false }); else renderGrid();
  toast('บันทึกตัวละครแล้ว');
});

$('cDelete').addEventListener('click', () => {
  if (!editingId || !confirm('ลบตัวละครนี้และแชททั้งหมดของตัวละครนี้?')) return;
  S.characters = S.characters.filter(c => c.id !== editingId);
  delete S.chats[editingId];
  delete S.current[editingId];
  persist();
  $('charDlg').close();
  showHome();
});
$('cExport').addEventListener('click', () => { if (editingId) exportCard(charById(editingId)); });

/* ================== ตั้งค่า ================== */

const KEY_HELP = {
  gemini: 'รับ key ฟรีที่ aistudio.google.com/apikey (ล็อกอิน Google แล้วกด Create API key)',
  groq: 'รับ key ฟรีที่ console.groq.com/keys',
  openrouter: 'รับ key ที่ openrouter.ai/keys แล้วเลือกโมเดลที่ลงท้ายด้วย :free',
};

let pendingTtsCache = null;

function openSettings() {
  const s = S.settings;
  fillSelect($('sProvider'), Object.entries(PROVIDERS).map(([k, v]) => [k, v.label]), s.provider);
  $('sKey').value = s.apiKey;
  $('sKey').type = 'password';
  $('sModel').value = s.model;
  $('sLength').value = s.replyLength || 'long';
  $('sTemp').value = s.temperature;
  $('sTempOut').textContent = Number(s.temperature).toFixed(2);
  $('sSafety').value = s.safety || 'relaxed';
  $('sCustom').value = s.customPrompt || '';
  fillSelect($('sTts'), Object.entries(ENGINES), s.ttsEngine || 'browser');
  $('sAzureKey').value = s.azureKey || '';
  fillSelect($('sAzureRegion'), AZURE_REGIONS.map(r => [r, r]), s.azureRegion || 'southeastasia');
  $('sElevenKey').value = s.elevenKey || '';
  $('sGeminiTtsKey').value = s.geminiTtsKey || '';
  $('sAutoSpeak').checked = s.autoSpeak !== false;
  $('sRate').value = s.speechRate || 1;
  $('sRateOut').textContent = Number($('sRate').value).toFixed(2);
  $('sLang').value = s.speechLang;
  $('sUser').value = s.userName;
  $('sPersona').value = s.userPersona || '';
  $('sKeep').value = s.keepChats;
  $('sAutoLock').value = s.autoLockMin;
  $('sKeyHelp').textContent = KEY_HELP[s.provider];
  $('sModelList').textContent = '';
  $('sVersion').textContent = 'เวอร์ชัน ' + APP_VERSION;
  pendingTtsCache = null;
  setStatus('sTtsStatus', 'idle', '');
  showEngineFields();
  setStatus('sStatus', 'idle', '');
  $('settingsDlg').showModal();
  if (s.apiKey) runKeyCheck(false);
  else setStatus('sStatus', 'idle', 'ใส่ API key แล้วระบบจะตรวจให้อัตโนมัติ');
}

function showEngineFields() {
  const e = $('sTts').value;
  $('engAzure').classList.toggle('hidden', e !== 'azure');
  $('engEleven').classList.toggle('hidden', e !== 'eleven');
  $('engGemini').classList.toggle('hidden', e !== 'gemini');
}

function settingsFromForm() {
  return {
    ...S.settings,
    provider: $('sProvider').value,
    apiKey: $('sKey').value.trim(),
    model: $('sModel').value.trim() || PROVIDERS[$('sProvider').value].model,
    replyLength: $('sLength').value,
    temperature: Number($('sTemp').value),
    safety: $('sSafety').value,
    customPrompt: $('sCustom').value.trim(),
    ttsEngine: $('sTts').value,
    azureKey: $('sAzureKey').value.trim(),
    azureRegion: $('sAzureRegion').value,
    elevenKey: $('sElevenKey').value.trim(),
    geminiTtsKey: $('sGeminiTtsKey').value.trim(),
    ttsCache: { ...(S.settings.ttsCache || {}), ...(pendingTtsCache || {}) },
    autoSpeak: $('sAutoSpeak').checked,
    speechRate: Number($('sRate').value) || 1,
    speechLang: $('sLang').value,
    userName: $('sUser').value.trim() || 'เธอ',
    userPersona: $('sPersona').value.trim(),
    keepChats: Math.min(50, Math.max(1, Number($('sKeep').value) || 5)),
    autoLockMin: Math.min(240, Math.max(1, Number($('sAutoLock').value) || 15)),
  };
}

function setStatus(id, kind, text) {
  const el = $(id);
  el.className = 'key-status ' + kind;
  el.textContent = text ? ({ ok: '✅ ', quota: '⚠️ ', busy: '⏳ ', idle: '' }[kind] ?? '❌ ') + text : '';
}

let checkSeq = 0;
async function runKeyCheck(deep = true) {
  const s = settingsFromForm();
  const seq = ++checkSeq;
  if (!s.apiKey) { setStatus('sStatus', 'idle', 'ใส่ API key แล้วระบบจะตรวจให้อัตโนมัติ'); return null; }
  $('sTest').disabled = true;
  setStatus('sStatus', 'busy', 'กำลังตรวจ…');
  const r = await checkConnection(s, step => { if (seq === checkSeq) setStatus('sStatus', 'busy', step); }, { deep });
  if (seq !== checkSeq) return null;
  $('sTest').disabled = false;
  if (r.models?.length) {
    const dl = $('sModelList');
    dl.textContent = '';
    r.models.forEach(m => dl.append(new Option(m, m)));
  }
  if (r.model) $('sModel').value = r.model;
  setStatus('sStatus', r.kind, r.text);
  return r;
}

let keyTimer = 0;
$('sKey').addEventListener('input', () => {
  clearTimeout(keyTimer);
  setStatus('sStatus', 'busy', 'รอพิมพ์เสร็จ…');
  keyTimer = setTimeout(() => runKeyCheck(true), 900);
});
$('sListModels').addEventListener('click', () => runKeyCheck(false));
$('sTest').addEventListener('click', () => runKeyCheck(true));
$('settingsBtn').addEventListener('click', openSettings);
$('sTemp').addEventListener('input', () => { $('sTempOut').textContent = Number($('sTemp').value).toFixed(2); });
$('sRate').addEventListener('input', () => { $('sRateOut').textContent = Number($('sRate').value).toFixed(2); });
$('sTts').addEventListener('change', () => { showEngineFields(); setStatus('sTtsStatus', 'idle', ''); });
$('sProvider').addEventListener('change', () => {
  const p = $('sProvider').value;
  $('sKeyHelp').textContent = KEY_HELP[p];
  $('sModel').value = PROVIDERS[p].model;
  $('sModelList').textContent = '';
  if (p !== S.settings.provider) $('sKey').value = '';
  setStatus('sStatus', 'idle', 'ใส่ API key แล้วระบบจะตรวจให้อัตโนมัติ');
});
$('sKeyShow').addEventListener('click', () => { $('sKey').type = $('sKey').type === 'password' ? 'text' : 'password'; });

/** ตรวจ key ของระบบเสียง + ดึงรายชื่อเสียง + พูดทดสอบ */
async function runTtsCheck() {
  const s = settingsFromForm();
  const e = s.ttsEngine;
  speaker.unlockAudio();
  $('sTtsTest').disabled = true;
  setStatus('sTtsStatus', 'busy', 'กำลังตรวจ…');
  try {
    const cache = {};
    let msg = '';
    if (e === 'browser') {
      const voices = await waitVoices();
      const th = voices.filter(v => v.lang.startsWith('th'));
      const en = voices.filter(v => v.lang.startsWith('en'));
      const thv = resolveVoice({}, 'th-TH', 'test');
      msg = `เบราว์เซอร์นี้มีเสียงไทย ${th.length} เสียง อังกฤษ ${en.length} เสียง · ไทยจะใช้: ${thv?.name || 'ไม่มี'}`;
      if (!th.length) throw Object.assign(new Error('เบราว์เซอร์นี้ไม่มีเสียงภาษาไทย แนะนำใช้ Microsoft Edge หรือเปลี่ยนเป็นเสียง Azure'), { kind: 'other' });
    } else if (e === 'azure') {
      if (!s.azureKey) throw Object.assign(new Error('ใส่ Azure Speech key ก่อน'), { kind: 'key' });
      cache.azure = await azureVoices({ key: s.azureKey, region: s.azureRegion });
      const th = cache.azure.filter(v => v.l.startsWith('th')).length;
      msg = `Azure ใช้ได้ ✓ เสียงผู้หญิงไทย ${th} เสียง อังกฤษ ${cache.azure.length - th} เสียง`;
    } else if (e === 'eleven') {
      if (!s.elevenKey) throw Object.assign(new Error('ใส่ ElevenLabs API key ก่อน'), { kind: 'key' });
      cache.eleven = await elevenVoices({ key: s.elevenKey });
      cache.elevenModel = await elevenPickModel({ key: s.elevenKey });
      msg = `ElevenLabs ใช้ได้ ✓ โมเดล ${cache.elevenModel} · เสียงผู้หญิง ${cache.eleven.length} เสียง`;
    } else if (e === 'gemini') {
      const key = s.geminiTtsKey || (s.provider === 'gemini' ? s.apiKey : '');
      if (!key) throw Object.assign(new Error('ใส่ Gemini key ก่อน'), { kind: 'key' });
      cache.geminiTts = await geminiTtsModel({ key });
      msg = `Gemini TTS ใช้ได้ ✓ โมเดล ${cache.geminiTts} (โควตาฟรีประมาณ 10 ครั้ง/วัน)`;
    }
    pendingTtsCache = { ...(pendingTtsCache || {}), ...cache };
    s.ttsCache = { ...s.ttsCache, ...cache };
    setStatus('sTtsStatus', 'busy', msg + ' — กำลังพูดทดสอบ…');
    speaker.disabled = {};
    let fellBack = false;
    const prevFb = speaker.onFallback;
    speaker.onFallback = m => { fellBack = m; };
    await speaker.speak('สวัสดีค่ะ ได้ยินเสียงชัดไหมคะ วันนี้อยากคุยเรื่องอะไรดี', { settings: s, voice: { seed: 'test', tone: 'ร่าเริง' }, mood: 'happy' });
    speaker.onFallback = prevFb;
    if (fellBack) setStatus('sTtsStatus', 'bad', `${msg} แต่พูดไม่สำเร็จ: ${fellBack}`);
    else setStatus('sTtsStatus', 'ok', msg + ' — ถ้าได้ยินเสียงแล้ว กดบันทึกได้เลย');
  } catch (err) {
    setStatus('sTtsStatus', err.kind === 'quota' ? 'quota' : 'bad', err.message);
  } finally {
    $('sTtsTest').disabled = false;
  }
}
$('sTtsTest').addEventListener('click', runTtsCheck);

$('settingsForm').addEventListener('submit', async e => {
  e.preventDefault();
  const next = settingsFromForm();
  const keyChanged = next.apiKey !== S.settings.apiKey || next.provider !== S.settings.provider;
  if (next.apiKey && keyChanged) {
    const r = await runKeyCheck(true);
    if (r && r.kind === 'key') {
      setStatus('sStatus', 'bad', r.text + ' — ยังไม่ได้บันทึก แก้ key ก่อนนะ');
      document.querySelector('#settingsDlg .tab[data-tab="tBrain"]').click();
      return;
    }
    if (r?.model) next.model = r.model;
  }
  next.model = $('sModel').value.trim() || next.model;
  const engineChanged = next.ttsEngine !== S.settings.ttsEngine;
  S.settings = next;
  speaker.disabled = {};
  persist();
  if (currentCharId) updateAutoSpeakBtn();
  $('settingsDlg').close();
  toast('บันทึกการตั้งค่าแล้ว (เข้ารหัสเรียบร้อย)');
  // เปลี่ยนเป็นเสียงคลาวด์แต่ยังไม่มีรายชื่อเสียง -> ดึงให้อัตโนมัติ
  if (engineChanged && next.ttsEngine !== 'browser' && !pendingTtsCache) {
    try {
      if (next.ttsEngine === 'azure' && next.azureKey) next.ttsCache.azure = await azureVoices({ key: next.azureKey, region: next.azureRegion });
      if (next.ttsEngine === 'eleven' && next.elevenKey) {
        next.ttsCache.eleven = await elevenVoices({ key: next.elevenKey });
        next.ttsCache.elevenModel = await elevenPickModel({ key: next.elevenKey });
      }
      persist();
    } catch (err) { toast('ระบบเสียง: ' + err.message, 5000); }
  }
});

$('sChangePass').addEventListener('click', async () => {
  const cur = prompt('ใส่รหัสผ่านปัจจุบัน');
  if (cur == null) return;
  try { await Vault.unlock(cur); } catch (e) { toast(e.message); return; }
  const np = prompt('ตั้งรหัสผ่านใหม่ (อย่างน้อย 8 ตัว แนะนำให้ผสมตัวอักษรและตัวเลข)');
  if (np == null) return;
  if (np.length < 8) { toast('รหัสผ่านสั้นเกินไป'); return; }
  if (prompt('พิมพ์รหัสผ่านใหม่อีกครั้ง') !== np) { toast('รหัสผ่านไม่ตรงกัน'); return; }
  await Vault.changePassphrase(np, S);
  toast('เปลี่ยนรหัสผ่านแล้ว');
});
$('sExport').addEventListener('click', async () => {
  await saveNow();
  download(`voicemate-backup-${new Date().toISOString().slice(0, 10)}.json`, Vault.exportRaw(), 'application/json');
  toast('ไฟล์สำรองถูกเข้ารหัสด้วยรหัสผ่านปัจจุบัน ต้องใช้รหัสนี้ตอนกู้คืน', 5000);
});
$('sImport').addEventListener('change', async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  if (!confirm('กู้คืนจะเขียนทับข้อมูลปัจจุบันทั้งหมด แล้วต้องปลดล็อกด้วยรหัสผ่านของไฟล์สำรอง ดำเนินการต่อ?')) return;
  try {
    Vault.importRaw(await f.text());
    Vault.lock();
    S = null;
    location.reload();
  } catch (ex) { toast(ex.message); }
});
$('sWipe').addEventListener('click', () => {
  if (!confirm('ล้างข้อมูลทั้งหมดในเครื่องนี้ (ตัวละคร แชท API key)? ย้อนกลับไม่ได้')) return;
  if (prompt('พิมพ์คำว่า ลบ เพื่อยืนยัน') !== 'ลบ') return;
  Vault.wipe();
  location.reload();
});

/* ================== เริ่มต้น ================== */

onVoicesReady(() => {
  if ($('charDlg').open) {
    const v = voiceFromForm(editingId ? charById(editingId)?.voice : {});
    renderVoiceFields(v);
  }
});
setupLockScreen();
