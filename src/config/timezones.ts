import type { TimezoneOption } from '../core/types';

/**
 * 24 múi giờ hỗ trợ — giữ nguyên danh sách, mã, nhãn và IANA zoneId như bản Kotlin
 * (SUPPORTED_TIMEZONES trong FirebaseClient.kt).
 *
 * Bản Kotlin dùng SimpleDateFormat với Locale riêng của từng vùng cho ĐỊNH DẠNG số
 * (vi-VN, ar-AE...). Trên React Native, Intl trên Hermes chỉ có dữ liệu locale hạn chế
 * và kết quả có thể khác nhau giữa các thiết bị. Vì vậy việc định dạng được làm thủ công
 * bằng mảng số (luôn ra dd/MM/yyyy HH:mm:ss) để kết quả ỔN ĐỊNH giữa các thiết bị —
 * đúng mục tiêu "hash thời gian ổn định" mà bản Kotlin đã đặt ra.
 *
 * Thứ tự giữ nguyên để danh sách chọn múi giờ hiển thị giống bản cũ.
 */
export const SUPPORTED_TIMEZONES: TimezoneOption[] = [
  // Châu Á
  { code: 'VN', label: 'Việt Nam (Hà Nội) UTC+7', zoneId: 'Asia/Ho_Chi_Minh' },
  { code: 'TH', label: 'Thái Lan (Bangkok) UTC+7', zoneId: 'Asia/Bangkok' },
  { code: 'ID', label: 'Indonesia (Jakarta) UTC+7', zoneId: 'Asia/Jakarta' },
  { code: 'SG', label: 'Singapore UTC+8', zoneId: 'Asia/Singapore' },
  { code: 'MY', label: 'Malaysia (Kuala Lumpur) UTC+8', zoneId: 'Asia/Kuala_Lumpur' },
  { code: 'PH', label: 'Philippines (Manila) UTC+8', zoneId: 'Asia/Manila' },
  { code: 'CN', label: 'Trung Quốc (Bắc Kinh) UTC+8', zoneId: 'Asia/Shanghai' },
  { code: 'HK', label: 'Hồng Kông UTC+8', zoneId: 'Asia/Hong_Kong' },
  { code: 'TW', label: 'Đài Loan (Đài Bắc) UTC+8', zoneId: 'Asia/Taipei' },
  { code: 'KR', label: 'Hàn Quốc (Seoul) UTC+9', zoneId: 'Asia/Seoul' },
  { code: 'JP', label: 'Nhật Bản (Tokyo) UTC+9', zoneId: 'Asia/Tokyo' },
  { code: 'IN', label: 'Ấn Độ (Kolkata) UTC+5:30', zoneId: 'Asia/Kolkata' },
  { code: 'AE', label: 'UAE (Dubai) UTC+4', zoneId: 'Asia/Dubai' },
  // Châu Âu
  { code: 'UK', label: 'Anh (London) UTC+0/+1', zoneId: 'Europe/London' },
  { code: 'FR', label: 'Pháp (Paris) UTC+1/+2', zoneId: 'Europe/Paris' },
  { code: 'DE', label: 'Đức (Berlin) UTC+1/+2', zoneId: 'Europe/Berlin' },
  { code: 'IT', label: 'Ý (Rome) UTC+1/+2', zoneId: 'Europe/Rome' },
  { code: 'ES', label: 'Tây Ban Nha (Madrid) UTC+1/+2', zoneId: 'Europe/Madrid' },
  { code: 'RU', label: 'Nga (Moscow) UTC+3', zoneId: 'Europe/Moscow' },
  // Châu Mỹ & Úc
  { code: 'US_NY', label: 'Mỹ Đông (New York) UTC-5/-4', zoneId: 'America/New_York' },
  { code: 'US_LA', label: 'Mỹ Tây (Los Angeles) UTC-8/-7', zoneId: 'America/Los_Angeles' },
  { code: 'US_CHI', label: 'Mỹ Trung (Chicago) UTC-6/-5', zoneId: 'America/Chicago' },
  { code: 'BR', label: 'Brazil (São Paulo) UTC-3', zoneId: 'America/Sao_Paulo' },
  { code: 'AU', label: 'Úc (Sydney) UTC+10/+11', zoneId: 'Australia/Sydney' },
];

/** Map tra cứu nhanh theo mã. */
export const TIMEZONE_BY_CODE: Record<string, TimezoneOption> = Object.fromEntries(
  SUPPORTED_TIMEZONES.map(tz => [tz.code, tz]),
);

/** Múi giờ mặc định — giữ nguyên như Prefs.DEFAULT_TIMEZONES. */
export const DEFAULT_TIMEZONES: string[] = ['VN', 'KR', 'CN', 'JP', 'SG', 'TH'];

const pad2 = (n: number): string => (n < 10 ? `0${n}` : String(n));

// Bộ định dạng Intl cache theo zoneId (dùng cho phần ngày/giờ; kết quả được ghép thủ công).
const formatters = new Map<string, Intl.DateTimeFormat>();

interface DateParts {
  d: string;
  M: string;
  y: string;
  H: string;
  m: string;
  s: string;
}

/**
 * Định dạng một mốc thời gian theo dd/MM/yyyy HH:mm:ss tại múi giờ IANA chỉ định.
 * Dùng Intl.DateTimeFormat (chỉ để lấy thành phần ngày/giờ tại múi giờ, kết quả ổn định)
 * rồi ghép chuỗi thủ công -> luôn ra định dạng giống SimpleDateFormat gốc.
 */
function formatInZone(millis: number, zoneId: string): string {
  let fmt = formatters.get(zoneId);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-GB', {
      timeZone: zoneId,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(zoneId, fmt);
  }
  const parts = fmt.formatToParts(new Date(millis));
  const p: DateParts = { d: '01', M: '01', y: '1970', H: '00', m: '00', s: '00' };
  for (const part of parts) {
    switch (part.type) {
      case 'day':
        p.d = part.value;
        break;
      case 'month':
        p.M = part.value;
        break;
      case 'year':
        p.y = part.value;
        break;
      case 'hour':
        p.H = part.value;
        break;
      case 'minute':
        p.m = part.value;
        break;
      case 'second':
        p.s = part.value;
        break;
      default:
        break;
    }
  }
  return `${pad2(Number(p.d))}/${pad2(Number(p.M))}/${p.y} ${pad2(
    Number(p.H),
  )}:${pad2(Number(p.m))}:${pad2(Number(p.s))}`;
}

/**
 * Tính thời gian tại tất cả múi giờ đã chọn cho cùng một mốc `millis`.
 * Tương đương computeTimes(codes, millis) trong bản Kotlin.
 */
export function computeTimes(
  codes: string[],
  millis: number = Date.now(),
): Record<string, string> {
  const result: Record<string, string> = {};
  for (const code of codes) {
    const zone = TIMEZONE_BY_CODE[code];
    if (!zone) {continue;}
    try {
      result[code] = formatInZone(millis, zone.zoneId);
    } catch {
      // Thiết bị không có dữ liệu múi giờ cho zoneId này -> bỏ qua, giống bản Kotlin
      // khi TimeZone.getTimeZone trả về GMT mặc định.
      result[code] = formatInZone(millis, 'Etc/UTC');
    }
  }
  return result;
}
