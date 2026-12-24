const ENC_PREFIX = 'enc:v1:';
/** Shown in place of a value that could not be opened. It must never be saved over the real one. */
export const MASKED = '•••••• (مشفر)';
export const isMasked = (v: string | null | undefined): boolean => Boolean(v && v.includes('••••'));

function base64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin);
}

export async function importWorkspaceKey(base64Key: string): Promise<CryptoKey | null> {
  try {
    const raw = base64ToBytes(base64Key.trim());
    if (raw.byteLength !== 32) return null;
    return await crypto.subtle.importKey('raw', raw, { name: 'AES-GCM' }, false, [
      'encrypt',
      'decrypt',
    ]);
  } catch {
    return null;
  }
}

export async function generateWorkspaceKeyBase64(): Promise<string> {
  const keyBytes = new Uint8Array(32);
  crypto.getRandomValues(keyBytes);
  return bytesToBase64(keyBytes);
}

export async function encryptOrPlain(
  plaintext: string | null | undefined,
  key: CryptoKey | null
): Promise<string | null> {
  const clean = plaintext?.trim();
  if (!clean) return null;
  if (isMasked(clean)) {
    throw new Error('الرقم أو الملاحظات المشفرة لم تُفتح على هذا الجهاز، فلم يتم حفظها. أعد تحميل الصفحة ثم حاول مرة أخرى.');
  }
  if (!key) {
    throw new Error(
      'تعذر تشفير البيانات الحساسة لأن مفتاح تشفير مساحة العمل غير متاح. أعد تحميل الصفحة ثم حاول مرة أخرى.'
    );
  }
  if (clean.startsWith(ENC_PREFIX)) return clean;

  try {
    const iv = new Uint8Array(12);
    crypto.getRandomValues(iv);
    const encoded = new TextEncoder().encode(clean);
    const cipherBuf = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, tagLength: 128 },
      key,
      encoded
    );
    const ivB64 = bytesToBase64(iv);
    const ctB64 = bytesToBase64(new Uint8Array(cipherBuf));
    return `${ENC_PREFIX}${ivB64}:${ctB64}`;
  } catch (err) {
    throw new Error(
      `فشل تشفير البيانات الحساسة وتم إلغاء الحفظ لحماية الخصوصية: ${
        err instanceof Error ? err.message : 'خطأ غير متوقع'
      }`
    );
  }
}

export async function decryptIfEncrypted(
  value: string | null | undefined,
  key: CryptoKey | null
): Promise<string | null> {
  if (!value) return value ?? null;
  if (!value.startsWith(ENC_PREFIX)) return value;
  if (!key) return MASKED;

  try {
    const payload = value.slice(ENC_PREFIX.length);
    const parts = payload.split(':');
    if (parts.length !== 2) return MASKED;
    const iv = base64ToBytes(parts[0]);
    const ciphertext = base64ToBytes(parts[1]);
    const plainBuf = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, tagLength: 128 },
      key,
      ciphertext
    );
    return new TextDecoder().decode(plainBuf);
  } catch {
    return MASKED;
  }
}
