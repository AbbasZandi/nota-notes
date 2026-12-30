import React, { useEffect, useState } from 'react';
import { BellRing, Download, ExternalLink, Printer, RefreshCw, ShieldAlert, Upload, Volume2, X } from 'lucide-react';
import {
  exportActivePageMarkdown,
  exportFullBackup,
  importOneNoteIntoSection,
  restoreFullBackup,
  type RestoreMode,
} from '@core/export/backupService';
import { triggerAppPrint } from '@core/print/printPage';
import {
  checkForAppUpdate,
  downloadAndInstallAppUpdate,
  getAutoCheckUpdates,
  getSavedGithubRepo,
  isAndroidClient,
  setAutoCheckUpdates,
  setSavedGithubRepo,
  type UpdateCheckResult,
} from '@core/update/autoUpdater';
import { getPlatform, isDesktopTauri } from '@platform/index';
import { useNotebookStore } from '@store/useNotebookStore';
import {
  useSettingsStore,
  type LineHeightMode,
  type NotificationPosition,
  type ThemeMode,
} from '@store/useSettingsStore';

interface SettingsModalProps {
  onTestNotification?: () => void;
  onClose: () => void;
}

const NOTIFICATION_POSITIONS: { value: NotificationPosition; label: string }[] = [
  { value: 'bottom-right', label: 'پایین - راست' },
  { value: 'bottom-left', label: 'پایین - چپ' },
  { value: 'top-right', label: 'بالا - راست' },
  { value: 'top-left', label: 'بالا - چپ' },
  { value: 'top-center', label: 'بالا - وسط' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({ onTestNotification, onClose }) => {
  const {
    theme,
    digitMode,
    showGregorianAlongside,
    defaultFontFamily,
    defaultFontSize,
    lineHeight,
    quickNoteShortcut,
    autostart,
    minimizeToTray,
    notificationsEnabled,
    notificationSound,
    notificationPosition,
    setTheme,
    setDigitMode,
    setShowGregorianAlongside,
    setDefaultFontFamily,
    setDefaultFontSize,
    setLineHeight,
    setQuickNoteShortcut,
    setAutostart,
    setMinimizeToTray,
    setNotificationsEnabled,
    setNotificationSound,
    setNotificationPosition,
  } = useSettingsStore();

  const {
    pages,
    selectedPageId,
    flushPendingSaves,
  } = useNotebookStore();
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [restoreMode, setRestoreMode] = useState<RestoreMode>('merge');
  const [githubRepo, setGithubRepo] = useState<string>(() => getSavedGithubRepo());
  const [autoCheck, setAutoCheck] = useState<boolean>(() => getAutoCheckUpdates());
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [installingManualUpdate, setInstallingManualUpdate] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateCheckResult | null>(null);
  const isDesktop = isDesktopTauri();

  const handleCheckUpdates = async () => {
    setSavedGithubRepo(githubRepo);
    setCheckingUpdate(true);
    setUpdateInfo(null);
    const res = await checkForAppUpdate(githubRepo);
    setUpdateInfo(res);
    setCheckingUpdate(false);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (!isDesktop) return;
    void getPlatform()
      .desktop.isAutostartEnabled()
      .then((enabled) => setAutostart(enabled))
      .catch(() => {});
  }, [isDesktop, setAutostart]);

  const handleToggleAutostart = async (val: boolean) => {
    setAutostart(val);
    if (isDesktop) {
      await getPlatform().desktop.setAutostart(val);
    }
  };

  const handleExportJson = async () => {
    try {
      const res = await exportFullBackup();
      if (res.completed) setStatusMsg(res.message);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'خطا در ذخیره فایل پشتیبان.');
    }
  };

  const handleImportJson = async () => {
    if (restoreMode === 'replace') {
      const confirmed = window.confirm(
        'در حالت «جایگزینی کامل»، تمام داده‌های فعلی با محتوای فایل پشتیبان جایگزین می‌شوند (یک نسخه ایمنی خودکار پیش از بازیابی ثبت می‌شود). ادامه می‌دهید؟',
      );
      if (!confirmed) return;
    }
    try {
      const res = await restoreFullBackup(restoreMode);
      if (res.completed) setStatusMsg(res.message);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'خطا در وارد کردن فایل.');
    }
  };

  const handleExportMarkdown = async () => {
    const page = pages.find((p) => p.id === selectedPageId);
    if (!page) return;
    try {
      const res = await exportActivePageMarkdown(page);
      if (res.completed) setStatusMsg(res.message);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'خطا در ذخیره Markdown.');
    }
  };

  const handleImportOneNote = async () => {
    try {
      const res = await importOneNoteIntoSection();
      if (res.completed) setStatusMsg(res.message);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'خطا در وارد کردن فایل OneNote.');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
    >
      <div className="animate-modal-pop max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-border bg-elevated p-5 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-bold text-ink">تنظیمات نوتا</h2>
            <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-semibold text-accent" dir="ltr">
              v{typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.1.9'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-ink-muted hover:bg-muted"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 text-xs">
          {/* Theme & Appearance */}
          <div className="space-y-2.5 rounded-xl border border-border bg-surface p-3">
            <div className="font-semibold text-ink">ظاهر و خوانایی</div>
            <div className="flex items-center justify-between">
              <span className="text-ink">پوسته ظاهری</span>
              <select
                value={theme}
                onChange={(e) => setTheme(e.target.value as ThemeMode)}
                className="rounded-lg border border-border bg-elevated px-2.5 py-1.5 text-xs outline-none"
              >
                <option value="system">هماهنگ با سیستم</option>
                <option value="light">روشن</option>
                <option value="dark">تیره</option>
              </select>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-ink">فونت پیش‌فرض یادداشت</span>
              <select
                value={defaultFontFamily}
                onChange={(e) => setDefaultFontFamily(e.target.value)}
                className="rounded-lg border border-border bg-elevated px-2.5 py-1.5 text-xs outline-none"
              >
                <option value="Vazirmatn, sans-serif">وزیرمتن</option>
                <option value="Tahoma, sans-serif">تاهوما</option>
                <option value="Segoe UI, Tahoma, sans-serif">Segoe UI</option>
                <option value="Arial, sans-serif">Arial</option>
              </select>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-ink">اندازه فونت پیش‌فرض</span>
              <select
                value={defaultFontSize}
                onChange={(e) => setDefaultFontSize(e.target.value)}
                className="rounded-lg border border-border bg-elevated px-2.5 py-1.5 text-xs outline-none"
              >
                {['13px', '14px', '15px', '16px', '18px', '20px'].map((s) => (
                  <option key={s} value={s}>
                    {s.replace('px', '')} پیکسل
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-ink">فاصله خطوط (Line Height)</span>
              <select
                value={lineHeight}
                onChange={(e) => setLineHeight(e.target.value as LineHeightMode)}
                className="rounded-lg border border-border bg-elevated px-2.5 py-1.5 text-xs outline-none"
              >
                <option value="compact">فشرده</option>
                <option value="normal">معمولی</option>
                <option value="relaxed">باز</option>
              </select>
            </div>
          </div>

          {/* Notifications (Position, Sound, Windows & Android Native) */}
          <div className="space-y-2.5 rounded-xl border border-border bg-surface p-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 font-semibold text-ink">
                <BellRing className="h-4 w-4 text-accent" />
                <span>اعلان‌ها و یادآورها (ویندوز و اندروید)</span>
              </div>
              {onTestNotification && (
                <button
                  type="button"
                  onClick={onTestNotification}
                  className="flex items-center gap-1 rounded-lg bg-accent-soft px-2.5 py-1 text-[11px] font-medium text-accent transition-colors hover:opacity-90"
                >
                  <Volume2 className="h-3.5 w-3.5" />
                  <span>تست اعلان و صدا</span>
                </button>
              )}
            </div>

            <label className="flex cursor-pointer items-center justify-between">
              <span className="text-ink">نمایش نوتیفیکیشن یادآورها و جلسات</span>
              <input
                type="checkbox"
                checked={notificationsEnabled}
                onChange={(e) => setNotificationsEnabled(e.target.checked)}
                className="h-4 w-4 accent-accent"
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between">
              <span className="text-ink">پخش صدای زنگ هنگام نمایش اعلان</span>
              <input
                type="checkbox"
                disabled={!notificationsEnabled}
                checked={notificationSound}
                onChange={(e) => setNotificationSound(e.target.checked)}
                className="h-4 w-4 accent-accent disabled:opacity-40"
              />
            </label>

            <div className="flex items-center justify-between gap-2">
              <span className="text-ink">محل نمایش کادر اعلان در برنامه</span>
              <select
                value={notificationPosition}
                disabled={!notificationsEnabled}
                onChange={(e) => setNotificationPosition(e.target.value as NotificationPosition)}
                className="rounded-lg border border-border bg-elevated px-2.5 py-1.5 text-xs outline-none disabled:opacity-40"
              >
                {NOTIFICATION_POSITIONS.map((pos) => (
                  <option key={pos.value} value={pos.value}>
                    {pos.label}
                  </option>
                ))}
              </select>
            </div>

            <p className="text-[11px] leading-relaxed text-ink-muted">
              علاوه بر کادر درون‌برنامه‌ای، در نسخه ویندوز از سیستم اعلان بومی ویندوز (Action Center) و
              در اندروید از نوتیفیکیشن گوشی (همراه با کانال صدا و لرزش) استفاده می‌شود.
            </p>
          </div>

          {/* Digits & Calendar */}
          <div className="space-y-2.5 rounded-xl border border-border bg-surface p-3">
            <div className="font-semibold text-ink">تقویم و اعداد</div>
            <div className="flex items-center justify-between">
              <span className="text-ink">نمایش اعداد</span>
              <select
                value={digitMode}
                onChange={(e) => setDigitMode(e.target.value as 'fa' | 'latn')}
                className="rounded-lg border border-border bg-elevated px-2.5 py-1.5 text-xs outline-none"
              >
                <option value="fa">ارقام فارسی (۱۲۳)</option>
                <option value="latn">ارقام لاتین (123)</option>
              </select>
            </div>
            <label className="flex cursor-pointer items-center justify-between">
              <span className="text-ink">نمایش تاریخ میلادی در کنار شمسی</span>
              <input
                type="checkbox"
                checked={showGregorianAlongside}
                onChange={(e) => setShowGregorianAlongside(e.target.checked)}
                className="h-4 w-4 accent-accent"
              />
            </label>
          </div>

          {/* Windows Desktop Settings — hidden on Android & Web */}
          {isDesktop && (
            <div className="space-y-2.5 rounded-xl border border-border bg-surface p-3">
              <div className="font-semibold text-ink">ویژگی‌های دسکتاپ ویندوز</div>
              <label className="flex cursor-pointer items-center justify-between">
                <span className="text-ink">اجرای خودکار هنگام بوت ویندوز</span>
                <input
                  type="checkbox"
                  checked={autostart}
                  onChange={(e) => void handleToggleAutostart(e.target.checked)}
                  className="h-4 w-4 accent-accent"
                />
              </label>
              <label className="flex cursor-pointer items-center justify-between">
                <span className="text-ink">اجرا در پس‌زمینه (System Tray) برای یادآورها</span>
                <input
                  type="checkbox"
                  checked={minimizeToTray}
                  onChange={(e) => setMinimizeToTray(e.target.checked)}
                  className="h-4 w-4 accent-accent"
                />
              </label>
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink">میان‌بر سراسری یادداشت سریع</span>
                <input
                  dir="ltr"
                  value={quickNoteShortcut}
                  onChange={(e) => setQuickNoteShortcut(e.target.value)}
                  className="w-36 rounded-lg border border-border bg-elevated px-2 py-1 text-center text-xs outline-none"
                />
              </div>
            </div>
          )}

          {/* Export / Import */}
          <div className="space-y-2.5 rounded-xl border border-border bg-surface p-3">
            <div className="font-semibold text-ink">پشتیبان‌گیری و بازیابی کامل (نسخه ۲ با امضای SHA-256)</div>
            <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-elevated px-2.5 py-2">
              <span className="text-[11px] font-medium text-ink">حالت بازیابی پشتیبان:</span>
              <div className="flex rounded-lg bg-muted p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setRestoreMode('merge')}
                  className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                    restoreMode === 'merge' ? 'bg-elevated text-accent shadow-xs' : 'text-ink-muted'
                  }`}
                >
                  ادغام هوشمند
                </button>
                <button
                  type="button"
                  onClick={() => setRestoreMode('replace')}
                  className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                    restoreMode === 'replace' ? 'bg-danger text-white shadow-xs' : 'text-ink-muted'
                  }`}
                >
                  جایگزینی کامل
                </button>
              </div>
            </div>
            {restoreMode === 'replace' && (
              <div className="flex items-start gap-1.5 rounded-lg bg-danger/10 px-2.5 py-1.5 text-[11px] text-danger">
                <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  در حالت جایگزینی کامل، تمام داده‌های فعلی به دقیقاً همان وضعیت فایل پشتیبان برمی‌گردند (یک نسخه ایمنی پیش از جایگزینی ذخیره می‌شود).
                </span>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleExportJson()}
                className="flex min-h-[42px] items-center gap-1.5 rounded-lg border border-border bg-elevated px-3 hover:bg-muted"
              >
                <Download className="h-3.5 w-3.5 text-emerald-600" />
                <span>ذخیره پشتیبان کامل (JSON)</span>
              </button>
              <button
                type="button"
                onClick={() => void handleImportJson()}
                className="flex min-h-[42px] items-center gap-1.5 rounded-lg border border-border bg-elevated px-3 hover:bg-muted"
              >
                <Upload className="h-3.5 w-3.5 text-accent" />
                <span>
                  {restoreMode === 'replace' ? 'بازیابی و جایگزینی کامل' : 'بازیابی و ادغام از JSON'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => void handleImportOneNote()}
                className="flex min-h-[42px] items-center gap-1.5 rounded-lg border border-border bg-elevated px-3 hover:bg-muted"
              >
                <Upload className="h-3.5 w-3.5 text-indigo-600" />
                <span>وارد کردن از OneNote</span>
              </button>
              <button
                type="button"
                onClick={() => void handleExportMarkdown()}
                className="flex min-h-[42px] items-center gap-1.5 rounded-lg border border-border bg-elevated px-3 hover:bg-muted"
              >
                <Download className="h-3.5 w-3.5" />
                <span>خروجی Markdown</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  setTimeout(() => triggerAppPrint('Nota-Document'), 150);
                }}
                className="flex min-h-[42px] items-center gap-1.5 rounded-lg border border-border bg-elevated px-3 hover:bg-muted"
              >
                <Printer className="h-3.5 w-3.5" />
                <span>چاپ / PDF</span>
              </button>
            </div>
          </div>

          {/* GitHub Auto-Update Checker & Installer (Windows & Android) */}
          <div className="space-y-2.5 rounded-xl border border-border bg-surface p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="font-semibold text-ink">به‌روزرسانی خودکار برنامه (GitHub)</div>
              <span className="text-[11px] text-ink-muted" dir="ltr">
                نسخه فعلی: v{typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.1.9'}
              </span>
            </div>
            <label className="flex cursor-pointer items-center justify-between text-[11px]">
              <span className="text-ink">دریافت و نصب خودکار نسخه جدید از گیت‌هاب</span>
              <input
                type="checkbox"
                checked={autoCheck}
                onChange={(e) => {
                  setAutoCheck(e.target.checked);
                  setAutoCheckUpdates(e.target.checked);
                }}
                className="h-4 w-4 accent-accent"
              />
            </label>
            <div className="flex gap-1.5">
              <input
                dir="ltr"
                value={githubRepo}
                onChange={(e) => setGithubRepo(e.target.value)}
                placeholder="AbbasZandi/nota-notes"
                className="min-w-0 flex-1 rounded-lg border border-border bg-elevated px-2.5 py-1.5 text-xs outline-none focus:border-accent"
              />
              <button
                type="button"
                disabled={checkingUpdate || installingManualUpdate}
                onClick={() => void handleCheckUpdates()}
                className="flex shrink-0 items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-white hover:opacity-90 disabled:opacity-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
                <span>بررسی</span>
              </button>
            </div>
            {updateInfo && (
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-[11px] ${
                  updateInfo.status === 'available'
                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : updateInfo.status === 'latest'
                      ? 'bg-accent-soft text-accent'
                      : 'bg-danger/10 text-danger'
                }`}
              >
                <span>
                  {installingManualUpdate
                    ? 'در حال دریافت و اجرای نصاب...'
                    : updateInfo.message}
                </span>
                {updateInfo.status === 'available' &&
                  (updateInfo.assetUrl || updateInfo.releaseUrl) && (
                    <button
                      type="button"
                      disabled={installingManualUpdate}
                      onClick={() => {
                        setInstallingManualUpdate(true);
                        void flushPendingSaves()
                          .then(() => downloadAndInstallAppUpdate(updateInfo))
                          .catch((err) => {
                            setStatusMsg(
                              err instanceof Error ? err.message : 'خطا در نصب خودکار.',
                            );
                          })
                          .finally(() => setInstallingManualUpdate(false));
                      }}
                      className="flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 font-medium text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <ExternalLink className="h-3 w-3" />
                      <span>
                        {isAndroidClient()
                          ? 'دریافت و نصب خودکار APK'
                          : 'دریافت و نصب خودکار (.exe)'}
                      </span>
                    </button>
                  )}
              </div>
            )}
          </div>

          {statusMsg && (
            <div className="rounded-lg bg-accent-soft px-3 py-2 text-accent">{statusMsg}</div>
          )}
        </div>
      </div>
    </div>
  );
};
