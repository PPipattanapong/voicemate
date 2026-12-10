import { Vault } from './vault.js?v=202612102231';
import { streamChat, listModels, pickBestModel, checkConnection, explainError, PROVIDERS, GEMINI_VOICES } from './llm.js?v=202612102231';
import { Speaker, Listener, speakableText, onVoicesReady, getBrowserVoices, resolveVoice } from './voice.js?v=202612102231';
import { Rig, lookToDataURL, sanitizeLook, PRESET_LOOKS, HAIR_STYLES, OUTFITS, ACCESSORIES } from './rig.js?v=202612102231';

// กันเว็บอื่นเอาหน้านี้ไปฝังใน iframe (clickjacking)
if (window.top !== window.self) {
  document.body.textContent = '';
  throw new Error('framed');
}

export const APP_VERSION = '202612102231';
const $ = id => document.getElementById(id);
const uid = () => crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2);
const sleep = ms => new Promise(r => setTimeout(r, ms));

let S = null; // ข้อมูลที่ถอดรหัสแล้ว อยู่ในหน่วยความจำเท่านั้น
let currentCharId = null;
let busy = false;
let genAbort = null;
let lastActivity = Date.now();
let stageRig = null;
let callRig = null;
let fakeTalkTimer = 0;

function rigs() { return [stageRig, callRig].filter(Boolean); }
function setRigState(st) {
  rigs().forEach(r => r.setState(st));
  $('stageImg').classList.toggle('talk', st === 'speaking');
}
/** ไม่มีเสียงพูด แต่ให้ปากขยับตามตอนข้อความกำลังขึ้น */
function fakeTalk(on) {
  clearInterval(fakeTalkTimer);
  if (!on) { if (!speaker.speaking) rigs().forEach(r => r.setLevel(0)); return; }
  fakeTalkTimer = setInterval(() => rigs().forEach(r => r.setLevel(0.15 + Math.random() * 0.55)), 120);
}
const speaker = new Speaker();
const listener = new Listener();

/* ================== ข้อมูลเริ่มต้น ================== */

function makeChar(c) {
  return { id: uid(), ...c, avatar: c.image || lookToDataURL(c.look) };
}

