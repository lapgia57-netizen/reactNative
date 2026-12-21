/**
 * Lưu trữ cài đặt, trạng thái đăng nhập và mốc đồng bộ — chuyển thể từ Prefs.kt.
 *
 * Bản Kotlin dùng SharedPreferences (đồng bộ). React Native dùng AsyncStorage (bất đồng bộ),
 * nên các hàm ở đây đều là async. Logic và tên khoá giữ nguyên để dễ đối chiếu.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { AuthData } from '../core/types';
import { DEFAULT_TIMEZONES } from '../config/timezones';

export const PREF_KEYS = {
  idToken: 'yduc.idToken',
  refreshToken: 'yduc.refreshToken',
  uid: 'yduc.uid',
  email: 'yduc.email',
  displayName: 'yduc.displayName',
  expiresAt: 'yduc.expiresAt',
  timezones: 'yduc.timezones',
  syncUid: 'yduc.syncUid',
  syncCursor: 'yduc.syncCursor',
  lastFullSync: 'yduc.lastFullSync',
  lastSync: 'yduc.lastSync',
  indexMissing: 'yduc.indexMissing',
  powDifficulty: 'yduc.powDifficulty',
} as const;

export { DEFAULT_TIMEZONES };

export async function saveAuth(auth: AuthData): Promise<void> {
  await AsyncStorage.setMany({
    [PREF_KEYS.idToken]: auth.idToken,
    [PREF_KEYS.refreshToken]: auth.refreshToken,
    [PREF_KEYS.uid]: auth.uid,
    [PREF_KEYS.email]: auth.email,
    [PREF_KEYS.displayName]: auth.displayName,
    [PREF_KEYS.expiresAt]: String(auth.expiresAt),
  });
}

export async function getAuth(): Promise<AuthData | null> {
  const m = await AsyncStorage.getMany([
    PREF_KEYS.idToken,
    PREF_KEYS.refreshToken,
    PREF_KEYS.uid,
    PREF_KEYS.email,
    PREF_KEYS.displayName,
    PREF_KEYS.expiresAt,
  ]);
  const idToken = m[PREF_KEYS.idToken];
  if (!idToken) {return null;}
  return {
    idToken,
    refreshToken: m[PREF_KEYS.refreshToken] ?? '',
    uid: m[PREF_KEYS.uid] ?? '',
    email: m[PREF_KEYS.email] ?? '',
    displayName: m[PREF_KEYS.displayName] ?? '',
    expiresAt: Number(m[PREF_KEYS.expiresAt] ?? 0) || 0,
  };
}

export async function clearAuth(): Promise<void> {
  await AsyncStorage.removeMany([
    PREF_KEYS.idToken,
    PREF_KEYS.refreshToken,
    PREF_KEYS.uid,
    PREF_KEYS.email,
    PREF_KEYS.displayName,
    PREF_KEYS.expiresAt,
  ]);
}

export async function getSelectedTimezones(): Promise<string[]> {
  const raw = await AsyncStorage.getItem(PREF_KEYS.timezones);
  if (!raw) {return DEFAULT_TIMEZONES;}
  try {
    const arr = JSON.parse(raw);
    if (Array.isArray(arr)) {return arr.map(x => String(x));}
    return DEFAULT_TIMEZONES;
  } catch {
    return DEFAULT_TIMEZONES;
  }
}

export async function setSelectedTimezones(codes: string[]): Promise<void> {
  await AsyncStorage.setItem(PREF_KEYS.timezones, JSON.stringify(codes));
}

// ---------- Trạng thái đồng bộ với bộ nhớ đệm cục bộ ----------

export async function getSyncUid(): Promise<string | null> {
  return AsyncStorage.getItem(PREF_KEYS.syncUid);
}

const getLong = async (key: string): Promise<number> => {
  const v = await AsyncStorage.getItem(key);
  const n = Number(v ?? 0);
  return Number.isFinite(n) ? n : 0;
};

export const getSyncCursor = (): Promise<number> => getLong(PREF_KEYS.syncCursor);
export const setSyncCursor = (v: number): Promise<void> =>
  AsyncStorage.setItem(PREF_KEYS.syncCursor, String(v));

export const getLastFullSyncAt = (): Promise<number> => getLong(PREF_KEYS.lastFullSync);
export const setLastFullSyncAt = (v: number): Promise<void> =>
  AsyncStorage.setItem(PREF_KEYS.lastFullSync, String(v));

export const getLastSyncAt = (): Promise<number> => getLong(PREF_KEYS.lastSync);
export const setLastSyncAt = (v: number): Promise<void> =>
  AsyncStorage.setItem(PREF_KEYS.lastSync, String(v));

/** Độ khó data dùng cho PoW SHA-256 (số ký tự '0' thêm vào). Mặc định 0. */
export const getPowDifficulty = (): Promise<number> => getLong(PREF_KEYS.powDifficulty);
export const setPowDifficulty = (v: number): Promise<void> =>
  AsyncStorage.setItem(PREF_KEYS.powDifficulty, String(Math.max(0, Math.floor(v))));

export async function isIndexMissing(): Promise<boolean> {
  const v = await AsyncStorage.getItem(PREF_KEYS.indexMissing);
  return v === 'true';
}

export function setIndexMissing(v: boolean): Promise<void> {
  return AsyncStorage.setItem(PREF_KEYS.indexMissing, v ? 'true' : 'false');
}

/** Xoá mốc đồng bộ và gán cho tài khoản mới (uid = null khi đăng xuất). */
export async function resetSync(uid: string | null): Promise<void> {
  await AsyncStorage.removeMany([
    PREF_KEYS.syncCursor,
    PREF_KEYS.lastFullSync,
    PREF_KEYS.lastSync,
    PREF_KEYS.indexMissing,
  ]);
  if (uid === null) {await AsyncStorage.removeItem(PREF_KEYS.syncUid);}
  else {await AsyncStorage.setItem(PREF_KEYS.syncUid, uid);}
}

export const Prefs = {
  DEFAULT_TIMEZONES,
  saveAuth,
  getAuth,
  clearAuth,
  getSelectedTimezones,
  setSelectedTimezones,
  getSyncUid,
  getSyncCursor,
  setSyncCursor,
  getLastFullSyncAt,
  setLastFullSyncAt,
  getLastSyncAt,
  setLastSyncAt,
  getPowDifficulty,
  setPowDifficulty,
  isIndexMissing,
  setIndexMissing,
  resetSync,
};
