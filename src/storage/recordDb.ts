/**
 * Bộ nhớ đệm cục bộ (SQLite) cho bản ghi của người dùng — chuyển thể từ RecordDb.kt.
 *
 * - Mở app: hiển thị ngay từ máy, không phải tải lại 50k bản ghi từ Firebase.
 * - Phân trang keyset (saved_at, k) -> chỉ truy vấn các dòng đang cần hiển thị.
 * - Chống trùng chỉ quét các ứng viên cùng dải độ dài, không tải lại toàn bộ dữ liệu.
 *
 * Dùng @op-engineering/op-sqlite (JSI, đồng bộ nhanh) thay cho SQLiteOpenHelper.
 * SCHEMA GIỮ NGUYÊN như bản Kotlin + thêm 2 cột pow_hash, pow_difficulty.
 */
import { open, type DB } from '@op-engineering/op-sqlite';
import type { RecordRow, PageCursor } from '../core/types';
import type { RecordWithPow } from '../data/record';
import { Dedup, DedupIndex, type Matcher } from '../core/dedup';
import { HashUtils } from '../security/hashUtils';

const DB_NAME = 'records.db';
const DB_VERSION = 2;

const CREATE_SQL = `CREATE TABLE IF NOT EXISTS records(
  k TEXT PRIMARY KEY,
  original TEXT NOT NULL,
  norm TEXT NOT NULL,
  nlen INTEGER NOT NULL,
  sig TEXT NOT NULL,
  sha TEXT, sha512 TEXT, source TEXT, device TEXT, android TEXT,
  times TEXT,
  saved_at INTEGER NOT NULL,
  time_sha TEXT, seal256 TEXT, seal512 TEXT,
  extra TEXT,
  pow_hash TEXT, pow_difficulty INTEGER
)`;

const CREATE_INDEXES = [
  'CREATE INDEX IF NOT EXISTS idx_records_saved ON records(saved_at, k)',
  'CREATE INDEX IF NOT EXISTS idx_records_nlen ON records(nlen)',
];

export class RecordDb {
  private db: DB;

  private constructor(db: DB) {
    this.db = db;
  }

  /** Mở database và chạy migration schema (idempotent). */
  static open(): RecordDb {
    const db = open({ name: DB_NAME });
    db.executeSync(CREATE_SQL);
    for (const sql of CREATE_INDEXES) {
      db.executeSync(sql);
    }
    // Bản nâng cấp schema = dựng lại bảng (chỉ là cache; dữ liệu gốc nằm trên Firebase).
    try {
      const versionRow = db.executeSync('PRAGMA user_version');
      const current = Number(versionRow.rows?.[0]?.user_version ?? 0);
      if (current !== DB_VERSION) {
        db.executeSync('DROP TABLE IF EXISTS records');
        db.executeSync(CREATE_SQL);
        for (const sql of CREATE_INDEXES) {db.executeSync(sql);}
        db.executeSync(`PRAGMA user_version = ${DB_VERSION}`);
      }
    } catch {
      // ignore
    }
    return new RecordDb(db);
  }

  close(): void {
    this.db.close();
  }

  // ---------- Ghi ----------

  upsert(r: RecordWithPow): Promise<void> {
    return this.upsertAll([r]);
  }

  async upsertAll(list: RecordWithPow[]): Promise<void> {
    if (list.length === 0) {return;}
    const insertSql =
      'INSERT OR REPLACE INTO records(k, original, norm, nlen, sig, sha, sha512, source, device, ' +
      'android, times, saved_at, time_sha, seal256, seal512, extra, pow_hash, pow_difficulty) ' +
      'VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)';
    const params: (string | number | null)[][] = list.map(r => {
      const norm = Dedup.normalize(r.original);
      return [
        r.key,
        r.original,
        norm,
        norm.length,
        Dedup.signature(norm).toString(),
        r.sha,
        r.sha512,
        r.source,
        r.device,
        r.androidVersion,
        JSON.stringify(r.times ?? {}),
        r.savedAt,
        r.timeSha256,
        r.sealSha256,
        r.sealSha512,
        r.extra ? JSON.stringify(r.extra) : null,
        r.powHash ?? null,
        r.powDifficulty ?? null,
      ];
    });
    await this.db.executeBatch([[insertSql, params]]);
  }

  async delete(key: string): Promise<void> {
    await this.db.execute('DELETE FROM records WHERE k = ?', [key]);
  }

  async deleteKeys(keys: string[]): Promise<void> {
    if (keys.length === 0) {return;}
    await this.db.executeBatch([['DELETE FROM records WHERE k = ?', keys.map(k => [k])]]);
  }

  async clear(): Promise<void> {
    await this.db.execute('DELETE FROM records');
  }

  // ---------- Đọc ----------

  async count(): Promise<number> {
    const res = await this.db.execute('SELECT COUNT(*) AS c FROM records');
    return Number(res.rows?.[0]?.c ?? 0);
  }

  async countMatching(query: string): Promise<number> {
    const q = query.toLowerCase().trim();
    if (q.length === 0) {return this.count();}
    const res = await this.db.execute(
      'SELECT COUNT(*) AS c FROM records WHERE instr(norm, ?) > 0 OR instr(sha, ?) > 0 OR instr(source, ?) > 0',
      [q, q, q],
    );
    return Number(res.rows?.[0]?.c ?? 0);
  }

  async maxSavedAt(): Promise<number> {
    const res = await this.db.execute(
      'SELECT COALESCE(MAX(saved_at), 0) AS m FROM records',
    );
    return Number(res.rows?.[0]?.m ?? 0);
  }

