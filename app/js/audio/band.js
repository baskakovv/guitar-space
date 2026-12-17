// Музыканты оркестра: записи из audio/band (собраны tools/build_band.py). Играют через общий синтезатор: та же шина, лимитер и отмена.
import { midiToFreq } from '../core/notes.js';
import { RING } from '../core/band.js';

const QUIET = 0.02; // тише двух сотых пика — ещё тишина перед звуком

/** Сколько секунд тишины в начале записи: mp3 добавляет её сам, а барабан должен попасть точно в долю. */
function leadIn(buffer) {
  const d = buffer.getChannelData(0), n = Math.min(d.length, Math.floor(buffer.sampleRate * 0.2));
  let peak = 0;
  for (let i = 0; i < d.length; i += 4) peak = Math.max(peak, Math.abs(d[i]));
  for (let i = 0; i < n; i++) if (Math.abs(d[i]) > QUIET * peak) return Math.max(0, i - 1) / buffer.sampleRate;
  return 0;
}

/**
 * createBand({ctx, synth, playlog, getJson, getBytes}) →
 * {load(insts) → Promise<Set готовых>, has(inst), play({inst, midi | hit, when, dur, gain}) → прозвучало ли}
 * inst: drums | bass | violin | keys. Запись не загрузилась — has() честно отвечает «нет», песня играет прежним звуком.
 */
export function createBand({ ctx, synth, playlog = null, getJson, getBytes, base = 'audio/band/' }) {
  let map = null;
  const ready = new Map(), loading = new Map(); // inst → [{midi | hit, buffer, lead}]

  async function fetchInst(inst) {
    map ??= getJson(`${base}band.json`).catch((e) => { map = null; throw e; });
    const entry = (await map)[inst];
    if (!entry) throw new Error(`нет такого музыканта: ${inst}`);
    const list = inst === 'drums' ? Object.entries(entry).map(([hit, file]) => ({ hit, file })) : entry.notes;
    ready.set(inst, await Promise.all(list.map(async ({ file, ...key }) => {
      const buffer = await ctx.decodeAudioData(await getBytes(base + file));
      return { ...key, buffer, lead: leadIn(buffer) };
    })));
  }

  return {
    has: (inst) => ready.has(inst),
    async load(insts) {
      await Promise.all(insts.filter((i) => !ready.has(i)).map((i) => {
        if (!loading.has(i)) loading.set(i, fetchInst(i).catch((e) => console.warn(`Оркестр: ${i} не загрузился`, e)).finally(() => loading.delete(i)));
        return loading.get(i);
      }));
      return new Set(insts.filter((i) => ready.has(i)));
    },
    play({ inst, midi = 0, hit = null, when, dur = 1, gain = 0.5 }) {
      const list = ready.get(inst);
      if (!list) return false;
      const note = hit !== null || inst === 'drums' ? list.find((n) => n.hit === hit) : list.reduce((a, b) => (Math.abs(b.midi - midi) < Math.abs(a.midi - midi) ? b : a));
      if (!note) return false;
      const rate = inst === 'drums' ? 1 : 2 ** ((midi - note.midi) / 12), room = (note.buffer.duration - note.lead) / rate;
      const len = inst === 'drums' ? room : Math.min(dur, room);
      synth.sample(note.buffer, when, { rate, gain, dur: len, offset: note.lead });
      const pitch = inst === 'drums' ? RING[hit] : midi;
      if (pitch) playlog?.note(midiToFreq(pitch), when, len);
      return true;
    },
  };
}
