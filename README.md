# یادنامه — دفترچه یادداشت فارسی، راست‌به‌چپ و شمسی (شبیه OneNote)

**یادنامه** یک اپلیکیشن یادداشت‌برداری آفلاین‌اول (Offline-First) با Tauri v2 برای ویندوز ۱۰ و ۱۱ است که به‌صورت کامل از زبان فارسی، چیدمان راست‌به‌چپ (RTL)، تقویم شمسی (جلالی)، بوم آزاد (Free-form Canvas)، دست‌خط برداری (Ink) و همگام‌سازی مستقیم با **OneDrive** یا **Dropbox** شخصی کاربر (بدون هیچ سرور اختصاصی) پشتیبانی می‌کند.

---

## ویژگی‌های کلیدی
- **ساختار OneNote**: دفترچه (Notebook) ← دسته/جداساز بخش‌ها (Section Group) ← بخش (Section با رنگ‌بندی دلخواه و مرتب‌سازی) ← صفحه ← زیرصفحه (Indent) + انتقال صفحه بین بخش‌ها + سطل بازیافت با بازیابی.
- **بوم آزاد و ادیتور TipTap**: بلوک‌های متنی تک‌خط فشرده قابل جابه‌جایی و تغییر اندازه، چیدمان پیش‌فرض `RTL` با قابلیت تغییر جهت مستقل (`Ctrl+Shift+D`)، پشتیبانی کامل `Undo`/`Redo` در چیدمان فارسی/انگلیسی، جدول پویا، چک‌لیست، کد، لینک، تصویر قابل جابه‌جایی و تغییر اندازه و پیوست فایل با نام مبتنی بر SHA-256.
- **وارد کردن از Microsoft OneNote**: پشتیبانی مستقیم از فایل‌های `.html`, `.htm`, `.mht`, `.mhtml`, `.one`, `.onepkg` همراه با استخراج تصاویر.
- **تقویم شمسی، ثبت جلسه و یادآور**: تاریخ‌های شمسی دقیق (با انتخابگر ماه/سال و فیلتر با کلیک روی هر روز)، ثبت و یادآوری جلسات همراه با ساخت صفحه صورت‌جلسه و کنترل نمایش نوتیفیکیشن‌ها در تنظیمات.
- **جستجوی فارسی (SQLite FTS5)**: یکسان‌سازی `ی/ي` و `ک/ك`، حذف اعراب و کشیده، یکسان‌سازی ارقام فارسی/عربی/لاتین، بی‌توجه به نیم‌فاصله + فیلتر تگ و بازه تاریخ شمسی.
- **دست‌خط برداری (Ink) و ماشین‌حساب**: قلم (با انتخاب رنگ و ضخامت)، ماژیک، خط‌کش شفاف قابل چرخش و تغییر اندازه با تاچ، پاک‌کن، کمند (Lasso)، بوم قابل اسکرول و گسترش خودکار، قابلیت واگرد حتی پس از «پاک‌کردن همه»، و ماشین‌حساب شناور با تاریخچه ماندگار.
- **همگام‌سازی بدون سرور اختصاصی**: اتصال مستقیم به AppFolder در OneDrive یا Dropbox با OAuth 2.0 + PKCE، ذخیره Refresh Token در **Windows Credential Manager**، مدیریت تعارض با ایجاد «کپی تعارض» بدون از دست رفتن داده، و رمزنگاری سرتاسری اختیاری (E2EE با AES-256-GCM + PBKDF2).

## مستندات فنی
- [معماری سیستم (`docs/ARCHITECTURE.md`)](./docs/ARCHITECTURE.md)
- [استانداردهای کدنویسی (`docs/CODING_STANDARDS.md`)](./docs/CODING_STANDARDS.md)
- [فرمت ذخیره‌سازی هم‌تراز با OneNote (`docs/STORAGE_FORMAT.md`)](./docs/STORAGE_FORMAT.md)

---

## پیش‌نیازهای ساخت و اجرا در ویندوز
1. **Node.js** (نسخه ۲۰ یا بالاتر، شامل `npm`)
2. **Rust** با toolchain ویندوز (`x86_64-pc-windows-msvc` از طریق `rustup`)
3. **Visual Studio Build Tools 2022+** (با workload «Desktop development with C++» و Windows 10/11 SDK)
4. **Microsoft Edge WebView2 Runtime** (به‌صورت پیش‌فرض روی ویندوز ۱۱ و اغلب نسخه‌های ویندوز ۱۰ نصب است)

---

## راه‌اندازی و اجرا در محیط توسعه

