# Hồ Sơ Y Đức — React Native (v2.2)

Ứng dụng lưu trữ hồ sơ cá nhân an toàn, đã **chuyển đổi toàn bộ source Android Kotlin (v2.2) sang React Native 0.79.7**.
Mọi chức năng giữ nguyên: đăng nhập Firebase (chỉ login, không tạo tài khoản), lưu văn bản từ menu bôi đen
(`ACTION_PROCESS_TEXT`) hoặc trong app, cache SQLite phân trang keyset cho 50.000 bản ghi, đồng bộ Firebase
theo trang/lô, chống trùng mờ >68% (Myers bit-parallel), múi giờ 24 vùng, seal thời gian, backup AES mã hoá.

## Yêu cầu môi trường

- Node.js >= 18 (khuyến nghị 20)
- JDK 17 (Android Gradle Plugin 8.x)
- Android SDK: `platforms;android-35`, `build-tools;35.0.0`, `ndk;27.1.12297006`, `cmake;3.22.1`
- `ANDROID_HOME` đã trỏ tới SDK

## Cài đặt & chạy

```sh
cd react-native
npm ci                      # cài dependencies (đầy đủ native modules)

npx tsc --noEmit            # kiểm tra kiểu TypeScript
npx jest --silent           # test logic thuần (băm, đảo byte, PoW, seal, chống trùng)

npm start                   # chạy Metro
npm run android             # build & cài lên thiết bị/emulator
```

### Build APK trực tiếp (không cần Metro)

```sh
cd react-native/android
chmod +x gradlew
./gradlew assembleDebug --no-daemon
# APK: android/app/build/outputs/apk/debug/app-debug.apk
```

Hoặc dùng workflow sẵn có: `.github/workflows/build-apk.yml` (build tự động trên GitHub Actions).

## Cấu trúc source

```
react-native/
  App.tsx                      # Luồng khởi động: checkLoginState -> Auth / Dashboard
  index.js                     # Đăng ký component "HoSoYDuc" + "HoSoYDucProcessText"
  src/
    config/
      firebaseConfig.ts        # API_KEY + DATABASE_URL (giữ nguyên)
      timezones.ts             # 24 múi giờ + computeTimes (định dạng dd/MM/yyyy HH:mm:ss)
    core/
      types.ts                 # ApiResult, AuthData, AppRecord, RecordRow, SaveOutcome...
      dedup.ts                 # Chống trùng mờ >68% (Myers bit-parallel, BigInt 64-bit)
    security/
      hashUtils.ts             # md5/sha256/sha512 + seal thời gian (giữ nguyên)
      cryptoUtils.ts           # AES-CBC backup (khoá SHA-256(password)) + similarity
    utils/
      hash.ts                  # digestHex, đảo byte, powSha256 (SHA-256 2 lớp + số 0 + đảo byte)
      hex.ts                   # toHex / fromHex
    data/
      record.ts                # Record <-> JSON Firebase (extra giữ nguyên, thêm powHash/powDifficulty)
    storage/
      prefs.ts                 # AsyncStorage (auth, timezones, mốc đồng bộ, powDifficulty)
      recordDb.ts              # SQLite cache (op-sqlite) + phân trang keyset + chống trùng
      backupService.ts         # Xuất/khôi phục backup AES
    network/
      firebaseClient.ts        # Auth + Realtime Database (fetch, timeout, indexMissing)
    services/
      authService.ts           # getValidAuth / signIn / logout
      syncManager.ts           # Đồng bộ tuần tự theo key / incremental / reconcile khoá
      recordManager.ts         # saveText, importTexts (lô 300, lọc trùng song song)
    native/
      deviceInfo.ts            # Build.MANUFACTURER/MODEL/RELEASE (PlatformConstants + native)
    ui/
      theme/theme.ts           # Màu/bo góc/khoảng cách giữ nguyên từ colors.xml/themes.xml
      components/              # BrandMark, Input, ActionButton, RecordItem, Dialogs
      screens/                 # AuthScreen, DashboardScreen, ProcessTextScreen, ProcessTextApp
  android/app/src/main/java/com/hosoyduc/
    MainActivity.kt            # ReactActivity main
    ProcessTextActivity.kt     # Nhận ACTION_PROCESS_TEXT (menu bôi đen)
    DeviceInfoModule.kt        # Native module thông tin thiết bị
    ProcessTextModule.kt       # Native module đọc văn bản được chọn + đóng Activity
    DeviceInfoPackage.kt       # Đăng ký 2 module trên
```

## Thuật toán băm mới: PoW SHA-256 + số 0 theo độ khó + đảo byte

Hàm `powSha256(text, difficulty)` trong `src/utils/hash.ts`:

```
dig1   = SHA256( text )                              # băm lần 1 (giữ nguyên sha256 gốc)
zeros  = "0".repeat(clamp(difficulty, 0, 64))        # số 0 theo độ khó data
dig2   = SHA256( zeros + text )                      # băm SHA-256 lần nữa
result = reverseHexBytes( dig2 )                     # đảo byte (little-endian) rồi xuất hex
```

- **Độ khó data** (`powDifficulty`) lưu kèm bản ghi trong JSON (`powHash`, `powDifficulty`), có thể chỉnh trong app
  (dòng "Độ khó PoW: N số 0" ở dashboard), mặc định 0.
- `meetsDifficulty` cho biết `dig2` có từ `difficulty` số 0 ở đầu hay không (tiêu chí độ khó thực tế).
- Hai trường PoW là **tuỳ chọn**: bản ghi cũ không có vẫn đọc/sửa/đồng bộ bình thường, không bị coi là `extra`.
- `hashedKey` vẫn là `md5(nội dung)`; `sha`, `sha512`, `timeSha256`, `sealSha256`, `sealSha512` giữ nguyên
  công thức như bản Kotlin để dữ liệu hai bản tương thích hoàn toàn.

## Dữ liệu & backup

- Backup định dạng giữ nguyên (object JSON, mỗi bản ghi có `original` được mã hoá AES-CBC base64 —
  `Base64(IV(16) || ciphertext)`, khoá `SHA-256(password)`, không xuống dòng). Backup của bản Kotlin đọc được ở bản RN và ngược lại.
- Cần thêm `.indexOn: ["savedAt"]` trong Firebase Rules (xem `firebase-rules-indexOn.json`) để đồng bộ gia tăng nhanh;
  nếu chưa có, app tự chuyển sang đối chiếu danh sách khoá.
- Đăng xuất = xoá cache SQLite trong máy (dữ liệu gốc vẫn trên Firebase).
