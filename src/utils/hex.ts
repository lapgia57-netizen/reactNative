const HEX = '0123456789abcdef';

/** Chuyển mảng byte -> chuỗi hex thường (giống HashUtils.toHex, nhanh hơn format từng byte). */
export function toHex(bytes: Uint8Array | number[]): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    const v = bytes[i] & 0xff;
    out += HEX[(v >>> 4) & 0x0f] + HEX[v & 0x0f];
  }
  return out;
}

/** Chuyển chuỗi hex -> mảng byte. Trả về null nếu chuỗi không hợp lệ. */
export function fromHex(hex: string): Uint8Array | null {
  const s = hex.trim();
  if (s.length % 2 !== 0) {return null;}
  if (!/^[0-9a-fA-F]*$/.test(s)) {return null;}
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(s.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/** Chuẩn hoá chuỗi hex: chữ thường, bỏ khoảng trắng. */
export function normalizeHex(hex: string): string {
  return hex.replace(/\s+/g, '').toLowerCase();
}
