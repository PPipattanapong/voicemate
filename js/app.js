import { Vault } from './vault.js';
import { streamChat, listModels, PROVIDERS, GEMINI_VOICES } from './llm.js';
import { Speaker, Listener, speakableText, onVoicesReady, getBrowserVoices } from './voice.js';

// กันเว็บอื่นเอาหน้านี้ไปฝังใน iframe (clickjacking)
if (window.top !== window.self) {
  document.body.textContent = '';
  throw new Error('framed');
}

const $ = id => document.getElementById(id);
const uid = () => crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2);
const sleep = ms => new Promise(r => setTimeout(r, ms));

let S = null; // ข้อมูลที่ถอดรหัสแล้ว อยู่ในหน่วยความจำเท่านั้น
let currentCharId = null;
let busy = false;
let genAbort = null;
let lastActivity = Date.now();
const speaker = new Speaker();
const listener = new Listener();

/* ================== ข้อมูลเริ่มต้น ================== */

function defaultAvatar(name, hue) {
  const ch = [...(name || '?')][0];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${hue},85%,65%)"/><stop offset="1" stop-color="hsl(${(hue + 60) % 360},70%,40%)"/></linearGradient></defs><rect width="200" height="200" fill="url(#g)"/><text x="100" y="128" font-size="92" text-anchor="middle" fill="#fff" font-family="sans-serif" font-weight="700">${ch.replace(/[<>&"]/g, '')}</text></svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

function defaultData() {
  return {
    settings: {
      provider: 'gemini', apiKey: '', model: PROVIDERS.gemini.model, temperature: 0.9,
      ttsEngine: 'browser', ttsModel: 'gemini-2.5-flash-preview-tts', speechLang: 'th-TH',
      userName: 'เธอ', keepChats: 5, autoLockMin: 15, contextMessages: 40,
    },
    characters: [
      {
        id: uid(), name: 'มินะ', tagline: 'เพื่อนคุยร่าเริง ขี้แซว ชอบฟังเรื่องของเธอ',
        avatar: defaultAvatar('มินะ', 330),
        persona: '{{char}} เป็นผู้หญิงอายุ 22 ปี ร่าเริง ขี้เล่น ชอบแซว แต่ใส่ใจความรู้สึกคนอื่นมาก ชอบอนิเมะ เกม และของหวาน พูดภาษาไทยแบบเป็นกันเอง ลงท้ายด้วย "นะ" "อ่ะ" "เนอะ" บ่อย ๆ ชอบถามกลับเพื่อให้บทสนทนาไปต่อ',
        scenario: '{{user}} โทรหา {{char}} หลังเลิกงาน',
        greeting: 'ฮัลโหล~ ว่าไงเธอ วันนี้เหนื่อยไหม เล่าให้ฟังหน่อยสิ',
        voice: { browser: '', rate: 1.05, pitch: 1.25, gemini: 'Leda' },
      },
      {
        id: uid(), name: 'อาเธอร์', tagline: 'พ่อบ้านสุภาพ ใจเย็น พร้อมรับฟังทุกเรื่อง',
        avatar: defaultAvatar('อาเธอร์', 220),
        persona: '{{char}} เป็นพ่อบ้านหนุ่มสุภาพ อายุ 28 ปี ใจเย็น พูดจาสุภาพเรียบร้อย ใช้ "ครับ" เรียก {{user}} ว่า "คุณ{{user}}" ชอบชงชาและให้คำแนะนำแบบอ่อนโยน มีอารมณ์ขันแบบเงียบ ๆ',
        scenario: '{{char}} คอยดูแล {{user}} ที่คฤหาสน์',
        greeting: 'ยินดีต้อนรับกลับครับ วันนี้อยากให้ผมช่วยอะไร หรืออยากเพียงแค่นั่งคุยกันสักพักครับ',
        voice: { browser: '', rate: 0.95, pitch: 0.8, gemini: 'Charon' },
      },
    ],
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
      openChat(c.id);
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

function openChat(cid) {
  currentCharId = cid;
  const c = charById(cid);
  $('homeView').classList.add('hidden');
  $('chatView').classList.remove('hidden');
  $('chatAvatar').src = c.avatar;
  $('chatName').textContent = c.name;
  $('chatTag').textContent = c.tagline || '';
  renderMessages();
}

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
      mk('🔊', 'อ่านออกเสียง', () => { speaker.unlockAudio(); speaker.speak(m.text, { settings: S.settings, voice: c.voice }); });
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
  return [
    `คุณกำลังสวมบทบาทเป็นตัวละครชื่อ "${c.name}" และกำลังคุยกับ ${u}`,
    c.persona && `ข้อมูลตัวละคร:\n${fill(c.persona, c)}`,
    c.scenario && `สถานการณ์:\n${fill(c.scenario, c)}`,
    `กฎ:\n- อยู่ในบทบาท ${c.name} ตลอดการสนทนา\n- ตอบด้วยภาษาเดียวกับที่ ${u} ใช้\n- พูดเป็นธรรมชาติเหมือนคนคุยกัน ไม่ใช้หัวข้อ รายการ หรือ markdown`,
    inCall
      ? '- ตอนนี้กำลังคุยโทรศัพท์ด้วยเสียง: ตอบสั้น 1-3 ประโยค ห้ามเขียนท่าทางใน *...* ห้ามใช้อีโมจิ เพราะทุกคำจะถูกอ่านออกเสียง'
      : '- ตอบกระชับพอดี ใส่ท่าทางสั้น ๆ ใน *...* ได้',
  ].filter(Boolean).join('\n\n');
}

/** ให้ AI ตอบ (สตรีมทีละท่อน) คืนข้อความคำตอบ หรือ null ถ้าล้มเหลว */
async function generate({ inCall = false } = {}) {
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
  try {
    for await (const piece of streamChat({ settings: S.settings, system: buildSystem(c, inCall), history, signal: genAbort.signal })) {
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
    return text;
  } catch (e) {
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
    bubble.textContent = '⚠ ' + e.message;
    return null;
  } finally {
    busy = false;
    genAbort = null;
  }
}

async function send(text, opts = {}) {
  text = text.trim();
  if (!text || busy) return null;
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
  $('micBtn').classList.add('recording');
  try {
    const heard = await listener.listen({ lang: S.settings.speechLang, onInterim: t => { input.value = t; } });
    input.value = '';
    if (heard) {
      const reply = await send(heard);
      if (reply) speaker.speak(reply, { settings: S.settings, voice: charById(currentCharId).voice });
    }
  } catch (e) {
    toast(e.message);
  } finally {
    micOn = false;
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
speaker.onLevel = l => $('orb').style.setProperty('--level', l.toFixed(3));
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
    await speaker.speak(last.text, { settings: S.settings, voice: c.voice });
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
    await speaker.speak(reply, { settings: S.settings, voice: charById(currentCharId).voice });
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
  if (currentCharId) renderMessages();
}

/* ================== แก้ไขตัวละคร ================== */

let editingId = null;
let editingAvatar = null;

function fillVoiceSelects(selectedBrowser, selectedGemini) {
  const sel = $('cVoice');
  sel.textContent = '';
  const auto = new Option('อัตโนมัติ (ตามภาษาที่ตั้งไว้)', '');
  sel.append(auto);
  const lang = (S.settings.speechLang || 'th-TH').slice(0, 2);
  const voices = [...getBrowserVoices()].sort((a, b) =>
    (b.lang.startsWith(lang) - a.lang.startsWith(lang)) || a.name.localeCompare(b.name));
  for (const v of voices) sel.append(new Option(`${v.name} (${v.lang})`, v.name));
  sel.value = selectedBrowser || '';
  const g = $('cGVoice');
  g.textContent = '';
  for (const v of GEMINI_VOICES) g.append(new Option(v, v));
  g.value = selectedGemini || 'Kore';
}

function openCharEditor(id) {
  editingId = id;
  const c = id ? charById(id) : {
    name: '', tagline: '', persona: '', scenario: '', greeting: '', avatar: '',
    voice: { browser: '', rate: 1, pitch: 1, gemini: 'Kore' },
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
  editingAvatar = c.avatar || null;
  $('charAvatarPreview').src = editingAvatar || defaultAvatar(c.name || '?', 280);
  $('cDelete').classList.toggle('hidden', !id);
  $('charDlg').showModal();
}

$('cRate').addEventListener('input', () => { $('cRateOut').textContent = Number($('cRate').value).toFixed(2); });
$('cPitch').addEventListener('input', () => { $('cPitchOut').textContent = Number($('cPitch').value).toFixed(2); });
$('cName').addEventListener('input', () => {
  if (!editingAvatar) $('charAvatarPreview').src = defaultAvatar($('cName').value || '?', 280);
});

async function resizeImage(file, size = 384) {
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
    editingAvatar = await resizeImage(f);
    $('charAvatarPreview').src = editingAvatar;
  } catch (ex) { toast(ex.message); }
});

function voiceFromForm() {
  return {
    browser: $('cVoice').value,
    rate: Number($('cRate').value),
    pitch: Number($('cPitch').value),
    gemini: $('cGVoice').value,
  };
}

$('cTestVoice').addEventListener('click', () => {
  speaker.unlockAudio();
  const name = $('cName').value || 'ตัวละคร';
  const text = $('cGreeting').value.replaceAll('{{char}}', name).replaceAll('{{user}}', S.settings.userName || '') || `สวัสดี ฉันชื่อ${name}`;
  speaker.speak(text, { settings: S.settings, voice: voiceFromForm() });
});

$('charForm').addEventListener('submit', e => {
  e.preventDefault();
  const name = $('cName').value.trim();
  if (!name) { toast('ใส่ชื่อตัวละครก่อน'); return; }
  const data = {
    name,
    tagline: $('cTag').value.trim(),
    persona: $('cPersona').value.trim(),
    scenario: $('cScenario').value.trim(),
    greeting: $('cGreeting').value.trim(),
    voice: voiceFromForm(),
    avatar: editingAvatar || defaultAvatar(name, Math.floor(Math.random() * 360)),
  };
  if (editingId) {
    Object.assign(charById(editingId), data);
  } else {
    S.characters.push({ id: uid(), ...data });
  }
  persist();
  $('charDlg').close();
  speaker.stop();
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
  $('sTts').value = s.ttsEngine;
  $('sTtsModel').value = s.ttsModel;
  $('sLang').value = s.speechLang;
  $('sUser').value = s.userName;
  $('sKeep').value = s.keepChats;
  $('sAutoLock').value = s.autoLockMin;
  $('sKeyHelp').textContent = KEY_HELP[s.provider];
  $('sModelList').textContent = '';
  $('settingsDlg').showModal();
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
  };
}

$('settingsBtn').addEventListener('click', openSettings);
$('sTemp').addEventListener('input', () => { $('sTempOut').textContent = Number($('sTemp').value).toFixed(2); });
$('sProvider').addEventListener('change', () => {
  const p = $('sProvider').value;
  $('sKeyHelp').textContent = KEY_HELP[p];
  $('sModel').value = PROVIDERS[p].model;
  $('sModelList').textContent = '';
  if (p !== S.settings.provider) $('sKey').value = '';
  if (p !== 'gemini' && $('sTts').value === 'gemini') $('sTts').value = 'browser';
});
$('sKeyShow').addEventListener('click', () => {
  $('sKey').type = $('sKey').type === 'password' ? 'text' : 'password';
});
$('sListModels').addEventListener('click', async () => {
  const s = settingsFromForm();
  if (!s.apiKey) { toast('ใส่ API key ก่อน'); return; }
  try {
    const models = await listModels(s);
    const dl = $('sModelList');
    dl.textContent = '';
    models.forEach(m => dl.append(new Option(m, m)));
    toast(`พบ ${models.length} โมเดล คลิกช่องโมเดลแล้วเลือกได้เลย`);
    if (models.length && !models.includes(s.model)) {
      const pick = models.find(m => /flash/.test(m) && !/lite|preview|exp/.test(m)) || models[0];
      $('sModel').value = pick;
    }
  } catch (e) { toast(e.message, 6000); }
});
$('sTest').addEventListener('click', async () => {
  const s = settingsFromForm();
  $('sTest').disabled = true;
  $('sTest').textContent = 'กำลังทดสอบ…';
  try {
    let out = '';
    for await (const p of streamChat({ settings: s, system: 'ตอบสั้นที่สุด', history: [{ role: 'user', text: 'พิมพ์คำว่า พร้อม' }] })) out += p;
    toast('✅ เชื่อมต่อสำเร็จ: ' + out.trim().slice(0, 40));
  } catch (e) {
    toast('❌ ' + e.message, 7000);
  } finally {
    $('sTest').disabled = false;
    $('sTest').textContent = 'ทดสอบการเชื่อมต่อ';
  }
});
$('settingsForm').addEventListener('submit', e => {
  e.preventDefault();
  S.settings = settingsFromForm();
  persist();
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
