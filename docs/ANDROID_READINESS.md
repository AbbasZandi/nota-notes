# آمادگی برای پورت اندروید (ANDROID_READINESS.md)

این پروژه در فاز ۱ برای دسکتاپ ویندوز ساخته شده، اما معماری آن از ابتدا برای پورت سریع به اندروید در فاز ۲ طراحی شده است:

## بخش‌هایی که از همین حالا آماده هستند
- **`src/core/`**: ۱۰۰٪ مستقل از ویندوز و Tauri است و بدون هیچ تغییری روی Android WebView اجرا می‌شود.
- **`src/ui/`**: چیدمان سه‌ستونه در عرض موبایل به Drawer تبدیل می‌شود، هدف‌های لمسی حداقل `48px` هستند و هیچ قابلیتی به `hover` یا کلیک راست وابسته نیست.
- **دست‌خط (Ink)**: بر پایه استاندارد **Pointer Events** و `perfect-freehand` پیاده شده و روی صفحه لمسی/قلم اندروید به‌صورت بومی کار می‌کند.
- **پلاگین‌های Tauri**: پلاگین‌های `opener`, `dialog`, `notification` همگی از موبایل پشتیبانی می‌کنند. ویژگی‌های اختصاصی ویندوز (`single-instance`, `global-shortcut`, `autostart`, `tray-icon`, `keyring`) پشت `#[cfg(target_os = "windows")]` و رابط `PlatformAdapter` ایزوله شده‌اند.

## کارهای لازم در فاز ۲ (پورت اندروید)
1. **پیاده‌سازی `TauriAndroidAdapter` در `src/platform/`**:
   - **OAuth Redirect**: جایگزینی loopback `127.0.0.1` با **Custom URL Scheme / Deep Link** (مثلاً `yadnameh://oauth/callback`) با استفاده از `tauri-plugin-deep-link`.
   - **ذخیره امن توکن (`secureStore`)**: جایگزینی `keyring` ویندوز با **Android Keystore / EncryptedSharedPreferences** از طریق پلاگین بومی Kotlin/Rust.
   - **دسترسی فایل‌ها**: تطبیق `dialogs.pickFiles` و `saveFile` با **Storage Access Framework (SAF)** اندروید و مدیریت مجوزهای runtime.
2. **نوتیفیکیشن و یادآور در پس‌زمینه**:
   - در ویندوز برنامه در System Tray فعال می‌ماند؛ در اندروید برای یادآورهای زمان‌بندی‌شده وقتی اپ بسته است باید از **WorkManager** یا **AlarmManager** اندروید استفاده شود.
3. **بیلد موبایل Tauri v2**:
   - اجرای `npx tauri android init` و تنظیم `AndroidManifest.xml` برای Deep Link و مجوز `POST_NOTIFICATIONS` (اندروید ۱۳+).