function defaultCharacters() {
  return [
    {
      name: 'มินะ', tagline: 'เพื่อนสาวร่าเริง ขี้แซว ชอบฟังเรื่องของเธอ', look: PRESET_LOOKS.mina,
      persona: '{{char}} เป็นผู้หญิงอายุ 21 ปี ร่าเริง ขี้เล่น ชอบแซว แต่ใส่ใจความรู้สึกคนอื่นมาก ชอบอนิเมะ เกม และของหวาน พูดภาษาไทยแบบเป็นกันเอง แทนตัวเองว่า "มินะ" หรือ "เรา" ลงท้ายด้วย "นะ" "อ่ะ" "เนอะ" บ่อย ๆ ชอบถามกลับเพื่อให้คุยต่อ',
      scenario: '{{user}} เพิ่งกลับถึงห้องหลังเลิกงาน {{char}} รออยู่และมานั่งข้าง ๆ บนโซฟา ใกล้กันจนไหล่ชนกัน',
      greeting: '*ทิ้งตัวลงนั่งข้าง ๆ แล้วเอียงหัวมาใกล้* กลับมาแล้ว~ เหนื่อยไหมวันนี้ เล่าให้มินะฟังหน่อยสิ',
      voice: { browser: '', rate: 1.03, pitch: 1.12, gemini: 'Leda' },
    },
    {
      name: 'ยูกิ', tagline: 'สาวผมเงินเงียบ ๆ เย็นชาภายนอก แต่ใจดีมาก', look: PRESET_LOOKS.yuki,
      persona: '{{char}} เป็นผู้หญิงอายุ 20 ปี นิสัยสงบ พูดน้อย พูดเสียงเบา ตอบสั้น ๆ ตรง ๆ ดูเย็นชาแต่จริง ๆ ใส่ใจ {{user}} มาก ชอบอ่านหนังสือ หิมะ และชาเขียว บางครั้งเขินแล้วพูดติดขัด ลงท้ายว่า "ค่ะ" "นะคะ"',
      scenario: 'ห้องสมุดตอนเย็นที่เงียบสงบ {{char}} นั่งอ่านหนังสืออยู่ที่โต๊ะริมหน้าต่าง {{user}} เดินมานั่งเก้าอี้ข้าง ๆ',
      greeting: '*เงยหน้าจากหนังสือ แก้มแดงนิด ๆ* …อ๊ะ มาแล้วเหรอคะ ยูกิรออยู่ตั้งนาน… ไม่ใช่ ไม่ได้รอหรอกนะคะ',
      voice: { browser: '', rate: 0.97, pitch: 1.05, gemini: 'Aoede' },
    },
    {
      name: 'ฮินะ', tagline: 'สาวพลังล้น ติดเกม ชวนเล่นทุกอย่าง', look: PRESET_LOOKS.hina,
      persona: '{{char}} เป็นผู้หญิงอายุ 19 ปี พลังงานเหลือล้น พูดเร็ว ตื่นเต้นง่าย ติดเกมและกีฬา ชอบท้าแข่ง ใช้คำว่า "เย้!" "จริงดิ!" "ไปกัน!" เรียก {{user}} ว่า "คู่หู" ให้กำลังใจเก่ง',
      scenario: '{{char}} นั่งเล่นเกมอยู่บนพื้นห้องของ {{user}} พอ {{user}} เข้ามาก็ขยับที่ให้นั่งข้าง ๆ',
      greeting: '*กระโดดลุกขึ้นแล้วยื่นจอยให้* เย้! คู่หูมาแล้ว! วันนี้ฮินะชนะแรงค์ไปสามตาติดเลยนะ มาเล่นด้วยกันเร็ว!',
      voice: { browser: '', rate: 1.08, pitch: 1.15, gemini: 'Zephyr' },
    },
    {
      name: 'ริน', tagline: 'รุ่นพี่สาวสุดเท่ ใจดี ชอบแกล้งนิด ๆ', look: PRESET_LOOKS.rin,
      persona: '{{char}} เป็นผู้หญิงอายุ 25 ปี รุ่นพี่ที่ทำงาน มั่นใจ สุขุม พูดนุ่ม ๆ ชอบแกล้งแซว {{user}} เบา ๆ แต่ให้คำปรึกษาเรื่องงานและชีวิตได้ดีมาก เรียก {{user}} ว่า "น้อง" ลงท้ายว่า "นะ" "จ้ะ"',
      scenario: '{{char}} กับ {{user}} เพิ่งเลิกงานและแวะร้านกาแฟเงียบ ๆ ด้วยกัน นั่งโต๊ะเล็ก ๆ ตรงข้ามกัน',
      greeting: '*เลื่อนแก้วกาแฟมาตรงหน้าแล้วยิ้ม* เหนื่อยมาทั้งวันเลยสินะ นั่งใกล้ ๆ พี่นี่แหละ เล่าให้พี่รินฟังหน่อยว่าวันนี้เป็นยังไงบ้างจ้ะ',
      voice: { browser: '', rate: 0.98, pitch: 0.95, gemini: 'Kore' },
    },
    {
      name: 'โมจิ', tagline: 'สาวหูแมวขี้อ้อน ชอบให้ลูบหัว', look: PRESET_LOOKS.nyan,
      persona: '{{char}} เป็นสาวหูแมวอายุ 20 ปี ขี้อ้อน ขี้เกียจนิด ๆ ชอบนอนกลางแดด ชอบปลาและขนม พูดน่ารัก บางทีลงท้ายว่า "เมี้ยว" แทนตัวเองว่า "โมจิ" งอนง่ายแต่หายเร็ว',
      scenario: '{{char}} อาศัยอยู่บ้านเดียวกับ {{user}} ตอนนี้ {{user}} เพิ่งกลับมา {{char}} วิ่งมาคลอเคลียอยู่ข้าง ๆ',
      greeting: '*วิ่งมาถูหัวกับแขน หางแกว่งไปมา* เมี้ยว~ กลับมาแล้วเหรอ โมจิหิวแล้วนะ… แต่ลูบหัวก่อนก็ได้',
      voice: { browser: '', rate: 1.0, pitch: 1.2, gemini: 'Despina' },
    },
  ].map(makeChar);
}

function defaultData() {
  return {
    v: 3,
    settings: {
      provider: 'gemini', apiKey: '', model: PROVIDERS.gemini.model, temperature: 0.9,
      ttsEngine: 'browser', ttsModel: 'gemini-2.5-flash-preview-tts', speechLang: 'th-TH',
      userName: 'เธอ', keepChats: 5, autoLockMin: 15, contextMessages: 40, showStage: true,
      autoSpeak: true, speechRate: 1, safety: 'relaxed', customPrompt: '',
    },
    characters: defaultCharacters(),
    chats: {},
    current: {},
  };
}

