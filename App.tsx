/**
 * Hồ Sơ Y Đức — bản React Native (chuyển thể từ app Android Kotlin v2.2 + NANG_CAP_V2).
 *
 * Luồng khởi động (tương đương MainActivity.onCreate -> checkLoginState):
 *  - Đã đăng nhập (hoặc còn phiên offline): mở dashboard, hiển thị ngay từ cache SQLite rồi đồng bộ nền.
 *  - Chưa đăng nhập: hiện màn hình đăng nhập.
 *  - Đổi tài khoản: xoá cache cũ và reset mốc đồng bộ.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StatusBar, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type { AuthData } from './src/core/types';
import * as Prefs from './src/storage/prefs';
import { getRecordDb } from './src/storage/recordDb';
import { getValidAuth } from './src/services/authService';
import { loadDeviceInfo } from './src/native/deviceInfo';
import { AuthScreen } from './src/ui/screens/AuthScreen';
import { DashboardScreen } from './src/ui/screens/DashboardScreen';
import { colors } from './src/ui/theme/theme';

function App(): React.JSX.Element {
  const [auth, setAuth] = useState<AuthData | null>(null);
  const [booted, setBooted] = useState(false);

  useEffect(() => {
    (async () => {
      // Nạp thông tin thiết bị (Build.MANUFACTURER/MODEL/RELEASE) trước khi lưu bản ghi.
      try {
        await loadDeviceInfo();
      } catch {
        // bỏ qua: dùng fallback
      }
      // Offline: không làm mới được token nhưng vẫn cho xem dữ liệu đã lưu trong máy.
      let a: AuthData | null = null;
      try {
        a = await getValidAuth();
        if (!a) {a = await Prefs.getAuth();}
      } catch {
        a = await Prefs.getAuth().catch(() => null);
      }
      setAuth(a);
      setBooted(true);
    })();
  }, []);

  const openDashboard = useCallback(async (nextAuth: AuthData) => {
    try {
      if ((await Prefs.getSyncUid()) !== nextAuth.uid) {
        await getRecordDb().clear();
        await Prefs.resetSync(nextAuth.uid);
      }
    } catch {
      // ignore
    }
    setAuth(nextAuth);
  }, []);

  if (!booted) {
    return (
      <SafeAreaProvider>
        <View style={styles.loading}>
          <StatusBar barStyle="dark-content" backgroundColor={colors.background} />
          <ActivityIndicator color={colors.primary} size="large" />
        </View>
      </SafeAreaProvider>
    );
  }

  return (
    <SafeAreaProvider>
      <StatusBar barStyle="dark-content" backgroundColor={colors.background} />
      {auth ? (
        <DashboardScreen auth={auth} onLogout={() => setAuth(null)} />
      ) : (
        <AuthScreen onLoggedIn={openDashboard} />
      )}
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.background,
  },
});

export default App;
