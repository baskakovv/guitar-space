// Песенник: нейтральная модель (ParsedScore) → песня движка (формат app/content/songs/*.json) с уровнями 🟢🟡🔴.
// Время внутри — в двенадцатых долях движка (целые «клетки»): так длительности квантуются, а суммы тактов точны.
import { OPEN_STRINGS } from '../core/notes.js';
import { textHash } from '../core/hash.js';
import { loadSong } from '../core/song.js';
import { playOrder, defaultRange } from './form.js';

const G = 12; // клеток в доле
const OPEN = new Set(OPEN_STRINGS.map((s) => `${s.string}-0`));
const MELODY_NAME = /vocal|voice|melod|lead|вокал|мелод|голос|соло/i;

/** midi → 'струна-лад' в первой позиции (лады 0–5): меньше лад, при равенстве тоньше струна; вне 40–69 → null. */
export function fingerOf(midi) {
  let best = null;
  for (const s of OPEN_STRINGS) {
    const fret = midi - s.midi;
    if (fret < 0 || fret > 5) continue;
    if (!best || fret < best.fret || (fret === best.fret && s.string < best.string)) best = { string: s.string, fret };
  }
  return best ? `${best.string}-${best.fret}` : null;
}

function noteCost(midi, known) {
  const sf = fingerOf(midi);
  if (!sf) return 10;
  const [string, fret] = sf.split('-').map(Number);
  if (string <= 3) return fret === 0 || known.has(sf) ? 0 : fret <= 3 ? 1 : 3;
  if (string === 4) return known.has(sf) ? 2 : 3;
  return known.has(sf) ? 5 : 6;
}
/** Лучший сдвиг тональности для мелодии: {shift, cost, folded}. Перебор −12…+12 вокруг октавы, где середина
 *  мелодии ближе всего к струнам 1–3 (мелодия, записанная высоко или низко, сначала переносится октавами).
 *  При равенстве — меньший |сдвиг|, затем вверх. */
export function chooseShift(midis, known = OPEN) {
  const sorted = [...midis].sort((a, b) => a - b);
  const base = sorted.length ? 12 * Math.round((62 - sorted[sorted.length >> 1]) / 12) : 0;
  let best = null;
  for (let shift = base - 12; shift <= base + 12; shift++) {
    let cost = 0, folded = 0;
    for (const m of midis) { const c = noteCost(m + shift, known); cost += c; if (c === 10) folded++; }
    const better = !best || cost < best.cost || (cost === best.cost && (Math.abs(shift) < Math.abs(best.shift) || (Math.abs(shift) === Math.abs(best.shift) && shift > 0)));
    if (better) best = { shift, cost, folded };
  }
  return best;
}

const mean = (xs) => xs.reduce((s, v) => s + v, 0) / (xs.length || 1);
/** Доля ударов (начал нот) с ровно одной нотой: у одноголосной мелодии ~1, у аккордов и «мелодия + перебор» — ниже. */
function monoShare(notes, start) {
  const c = new Map();
  for (const x of notes) if (!x.grace) c.set(start(x), (c.get(start(x)) ?? 0) + 1);
  return c.size ? [...c.values()].filter((v) => v === 1).length / c.size : 0;
}
const startQ = (x) => `${x.bar}:${Math.round(x.atQ * 1e4)}`;
/**
 * Мелодия-голос: если у дорожки есть голос 0 и другие голоса, голос 0 выше их по средней высоте и почти одноголосный
 * (≥85% ударов с одной нотой) — это и есть мелодия, остальные голоса (бас, перебор) не нужны. Иначе null.
 */
function voiceMelody(notes) {
  const ng = notes.filter((x) => !x.grace);
  const v0 = ng.filter((x) => !x.voice), rest = ng.filter((x) => x.voice > 0);
  if (!v0.length || !rest.length) return null;
  if (mean(v0.map((x) => x.midi)) <= mean(rest.map((x) => x.midi))) return null;
  return monoShare(v0, startQ) >= 0.85 ? v0 : null;
}
/**
 * Линия мелодии из нот куска (S/E в клетках, форшлаги не учитываются) → {line, accomp}; accomp — сколько ударов сочтено перебором.
 * 1) Мелодия-голос (см. voiceMelody) — берём голос 0 как есть.
 * 2) Иначе «небо с удержанием»: на каждом ударе кандидат — самая высокая нота; если прошлая нота мелодии ещё звучит
 *    (её конец по записанной длительности позже начала удара) и она выше кандидата — удар пропускаем (перебор под мелодией).
 * 3) В любительских табах у всех нот одна длительность (восьмая), удержания нет. Тогда: удар на слабой доле (не на границе доли),
 *    нота которого ниже и предыдущей ноты мелодии, и следующего удара (если он есть) не меньше чем на кварту (5 п/т) — перебор.
 *    Мелодию восьмыми без скачков и сильные доли правило не трогает.
 */
