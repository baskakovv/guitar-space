// Шаг video: короткий мультик-урок во встроенном плеере; без сети — карточка «Нужен интернет».
import { h } from '../ui/screens.js';

export function embedUrl(step) {
  if (step.platform === 'rutube') return `https://rutube.ru/play/embed/${encodeURIComponent(step.videoId)}`;
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(step.videoId)}?start=${Math.max(0, Math.floor(step.startSec ?? 0))}`;
}

export async function run(stage, step, app, ui) {
  const offline = navigator.onLine === false;
  if (offline) {
    ui.pose('think');
    stage.append(h('div', { class: 'panel center-panel vid-offline' },
      h('div', { class: 'vid-icon' }, '📡'),
      h('div', { class: 'vid-title' }, 'Нужен интернет'),
      h('div', { class: 'vid-sub' }, step.title)));
    ui.say(app.content.common.needInternet);
    await ui.setNext();
    return { score: null };
  }
  ui.pose('guitar');
  const frame = h('iframe', {
    class: 'vid-frame', src: embedUrl(step), title: step.title, loading: 'lazy',
    allow: 'fullscreen; picture-in-picture; encrypted-media', referrerpolicy: 'strict-origin-when-cross-origin',
  });
  stage.append(h('div', { class: 'vid-wrap' },
    h('div', { class: 'vid-caption' }, `🎬 ${step.title}`),
    h('div', { class: 'vid-box' }, frame)));
  ui.onCancel(() => { frame.src = 'about:blank'; });
  await ui.setNext(); // кнопка видна всегда: видео можно пропустить
  return { score: null };
}
