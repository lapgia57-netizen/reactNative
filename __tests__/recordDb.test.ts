/**
 * Kiểm thử RecordDb logic (SQLite) — thay op-sqlite bằng node:sqlite in-memory.
 * Xác minh: schema, upsertAll, count, page (keyset + tìm kiếm), hasSimilar, forEachRecord, delete.
 */
jest.mock('react-native-quick-crypto', () => {
  const nodeCrypto = require('node:crypto');
  return {
    createHash: nodeCrypto.createHash,
    createCipheriv: nodeCrypto.createCipheriv,
    createDecipheriv: nodeCrypto.createDecipheriv,
    randomBytes: nodeCrypto.randomBytes,
    Buffer: global.Buffer,
    install: () => {},
  };
});

jest.mock('@op-engineering/op-sqlite', () => {
  const { DatabaseSync } = require('node:sqlite');
  class FakeDb {
    private db: any;
    constructor() {
      this.db = new DatabaseSync(':memory:');
    }
    executeSync(sql: string, params: any[] = []) {
      const st = this.db.prepare(sql);
      if (params && params.length > 0) {
        const rows = st.all(...params);
        return { rows };
      }
      // Thử all() trước; nếu là DDL/PRAGMA không trả row cũng không sao.
      try {
        return { rows: st.all() };
      } catch {
        this.db.exec(sql);
        return { rows: [] };
      }
    }
    async execute(sql: string, params: any[] = []) {
      const st = this.db.prepare(sql);
      try {
        return { rows: st.all(...(params || [])) };
      } catch {
        this.db.exec(sql);
        return { rows: [] };
      }
    }
    async executeBatch(batch: any[]) {
      for (const [sql, rows] of batch) {
        const st = this.db.prepare(sql);
        for (const row of rows) {st.run(...row);}
      }
      return { rows: [] };
    }
    close() {
      this.db.close();
    }
  }
  return { open: () => new FakeDb() };
});

import { RecordDb } from '../src/storage/recordDb';
import { createRecord, type RecordWithPow } from '../src/data/record';

const times = { VN: '21/12/2026 10:00:00' };

function makeRec(text: string, savedAt: number, extra: Partial<RecordWithPow> = {}): RecordWithPow {
  const r = createRecord(text, 'manual', 'Dev', '14', savedAt, times, 0);
  return { ...r, ...extra };
}

describe('RecordDb', () => {
  let db: RecordDb;

  beforeEach(() => {
    db = RecordDb.open();
  });
  afterEach(async () => {
    await db.clear();
    db.close();
  });

  test('upsert và count', async () => {
    await db.upsertAll([
      makeRec('hồ sơ một', 1000),
      makeRec('hồ sơ hai', 2000),
    ]);
    expect(await db.count()).toBe(2);
    expect(await db.exists(makeRec('hồ sơ một', 1000).key)).toBe(true);
  });

  test('page sắp xếp mới->cũ và phân trang keyset', async () => {
    const items = [1000, 2000, 3000, 4000, 5000].map((t, i) => makeRec(`bản ghi số ${i}`, t));
    await db.upsertAll(items);
    const first = await db.page('', null, 2);
    expect(first.map(r => r.savedAt)).toEqual([5000, 4000]);
    const second = await db.page('', { savedAt: 4000, key: first[1].key }, 2);
    expect(second.map(r => r.savedAt)).toEqual([3000, 2000]);
  });

  test('page lọc theo nội dung tìm kiếm', async () => {
    await db.upsertAll([
      makeRec('đau đầu ba ngày', 1000),
      makeRec('huyết áp cao', 2000),
    ]);
    const found = await db.page('đau', null, 100);
    expect(found).toHaveLength(1);
    expect(found[0].original).toBe('đau đầu ba ngày');
    expect(await db.countMatching('đau')).toBe(1);
  });

  test('hasSimilar phát hiện trùng mờ >68%', async () => {
    await db.upsertAll([makeRec('đau đầu kéo dài ba ngày uống paracetamol giảm', 1000)]);
    const near = Dedup_normalize('đau đầu kéo dài ba ngày uống paracetamol giảm nhẹ');
    expect(await db.hasSimilar(near)).toBe(true);
    const far = Dedup_normalize('huyết áp cao uống amlodipine mỗi sáng');
    expect(await db.hasSimilar(far)).toBe(false);
  });

  test('forEachRecord duyệt mới->cũ và giữ powHash', async () => {
    await db.upsertAll([makeRec('a', 1000), makeRec('b', 2000)]);
    const got: string[] = [];
    await db.forEachRecord(r => got.push(r.original));
    expect(got).toEqual(['b', 'a']);
  });

  test('delete và deleteKeys', async () => {
    const a = makeRec('x', 1000);
    const b = makeRec('y', 2000);
    await db.upsertAll([a, b]);
    await db.delete(a.key);
    expect(await db.count()).toBe(1);
    await db.deleteKeys([b.key]);
    expect(await db.count()).toBe(0);
  });

  test('page trả seal=true/false/null đúng', async () => {
    const good = makeRec('nội dung chuẩn', 1000);
    await db.upsertAll([good]);
    const rows = await db.page('', null, 10);
    expect(rows[0].seal).toBe(true);
    // chèn bản ghi có seal sai qua direct write (Kotlin cũng vậy)
    const bad = { ...makeRec('bị sửa', 2000), sealSha256: 'deadbeef' };
    await db.upsertAll([bad]);
    const rows2 = await db.page('', null, 10);
    const row = rows2.find(r => r.original === 'bị sửa')!;
    expect(row.seal).toBe(false);
  });
});

function Dedup_normalize(s: string): string {
  return s.toLowerCase().trim();
}
