/**
 * Màn hình đăng nhập — tương đương ScrollView authContainer trong activity_main.xml
 * + setupAuthUI() / checkLoginState() trong MainActivity.kt.
 */
import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { colors, radius, spacing, textStyles } from '../theme/theme';
import { BrandMark } from '../components/BrandMark';
import { Input } from '../components/Input';
import { ActionButton } from '../components/ActionButton';
import { signIn } from '../../services/authService';
import type { AuthData } from '../../core/types';

interface Props {
  onLoggedIn: (auth: AuthData) => void;
}

export function AuthScreen({ onLoggedIn }: Props) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    const e = email.trim();
    // Keep password bytes as entered: leading/trailing spaces can be valid credentials.
    const p = password;
    setError('');
    if (e.length === 0 || p.length === 0) {
      setError('Vui lòng nhập email và mật khẩu.');
      return;
    }
    setBusy(true);
    try {
      const result = await signIn(e, p);
      if (result.ok) {onLoggedIn(result.data);}
      else {setError(result.message);}
    } catch {
      setError('Đăng nhập thất bại. Vui lòng thử lại.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <View style={styles.brandRow}>
          <BrandMark size={56} fontSize={30} />
          <View style={styles.brandText}>
            <Text style={textStyles.brandTitle}>HỒ SƠ Y ĐỨC</Text>
            <Text style={textStyles.brandSub}>Không gian lưu trữ an toàn</Text>
          </View>
        </View>

        <Text style={textStyles.welcome}>Chào mừng trở lại</Text>
        <Text style={textStyles.welcomeSub}>
          Đăng nhập bằng tài khoản được cấp để truy cập hồ sơ của bạn.
        </Text>

        <View style={styles.card}>
          <View style={styles.cardInner}>
            <Text style={styles.label}>Email</Text>
            <Input
              value={email}
              onChangeText={setEmail}
              placeholder="name@example.com"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              style={styles.input}
            />

            <Text style={styles.label}>Mật khẩu</Text>
            <Input
              value={password}
              onChangeText={setPassword}
              placeholder="Nhập mật khẩu"
              secureTextEntry
              style={styles.inputLast}
            />

            <ActionButton title="Đăng nhập" onPress={submit} disabled={busy} height={54} fontSize={16} />
            {error.length > 0 ? <Text style={textStyles.error}>{error}</Text> : null}
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  container: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: spacing.page,
    backgroundColor: colors.background,
  },
  brandRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 28 },
  brandText: { marginLeft: 16 },
  card: {
    backgroundColor: colors.white,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.surfaceStroke,
    elevation: 2,
  },
  cardInner: { padding: spacing.card },
  label: { ...textStyles.label, marginBottom: 7 },
  input: { height: 54, marginBottom: 16 },
  inputLast: { height: 54, marginBottom: 20 },
});
