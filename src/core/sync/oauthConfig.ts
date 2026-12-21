export interface OAuthClientConfig {
  oneDriveClientId: string;
  dropboxClientId: string;
}

const CONFIG_STORAGE_KEY = 'yadnameh_oauth_client_config';

export function loadOAuthClientConfig(): OAuthClientConfig {
  const envOneDrive = (import.meta.env.VITE_ONEDRIVE_CLIENT_ID as string | undefined) ?? '';
  const envDropbox = (import.meta.env.VITE_DROPBOX_CLIENT_ID as string | undefined) ?? '';
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<OAuthClientConfig>;
      return {
        oneDriveClientId: parsed.oneDriveClientId || envOneDrive,
        dropboxClientId: parsed.dropboxClientId || envDropbox,
      };
    }
  } catch {
    // ignore
  }
  return { oneDriveClientId: envOneDrive, dropboxClientId: envDropbox };
}

export function saveOAuthClientConfig(config: OAuthClientConfig): void {
  localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config));
}
