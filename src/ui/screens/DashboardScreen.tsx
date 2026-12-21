/**
 * Dashboard — chuyển thể từ setupDashboardUI() + các luồng trong MainActivity.kt.
 *
 * Gồm: header (brand + user + Thoát), thẻ KHO HỒ SƠ (count + Đồng bộ), ô nhập + Lưu,
 * tìm kiếm (debounce 250ms), hàng nút (Múi giờ / Xuất backup / Khôi phục), FlatList phân trang.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { AuthData, RecordRow, PageCursor } from '../../core/types';
import { Prefs } from '../../storage/prefs';
import { getRecordDb } from '../../storage/recordDb';
import { SyncManager } from '../../services/syncManager';
import { getValidAuth } from '../../services/authService';
import { RecordManager } from '../../services/recordManager';
import { BackupService } from '../../storage/backupService';
import * as Firebase from '../../network/firebaseClient';
import { SUPPORTED_TIMEZONES } from '../../config/timezones';
import { colors, radius, spacing } from '../theme/theme';
import { BrandMark } from '../components/BrandMark';
import { Input } from '../components/Input';
import { ActionButton } from '../components/ActionButton';
import { RecordItem } from '../components/RecordItem';
import {
  ConfirmDialog,
  PasswordDialog,
  PowDifficultyDialog,
  TimezoneDialog,
} from '../components/Dialogs';

const PAGE = 100;
const SEARCH_DEBOUNCE_MS = 250;

interface Props {
  auth: AuthData;
  onLogout: () => void;
}

const toast = (msg: string) => Alert.alert('Hồ Sơ Y Đức', msg);

export function DashboardScreen({ auth, onLogout }: Props) {
  const insets = useSafeAreaInsets();
  const listRef = useRef<FlatList<RecordRow>>(null);

  const [userInfo, setUserInfo] = useState(`${auth.displayName}\n${auth.email}`);
  const [rows, setRows] = useState<RecordRow[]>([]);
  const [query, setQuery] = useState('');
  const [total, setTotal] = useState(0);
  const [matching, setMatching] = useState(-1);
  const [cursor, setCursor] = useState<PageCursor | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [statusExtra, setStatusExtra] = useState('');
  const [manualText, setManualText] = useState('');
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [busy, setBusy] = useState(false);

  const generationRef = useRef(0);
  const queryRef = useRef('');
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // dialogs
  const [tzVisible, setTzVisible] = useState(false);
  const [tzSelected, setTzSelected] = useState<string[]>(Prefs.DEFAULT_TIMEZONES);
  const [exportPwdVisible, setExportPwdVisible] = useState(false);
  const [importPwdVisible, setImportPwdVisible] = useState(false);
  const [pendingImportPath, setPendingImportPath] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<RecordRow | null>(null);
  const [powVisible, setPowVisible] = useState(false);
  const [powDifficulty, setPowDifficulty] = useState(0);

  useEffect(() => {
    (async () => {
      try {
        const zones = await Prefs.getSelectedTimezones();
        // Lọc bỏ code cũ không còn trong danh sách (ví dụ "US" → "US_NY") như bản Kotlin.
        const valid = zones.filter(c => SUPPORTED_TIMEZONES.some(t => t.code === c));
        setTzSelected(valid.length > 0 ? valid : Prefs.DEFAULT_TIMEZONES);
        setPowDifficulty(await Prefs.getPowDifficulty());
      } catch {
        // ignore
      }
    })();
  }, []);

  // ---------- Danh sách: đọc từ cache cục bộ, phân trang keyset ----------

  const reload = useCallback(async (toTop: boolean = false) => {
    const gen = ++generationRef.current;
    const q = queryRef.current;
    const db = getRecordDb();
    try {
      const [pageRows, cnt, match] = await Promise.all([
        db.page(q, null, PAGE),
        db.count(),
        q.trim().length === 0 ? Promise.resolve(-1) : db.countMatching(q),
      ]);
      if (gen !== generationRef.current) {return;}
      setRows(pageRows);
      setTotal(cnt);
      setMatching(match);
      const last = pageRows.length > 0 ? pageRows[pageRows.length - 1] : null;
      setCursor(last ? { savedAt: last.savedAt, key: last.key } : null);
      setHasMore(pageRows.length === PAGE);
      if (toTop) {listRef.current?.scrollToOffset({ offset: 0, animated: false });}
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    reload(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadMore = useCallback(async () => {
    if (loadingMore || !hasMore || !cursor) {return;}
    setLoadingMore(true);
    const gen = generationRef.current;
    const q = queryRef.current;
    try {
      const more = await getRecordDb().page(q, cursor, PAGE);
      if (gen !== generationRef.current) {
        setLoadingMore(false);
        return;
      }
      setRows(prev => [...prev, ...more]);
      const last = more.length > 0 ? more[more.length - 1] : null;
      if (last) {setCursor({ savedAt: last.savedAt, key: last.key });}
      setHasMore(more.length === PAGE);
    } catch {
      // ignore
    } finally {
      setLoadingMore(false);
    }
  }, [cursor, hasMore, loadingMore]);

  const countText = useMemo(() => {
    const base = matching >= 0 ? `Khớp: ${matching} · Tổng bản ghi: ${total}` : `Tổng bản ghi: ${total}`;
    return base + statusExtra;
  }, [matching, total, statusExtra]);

  const setStatus = useCallback((msg: string) => {
    setStatusExtra(msg.length === 0 ? '' : ` · ${msg}`);
  }, []);

  // ---------- Tìm kiếm (debounce 250ms) ----------

  const onSearchChange = useCallback(
    (text: string) => {
      setQuery(text);
      queryRef.current = text;
      if (searchTimerRef.current) {clearTimeout(searchTimerRef.current);}
      searchTimerRef.current = setTimeout(() => {
        reload(true);
      }, SEARCH_DEBOUNCE_MS);
    },
    [reload],
  );

  // ---------- Đồng bộ nền ----------

  const startSync = useCallback(
    async (full: boolean) => {
      if (syncing) {
        if (full) {toast('Đang đồng bộ…');}
        return;
      }
      setSyncing(true);
      try {
        const a = await getValidAuth();
        if (!a) {
          setStatus('không thể xác thực');
          toast('Không thể đồng bộ: kiểm tra kết nối hoặc đăng nhập lại.');
          return;
        }
        setStatus('đang đồng bộ…');
        const res = await SyncManager.sync(a, full, n => {
          setStatus(`đã tải ${n}`);
          if (rows.length < PAGE) {reload();}
        });
        setStatus('');
        if (res.ok) {
          await reload(false);
          if (full) {toast(`Đồng bộ xong: +${res.data.added}, -${res.data.removed}`);}
        } else {
          setStatus('đồng bộ lỗi');
          toast(`Đồng bộ lỗi: ${res.message}`);
        }
      } finally {
        setSyncing(false);
      }
    },
    [syncing, rows.length, reload, setStatus],
  );

  // Đồng bộ ngay sau khi mở dashboard (như showDashboard gọi startSync(full=false)).
  useEffect(() => {
    startSync(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- Lưu thủ công ----------

  const onManualSave = async () => {
    const text = manualText.trim();
    if (text.length === 0) {return;}
    setSaving(true);
    try {
      const outcome = await RecordManager.saveText(text, 'manual');
      if (outcome.kind === 'success') {
        setManualText('');
        await reload(true);
      } else if (outcome.kind === 'duplicate') {
        toast('Trùng lặp >68% với bản ghi đã có.');
      } else if (outcome.kind === 'notLoggedIn') {
        toast('Chưa đăng nhập.');
      } else {
        toast(`Lỗi: ${outcome.message}`);
      }
    } finally {
      setSaving(false);
    }
  };

  // ---------- Xoá ----------

  const doDelete = async (row: RecordRow) => {
    try {
      const a = await getValidAuth();
      if (!a) {return;}
      if (await Firebase.deleteRecord(a, row.key)) {
        await getRecordDb().delete(row.key);
        setRows(prev => prev.filter(r => r.key !== row.key));
        setTotal(t => Math.max(0, t - 1));
        setMatching(m => (m > 0 ? m - 1 : m));
      } else {
        toast('Xoá thất bại (kiểm tra kết nối mạng).');
      }
    } catch {
      toast('Xoá thất bại (kiểm tra kết nối mạng).');
    }
  };

  // ---------- Múi giờ ----------

  const saveTimezones = async (codes: string[]) => {
    setTzSelected(codes);
    await Prefs.setSelectedTimezones(codes);
    toast(`Đã lưu ${codes.length} múi giờ.`);
  };

  const resetTimezones = async () => {
    setTzSelected(Prefs.DEFAULT_TIMEZONES);
    await Prefs.setSelectedTimezones(Prefs.DEFAULT_TIMEZONES);
    toast('Đã đặt lại múi giờ mặc định.');
  };

  // ---------- Backup / Khôi phục ----------

  const startExport = async (password: string) => {
    if (password.trim().length === 0) {
      toast('Vui lòng nhập mật khẩu.');
      return;
    }
    if (busy) {
      toast('Đang xử lý, vui lòng đợi.');
      return;
    }
    setBusy(true);
    setStatus('đang xuất backup…');
    try {
      const result = await BackupService.exportBackup(password);
      setStatus('');
      if (result === -1) {toast('Chưa có dữ liệu để xuất.');}
      else if (result === -2) {toast('Lỗi ghi file backup.');}
      else {toast(`Đã lưu file backup (${result} bản ghi).`);}
    } finally {
      setBusy(false);
    }
  };

  const startImportPick = async () => {
    try {
      const path = await BackupService.pickBackupFile();
      if (!path) {return;}
      setPendingImportPath(path);
      setImportPwdVisible(true);
    } catch {
      toast('Không mở được tệp backup.');
    }
  };

  const startImport = async (password: string) => {
    const path = pendingImportPath;
    if (!path) {return;}
    if (busy) {
      toast('Đang xử lý, vui lòng đợi.');
      return;
    }
    setBusy(true);
    try {
      const res = await BackupService.importBackup(path, password, msg => setStatus(msg));
      setStatus('');
      if (res.badPassword) {
        toast('Lỗi giải mã: sai mật khẩu hoặc sai định dạng tệp.');
        return;
      }
      if (res.error) {toast(`Khôi phục dừng giữa chừng: ${res.error} (đã khôi phục ${res.imported} bản ghi)`);}
      else {toast(`Khôi phục ${res.imported} bản ghi` + (res.skipped > 0 ? `, bỏ qua ${res.skipped}` : ''));}
      await reload(false);
    } finally {
      setBusy(false);
    }
  };

  // ---------- Đăng xuất ----------

  const onPressLogout = async () => {
    try {
      await getRecordDb().clear();
      await Prefs.resetSync(null);
    } catch {
      // ignore
    }
    onLogout();
  };

  // ---------- Render ----------

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View style={[styles.screen, { paddingTop: Math.max(insets.top, 8) }]}>
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerRow}>
            <BrandMark size={40} fontSize={22} />
            <View style={styles.headerText}>
              <Text style={styles.headerTitle}>Hồ Sơ Y Đức</Text>
              <Text style={styles.userInfo} numberOfLines={2} onPress={() => setUserInfo(userInfo)}>
                {userInfo}
              </Text>
            </View>
            <ActionButton
              title="Thoát"
              variant="outlined"
              onPress={onPressLogout}
              height={40}
              fontSize={12}
              style={styles.logoutBtn}
            />
          </View>

          {/* KHO HỒ SƠ */}
          <View style={styles.vaultCard}>
            <View style={styles.vaultInner}>
              <View style={styles.vaultText}>
                <Text style={styles.vaultLabel}>KHO HỒ SƠ</Text>
                <Text style={styles.vaultCount} numberOfLines={2}>
                  {countText}
                </Text>
              </View>
              <ActionButton
                title="↻  Đồng bộ"
                variant="white"
                onPress={() => startSync(true)}
                height={42}
                fontSize={12}
              />
            </View>
          </View>

          {/* Ô nhập + Lưu */}
          <View style={styles.inputCard}>
            <View style={styles.inputCardInner}>
              <Input
                value={manualText}
                onChangeText={setManualText}
                placeholder="Ghi chú hoặc nội dung cần lưu..."
                multiline
                numberOfLines={4}
                maxLength={4000}
                style={styles.manualInput}
              />
              <View style={styles.saveRow}>
                <Text style={styles.saveHint}>Lưu vào hồ sơ cá nhân</Text>
                <ActionButton
                  title="＋  Lưu hồ sơ"
                  onPress={onManualSave}
                  disabled={saving}
                  height={44}
                  fontSize={13}
                />
              </View>
            </View>
          </View>

          {/* Tìm kiếm */}
          <View style={styles.searchBox}>
            <Text style={styles.searchIcon}>🔍</Text>
            <TextInput
              value={query}
              onChangeText={onSearchChange}
              placeholder="Tìm trong hồ sơ..."
              placeholderTextColor={colors.gray}
              style={styles.searchInput}
              autoCorrect={false}
              autoCapitalize="none"
            />
          </View>

          {/* Hàng nút */}
          <View style={styles.toolRow}>
            <ActionButton
              title="⏱  Múi giờ"
              variant="outlined"
              onPress={() => setTzVisible(true)}
              style={styles.toolBtn}
              height={42}
              fontSize={11}
            />
            <ActionButton
              title="Xuất backup"
              variant="outlined"
              onPress={() => setExportPwdVisible(true)}
              style={styles.toolBtn}
              height={42}
              fontSize={11}
            />
            <ActionButton
              title="Khôi phục"
              variant="outlined"
              onPress={startImportPick}
              style={styles.toolBtn}
              height={42}
              fontSize={11}
            />
          </View>
          <TouchableOpacity onPress={() => setPowVisible(true)} style={styles.powRow}>
            <Text style={styles.powText}>{`Độ khó PoW: ${powDifficulty} số 0`}</Text>
          </TouchableOpacity>
        </View>

        {/* Danh sách */}
        <FlatList
          ref={listRef}
          data={rows}
          keyExtractor={it => it.key}
          renderItem={({ item }) => (
            <RecordItem row={item} onDelete={r => setConfirmDelete(r)} />
          )}
          contentContainerStyle={styles.listContent}
          onEndReachedThreshold={0.2}
          onEndReached={loadMore}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            <Text style={styles.empty}>
              {'Chưa có hồ sơ nào.\nThêm nội dung đầu tiên ở phía trên.'}
            </Text>
          }
        />
      </View>

      {/* Dialogs */}
      <TimezoneDialog
        visible={tzVisible}
        onClose={() => setTzVisible(false)}
        selected={tzSelected}
        onSave={saveTimezones}
        onReset={resetTimezones}
      />
      <PasswordDialog
        visible={exportPwdVisible}
        onClose={() => setExportPwdVisible(false)}
        title="Mã hoá xuất tệp backup"
        hint="Mật khẩu mã hoá AES"
        confirmTitle="Tiếp tục"
        onSubmit={startExport}
      />
      <PasswordDialog
        visible={importPwdVisible}
        onClose={() => setImportPwdVisible(false)}
        title="Giải mã dữ liệu khôi phục"
        hint="Mật khẩu giải mã"
        confirmTitle="Khôi phục"
        onSubmit={startImport}
      />
      <ConfirmDialog
        visible={confirmDelete !== null}
        onClose={() => setConfirmDelete(null)}
        title="Xoá bản ghi?"
        message={(confirmDelete?.original ?? '').slice(0, 80)}
        confirmTitle="Xoá"
        onConfirm={() => {
          if (confirmDelete) {doDelete(confirmDelete);}
        }}
      />
      <PowDifficultyDialog
        visible={powVisible}
        onClose={() => setPowVisible(false)}
        value={powDifficulty}
        onSave={async v => {
          setPowDifficulty(v);
          await Prefs.setPowDifficulty(v);
          toast(`Đã lưu độ khó PoW = ${v}.`);
        }}
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  screen: { flex: 1, backgroundColor: colors.background },
  header: {
    paddingHorizontal: spacing.screenHorizontal,
    paddingBottom: 8,
    backgroundColor: colors.background,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 14 },
  headerText: { flex: 1, marginLeft: 10 },
  headerTitle: { fontSize: 18, fontWeight: '700', color: colors.ink },
  userInfo: { fontSize: 12, color: colors.gray },
  logoutBtn: { paddingHorizontal: 12 },
  vaultCard: {
    backgroundColor: colors.primary,
    borderRadius: radius.cardInner,
    marginBottom: 12,
  },
  vaultInner: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 18,
    paddingRight: 12,
    paddingVertical: 14,
  },
  vaultText: { flex: 1 },
  vaultLabel: { fontSize: 11, fontWeight: '700', color: colors.mint },
  vaultCount: { fontSize: 17, fontWeight: '700', color: colors.white, marginTop: 4 },
  inputCard: {
    backgroundColor: colors.white,
    borderRadius: radius.cardInner,
    borderWidth: 1,
    borderColor: colors.surfaceStroke,
    marginBottom: 10,
  },
  inputCardInner: { padding: 12 },
  manualInput: { height: 82, padding: 12 },
  saveRow: { flexDirection: 'row', alignItems: 'center', marginTop: 10 },
  saveHint: { flex: 1, fontSize: 12, color: colors.gray },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    backgroundColor: colors.background,
    borderWidth: 1,
    borderColor: colors.surfaceStroke,
    borderRadius: radius.input,
    paddingHorizontal: 12,
    marginBottom: 10,
  },
  searchIcon: { fontSize: 14, marginRight: 8, color: colors.gray },
  searchInput: { flex: 1, fontSize: 14, color: colors.ink, paddingVertical: 0 },
  toolRow: { flexDirection: 'row', gap: 6 },
  toolBtn: { flex: 1, paddingHorizontal: 4 },
  powRow: { paddingVertical: 6, alignItems: 'flex-end' },
  powText: { fontSize: 11, color: colors.gray },
  listContent: {
    paddingHorizontal: spacing.listHorizontal,
    paddingTop: spacing.listTop,
    paddingBottom: spacing.listBottom,
    flexGrow: 1,
  },
  empty: {
    textAlign: 'center',
    color: colors.gray,
    fontSize: 14,
    lineHeight: 22,
    padding: 28,
    marginTop: 40,
  },
});
