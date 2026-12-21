/**
 * Dịch vụ xác thực — ghép FirebaseClient.getValidAuth với Prefs lưu trữ cục bộ.
 * Bản Kotlin truyền Context vào getValidAuth; bản RN dùng module Prefs trực tiếp.
 */
import type { ApiResult, AuthData } from '../core/types';
import * as Prefs from '../storage/prefs';
import * as Firebase from '../network/firebaseClient';

export function getValidAuth(): Promise<AuthData | null> {
  return Firebase.getValidAuth(Prefs.getAuth, Prefs.saveAuth, Prefs.clearAuth);
}

export async function signIn(
  email: string,
  password: string,
): Promise<ApiResult<AuthData>> {
  const res = await Firebase.signIn(email, password);
  if (res.ok) {await Prefs.saveAuth(res.data);}
  return res;
}

export async function logout(): Promise<void> {
  await Prefs.clearAuth();
}

export const AuthService = {
  getValidAuth,
  signIn,
  logout,
};
