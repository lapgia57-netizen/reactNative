/**
 * Client Firebase (Auth + Realtime Database) — chuyển thể từ FirebaseClient.kt.
 *
 * Bản Kotlin dùng HttpURLConnection + org.json trên Dispatchers.IO.
 * React Native dùng fetch (XHR) bất đồng bộ + JSON có sẵn, giữ nguyên:
 *  - URL, tham số truy vấn, thứ tự khoá JSON
 *  - timeout (15s kết nối / 60s đọc -> AbortController)
 *  - xử lý lỗi mạng trả về Failure("Lỗi kết nối mạng") thay vì crash
 *  - indexMissing khi Firebase báo "Index not defined"
 */
import { FirebaseConfig } from '../config/firebaseConfig';
import type { ApiResult, AppRecord, AuthData } from '../core/types';
import { fail, ok } from '../core/types';
import { recordFromJson, recordToJson, type RecordWithPow } from '../data/record';

const NETWORK_ERROR = 'Lỗi kết nối mạng';
const CONNECT_TIMEOUT_MS = 15_000;
const READ_TIMEOUT_MS = 60_000;

interface HttpResp {
  code: number;
  body: string;
}

function enc(s: string): string {
  return encodeURIComponent(s);
}

/** Bọc fetch có timeout; lỗi mạng trả code -1 giống bản Kotlin. */
async function request(
  method: string,
  urlStr: string,
  body: string | null = null,
  contentType: string = 'application/json',
): Promise<HttpResp> {
  const controller = new AbortController();
  // Tổng thời gian tối đa: kết nối + đọc (tương đương connectTimeout + readTimeout của Kotlin).
  const timer = setTimeout(
    () => controller.abort(),
    CONNECT_TIMEOUT_MS + READ_TIMEOUT_MS,
  );
  try {
    const res = await fetch(urlStr, {
      method,
      headers: body !== null ? { 'Content-Type': contentType } : undefined,
      body: body !== null ? body : undefined,
      signal: controller.signal,
    });
    const text = await res.text();
    return { code: res.status, body: text };
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'network';
    return { code: -1, body: msg };
  } finally {
    clearTimeout(timer);
  }
}

