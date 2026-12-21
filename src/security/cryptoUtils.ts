/**
 * Tiện ích mật mã — chuyển thể từ CryptoUtils.kt.
 *
 * - md5/sha256/sha512: bọc HashUtils.
 * - similarity: bản tham chiếu Levenshtein (giữ lại để đối chiếu/kiểm thử).
 * - AesCodec: AES-CBC cho tệp backup. Khoá suy ra từ mật khẩu bằng SHA-256 — ĐÚNG định
 *   dạng cũ nên backup của bản Kotlin vẫn đọc được và ngược lại.
 *   Định dạng ciphertext: Base64( IV(16 byte) || ciphertext ), KHÔNG xuống dòng (NO_WRAP).
 *
 * Dùng `react-native-quick-crypto` (API kiểu Node) và `react-native-quick-base64`
 * để mã hoá/giải mã giống hệt javax.crypto AES/CBC/PKCS5Padding của Android.
 */
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  Buffer,
} from 'react-native-quick-crypto';
import { fromByteArray, toByteArray } from 'react-native-quick-base64';
import { HashUtils } from './hashUtils';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8');

/** Bản tham chiếu Levenshtein — tương đương CryptoUtils.similarity(a, b, threshold). */
export function similarity(a: string, b: string, threshold: number = 0.68): number {
  const s1 = a.toLowerCase().trim();
  const s2 = b.toLowerCase().trim();
  if (s1 === s2) {return 1.0;}
  const len1 = s1.length;
  const len2 = s2.length;
  if (len1 === 0 || len2 === 0) {return 0.0;}
  const maxLen = Math.max(len1, len2);
  const maxAllowedDiff = Math.trunc(maxLen * (1 - threshold));
  if (Math.abs(len1 - len2) > maxAllowedDiff) {return 0.0;}
  let v0 = new Array<number>(len2 + 1);
  let v1 = new Array<number>(len2 + 1);
  for (let i = 0; i <= len2; i++) {v0[i] = i;}
  for (let i = 0; i < len1; i++) {
    v1[0] = i + 1;
    let minDistance = v1[0];
    for (let j = 0; j < len2; j++) {
      const cost = s1.charCodeAt(i) === s2.charCodeAt(j) ? 0 : 1;
      const del = v1[j] + 1;
      const ins = v0[j + 1] + 1;
      const sub = v0[j] + cost;
      const val = Math.min(del, ins, sub);
      v1[j + 1] = val;
      if (val < minDistance) {minDistance = val;}
    }
    if (minDistance > maxAllowedDiff) {return 0.0;}
    const tmp = v0;
    v0 = v1;
    v1 = tmp;
  }
  return (maxLen - v0[len2]) / maxLen;
}

/**
 * AES-CBC cho tệp backup — tương đương CryptoUtils.AesCodec.
 * Khoá = SHA-256(password) (32 byte, đúng định dạng cũ).
 */
export class AesCodec {
  private readonly key: Uint8Array;

  constructor(password: string) {
    // Ép kiểu qua unknown để tránh xung đột kiểu Buffer (Node vs DOM) của TypeScript.
    const h = createHash('sha256').update(password, 'utf8') as unknown as {
      digest: () => Uint8Array;
    };
    this.key = h.digest();
  }

  encrypt(plainText: string): string {
    const iv = randomBytes(16);
    const cipher = createCipheriv('aes-256-cbc', this.key, iv);
    const enc = Buffer.concat([
      cipher.update(Buffer.from(encoder.encode(plainText))),
      cipher.final(),
    ]);
    const combined = Buffer.concat([Buffer.from(iv), enc]);
    return fromByteArray(new Uint8Array(combined), false);
  }

  decrypt(cipherTextB64: string): string | null {
    try {
      const combined = toByteArray(cipherTextB64, false);
      if (combined.length < 16 + 16) {return null;}
      const iv = combined.slice(0, 16);
      const encrypted = combined.slice(16);
      const decipher = createDecipheriv('aes-256-cbc', this.key, iv);
      const dec = Buffer.concat([
        decipher.update(Buffer.from(encrypted)),
        decipher.final(),
      ]);
      return decoder.decode(new Uint8Array(dec));
    } catch {
      return null;
    }
  }
}

export function aesEncrypt(plainText: string, password: string): string {
  return new AesCodec(password).encrypt(plainText);
}

export function aesDecrypt(cipherTextB64: string, password: string): string | null {
  return new AesCodec(password).decrypt(cipherTextB64);
}

export const CryptoUtils = {
  md5: HashUtils.md5,
  sha256: HashUtils.sha256,
  sha512: HashUtils.sha512,
  similarity,
  AesCodec,
  aesEncrypt,
  aesDecrypt,
};
