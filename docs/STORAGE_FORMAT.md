# استاندارد و معماری ذخیره‌سازی هم‌تراز با OneNote (STORAGE_FORMAT.md)

یادنامه ساختار سلسله‌مراتبی و اصول پایداری داده **Microsoft OneNote** (آفلاین‌اول، حذف نرم با Tombstone، ذخیره‌سازی محتوا-محور پیوست‌ها، و جداسازی ابرداده از محتوای صفحات) را به‌صورت استاندارد پیاده‌سازی می‌کند.

## ۱. سلسله‌مراتب استاندارد داده‌ها
مطابق الگوی OneNote، داده‌ها در ۴ سطح ساختاری به علاوه جدول جلسات/رویدادها نگهداری می‌شوند:

```text
Notebook (دفترچه)
 ├── SectionGroup (دسته/جداساز بخش‌ها) [اختیاری، پشتیبانی از تو در تویی با parentGroupId]
 └── Section (بخش با رنگ‌بندی و ترتیب سفارشی)
      └── Page (صفحه یادداشت + پشتیبانی از زیرصفحه با parentPageId)
           ├── containers: NoteContainer[]  (بلوک‌های آزاد متنی با مختصات x, y, width, height, dir, TipTap JSON)
           ├── canvasImages: CanvasImage[]  (تصاویر آزاد روی بوم با hash SHA-256)
           ├── inkStrokes: InkStroke[]      (دست‌خط‌های برداری قلم، ماژیک، فشار قلم)
           └── attachments: AttachmentRef[] (فایل‌های پیوست مبتنی بر Hash)
```

## ۲. اصول ذخیره‌سازی محلی (Local Persistence)
1. **پایگاه داده SQLite با FTS5 (ویندوز/دسکتاپ):**
   - هر موجودیت (`notebooks`, `section_groups`, `sections`, `pages`, `meetings`, `outbox`, `sync_meta`) در جدول مشخص یا کلکسیون ساخت‌یافته ذخیره می‌شود.
   - تمام تغییرات ساختاری با فیلدهای `revision` (شماره نسخه صعودی)، `updatedAt` (ISO-8601 UTC)، `deviceId` و `deleted` / `deletedAt` (Tombstone) ثبت می‌شوند.
   - جدول مجازی FTS5 (`pages_fts`) متن نرمال‌سازی‌شده فارسی (`ی/ک`، حذف اعراب/نیم‌فاصله، ارقام یکسان) را برای جستجوی آنی ایندکس می‌کند.
2. **ذخیره‌سازی فایل‌های باینری مبتنی بر محتوا (CAS / SHA-256 Assets):**
   - پیوست‌ها و تصاویر به‌جای ذخیره Base64 درون JSON صفحات، در پوشه `assets/<sha256>` نگهداری می‌شوند.
   - این رویکرد از تکرار فایل‌های مشابه جلوگیری کرده و همگام‌سازی صفحات را بسیار سریع و سبک نگه می‌دارد (مشابه بخش Binary Store در فرمت OneNote).
3. **نسخه مرورگر (`BrowserAdapter`):**
   - از IndexedDB (`yadnameh-db`) با همین کلکسیون‌ها و شاخص‌ها استفاده می‌کند تا رفتار ذخیره و همگام‌سازی عیناً با دسکتاپ منطبق باشد.

## ۳. همگام‌سازی ابری (Cloud AppFolder Layout)
```text
AppFolder/
├── manifest.json (یا manifest.enc در حالت E2EE با AES-256-GCM)
│     ├── schemaVersion
│     ├── notebooks[]
│     ├── sectionGroups[]
│     └── sections[]
├── pages/
│     ├── <pageId>.json (یا <pageId>.enc)
│     └── ...
└── assets/
      ├── <sha256>
      └── ...
```
- **حل تعارض بدون از دست رفتن داده:** در صورت ویرایش هم‌زمان یک صفحه در دو دستگاه، نسخه قدیمی‌تر یا متعارض به‌صورت خودکار با پسوند `کپی تعارض` حفظ می‌شود.

## ۴. استاندارد وارد کردن فایل از OneNote (`src/core/export/oneNoteImport.ts`)
یادنامه از وارد کردن خروجی‌های استاندارد Microsoft OneNote پشتیبانی می‌کند:
- **`.html` / `.htm`:** استخراج عنوان (`<title>`)، سرفصل‌ها (`h1`–`h3`)، پاراگراف‌ها و فهرست‌ها، پاک‌سازی XSS با DOMPurify و تبدیل ساختاری به نودهای TipTap JSON با چیدمان پیش‌فرض RTL.
- **`.mht` / `.mhtml` (Single File Web Page):** پارس MIME multipart، رمزگشایی بدنه `quoted-printable`، استخراج قطعات تصویر `base64`، ذخیره در Asset Store (SHA-256) و جایگذاری به‌عنوان `CanvasImage` روی بوم.
- **`.one` / `.onepkg`:** استخراج رشته‌های متنی قابل خواندن (UTF-16LE / UTF-8) همراه با هشدار راهنما برای خروجی MHT/HTML در صورت پیچیده بودن فایل باینری.
