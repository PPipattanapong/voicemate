// ตู้เซฟข้อมูล: ทุกอย่าง (API key, ตัวละคร, แชท) ถูกเข้ารหัสก่อนเก็บลง localStorage
import { deriveKey, encryptJSON, decryptJSON, toB64, fromB64, randomSalt, ITERATIONS } from './crypto.js?v=202612102231';

const VAULT_KEY = 'voicemate.vault.v1';
const FAIL_KEY = 'voicemate.fails';

let key = null;
let meta = null;

function readFails() {
  try { return JSON.parse(localStorage.getItem(FAIL_KEY)) || { n: 0, until: 0 }; }
  catch { return { n: 0, until: 0 }; }
}

export const Vault = {
  exists() { return !!localStorage.getItem(VAULT_KEY); },
  isUnlocked() { return !!key; },

  /** วินาทีที่ต้องรอก่อนลองรหัสใหม่ (กันเดารหัส) */
  lockoutRemaining() {
    const f = readFails();
    return Math.max(0, Math.ceil((f.until - Date.now()) / 1000));
  },

  async create(passphrase, data) {
    const salt = randomSalt();
    key = await deriveKey(passphrase, salt);
    meta = { v: 1, salt: toB64(salt), iter: ITERATIONS };
    await this.save(data);
  },

  async unlock(passphrase) {
    const wait = this.lockoutRemaining();
    if (wait > 0) throw new Error(`ใส่รหัสผิดหลายครั้ง รออีก ${wait} วินาที`);
    const raw = JSON.parse(localStorage.getItem(VAULT_KEY));
    const k = await deriveKey(passphrase, fromB64(raw.salt), raw.iter);
    let data;
    try {
      data = await decryptJSON(k, raw.iv, raw.ct);
    } catch {
      const f = readFails();
      f.n += 1;
      // ผิดเกิน 3 ครั้ง เริ่มหน่วงเวลาแบบทวีคูณ (สูงสุด 1 ชั่วโมง)
      if (f.n >= 3) f.until = Date.now() + Math.min(3600, 15 * 2 ** (f.n - 3)) * 1000;
      localStorage.setItem(FAIL_KEY, JSON.stringify(f));
      throw new Error('รหัสผ่านไม่ถูกต้อง');
    }
    localStorage.removeItem(FAIL_KEY);
    key = k;
    meta = { v: raw.v, salt: raw.salt, iter: raw.iter };
    return data;
  },

  async save(data) {
    if (!key) throw new Error('ตู้เซฟถูกล็อกอยู่');
    const { iv, ct } = await encryptJSON(key, data);
    localStorage.setItem(VAULT_KEY, JSON.stringify({ ...meta, iv, ct }));
  },

  async changePassphrase(newPass, data) {
    const salt = randomSalt();
    key = await deriveKey(newPass, salt);
    meta = { v: 1, salt: toB64(salt), iter: ITERATIONS };
    await this.save(data);
  },

  /** ไฟล์สำรอง = ตู้เซฟที่เข้ารหัสแล้ว (ไม่มีรหัสก็เปิดไม่ได้) */
  exportRaw() { return localStorage.getItem(VAULT_KEY); },

  importRaw(text) {
    const raw = JSON.parse(text);
    if (!raw || !raw.salt || !raw.iv || !raw.ct) throw new Error('ไฟล์สำรองไม่ถูกต้อง');
    localStorage.setItem(VAULT_KEY, JSON.stringify(raw));
  },

  lock() { key = null; meta = null; },

  wipe() {
    localStorage.removeItem(VAULT_KEY);
    localStorage.removeItem(FAIL_KEY);
    key = null; meta = null;
  },
};
