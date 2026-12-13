// Первые 10 hex-символов SHA-1 от UTF-8 текста (ключ кэша озвучки).
export async function textHash(text) {
  const buf = await globalThis.crypto.subtle.digest('SHA-1', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 10);
}
/** Полный SHA-1 (hex) байтов файла: ключ песни песенника считается от него. */
export async function bytesHash(bytes) {
  const buf = await globalThis.crypto.subtle.digest('SHA-1', bytes);
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
