/**
 * Cấu hình Firebase — giữ nguyên như bản Kotlin (FirebaseClient.kt).
 * API key không phải khoá bí mật của Firebase; quyền truy cập do rules kiểm soát theo UID.
 */
export const FirebaseConfig = {
  API_KEY: 'AIzaSyC7HE94M-w9chHikRLxlAKMeYsR_71GBpc',
  DATABASE_URL:
    'https://fbamthucdouong-default-rtdb.asia-southeast1.firebasedatabase.app',
} as const;
