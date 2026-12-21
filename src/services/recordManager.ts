/**
 * Quản lý lưu/khôi phục bản ghi — chuyển thể từ RecordManager.kt.
 *
 * Chỉ được gọi khi người dùng CHỦ ĐỘNG yêu cầu lưu (chọn app trong menu bôi đen,
 * hoặc bấm nút "Lưu" trong app). Không có nơi nào khác gọi hàm này tự động.
 */
import type {
  AuthData,
  ImportResult,
  SaveOutcome,
} from '../core/types';
import { Dedup, DedupIndex } from '../core/dedup';
import { HashUtils } from '../security/hashUtils';
import { computeTimes } from '../config/timezones';
import * as Prefs from '../storage/prefs';
import { getRecordDb } from '../storage/recordDb';
import * as Firebase from '../network/firebaseClient';
import { SyncManager } from './syncManager';
import { getValidAuth } from './authService';
import { createRecord, type RecordWithPow } from '../data/record';
import { getAndroidVersion, getDeviceName } from '../native/deviceInfo';

const BATCH_SIZE = 300;

interface Cand {
  text: string;
  key: string;
  norm: string;
  sig: bigint;
}

/** Lưu một văn bản (đã trim) — tương đương RecordManager.saveText. */
export async function saveText(
  text: string,
  source: string,
): Promise<SaveOutcome> {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return { kind: 'error', message: 'Nội dung trống' };
  }

  const auth = await getValidAuth();
  if (!auth) {return { kind: 'notLoggedIn' };}
  const db = getRecordDb();

  // Cập nhật cache (thường là bỏ qua hoặc 1 request nhỏ) thay vì tải lại toàn bộ dữ liệu.
  const sync = await SyncManager.ensureFresh(auth);
  if (!sync.ok && !(await SyncManager.hasSyncedBefore(auth.uid))) {
    return { kind: 'error', message: sync.message };
  }

  const key = HashUtils.md5(trimmed);
  if ((await db.exists(key)) || (await db.hasSimilar(Dedup.normalize(trimmed)))) {
    return { kind: 'duplicate' };
  }

  const now = Date.now();
  const timezones = await Prefs.getSelectedTimezones();
  const times = computeTimes(timezones, now); // cùng một mốc `now` với savedAt
  const difficulty = await Prefs.getPowDifficulty();
  const rec = createRecord(
    trimmed,
    source,
    getDeviceName(),
    getAndroidVersion(),
    now,
    times,
    difficulty,
  );

  const res = await Firebase.writeRecord(auth, rec.key, recordToPayload(rec));
  if (res.ok) {
    await db.upsert(rec);
    return { kind: 'success' };
  }
  return { kind: 'error', message: res.message };
}

/**
 * Khôi phục hàng loạt — tương đương RecordManager.importTexts.
 * Bản mới: 1 lần đồng bộ, lọc trùng song song nhiều luồng, ghi theo lô 300 bản/request.
 */
export async function importTexts(
  texts: string[],
  onProgress: (msg: string) => void,
): Promise<ImportResult> {
  const auth = await getValidAuth();
  if (!auth) {return { imported: 0, skipped: texts.length, error: 'Chưa đăng nhập' };}
  const db = getRecordDb();

  onProgress('Đang đồng bộ dữ liệu hiện có…');
  const sync = await SyncManager.sync(auth, false, n =>
    onProgress(`Đang tải ${n} bản ghi…`),
  );
  if (!sync.ok && !(await SyncManager.hasSyncedBefore(auth.uid))) {
    return { imported: 0, skipped: texts.length, error: sync.message };
  }

  const existingKeys = await db.allKeys();
  const existingIndex = await db.loadIndex();

  // 1) Loại trùng tuyệt đối (md5) với dữ liệu có sẵn và trong chính tệp
  let skipped = 0;
  const seen = new Set<string>();
  const cands: Cand[] = [];
  for (const t of texts) {
    const tr = t.trim();
    if (tr.length === 0) {
      skipped++;
      continue;
    }
    const k = HashUtils.md5(tr);
    if (existingKeys.has(k) || seen.has(k)) {
      skipped++;
      continue;
    }
    seen.add(k);
    const n = Dedup.normalize(tr);
    cands.push({ text: tr, key: k, norm: n, sig: Dedup.signature(n) });
  }

  // 2) Loại trùng mờ (>68%) với dữ liệu có sẵn và với các bản đứng trước trong tệp
  const batchIndex = new DedupIndex();
  for (const c of cands) {batchIndex.add(c.norm, c.sig);}

  const keep = new Array<boolean>(cands.length).fill(false);
  const matcher = new Dedup.Matcher();
  for (let i = 0; i < cands.length; i++) {
    const c = cands[i];
    matcher.prepare(c.norm);
    keep[i] =
      !existingIndex.hasSimilar(matcher, c.norm) &&
      !batchIndex.hasSimilar(matcher, c.norm, i);
    if (i > 0 && i % 200 === 0) {
      onProgress(`Đang lọc trùng ${i}/${cands.length}…`);
      // nhường luồng cho UI
      await new Promise<void>(resolve => setTimeout(resolve, 0));
    }
  }

  const kept = cands.filter((_, i) => keep[i]);
  skipped += cands.length - kept.length;
  if (kept.length === 0) {return { imported: 0, skipped, error: null };}

  // 3) Ghi theo lô
  const base = Date.now();
  const timezones = await Prefs.getSelectedTimezones();
  const times = computeTimes(timezones, base);
  const difficulty = await Prefs.getPowDifficulty();
  const device = getDeviceName();
  const android = getAndroidVersion();
  const records: RecordWithPow[] = kept.map((c, i) =>
    createRecord(c.text, 'import', device, android, base + i, times, difficulty),
  );

  let imported = 0;
  for (let i = 0; i < records.length; i += BATCH_SIZE) {
    const batch = records.slice(i, i + BATCH_SIZE);
    const res = await Firebase.writeRecordsBatch(auth, batch);
    if (res.ok) {
      await db.upsertAll(batch);
      imported += batch.length;
      onProgress(`Đang ghi ${imported}/${records.length}…`);
    } else {
      return {
        imported,
        skipped: skipped + (records.length - imported),
        error: res.message,
      };
    }
  }
  return { imported, skipped, error: null };
}

/** Chuyển Record -> payload JSON gửi Firebase (có thêm powHash/powDifficulty). */
function recordToPayload(rec: RecordWithPow): Record<string, unknown> {
  // Import động để tránh vòng phụ thuộc tĩnh ở file này nếu cần.
  const o: Record<string, unknown> = {};
  if (rec.extra && typeof rec.extra === 'object') {
    for (const k of Object.keys(rec.extra)) {
      o[k] = (rec.extra as Record<string, unknown>)[k];
    }
  }
  o.sha = rec.sha;
  o.sha512 = rec.sha512;
  o.original = rec.original;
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

export const RecordManager = {
  saveText,
  importTexts,
};

export type { AuthData };
