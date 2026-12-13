// Песенник: порядок исполнения тактов (повторы и вольты), секции-маркеры и кусок по умолчанию.
const MAX_BARS = 4096;

/** masterBars ParsedScore → индексы тактов в порядке исполнения. */
export function playOrder(masterBars) {
  const order = [];
  const n = masterBars.length;
  let i = 0, start = 0, pass = 1, jumped = false;
  while (i < n && order.length < MAX_BARS) {
    const b = masterBars[i];
    if (b.repeatStart && !jumped) { start = i; pass = 1; }
    jumped = false;
    if (b.voltas && !(b.voltas & (1 << (pass - 1)))) { i++; continue; } // вольта не для этого прохода
    order.push(i);
    if (b.repeatCount > 0) {
      if (pass < b.repeatCount) { pass++; i = start; jumped = true; continue; }
      pass = 1; start = i + 1;
    } else if (b.voltas && !masterBars[i + 1]?.voltas) { pass = 1; start = i + 1; } // последняя вольта — повтор закончен
    i++;
  }
  return order;
}

/** Секции по маркерам: [{name, from, to}] — позиции в order (первые появления тактов с маркером). */
export function sections(model, order) {
  const out = [];
  const seen = new Set();
  order.forEach((bi, pos) => {
    if (seen.has(bi)) return;
    seen.add(bi);
    const name = model.masterBars[bi]?.section;
    if (!name) return;
    if (out.length) out[out.length - 1].to = pos - 1;
    out.push({ name, from: pos, to: order.length - 1 });
  });
  return out;
}

/** Кусок по умолчанию [from, to] (позиции в order). Начинается с первого такта, где у дорожки track есть ноты
 *  (вступление без мелодии пропускается). Песня до 32 тактов — до конца; иначе 16 тактов, а секция,
 *  начавшаяся на 9–16-м такте куска, обрезает его перед собой (в сборнике это следующая песня). */
export function defaultRange(model, order, track = null) {
  const n = order.length;
  const notes = track == null ? null : model.tracks?.[track]?.notes;
  let start = 0;
  if (notes?.length) {
    const bars = new Set(notes.map((x) => x.bar));
    const pos = order.findIndex((bi) => bars.has(bi));
    if (pos > 0) start = pos;
  }
  if (n <= 32) return [start, Math.max(start, n - 1)];
  const cut = sections(model, order).find((s) => s.from >= start + 8 && s.from <= start + 15);
  return [start, cut ? cut.from - 1 : Math.min(n - 1, start + 15)];
}