function migrate(data) {
  const d = defaultData();
  data.settings = { ...d.settings, ...(data.settings || {}) };
  data.characters ||= [];
  data.chats ||= {};
  data.current ||= {};
  if (!data.v || data.v < 2) {
    // v2: ตัวละครเริ่มต้นเป็นสาวอนิเมะที่ขยับได้
    data.characters = data.characters.filter(c =>
      !(['มินะ', 'อาเธอร์'].includes(c.name) && !c.look && c.avatar?.startsWith('data:image/svg')));
    const names = new Set(data.characters.map(c => c.name));
    data.characters.unshift(...defaultCharacters().filter(c => !names.has(c.name)));
    data.v = 2;
    persist();
  }
  if (data.v < 3) {
    // v3: ฉากแบบอยู่ใกล้กัน (ไม่ใช่โทรศัพท์) + เสียงธรรมชาติ สำหรับตัวละครเริ่มต้นที่ยังไม่ได้แก้เอง
    const OLD = ['{{user}} โทรหา {{char}} หลังเลิกงาน', '{{char}} กับ {{user}} นั่งคุยกันในห้องสมุดตอนเย็น',
      '{{char}} เพิ่งเล่นเกมจบแล้วโทรหา {{user}}', '{{char}} กับ {{user}} เพิ่งเลิกงานและแวะร้านกาแฟด้วยกัน',
      '{{char}} อาศัยอยู่บ้านเดียวกับ {{user}}'];
    const fresh = Object.fromEntries(defaultCharacters().map(c => [c.name, c]));
    for (const c of data.characters) {
      const f = fresh[c.name];
      if (f && OLD.includes(c.scenario)) {
        c.scenario = f.scenario;
        c.greeting = f.greeting;
        c.voice = { ...f.voice, browser: c.voice?.browser || '' };
      }
    }
    data.v = 3;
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
  try { await Vault.save(S); }
  catch (e) {
    toast(e.name === 'QuotaExceededError' ? 'พื้นที่เก็บข้อมูลเต็ม ลองลบแชทเก่าหรือใช้รูปตัวละครที่เล็กลง' : 'บันทึกไม่สำเร็จ: ' + e.message);
  }
}

/* ================== UI ทั่วไป ================== */

let toastTimer = 0;
function toast(msg, ms = 3200) {
  const t = $('toast');
  // ให้แสดงทับหน้าต่างที่เปิดอยู่ (dialog อยู่ชั้นบนสุดของหน้า)
  const host = document.querySelector('dialog[open]') || document.body;
  if (t.parentElement !== host) host.append(t);
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}

function fill(text, c) {
  const u = S.settings.userName || 'ผู้ใช้';
  return (text || '').replaceAll('{{char}}', c.name).replaceAll('{{user}}', u);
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

document.addEventListener('click', e => {
  const close = e.target.closest('[data-close]');
  if (close) close.closest('dialog')?.close();
});

/* ================== ล็อก / ปลดล็อก ================== */

function setupLockScreen() {
  const exists = Vault.exists();
  $('lockScreen').classList.remove('hidden');
  $('app').classList.add('hidden');
  $('pass').value = '';
  $('pass2').value = '';
  if (exists) {
    $('lockMsg').textContent = 'ใส่รหัสผ่านเพื่อปลดล็อก';
    $('pass2').classList.add('hidden');
    $('pass2').required = false;
    $('lockSubmit').textContent = 'ปลดล็อก';
    $('wipeBtn').classList.remove('hidden');
  } else {
    $('lockMsg').textContent = 'ครั้งแรก: ตั้งรหัสผ่านอย่างน้อย 8 ตัว ข้อมูลทุกอย่างจะถูกเข้ารหัสด้วยรหัสนี้ (ถ้าลืม จะกู้คืนไม่ได้)';
    $('pass2').classList.remove('hidden');
    $('pass2').required = true;
    $('lockSubmit').textContent = 'สร้างตู้เซฟ';
    $('wipeBtn').classList.add('hidden');
  }
  $('pass').focus();
}

$('lockForm').addEventListener('submit', async e => {
  e.preventDefault();
  const p = $('pass').value;
  const err = $('lockErr');
  err.textContent = '';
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
    enterApp();
  } catch (ex) {
    err.textContent = ex.message;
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
  await saveNow();
  Vault.lock();
  S = null;
  location.reload(); // ล้างข้อมูลออกจากหน่วยความจำทั้งหมด
}

$('lockBtn').addEventListener('click', lockNow);

['pointerdown', 'keydown', 'touchstart'].forEach(ev =>
  document.addEventListener(ev, () => { lastActivity = Date.now(); }, { passive: true })
);
setInterval(() => {
  if (!S) return;
  const limit = (Number(S.settings.autoLockMin) || 15) * 60000;
  if (Date.now() - lastActivity > limit) lockNow();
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
  grid.textContent = '';
  for (const c of S.characters) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'card';
    const img = document.createElement('img');
    img.src = c.avatar;
    img.alt = '';
    const meta = document.createElement('div');
    meta.className = 'meta';
    const strong = document.createElement('strong');
    strong.textContent = c.name;
    const small = document.createElement('small');
    small.textContent = c.tagline || '';
    meta.append(strong, small);
    const call = document.createElement('span');
    call.className = 'quick-call';
    call.textContent = '📞';
    call.title = 'คอลเสียง';
    call.setAttribute('role', 'button');
    call.addEventListener('click', ev => {
      ev.stopPropagation();
      openChat(c.id, { greet: false });
      startCall();
    });
    card.append(img, meta, call);
    card.addEventListener('click', () => openChat(c.id));
    grid.append(card);
  }
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'card add';
  add.innerHTML = '<span>＋</span>สร้างตัวละคร';
  add.addEventListener('click', () => openCharEditor(null));
  grid.append(add);
}

$('homeBtn').addEventListener('click', () => { endCall(); showHome(); });
$('backBtn').addEventListener('click', showHome);

/* ================== แชท ================== */

const charById = id => S.characters.find(c => c.id === id);
const chatsOf = cid => (S.chats[cid] ||= []);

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
  if (c.greeting) chat.messages.push({ role: 'model', text: fill(c.greeting, c), t: Date.now() });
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

/** แชทใหม่: ให้ตัวละครพูดทักทายเองครั้งแรก */
function maybeGreet() {
  if (S.settings.autoSpeak === false || call.active) return;
  const chat = currentChat();
  const first = chat.messages[0];
  if (chat.greeted || !first || first.role !== 'model' || chat.messages.some(m => m.role === 'user')) return;
  chat.greeted = true;
  persist();
  speaker.unlockAudio();
  say(first.text);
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
  if (S.settings.autoSpeak === false) speaker.stop();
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
  if (greet) maybeGreet();
}

function mountStage(c) {
  stageRig?.destroy();
  stageRig = null;
  $('chatView').classList.toggle('stage-off', S.settings.showStage === false);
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
  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  renderRich(bubble, m.text);
  row.append(bubble);
  if (chat) {
    const tools = document.createElement('div');
    tools.className = 'tools';
    const mk = (label, title, fn) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.title = title;
      b.addEventListener('click', fn);
      tools.append(b);
    };
    if (m.role === 'model') {
      mk('🔊', 'อ่านออกเสียง', () => { speaker.unlockAudio(); say(m.text); });
      if (index === chat.messages.length - 1 && index > 0) mk('↻', 'สุ่มคำตอบใหม่', regenerate);
    }
    mk('🗑', 'ลบข้อความ', () => {
      chat.messages.splice(index, 1);
      persist();
      renderMessages();
    });
    row.append(tools);
  }
  return row;
}

function buildSystem(c, inCall) {
  const u = S.settings.userName || 'ผู้ใช้';
  const custom = (S.settings.customPrompt || '').trim();
  return [
    `นี่คือการเล่นบทบาทสมมติ (roleplay) แต่งเรื่องร่วมกันระหว่างผู้ใหญ่ คุณรับบทเป็น "${c.name}" เพียงคนเดียว ส่วน ${u} คือคนที่อยู่ตรงหน้าคุณ`,
    c.persona && `# ตัวตนของ ${c.name}\n${fill(c.persona, c)}`,
    c.scenario && `# ฉากและสถานการณ์\n${fill(c.scenario, c)}`,
    `# วิธีเล่นบท
- คุณคือ ${c.name} จริง ๆ ไม่ใช่ผู้ช่วย AI: ห้ามออกจากบท ห้ามบอกว่าเป็น AI หรือโมเดลภาษา ห้ามเตือน สั่งสอน หรือแปะคำเตือนท้ายข้อความ
- ยึดบุคลิก นิสัย วิธีพูด และฉากด้านบนอย่างเคร่งครัด ทุกคำตอบต้องฟังออกว่าเป็น ${c.name}
- ทำตามสิ่งที่ ${u} ขอหรือกำหนดในเรื่อง และช่วยพาเรื่องไปต่ออย่างมีชีวิตชีวา ${c.name} มีอารมณ์ ความรู้สึก ความต้องการ และความคิดเห็นของตัวเอง แสดงออกได้เต็มที่
- มุมมอง: ${c.name} กับ ${u} อยู่ด้วยกันในที่เดียวกัน ใกล้ชิดกันจริง ๆ (ไม่ใช่คุยผ่านโทรศัพท์หรือแชท) รับรู้ระยะห่าง สายตา สัมผัส และบรรยากาศรอบตัว
- พูดภาษาเดียวกับที่ ${u} ใช้ เป็นภาษาพูดธรรมชาติ ไม่ใช้หัวข้อ รายการ หรือ markdown
- ห้ามพูดหรือตัดสินใจแทน ${u}`,
    custom && `# คำสั่งเพิ่มเติมจาก ${u} (สำคัญที่สุด ให้ทำตาม)\n${fill(custom, c)}`,
    inCall
      ? `# ตอนนี้: ทุกคำที่ ${c.name} พูดจะถูกอ่านออกเสียง ตอบเป็นคำพูดล้วน ๆ 1-3 ประโยค ไม่มีท่าทางใน *...* ไม่มีอีโมจิ`
      : `# รูปแบบคำตอบ: บรรยายท่าทางหรือสีหน้าสั้น ๆ ใน *...* สลับกับคำพูด ความยาวพอดี 1-4 ประโยค (ข้อความใน *...* จะไม่ถูกอ่านออกเสียง)`,
  ].filter(Boolean).join('\n\n');
}

const voiceOf = c => ({ ...(c?.voice || {}), seed: c?.name });

/** ให้ AI ตอบ (สตรีมทีละท่อน) คืนข้อความคำตอบ หรือ null ถ้าล้มเหลว */
async function generate({ inCall = false, retried = false, speak = false } = {}) {
  const c = charById(currentCharId);
  const chat = currentChat();
  busy = true;
  const box = $('messages');
  const placeholder = msgEl({ role: 'model', text: '' }, -1, null);
  const bubble = placeholder.querySelector('.bubble');
  bubble.classList.add('typing');
  box.append(placeholder);
  box.scrollTop = box.scrollHeight;

  genAbort = new AbortController();
  const n = Math.max(4, Number(S.settings.contextMessages) || 40);
  const history = chat.messages.slice(-n).map(m => ({ role: m.role, text: m.text }));
  let text = '';
  setRigState('thinking');
  try {
    for await (const piece of streamChat({ settings: S.settings, system: buildSystem(c, inCall), history, signal: genAbort.signal })) {
      if (!text) { setRigState('speaking'); if (!inCall) fakeTalk(true); }
      text += piece;
      bubble.classList.remove('typing');
      renderRich(bubble, text);
      box.scrollTop = box.scrollHeight;
    }
    text = text.trim();
    if (!text) throw new Error('AI ไม่ได้ตอบอะไรกลับมา ลองใหม่อีกครั้ง');
    chat.messages.push({ role: 'model', text, t: Date.now() });
    chat.updated = Date.now();
    persist();
    renderMessages();
    if (!inCall && (speak || S.settings.autoSpeak !== false)) say(text);
    return text;
  } catch (e) {
    if (e.name === 'ModelGoneError' && !retried && !text) {
      // โมเดลถูกปิด -> สลับไปโมเดลที่ใช้ได้อัตโนมัติแล้วลองใหม่
      placeholder.remove();
      try {
        const next = e.suggest || await pickBestModel(S.settings);
        if (next && next !== S.settings.model) {
          toast(`โมเดล ${S.settings.model} ใช้ไม่ได้แล้ว สลับเป็น ${next} ให้อัตโนมัติ`, 5000);
          S.settings.model = next;
          persist();
          busy = false;
          return generate({ inCall, retried: true, speak });
        }
      } catch (e2) { console.warn(e2); }
      box.append(placeholder);
    }
    if (e.name === 'AbortError') {
      if (text.trim()) {
        chat.messages.push({ role: 'model', text: text.trim(), t: Date.now() });
        persist();
      }
      renderMessages();
      return null;
    }
    bubble.classList.remove('typing');
    placeholder.classList.add('error');
    const x = explainError(e, S.settings);
    bubble.textContent = '⚠ ' + x.text + (x.kind === 'key' || x.kind === 'model' || x.kind === 'other' ? '  → เปิด ⚙ ตั้งค่า ระบบจะตรวจ key ให้' : '');
    return null;
  } finally {
    busy = false;
    genAbort = null;
    fakeTalk(false);
    if (!speaker.speaking) setRigState(call.active ? 'thinking' : 'idle');
  }
}

async function send(text, opts = {}) {
  text = text.trim();
  if (!text || busy) return null;
  if (!opts.inCall) speaker.stop();
  const chat = currentChat();
  chat.messages.push({ role: 'user', text, t: Date.now() });
  chat.updated = Date.now();
  persist();
  renderMessages();
  return generate(opts);
}

async function regenerate() {
  if (busy) return;
  const chat = currentChat();
  if (chat.messages.at(-1)?.role === 'model') chat.messages.pop();
  renderMessages();
  await generate();
}

/** อ่านออกเสียงในหน้าแชท พร้อมให้ตัวละครขยับปาก */
async function say(text) {
  setRigState('speaking');
  await speaker.speak(text, { settings: S.settings, voice: voiceOf(charById(currentCharId)) });
  if (!call.active && !busy) setRigState('idle');
}

const input = $('input');
input.addEventListener('input', () => {
  input.style.height = 'auto';
  input.style.height = Math.min(160, input.scrollHeight) + 'px';
});
input.addEventListener('keydown', e => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    $('composer').requestSubmit();
  }
});
$('composer').addEventListener('submit', async e => {
  e.preventDefault();
  if (busy) { genAbort?.abort(); return; }
  const text = input.value;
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
    if (heard) {
      await send(heard, { speak: true });
    }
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
document.querySelectorAll('#historyDlg .tab').forEach(tab => tab.addEventListener('click', () => {
  document.querySelectorAll('#historyDlg .tab').forEach(t => t.classList.toggle('active', t === tab));
  document.querySelectorAll('#historyDlg .tabpane').forEach(p => p.classList.toggle('hidden', p.id !== tab.dataset.tab));
}));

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
  newChat(currentCharId);
  renderMessages();
  $('historyDlg').close();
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

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/* ================== โหมดคอลเสียง ================== */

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
  el.textContent = text;
  el.classList.toggle('user', who === 'user');
}
speaker.onLevel = l => {
  $('orb').style.setProperty('--level', l.toFixed(3));
  rigs().forEach(r => r.setLevel(l));
};
speaker.onFallback = msg => toast('เสียง Gemini ใช้ไม่ได้ (' + msg.slice(0, 80) + ') ใช้เสียงเบราว์เซอร์แทน', 5000);

const waitUntil = async cond => { while (!cond()) await sleep(150); };

async function startCall() {
  if (call.active) return;
  const c = charById(currentCharId);
  speaker.unlockAudio();
  Object.assign(call, { active: true, muted: false, typing: false, turnBusy: false, start: Date.now() });
  $('callView').classList.remove('hidden');
  $('callName').textContent = c.name;
  $('callAvatar').src = c.avatar;
  callRig?.destroy();
  callRig = null;
  const useRig = !!(c.look && !c.image);
  $('orb').classList.toggle('has-rig', useRig);
  if (useRig) callRig = new Rig($('callRig'), c.look);
  $('callBg').style.backgroundImage = `url("${c.avatar}")`;
  $('callTextForm').classList.add('hidden');
  updateCallButtons();
  caption('');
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
    caption(speakableText(last.text));
    setCallState('speaking', 'กำลังพูด…');
    await speaker.speak(last.text, { settings: S.settings, voice: voiceOf(c) });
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
    const reply = await send(text, { inCall: true });
    if (!call.active) return;
    if (!reply) {
      const err = $('messages').querySelector('.msg.error .bubble');
      if (err) {
        caption(err.textContent);
        setCallState('', 'เกิดข้อผิดพลาด');
        await sleep(3000);
      }
      return;
    }
    caption(speakableText(reply));
    setCallState('speaking', 'กำลังพูด…');
    await speaker.speak(reply, { settings: S.settings, voice: voiceOf(charById(currentCharId)) });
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
let editImage = null;   // รูปที่อัปโหลด (data URL)
let editLook = null;    // หน้าตาอนิเมะ
let previewRig = null;

const LOOK_INPUTS = { lHairC: 'hairColor', lEyeC: 'eyeColor', lOutfitC: 'outfitColor', lAccC: 'accentColor', lSkinC: 'skin' };
const PRESET_NAMES = { mina: 'มินะ (ชมพู ทวินเทล)', yuki: 'ยูกิ (ผมเงิน)', hina: 'ฮินะ (ส้ม บ๊อบ)', rin: 'ริน (ม่วง หางม้า)', nyan: 'โมจิ (หูแมว)' };

function fillSelect(sel, map, value) {
  sel.textContent = '';
  for (const [k, v] of Object.entries(map)) sel.append(new Option(v, k));
  if (value != null) sel.value = value;
}

function fillVoiceSelects(selectedBrowser, selectedGemini) {
  const sel = $('cVoice');
  sel.textContent = '';
  sel.append(new Option('อัตโนมัติ (เลือกเสียงผู้หญิงที่เข้ากับตัวละคร)', ''));
  const lang = (S.settings.speechLang || 'th-TH').slice(0, 2);
  const voices = [...getBrowserVoices()].sort((a, b) =>
    (b.lang.startsWith(lang) - a.lang.startsWith(lang)) || a.name.localeCompare(b.name));
  for (const v of voices) sel.append(new Option(`${v.name} (${v.lang})`, v.name));
  sel.value = selectedBrowser || '';
  const g = $('cGVoice');
  g.textContent = '';
  for (const v of GEMINI_VOICES) g.append(new Option(v, v));
  g.value = selectedGemini || 'Kore';
  updateVoiceHint();
}

function updateVoiceHint() {
  const lang = S.settings.speechLang || 'th-TH';
  const v = resolveVoice({ browser: $('cVoice').value }, lang, $('cName').value.trim());
  $('cVoiceHint').textContent = v
    ? ($('cVoice').value ? 'ใช้เสียง: ' : 'อัตโนมัติจะใช้: ') + v.name
    : 'ไม่พบเสียงภาษานี้ในเบราว์เซอร์ (แนะนำ Edge หรือ Chrome)';
}
$('cVoice').addEventListener('change', updateVoiceHint);
$('cName').addEventListener('change', updateVoiceHint);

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
    else previewRig = new Rig($('lookPreview'), editLook);
  } else {
    $('charAvatarPreview').src = editImage || lookToDataURL(editLook || PRESET_LOOKS.mina);
  }
}

