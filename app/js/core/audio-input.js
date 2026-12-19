// Вход звука: микрофон планшета или звуковая карта (выбор папы). Чистая логика для Папиной панели.
import { OPEN_STRINGS, midiToName } from './notes.js';
const SKIP = new Set(['default', 'communications']); // псевдо-входы Chrome: дублируют настоящие

/** devices — navigator.mediaDevices.enumerateDevices(); current — settings.inputId. → [{id, label, on}], первым — микрофон планшета (id null). */
export function inputChoices(devices, current) {
  const ins = (devices ?? []).filter((d) => d.kind === 'audioinput' && !SKIP.has(d.deviceId));
  return [
    { id: null, label: '🎤 Микрофон планшета', on: current == null },
    ...ins.map((d, i) => ({ id: d.deviceId, label: `🎸 ${d.label || `Вход ${i + 1}`}`, on: d.deviceId === current })),
  ];
}

/** Что слышит Аккордий: mic.input ('builtin' | 'cable' | 'fallback' | null) и имя выбранного входа. */
export function inputStatus(input, label) {
  if (input === 'cable') return `🎸 Звуковая карта: ${label || 'выбранный вход'}`;
  if (input === 'fallback') return `⚠️ Карта «${label || 'выбранный вход'}» не найдена — слушаю микрофон планшета`;
  if (input === 'builtin') return '🎤 Микрофон планшета';
  return '🎤 Микрофон ещё не включён';
}

/** Полоска уровня в проверке звука под карту: rms → 'low' (тише −45 дБ), 'ok', 'hot' (громче −6 дБ — убавить громкость записи на карте). */
export function levelZone(rms) {
  const db = rms > 0 ? 20 * Math.log10(rms) : -Infinity;
  return db < -45 ? 'low' : db > -6 ? 'hot' : 'ok';
}
/** Что узнал Аккордий: открытая струна — по номеру, иначе нота. */
export function heardText(midi) {
  const s = OPEN_STRINGS.find((o) => o.midi === midi);
  const n = midiToName(midi);
  return s ? `Слышу ${s.string}-ю струну (${n.solfege})` : `Слышу ноту ${n.solfege}${n.sharp ? '♯' : ''} (${n.latin})`;
}

const SIGNAL_RMS = 0.003; // ≈ −50 дБ: тише — считаем, что в канале тишина
/** Пиковые уровни (rms) каналов входа за пробу → где звук гитары, словами (панель ?mic=1). */
export function channelVerdict(peaks) {
  const has = (x) => x > SIGNAL_RMS;
  if (peaks.length < 2) return `Один канал (моно): ${has(peaks[0]) ? 'звук есть' : 'тишина'}`;
  const [l, r] = peaks;
  if (!has(l) && !has(r)) return 'Тишина в обоих каналах';
  const db = 20 * Math.log10(Math.max(l, 1e-9) / Math.max(r, 1e-9));
  if (db > 20) return 'Звук только в ЛЕВОМ канале';
  if (db < -20) return 'Звук только в ПРАВОМ канале';
  return 'Звук в обоих каналах';
}

/** Дорожка микрофона (MediaStreamTrack) → имя, жива ли, каналы и частота (панель ?mic=1). */
export function trackLine(track) {
  if (!track) return 'нет (микрофон не включён)';
  const name = track.label || 'без имени';
  if (track.readyState === 'ended') return `${name} · ОТКЛЮЧЁН`;
  const st = track.getSettings?.() ?? {};
  return [name, 'работает', track.muted ? 'нет данных (muted)' : null,
    st.channelCount ? `${st.channelCount} кан.` : null, st.sampleRate ? `${st.sampleRate} Гц` : null].filter(Boolean).join(' · ');
}
