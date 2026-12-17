// Песенник: Guitar Pro 3–8 и MusicXML (через alphaTab) → нейтральная модель ParsedScore (см. план песенника).
// Длительности — в четвертях: у alphaTab четверть = 960 тиков.
const TICKS = 960;
let cp1251 = null;

/** GP5 хранит имена в cp1251, а alphaTab читает их как latin1 («Ìåëîäèÿ»). Чиним только такие строки. */
export function fixMojibake(s) {
  const str = String(s ?? '');
  if (!str) return '';
  const codes = [...str].map((c) => c.codePointAt(0));
  if (codes.some((c) => c > 0xff)) return str;
  const letters = [...str].filter((c) => /\p{L}/u.test(c));
  const high = letters.filter((c) => c.codePointAt(0) >= 0xc0).length;
  if (!letters.length || high * 2 < letters.length) return str;
  try {
    cp1251 ??= new TextDecoder('windows-1251');
    return cp1251.decode(Uint8Array.from(codes));
  } catch { return str; }
}

/** Приём ноты alphaTab: молоточек и сдёргивание — у второй ноты пары, подтяжка — с высотой (в четвертях тона, 4 = тон). */
function techOf(n) {
  const from = n.hammerPullOrigin;
  if (from) return n.realValue > from.realValue ? { tech: 'h' } : n.realValue < from.realValue ? { tech: 'p' } : {};
  const top = n.hasBend ? Math.max(0, ...(n.bendPoints ?? []).map((p) => p.value)) : 0;
  return top > 0 ? { tech: 'b', semis: top >= 3 ? 2 : 1 } : {};
}

const round = (x) => Math.round(x * 1e6) / 1e6;

/** Score alphaTab → ParsedScore. */
export function scoreToModel(score) {
  const masterBars = score.masterBars.map((mb) => ({
    num: mb.timeSignatureNumerator,
    den: mb.timeSignatureDenominator,
    lengthQ: round(mb.calculateDuration() / TICKS),
    repeatStart: Boolean(mb.isRepeatStart),
    repeatCount: mb.repeatCount > 0 ? mb.repeatCount : 0,
    voltas: mb.alternateEndings || 0,
    section: mb.section?.text ? fixMojibake(mb.section.text) : null,
    anacrusis: Boolean(mb.isAnacrusis),
  }));
  const tracks = score.tracks.map((t) => {
    const staff = t.staves[0];
    const notes = [];
    staff.bars.forEach((bar, bi) => {
      bar.voices.forEach((voice, vi) => {
        for (const beat of voice.beats) {
          if (beat.isRest || !beat.notes?.length) continue;
          const lyric = beat.lyrics?.find?.((l) => l) || null;
          for (const n of beat.notes) {
            notes.push({
              bar: bi, atQ: round(beat.playbackStart / TICKS), durQ: round(beat.playbackDuration / TICKS),
              midi: n.realValue, voice: vi, tieDest: Boolean(n.isTieDestination), grace: beat.graceType !== 0,
              lyric: lyric ? fixMojibake(lyric) : null, ...techOf(n),
            });
          }
        }
      });
    });
    return { name: fixMojibake(t.name), drums: Boolean(staff.isPercussion), program: t.playbackInfo?.program ?? 0, notes };
  });
  return { title: fixMojibake(score.title), artist: fixMojibake(score.artist), tempo: score.tempo > 0 ? score.tempo : null, masterBars, tracks };
}

/** Байты файла (.gp*, .xml/.musicxml/.mxl) → ParsedScore. at — модуль alphaTab (loadAlphaTab). */
export function readGuitarPro(bytes, at) {
  let score;
  try { score = at.importer.ScoreLoader.loadScoreFromBytes(bytes, new at.Settings()); } catch (e) { throw new Error('Не получилось прочитать файл', { cause: e }); }
  return scoreToModel(score);
}
