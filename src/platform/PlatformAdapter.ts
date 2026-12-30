export interface StorageRecord {
  key: string;
  value: string;
}

export interface SearchHit {
  pageId: string;
  sectionId: string;
  notebookId: string;
  title: string;
  snippet: string;
  updatedAt: string;
  tags: string[];
}

export interface StoragePort {
  init(): Promise<void>;
  getMeta(key: string): Promise<string | null>;
  setMeta(key: string, value: string): Promise<void>;
  getAllItems<T>(collection: string): Promise<T[]>;
  getItem<T>(collection: string, id: string): Promise<T | null>;
  upsertItem<T extends { id: string }>(collection: string, item: T): Promise<void>;
  deleteItem(collection: string, id: string): Promise<void>;
  replaceCollection<T extends { id: string }>(collection: string, items: T[]): Promise<void>;
  checkpoint?(): Promise<void>;
  indexPageFts(
    pageId: string,
    sectionId: string,
    notebookId: string,
    titleNormalized: string,
    bodyNormalized: string,
    tags: string[],
    updatedAt: string,
    deleted: boolean,
  ): Promise<void>;
  deletePageFts(pageId: string): Promise<void>;
  searchFts(
    queryNormalized: string,
    options?: { tag?: string; fromIso?: string; toIso?: string; limit?: number },
  ): Promise<SearchHit[]>;
}

export interface FileSystemPort {
  saveAsset(bytes: Uint8Array, mimeType: string, optimizeImage?: boolean): Promise<{
    hash: string;
    size: number;
    mimeType: string;
    width?: number;
    height?: number;
  }>;
  readAsset(hash: string): Promise<Uint8Array | null>;
  getAssetUrl(hash: string, mimeType: string): Promise<string | null>;
  deleteAsset(hash: string): Promise<void>;
}

export interface SecureStorePort {
  getSecret(account: string): Promise<string | null>;
  setSecret(account: string, secret: string): Promise<void>;
  deleteSecret(account: string): Promise<void>;
}

export interface OAuthLoopbackResult {
  code: string;
  state?: string;
}

export interface OAuthLoopbackPort {
  startAndWait(authUrlBuilder: (redirectUri: string) => string): Promise<{
    code: string;
    state?: string;
    redirectUri: string;
  }>;
}

export interface NotificationSendOptions {
  sound?: boolean;
  tag?: string;
}

export interface NotificationsPort {
  requestPermission(): Promise<boolean>;
  send(title: string, body: string, options?: NotificationSendOptions): Promise<void>;
}

export interface WindowControlsPort {
  getVersion(): Promise<string>;
  minimize(): Promise<void>;
  toggleMaximize(): Promise<void>;
  close(): Promise<void>;
  hideToTray?(): Promise<void>;
}

export interface DialogsPort {
  pickFiles(options?: { accept?: string[]; multiple?: boolean }): Promise<
    Array<{ name: string; mimeType: string; bytes: Uint8Array }>
  >;
  saveFile(defaultName: string, content: Uint8Array | string, filters?: { name: string; extensions: string[] }[]): Promise<boolean>;
}

export interface DesktopIntegrationPort {
  setAutostart(enabled: boolean): Promise<void>;
  isAutostartEnabled(): Promise<boolean>;
  setMinimizeToTray?(enabled: boolean): Promise<void>;
  registerGlobalShortcut(shortcut: string, onTrigger: () => void): Promise<void>;
  unregisterAllShortcuts(): Promise<void>;
}

export interface PlatformAdapter {
  readonly kind: 'tauri-windows' | 'browser';
  storage: StoragePort;
  fileSystem: FileSystemPort;
  secureStore: SecureStorePort;
  openExternalUrl(url: string): Promise<void>;
  oauthLoopback: OAuthLoopbackPort;
  notifications: NotificationsPort;
  windowControls: WindowControlsPort;
  dialogs: DialogsPort;
  desktop: DesktopIntegrationPort;
}
