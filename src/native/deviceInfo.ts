/**
 * Thông tin thiết bị — thay cho android.os.Build trong bản Kotlin
 * (Build.MANUFACTURER, Build.MODEL, Build.VERSION.RELEASE).
 *
 * Hai nguồn dữ liệu:
 *  1) Constants.PlatformConstants (đồng bộ, luôn có trên RN) — đọc tức thì để các hàm
 *     trong luồng lưu (`saveText`) không cần await.
 *  2) Native module DeviceInfo (async, Kotlin) — nguồn chính xác, được nạp/cache khi mở app.
 */
import { NativeModules, Platform } from 'react-native';

interface DeviceInfoValues {
  manufacturer: string;
  model: string;
  release: string;
}

interface DeviceInfoNative {
  getDeviceInfo?: () => Promise<DeviceInfoValues>;
}

const EMPTY: DeviceInfoValues = { manufacturer: '', model: '', release: '' };

/** Đọc từ PlatformConstants (đồng bộ). */
function readPlatformConstants(): DeviceInfoValues {
  try {
    const constants = (NativeModules as Record<string, unknown>).PlatformConstants as
      | Record<string, unknown>
      | undefined;
    if (constants) {
      return {
        manufacturer: String(constants.Manufacturer ?? constants.Brand ?? ''),
        model: String(constants.Model ?? constants.deviceName ?? ''),
        release: String(constants.Version ?? constants.systemVersion ?? ''),
      };
    }
  } catch {
    // ignore
  }
  return { ...EMPTY };
}

let cached: DeviceInfoValues | null = null;

/** Nạp thêm từ native module (chính xác hơn) rồi cache; gọi 1 lần lúc khởi động. */
export async function loadDeviceInfo(): Promise<DeviceInfoValues> {
  if (cached && (cached.manufacturer || cached.model || cached.release)) {return cached;}
  const fallback = readPlatformConstants();
  let result = fallback;
  try {
    const deviceInfo = (NativeModules as Record<string, unknown>).DeviceInfo as
      | DeviceInfoNative
      | undefined;
    if (deviceInfo?.getDeviceInfo) {
      const v = await deviceInfo.getDeviceInfo();
      result = {
        manufacturer: v.manufacturer || fallback.manufacturer,
        model: v.model || fallback.model,
        release: v.release || fallback.release,
      };
    }
  } catch {
    // ignore: dùng fallback
  }
  cached = result;
  return result;
}

export function getDeviceInfo(): DeviceInfoValues {
  if (!cached) {cached = readPlatformConstants();}
  return cached;
}

/** Tương đương Build.MANUFACTURER + " " + Build.MODEL. */
export function getDeviceName(): string {
  const d = getDeviceInfo();
  const name = `${d.manufacturer} ${d.model}`.trim();
  if (name.length > 0) {return name;}
  return Platform.OS;
}

/** Tương đương Build.VERSION.RELEASE. */
export function getAndroidVersion(): string {
  return getDeviceInfo().release || '';
}

export const DeviceInfo = {
  load: loadDeviceInfo,
  get: getDeviceInfo,
  name: getDeviceName,
  androidVersion: getAndroidVersion,
};