function melodyLine(raw, byVoice) {
  const ng = raw.filter((x) => !x.grace);
  const src = byVoice ? ng.filter((x) => !x.voice) : ng;
  const byS = new Map();
  for (const x of src) { const c = byS.get(x.S); if (!c || x.midi > c.midi) byS.set(x.S, x); }
  const beats = [...byS.values()].sort((a, b) => a.S - b.S);
  let accomp = new Set(ng.filter((x) => !byS.has(x.S)).map((x) => x.S)).size; // удары только чужих голосов
  if (byVoice) return { line: beats, accomp };
  const line = [];
  beats.forEach((x, i) => {
    const prev = line[line.length - 1], next = beats[i + 1];
    if (prev && prev.E > x.S && prev.midi > x.midi) { accomp++; return; }
    if (prev && x.S % G !== 0 && x.midi <= prev.midi - 5 && (!next || x.midi <= next.midi - 5)) { accomp++; return; }
    line.push(x);
  });
  return { line, accomp };
}

/**
 * Дорожка мелодии. Порядок признаков (от самого надёжного к самому слабому):
 * имя (вокал/мелодия) → есть слова песни (lyric: слоги привязаны только к мелодии) → одноголосность
 * (аккомпанемент аккордами и «мелодия+перебор» отсеиваются; бас тоже одноголосный, но ниже) → средняя высота верхнего голоса.
 * Высота идёт последней: аккорды выше мелодии иначе всегда побеждали бы. Барабаны и пустые дорожки не берём.
 */
export function pickMelodyTrack(model) {
  const cand = model.tracks.map((t, i) => ({ t, i })).filter(({ t }) => !t.drums && t.notes.length);
  if (!cand.length) return 0;
  const named = cand.find(({ t }) => MELODY_NAME.test(t.name));
  if (named) return named.i;
  const withWords = cand.filter(({ t }) => t.notes.some((x) => x.lyric));
  const pool = withWords.length ? withWords : cand;
  const info = pool.map((c) => {
    const eff = voiceMelody(c.t.notes) ?? c.t.notes;
    const tops = new Map();
    for (const x of eff) { if (x.grace) continue; const k = startQ(x), cur = tops.get(k); if (cur === undefined || x.midi > cur) tops.set(k, x.midi); }
    return { ...c, mono: monoShare(eff, startQ), mean: mean([...tops.values()]) };
  });
  // «одноголосной» считаем дорожку с долей ≥0.8; из них — самая высокая; если таких нет — самая одноголосная
  const mono = info.filter((c) => c.mono >= 0.8);
  if (mono.length) return mono.sort((a, b) => b.mean - a.mean)[0].i;
  return info.sort((a, b) => b.mono - a.mono || b.mean - a.mean)[0].i;
}

/** Ключ песни песенника: 'custom:' + 10 hex SHA-1 от «хеш файла | дорожка | кусок». */
export async function songKey(fileHash, track, [from, to]) {
  return `custom:${await textHash(`${fileHash}|${track}|${from}-${to}`)}`;
}

const plural = (n, one, few, many) => { const m = n % 100, d = n % 10; return m >= 11 && m <= 14 ? many : d === 1 ? one : d >= 2 && d <= 4 ? few : many; };
/** Строка папе: что упростили (только ненулевые пункты). */
export function reportText(r) {
  const out = [];
  if (r.folded) out.push(`${r.folded} ${plural(r.folded, 'нота перенесена', 'ноты перенесены', 'нот перенесено')} на октаву`);
  if (r.grace) out.push(`${r.grace} ${plural(r.grace, 'форшлаг убран', 'форшлага убраны', 'форшлагов убрано')}`);
  if (r.cut) out.push(`${r.cut} ${plural(r.cut, 'нота обрезана', 'ноты обрезаны', 'нот обрезано')} на тактовой черте`);
  if (r.bass) out.push(`${r.bass} ${plural(r.bass, 'басовая нота убрана', 'басовые ноты убраны', 'басовых нот убрано')}`);
  if (r.accomp) out.push(`${r.accomp} ${plural(r.accomp, 'нота перебора убрана', 'ноты перебора убраны', 'нот перебора убрано')}`);
  if (r.rebar) out.push('такты другого размера переложены');
  if (r.tracksDropped) out.push('ударные заменены метрономом');
  return out.length ? out.join(' · ') : 'Ничего упрощать не пришлось';
}

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const r6 = (x) => Math.round(x * 1e6) / 1e6;

