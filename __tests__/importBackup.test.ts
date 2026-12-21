/**
 * Kiểm thử importTexts (lọc trùng + ghi lô) và readBackup (giải mã trường original).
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
      if (params && params.length > 0) return { rows: st.all(...params) };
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
        for (const row of rows) st.run(...row);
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
        for (const k of keys) o[k] = store.get(k) ?? null;
        return o;
      },
      setMany: async (m: Record<string, string>) => {
        for (const k of Object.keys(m)) store.set(k, m[k]);
      },
      removeMany: async (keys: string[]) => {
        for (const k of keys) store.delete(k);
      },
      __store: store,
    },
  };
});
jest.mock('react-native', () => ({
  Platform: { OS: 'android' },
  NativeModules: {
    PlatformConstants: { Manufacturer: 'Samsung', Model: 'SM-S921B', Version: '14' },
  },
}));
// Document picker (ESM) — mock tối thiểu cho readBackup
jest.mock('@react-native-documents/picker', () => ({
  pick: jest.fn(),
  saveDocuments: jest.fn(),
  keepLocalCopy: jest.fn(),
  types: { json: 'application/json', allFiles: '*/*' },
}));
// FileSystem giả cho readBackup
jest.mock('@dr.pogodin/react-native-fs', () => ({
  readFile: jest.fn(async (_p: string, _e: string) => ''),
  writeFile: jest.fn(async () => { }),
  CachesDirectoryPath: '/tmp',
}));

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FS from '@dr.pogodin/react-native-fs';
import * as Prefs from '../src/storage/prefs';
import { getRecordDb } from '../src/storage/recordDb';
import { importTexts } from '../src/services/recordManager';
import { readBackup } from '../src/storage/backupService';
import { AesCodec } from '../src/security/cryptoUtils';
import type { AuthData } from '../src/core/types';

const auth: AuthData = {
  idToken: 'tok',
  refreshToken: 'ref',
  uid: 'uid1',
  email: 'a@b.c',
  displayName: 'A',
  expiresAt: Date.now() + 3600_000,
};

describe('importTexts', () => {
  const origFetch = global.fetch;
  beforeEach(async () => {
    (AsyncStorage as any).__store.clear();
    await getRecordDb().clear();
    await Prefs.saveAuth(auth);
    await Prefs.resetSync('uid1');
    await Prefs.setLastFullSyncAt(Date.now());
    await Prefs.setLastSyncAt(Date.now());
  });
  afterEach(() => {
    global.fetch = origFetch;
  });

  test('lọc trùng tuyệt đối, trùng mờ trong tệp, và ghi lô tất cả bản hợp lệ', async () => {
    const texts = [
      'viêm họng cấp tính sốt nhẹ hai ngày',
      'viêm họng cấp tính sốt nhẹ hai ngày', // trùng tuyệt đối trong file
      'viêm họng cấp tính sốt nhẹ hai ngày thêm', // gần giống >68%
      'huyết áp cao uống amlodipine mỗi sáng',
    ];
    let patchBody: Record<string, unknown> = {};
    global.fetch = jest.fn(async (url: string, init: any) => {
      if (String(url).includes('x-http-method-override=PATCH')) {
        patchBody = JSON.parse(init.body);
        return { status: 200, text: async () => '{}' };
      }
      // ensureFresh đã đủ mới -> không gọi GET khác
      return { status: 200, text: async () => '{}' };
    }) as any;

    const res = await importTexts(texts, () => { });
    expect(res.error).toBeNull();
    // còn 2 bản hợp lệ
    expect(res.imported).toBe(2);
    expect(res.skipped).toBe(2);
    expect(Object.keys(patchBody)).toHaveLength(2);
    expect(await getRecordDb().count()).toBe(2);
    // nguồn = import
    const rows = await getRecordDb().page('', null, 10);
    expect(rows.every(r => r.source === 'import')).toBe(true);
  });

  test('chưa đăng nhập -> error', async () => {
    await Prefs.clearAuth();
    const res = await importTexts(['x'], () => { });
    expect(res.error).toBe('Chưa đăng nhập');
    expect(res.imported).toBe(0);
  });
});

describe('readBackup', () => {
  test('giải mã trường original, đếm tổng bản ghi, bỏ qua bản không giải được', async () => {
    const codec = new AesCodec('matkhau');
    const obj = {
      k1: { original: codec.encrypt('nội dung một'), savedAt: 1 },
      k2: { original: codec.encrypt('nội dung hai'), savedAt: 2 },
      k3: { original: codec.encrypt('sai mật khẩu?') },
    };
    // mã hoá k3 bằng khoá khác
    obj.k3.original = new AesCodec('khac').encrypt('không giải được');
    (FS.readFile as jest.Mock).mockResolvedValue(JSON.stringify(obj));
    const r = await readBackup('/tmp/backup.json', 'matkhau');
    expect(r.totalRecords).toBe(3);
    expect(r.texts.sort()).toEqual(['nội dung hai', 'nội dung một']);
  });
});
