// Песенник: послушать песню прямо на карточке у папы (оркестр плюс партия Фёдора) — без дорожки и микрофона.
import { createTransport } from '../audio/scheduler.js';
import { unlockAudio } from '../audio/context.js';
import { timeline, orchestra } from '../core/song.js';
import { scheduleItems } from '../steps/song-logic.js';

/** previewSong(app, song, level, {onEnd}) → { stop() }. Звук через synth (мастер-шина): ?silent=1 его глушит. */
export function previewSong(app, song, level, { onEnd } = {}) {
  const { ctx, synth } = app.audio;
  try { unlockAudio(); } catch { /* ignore */ }
  const tempo = song.tempo[level];
  const tl = timeline(song, level);
  const items = scheduleItems({ orch: orchestra(song, level), events: tl.events, kidPlays: true });
  const play = (it, when) => {
    const sec = (it.dur * 60) / tempo;
    if (it.kind === 'click') synth.click(when, it.accent);
    else synth.pluck(it.midi, when, { gain: it.gain, dur: Math.min(1.8, Math.max(0.4, sec)) });
  };
  const transport = createTransport(ctx, { tempo });
  transport.start(items.map((it) => ({ beat: it.beat, play: (when) => play(it, when) })), 0.3);
  let done = false;
  const finish = () => { if (done) return; done = true; clearTimeout(timer); transport.stop(); onEnd?.(); };
  const timer = setTimeout(finish, (tl.totalBeats * 60000) / tempo + 1200);
  return { stop: finish };
}
