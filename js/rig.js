// ตัวละครอนิเมะแบบเวกเตอร์ที่ขยับได้ (สไตล์ Live2D):
// กะพริบตา หายใจ โยกหัว ผมแกว่ง ตามองเมาส์ และขยับปากตามเสียง
const NS = 'http://www.w3.org/2000/svg';

export const HAIR_STYLES = {
  twin: 'ทวินเทล',
  long: 'ผมยาวตรง',
  bob: 'บ๊อบสั้น',
  pony: 'หางม้า',
  wavy: 'ยาวลอนปลาย',
};
export const ACCESSORIES = {
  none: 'ไม่มี',
  ribbon: 'โบว์',
  clip: 'กิ๊บดาว',
  headband: 'คาดผม',
  flower: 'ดอกไม้',
  cat: 'หูแมว',
};
export const OUTFITS = {
  sailor: 'ชุดกะลาสี',
  hoodie: 'ฮู้ดดี้',
  blouse: 'เสื้อเชิ้ต',
  dress: 'เดรส',
};

export const DEFAULT_LOOK = {
  hair: 'long', hairColor: '#ff8fb8', eyeColor: '#c2417a', outfit: 'sailor',
  outfitColor: '#2b3a67', accessory: 'ribbon', accentColor: '#ff4d6d', skin: '#ffe3d6',
};

