# راهنمای قرار دادن «نوتا» روی GitHub و دریافت آپدیت خودکار

فایل گردش‌کار آماده در `.github/workflows/release.yml` قرار داده شده است. هر زمان یک نسخه جدید با تگ `v*` (مثلاً `v0.1.1`) روی گیت‌هاب خود Push کنید، GitHub Actions به‌صورت خودکار **نصاب‌های ویندوز (`NSIS` / `MSI`)** و **فایل اندروید (`APK`)** را می‌سازد و در بخش **Releases** منتشر می‌کند.

## ۱. اولین بار (اتصال پروژه به مخزن GitHub شما)
یک مخزن جدید (مثلاً `nota-notes`) در GitHub بسازید و سپس در پوشه پروژه اجرا کنید:

```powershell
git init
git add .
git commit -m "Initial release of Nota v0.1.0"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/nota-notes.git
git push -u origin main
```

## ۲. انتشار نسخه جدید و بیلد خودکار
```powershell
git add .
git commit -m "Update Nota"
git push
git tag v0.1.1
git push origin v0.1.1
```

پس از چند دقیقه در تب **Actions** و سپس **Releases** مخزن گیت‌هاب خود، فایل‌های جدید ویندوز و اندروید آماده دانلود خواهند بود.

> [!NOTE]
> برای دریافت خودکار آپدیت داخل خود برنامه ویندوز، پس از ساخت مخزن می‌توانید پلاگین `@tauri-apps/plugin-updater` را با آدرس `https://github.com/YOUR_USERNAME/nota-notes/releases/latest/download/latest.json` فعال کنید.
