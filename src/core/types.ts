/**
 * Các kiểu dữ liệu dùng chung — giữ tương ứng 1-1 với các data class Kotlin gốc
 * (Record.kt, Prefs.kt, FirebaseClient.kt, RecordManager.kt) để dễ đối chiếu.
 */

/** Kết quả gọi API Firebase — tương đương sealed class ApiResult ở bản Kotlin. */
export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; message: string; indexMissing?: boolean };

export const ok = <T>(data: T): ApiResult<T> => ({ ok: true, data });

export const fail = <T = never>(
  message: string,
  indexMissing = false,
): ApiResult<T> => ({ ok: false, message, indexMissing });

/** Dữ liệu đăng nhập Firebase — tương đương AuthData (Prefs.kt). */
export interface AuthData {
  idToken: string;
  refreshToken: string;
  uid: string;
  email: string;
  displayName: string;
  expiresAt: number;
}

/**
 * Bản ghi đầy đủ (đồng bộ với JSON trên Firebase) — tương đương Record (Record.kt).
 * key = md5(nội dung), không phụ thuộc thời gian.
 *
 * Đặt tên AppRecord (không phải Record) để tránh trùng kiểu Record<K,V> có sẵn của TypeScript.
 */
export interface AppRecord {
  key: string;
  original: string;
  /** sha256(nội dung) — trường `sha` trong JSON gốc. */
  sha: string;
  /** sha512(nội dung) — trường `sha512`. */
  sha512: string;
  source: string;
  device: string;
  androidVersion: string;
  times: Record<string, string>;
  savedAt: number;
  timeSha256: string;
  sealSha256: string;
  sealSha512: string;
  /**
   * Các trường lạ từ client khác -> giữ nguyên để không mất dữ liệu.
   * Lưu dưới dạng object JSON (tương đương chuỗi JSON của `extra` trong Kotlin).
   */
  extra?: Record<string, unknown> | null;
}

/** Alias tên gốc cho dễ đối chiếu code Kotlin. */
export type RecordData = AppRecord;

/** Dòng hiển thị trong danh sách (nhẹ hơn Record) — tương đương RecordRow. */
export interface RecordRow {
  key: string;
  original: string;
  source: string;
  device: string;
  timesText: string;
  savedAt: number;
  /** true = seal hợp lệ, false = bị sửa, null = bản ghi cũ chưa có seal. */
  seal: boolean | null;
}

/** Một lựa chọn múi giờ — tương đương TimezoneOption (FirebaseClient.kt). */
export interface TimezoneOption {
  code: string;
  label: string;
  zoneId: string;
}

/** Kết quả lưu 1 bản ghi — tương đương sealed class SaveOutcome (RecordManager.kt). */
export type SaveOutcome =
  | { kind: 'success' }
  | { kind: 'notLoggedIn' }
  | { kind: 'duplicate' }
  | { kind: 'error'; message: string };

/** Kết quả khôi phục hàng loạt — tương đương ImportResult. */
export interface ImportResult {
  imported: number;
  skipped: number;
  error: string | null;
}

/** Số liệu đồng bộ — tương đương SyncManager.Stats. */
export interface SyncStats {
  added: number;
  removed: number;
  total: number;
  mode: string;
}

/** Con trỏ trang danh sách (keyset trên saved_at, k) — tương đương RecordDb.PageCursor. */
export interface PageCursor {
  savedAt: number;
  key: string;
}
