/**
 * Đồng bộ Firebase -> RecordDb mà không phải tải lại toàn bộ dữ liệu mỗi lần — từ SyncManager.kt.
 *
 *  - Lần đầu: quét tuần tự theo key, mỗi trang 1000 bản; không dùng bound giả có thể không hợp lệ.
 *  - Các lần sau: chỉ lấy bản mới (savedAt >= mốc cũ - 5 phút) nếu có .indexOn savedAt.
 *  - Mỗi 24h / bấm "Đồng bộ": đối chiếu danh sách khoá (shallow) để bắt bản bị xoá/ghi lệch đồng hồ.
 */
import type { ApiResult, AuthData, SyncStats } from '../core/types';
import { fail, ok } from '../core/types';
import * as Prefs from '../storage/prefs';
import * as Firebase from '../network/firebaseClient';
import { getRecordDb, type RecordDb } from '../storage/recordDb';
import type { RecordWithPow } from '../data/record';

const PAGE = 1000;
const OVERLAP_MS = 5 * 60_000;
const FULL_RECONCILE_MS = 24 * 3_600_000;
const SMALL_FETCH = 200;
const INCREMENTAL_PAGE = 1000;
const MAX_INCREMENTAL_PAGE = 50_001;
const FRESH_MS = 60_000;
const FRESH_MS_NO_INDEX = 10 * 60_000;
const FETCH_CONCURRENCY = 6;

// Khoá tuần tự: chỉ một lần đồng bộ chạy tại một thời điểm.
let chain: Promise<unknown> = Promise.resolve();
function withMutex<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export async function hasSyncedBefore(uid: string): Promise<boolean> {
  const syncUid = await Prefs.getSyncUid();
  const lastFull = await Prefs.getLastFullSyncAt();
  return syncUid === uid && lastFull > 0;
}

/** Dùng trước khi lưu: bỏ qua nếu vừa đồng bộ xong, để mỗi lần lưu không tốn request. */
export async function ensureFresh(
  auth: AuthData,
  onProgress?: (n: number) => void,
): Promise<ApiResult<SyncStats>> {
  const maxAge = (await Prefs.isIndexMissing()) ? FRESH_MS_NO_INDEX : FRESH_MS;
  const age = Date.now() - (await Prefs.getLastSyncAt());
  if ((await hasSyncedBefore(auth.uid)) && age >= 0 && age < maxAge) {
    const db = getRecordDb();
    return ok({ added: 0, removed: 0, total: await db.count(), mode: 'skip' });
  }
  return sync(auth, false, onProgress);
}

export function sync(
  auth: AuthData,
  full: boolean,
  onProgress?: (n: number) => void,
): Promise<ApiResult<SyncStats>> {
  return withMutex(async () => {
    const db = getRecordDb();
    if ((await Prefs.getSyncUid()) !== auth.uid) {
      await db.clear();
      await Prefs.resetSync(auth.uid);
    }
    const before = await db.count();
    const now = Date.now();
    const lastFull = await Prefs.getLastFullSyncAt();
    let result: ApiResult<string>;
    if (lastFull === 0) {
      result = await initialScan(auth, db, onProgress);
    } else if (full || now - lastFull > FULL_RECONCILE_MS) {
      result = await reconcile(auth, db, onProgress);
    } else {
      result = await incremental(auth, db, onProgress);
    }
    if (!result.ok) {return fail(result.message);}
    await Prefs.setLastSyncAt(Date.now());
    const after = await db.count();
    return ok({
      added: Math.max(0, after - before),
      removed: Math.max(0, before - after),
      total: after,
      mode: result.data,
    });
  });
}

// ---------- Lần đầu: quét phân trang theo key ----------

async function initialScan(
  auth: AuthData,
  db: RecordDb,
  onProgress?: (n: number) => void,
): Promise<ApiResult<string>> {
  const r = await scanAll(auth, db, onProgress);
  if (!r.ok) {return r;}
  await Prefs.setSyncCursor(Math.max(await Prefs.getSyncCursor(), r.data));
  await Prefs.setLastFullSyncAt(Date.now());
  return ok('initial');
}

