/**
 * Kiểm thử Record (JSON round-trip với Firebase), AES codec (backup), timezones.
 * Không cần native: quick-crypto được thay bằng node:crypto.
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

import { createRecord, recordFromJson, recordToJson } from '../src/data/record';
import { HashUtils } from '../src/security/hashUtils';
import { AesCodec } from '../src/security/cryptoUtils';
import { computeTimes, SUPPORTED_TIMEZONES, DEFAULT_TIMEZONES } from '../src/config/timezones';
import { sha256, powSha256 } from '../src/utils/hash';

describe('Record JSON round-trip', () => {
  const times = { VN: '21/12/2026 10:00:00', JP: '21/12/2026 12:00:00' };
  const rec = createRecord('bệnh nhân A', 'manual', 'Samsung S24', '14', 1700000000000, times, 4);

  test('toJson -> fromJson giữ nguyên mọi trường', () => {
    const json = recordToJson(rec);
    expect(json.hashedKey).toBe(rec.key);
    expect(json.sha).toBe(rec.sha);
    expect(json.sha512).toBe(rec.sha512);
    expect(json.original).toBe('bệnh nhân A');
    expect(json.savedAt).toBe(1700000000000);
    expect(json.powHash).toBe(rec.powHash);
    expect(json.powDifficulty).toBe(4);
    // Không có trường đảo ngược thì fromJson không coi powHash là extra.
    const back = recordFromJson(String(json.hashedKey), json as Record<string, unknown>);
    expect(back.key).toBe(rec.key);
    expect(back.original).toBe(rec.original);
    expect(back.powHash).toBe(rec.powHash);
    expect(back.powDifficulty).toBe(4);
    expect(back.extra).toBeNull();
    expect(back.times).toEqual(times);
  });

  test('giữ nguyên trường lạ (extra) của client khác', () => {
    const raw: Record<string, unknown> = {
      ...recordToJson(rec),
      fieldCustom: 'abc',
      another: 123,
    };
    const parsed = recordFromJson(rec.key, raw);
    expect(parsed.extra).toEqual({ fieldCustom: 'abc', another: 123 });
    const out = recordToJson(parsed);
    expect(out.fieldCustom).toBe('abc');
    expect(out.another).toBe(123);
  });

  test('bản ghi cũ (không powHash) vẫn đọc được, không có powHash', () => {
    const json = recordToJson(rec);
    delete json.powHash;
    delete json.powDifficulty;
    const back = recordFromJson(rec.key, json as Record<string, unknown>);
    expect(back.powHash).toBeUndefined();
    expect(back.original).toBe(rec.original);
  });

  test('seal xác minh đúng sau round-trip', () => {
    const json = recordToJson(rec);
    const back = recordFromJson(rec.key, json as Record<string, unknown>);
    expect(
      HashUtils.verify(back.original, back.savedAt, back.times, back.sealSha256),
    ).toBe(true);
  });

  test('powHash = powSha256(text, difficulty).hash', () => {
    expect(rec.powHash).toBe(powSha256('bệnh nhân A', 4).hash);
  });
});

describe('AES codec (backup)', () => {
  test('mã hoá/giải mã đúng mật khẩu', () => {
    const codec = new AesCodec('mat-khau-secret');
    const plain = 'nội dung hồ sơ bệnh nhân 🩺 tiếng Việt có dấu';
    const enc = codec.encrypt(plain);
    expect(enc).not.toContain(plain);
    expect(codec.decrypt(enc)).toBe(plain);
  });

  test('sai mật khẩu trả null, không ném lỗi', () => {
    const enc = new AesCodec('right').encrypt('abc');
    expect(new AesCodec('wrong').decrypt(enc)).toBeNull();
  });

  test('git ciphertext base64 không xuống dòng', () => {
    const enc = new AesCodec('p').encrypt('x'.repeat(500));
    expect(enc).not.toMatch(/\n/);
  });

  test('mã hoá hai lần cho hai IV khác nhau', () => {
    const c = new AesCodec('p');
    expect(c.encrypt('same')).not.toBe(c.encrypt('same'));
  });
});

describe('timezones', () => {
  test('24 vùng, mã không trùng', () => {
    expect(SUPPORTED_TIMEZONES).toHaveLength(24);
    const codes = SUPPORTED_TIMEZONES.map(t => t.code);
    expect(new Set(codes).size).toBe(24);
  });
  test('default là các mã hợp lệ', () => {
    for (const c of DEFAULT_TIMEZONES) {
      expect(SUPPORTED_TIMEZONES.some(t => t.code === c)).toBe(true);
    }
  });
  test('computeTimes định dạng dd/MM/yyyy HH:mm:ss, bỏ mã lạ', () => {
    // 2026-12-21T03:00:00Z -> VN (UTC+7) = 10:00:00
    const ms = Date.UTC(2026, 11, 21, 3, 0, 0);
    const t = computeTimes(['VN', 'XYZ'], ms);
    expect(t.VN).toBe('21/12/2026 10:00:00');
    expect(t.XYZ).toBeUndefined();
  });
  test('savedAt + times cùng mốc (hash ổn định)', () => {
    const ms = 1734760000000;
    const a = computeTimes(DEFAULT_TIMEZONES, ms);
    const b = computeTimes(DEFAULT_TIMEZONES, ms);
    expect(a).toEqual(b);
    expect(HashUtils.canonicalTime(ms, a)).toBe(HashUtils.canonicalTime(ms, b));
  });
});

describe('sha256 chuẩn', () => {
  test('sha256 vẫn đúng với dữ liệu Unicode', () => {
    expect(sha256('Hồ Sơ Y Đức')).toBe(
      require('node:crypto')
        .createHash('sha256')
        .update('Hồ Sơ Y Đức', 'utf8')
        .digest('hex'),
    );
  });
});