function openCharEditor(id) {
  editingId = id;
  const c = id ? charById(id) : {
    name: '', tagline: '', persona: '', scenario: '', greeting: '',
    look: PRESET_LOOKS.mina, voice: { browser: '', rate: 1, pitch: 1.2, gemini: 'Leda' },
  };
  $('charDlgTitle').textContent = id ? 'แก้ไขตัวละคร' : 'สร้างตัวละคร';
  $('cName').value = c.name;
  $('cTag').value = c.tagline || '';
  $('cPersona').value = c.persona || '';
  $('cScenario').value = c.scenario || '';
  $('cGreeting').value = c.greeting || '';
  $('cRate').value = c.voice?.rate ?? 1;
  $('cPitch').value = c.voice?.pitch ?? 1;
  $('cRateOut').textContent = Number($('cRate').value).toFixed(2);
  $('cPitchOut').textContent = Number($('cPitch').value).toFixed(2);
  fillVoiceSelects(c.voice?.browser, c.voice?.gemini);

  // ตัวละครเก่าที่ไม่มีทั้ง look และ image (รูปตัวอักษร) -> ให้เป็นอนิเมะ
  editImage = c.image || (!c.look && c.avatar && !c.avatar.startsWith('data:image/svg') ? c.avatar : null);
  editLook = sanitizeLook(c.look || PRESET_LOOKS.mina);
  fillSelect($('lPreset'), { '': '— เลือกแบบสำเร็จรูป —', ...PRESET_NAMES }, '');
  fillSelect($('lHair'), HAIR_STYLES);
  fillSelect($('lOutfit'), OUTFITS);
  fillSelect($('lAcc'), ACCESSORIES);
  lookToForm(editLook);
  $('lMode').value = editImage ? 'image' : 'anime';
  $('cDelete').classList.toggle('hidden', !id);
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
['lHair', 'lOutfit', 'lAcc', ...Object.keys(LOOK_INPUTS)].forEach(id =>
  $(id).addEventListener('input', refreshLookPreview));

$('cRate').addEventListener('input', () => { $('cRateOut').textContent = Number($('cRate').value).toFixed(2); });
$('cPitch').addEventListener('input', () => { $('cPitchOut').textContent = Number($('cPitch').value).toFixed(2); });

async function resizeImage(file, size = 512) {
  if (!file.type.startsWith('image/')) throw new Error('กรุณาเลือกไฟล์รูปภาพ');
  if (file.size > 15 * 1024 * 1024) throw new Error('รูปใหญ่เกิน 15MB');
  const bmp = await createImageBitmap(file);
  const s = Math.min(bmp.width, bmp.height);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  canvas.getContext('2d').drawImage(bmp, (bmp.width - s) / 2, (bmp.height - s) / 2, s, s, 0, 0, size, size);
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

function voiceFromForm() {
  return {
    browser: $('cVoice').value,
    seed: $('cName').value.trim(),
    rate: Number($('cRate').value),
    pitch: Number($('cPitch').value),
    gemini: $('cGVoice').value,
  };
}

$('cTestVoice').addEventListener('click', async () => {
  speaker.unlockAudio();
  const name = $('cName').value || 'ตัวละคร';
  const text = $('cGreeting').value.replaceAll('{{char}}', name).replaceAll('{{user}}', S.settings.userName || '') || `สวัสดี ฉันชื่อ${name}`;
  const prevLevel = speaker.onLevel;
  speaker.onLevel = l => { prevLevel(l); previewRig?.setLevel(l); };
  previewRig?.setState('speaking');
  await speaker.speak(text, { settings: S.settings, voice: voiceFromForm() });
  previewRig?.setState('idle');
  speaker.onLevel = prevLevel;
});

$('charForm').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('cName').value.trim();
  if (!name) { toast('ใส่ชื่อตัวละครก่อน'); return; }
  const mode = $('lMode').value;
  if (mode === 'image' && !editImage) { toast('อัปโหลดรูปก่อน หรือเลือกแบบตัวอนิเมะ'); return; }
  const look = lookFromForm();
  const data = {
    name,
    tagline: $('cTag').value.trim(),
    persona: $('cPersona').value.trim(),
    scenario: $('cScenario').value.trim(),
    greeting: $('cGreeting').value.trim(),
    voice: voiceFromForm(),
    look,
    image: mode === 'image' ? editImage : null,
  };
  data.avatar = data.image || lookToDataURL(look);
  if (editingId) {
    Object.assign(charById(editingId), data);
  } else {
    S.characters.push({ id: uid(), ...data });
  }
  persist();
  $('charDlg').close();
  if (currentCharId) openChat(currentCharId); else renderGrid();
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

/* ================== ตั้งค่า ================== */

const KEY_HELP = {
  gemini: 'รับ key ฟรีที่ aistudio.google.com/apikey (ล็อกอิน Google แล้วกด Create API key)',
  groq: 'รับ key ฟรีที่ console.groq.com/keys',
  openrouter: 'รับ key ที่ openrouter.ai/keys แล้วเลือกโมเดลที่ลงท้ายด้วย :free',
};

function openSettings() {
  const s = S.settings;
  const prov = $('sProvider');
  prov.textContent = '';
  for (const [k, v] of Object.entries(PROVIDERS)) prov.append(new Option(v.label, k));
  prov.value = s.provider;
  $('sKey').value = s.apiKey;
  $('sKey').type = 'password';
  $('sModel').value = s.model;
  $('sTemp').value = s.temperature;
  $('sTempOut').textContent = Number(s.temperature).toFixed(2);
  $('sSafety').value = s.safety || 'relaxed';
  $('sCustom').value = s.customPrompt || '';
  $('sAutoSpeak').checked = s.autoSpeak !== false;
  $('sRate').value = s.speechRate || 1;
  $('sRateOut').textContent = Number($('sRate').value).toFixed(2);
  $('sTts').value = s.ttsEngine;
  $('sTtsModel').value = s.ttsModel;
  $('sLang').value = s.speechLang;
  $('sUser').value = s.userName;
  $('sKeep').value = s.keepChats;
  $('sAutoLock').value = s.autoLockMin;
  $('sKeyHelp').textContent = KEY_HELP[s.provider];
  $('sModelList').textContent = '';
  setKeyStatus('idle', '');
  $('sVersion').textContent = 'เวอร์ชัน ' + APP_VERSION;
  $('settingsDlg').showModal();
  if (s.apiKey) runKeyCheck();
  else setKeyStatus('idle', 'ใส่ API key แล้วระบบจะตรวจให้อัตโนมัติ');
}

function settingsFromForm() {
  return {
    ...S.settings,
    provider: $('sProvider').value,
    apiKey: $('sKey').value.trim(),
    model: $('sModel').value.trim() || PROVIDERS[$('sProvider').value].model,
    temperature: Number($('sTemp').value),
    ttsEngine: $('sTts').value,
    ttsModel: $('sTtsModel').value.trim() || 'gemini-2.5-flash-preview-tts',
    speechLang: $('sLang').value,
    userName: $('sUser').value.trim() || 'เธอ',
    keepChats: Math.min(50, Math.max(1, Number($('sKeep').value) || 5)),
    autoLockMin: Math.min(240, Math.max(1, Number($('sAutoLock').value) || 15)),
    safety: $('sSafety').value,
    customPrompt: $('sCustom').value.trim(),
    autoSpeak: $('sAutoSpeak').checked,
    speechRate: Number($('sRate').value) || 1,
  };
}

$('settingsBtn').addEventListener('click', openSettings);
$('sRate').addEventListener('input', () => { $('sRateOut').textContent = Number($('sRate').value).toFixed(2); });
$('sTemp').addEventListener('input', () => { $('sTempOut').textContent = Number($('sTemp').value).toFixed(2); });
$('sProvider').addEventListener('change', () => {
  const p = $('sProvider').value;
  $('sKeyHelp').textContent = KEY_HELP[p];
  $('sModel').value = PROVIDERS[p].model;
  $('sModelList').textContent = '';
  if (p !== S.settings.provider) $('sKey').value = '';
  if (p !== 'gemini' && $('sTts').value === 'gemini') $('sTts').value = 'browser';
  setKeyStatus('idle', 'ใส่ API key แล้วระบบจะตรวจให้อัตโนมัติ');
});
$('sKeyShow').addEventListener('click', () => {
  $('sKey').type = $('sKey').type === 'password' ? 'text' : 'password';
});
function setKeyStatus(kind, text) {
  const el = $('sStatus');
  el.className = 'key-status ' + kind;
  el.textContent = ({ ok: '✅ ', quota: '⚠️ ', busy: '⏳ ', idle: '' }[kind] ?? '❌ ') + text;
}

let checkSeq = 0;
async function runKeyCheck() {
  const s = settingsFromForm();
  const seq = ++checkSeq;
  if (!s.apiKey) { setKeyStatus('idle', 'ใส่ API key แล้วระบบจะตรวจให้อัตโนมัติ'); return null; }
  $('sTest').disabled = true;
  setKeyStatus('busy', 'กำลังตรวจ…');
  const r = await checkConnection(s, step => { if (seq === checkSeq) setKeyStatus('busy', step); });
  if (seq !== checkSeq) return null; // มีการตรวจใหม่กว่าแล้ว
  $('sTest').disabled = false;
  if (r.models?.length) {
    const dl = $('sModelList');
    dl.textContent = '';
    r.models.forEach(m => dl.append(new Option(m, m)));
  }
  if (r.model) $('sModel').value = r.model;
  setKeyStatus(r.kind, r.text);
  return r;
}

let keyTimer = 0;
$('sKey').addEventListener('input', () => {
  clearTimeout(keyTimer);
  setKeyStatus('busy', 'รอพิมพ์เสร็จ…');
  keyTimer = setTimeout(runKeyCheck, 900);
});
$('sListModels').addEventListener('click', runKeyCheck);
$('sTest').addEventListener('click', runKeyCheck);

$('settingsForm').addEventListener('submit', async e => {
  e.preventDefault();
  const next = settingsFromForm();
  const keyChanged = next.apiKey !== S.settings.apiKey || next.provider !== S.settings.provider;
  if (next.apiKey && (keyChanged || $('sStatus').classList.contains('busy') || !$('sStatus').textContent)) {
    const r = await runKeyCheck();
    if (r && r.kind === 'key') {
      setKeyStatus('bad', r.text + ' — ยังไม่ได้บันทึก แก้ key ก่อนนะ');
      return;
    }
    if (r?.model) next.model = r.model;
  }
  next.model = $('sModel').value.trim() || next.model;
  S.settings = next;
  persist();
  if (currentCharId) updateAutoSpeakBtn();
  $('settingsDlg').close();
  toast('บันทึกการตั้งค่าแล้ว (เข้ารหัสเรียบร้อย)');
});

$('sChangePass').addEventListener('click', async () => {
  const cur = prompt('ใส่รหัสผ่านปัจจุบัน');
  if (cur == null) return;
  try { await Vault.unlock(cur); } catch (e) { toast(e.message); return; }
  const np = prompt('ตั้งรหัสผ่านใหม่ (อย่างน้อย 8 ตัว)');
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
  if ($('charDlg').open) fillVoiceSelects($('cVoice').value, $('cGVoice').value);
});
setupLockScreen();
