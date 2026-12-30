import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Cloud,
  Copy,
  Download,
  Eye,
  EyeOff,
  FolderSync,
  Laptop,
  Lock,
  LogOut,
  Power,
  QrCode,
  RefreshCw,
  ScanLine,
  Settings2,
  ShieldCheck,
  Smartphone,
  Upload,
  Wifi,
  X,
} from 'lucide-react';
import { formatJalaliDate } from '@core/jalali/jalali';
import { parseHostSyncCode } from '@core/sync/HostSyncProvider';
import { isDesktopTauri as checkDesktopTauri } from '@platform/index';
import { useSyncStore } from '@store/useSyncStore';
import { useSettingsStore } from '@store/useSettingsStore';
import { HostQrCode, QrScannerModal } from './QrSyncParts';

interface HostServerStatus {
  running: boolean;
  port: number;
  token: string;
  localUrl: string;
  syncCode: string;
  allUrls?: string[];
}

interface CloudSyncModalProps {
  onExportCloudFile?: () => void;
  onImportCloudFile?: () => void;
  onClose: () => void;
}

export const CloudSyncModal: React.FC<CloudSyncModalProps> = ({
  onExportCloudFile,
  onImportCloudFile,
  onClose,
}) => {
  const {
    providerKind,
    status,
    lastError,
    lastSyncAt,
    lastReport,
    e2eeEnabled,
    e2eePassphrase,
    clientConfig,
    hostUrl,
    hostToken,
    setClientConfig,
    setE2eePassphrase,
    connectOneDrive,
    connectDropbox,
    connectHost,
    disconnectAndClearTokens,
    syncNow,
  } = useSyncStore();
  const { digitMode, autoSync, setAutoSync } = useSettingsStore();

  const isDesktopTauri = checkDesktopTauri();

  const [oneDriveId, setOneDriveId] = useState(clientConfig.oneDriveClientId);
  const [dropboxId, setDropboxId] = useState(clientConfig.dropboxClientId);
  const [passInput, setPassInput] = useState(e2eePassphrase ?? '');
  const [showPass, setShowPass] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [showOAuthIds, setShowOAuthIds] = useState(false);

  const [hostStatus, setHostStatus] = useState<HostServerStatus | null>(null);
  const [selectedHostUrl, setSelectedHostUrl] = useState('');
  const [hostBusy, setHostBusy] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [showQrCode, setShowQrCode] = useState(true);
  const [showQrScanner, setShowQrScanner] = useState(false);
  const [qrToast, setQrToast] = useState<string | null>(null);
  const [firewallMsg, setFirewallMsg] = useState<string | null>(null);
  const [firewallBusy, setFirewallBusy] = useState(false);
  const [syncCodeInput, setSyncCodeInput] = useState(
    hostUrl && hostToken ? `${hostUrl}|${hostToken}` : '',
  );
  const [publicUrlInput, setPublicUrlInput] = useState('');

  useEffect(() => {
    if (!isDesktopTauri) return;
    void (async () => {
      try {
        const { invoke } = await import('@tauri-apps/api/core');
        const st = await invoke<HostServerStatus>('sync_host_status');
        setHostStatus(st);
        if (st.localUrl) setSelectedHostUrl(st.localUrl);
      } catch {
        // ignore outside Tauri
      }
    })();
  }, [isDesktopTauri]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const toggleWindowsHost = async () => {
    if (!isDesktopTauri || hostBusy) return;
    setHostBusy(true);
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      if (hostStatus?.running) {
        const st = await invoke<HostServerStatus>('sync_host_stop');
        setHostStatus(st);
        setSelectedHostUrl('');
      } else {
        const st = await invoke<HostServerStatus>('sync_host_start', {});
        setHostStatus(st);
        setSelectedHostUrl(st.localUrl);
        await connectHost(`http://127.0.0.1:${st.port}`, st.token);
      }
    } finally {
      setHostBusy(false);
    }
  };

  const handleEnsureFirewall = async () => {
    if (!isDesktopTauri || firewallBusy) return;
    setFirewallBusy(true);
    setFirewallMsg(null);
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      const msg = await invoke<string>('sync_ensure_firewall', {
        port: hostStatus?.port ?? 8443,
      });
      setFirewallMsg(msg);
    } catch (err) {
      setFirewallMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setFirewallBusy(false);
    }
  };

  const handleConnectByCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseHostSyncCode(syncCodeInput);
    if (!parsed) {
      setQrToast('فرمت کد نامعتبر است. نمونه: 192.168.1.5:8443|token');
      setTimeout(() => setQrToast(null), 3500);
      return;
    }
    setQrToast(null);
    await connectHost(parsed.url, parsed.token);
  };

  const handleQrDecoded = async (rawValue: string) => {
    setShowQrScanner(false);
    setSyncCodeInput(rawValue);
    const parsed = parseHostSyncCode(rawValue);
    if (!parsed) {
      setQrToast('کد QR اسکن‌شده مربوط به اتصال نوتا نیست.');
      setTimeout(() => setQrToast(null), 3500);
      return;
    }
    setQrToast('در حال اتصال و همگام‌سازی...');
    await connectHost(parsed.url, parsed.token);
    setTimeout(() => setQrToast(null), 3000);
  };

  const saveIds = () => {
    setClientConfig({ oneDriveClientId: oneDriveId.trim(), dropboxClientId: dropboxId.trim() });
  };

  const activeHostBaseUrl =
    publicUrlInput.trim().replace(/\/+$/, '') ||
    selectedHostUrl ||
    hostStatus?.localUrl ||
    '';
  const activeHostCode =
    hostStatus?.running && activeHostBaseUrl
      ? `${activeHostBaseUrl}|${hostStatus.token}`
      : hostStatus?.syncCode ?? '';

  return (
    <div
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
    >
      <div className="animate-modal-pop max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-border bg-elevated p-5 shadow-2xl">
        {/* Header */}
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Cloud className="h-5 w-5 text-accent" />
            <h2 className="text-base font-bold text-ink">همگام‌سازی</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted hover:bg-muted"
            aria-label="بستن"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Minimal Status Card */}
        <div className="mb-4 rounded-xl border border-border bg-surface p-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <CheckCircle2
                className={`h-4 w-4 shrink-0 ${
                  providerKind === 'none'
                    ? 'text-ink-muted'
                    : status === 'error'
                      ? 'text-danger'
                      : 'text-emerald-600'
                }`}
              />
              <span className="truncate font-medium text-ink">
                {providerKind === 'none'
                  ? 'حالت محلی (آفلاین)'
                  : providerKind === 'host'
                    ? 'متصل به هاست ویندوز'
                    : providerKind === 'onedrive'
                      ? 'متصل به OneDrive'
                      : 'متصل به Dropbox'}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {providerKind !== 'none' && (
                <>
                  <button
                    type="button"
                    onClick={() => void syncNow()}
                    disabled={status === 'syncing'}
                    className="flex items-center gap-1 rounded-lg bg-accent px-2.5 py-1.5 font-medium text-white hover:opacity-90 disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 ${status === 'syncing' ? 'animate-spin' : ''}`}
                    />
                    <span>سینک</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void disconnectAndClearTokens()}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-danger/35 text-danger hover:bg-danger/10"
                    title="قطع اتصال"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
            </div>
          </div>

          {lastSyncAt && (
            <div className="mt-2 text-[11px] text-ink-muted">
              آخرین همگام‌سازی: {formatJalaliDate(lastSyncAt, { digitMode, showTime: true })}
              {lastReport
                ? ` • ارسال: ${lastReport.uploadedPages} • دریافت: ${lastReport.downloadedPages}`
                : ''}
            </div>
          )}
          {lastError && (
            <div className="mt-2 rounded-lg bg-danger/10 px-2.5 py-2 text-[11px] leading-relaxed text-danger">
              {lastError}
            </div>
          )}
        </div>

        {/* Main Direct Sync Section (Windows <-> Android via QR) */}
        <div className="mb-4 rounded-xl border border-accent/30 bg-surface p-3.5 text-xs">
          <div className="mb-3 flex items-center gap-1.5 font-semibold text-ink">
            {isDesktopTauri ? (
              <Laptop className="h-4 w-4 text-accent" />
            ) : (
              <Smartphone className="h-4 w-4 text-accent" />
            )}
            <span>
              اتصال مستقیم ویندوز ↔ گوشی (<span dir="ltr" className="whitespace-nowrap">Wi-Fi</span>)
            </span>
          </div>

          {isDesktopTauri && (
            <div className="mb-3 space-y-2.5 rounded-xl border border-border bg-elevated p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-ink">
                  {hostStatus?.running
                    ? `هاست فعال روی پورت ${hostStatus.port}`
                    : 'هاست ویندوز خاموش است'}
                </span>
                <button
                  type="button"
                  disabled={hostBusy}
                  onClick={() => void toggleWindowsHost()}
                  className={`flex items-center gap-1 rounded-lg px-3 py-1.5 text-[11px] font-semibold text-white hover:opacity-90 disabled:opacity-50 ${
                    hostStatus?.running ? 'bg-rose-600' : 'bg-emerald-600'
                  }`}
                >
                  <Power className="h-3.5 w-3.5" />
                  <span>{hostStatus?.running ? 'خاموش' : 'روشن‌کردن هاست'}</span>
                </button>
              </div>

              {hostStatus?.running && (
                <div className="space-y-2.5 border-t border-border/70 pt-2.5">
                  {/* Adapter IP Picker (super helpful when VPN creates extra IPs) */}
                  {(hostStatus.allUrls?.length ?? 0) > 1 && (
                    <div>
                      <div className="mb-1 flex items-center gap-1 text-[10px] text-ink-muted">
                        <Wifi className="h-3 w-3 text-emerald-600" />
                        <span>انتخاب آدرس شبکه (آدرس 192.168 مربوط به Wi-Fi است):</span>
                      </div>
                      <select
                        dir="ltr"
                        value={selectedHostUrl || hostStatus.localUrl}
                        onChange={(e) => setSelectedHostUrl(e.target.value)}
                        className="w-full rounded-lg border border-border bg-surface px-2 py-1.5 text-[11px] outline-none focus:border-accent"
                      >
                        {hostStatus.allUrls?.map((u) => (
                          <option key={u} value={u}>
                            {u}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {showQrCode && (
                    <div className="flex justify-center rounded-xl border border-border bg-surface/60 py-2.5">
                      <HostQrCode value={activeHostCode} size={168} />
                    </div>
                  )}

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setShowQrCode((v) => !v)}
                      className="flex h-8 shrink-0 items-center gap-1 rounded-lg border border-border bg-surface px-2 text-[11px] text-ink hover:bg-muted"
                    >
                      <QrCode className="h-3.5 w-3.5 text-accent" />
                      <span>{showQrCode ? 'مخفی' : 'QR'}</span>
                    </button>
                    <code
                      dir="ltr"
                      className="min-w-0 flex-1 truncate rounded-lg border border-border bg-surface px-2 py-1.5 text-[11px] text-ink"
                    >
                      {activeHostCode}
                    </code>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(activeHostCode);
                        setCopiedCode(true);
                        setTimeout(() => setCopiedCode(false), 1800);
                      }}
                      className="flex h-8 shrink-0 items-center gap-1 rounded-lg bg-accent px-2.5 text-[11px] font-medium text-white hover:opacity-90"
                    >
                      {copiedCode ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>{copiedCode ? 'کپی شد' : 'کپی'}</span>
                    </button>
                  </div>

                  {/* 1-click Windows Defender Firewall allowance */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      disabled={firewallBusy}
                      onClick={() => void handleEnsureFirewall()}
                      className="flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-medium text-emerald-700 hover:bg-emerald-500/20 disabled:opacity-50 dark:text-emerald-300"
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>
                        {firewallBusy
                          ? 'در حال تنظیم فایروال...'
                          : `باز کردن پورت ${hostStatus.port} در فایروال ویندوز`}
                      </span>
                    </button>
                  </div>
                  {firewallMsg && (
                    <div className="rounded-lg bg-accent-soft px-2.5 py-1.5 text-[11px] text-accent">
                      {firewallMsg}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Client Connect Form */}
          <form onSubmit={(e) => void handleConnectByCode(e)} className="space-y-2">
            <button
              type="button"
              onClick={() => setShowQrScanner(true)}
              className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-3 text-xs font-semibold text-white shadow-xs transition-opacity hover:opacity-90"
            >
              <ScanLine className="h-4 w-4" />
              <span>اسکن کد QR برای اتصال سریع</span>
            </button>

            {qrToast && (
              <div className="rounded-lg bg-accent/10 px-2.5 py-1.5 text-[11px] font-medium text-accent">
                {qrToast}
              </div>
            )}

            <div className="flex gap-1.5 pt-0.5">
              <input
                dir="ltr"
                value={syncCodeInput}
                onChange={(e) => setSyncCodeInput(e.target.value)}
                placeholder="192.168.1.5:8443|token"
                className="min-w-0 flex-1 rounded-lg border border-border bg-elevated px-2.5 py-2 text-[11px] outline-none focus:border-accent"
              />
              <button
                type="submit"
                disabled={status === 'syncing' || !syncCodeInput.trim()}
                className="shrink-0 rounded-lg bg-accent px-3 py-2 text-xs font-medium text-white hover:opacity-90 disabled:opacity-40"
              >
                اتصال
              </button>
            </div>
          </form>
        </div>

        {/* Quick Backup / Restore Row */}
        {(onExportCloudFile || onImportCloudFile) && (
          <div className="mb-3 flex gap-2">
            {onExportCloudFile && (
              <button
                type="button"
                onClick={onExportCloudFile}
                className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-medium text-ink hover:bg-muted"
              >
                <Download className="h-3.5 w-3.5 text-emerald-600" />
                <span>خروجی پشتیبان</span>
              </button>
            )}
            {onImportCloudFile && (
              <button
                type="button"
                onClick={onImportCloudFile}
                className="flex min-h-[40px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-border bg-surface px-3 text-xs font-medium text-ink hover:bg-muted"
              >
                <Upload className="h-3.5 w-3.5 text-sky-600" />
                <span>بازیابی پشتیبان</span>
              </button>
            )}
          </div>
        )}

        {/* Collapsible Advanced Settings (Auto-sync, Tunnel/Internet, Cloud, E2EE) */}
        <div className="rounded-xl border border-border text-xs">
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="flex w-full items-center justify-between px-3 py-2.5 text-start font-medium text-ink-muted hover:text-ink"
          >
            <span className="flex items-center gap-1.5">
              <Settings2 className="h-3.5 w-3.5" />
              <span>تنظیمات پیشرفته (اینترنت، ابر، رمزنگاری)</span>
            </span>
            <ChevronDown
              className={`h-4 w-4 transition-transform duration-150 ${
                showAdvanced ? 'rotate-180' : ''
              }`}
            />
          </button>

          {showAdvanced && (
            <div className="space-y-3 border-t border-border p-3">
              <label className="flex cursor-pointer items-center justify-between">
                <span className="text-ink">همگام‌سازی خودکار در پس‌زمینه</span>
                <input
                  type="checkbox"
                  checked={autoSync}
                  onChange={(e) => setAutoSync(e.target.checked)}
                  className="h-4 w-4 accent-accent"
                />
              </label>

              {isDesktopTauri && (
                <div className="space-y-1.5 border-t border-border/60 pt-2.5">
                  <div className="text-[11px] font-medium text-ink">
                    لینک اینترنتی (Tailscale یا Cloudflare Tunnel — اختیاری)
                  </div>
                  <input
                    dir="ltr"
                    value={publicUrlInput}
                    onChange={(e) => setPublicUrlInput(e.target.value)}
                    placeholder="https://your-tunnel.trycloudflare.com"
                    className="w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[11px] outline-none focus:border-accent"
                  />
                  <div className="text-[10px] leading-relaxed text-ink-muted">
                    اگر گوشی متصل نمی‌شود، روی دکمه «باز کردن پورت در فایروال ویندوز» کلیک کنید و مطمئن شوید VPN خاموش است (پورت امن{' '}
                    <code dir="ltr">{hostStatus?.port ?? 8443}</code>).
                  </div>
                </div>
              )}

              {/* Cloud Providers */}
              <div className="space-y-2 border-t border-border/60 pt-2.5">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-ink">
                  <FolderSync className="h-3.5 w-3.5 text-accent" />
                  <span>فضای ابری مستقیم</span>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      saveIds();
                      if (!oneDriveId.trim()) setShowOAuthIds(true);
                      void connectOneDrive();
                    }}
                    className="flex min-h-[36px] flex-1 items-center justify-center rounded-lg bg-blue-600 px-2.5 text-[11px] font-medium text-white hover:bg-blue-700"
                  >
                    OneDrive
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      saveIds();
                      if (!dropboxId.trim()) setShowOAuthIds(true);
                      void connectDropbox();
                    }}
                    className="flex min-h-[36px] flex-1 items-center justify-center rounded-lg bg-indigo-600 px-2.5 text-[11px] font-medium text-white hover:bg-indigo-700"
                  >
                    Dropbox
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setShowOAuthIds((v) => !v)}
                  className="text-[10px] text-ink-muted underline hover:text-ink"
                >
                  {showOAuthIds ? 'بستن Client IDها' : 'تنظیم Client ID (توسعه‌دهنده)'}
                </button>
                {showOAuthIds && (
                  <div className="grid gap-1.5">
                    <input
                      dir="ltr"
                      value={oneDriveId}
                      onChange={(e) => setOneDriveId(e.target.value)}
                      onBlur={saveIds}
                      placeholder="OneDrive Client ID"
                      className="w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[11px] outline-none focus:border-accent"
                    />
                    <input
                      dir="ltr"
                      value={dropboxId}
                      onChange={(e) => setDropboxId(e.target.value)}
                      onBlur={saveIds}
                      placeholder="Dropbox App Key"
                      className="w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[11px] outline-none focus:border-accent"
                    />
                  </div>
                )}
              </div>

              {/* E2EE Passphrase */}
              <div className="space-y-1.5 border-t border-border/60 pt-2.5">
                <div className="flex items-center gap-1.5 text-[11px] font-medium text-ink">
                  <Lock className="h-3.5 w-3.5 text-accent" />
                  <span>رمزنگاری سرتاسری (E2EE)</span>
                </div>
                <div className="flex items-start gap-1.5 text-[10px] text-amber-700 dark:text-amber-300">
                  <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                  <span>در صورت فراموشی رمز، بازیابی یادداشت‌های رمزنگاری‌شده ممکن نیست.</span>
                </div>
                <div className="flex gap-1.5">
                  <div className="relative flex min-w-0 flex-1 items-center">
                    <input
                      type={showPass ? 'text' : 'password'}
                      value={passInput}
                      onChange={(e) => setPassInput(e.target.value)}
                      placeholder={e2eeEnabled ? 'رمز فعال است' : 'رمز عبور اختیاری...'}
                      className="w-full rounded-lg border border-border bg-surface py-1.5 ps-2.5 pe-8 text-[11px] outline-none focus:border-accent"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((v) => !v)}
                      className="absolute end-2 text-ink-muted hover:text-ink"
                    >
                      {showPass ? (
                        <EyeOff className="h-3.5 w-3.5" />
                      ) : (
                        <Eye className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={!passInput.trim()}
                    onClick={() => setE2eePassphrase(passInput.trim() || null)}
                    className="rounded-lg bg-accent px-2.5 py-1.5 text-[11px] font-medium text-white hover:opacity-90 disabled:opacity-40"
                  >
                    اعمال
                  </button>
                  {e2eeEnabled && (
                    <button
                      type="button"
                      onClick={() => {
                        setPassInput('');
                        setE2eePassphrase(null);
                      }}
                      className="rounded-lg border border-danger/40 px-2 py-1.5 text-[11px] text-danger hover:bg-danger/10"
                    >
                      حذف
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {showQrScanner && (
        <QrScannerModal
          onDecoded={(val) => void handleQrDecoded(val)}
          onClose={() => setShowQrScanner(false)}
        />
      )}
    </div>
  );
};
