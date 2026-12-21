/**
 * Hash nhanh + "con dấu thời gian" (seal) — chuyển thể 1-1 từ HashUtils.kt.
 *
 * Seal gắn NỘI DUNG + THỜI GIAN (savedAt + toàn bộ múi giờ) vào cùng một bộ hash,
 * nên sửa nội dung hoặc sửa bất kỳ mốc thời gian nào đều làm hash lệch -> phát hiện được.
 * Khoá bản ghi (hashedKey) vẫn là md5(nội dung) để chống trùng không phụ thuộc thời gian.
 */
import { digestHex, md5, sha256, sha512, toHex, utf8Bytes } from '../utils/hash';

export const HashUtils = {
  toHex,

  hash(algo: string, input: string): string {
    return digestHex(algo, input);
  },

  md5,
  sha256,
  sha512,

  /** Chuỗi thời gian chuẩn hoá (sắp xếp theo mã múi giờ) -> kết quả ổn định giữa các thiết bị. */
  canonicalTime(savedAt: number, times: Record<string, string>): string {
    let sb = `t=${savedAt}`;
    for (const k of Object.keys(times).sort()) {
      sb += `;${k}=${times[k]}`;
    }
    return sb;
  },

  /**
   * Tạo seal thời gian — tương đương HashUtils.seal().
   * bound = text + "\u0000" + canon (giữ đúng chuỗi \0 ngăn cách).
   */
  seal(
    text: string,
    savedAt: number,
    times: Record<string, string>,
  ): { timeSha256: string; contentTimeSha256: string; contentTimeSha512: string } {
    const canon = HashUtils.canonicalTime(savedAt, times);
    const bound = `${text}\u0000${canon}`;
    return {
      timeSha256: sha256(canon),
      contentTimeSha256: sha256(bound),
      contentTimeSha512: sha512(bound),
    };
  },

  /** true = khớp, false = bị sửa, null = bản ghi cũ chưa có seal. */
  verify(
    text: string,
    savedAt: number,
    times: Record<string, string>,
    ctSha256: string | null | undefined,
  ): boolean | null {
    if (!ctSha256) {return null;}
    return HashUtils.seal(text, savedAt, times).contentTimeSha256 === ctSha256;
  },
};

/** Helper xuất để tránh lỗi TS "unused" cho utf8Bytes khi cần dùng nội bộ. */
export const _utf8Bytes = utf8Bytes;
