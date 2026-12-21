export interface EncryptedEnvelope {
  v: 1;
  alg: 'AES-GCM';
  salt: string;
  iv: string;
  ct: string;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

export function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

const derivedKeyCache = new Map<string, Promise<CryptoKey>>();
let sessionSalt: Uint8Array | null = null;
let sessionSaltOwner: string | null = null;

async function deriveAesKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const saltB64 = bytesToBase64(salt);
  const cacheKey = `${passphrase}::${saltB64}`;
  const cached = derivedKeyCache.get(cacheKey);
  if (cached) return cached;

  const promise = (async () => {
    const enc = new TextEncoder();
    const baseKey = await crypto.subtle.importKey(
      'raw',
      enc.encode(passphrase),
      'PBKDF2',
      false,
      ['deriveKey'],
    );
    return crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: toArrayBuffer(salt),
        iterations: 250_000,
        hash: 'SHA-256',
      },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    );
  })();

  if (derivedKeyCache.size >= 64) {
    const firstKey = derivedKeyCache.keys().next().value;
    if (firstKey !== undefined) derivedKeyCache.delete(firstKey);
  }
  derivedKeyCache.set(cacheKey, promise);
  return promise;
}

function getSessionSalt(passphrase: string): Uint8Array {
  if (!sessionSalt || sessionSaltOwner !== passphrase) {
    sessionSalt = crypto.getRandomValues(new Uint8Array(16));
    sessionSaltOwner = passphrase;
  }
  return sessionSalt;
}

export function isEncryptedEnvelope(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('{')) return false;
  try {
    const obj = JSON.parse(trimmed) as Partial<EncryptedEnvelope>;
    return obj.v === 1 && obj.alg === 'AES-GCM' && typeof obj.ct === 'string';
  } catch {
    return false;
  }
}

export async function encryptPayload(plaintext: string, passphrase: string): Promise<string> {
  const salt = getSessionSalt(passphrase);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt);
  const encoded = new TextEncoder().encode(plaintext);
  const ctBuf = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    key,
    encoded,
  );

  const envelope: EncryptedEnvelope = {
    v: 1,
    alg: 'AES-GCM',
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(ctBuf)),
  };
  return JSON.stringify(envelope);
}

export async function decryptPayload(envelopeJson: string, passphrase: string): Promise<string> {
  const parsed = JSON.parse(envelopeJson) as EncryptedEnvelope;
  if (parsed.v !== 1 || parsed.alg !== 'AES-GCM') {
    throw new Error('فرمت داده رمزنگاری‌شده پشتیبانی نمی‌شود.');
  }
  const salt = base64ToBytes(parsed.salt);
  const iv = base64ToBytes(parsed.iv);
  const ct = base64ToBytes(parsed.ct);
  const key = await deriveAesKey(passphrase, salt);
  try {
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: toArrayBuffer(iv) },
      key,
      toArrayBuffer(ct),
    );
    return new TextDecoder().decode(plainBuf);
  } catch {
    throw new Error('رمز عبور رمزنگاری اشتباه است یا داده آسیب دیده است.');
  }
}
