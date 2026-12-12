// Скачать запись из альбома: a[download] с blob-ссылкой.
import { h } from './screens.js';

export function extFor(mime) { return /mp4|m4a|aac/.test(mime ?? '') ? 'm4a' : /ogg/.test(mime ?? '') ? 'ogg' : 'webm'; }

export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