```powershell
# ۱. نصب وابستگی‌ها
npm install

# ۲. اجرای نسخه مرورگر (BrowserAdapter برای توسعه سریع UI)
npm run dev

# ۳. اجرای نسخه کامل دسکتاپ Tauri v2
npm run tauri:dev
```

---

## ساخت نصب‌کننده ویندوز (MSI و NSIS `.exe`)

```powershell
npm run tauri:build
```

خروجی‌های نصب‌کننده در مسیر زیر ساخته می‌شوند:
- `src-tauri/target/release/bundle/nsis/یادنامه_0.1.0_x64-setup.exe`
- `src-tauri/target/release/bundle/msi/یادنامه_0.1.0_x64_en-US.msi`

---

## راه‌اندازی همگام‌سازی ابری (OAuth PKCE بدون Client Secret)

### ۱. ثبت اپلیکیشن در Azure (برای OneDrive)
1. وارد [Microsoft Entra / Azure App Registrations](https://portal.azure.com/#view/Microsoft_AAD_RegisteredApps/ApplicationsListBlade) شوید و روی **New registration** کلیک کنید.
2. نام دلخواه (مثلاً `Yadnameh`) را وارد کنید و در بخش **Supported account types** گزینه `Accounts in any organizational directory and personal Microsoft accounts` را انتخاب کنید.
3. در بخش **Redirect URI** نوع را **Public client/native (mobile & desktop)** بگذارید و آدرس `http://127.0.0.1` را اضافه کنید (در OAuth loopback پورت به‌صورت پویا توسط برنامه باز می‌شود).
4. پس از ساخت اپ، مقدار **Application (client) ID** را کپی کنید.
5. در بخش **API permissions** مطمئن شوید مجوز `Microsoft Graph → Delegated → Files.ReadWrite.AppFolder` و `offline_access` فعال است.

### ۲. ثبت اپلیکیشن در Dropbox App Console
1. وارد [Dropbox App Console](https://www.dropbox.com/developers/apps) شوید و **Create app** را بزنید.
2. **Scoped access** و سپس **App folder** را انتخاب کنید و یک نام یکتا بدهید.
3. در تب **Settings**، در بخش **OAuth 2 → Redirect URIs** آدرس `http://127.0.0.1` را ثبت کنید (نکته: Dropbox در پورت‌های متغیر ممکن است نیاز به ثبت پورت مشخص یا استفاده از redirect ثبت‌شده داشته باشد).
4. در تب **Permissions** مجوزهای `files.metadata.write`، `files.metadata.read`، `files.content.write` و `files.content.read` را تیک بزنید.
5. مقدار **App key** را کپی کنید.

### ۳. قرار دادن Client ID در برنامه
- می‌توانید در فایل `.env.local` در ریشه پروژه مقادیر زیر را قرار دهید:
  ```env
  VITE_ONEDRIVE_CLIENT_ID=your-azure-client-id
  VITE_DROPBOX_CLIENT_ID=your-dropbox-app-key
  ```
- یا مستقیماً از داخل برنامه در پنجره **همگام‌سازی ابری** (`CloudSyncModal`) آن‌ها را وارد و ذخیره کنید.

---

## ساختار فرمت داده روی فضای ابری (Drive AppFolder)
```text
AppFolder/
├── manifest.json (یا manifest.enc در حالت E2EE)   # نسخه اسکیما، فهرست Notebook/SectionGroup/Section
├── pages/
│   ├── <pageId>.json (یا <pageId>.enc)
│   └── ...
└── assets/
    ├── <sha256>                                    # فایل‌های تصویر و پیوست بدون تکرار
    └── ...
```

---

## تست‌ها
```powershell
# تست‌های واحد (تقویم شمسی، نرمال‌ساز فارسی، E2EE و SyncEngine با MockSyncProvider)
npm test

# تست‌های Rust (SQLite FTS5، ذخیره‌سازی Hash، Windows Credential Manager)
cd src-tauri; cargo test; cd ..

# تست‌های E2E مرورگر (Playwright)
npm run test:e2e
```

---

## محدودیت‌ها و ایده‌های بعدی
- **نسخه اندروید (فاز ۲)**: معماری لایه‌ای آماده است؛ جزئیات در [docs/ANDROID_READINESS.md](docs/ANDROID_READINESS.md).
- **Auto-update**: زیرساخت امضاشده Tauri پشت پرچم تنظیمات آماده است و تا زمان تنظیم کلید عمومی امضا غیرفعال است.
- **قالب‌های بیشتر و جستجوی OCR درون تصاویر**: پیشنهاد برای نسخه‌های آینده.
