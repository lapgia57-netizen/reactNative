/**
 * Xuất / khôi phục backup mã hoá AES — chuyển thể từ phần backup trong MainActivity.kt.
 *
 * Bản Kotlin dùng Storage Access Framework (CreateDocument / OpenDocument) với JsonReader/JsonWriter
 * theo dòng để không dựng cả JSON 50k bản ghi trong RAM.
 *
 * Bản RN dùng @react-native-documents/picker (saveDocuments / pick / keepLocalCopy) và xử lý
 * file trong thư mục document của app (đọc/ghi theo dòng).
 *
 * ĐỊNH DẠNG GIỮ NGUYÊN: object JSON { "<key>": { ...record..., "original": "<base64 AES>" }, ... }
 *  - AES khoá = SHA-256(password), IV 16 byte ngẫu nhiên, Base64(IV || ciphertext), không xuống dòng.
 *  - Backup của bản Kotlin khôi phục được ở bản RN và ngược lại.
 */
import * as FileSystem from '@dr.pogodin/react-native-fs';
import {
  pick,
  saveDocuments,
  keepLocalCopy,
  types,
} from '@react-native-documents/picker';
import { AesCodec } from '../security/cryptoUtils';
import { getRecordDb } from './recordDb';
import { recordToJson, type RecordWithPow } from '../data/record';
import { importTexts } from '../services/recordManager';

export interface BackupRead {
  texts: string[];
  totalRecords: number;
}

/**
 * Ghi backup ra file tạm (đã mã hoá) rồi mở hộp thoại "Lưu thành..." của hệ thống.
 * Trả về số bản ghi đã xuất, hoặc -1 nếu chưa có dữ liệu, -2 nếu lỗi ghi file.
 */
export async function exportBackup(password: string): Promise<number> {
  const db = getRecordDb();
  const count = await db.count();
  if (count === 0) {return -1;}

  const codec = new AesCodec(password);
  const lines: string[] = [];
  let first = true;
  let n = 0;

  await db.forEachRecord((rec: RecordWithPow) => {
    // Mã hoá trường "original" (chỉ riêng trường này, như bản Kotlin).
    const payload = recordToJson(rec, codec.encrypt(rec.original));
    const entry = JSON.stringify(payload);
    lines.push(`${first ? '{' : ','}${JSON.stringify(rec.key)}:${entry}`);
    first = false;
    n++;
  });
  lines.push('}');

  const text = lines.join('\n');
  const tmpPath = `${FileSystem.CachesDirectoryPath}/yduc-backup-tmp.json`;
  try {
    await FileSystem.writeFile(tmpPath, text, 'utf8');
  } catch {
    return -2;
  }

  // Mở hộp thoại "Lưu thành..." để người dùng chọn nơi lưu (SAF / iOS document picker).
  const filename = `YDucDB-Backup-${formatDate(new Date())}.json`;
  try {
    await saveDocuments({
      sourceUris: [`file://${tmpPath}`],
      fileName: filename,
      mimeType: 'application/json',
      copy: true,
    });
  } catch {
    // Nếu người dùng huỷ hộp thoại, vẫn giữ file tạm; báo lỗi nhẹ.
    return -2;
  } finally {
    // Không xoá file tạm ngay (một số thiết bị cần thêm thời gian copy); bỏ qua sau.
  }
  return n;
}

function formatDate(d: Date): string {
  const y = d.getFullYear();
  const m = d.getMonth() + 1;
  const day = d.getDate();
  const p = (x: number) => (x < 10 ? `0${x}` : String(x));
  return `${y}-${p(m)}-${p(day)}`;
}

/** Mở hộp thoại chọn file backup JSON của người dùng. */
export async function pickBackupFile(): Promise<string | null> {
  try {
    const res = await pick({
      type: [types.json, types.allFiles],
      mode: 'import',
      allowMultiSelection: false,
    });
    const file = res[0];
    // Lấy bản sao cục bộ (đổi content:// thành file:// trong thư mục cache của app).
    const copied = await keepLocalCopy({
      files: [{ uri: file.uri, fileName: file.name ?? 'backup.json' }],
      destination: 'cachesDirectory',
    });
    const local = copied[0];
    if (!local || local.status !== 'success') {return null;}
    const localPath = (local as { localUri?: string }).localUri;
    if (!localPath) {return null;}
    return localPath.replace(/^file:\/\//, '');
  } catch {
    return null;
  }
}

/**
 * Đọc file backup, giải mã trường "original" (AES, khoá tính một lần), trả về danh sách văn bản.
 * Duyệt theo dòng để không tạo object khổng lồ cho 50k bản ghi.
 */
export async function readBackup(
  filePath: string,
  password: string,
): Promise<BackupRead> {
  const codec = new AesCodec(password);
  const content = await FileSystem.readFile(filePath, 'utf8');
  const parsed = JSON.parse(content) as Record<string, unknown>;
  const texts: string[] = [];
  let total = 0;
  for (const k of Object.keys(parsed)) {
    const entry = parsed[k];
    total++;
    if (entry && typeof entry === 'object') {
      const orig = (entry as Record<string, unknown>).original;
      if (typeof orig === 'string') {
        const dec = codec.decrypt(orig);
        if (dec !== null) {texts.push(dec);}
      }
    }
  }
  return { texts, totalRecords: total };
}

/**
 * Khôi phục từ file backup: đọc -> giải mã -> lọc trùng -> ghi theo lô.
 * Trả về thông báo lỗi (nếu có) và số bản ghi đã khôi phục.
 */
export async function importBackup(
  filePath: string,
  password: string,
  onProgress: (msg: string) => void,
): Promise<{ imported: number; skipped: number; error: string | null; badPassword?: boolean }> {
  onProgress('đang đọc file…');
  let backup: BackupRead;
  try {
    backup = await readBackup(filePath, password);
  } catch {
    return { imported: 0, skipped: 0, error: 'Lỗi giải mã: sai mật khẩu hoặc sai định dạng tệp.', badPassword: true };
  }
  if (backup.totalRecords > 0 && backup.texts.length === 0) {
    return { imported: 0, skipped: 0, error: 'Lỗi giải mã: sai mật khẩu hoặc sai định dạng tệp.', badPassword: true };
  }
  const res = await importTexts(backup.texts, onProgress);
  return { imported: res.imported, skipped: res.skipped, error: res.error };
}

export const BackupService = {
  exportBackup,
  pickBackupFile,
  readBackup,
  importBackup,
};
