import { getPlatform, isAndroidUserAgent, isDesktopTauri, isTauriRuntime } from '@platform/index';

export const DEFAULT_GITHUB_REPO = 'AbbasZandi/nota-notes';

const AUTO_CHECK_KEY = 'nota_auto_check_updates';
const REPO_KEY = 'nota_github_repo';

declare global {
  interface Window {
    NotaAndroidUpdater?: {
      downloadAndInstallApk: (apkUrl: string, versionLabel: string) => void;
    };
  }
}

export interface GitHubReleaseAsset {
  name: string;
  browser_download_url: string;
  size: number;
}

export interface UpdateCheckResult {
  status: 'available' | 'latest' | 'error';
  currentVersion: string;
  latestVersion?: string;
  releaseUrl?: string;
  assetUrl?: string;
  assetName?: string;
  isDirectBinary?: boolean;
  notes?: string;
  message: string;
}

export function getSavedGithubRepo(): string {
  try {
    return localStorage.getItem(REPO_KEY)?.trim() || DEFAULT_GITHUB_REPO;
  } catch {
    return DEFAULT_GITHUB_REPO;
  }
}

export function setSavedGithubRepo(repo: string): void {
  try {
    localStorage.setItem(REPO_KEY, repo.trim() || DEFAULT_GITHUB_REPO);
  } catch {
    // ignore storage errors
  }
}

export function getAutoCheckUpdates(): boolean {
  try {
    const v = localStorage.getItem(AUTO_CHECK_KEY);
    return v === null ? true : v === 'true';
  } catch {
    return true;
  }
}

export function setAutoCheckUpdates(enabled: boolean): void {
  try {
    localStorage.setItem(AUTO_CHECK_KEY, String(enabled));
  } catch {
    // ignore storage errors
  }
}

export function isAndroidClient(): boolean {
  return isAndroidUserAgent();
}

export function compareVersions(a: string, b: string): number {
  const pa = a
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const pb = b
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const da = pa[i] ?? 0;
    const db = pb[i] ?? 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

function pickBestAsset(assets: GitHubReleaseAsset[] | undefined): GitHubReleaseAsset | undefined {
  if (!assets || assets.length === 0) return undefined;
  if (isAndroidClient()) {
    return assets.find((a) => a.name.toLowerCase().endsWith('.apk'));
  }
  return (
    assets.find(
      (a) => a.name.toLowerCase().includes('setup') && a.name.toLowerCase().endsWith('.exe'),
    ) ??
    assets.find((a) => a.name.toLowerCase().endsWith('.msi')) ??
    assets.find((a) => a.name.toLowerCase().endsWith('.exe'))
  );
}

export async function checkForAppUpdate(repoInput?: string): Promise<UpdateCheckResult> {
  const repo = (repoInput ?? getSavedGithubRepo())
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\/+$/, '');

  const fallbackVersion = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.1.9';
  const currentVersion = (
    await (isTauriRuntime()
      ? getPlatform().windowControls.getVersion().catch(() => fallbackVersion)
      : Promise.resolve(fallbackVersion))
  ).replace(/^v/i, '');

  if (!repo || !repo.includes('/')) {
    return {
      status: 'error',
      currentVersion,
      message: 'لطفاً آدرس مخزن گیت‌هاب را به شکل username/repo وارد کنید.',
    };
  }

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    let res: Response;
    try {
      res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json' },
        signal: ctrl.signal,
      });
    } finally {
      clearTimeout(timer);
    }

    if (!res.ok) {
      return {
        status: 'error',
        currentVersion,
        message: `پاسخ نامعتبر از GitHub (${res.status})`,
      };
    }

    const data = (await res.json()) as {
      tag_name?: string;
      html_url?: string;
      body?: string;
      assets?: GitHubReleaseAsset[];
    };

    const latestVersion = (data.tag_name ?? '').replace(/^v/i, '');
    const releaseUrl = data.html_url ?? `https://github.com/${repo}/releases/latest`;
    const bestAsset = pickBestAsset(data.assets);

    if (latestVersion && compareVersions(latestVersion, currentVersion) > 0) {
      return {
        status: 'available',
        currentVersion,
        latestVersion,
        releaseUrl,
        assetUrl: bestAsset?.browser_download_url ?? releaseUrl,
        assetName: bestAsset?.name,
        isDirectBinary: Boolean(bestAsset),
        notes: data.body?.trim().slice(0, 180) || undefined,
        message: `نسخه جدید ${latestVersion} آماده نصب است (نسخه فعلی: ${currentVersion}).`,
      };
    }

    return {
      status: 'latest',
      currentVersion,
      latestVersion: latestVersion || currentVersion,
      releaseUrl,
      message: `برنامه به‌روز است (نسخه ${currentVersion}).`,
    };
  } catch (err) {
    return {
      status: 'error',
      currentVersion,
      message: err instanceof Error ? err.message : 'خطا در بررسی به‌روزرسانی.',
    };
  }
}

/**
 * Automatically downloads the release binary (.exe/.msi on Windows, .apk on Android)
 * from GitHub Releases in the background and launches the native OS installer.
 */
export async function downloadAndInstallAppUpdate(update: UpdateCheckResult): Promise<void> {
  const targetUrl = update.assetUrl ?? update.releaseUrl;
  if (!targetUrl) return;

  // Flush SQLite WAL before handing off to OS installer so zero data is ever lost
  await getPlatform().storage.checkpoint?.().catch(() => {});

  // Android native APK download + PackageInstaller via MainActivity bridge
  if (
    isAndroidClient() &&
    update.isDirectBinary &&
    typeof window !== 'undefined' &&
    window.NotaAndroidUpdater
  ) {
    window.NotaAndroidUpdater.downloadAndInstallApk(targetUrl, update.latestVersion ?? '');
    return;
  }

  // Windows Desktop native background download + NSIS installer launch via Tauri Rust command
  if (isDesktopTauri() && update.isDirectBinary) {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('download_and_install_windows_update', {
      url: targetUrl,
      fileName: update.assetName || `nota_${update.latestVersion ?? 'latest'}_x64-setup.exe`,
    });
    return;
  }

  // Web browser / fallback
  await getPlatform().openExternalUrl(targetUrl);
}
