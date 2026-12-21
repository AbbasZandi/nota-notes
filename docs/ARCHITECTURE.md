# معماری سیستم (ARCHITECTURE.md)

این سند ساختار لایه‌ای **یادنامه**، رابط `PlatformAdapter` و جریان‌های همگام‌سازی و OAuth را تشریح می‌کند.

## ۱. لایه‌های معماری

1. **`src/core/` (کاملاً مستقل از پلتفرم — TypeScript خالص)**
   - هیچ `import` از `@tauri-apps/*` یا API مخصوص ویندوز ندارد.
   - شامل:
     - `models/`: مدل‌های داده (`Notebook`, `SectionGroup`, `Section`, `Page`, `NoteContainer`, `InkStroke`, `AttachmentRef`, `CalendarMeeting`) با فیلدهای `id`, `createdAt`, `updatedAt`, `revision`, `deviceId`, `deleted`.
     - `jalali/`: تبدیل الگوریتمی دقیق تقویم شمسی/میلادی و نمایش نسبی فارسی.
     - `search/`: نرمال‌سازی متن فارسی و استخراج متن از JSON تیپ‌تپ.
     - `crypto/`: رمزنگاری سرتاسری AES-256-GCM + PBKDF2-SHA256 روی Web Crypto API.
     - `sync/`: `SyncProvider` (`OneDriveProvider`, `DropboxProvider`, `MockSyncProvider`)، `SyncEngine` (Outbox، Exponential Backoff، حل تعارض) و تولیدکننده PKCE.
     - `export/`: خروجی/ورودی JSON، Markdown، پاک‌سازی HTML با DOMPurify و ایمپورت فایل‌های OneNote (`.html`, `.htm`, `.mht`, `.mhtml`, `.one`, `.onepkg`).
     - `i18n/`: دیکشنری‌های JSON (`fa.json`, `en.json`) و مبدل ارقام.

## ۳. مستندات تکمیلی
- [استانداردهای کدنویسی (CODING_STANDARDS.md)](./CODING_STANDARDS.md)
- [استاندارد ذخیره‌سازی هم‌تراز با OneNote (STORAGE_FORMAT.md)](./STORAGE_FORMAT.md)

2. **`src/platform/` (لایه انتزاع پلتفرم)**
   - رابط `PlatformAdapter` شامل:
     - `storage`: CRUD روی موجودیت‌ها و ایندکس/جستجوی FTS5
     - `fileSystem`: ذخیره و خواندن فایل‌های باینری مبتنی بر SHA-256
     - `secureStore`: ذخیره امن Refresh Token
     - `oauthLoopback`: دریافت کد احراز هویت از مرورگر سیستم
     - `notifications`, `windowControls`, `dialogs`, `desktop`
   - پیاده‌سازی‌ها:
     - `TauriWindowsAdapter`: متصل به دستورهای Rust در `src-tauri`
     - `BrowserAdapter`: مبتنی بر IndexedDB (`idb`) و `localStorage` برای توسعه و تست Playwright

3. **`src/ui/` و `src/store/`**
   - مدیریت وضعیت با Zustand (`useNotebookStore`, `useSyncStore`, `useSettingsStore`).
   - رابط کاربری ریسپانسیو با هدف‌های لمسی حداقل `48px` و ناوبری Drawer در عرض‌های کم.

4. **`src-tauri/src/` (لایه بومی Rust)**
   - `db.rs`: SQLite (`rusqlite` با `bundled` و FTS5)
   - `assets_fs.rs`: ذخیره فایل‌ها با نام SHA-256 و بهینه‌سازی ابعاد تصاویر تا 1920px
   - `credentials.rs`: اتصال به Windows Credential Manager با crate `keyring`
   - `oauth.rs`: سرور موقت HTTP روی `127.0.0.1:0` برای دریافت callback کد OAuth
   - `windows_ext.rs`: System Tray فارسی و ذخیره/بازیابی موقعیت و اندازه پنجره زیر `#[cfg(target_os = "windows")]`

## ۲. جریان OAuth 2.0 + PKCE
1. `core/sync/pkce.ts` مقادیر `code_verifier` و `code_challenge` (S256) را تولید می‌کند.
2. Rust یک پورت آزاد روی `127.0.0.1` باز می‌کند (`oauth_prepare_listener`).
3. مرورگر پیش‌فرض سیستم (و نه WebView داخلی) با `tauri-plugin-opener` باز می‌شود.
4. پس از تأیید کاربر، مرورگر به `http://127.0.0.1:<port>/callback?code=...` هدایت شده و کد به فرانت‌اند تحویل داده می‌شود.
5. Refresh Token در Windows Credential Manager ذخیره شده و Access Token فقط در RAM نگه داشته می‌شود.