/** Tải toàn bộ theo key; dùng key thực có trong DB làm bound cho trang kế tiếp. */
async function scanAll(
  auth: AuthData,
  db: RecordDb,
  onProgress?: (n: number) => void,
): Promise<ApiResult<number>> {
  let cursor: string | null = null;
  let loaded = 0;
  let maxSaved = 0;
  for (; ;) {
    const res = await Firebase.fetchKeyRange(auth, cursor, null, PAGE + 1);
    if (!res.ok) {return res;}
    const all = res.data;
    const page = cursor !== null ? all.filter(it => it.key !== cursor) : all;
    if (page.length > 0) {
      await db.upsertAll(page);
      for (const it of page) {maxSaved = Math.max(maxSaved, it.savedAt);}
      loaded += page.length;
      onProgress?.(loaded);
    }
    if (all.length < PAGE + 1) {return ok(maxSaved);}
    let last = all[0].key;
    for (const it of all) {if (it.key > last) {last = it.key;}}
    if (cursor !== null && last <= cursor) {
      return fail('Đồng bộ dừng vì phân trang theo key không tiến triển.');
    }
    cursor = last;
  }
}

// ---------- Các lần sau: chỉ bản mới ----------

async function incremental(
  auth: AuthData,
  db: RecordDb,
  onProgress?: (n: number) => void,
): Promise<ApiResult<string>> {
  const oldCursor = await Prefs.getSyncCursor();
  let from = Math.max(0, oldCursor - OVERLAP_MS);
  let maxSaved = oldCursor;
  let loaded = 0;
  let fetchLimit = INCREMENTAL_PAGE + 1;
  for (; ;) {
    const res = await Firebase.fetchSince(auth, from, fetchLimit);
    if (!res.ok) {
      if (res.indexMissing) {
        await Prefs.setIndexMissing(true);
        return reconcile(auth, db, onProgress);
      }
      return fail(res.message);
    }
    await Prefs.setIndexMissing(false);
    const records = res.data;
    if (records.length === 0) {break;}
    const pageIsFull = records.length === fetchLimit;
    const boundaryTime = records[records.length - 1].savedAt;
    let completePageSize: number;
    if (pageIsFull) {
      completePageSize = records.findIndex(it => it.savedAt === boundaryTime);
      if (completePageSize < 0) {completePageSize = 0;}
    } else {
      completePageSize = records.length;
    }
    if (pageIsFull && completePageSize === 0) {
      if (fetchLimit >= MAX_INCREMENTAL_PAGE) {
        return fail(
          'Không thể phân trang đồng bộ: quá nhiều bản ghi có cùng savedAt.',
        );
      }
      fetchLimit = Math.min(fetchLimit * 2, MAX_INCREMENTAL_PAGE);
      continue;
    }
    const list = records.slice(0, completePageSize);
    await db.upsertAll(list);
    loaded += list.length;
    onProgress?.(loaded);
    for (const it of list) {maxSaved = Math.max(maxSaved, it.savedAt);}
    if (!pageIsFull) {break;}
    from = boundaryTime;
    fetchLimit = INCREMENTAL_PAGE + 1;
  }
  await Prefs.setSyncCursor(maxSaved);
  return ok('incremental');
}

// ---------- Đối chiếu khoá: bắt bản bị xoá / ghi lệch đồng hồ ----------

async function reconcile(
  auth: AuthData,
  db: RecordDb,
  onProgress?: (n: number) => void,
): Promise<ApiResult<string>> {
  const remoteRes = await Firebase.shallowKeys(auth);
  if (!remoteRes.ok) {return fail(remoteRes.message);}
  const remote = remoteRes.data;
  const local = await db.allKeys();
  const toDelete = [...local].filter(k => !remote.has(k));
  const toFetch = [...remote].filter(k => !local.has(k));
  await db.deleteKeys(toDelete);
  if (toFetch.length > 0) {
    if (toFetch.length <= SMALL_FETCH) {
      const recs: RecordWithPow[] = [];
      for (let i = 0; i < toFetch.length; i += FETCH_CONCURRENCY) {
        const chunk = toFetch.slice(i, i + FETCH_CONCURRENCY);
        const results = await Promise.all(
          chunk.map(k => Firebase.fetchOne(auth, k)),
        );
        const failure = results.find(r => !r.ok);
        if (failure && !failure.ok) {return fail(failure.message);}
        for (const r of results) {
          if (r.ok && r.data) {recs.push(r.data);}
        }
      }
      await db.upsertAll(recs);
      onProgress?.(recs.length);
    } else {
      const r = await scanAll(auth, db, onProgress);
      if (!r.ok) {return fail(r.message);}
    }
  }
  const maxLocal = await db.maxSavedAt();
  await Prefs.setSyncCursor(Math.max(await Prefs.getSyncCursor(), maxLocal));
  await Prefs.setLastFullSyncAt(Date.now());
  return ok('reconcile');
}

export const SyncManager = {
  hasSyncedBefore,
  ensureFresh,
  sync,
};
