// Прогон папки с файлами песен через песенник: node tools/songbook_corpus.mjs <папка>
// Одна строка на файл: номер по алфавиту (названий не печатаем), расширение, дорожка, сдвиг, такты, мс, что упрощено.
import { readFileSync, readdirSync } from 'node:fs';
import { join, extname } from 'node:path';
import { loadAlphaTab } from '../app/js/songbook/alphatab.js';
import { readGuitarPro } from '../app/js/songbook/gp-read.js';
import { readMidi } from '../app/js/songbook/midi-read.js';
import { buildSong, pickMelodyTrack, reportText } from '../app/js/songbook/arrange.js';
import { bytesHash } from '../app/js/core/hash.js';
import { loadSong, LEVELS } from '../app/js/core/song.js';

const dir = process.argv[2];
if (!dir) { console.error('Укажите папку: node tools/songbook_corpus.mjs <папка>'); process.exit(2); }
const EXT = /\.(gp[345x]?|gp|mid|midi|xml|musicxml|mxl)$/i;
const NAMED = /vocal|voice|melod|lead|вокал|мелод|голос|соло/i;
const at = await loadAlphaTab();
const files = readdirSync(dir).filter((f) => EXT.test(f)).sort();
let bad = 0, slowest = 0;
for (const [i, f] of files.entries()) {
  const ext = extname(f).slice(1).toLowerCase();
  const t0 = performance.now();
  try {
    const bytes = new Uint8Array(readFileSync(join(dir, f)));
    const model = /^midi?$/.test(ext) ? readMidi(bytes, 'песня') : readGuitarPro(bytes, at);
    const track = pickMelodyTrack(model);
    const { song, report } = await buildSong(model, { fileName: `file.${ext}`, fileHash: await bytesHash(bytes), dateISO: '2026-12-13' });
    for (const lv of LEVELS) loadSong({ ...song, bars: { ...song.bars, [lv]: song.bars[lv] } });
    loadSong(song);
    const ms = Math.round(performance.now() - t0);
    slowest = Math.max(slowest, ms);
    const t = model.tracks[track];
    const by = NAMED.test(t.name) ? 'по имени' : 'по высоте';
    const len = song.settings.range[1] - song.settings.range[0] + 1;
    console.log(`OK  #${String(i + 1).padStart(2)} ${ext.padEnd(4)} дорожка ${track + 1}/${model.tracks.length} prog ${t.program} нот ${t.notes.length} ${by} · сдвиг ${song.settings.shift} · ${song.meter.join('/')} · тактов ${len}${song.pickup ? ' +затакт' : ''} · темп ${song.tempo.yellow}/${song.tempo.red} · ${ms} мс · ${reportText(report)}`);
  } catch (e) {
    bad++;
    console.log(`ERR #${String(i + 1).padStart(2)} ${ext.padEnd(4)} · ${e.message}${e.cause ? ` (${e.cause.message})` : ''}`);
  }
}
console.log(`ИТОГО: ${files.length - bad} OK, ${bad} ERR, самый долгий ${slowest} мс`);
process.exit(bad ? 1 : 0);
