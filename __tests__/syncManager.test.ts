/**
 * Kiểm thử SyncManager (initial scan / incremental / reconcile / ensureFresh)
 * và FirebaseClient (URL, parse, lỗi mạng) bằng fetch giả + AsyncStorage giả + SQLite in-memory.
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

jest.mock('@op-engineering/op-sqlite', () => {
  const { DatabaseSync } = require('node:sqlite');
  class FakeDb {
    private db: any;
    constructor() {
      this.db = new DatabaseSync(':memory:');
    }
    executeSync(sql: string, params: any[] = []) {
      const st = this.db.prepare(sql);
      if (params && params.length > 0) {return { rows: st.all(...params) };}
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

// AsyncStorage in-memory
jest.mock('@react-native-async-storage/async-storage', () => {
  const store = new Map<string, string>();
  return {
    __esModule: true,
    default: {
      getItem: async (k: string) => store.get(k) ?? null,
      setItem: async (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: async (k: string) => {
        store.delete(k);
      },
      getMany: async (keys: string[]) => {
        const o: Record<string, string | null> = {};
        for (const k of keys) {o[k] = store.get(k) ?? null;}
        return o;
      },
      setMany: async (m: Record<string, string>) => {
        for (const k of Object.keys(m)) {store.set(k, m[k]);}
      },
      removeMany: async (keys: string[]) => {
        for (const k of keys) {store.delete(k);}
      },
      __store: store,
    },
  };
});

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Firebase from '../src/network/firebaseClient';
import { SyncManager } from '../src/services/syncManager';
import * as Prefs from '../src/storage/prefs';
import { getRecordDb } from '../src/storage/recordDb';
import type { AuthData } from '../src/core/types';
import { recordToJson } from '../src/data/record';
import { createRecord } from '../src/data/record';

const auth: AuthData = {
  idToken: 'tok',
  refreshToken: 'ref',
  uid: 'uid1',
  email: 'a@b.c',
  displayName: 'A',
  expiresAt: Date.now() + 3600_000,
};

function remoteRecord(text: string, savedAt: number) {
  const rec = createRecord(text, 'manual', 'Dev', '14', savedAt, { VN: 'x' }, 0);
  return { key: rec.key, json: recordToJson(rec) };
}

const enc = (s: string) => encodeURIComponent(s);

describe('FirebaseClient URL + parse', () => {
  const origFetch = global.fetch;
  afterEach(() => {
    global.fetch = origFetch;
  });

  test('signIn rejects a successful HTTP response without usable auth tokens', async () => {
    global.fetch = jest.fn(async () => ({
      status: 200,
      text: async () => JSON.stringify({ email: 'a@b.c' }),
    })) as any;
    const result = await Firebase.signIn('a@b.c', 'password');
    expect(result.ok).toBe(false);
    if (!result.ok) {expect(result.message).toBe('Phản hồi đăng nhập không hợp lệ');}
  });

  test('signIn sends the supplied password without modifying it', async () => {
    const sentBodies: Record<string, unknown>[] = [];
    global.fetch = jest.fn(async (_url: string, init: any) => {
      sentBodies.push(JSON.parse(init.body));
      return {
        status: 200,
        text: async () => JSON.stringify({
          email: 'a@b.c', idToken: 'id', refreshToken: 'refresh', localId: 'uid1',
        }),
      };
    }) as any;
    const result = await Firebase.signIn('a@b.c', ' pass ');
    expect(result.ok).toBe(true);
    expect(sentBodies[0].password).toBe(' pass ');
  });

  test('fetchSince gọi đúng URL orderBy savedAt startAt', async () => {
    let calledUrl = '';
    global.fetch = jest.fn(async (url: string) => {
      calledUrl = String(url);
      return {
        status: 200,
        text: async () => '{}',
      } as any;
    }) as any;
    const r = await Firebase.fetchSince(auth, 1234, 10);
    expect(r.ok).toBe(true);
    expect(calledUrl).toContain('/users/uid1/data.json');
    expect(calledUrl).toContain('orderBy=' + enc('"savedAt"'));
    expect(calledUrl).toContain('startAt=1234');
    expect(calledUrl).toContain('limitToFirst=10');
    expect(calledUrl).toContain('auth=tok');
  });

  test('shallowKeys trả Set từ object', async () => {
    global.fetch = jest.fn(async () => ({
      status: 200,
      text: async () => JSON.stringify({ k1: true, k2: true }),
    })) as any;
    const r = await Firebase.shallowKeys(auth);
    expect(r.ok && Array.from(r.data).sort()).toEqual(['k1', 'k2']);
  });

  test('lỗi mạng trả Failure("Lỗi kết nối mạng")', async () => {
    global.fetch = jest.fn(async () => {
      throw new Error('offline');
    }) as any;
    const r = await Firebase.shallowKeys(auth);
    expect(r.ok).toBe(false);
    if (!r.ok) {expect(r.message).toBe('Lỗi kết nối mạng');}
  });

  test('indexMissing khi Firebase báo Index not defined', async () => {
    global.fetch = jest.fn(async () => ({
      status: 400,
      text: async () =>
        JSON.stringify({ error: { message: 'Index not defined, add ".indexOn"' } }),
    })) as any;
    const r = await Firebase.fetchSince(auth, 0, 10);
    expect(r.ok).toBe(false);
    if (!r.ok) {expect(r.indexMissing).toBe(true);}
  });

  test('parseRecords sắp xếp theo savedAt tăng dần', async () => {
    const a = remoteRecord('b', 200);
    const b = remoteRecord('a', 100);
    global.fetch = jest.fn(async () => ({
      status: 200,
      text: async () => JSON.stringify({ [a.key]: a.json, [b.key]: b.json }),
    })) as any;
    const r = await Firebase.fetchKeyRange(auth, null, null, 10);
    expect(r.ok).toBe(true);
    if (r.ok) {expect(r.data.map(x => x.savedAt)).toEqual([100, 200]);}
  });
});

describe('SyncManager', () => {
  const origFetch = global.fetch;
  beforeEach(async () => {
    (AsyncStorage as any).__store.clear();
    await getRecordDb().clear();
  });
  afterEach(() => {
    global.fetch = origFetch;
  });

  test('initial scan tải toàn bộ và lưu DB', async () => {
    const recs = [remoteRecord('một', 100), remoteRecord('hai', 200)];
    global.fetch = jest.fn(async (url: string) => {
      expect(String(url)).toContain('orderBy=' + enc('"$key"'));
      return {
        status: 200,
        text: async () =>
          JSON.stringify(Object.fromEntries(recs.map(r => [r.key, r.json]))),
      };
    }) as any;
    const res = await SyncManager.sync(auth, false);
    expect(res.ok).toBe(true);
    expect(await getRecordDb().count()).toBe(2);
    expect(await Prefs.getLastFullSyncAt()).toBeGreaterThan(0);
    expect(await Prefs.getSyncUid()).toBe('uid1');
  });

  test('lần sau incremental chỉ lấy bản mới (fetchSince)', async () => {
    // giả đã có full sync trước đó
    await Prefs.resetSync('uid1');
    await Prefs.setLastFullSyncAt(Date.now());
    await Prefs.setSyncCursor(100);
    await getRecordDb().upsert(createRecord('cũ', 'manual', 'Dev', '14', 100, { VN: 'x' }, 0));

    const rec2 = remoteRecord('mới', 500);
    global.fetch = jest.fn(async (url: string) => {
      expect(String(url)).toContain('orderBy=' + enc('"savedAt"'));
      expect(String(url)).toContain('startAt=');
      return {
        status: 200,
        text: async () => JSON.stringify({ [rec2.key]: rec2.json }),
      };
    }) as any;
    const res = await SyncManager.sync(auth, false);
    expect(res.ok).toBe(true);
    if (res.ok) {expect(res.data.mode).toBe('incremental');}
    expect(await getRecordDb().count()).toBe(2);
    expect(await Prefs.getSyncCursor()).toBe(500);
  });

  test('incremental: indexMissing -> tự chuyển sang reconcile (shallow)', async () => {
    await Prefs.resetSync('uid1');
    await Prefs.setLastFullSyncAt(Date.now() - 1000);
    await Prefs.setSyncCursor(100);
    await getRecordDb().upsert(createRecord('cũ', 'manual', 'Dev', '14', 100, { VN: 'x' }, 0));

    const rec2 = remoteRecord('mới', 500);
    global.fetch = jest.fn(async (url: string) => {
      const u = String(url);
      if (u.includes('shallow=true')) {
        return {
          status: 200,
          text: async () => JSON.stringify({ [rec2.key]: true }),
        };
      }
      if (u.includes('orderBy=' + enc('"savedAt"'))) {
        return {
          status: 400,
          text: async () => JSON.stringify({ error: { message: 'Index not defined' } }),
        };
      }
      // fetchOne
      return { status: 200, text: async () => JSON.stringify(rec2.json) };
    }) as any;
    const res = await SyncManager.sync(auth, false);
    expect(res.ok).toBe(true);
    if (res.ok) {expect(res.data.mode).toBe('reconcile');}
    // bản cũ bị xoá (không còn trên remote), bản mới được tải
    expect(await getRecordDb().count()).toBe(1);
    expect(await Prefs.isIndexMissing()).toBe(true);
  });

  test('full=true -> reconcile: xoá bản đã bị xoá ở thiết bị khác', async () => {
    await Prefs.resetSync('uid1');
    await Prefs.setLastFullSyncAt(Date.now());
    await getRecordDb().upsert(createRecord('sẽ bị xoá', 'manual', 'Dev', '14', 100, { VN: 'x' }, 0));
    const rec2 = remoteRecord('còn', 500);
    global.fetch = jest.fn(async (url: string) => {
      const u = String(url);
      if (u.includes('shallow=true')) {
        return { status: 200, text: async () => JSON.stringify({ [rec2.key]: true }) };
      }
      return { status: 200, text: async () => JSON.stringify(rec2.json) };
    }) as any;
    const res = await SyncManager.sync(auth, true);
    expect(res.ok).toBe(true);
    if (res.ok) {expect(res.data.mode).toBe('reconcile');}
    expect(await getRecordDb().count()).toBe(1);
  });

  test('ensureFresh bỏ qua khi vừa đồng bộ < 60s', async () => {
    await Prefs.resetSync('uid1');
    await Prefs.setLastFullSyncAt(Date.now());
    await Prefs.setLastSyncAt(Date.now());
    global.fetch = jest.fn(async () => {
      throw new Error('should not be called');
    }) as any;
    const r = await SyncManager.ensureFresh(auth);
    expect(r.ok).toBe(true);
    if (r.ok) {expect(r.data.mode).toBe('skip');}
  });
});
