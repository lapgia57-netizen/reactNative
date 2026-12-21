/**
 * Màn hình xử lý văn bản được chọn (menu bôi đen) — chuyển thể từ ProcessTextActivity.kt
 * + activity_process_text.xml.
 *
 * Trên React Native, màn hình này nhận text được truyền qua props (từ native Activity
 * PROCESS_TEXT) hoặc từ tham số khởi động. Cùng luồng: kiểm tra đăng nhập -> Lưu / Huỷ.
 */
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme/theme';
import { ActionButton } from '../components/ActionButton';
import { getValidAuth } from '../../services/authService';
import { RecordManager } from '../../services/recordManager';

interface Props {
  selectedText: string;
  onClose: () => void;
}

export function ProcessTextScreen({ selectedText, onClose }: Props) {
  const [status, setStatus] = useState('');
  const [loggedIn, setLoggedIn] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const auth = await getValidAuth();
        if (!auth) {
          setLoggedIn(false);
          setStatus('Chưa đăng nhập hoặc không có kết nối mạng. Hãy mở app Hồ Sơ Y Đức để kiểm tra.');
        } else {
          setLoggedIn(true);
          setStatus(`Đăng nhập: ${auth.email}`);
        }
      } catch {
        setLoggedIn(false);
        setStatus('Không thể kiểm tra đăng nhập. Hãy mở app Hồ Sơ Y Đức để thử lại.');
      }
    })();
  }, []);

  useEffect(() => {
    if (!success) {return;}
    const t = setTimeout(onClose, 800);
    return () => clearTimeout(t);
  }, [success, onClose]);

  const doSave = async () => {
    setSaving(true);
    setStatus('Đang lưu...');
    try {
      const outcome = await RecordManager.saveText(selectedText, 'process_text');
      if (outcome.kind === 'success') {
        setStatus('✅ Đã lưu thành công.');
        setSuccess(true);
      } else if (outcome.kind === 'duplicate') {
        setStatus('⚠️ Trùng lặp >68% với bản ghi đã có.');
      } else if (outcome.kind === 'notLoggedIn') {
        setStatus('Chưa đăng nhập.');
      } else {
        setStatus(`Lỗi: ${outcome.message}`);
      }
    } catch {
      setStatus('Lỗi: không thể lưu dữ liệu. Vui lòng thử lại.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Lưu vào Hồ Sơ Y Đức</Text>
      <Text style={styles.preview} numberOfLines={4}>
        {selectedText.trim().length === 0 ? '(Không có văn bản được chọn)' : selectedText}
      </Text>
      <Text style={styles.status}>{status}</Text>
      <View style={styles.buttons}>
        <ActionButton title="Huỷ" variant="outlined" onPress={onClose} style={styles.btn} />
        <ActionButton
          title="Lưu"
          onPress={doSave}
          disabled={saving || loggedIn === false}
          style={styles.btn}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
    padding: 20,
  },
  title: { fontSize: 16, fontWeight: '700', color: colors.primary, marginBottom: 8 },
  preview: {
    fontSize: 13,
    backgroundColor: '#F1F5F9',
    padding: 10,
    marginBottom: 12,
    color: colors.ink,
  },
  status: { fontSize: 12, color: colors.gray, marginBottom: 12 },
  buttons: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  btn: { minWidth: 90, paddingHorizontal: 16 },
});