const hex = (c, d) => (/^#[0-9a-f]{6}$/i.test(c || '') ? c : d);

function shade(c, amt) {
  const n = parseInt(c.slice(1), 16);
  const f = v => Math.max(0, Math.min(255, Math.round(v + (amt < 0 ? v * amt : (255 - v) * amt))));
  const r = f(n >> 16), g = f((n >> 8) & 255), b = f(n & 255);
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
}

export function sanitizeLook(look) {
  const l = { ...DEFAULT_LOOK, ...(look || {}) };
  return {
    hair: HAIR_STYLES[l.hair] ? l.hair : 'long',
    hairColor: hex(l.hairColor, DEFAULT_LOOK.hairColor),
    eyeColor: hex(l.eyeColor, DEFAULT_LOOK.eyeColor),
    outfit: OUTFITS[l.outfit] ? l.outfit : 'sailor',
    outfitColor: hex(l.outfitColor, DEFAULT_LOOK.outfitColor),
    accessory: ACCESSORIES[l.accessory] ? l.accessory : 'none',
    accentColor: hex(l.accentColor, DEFAULT_LOOK.accentColor),
    skin: hex(l.skin, DEFAULT_LOOK.skin),
  };
}

/* ---------- ชิ้นส่วนผม ---------- */

function backHair(h, H, Hd) {
  const base = `<path d="M118,190 C105,95 165,62 200,62 C235,62 295,95 282,190 C286,236 280,262 268,282 L132,282 C120,262 114,236 118,190 Z" fill="${Hd}"/>`;
  switch (h) {
    case 'long':
      return base + `<g data-part="backhair"><path d="M120,180 C100,280 98,390 112,470 C150,486 250,486 288,470 C302,390 300,280 280,180 Z" fill="${Hd}"/>
        <path d="M150,300 C145,380 150,440 160,476" stroke="${shade(Hd, -0.2)}" stroke-width="3" fill="none"/>
        <path d="M250,300 C255,380 250,440 240,476" stroke="${shade(Hd, -0.2)}" stroke-width="3" fill="none"/></g>`;
    case 'wavy':
      return base + `<g data-part="backhair"><path d="M120,180 C98,270 104,350 96,420 C88,470 120,470 118,440 C140,480 160,462 156,440 C180,486 220,486 244,440 C240,462 260,480 282,440 C280,470 312,470 304,420 C296,350 302,270 280,180 Z" fill="${Hd}"/></g>`;
    case 'bob':
      return base + `<g data-part="backhair"><path d="M118,175 C104,240 108,300 122,330 C160,346 240,346 278,330 C292,300 296,240 282,175 Z" fill="${Hd}"/></g>`;
    case 'pony':
      return base + `<g data-part="tailR" data-pivot="270,140"><path d="M262,118 C330,120 350,220 330,320 C322,380 300,420 286,440 C300,380 300,300 284,230 C276,190 268,160 250,140 Z" fill="${H}"/>
        <path d="M300,170 C318,230 318,310 300,390" stroke="${shade(H, -0.2)}" stroke-width="3" fill="none"/></g>`;
    case 'twin':
    default:
      return base + `<g data-part="tailL" data-pivot="128,130"><path d="M138,112 C80,110 52,200 60,300 C64,360 80,410 96,440 C92,380 96,310 110,250 C118,200 130,160 150,130 Z" fill="${H}"/>
          <path d="M84,180 C70,250 72,330 86,400" stroke="${shade(H, -0.2)}" stroke-width="3" fill="none"/></g>
        <g data-part="tailR" data-pivot="272,130"><path d="M262,112 C320,110 348,200 340,300 C336,360 320,410 304,440 C308,380 304,310 290,250 C282,200 270,160 250,130 Z" fill="${H}"/>
          <path d="M316,180 C330,250 328,330 314,400" stroke="${shade(H, -0.2)}" stroke-width="3" fill="none"/></g>`;
  }
}

function frontHair(h, H) {
  const dark = shade(H, -0.25);
  const light = shade(H, 0.45);
  const bangs = h === 'bob'
    ? `M124,195 C112,110 160,72 200,72 C240,72 288,110 276,195 L266,168 L254,212 L240,160 L224,210 L210,162 L198,214 L184,160 L170,210 L156,164 L144,206 L134,172 Z`
    : `M122,190 C110,105 160,70 200,70 C240,70 290,105 278,190 L268,160 L258,205 L244,152 L230,208 L214,156 L200,212 L186,156 L170,208 L156,152 L142,205 L132,160 Z`;
  return `<path d="${bangs}" fill="${H}" stroke="${dark}" stroke-width="2" stroke-linejoin="round"/>
    <path d="M150,104 C175,88 225,88 250,104" stroke="${light}" stroke-width="6" stroke-linecap="round" fill="none" opacity=".7"/>
    <path d="M200,78 C196,120 190,160 186,190" stroke="${dark}" stroke-width="2" fill="none" opacity=".5"/>
    <g data-part="lockL" data-pivot="130,170"><path d="M134,160 C118,215 116,270 128,${h === 'bob' ? 320 : 330} C136,290 142,240 150,200 Z" fill="${H}" stroke="${dark}" stroke-width="2"/></g>
    <g data-part="lockR" data-pivot="270,170"><path d="M266,160 C282,215 284,270 272,${h === 'bob' ? 320 : 330} C264,290 258,240 250,200 Z" fill="${H}" stroke="${dark}" stroke-width="2"/></g>`;
}

function accessory(a, A, h) {
  const d = shade(A, -0.3);
  switch (a) {
    case 'ribbon': {
      const pos = h === 'twin' ? [[138, 118], [262, 118]] : h === 'pony' ? [[262, 124]] : [[250, 98]];
      return pos.map(([x, y]) => `<g transform="translate(${x},${y})"><path d="M0,0 L-22,-14 L-20,14 Z M0,0 L22,-14 L20,14 Z" fill="${A}" stroke="${d}" stroke-width="2" stroke-linejoin="round"/><circle r="6" fill="${d}"/></g>`).join('');
    }
    case 'clip':
      return `<g transform="translate(248,112) rotate(15)"><path d="M0,-12 L3.5,-4 L12,-4 L5,2 L8,11 L0,5 L-8,11 L-5,2 L-12,-4 L-3.5,-4 Z" fill="${A}" stroke="${d}" stroke-width="1.5"/></g>`;
    case 'headband':
      return `<path d="M124,140 C140,82 260,82 276,140" stroke="${A}" stroke-width="10" fill="none" stroke-linecap="round"/>`;
    case 'flower':
      return `<g transform="translate(252,108)">${[0, 72, 144, 216, 288].map(r => `<ellipse rx="7" ry="12" cy="-10" fill="${A}" transform="rotate(${r})"/>`).join('')}<circle r="6" fill="#ffe066"/></g>`;
    case 'cat':
      return `<path d="M132,112 L142,52 L180,86 Z" fill="${shade(A, 0)}" stroke="${d}" stroke-width="2"/><path d="M146,96 L148,70 L168,88 Z" fill="#ffc2d4"/>
        <path d="M268,112 L258,52 L220,86 Z" fill="${A}" stroke="${d}" stroke-width="2"/><path d="M254,96 L252,70 L232,88 Z" fill="#ffc2d4"/>`;
    default:
      return '';
  }
}

function outfit(o, O, A, skin) {
  const d = shade(O, -0.3);
  const body = `<path d="M70,500 C74,410 130,372 200,366 C270,372 326,410 330,500 Z" fill="${O}"/>`;
  switch (o) {
    case 'hoodie':
      return body + `<path d="M150,370 C160,400 240,400 250,370 C240,388 160,388 150,370 Z" fill="${d}"/>
        <path d="M184,392 L180,440 M216,392 L220,440" stroke="#fff" stroke-width="3" stroke-linecap="round"/>`;
    case 'blouse':
      return `<path d="M70,500 C74,410 130,372 200,366 C270,372 326,410 330,500 Z" fill="#f7f7fb"/>
        <path d="M200,370 L168,366 L182,402 Z M200,370 L232,366 L218,402 Z" fill="#fff" stroke="#c9c9d6" stroke-width="2"/>
        <path d="M200,380 L190,400 L200,430 L210,400 Z" fill="${O}"/>`;
    case 'dress':
      return body + `<path d="M150,372 C170,410 230,410 250,372" fill="${skin}"/>
        <path d="M150,372 C170,410 230,410 250,372" stroke="${A}" stroke-width="4" fill="none"/>`;
    case 'sailor':
    default:
      return body + `<path d="M126,384 L200,450 L274,384 L262,378 L200,428 L138,378 Z" fill="#fff"/>
        <path d="M200,428 L186,450 L200,462 L214,450 Z" fill="${A}"/>
        <path d="M200,440 L178,480 M200,440 L222,480" stroke="${A}" stroke-width="8" stroke-linecap="round"/>`;
  }
}

function eye(cx, cy, E, id, flip) {
  const dark = shade(E, -0.55);
  const light = shade(E, 0.5);
  const s = flip ? -1 : 1;
  return `<g data-part="eye" data-cy="${cy}">
    <clipPath id="${id}"><path d="M${cx - 21 * s},${cy - 6} C${cx - 14 * s},${cy - 20} ${cx + 12 * s},${cy - 22} ${cx + 21 * s},${cy - 10} C${cx + 23 * s},${cy + 8} ${cx + 12 * s},${cy + 22} ${cx},${cy + 22} C${cx - 14 * s},${cy + 22} ${cx - 23 * s},${cy + 10} ${cx - 21 * s},${cy - 6} Z"/></clipPath>
    <path d="M${cx - 21 * s},${cy - 6} C${cx - 14 * s},${cy - 20} ${cx + 12 * s},${cy - 22} ${cx + 21 * s},${cy - 10} C${cx + 23 * s},${cy + 8} ${cx + 12 * s},${cy + 22} ${cx},${cy + 22} C${cx - 14 * s},${cy + 22} ${cx - 23 * s},${cy + 10} ${cx - 21 * s},${cy - 6} Z" fill="#fff"/>
    <g clip-path="url(#${id})"><g data-part="iris">
      <ellipse cx="${cx}" cy="${cy + 3}" rx="15" ry="20" fill="${E}"/>
      <ellipse cx="${cx}" cy="${cy - 4}" rx="15" ry="11" fill="${dark}" opacity=".55"/>
      <ellipse cx="${cx}" cy="${cy + 12}" rx="10" ry="7" fill="${light}" opacity=".6"/>
      <ellipse cx="${cx}" cy="${cy + 3}" rx="7" ry="10" fill="${dark}"/>
      <circle cx="${cx + 6 * s}" cy="${cy - 5}" r="5.5" fill="#fff"/>
      <circle cx="${cx - 6 * s}" cy="${cy + 11}" r="2.5" fill="#fff" opacity=".9"/>
    </g></g>
    <path d="M${cx - 24 * s},${cy - 2} C${cx - 16 * s},${cy - 22} ${cx + 14 * s},${cy - 26} ${cx + 25 * s},${cy - 10} L${cx + 28 * s},${cy - 13}" stroke="#2b1b2e" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M${cx - 12 * s},${cy + 22} C${cx - 4 * s},${cy + 25} ${cx + 6 * s},${cy + 25} ${cx + 12 * s},${cy + 21}" stroke="#2b1b2e" stroke-width="1.5" fill="none" opacity=".5"/>
  </g>`;
}

/** สร้าง SVG ของตัวละคร (ใช้ทั้งรูปนิ่งและตัวที่ขยับได้) */
export function renderSVG(lookIn, idp = 'r') {
  const L = sanitizeLook(lookIn);
  const H = L.hairColor;
  const Hd = shade(H, -0.18);
  const skin = L.skin;
  const skinShade = shade(skin, -0.12);
  return `<svg xmlns="${NS}" viewBox="0 0 400 500" class="rig-svg">
  <defs><radialGradient id="${idp}bg" cx="50%" cy="40%" r="70%"><stop offset="0" stop-color="${shade(H, 0.75)}"/><stop offset="1" stop-color="${shade(L.outfitColor, 0.35)}"/></radialGradient></defs>
  <rect width="400" height="500" fill="url(#${idp}bg)" data-part="bg"/>
  <g data-part="headback" data-pivot="200,320">${backHair(L.hair, H, Hd)}</g>
  <g data-part="body">
    ${outfit(L.outfit, L.outfitColor, L.accentColor, skin)}
    <path d="M180,300 L180,372 C190,384 210,384 220,372 L220,300 Z" fill="${skin}"/>
    <path d="M180,330 C192,346 208,346 220,330 L220,316 L180,316 Z" fill="${skinShade}"/>
  </g>
  <g data-part="head" data-pivot="200,320">
    <ellipse cx="128" cy="222" rx="9" ry="15" fill="${skinShade}"/>
    <ellipse cx="272" cy="222" rx="9" ry="15" fill="${skinShade}"/>
    <path d="M126,170 C124,240 154,292 200,314 C246,292 276,240 274,170 C274,110 126,110 126,170 Z" fill="${skin}"/>
    <ellipse cx="156" cy="258" rx="17" ry="8" fill="#ff8fa3" opacity=".45" data-part="blush"/>
    <ellipse cx="244" cy="258" rx="17" ry="8" fill="#ff8fa3" opacity=".45" data-part="blush"/>
    <g data-part="face">
      <g data-part="brows"><path d="M148,184 Q166,176 184,182" stroke="${shade(H, -0.45)}" stroke-width="3.5" fill="none" stroke-linecap="round"/>
        <path d="M252,184 Q234,176 216,182" stroke="${shade(H, -0.45)}" stroke-width="3.5" fill="none" stroke-linecap="round"/></g>
      ${eye(166, 222, L.eyeColor, idp + 'eL', false)}
      ${eye(234, 222, L.eyeColor, idp + 'eR', true)}
      <path d="M199,254 L201,258" stroke="${shade(skin, -0.3)}" stroke-width="2.5" stroke-linecap="round"/>
      <path data-part="mouth" d="M188,276 Q200,282 212,276 Q200,279 188,276 Z" fill="#8c2f45" stroke="#6b2236" stroke-width="2" stroke-linejoin="round"/>
      <path data-part="tongue" d="M194,282 Q200,279 206,282 Q200,286 194,282 Z" fill="#ff7a8f" opacity="0"/>
    </g>
    ${frontHair(L.hair, H)}
    ${accessory(L.accessory, L.accentColor, L.hair)}
  </g>
</svg>`;
}

/** รูปนิ่งเป็น data URL สำหรับการ์ด/ไอคอน */
export function lookToDataURL(look) {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(renderSVG(look, 's'));
}

let rigCount = 0;

// ท่าทางสีหน้าตามอารมณ์
const MOOD_FACE = {
  neutral: { brow: 0, tilt: 0, blush: 0.4, smile: 0.35, eye: 1, head: 0, look: null },
  calm: { brow: 0, tilt: 0, blush: 0.4, smile: 0.4, eye: 0.92, head: 1, look: null },
  happy: { brow: -3, tilt: 0, blush: 0.6, smile: 1, eye: 0.86, head: 2, look: null },
  excited: { brow: -5, tilt: 0, blush: 0.7, smile: 1, eye: 1.1, head: 0, look: null, bounce: 1 },
  shy: { brow: 0, tilt: 9, blush: 1, smile: 0.45, eye: 0.82, head: 5, look: { x: -0.75, y: 0.45 }, hearts: 0.25 },
  teasing: { brow: -2, tilt: -7, blush: 0.55, smile: 0.85, eye: 0.88, head: -5, look: null, wink: 1 },
  love: { brow: -2, tilt: 4, blush: 1, smile: 0.9, eye: 0.78, head: 4, look: null, hearts: 1 },
  sad: { brow: 1, tilt: 14, blush: 0.25, smile: -0.8, eye: 0.78, head: 3, look: { x: 0.1, y: 0.7 } },
  angry: { brow: 3, tilt: -15, blush: 0.8, smile: -0.55, eye: 0.88, head: -2, look: null },
  surprised: { brow: -8, tilt: 3, blush: 0.5, smile: 0, eye: 1.18, head: 0, look: null, oMouth: 0.45 },
  sleepy: { brow: 1, tilt: 5, blush: 0.4, smile: 0.2, eye: 0.42, head: 7, look: { x: 0, y: 0.3 } },
  whisper: { brow: -1, tilt: 4, blush: 0.85, smile: 0.5, eye: 0.82, head: 6, look: null },
};
export const RIG_MOODS = Object.keys(MOOD_FACE);

/** ตัวละครที่ขยับได้ */
export class Rig {
  constructor(container, look) {
    this.container = container;
    this.level = 0;
    this.smooth = 0;
    this.state = 'idle';
    this.look = { x: 0, y: 0 };
    this.target = { x: 0, y: 0 };
    this.nextBlink = performance.now() + 1500;
    this.blinkStart = -1;
    this.nextSaccade = 0;
    this.pointer = null;
    this.raf = 0;
    this.mood = 'neutral';
    this.face = { ...MOOD_FACE.neutral };
    this.nextWink = 0;
    this.winkStart = -1;
    this.nextHeart = 0;
    this.setLook(look);
    this._onMove = e => {
      const r = this.container.getBoundingClientRect();
      if (!r.width) return;
      const cx = r.left + r.width / 2, cy = r.top + r.height * 0.42;
      this.pointer = {
        x: Math.max(-1, Math.min(1, (e.clientX - cx) / (window.innerWidth / 2))),
        y: Math.max(-1, Math.min(1, (e.clientY - cy) / (window.innerHeight / 2))),
        t: performance.now(),
      };
    };
    window.addEventListener('pointermove', this._onMove, { passive: true });
    this._loop = this._loop.bind(this);
    this.raf = requestAnimationFrame(this._loop);
  }

  setLook(look) {
    this.container.innerHTML = renderSVG(look, 'g' + (++rigCount) + '_');
    const q = s => this.container.querySelector(`[data-part="${s}"]`);
    const all = s => [...this.container.querySelectorAll(`[data-part="${s}"]`)];
    this.el = {
      head: q('head'), headback: q('headback'), body: q('body'), mouth: q('mouth'), tongue: q('tongue'), brows: q('brows'),
      eyes: all('eye'), irises: all('iris'), blush: all('blush'),
      sway: ['lockL', 'lockR', 'tailL', 'tailR', 'backhair'].map(q).filter(Boolean),
    };
    [this.el.browL, this.el.browR] = this.el.brows ? [...this.el.brows.children] : [];
  }

  /** ความดังของเสียงพูด 0..1 (ใช้ขยับปาก) */
  setLevel(l) { this.level = l; }
  /** idle | listening | thinking | speaking */
  setState(s) { this.state = s; }
  /** happy | shy | teasing | love | sad | angry | surprised | excited | calm | sleepy | whisper */
  setMood(m) { this.mood = MOOD_FACE[m] ? m : 'neutral'; }

  _heart() {
    const h = document.createElement('span');
    h.className = 'rig-heart';
    h.textContent = Math.random() < 0.8 ? '♥' : '✦';
    h.style.left = (30 + Math.random() * 40) + '%';
    h.style.setProperty('--drift', (Math.random() * 60 - 30) + 'px');
    this.container.append(h);
    setTimeout(() => h.remove(), 2600);
  }

  _pivot(el) {
    const p = (el.dataset.pivot || '200,250').split(',').map(Number);
    return p;
  }

  _loop(now) {
    this.raf = requestAnimationFrame(this._loop);
    if (document.hidden || !this.container.isConnected || !this.container.offsetParent) return;
    const t = now / 1000;
    const st = this.state;
    const target = MOOD_FACE[this.mood] || MOOD_FACE.neutral;
    const f = this.face;
    for (const k of ['brow', 'tilt', 'blush', 'smile', 'eye', 'head']) f[k] += (target[k] - f[k]) * 0.08;
    f.oMouth = (f.oMouth || 0) + ((target.oMouth || 0) - (f.oMouth || 0)) * 0.1;
    if (target.hearts && now > this.nextHeart) {
      this.nextHeart = now + 700 + Math.random() * 1400 / target.hearts;
      if (Math.random() < target.hearts) this._heart();
    }

    // ปาก: ทำให้ลื่นขึ้น
    this.smooth += (this.level - this.smooth) * 0.45;
    const open = Math.max(0, Math.min(1, this.smooth));

    // สายตา: ตามเมาส์ / มองขึ้นเวลาคิด / กลอกตาสุ่มเวลาว่าง
    if (st === 'thinking') this.target = { x: 0.55, y: -0.8 };
    else if (target.look && st !== 'listening' && !(this.pointer && now - this.pointer.t < 1200)) this.target = target.look;
    else if (this.pointer && now - this.pointer.t < 2500) this.target = { x: this.pointer.x, y: this.pointer.y };
    else if (now > this.nextSaccade) {
      this.target = st === 'idle' ? { x: (Math.random() - 0.5) * 1.2, y: (Math.random() - 0.5) * 0.6 } : { x: 0, y: 0 };
      this.nextSaccade = now + 1200 + Math.random() * 2500;
    }
    this.look.x += (this.target.x - this.look.x) * 0.12;
    this.look.y += (this.target.y - this.look.y) * 0.12;

    // หัว: หายใจ + โยก + พยักหน้าตอนพูด
    const breathe = Math.sin(t * 1.7);
    let angle = Math.sin(t * 0.55) * 2.2 + Math.sin(t * 1.3) * 0.6 + this.look.x * 4;
    if (st === 'thinking') angle += 5;
    angle += f.head;
    const bounce = target.bounce ? Math.abs(Math.sin(t * 5)) * 4 : 0;
    if (st === 'listening') angle += Math.sin(t * 0.9) * 1.5 - 3;
    const nod = st === 'speaking' ? open * 5 + Math.sin(t * 7) * open * 1.5 : 0;
    const [hx, hy] = this._pivot(this.el.head);
    const headT = `translate(${(this.look.x * 5).toFixed(2)},${(breathe * 1.6 + nod + this.look.y * 3 - bounce).toFixed(2)}) rotate(${angle.toFixed(2)},${hx},${hy})`;
    this.el.head.setAttribute('transform', headT);
    this.el.headback.setAttribute('transform', headT);
    this.el.body.setAttribute('transform', `translate(0,${(breathe * 1.2).toFixed(2)})`);

    // ผมแกว่ง (ตามหลังการหมุนหัวเล็กน้อย)
    this.el.sway.forEach((el, i) => {
      const [px, py] = this._pivot(el);
      const a = -angle * 0.5 + Math.sin(t * 1.4 + i * 0.9) * 2.2;
      el.setAttribute('transform', `rotate(${a.toFixed(2)},${px},${py})`);
    });

    // ตา: กะพริบแบบสุ่ม
    let lid = 1;
    if (now > this.nextBlink && this.blinkStart < 0) this.blinkStart = now;
    if (this.blinkStart >= 0) {
      const p = (now - this.blinkStart) / 140;
      if (p >= 2) {
        this.blinkStart = -1;
        this.nextBlink = now + 1800 + Math.random() * 3800;
        if (Math.random() < 0.15) this.nextBlink = now + 180; // กะพริบสองที
      } else lid = Math.max(0.08, Math.abs(1 - p));
    }
    if (st === 'speaking' && open > 0.7) lid = Math.min(lid, 0.92);
    // ขยิบตา (ตอนแกล้ง/ยั่ว)
    let wink = 1;
    if (target.wink && now > this.nextWink && this.winkStart < 0) this.winkStart = now;
    if (this.winkStart >= 0) {
      const p = (now - this.winkStart) / 260;
      if (p >= 2) { this.winkStart = -1; this.nextWink = now + 3500 + Math.random() * 4000; }
      else wink = Math.max(0.06, Math.abs(1 - p));
    }
    const eyeOpen = f.eye;
    const wide = eyeOpen > 1 ? eyeOpen : 1;
    this.el.eyes.forEach((e, i) => {
      const cy = Number(e.dataset.cy) - 6;
      const cx = i === 0 ? 166 : 234;
      const l = Math.max(0.05, lid * Math.min(1, eyeOpen) * (i === 1 ? wink : 1));
      e.setAttribute('transform', `translate(${cx},${cy}) scale(${wide.toFixed(3)},${(l * wide).toFixed(3)}) translate(${-cx},${-cy})`);
    });
    this.el.blush.forEach(b => b.setAttribute('opacity', (0.15 + f.blush * 0.6).toFixed(3)));
    this.el.irises.forEach(e => e.setAttribute('transform', `translate(${(this.look.x * 6).toFixed(2)},${(this.look.y * 4).toFixed(2)})`));
    const by = f.brow + (st === 'listening' ? -4 : st === 'thinking' ? -2 : open * -2);
    this.el.brows.setAttribute('transform', `translate(0,${by.toFixed(2)})`);
    this.el.browL?.setAttribute('transform', `rotate(${(-f.tilt).toFixed(2)},176,181)`);
    this.el.browR?.setAttribute('transform', `rotate(${(f.tilt).toFixed(2)},224,181)`);

    // ปาก (ยิ้ม/บึ้ง ตามอารมณ์ + เปิดตามเสียง)
    const sm = f.smile;
    const openAll = Math.max(open, f.oMouth);
    const w = 12 + openAll * 3 - (f.oMouth > 0.2 ? 4 : 0);
    const corner = 276 - sm * 3;
    const top = 276 - openAll * 2 + sm * 1.5;
    const bottom = 279 + openAll * 16 + sm * 3;
    this.el.mouth.setAttribute('d',
      openAll < 0.05
        ? `M188,${corner.toFixed(1)} Q200,${(276 + 8 * sm).toFixed(1)} 212,${corner.toFixed(1)} Q200,${(276 + 8 * sm - 3).toFixed(1)} 188,${corner.toFixed(1)} Z`
        : `M${200 - w},${corner.toFixed(1)} Q200,${top.toFixed(1)} ${200 + w},${corner.toFixed(1)} Q${200 + w * 0.6},${bottom.toFixed(1)} 200,${bottom.toFixed(1)} Q${200 - w * 0.6},${bottom.toFixed(1)} ${200 - w},${corner.toFixed(1)} Z`);
    this.el.tongue.setAttribute('opacity', open > 0.25 ? '1' : '0');
    this.el.tongue.setAttribute('transform', `translate(0,${(open * 10).toFixed(2)})`);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener('pointermove', this._onMove);
    this.container.textContent = '';
  }
}

/** ตัวละครสาว ๆ เริ่มต้น */
export const PRESET_LOOKS = {
  mina: { hair: 'twin', hairColor: '#ff9ec4', eyeColor: '#d6336c', outfit: 'sailor', outfitColor: '#2b3a67', accessory: 'ribbon', accentColor: '#ff4d6d', skin: '#ffe6da' },
  yuki: { hair: 'long', hairColor: '#e4ebf5', eyeColor: '#3b82f6', outfit: 'dress', outfitColor: '#5b6fa8', accessory: 'flower', accentColor: '#a5d8ff', skin: '#fff0ea' },
  hina: { hair: 'bob', hairColor: '#ffa94d', eyeColor: '#2f9e44', outfit: 'hoodie', outfitColor: '#ffd43b', accessory: 'clip', accentColor: '#ff6b6b', skin: '#ffe3d1' },
  rin: { hair: 'pony', hairColor: '#5f3dc4', eyeColor: '#c92a2a', outfit: 'blouse', outfitColor: '#1c1c2e', accessory: 'ribbon', accentColor: '#1c1c2e', skin: '#ffe9df' },
  nyan: { hair: 'wavy', hairColor: '#4a3428', eyeColor: '#f08c00', outfit: 'hoodie', outfitColor: '#ffc9de', accessory: 'cat', accentColor: '#4a3428', skin: '#ffe6d5' },
};