/**
 * Модель → {song, report}. opts: fileName, fileHash, track?, range?, shift?, extras?, known?, dateISO.
 * Бросает, только если в выбранном куске у дорожки нет ни одной ноты.
 */
export async function buildSong(model, opts) {
  const { fileName = '', fileHash = '', known = OPEN, dateISO = '' } = opts;
  const report = { grace: 0, folded: 0, cut: 0, rebar: 0, tied: 0, tracksDropped: 0, bass: 0, accomp: 0 };
  const order = playOrder(model.masterBars);
  if (!order.length) throw new Error('В файле нет тактов');
  const track = opts.track ?? pickMelodyTrack(model);
  const range = opts.range ?? defaultRange(model, order, track);
  const seg = order.slice(range[0], range[1] + 1);
  // основной размер куска — самый частый по числу тактов (затакт часто записан отдельным коротким размером, 1/4 перед 3/4)
  const freq = new Map();
  for (const bi of seg) { const b = model.masterBars[bi]; const k = `${b.num}/${b.den}`; freq.set(k, (freq.get(k) ?? 0) + 1); }
  const [num, den] = [...freq.entries()].reduce((a, e) => (e[1] > a[1] ? e : a))[0].split('/').map(Number);
  const beatQ = 4 / den;
  const cells = (q) => Math.round((q / beatQ) * G);
  const B = num * G;
  // затакт: первый такт песни короче основного такта (флаг файла не нужен и не достаточен)
  const firstCells = cells(model.masterBars[seg[0]].lengthQ);
  const short0 = range[0] === 0 && seg[0] === 0 && seg.length > 1 && firstCells > 0 && firstCells < B;

  // начало каждого такта куска в клетках; сколько тактов другого размера
  const startC = [];
  let acc = 0;
  seg.forEach((bi, k) => {
    startC.push(acc);
    const len = cells(model.masterBars[bi].lengthQ);
    if (!(k === 0 && short0) && len !== B) report.rebar++;
    acc += len;
  });
  const total = acc;
  const P = short0 ? startC[1] : 0;
  const posOf = (bar) => { const out = []; seg.forEach((bi, k) => { if (bi === bar) out.push(k); }); return out; };
  const segNotes = (t) => {
    const out = [];
    const byBar = new Map();
    for (const x of t.notes) { if (!byBar.has(x.bar)) byBar.set(x.bar, []); byBar.get(x.bar).push(x); }
    for (const [bar, list] of byBar) for (const k of posOf(bar)) for (const x of list) out.push({ ...x, S: startC[k] + cells(x.atQ), E: startC[k] + cells(x.atQ + x.durQ) });
    return out.sort((a, b) => a.S - b.S || b.midi - a.midi);
  };

  // ---- мелодия: верхний голос, лиги, форшлаги, бас, монофония ----
  const mt = model.tracks[track];
  const raw = segNotes(mt);
  report.grace = raw.filter((x) => x.grace).length;
  const ml = melodyLine(raw, voiceMelody(mt.notes) !== null);
  let line = ml.line;
  report.accomp = ml.accomp;
  const poly = raw.length > line.length * 1.1 || mt.notes.some((x) => x.voice > 0);
  if (poly && line.length > 4) {
    const sorted = line.map((x) => x.midi).sort((a, b) => a - b), med = sorted[sorted.length >> 1];
    const keep = line.filter((x) => x.midi >= med - 10);
    report.bass = line.length - keep.length;
    line = keep;
  }
  const mel = [];
  for (const x of line) {
    const last = mel[mel.length - 1];
    if (x.tieDest && last && last.midi === x.midi && Math.abs(last.E - x.S) <= 1) { last.E = Math.max(last.E, x.E); report.tied++; continue; }
    mel.push({ S: x.S, E: Math.max(x.E, x.S + 1), midi: x.midi, syl: x.lyric || null, tech: x.tech ?? null, semis: x.semis ?? null });
  }
  for (let i = 0; i < mel.length; i++) { const nx = mel[i + 1]; if (nx && mel[i].E > nx.S) mel[i].E = nx.S; if (mel[i].E > total) mel[i].E = total; }
  const melody = mel.filter((x) => x.E > x.S && x.S < total);
  if (!melody.length) throw new Error('В этом куске у дорожки нет нот');

  // ---- тональность и аппликатура ----
  const shift = opts.shift ?? chooseShift(melody.map((x) => x.midi), known).shift;
  for (const x of melody) {
    let m = x.midi + shift;
    if (!fingerOf(m)) { report.folded++; while (m > 69) m -= 12; while (m < 40) m += 12; if (!fingerOf(m)) m = m > 69 ? m - 12 : m; }
    x.m = m; x.sf = fingerOf(m);
  }
  // приём оставляем, только если на нашем грифе он выходит: та же струна, верное направление; подтянуть открытую струну нельзя
  melody.forEach((x, i) => {
    if (!x.tech) return;
    const [s, f] = x.sf.split('-').map(Number), prev = melody[i - 1], [ps, pf] = prev ? prev.sf.split('-').map(Number) : [0, 0];
    const ok = x.tech === 'b' ? f > 0 : prev && prev.E >= x.S && s === ps && (x.tech === 'h' ? f > pf : f < pf);
    if (!ok) x.tech = null;
  });
  const distinct = [...new Set(melody.map((x) => x.m))].sort((a, b) => a - b);
  const greenSf = (m) => ['3-0', '2-0', '1-0'][Math.floor((distinct.indexOf(m) * 3) / distinct.length)];

  // ---- такты: затакт P, дальше по B клеток; ноты через черту обрезаются ----
  const bounds = [];
  if (P > 0) bounds.push([0, P]);
  for (let a = P; a < total; a += B) bounds.push([a, a + B]);
  const mkBars = (sfOf, techs) => bounds.map(([a, b]) => {
    const bar = [];
    let cur = a;
    for (const x of melody) {
      if (x.S < a || x.S >= b) continue;
      if (x.S > cur) bar.push({ rest: true, d: (x.S - cur) / G });
      const e = Math.min(x.E, b);
      const note = { sf: sfOf(x), d: (e - x.S) / G }; // без округления: сумма долей такта должна сойтись точно
      if (x.syl) note.syl = x.syl;
      if (techs && x.tech) { note.tech = x.tech; if (x.tech === 'b') note.semis = x.semis ?? 2; }
      bar.push(note);
      cur = e;
    }
    if (cur < b) bar.push({ rest: true, d: (b - cur) / G });
    return bar;
  });
  report.cut = melody.filter((x) => bounds.some(([, b]) => x.S < b && x.E > b)).length;
  const yellow = mkBars((x) => x.sf, true);
  const green = mkBars((x) => greenSf(x.m));

  // ---- темп: считаем в четвертях, пишем в долях движка ----
  const orig = model.tempo > 0 ? model.tempo : 90;
  const fast = melody.filter((x) => ((x.E - x.S) / G) * beatQ <= 0.25 + 1e-9).length / melody.length > 0.2;
  const yq = fast ? 50 : clamp(Math.round(orig * 0.6), 50, 80), rq = Math.min(Math.round(orig), 100);
  const toBeat = (q) => Math.round((q * den) / 4);

  // ---- подыгрывание: остальные не ударные дорожки, октавами целиком ----
  const others = model.tracks.map((t, i) => ({ t, i })).filter(({ t, i }) => i !== track && t.notes.length);
  report.tracksDropped = others.filter(({ t }) => t.drums).length;
  const extras = opts.extras ?? others.filter(({ t }) => !t.drums).map(({ i }) => i);
  const extra = extras.map((i) => {
    const t = model.tracks[i];
    const ns = segNotes(t).filter((x) => !x.grace && x.S < total);
    if (!ns.length) return null;
    let oct = 0;
    const lo = Math.min(...ns.map((x) => x.midi + shift));
    while (lo + oct < 40) oct += 12;
    const bars = bounds.map(() => []);
    for (const x of ns) {
      const bi = bounds.findIndex(([a, b]) => x.S >= a && x.S < b);
      if (bi < 0) continue;
      let m = x.midi + shift + oct;
      while (m > 84) m -= 12;
      bars[bi].push({ at: r6((x.S - bounds[bi][0]) / G), d: r6(Math.max(1, x.E - x.S) / G), midi: m });
    }
    return { name: t.name, bars };
  }).filter(Boolean);

  const title = (model.title || String(fileName).replace(/\.[^.]+$/, '') || 'Песня').trim();
  const song = {
    id: await songKey(fileHash, track, range),
    title, meter: [num, den], key: '',
    tempo: { green: toBeat(yq), yellow: toBeat(yq), red: toBeat(rq) },
    pickup: P > 0,
    bars: { green, yellow, red: yellow.map((bar) => bar.map((x) => ({ ...x }))) },
    accompaniment: { melody: 'yellow', melodyShift: 12, bass: false, pad: [] },
    extra,
    custom: true, source: fileName, dateISO, onShelf: false, isNew: true,
    settings: { track, range: [...range], shift, extras: [...extras] },
  };
  // песню проверяет сам движок: то, что он не примет, папа не сохранит и Фёдору не попадёт
  try { loadSong(structuredClone(song)); } catch (e) { throw new Error('Эту часть не получилось собрать в песню — попробуйте другой кусок или дорожку', { cause: e }); }
  return { song, report };
}
