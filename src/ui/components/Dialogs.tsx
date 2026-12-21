/**
 * Hộp thoại — tương đương AlertDialog của bản Kotlin:
 *  - TimezoneDialog: chọn nhiều múi giờ (setMultiChoiceItems)
 *  - PasswordDialog: nhập mật khẩu backup/khôi phục
 *  - ConfirmDialog: xác nhận xoá
 *  - PowDifficultyDialog: cấu hình "độ khó data" cho PoW SHA-256
 */
import React, { useState } from 'react';
import {
  FlatList,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { colors } from '../theme/theme';
import { SUPPORTED_TIMEZONES } from '../../config/timezones';
import { Input } from './Input';
import { ActionButton } from './ActionButton';

interface BaseModalProps {
  visible: boolean;
  onClose: () => void;
}

// ---------- Múi giờ ----------

interface TimezoneDialogProps extends BaseModalProps {
  selected: string[];
  onSave: (codes: string[]) => void;
  onReset: () => void;
}

export function TimezoneDialog({ visible, onClose, selected, onSave, onReset }: TimezoneDialogProps) {
  const [cur, setCur] = useState<string[]>(selected);
  React.useEffect(() => {
    if (visible) {setCur(selected);}
  }, [visible, selected]);

  const toggle = (code: string) => {
    setCur(prev =>
      prev.includes(code) ? prev.filter(c => c !== code) : [...prev, code],
    );
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.dialog}>
          <Text style={styles.title}>
            {`Chọn múi giờ lưu trữ (${SUPPORTED_TIMEZONES.length} vùng)`}
          </Text>
          <FlatList
            data={SUPPORTED_TIMEZONES}
            keyExtractor={it => it.code}
            style={styles.list}
            renderItem={({ item }) => {
              const checked = cur.includes(item.code);
              return (
                <TouchableOpacity style={styles.row} onPress={() => toggle(item.code)}>
                  <View style={[styles.checkbox, checked && styles.checkboxOn]}>
                    {checked ? <Text style={styles.check}>✓</Text> : null}
                  </View>
                  <Text style={styles.rowText}>{item.label}</Text>
                </TouchableOpacity>
              );
            }}
          />
          <View style={styles.rowButtons}>
            <ActionButton
              title="Chọn mặc định"
              variant="outlined"
              onPress={() => {
                onReset();
                onClose();
              }}
              style={styles.flexBtn}
              fontSize={12}
            />
            <ActionButton
              title="Huỷ"
              variant="outlined"
              onPress={onClose}
              style={styles.flexBtn}
              fontSize={12}
            />
            <ActionButton
              title="Lưu"
              onPress={() => {
                onSave(cur.length === 0 ? ['VN'] : cur);
                onClose();
              }}
              style={styles.flexBtn}
              fontSize={12}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

// ---------- Nhập mật khẩu ----------

interface PasswordDialogProps extends BaseModalProps {
  title: string;
  hint: string;
  confirmTitle: string;
  onSubmit: (password: string) => void;
}

export function PasswordDialog({
  visible,
  onClose,
  title,
  hint,
  confirmTitle,
  onSubmit,
}: PasswordDialogProps) {
  const [pwd, setPwd] = useState('');
  React.useEffect(() => {
    if (visible) {setPwd('');}
  }, [visible]);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.dialog}>
          <Text style={styles.title}>{title}</Text>
          <Input
            placeholder={hint}
            value={pwd}
            onChangeText={setPwd}
            secureTextEntry
            style={styles.pwdInput}
          />
          <View style={styles.rowButtons}>
            <ActionButton title="Huỷ" variant="outlined" onPress={onClose} style={styles.flexBtn} fontSize={12} />
            <ActionButton
              title={confirmTitle}
              onPress={() => {
                onSubmit(pwd);
                onClose();
              }}
              style={styles.flexBtn}
              fontSize={12}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

// ---------- Xác nhận xoá ----------

interface ConfirmDialogProps extends BaseModalProps {
  title: string;
  message: string;
  confirmTitle: string;
  onConfirm: () => void;
}

export function ConfirmDialog({ visible, onClose, title, message, confirmTitle, onConfirm }: ConfirmDialogProps) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.dialog}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.message} numberOfLines={3}>
            {message}
          </Text>
          <View style={styles.rowButtons}>
            <ActionButton title="Huỷ" variant="outlined" onPress={onClose} style={styles.flexBtn} fontSize={12} />
            <ActionButton
              title={confirmTitle}
              onPress={() => {
                onConfirm();
                onClose();
              }}
              style={styles.flexBtn}
              fontSize={12}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

// ---------- Độ khó PoW ----------

interface PowDifficultyDialogProps extends BaseModalProps {
  value: number;
  onSave: (difficulty: number) => void;
}

export function PowDifficultyDialog({ visible, onClose, value, onSave }: PowDifficultyDialogProps) {
  const [text, setText] = useState(String(value));
  React.useEffect(() => {
    if (visible) {setText(String(value));}
  }, [visible, value]);
  const parsed = Math.max(0, Math.min(64, parseInt(text || '0', 10) || 0));
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.dialog}>
          <Text style={styles.title}>Độ khó data (PoW SHA-256)</Text>
          <Text style={styles.message}>
            Số ký tự &quot;0&quot; thêm vào trước nội dung khi băm SHA-256 lần hai + đảo byte. 0–64.
          </Text>
          <Input
            value={text}
            onChangeText={setText}
            keyboardType="number-pad"
            placeholder="0"
            style={styles.pwdInput}
          />
          <View style={styles.rowButtons}>
            <ActionButton title="Huỷ" variant="outlined" onPress={onClose} style={styles.flexBtn} fontSize={12} />
            <ActionButton
              title="Lưu"
              onPress={() => {
                onSave(parsed);
                onClose();
              }}
              style={styles.flexBtn}
              fontSize={12}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  dialog: {
    width: '100%',
    maxWidth: 460,
    backgroundColor: colors.white,
    borderRadius: 18,
    padding: 20,
  },
  title: { fontSize: 17, fontWeight: '700', color: colors.ink, marginBottom: 12 },
  message: { fontSize: 13, color: colors.gray, marginBottom: 12, lineHeight: 19 },
  list: { maxHeight: 380, marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
  checkbox: {
    width: 20,
    height: 20,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: colors.primary,
    marginRight: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxOn: { backgroundColor: colors.primary },
  check: { color: colors.white, fontSize: 12, fontWeight: '700' },
  rowText: { flex: 1, fontSize: 14, color: colors.ink },
  rowButtons: { flexDirection: 'row', gap: 8, marginTop: 4 },
  flexBtn: { flex: 1, paddingHorizontal: 4 },
  pwdInput: { height: 48, marginBottom: 14 },
});
