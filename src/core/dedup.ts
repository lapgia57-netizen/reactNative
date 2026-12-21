/**
 * Chống trùng lặp mờ (ngưỡng 0.68) — chuyển thể từ Dedup.kt.
 *
 * Kết quả tương đương CryptoUtils.similarity(a, b) > 0.68 (Levenshtein chuẩn), nhưng
 * đi qua các bước lọc rẻ trước:
 *   1) lọc theo độ dài (bucket / dải lengthRange)  2) chữ ký ký tự 64-bit  3) Myers bit-parallel.
 *
 * Lưu ý về kiểu số: Kotlin dùng Long 64-bit; JavaScript dùng BigInt cho bitmask
 * để giữ đúng hành vi tràn/dịch bit 64-bit (mask 64 bit sau mỗi phép toán).
 */

const MASK64 = (1n << 64n) - 1n;
const MIN_SIGNED_64 = -(1n << 63n);
const MAX_SIGNED_64 = (1n << 63n) - 1n;
const LONG_MIN = -(1n << 63n); // tương đương Long.MIN_VALUE
const SIGN_BIT = 1n << 63n;

/** Ép giá trị về số nguyên 64-bit có dấu (tương đương Long của Kotlin/JVM). */
export function toLong(v: bigint): bigint {
  let x = v & MASK64;
  if ((x & SIGN_BIT) !== 0n) {x -= 1n << 64n;}
  return x;
}

/** Bitwise NOT trong 64-bit (tương đương inv() của Long). */
function inv64(v: bigint): bigint {
  return toLong(~v);
}

/** Đếm số bit 1 trong 64-bit (tương đương java.lang.Long.bitCount). */
export function bitCount64(v: bigint): number {
  let x = v & MASK64;
  let count = 0;
  while (x !== 0n) {
    x &= x - 1n;
    count++;
  }
  return count;
}

export const THRESHOLD = 0.68;

/** Chuẩn hoá giống bản Kotlin: lowercase + trim. */
export function normalize(s: string): string {
  return s.toLowerCase().trim();
}

/** Số sửa đổi tối đa cho phép với độ dài lớn nhất maxLen (giữ đúng công thức bản gốc). */
export function maxDiff(maxLen: number): number {
  return Math.trunc(maxLen * (1 - THRESHOLD));
}

/**
 * Bitmask các ký tự xuất hiện (64-bit có dấu).
 * Dùng làm cận dưới: mỗi ký tự thiếu ở bên kia cần >= 1 phép sửa.
 */
export function signature(norm: string): bigint {
  let m = 0n;
  for (let i = 0; i < norm.length; i++) {
    m = m | (1n << BigInt(norm.charCodeAt(i) & 63));
  }
  return toLong(m);
}

/** Dải độ dài (đã chuẩn hoá) mà ứng viên có thể trùng với chuỗi độ dài len. */
export function lengthRange(len: number): [number, number] {
  const lo = Math.max(1, len - maxDiff(len));
  let hi = Math.trunc(len / THRESHOLD) + 2;
  while (hi > len && hi - len > maxDiff(hi)) {hi--;}
  return [lo, hi];
}

/**
 * Matcher Myers/Hyyrö bit-vector nhiều khối 64-bit, khoảng cách toàn cục.
 * Không thread-safe: mỗi nơi gọi tạo một Matcher riêng.
 * prepare(query) một lần, rồi gọi isSimilar() với nhiều ứng viên.
 */
export class Matcher {
  private idx: Int32Array = new Int32Array(65536); // ký tự -> hàng trong bảng Peq (0 = không có)
  private used: string[] = [];
  private table: bigint[] = [];
  private pv: bigint[] = [];
  private mv: bigint[] = [];
  private blocks = 0;
  private m = 0;
  private highMask = 0n;
  private pattern = '';
  private patternSig = 0n;

  prepare(query: string): void {
    for (const c of this.used) {
      this.idx[c.charCodeAt(0)] = 0;
    }
    this.pattern = query;
    this.m = query.length;
    this.patternSig = signature(query);
    this.blocks = (this.m + 63) >>> 6;
    if (this.m === 0) {
      this.used = [];
      return;
    }
    const usedBuf: string[] = [];
    let distinct = 0;
    for (let i = 0; i < this.m; i++) {
      const c = query[i];
      const code = c.charCodeAt(0);
      if (this.idx[code] === 0) {
        distinct++;
        this.idx[code] = distinct;
        usedBuf[distinct - 1] = c;
      }
    }
    this.used = usedBuf.slice(0, distinct);
    this.table = new Array<bigint>((distinct + 1) * this.blocks).fill(0n);
    for (let i = 0; i < this.m; i++) {
      const row = this.idx[query.charCodeAt(i)];
      const bi = row * this.blocks + (i >>> 6);
      this.table[bi] =
        this.table[bi] | (1n << BigInt(i & 63));
    }
    this.highMask = 1n << BigInt((this.m - 1) & 63);
    if (this.pv.length < this.blocks) {
      this.pv = new Array<bigint>(this.blocks).fill(0n);
      this.mv = new Array<bigint>(this.blocks).fill(0n);
    }
  }

