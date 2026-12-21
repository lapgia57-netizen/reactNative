/**
 * Kiểm thử luồng lưu (RecordManager.saveText), xác thực (getValidAuth/refresh),
 * và định dạng backup tương thích bản Kotlin.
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
// Native module thiết bị: tránh phụ thuộc react-native runtime
jest.mock('react-native', () => ({
  Platform: { OS: 'android' },
  NativeModules: {
    PlatformConstants: { Manufacturer: 'Samsung', Model: 'SM-S921B', Version: '14' },
  },
}));

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Prefs from '../src/storage/prefs';
import { getRecordDb } from '../src/storage/recordDb';
import { RecordManager } from '../src/services/recordManager';
import { getValidAuth } from '../src/services/authService';
import { AesCodec } from '../src/security/cryptoUtils';
import { HashUtils } from '../src/security/hashUtils';
import { recordToJson, recordFromJson } from '../src/data/record';
import type { AuthData } from '../src/core/types';

const auth: AuthData = {
  idToken: 'tok',
  refreshToken: 'ref',
  uid: 'uid1',
  email: 'a@b.c',
  displayName: 'A',
  expiresAt: Date.now() + 3600_000,
};

describe('saveText', () => {
  const origFetch = global.fetch;
  beforeEach(async () => {
    (AsyncStorage as any).__store.clear();
    await getRecordDb().clear();
    await Prefs.saveAuth(auth);
    await Prefs.setPowDifficulty(0);
  });
  afterEach(() => {
    global.fetch = origFetch;
  });

  test('chưa đăng nhập -> notLoggedIn', async () => {
    await Prefs.clearAuth();
    const r = await RecordManager.saveText('nội dung', 'manual');
    expect(r.kind).toBe('notLoggedIn');
  });

  test('nội dung trống -> error', async () => {
    const r = await RecordManager.saveText('   ', 'manual');
    expect(r.kind).toBe('error');
  });

  test('lưu thành công: PUT đúng URL, payload đủ trường, DB có bản ghi + seal hợp lệ', async () => {
    let putUrl = '';
    let putBody = '';
    global.fetch = jest.fn(async (url: string, init: any) => {
      // ensureFresh: đã đồng bộ (lastFull mới) để khỏi gọi GET
      putUrl = String(url);
      putBody = init?.body ?? '';
      return { status: 200, text: async () => '{}' };
    }) as any;
    // giả đã đồng bộ gần đây
    await Prefs.resetSync('uid1');
    await Prefs.setLastFullSyncAt(Date.now());
    await Prefs.setLastSyncAt(Date.now());

    const r = await RecordManager.saveText('  bệnh nhân sốt nhẹ  ', 'manual');
    expect(r.kind).toBe('success');
    expect(putUrl).toContain('/users/uid1/data/');
    const body = JSON.parse(putBody);
    expect(body.original).toBe('bệnh nhân sốt nhẹ');
    expect(body.source).toBe('manual');
    expect(body.deviceModel).toBe('Samsung SM-S921B');
    expect(body.androidVersion).toBe('14');
    expect(body.hashedKey).toBe(HashUtils.md5('bệnh nhân sốt nhẹ'));
    expect(body.sha).toBe(HashUtils.sha256('bệnh nhân sốt nhẹ'));
    expect(body.sealSha256).toBeTruthy();
    expect(body.times.VN).toMatch(/^\d{2}\/\d{2}\/\d{4} \d{2}:\d{2}:\d{2}$/);
    // DB có bản ghi, seal verify true
    const db = getRecordDb();
    expect(await db.count()).toBe(1);
    const rows = await db.page('', null, 10);
    expect(rows[0].seal).toBe(true);
  });

  test('trùng đúng md5 -> duplicate (không gọi PUT)', async () => {
    global.fetch = jest.fn(async () => ({ status: 200, text: async () => '{}' })) as any;
    await Prefs.resetSync('uid1');
    await Prefs.setLastFullSyncAt(Date.now());
    await Prefs.setLastSyncAt(Date.now());
    const r1 = await RecordManager.saveText('một nội dung độc nhất', 'manual');
    expect(r1.kind).toBe('success');
    global.fetch = jest.fn(async () => {
      throw new Error('should not PUT');
    }) as any;
    const r2 = await RecordManager.saveText('một nội dung độc nhất', 'manual');
    expect(r2.kind).toBe('duplicate');
  });

  test('gần giống >68% -> duplicate', async () => {
    global.fetch = jest.fn(async () => ({ status: 200, text: async () => '{}' })) as any;
    await Prefs.resetSync('uid1');
    await Prefs.setLastFullSyncAt(Date.now());
    await Prefs.setLastSyncAt(Date.now());
    await RecordManager.saveText('đau đầu kéo dài ba ngày uống paracetamol giảm', 'manual');
    global.fetch = jest.fn(async () => {
      throw new Error('should not PUT');
    }) as any;
    const r = await RecordManager.saveText('đau đầu kéo dài ba ngày uống paracetamol giảm nhẹ', 'manual');
    expect(r.kind).toBe('duplicate');
  });
});

describe('getValidAuth refresh', () => {
  const origFetch = global.fetch;
  afterEach(() => {
    global.fetch = origFetch;
  });
  test('token sắp hết hạn -> refresh và giữ email/displayName', async () => {
    (AsyncStorage as any).__store.clear();
    await Prefs.saveAuth({ ...auth, expiresAt: Date.now() - 1000 });
    global.fetch = jest.fn(async () => ({
      status: 200,
      text: async () =>
        JSON.stringify({
          id_token: 'newtok',
          refresh_token: 'newref',
          user_id: 'uid1',
          expires_in: '3600',
        }),
    })) as any;
    const a = await getValidAuth();
    expect(a).not.toBeNull();
    expect(a!.idToken).toBe('newtok');
    expect(a!.email).toBe('a@b.c');
    expect(a!.displayName).toBe('A');
    const saved = await Prefs.getAuth();
    expect(saved!.idToken).toBe('newtok');
  });
  test('mất mạng khi refresh -> không xoá phiên', async () => {
    (AsyncStorage as any).__store.clear();
    await Prefs.saveAuth({ ...auth, expiresAt: Date.now() - 1000 });
    global.fetch = jest.fn(async () => {
      throw new Error('offline');
    }) as any;
    const a = await getValidAuth();
    expect(a).toBeNull();
    // phiên vẫn còn trong Prefs (offline không bị đăng xuất oan)
    expect(await Prefs.getAuth()).not.toBeNull();
  });
});

describe('Định dạng backup tương thích Kotlin', () => {
  test('recordToJson với originalOverride = mã hoá AES', () => {
    const codec = new AesCodec('pass123');
    const raw = {
      key: 'k1',
      original: 'nội dung gốc',
      sha: HashUtils.sha256('nội dung gốc'),
      sha512: HashUtils.sha512('nội dung gốc'),
      source: 'manual',
      device: 'Dev',
      androidVersion: '14',
      times: { VN: '21/12/2026 10:00:00' },
      savedAt: 1000,
      timeSha256: 't',
      sealSha256: 's',
      sealSha512: 's5',
      extra: { custom: 1 },
    };
    const out = recordToJson(raw as any, codec.encrypt(raw.original));
    expect(out.original).not.toBe(raw.original);
    expect(out.custom).toBe(1); // extra giữ nguyên
    // Giải mã trở lại đúng nội dung
    expect(codec.decrypt(out.original as string)).toBe(raw.original);
    // Và recordFromJson đọc được trường original (đã mã hoá)
    const back = recordFromJson('k1', out);
    expect(back.original).toBe(out.original);
    expect(back.extra).toEqual({ custom: 1 });
  });
});