  async exists(key: string): Promise<boolean> {
    const res = await this.db.execute(
      'SELECT 1 AS x FROM records WHERE k = ? LIMIT 1',
      [key],
    );
    return (res.rows?.length ?? 0) > 0;
  }

  async allKeys(): Promise<Set<string>> {
    const res = await this.db.execute('SELECT k FROM records');
    const out = new Set<string>();
    for (const row of res.rows ?? []) {out.add(String(row.k));}
    return out;
  }

  /** Trang kế tiếp (mới -> cũ), có lọc tìm kiếm. */
  async page(
    query: string,
    after: PageCursor | null,
    limit: number,
  ): Promise<RecordRow[]> {
    const q = query.toLowerCase().trim();
    const where: string[] = [];
    const args: (string | number)[] = [];
    if (q.length > 0) {
      where.push('(instr(norm, ?) > 0 OR instr(sha, ?) > 0 OR instr(source, ?) > 0)');
      args.push(q, q, q);
    }
    if (after) {
      where.push('(saved_at < ? OR (saved_at = ? AND k < ?))');
      args.push(after.savedAt, after.savedAt, after.key);
    }
    const sql =
      'SELECT k, original, source, device, times, saved_at, seal256 FROM records' +
      (where.length === 0 ? '' : ' WHERE ' + where.join(' AND ')) +
      ` ORDER BY saved_at DESC, k DESC LIMIT ${Math.floor(limit)}`;

    const res = await this.db.execute(sql, args);
    const out: RecordRow[] = [];
    for (const row of res.rows ?? []) {
      const original = String(row.original ?? '');
      const timesMap = parseTimes(row.times as string | null);
      const savedAt = Number(row.saved_at ?? 0);
      let timesText = '';
      for (const k of Object.keys(timesMap)) {
        timesText += `${k}: ${timesMap[k]}  `;
      }
      out.push({
        key: String(row.k),
        original,
        source: String(row.source ?? ''),
        device: String(row.device ?? ''),
        timesText,
        savedAt,
        seal: HashUtils.verify(original, savedAt, timesMap, row.seal256 as string | null),
      });
    }
    return out;
  }

  // ---------- Chống trùng ----------

  /** Có bản ghi nào >68% giống `norm` không? Chỉ quét các bản cùng dải độ dài. */
  async hasSimilar(norm: string): Promise<boolean> {
    const [lo, hi] = Dedup.lengthRange(norm.length);
    const matcher = new Dedup.Matcher();
    matcher.prepare(norm);
    const res = await this.db.execute(
      'SELECT norm, sig FROM records WHERE nlen BETWEEN ? AND ?',
      [lo, hi],
    );
    for (const row of res.rows ?? []) {
      if (matcher.isSimilar(String(row.norm), BigInt(String(row.sig)))) {return true;}
    }
    return false;
  }

  /** Chỉ mục trong RAM cho nhập hàng loạt. */
  async loadIndex(): Promise<DedupIndex> {
    const idx = new DedupIndex();
    const res = await this.db.execute('SELECT norm, sig FROM records');
    for (const row of res.rows ?? []) {
      idx.add(String(row.norm), BigInt(String(row.sig)));
    }
    return idx;
  }

  /** Duyệt toàn bộ (mới -> cũ) theo dòng. Dùng cho xuất backup. */
  async forEachRecord(block: (rec: RecordWithPow) => void): Promise<void> {
    const res = await this.db.execute(
      'SELECT k, original, sha, sha512, source, device, android, times, saved_at, time_sha, seal256, seal512, extra, pow_hash, pow_difficulty ' +
      'FROM records ORDER BY saved_at DESC, k DESC',
    );
    for (const row of res.rows ?? []) {
      const rec: RecordWithPow = {
        key: String(row.k),
        original: String(row.original ?? ''),
        sha: String(row.sha ?? ''),
        sha512: String(row.sha512 ?? ''),
        source: String(row.source ?? ''),
        device: String(row.device ?? ''),
        androidVersion: String(row.android ?? ''),
        times: parseTimes(row.times as string | null),
        savedAt: Number(row.saved_at ?? 0),
        timeSha256: String(row.time_sha ?? ''),
        sealSha256: String(row.seal256 ?? ''),
        sealSha512: String(row.seal512 ?? ''),
        extra: parseExtra(row.extra as string | null),
      };
      if (row.pow_hash) {
        rec.powHash = String(row.pow_hash);
        rec.powDifficulty = Number(row.pow_difficulty ?? 0);
      }
      block(rec);
    }
  }

  /**
   * Phương án dự phòng: nếu không chạy được native (vd: môi trường kiểm thử JS),
   * dùng một matcher rời. Giữ chữ ký giống bản Kotlin để đối chiếu.
   */
  hasSimilarWith(matcher: Matcher, norm: string, sig: bigint): boolean {
    return matcher.isSimilar(norm, sig);
  }
}

function parseTimes(json: string | null): Record<string, string> {
  if (!json) {return {};}
  try {
    const o = JSON.parse(json);
    if (o && typeof o === 'object') {
      const m: Record<string, string> = {};
      for (const k of Object.keys(o)) {m[k] = String((o as Record<string, unknown>)[k] ?? '');}
      return m;
    }
  } catch {
    // ignore
  }
  return {};
}

function parseExtra(json: string | null): Record<string, unknown> | null {
  if (!json) {return null;}
  try {
    const o = JSON.parse(json);
    return o && typeof o === 'object' ? (o as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

let singleton: RecordDb | null = null;

export function getRecordDb(): RecordDb {
  if (!singleton) {singleton = RecordDb.open();}
  return singleton;
}

export function resetRecordDbSingleton(): void {
  singleton = null;
}
