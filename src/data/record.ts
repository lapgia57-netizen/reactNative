/**
 * Bản ghi đầy đủ (đồng bộ với JSON trên Firebase) — chuyển thể từ Record.kt.
 *
 * Format JSON giữ nguyên các khoá cũ: sha, sha512, original, hashedKey, source,
 * deviceModel, androidVersion, times, savedAt, timeSha256, sealSha256, sealSha512
 * (và mọi trường lạ khác được giữ trong `extra`).
 *
 * BỔ SUNG theo yêu cầu: hai trường mới
 *   - powHash       : kết quả SHA-256 hai lớp + số 0 theo độ khó + đảo byte
 *   - powDifficulty : độ khó data đã dùng (số ký tự '0' thêm vào)
 * Hai trường này TUỲ CHỌN: bản ghi cũ không có vẫn đọc bình thường, không bị coi là `extra`.
 */
import type { AppRecord, RecordRow } from '../core/types';
import { HashUtils } from '../security/hashUtils';
import { parseDifficulty, powSha256 } from '../utils/hash';

/** Các khoá đã biết trong JSON; khoá nào không nằm trong đây sẽ được giữ trong `extra`. */
const KNOWN = new Set<string>([
  'sha',
  'sha512',
  'original',
  'hashedKey',
  'source',
  'deviceModel',
  'androidVersion',
  'times',
  'savedAt',
  'timeSha256',
  'sealSha256',
  'sealSha512',
  'powHash',
  'powDifficulty',
]);

/** Bản ghi kèm các trường mở rộng mới (powHash/powDifficulty). */
export interface RecordWithPow extends AppRecord {
  powHash?: string;
  powDifficulty?: number;
}

function asString(v: unknown, fallback = ''): string {
  if (typeof v === 'string') {return v;}
  if (v === null || v === undefined) {return fallback;}
  return String(v);
}

function asNumber(v: unknown, fallback = 0): number {
  if (typeof v === 'number' && Number.isFinite(v)) {return v;}
  if (typeof v === 'string') {
    const n = Number(v);
    if (Number.isFinite(n)) {return n;}
  }
  return fallback;
}

/** Chuyển Record app -> object JSON đúng thứ tự khoá như bản Kotlin (để so sánh/đối chiếu). */
export function recordToJson(
  rec: RecordWithPow,
  originalOverride: string | null = null,
): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  // Các trường lạ (từ client khác) giữ nguyên ở đầu, như bản Kotlin.
  if (rec.extra && typeof rec.extra === 'object') {
    for (const k of Object.keys(rec.extra)) {
      o[k] = (rec.extra as Record<string, unknown>)[k];
    }
  }
  o.sha = rec.sha;
  o.sha512 = rec.sha512;
  o.original = originalOverride ?? rec.original;
  o.hashedKey = rec.key;
  o.source = rec.source;
  o.deviceModel = rec.device;
  o.androidVersion = rec.androidVersion;
  o.times = { ...rec.times };
  o.savedAt = rec.savedAt;
  if (rec.sealSha256.length > 0) {
    o.timeSha256 = rec.timeSha256;
    o.sealSha256 = rec.sealSha256;
    o.sealSha512 = rec.sealSha512;
  }
  if (rec.powHash) {
    o.powHash = rec.powHash;
    o.powDifficulty = rec.powDifficulty ?? 0;
  }
  return o;
}

/** Đọc Record từ JSON Firebase — tương đương Record.fromJson(key, JSONObject). */
export function recordFromJson(
  key: string,
  o: Record<string, unknown>,
): RecordWithPow {
  const times: Record<string, string> = {};
  const t = o.times;
  if (t && typeof t === 'object') {
    for (const k of Object.keys(t as Record<string, unknown>)) {
      times[k] = asString((t as Record<string, unknown>)[k], '');
    }
  }

  let extra: Record<string, unknown> | null = null;
  for (const k of Object.keys(o)) {
    if (!KNOWN.has(k)) {
      if (!extra) {extra = {};}
      extra[k] = o[k];
    }
  }

  const rec: RecordWithPow = {
    key,
    original: asString(o.original, ''),
    sha: asString(o.sha, ''),
    sha512: asString(o.sha512, ''),
    source: asString(o.source, ''),
    device: asString(o.deviceModel, ''),
    androidVersion: asString(o.androidVersion, ''),
    times,
    savedAt: asNumber(o.savedAt, 0),
    timeSha256: asString(o.timeSha256, ''),
    sealSha256: asString(o.sealSha256, ''),
    sealSha512: asString(o.sealSha512, ''),
    extra,
  };
  if (typeof o.powHash === 'string' && o.powHash.length > 0) {
    rec.powHash = o.powHash;
    rec.powDifficulty = parseDifficulty(o.powDifficulty);
  }
  return rec;
}

/**
 * Tạo Record mới — tương đương Record.create(...).
 * Thêm bước tính PoW (powSha256 với độ khó data) so với bản Kotlin.
 */
export function createRecord(
  text: string,
  source: string,
  device: string,
  androidVersion: string,
  savedAt: number,
  times: Record<string, string>,
  difficulty: number = 0,
): RecordWithPow {
  const seal = HashUtils.seal(text, savedAt, times);
  const pow = powSha256(text, difficulty);
  return {
    key: HashUtils.md5(text),
    original: text,
    sha: HashUtils.sha256(text),
    sha512: HashUtils.sha512(text),
    source,
    device,
    androidVersion,
    times,
    savedAt,
    timeSha256: seal.timeSha256,
    sealSha256: seal.contentTimeSha256,
    sealSha512: seal.contentTimeSha512,
    powHash: pow.hash,
    powDifficulty: pow.difficulty,
  };
}

/** Bản ghi kèm trạng thái seal để hiển thị danh sách (RecordRow). */
export type { AppRecord, RecordRow };
