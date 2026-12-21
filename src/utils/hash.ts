/**
 * Lớp băm dùng cho toàn app.
 *
 * - `md5`, `sha256`, `sha512`: giữ đúng như bản Kotlin (HashUtils.kt) — dùng để
 *   tạo khoá chống trùng (md5), trường `sha`, `sha512` và seal thời gian.
 * - `powSha256`: HÀM BĂM MỚI theo yêu cầu:
 *     1) Băm SHA-256 nội dung (bước băm chuẩn).
 *     2) Thêm "số 0 theo độ khó" (Proof-of-Work padding) vào trước nội dung gốc.
 *     3) Băm SHA-256 LẦN NỮA trên phần đã chỉnh.
 *     4) ĐẢO BYTE (little-endian, giống đảo byte khi in hash blockchain) rồi mới xuất hex.
 *
 * Thuật toán dùng `react-native-quick-crypto` (C++/Nitro, chạy JSI) để không chặn UI.
 */
import { createHash } from 'react-native-quick-crypto';
import { toHex, normalizeHex } from './hex';

export { toHex, normalizeHex };

export type HashAlgorithm = 'md5' | 'sha256' | 'sha512';

const ALGO_NAME: Record<HashAlgorithm, string> = {
  md5: 'md5',
  sha256: 'sha256',
  sha512: 'sha512',
};

/** Băm chuỗi/bytes và lấy hex (tiện ích, tránh lỗi kiểu digest của Buffer). */
export function digestHex(algo: string, data: string | Uint8Array): string {
  const h = createHash(algo) as unknown as {
    update: (d: string | Uint8Array, enc?: string) => {
      digest: (enc: string) => string;
    };
  };
  if (typeof data === 'string') {return h.update(data, 'utf8').digest('hex');}
  return h.update(data).digest('hex');
}

/** Băm chuỗi UTF-8 theo thuật toán chỉ định, trả về hex chữ thường. */
export function hash(algo: HashAlgorithm, input: string): string {
  return digestHex(ALGO_NAME[algo], input);
}

export const md5 = (input: string): string => hash('md5', input);
export const sha256 = (input: string): string => hash('sha256', input);
export const sha512 = (input: string): string => hash('sha512', input);

/** Băm theo thuật toán bất kỳ (dùng cho kiểm thử/đối chiếu). */
export function hashBytes(algo: string, data: Uint8Array | string): string {
  return digestHex(algo, data);
}

/** Đảo thứ tự byte của mảng (không đổi nội dung, chỉ đổi thứ tự trái/phải). */
export function reverseBytes(bytes: Uint8Array): Uint8Array {
  const out = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) {
    out[i] = bytes[bytes.length - 1 - i];
  }
  return out;
}

/**
 * Đảo byte "chuẩn nhất": coi chuỗi hex là dãy byte big-endian rồi đảo thành
 * little-endian (cách làm phổ biến của Bitcoin/blockchain khi in hash).
 */
export function reverseHexBytes(hex: string): string {
  const h = normalizeHex(hex);
  if (h.length % 2 !== 0) {return h;}
  let out = '';
  for (let i = h.length - 2; i >= 0; i -= 2) {
    out += h.slice(i, i + 2);
  }
  return out;
}

/**
 * PROOF-OF-WORK SHA-256 hai lớp + số 0 theo độ khó + đảo byte.
 *
 * Công thức (tất định, ổn định giữa các thiết bị):
 *   dig1   = SHA256( text )                          -> hex 64 ký tự
 *   zeros  = "0".repeat(clamp(difficulty, 0, 64))    -> số 0 theo độ khó data
 *   dig2   = SHA256( zeros + text )                  -> băm lần nữa
 *   result = reverseBytes( dig2 )                    -> hex đảo byte (little-endian)
 *
 * `difficulty` là "độ khó data": số ký tự 0 thêm vào trước nội dung. `meetsDifficulty`
 * cho biết sha256Second bắt đầu bằng ít nhất `difficulty` số 0 (tiêu chí độ khó thực tế).
 */
export interface PowResult {
  /** SHA-256 lần đầu của text (hex, big-endian bình thường). */
  sha256First: string;
  /** SHA-256 lần hai của (zeros + text) — trước khi đảo byte. */
  sha256Second: string;
  /** Kết quả cuối: SHA-256 lần hai sau khi đảo byte (little-endian hex). */
  hash: string;
  /** Số ký tự '0' đã thêm (độ khó đã chuẩn hoá). */
  difficulty: number;
  /** true nếu sha256Second có >= difficulty số '0' ở đầu. */
  meetsDifficulty: boolean;
}

export const MAX_DIFFICULTY = 64;

export function clampDifficulty(difficulty: number): number {
  if (!Number.isFinite(difficulty)) {return 0;}
  const n = Math.floor(difficulty);
  if (n < 0) {return 0;}
  if (n > MAX_DIFFICULTY) {return MAX_DIFFICULTY;}
  return n;
}

export function powSha256(text: string, difficulty: number = 0): PowResult {
  const d = clampDifficulty(difficulty);
  const sha256First = sha256(text);
  const prefix = '0'.repeat(d);
  const sha256Second = sha256(prefix + text);
  const meets = sha256Second.startsWith('0'.repeat(d));
  return {
    sha256First,
    sha256Second,
    hash: reverseHexBytes(sha256Second),
    difficulty: d,
    meetsDifficulty: meets,
  };
}

/** Đọc nhanh "độ khó data" từ một giá trị đã lưu. */
export function parseDifficulty(value: unknown): number {
  const n = typeof value === 'number' ? value : parseInt(String(value ?? '0'), 10);
  return clampDifficulty(Number.isFinite(n) ? n : 0);
}

/** Kiểm tra một hash (big-endian) có bắt đầu bằng `difficulty` số 0 không. */
export function meetsDifficulty(hex: string, difficulty: number): boolean {
  const d = clampDifficulty(difficulty);
  if (d === 0) {return true;}
  const normalized = normalizeHex(hex);
  return normalized.length >= d && normalized.slice(0, d) === '0'.repeat(d);
}

/** Đảo lại hash đã lưu (little-endian) về dạng big-endian (phép tự nghịch). */
export function unReverse(hex: string): string {
  return reverseHexBytes(hex);
}

/** So sánh hai chuỗi hex sau khi chuẩn hoá. */
export function sameHex(a: string, b: string): boolean {
  return normalizeHex(a) === normalizeHex(b);
}

/** Đếm số ký tự '0' ở đầu một chuỗi hex. */
export function leadingZeros(hex: string): number {
  const n = normalizeHex(hex);
  let i = 0;
  while (i < n.length && n[i] === '0') {i++;}
  return i;
}

/** Băm byte trực tiếp. */
export function sha256Raw(data: Uint8Array): string {
  return digestHex('sha256', data);
}

/** Tiện ích đổi chuỗi thành byte UTF-8. */
export function utf8Bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

/** Đảo byte trên mảng byte rồi xuất hex (cùng kết quả reverseHexBytes). */
export function reverseBytesHexDirect(hex: string): string {
  return toHex(reverseBytes(hexToBytesSafe(hex)));
}

function hexToBytesSafe(hex: string): Uint8Array {
  const h = normalizeHex(hex);
  const out = new Uint8Array(Math.floor(h.length / 2));
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}