  /** cand/candSig đã chuẩn hoá (lowercase+trim). */
  isSimilar(cand: string, candSig: bigint): boolean {
    const n = cand.length;
    if (this.m === 0 || n === 0) {return false;}
    if (this.pattern === cand) {return true;}
    const maxLen = this.m > n ? this.m : n;
    const k = maxDiff(maxLen);
    if (Math.abs(this.m - n) > k) {return false;}
    if (bitCount64(this.patternSig & inv64(candSig)) > k) {return false;}
    if (bitCount64(candSig & inv64(this.patternSig)) > k) {return false;}
    const dist = this.myers(cand, k);
    if (dist > k) {return false;}
    return (maxLen - dist) / maxLen > THRESHOLD;
  }

  // Myers/Hyyrö bit-vector nhiều khối 64-bit, khoảng cách toàn cục. Trả về > k nếu vượt k.
  private myers(text: string, k: number): number {
    const n = text.length;
    const b = this.blocks;
    for (let i = 0; i < b; i++) {
      this.pv[i] = -1n;
      this.mv[i] = 0n;
    }
    let score = this.m;
    for (let j = 0; j < n; j++) {
      const rowBase = this.idx[text.charCodeAt(j)] * b;
      let hin = 1;
      for (let blk = 0; blk < b; blk++) {
        let eq = this.table[rowBase + blk];
        const pvB = this.pv[blk];
        const mvB = this.mv[blk];
        const xv = eq | mvB;
        if (hin < 0) {eq = eq | 1n;}
        const xh = toLong((toLong((eq & pvB) + pvB) ^ pvB) | eq);
        let ph = toLong(mvB | inv64(toLong(xh | pvB)));
        let mh = toLong(pvB & xh);
        const hMask = blk === b - 1 ? this.highMask : LONG_MIN;
        let hout = 0;
        if ((ph & hMask) !== 0n) {hout = 1;}
        else if ((mh & hMask) !== 0n) {hout = -1;}
        ph = toLong(ph << 1n);
        mh = toLong(mh << 1n);
        if (hin < 0) {mh = toLong(mh | 1n);}
        else if (hin > 0) {ph = toLong(ph | 1n);}
        this.pv[blk] = toLong(mh | inv64(toLong(xv | ph)));
        this.mv[blk] = toLong(ph & xv);
        hin = hout;
      }
      score += hin;
      if (score - (n - 1 - j) > k) {return k + 1;}
    }
    return score;
  }
}

/** Chỉ mục trong bộ nhớ (chỉ đọc sau khi dựng xong -> an toàn cho nhiều luồng). */
export class DedupIndex {
  private buckets = new Map<number, Entry[]>();
  private _size = 0;

  get size(): number {
    return this._size;
  }

  add(norm: string, sig: bigint = signature(norm)): void {
    let list = this.buckets.get(norm.length);
    if (!list) {
      list = [];
      this.buckets.set(norm.length, list);
    }
    list.push({ id: this._size++, norm, sig });
  }

  /** Có phần tử nào (id < beforeId) tương tự không? Matcher đã prepare(query). */
  hasSimilar(
    matcher: Matcher,
    query: string,
    beforeId: number = Number.MAX_SAFE_INTEGER,
  ): boolean {
    const [lo, hi] = lengthRange(query.length);
    for (let len = lo; len <= hi; len++) {
      const list = this.buckets.get(len);
      if (!list) {continue;}
      for (const e of list) {
        if (e.id >= beforeId) {break;}
        if (matcher.isSimilar(e.norm, e.sig)) {return true;}
      }
    }
    return false;
  }
}

interface Entry {
  id: number;
  norm: string;
  sig: bigint;
}

/** Xuất tên cũ cho dễ đọc (tương đương object Dedup của Kotlin). */
export const Dedup = {
  THRESHOLD,
  normalize,
  maxDiff,
  signature,
  lengthRange,
  Matcher,
  Index: DedupIndex,
};

export { MAX_SIGNED_64, MIN_SIGNED_64 };
