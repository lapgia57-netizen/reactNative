/**
 * Kiểm thử logic thuần (không cần native): hex, đảo byte, PoW SHA-256, seal thời gian,
 * chống trùng mờ (Dedup.Matcher).
 *
 * Băm dùng `node:crypto` thay cho quick-crypto trong môi trường Jest.
 */
jest.mock('react-native-quick-crypto', () => {
  const nodeCrypto = require('node:crypto');
  return {
    createHash: nodeCrypto.createHash,
    createCipheriv: nodeCrypto.createCipheriv,
    createDecipheriv: nodeCrypto.createDecipheriv,
    randomBytes: nodeCrypto.randomBytes,
    Buffer: global.Buffer,
    install: () => { },
  };
});
jest.mock('react-native-quick-base64', () => ({
  fromByteArray: (b: Uint8Array) => Buffer.from(b).toString('base64'),
  toByteArray: (s: string) => new Uint8Array(Buffer.from(s, 'base64')),
}));

import {
  md5,
  sha256,
  sha512,
  powSha256,
  reverseHexBytes,
  reverseBytes,
  leadingZeros,
  meetsDifficulty,
  parseDifficulty,
  clampDifficulty,
} from '../src/utils/hash';
import { toHex, fromHex } from '../src/utils/hex';
import { HashUtils } from '../src/security/hashUtils';
import { Dedup } from '../src/core/dedup';

describe('hex', () => {
  test('toHex và fromHex đảo nhau', () => {
    const bytes = new Uint8Array([0, 1, 15, 16, 255]);
    expect(toHex(bytes)).toBe('00010f10ff');
    expect(Array.from(fromHex('00010f10ff')!)).toEqual(Array.from(bytes));
  });
});

describe('hash chuẩn', () => {
  test('md5/sha256/sha512 khớp giá trị chuẩn', () => {
    expect(md5('abc')).toBe('900150983cd24fb0d6963f7d28e17f72');
    expect(sha256('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(sha512('abc')).toHaveLength(128);
  });
});

describe('đảo byte', () => {
  test('reverseHexBytes đảo little-endian', () => {
    expect(reverseHexBytes('00112233')).toBe('33221100');
    expect(reverseHexBytes('a1b2')).toBe('b2a1');
  });
  test('reverseBytes mảng byte', () => {
    expect(Array.from(reverseBytes(new Uint8Array([1, 2, 3])))).toEqual([3, 2, 1]);
  });
  test('đảo hai lần trả về gốc', () => {
    const h = sha256('test');
    expect(reverseHexBytes(reverseHexBytes(h))).toBe(h);
  });
});

describe('powSha256', () => {
  test('công thức: sha256 hai lớp + số 0 theo độ khó + đảo byte', () => {
    const text = 'Hồ sơ y đức';
    for (const d of [0, 1, 4, 8]) {
      const r = powSha256(text, d);
      expect(r.difficulty).toBe(d);
      expect(r.sha256First).toBe(sha256(text));
      expect(r.sha256Second).toBe(sha256('0'.repeat(d) + text));
      expect(r.hash).toBe(reverseHexBytes(r.sha256Second));
      expect(r.meetsDifficulty).toBe(r.sha256Second.startsWith('0'.repeat(d)));
      // meetsDifficulty(một hash bất kỳ) chỉ trả đúng khi hash thật sự có đủ d số 0 đầu.
      expect(meetsDifficulty(r.sha256Second, d)).toBe(r.meetsDifficulty);
    }
  });
  test('chuẩn hoá độ khó', () => {
    expect(clampDifficulty(-5)).toBe(0);
    expect(clampDifficulty(999)).toBe(64);
    expect(parseDifficulty('7')).toBe(7);
    expect(parseDifficulty(undefined)).toBe(0);
  });
  test('leadingZeros', () => {
    expect(leadingZeros('000abc')).toBe(3);
    expect(leadingZeros('abc')).toBe(0);
  });
});

describe('seal thời gian', () => {
  const times = { VN: '21/12/2026 10:00:00', JP: '21/12/2026 12:00:00' };
  test('canonicalTime sắp xếp theo mã', () => {
    expect(HashUtils.canonicalTime(1000, times)).toBe(
      't=1000;JP=21/12/2026 12:00:00;VN=21/12/2026 10:00:00',
    );
  });
  test('seal và verify phát hiện sửa đổi', () => {
    const s = HashUtils.seal('nội dung', 1000, times);
    expect(HashUtils.verify('nội dung', 1000, times, s.contentTimeSha256)).toBe(true);
    expect(HashUtils.verify('nội dung bị sửa', 1000, times, s.contentTimeSha256)).toBe(false);
    expect(HashUtils.verify('nội dung', 1001, times, s.contentTimeSha256)).toBe(false);
    expect(HashUtils.verify('nội dung', 1000, times, null)).toBeNull();
  });
});

describe('Dedup mờ (>68%)', () => {
  test('trùng khớp / gần giống / khác nhau', () => {
    const m = new Dedup.Matcher();
    const base = 'đau đầu kéo dài ba ngày, uống paracetamol giảm';
    m.prepare(Dedup.normalize(base));

    const same = Dedup.normalize(base);
    expect(m.isSimilar(same, Dedup.signature(same))).toBe(true);

    const near = Dedup.normalize('đau đầu kéo dài ba ngày, uống paracetamol giảm nhẹ');
    expect(m.isSimilar(near, Dedup.signature(near))).toBe(true);

    const far = Dedup.normalize('huyết áp cao, uống amlodipine mỗi sáng');
    expect(m.isSimilar(far, Dedup.signature(far))).toBe(false);
  });
  test('Index.hasSimilar chỉ xét id < beforeId', () => {
    const idx = new Dedup.Index();
    const a = Dedup.normalize('viêm họng cấp tính, sốt nhẹ hai ngày');
    idx.add(a, Dedup.signature(a));
    const m = new Dedup.Matcher();
    m.prepare(a);
    expect(idx.hasSimilar(m, a, 1)).toBe(true);
    expect(idx.hasSimilar(m, a, 0)).toBe(false);
  });
});