function parseObj(text: string): Record<string, unknown> | null {
  try {
    const o = JSON.parse(text);
    if (o && typeof o === 'object' && !Array.isArray(o)) {
      return o as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

function errorMessage(r: HttpResp, fallback: string): string {
  if (r.code === -1) {return NETWORK_ERROR;}
  const o = parseObj(r.body);
  if (!o) {return fallback;}
  const e = o.error;
  if (e && typeof e === 'object') {
    const m = (e as Record<string, unknown>).message;
    return typeof m === 'string' ? m : fallback;
  }
  if (typeof e === 'string') {return e;}
  return fallback;
}

// ---------- Xác thực ----------

function parseAuth(res: Record<string, unknown>): AuthData {
  const expiresInRaw = res.expiresIn;
  const expiresIn =
    typeof expiresInRaw === 'string' || typeof expiresInRaw === 'number'
      ? Number(expiresInRaw) || 3600
      : 3600;
  const email = String(res.email ?? '');
  const displayName = String(res.displayName ?? email.split('@')[0] ?? '');
  return {
    idToken: String(res.idToken ?? ''),
    refreshToken: String(res.refreshToken ?? ''),
    uid: String(res.localId ?? ''),
    email,
    displayName,
    expiresAt: Date.now() + expiresIn * 1000,
  };
}

function hasAuthTokens(res: AuthData): boolean {
  return res.idToken.length > 0 && res.refreshToken.length > 0 && res.uid.length > 0;
}

export async function signIn(
  email: string,
  password: string,
): Promise<ApiResult<AuthData>> {
  const body = JSON.stringify({
    email,
    password,
    returnSecureToken: true,
  });
  const r = await request(
    'POST',
    `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${FirebaseConfig.API_KEY}`,
    body,
  );
  const res = parseObj(r.body);
  if (res === null || 'error' in res) {
    return fail(errorMessage(r, 'Đăng nhập thất bại'));
  }
  const auth = parseAuth(res);
  return hasAuthTokens(auth) ? ok(auth) : fail('Phản hồi đăng nhập không hợp lệ');
}

async function refreshToken(refreshTokenValue: string): Promise<ApiResult<AuthData>> {
  const body = `grant_type=refresh_token&refresh_token=${enc(refreshTokenValue)}`;
  const r = await request(
    'POST',
    `https://securetoken.googleapis.com/v1/token?key=${FirebaseConfig.API_KEY}`,
    body,
    'application/x-www-form-urlencoded',
  );
  if (r.code === -1) {return fail(NETWORK_ERROR);}
  const res = parseObj(r.body);
  if (res === null || 'error' in res) {
    return fail('Phiên đăng nhập hết hạn');
  }
  const expiresIn = Number(res.expires_in ?? 3600) || 3600;
  const auth: AuthData = {
    idToken: String(res.id_token ?? ''),
    refreshToken: String(res.refresh_token ?? ''),
    uid: String(res.user_id ?? ''),
    email: '',
    displayName: '',
    expiresAt: Date.now() + expiresIn * 1000,
  };
  return hasAuthTokens(auth) ? ok(auth) : fail('Phiên đăng nhập hết hạn');
}

/**
 * Trả về AuthData còn hiệu lực (tự làm mới token nếu sắp hết hạn), hoặc null nếu chưa đăng nhập.
 * Mất mạng KHÔNG xoá phiên đăng nhập (bản cũ bị đăng xuất oan khi offline).
 */
export async function getValidAuth(
  getStored: () => Promise<AuthData | null>,
  saveStored: (a: AuthData) => Promise<void>,
  clearStored: () => Promise<void>,
): Promise<AuthData | null> {
  const stored = await getStored();
  if (!stored) {return null;}
  if (Date.now() < stored.expiresAt - 60_000) {return stored;}

  const r = await refreshToken(stored.refreshToken);
  if (r.ok) {
    const merged: AuthData = {
      ...r.data,
      email: stored.email,
      displayName: stored.displayName,
    };
    await saveStored(merged);
    return merged;
  }
  if (r.message !== NETWORK_ERROR) {
    await clearStored();
  }
  return null;
}

// ---------- Realtime Database ----------

function base(auth: AuthData): string {
  return `${FirebaseConfig.DATABASE_URL}/users/${auth.uid}/data`;
}

function authQ(auth: AuthData): string {
  return `auth=${enc(auth.idToken)}`;
}

function q(s: string): string {
  return enc(`"${s}"`);
}

function parseRecords(r: HttpResp): ApiResult<RecordWithPow[]> {
  if (r.code < 200 || r.code > 299) {
    const msg = errorMessage(r, 'Lỗi đọc dữ liệu');
    return fail(
      msg,
      msg.toLowerCase().includes('index not defined'),
    );
  }
  if (r.body.trim() === '' || r.body === 'null') {
    return ok([]);
  }
  try {
    const o = JSON.parse(r.body) as Record<string, unknown>;
    if (!o || typeof o !== 'object') {return ok([]);}
    const out: RecordWithPow[] = [];
    for (const k of Object.keys(o)) {
      const v = o[k];
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        out.push(recordFromJson(k, v as Record<string, unknown>));
      }
    }
    out.sort((a, b) => (a.savedAt !== b.savedAt ? a.savedAt - b.savedAt : a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    return ok(out);
  } catch {
    return fail('Lỗi đọc dữ liệu');
  }
}

/**
 * Đọc một đoạn bản ghi theo khoá (orderBy="$key" là chỉ mục có sẵn, không cần cấu hình rules).
 * startAt/endAt đều bao gồm biên. Dùng để tải song song theo "phân vùng" và phân trang.
 */
export async function fetchKeyRange(
  auth: AuthData,
  startAt: string | null,
  endAt: string | null,
  limit: number,
): Promise<ApiResult<RecordWithPow[]>> {
  let sb =
    `${base(auth)}.json?${authQ(auth)}&orderBy=${enc('"$key"')}&limitToFirst=${limit}`;
  if (startAt !== null) {sb += `&startAt=${q(startAt)}`;}
  if (endAt !== null) {sb += `&endAt=${q(endAt)}`;}
  return parseRecords(await request('GET', sb));
}

/**
 * Chỉ lấy bản ghi mới (savedAt >= from). Cần ".indexOn": ["savedAt"] trong rules;
 * nếu chưa có, trả Failure(indexMissing=true) để SyncManager tự chuyển sang cách đối chiếu khoá.
 */
export async function fetchSince(
  auth: AuthData,
  from: number,
  limit: number,
): Promise<ApiResult<RecordWithPow[]>> {
  const url = `${base(auth)}.json?${authQ(auth)}&orderBy=${enc('"savedAt"')}&startAt=${from}&limitToFirst=${limit}`;
  return parseRecords(await request('GET', url));
}

/** Chỉ danh sách khoá (xấp xỉ 1,75 MB cho 50k bản ghi, tùy kích thước khóa). */
export async function shallowKeys(auth: AuthData): Promise<ApiResult<Set<string>>> {
  const r = await request('GET', `${base(auth)}.json?${authQ(auth)}&shallow=true`);
  if (r.code < 200 || r.code > 299) {
    return fail(errorMessage(r, 'Lỗi đọc dữ liệu'));
  }
  if (r.body.trim() === '' || r.body === 'null') {return ok(new Set<string>());}
  try {
    const o = JSON.parse(r.body) as Record<string, unknown>;
    const s = new Set<string>();
    for (const k of Object.keys(o)) {s.add(k);}
    return ok(s);
  } catch {
    return fail('Lỗi đọc dữ liệu');
  }
}

export async function fetchOne(
  auth: AuthData,
  key: string,
): Promise<ApiResult<RecordWithPow | null>> {
  const r = await request('GET', `${base(auth)}/${enc(key)}.json?${authQ(auth)}`);
  if (r.code < 200 || r.code > 299) {
    return fail(errorMessage(r, 'Lỗi đọc dữ liệu'));
  }
  if (r.body.trim() === '' || r.body === 'null') {return ok(null);}
  const o = parseObj(r.body);
  if (!o) {return fail('Lỗi đọc dữ liệu');}
  return ok(recordFromJson(key, o));
}

export async function writeRecord(
  auth: AuthData,
  key: string,
  payload: Record<string, unknown>,
): Promise<ApiResult<void>> {
  const r = await request(
    'PUT',
    `${base(auth)}/${enc(key)}.json?${authQ(auth)}`,
    JSON.stringify(payload),
  );
  if (r.code >= 200 && r.code <= 299) {return ok(undefined);}
  return fail(errorMessage(r, 'Lỗi ghi dữ liệu'));
}

/** Ghi nhiều bản ghi trong 1 request (PATCH qua method-override) -> khôi phục 50k bản khoảng 167 request. */
export async function writeRecordsBatch(
  auth: AuthData,
  records: RecordWithPow[],
): Promise<ApiResult<void>> {
  if (records.length === 0) {return ok(undefined);}
  const o: Record<string, unknown> = {};
  for (const rec of records) {
    o[rec.key] = recordToJson(rec);
  }
  const body = JSON.stringify(o);
  const r = await request(
    'POST',
    `${base(auth)}.json?${authQ(auth)}&x-http-method-override=PATCH`,
    body,
  );
  if (r.code >= 200 && r.code <= 299) {return ok(undefined);}
  return fail(errorMessage(r, 'Lỗi ghi dữ liệu'));
}

export async function deleteRecord(auth: AuthData, key: string): Promise<boolean> {
  const r = await request('DELETE', `${base(auth)}/${enc(key)}.json?${authQ(auth)}`);
  return r.code >= 200 && r.code <= 299;
}

/** Xuất object tiện ích để tương đương FirebaseClient bên Kotlin. */
export const FirebaseClient = {
  signIn,
  getValidAuth,
  fetchKeyRange,
  fetchSince,
  shallowKeys,
  fetchOne,
  writeRecord,
  writeRecordsBatch,
  deleteRecord,
};

export { NETWORK_ERROR };
export type { AppRecord };
