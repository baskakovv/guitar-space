// Запись на дорожке песни, как в настоящих табах: значки длительностей и пауз, перекладина у пары восьмых,
// дуги H (молоточек) и P (сдёргивание), стрелка подтяжки. Всё рисуется линиями, без музыкального шрифта.
import { text } from './paint.js';

const EPS = 1e-6, TAU = Math.PI * 2;
const GLYPHS = [[4, 'whole'], [3, 'half.'], [2, 'half'], [1.5, 'quarter.'], [1, 'quarter'], [0.5, 'eighth'], [0.25, 'sixteenth']];

/** Значок по длительности в долях; нестандартная — ближайший не длиннее. */
export function glyphOf(durBeats) { return (GLYPHS.find(([d]) => durBeats >= d - EPS) ?? GLYPHS.at(-1))[1]; }

/** Пары соседних восьмых внутри одной доли: [[i, i+1], …]. */
export function beams(events) {
  const out = [], eighth = (e) => e && glyphOf(e.durBeats) === 'eighth';
  for (let i = 0; i + 1 < events.length; i++) {
    const a = events[i], b = events[i + 1];
    if (eighth(a) && eighth(b) && Math.abs(a.beat - Math.round(a.beat)) < EPS && Math.abs(b.beat - a.beat - 0.5) < EPS) { out.push([i, i + 1]); i++; }
  }
  return out;
}

export function createNotation(T) {
  const stemX = (x, h) => x + h * 0.2;
  function pen(ctx, w, col = T.syllable) { ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; }
  function dot(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); }
  return {
    stemX,
    /** Нота: x, y — середина головки, h — высота палочки. beamed — хвостик заменён перекладиной. */
    glyph(ctx, kind, x, y, h, { beamed = false } = {}) {
      const base = kind.replace('.', ''), open = base === 'whole' || base === 'half', sx = stemX(x, h);
      pen(ctx, h * 0.09);
      ctx.beginPath(); ctx.ellipse(x, y, h * 0.2, h * 0.145, -0.35, 0, TAU); if (open) ctx.stroke(); else ctx.fill();
      if (base !== 'whole') { ctx.beginPath(); ctx.moveTo(sx, y - h * 0.06); ctx.lineTo(sx, y - h); ctx.stroke(); }
      if (!beamed) for (let k = 0; k < { eighth: 1, sixteenth: 2 }[base]; k++) { const top = y - h + k * h * 0.24; ctx.beginPath(); ctx.moveTo(sx, top); ctx.quadraticCurveTo(sx + h * 0.3, top + h * 0.2, sx + h * 0.17, top + h * 0.5); ctx.stroke(); }
      if (kind.endsWith('.')) dot(ctx, x + h * 0.42, y, h * 0.06);
    },
    beam(ctx, x1, x2, y, h) { pen(ctx, h * 0.17); ctx.beginPath(); ctx.moveTo(stemX(x1, h), y - h); ctx.lineTo(stemX(x2, h), y - h); ctx.stroke(); },
    /** Пауза: x, y — середина. */
    rest(ctx, kind, x, y, h) {
      const base = kind.replace('.', '');
      pen(ctx, h * 0.1);
      if (base === 'whole' || base === 'half') {
        ctx.beginPath(); ctx.moveTo(x - h * 0.36, y); ctx.lineTo(x + h * 0.36, y); ctx.stroke();
        ctx.fillRect(x - h * 0.22, base === 'whole' ? y : y - h * 0.2, h * 0.44, h * 0.2);
      } else if (base === 'quarter') {
        ctx.beginPath(); ctx.moveTo(x - h * 0.1, y - h * 0.5); ctx.lineTo(x + h * 0.14, y - h * 0.2); ctx.lineTo(x - h * 0.1, y + h * 0.04); ctx.lineTo(x + h * 0.14, y + h * 0.3); ctx.quadraticCurveTo(x - h * 0.24, y + h * 0.18, x + h * 0.04, y + h * 0.52); ctx.stroke();
      } else {
        for (let k = 0; k < (base === 'sixteenth' ? 2 : 1); k++) { const t = y - h * 0.28 + k * h * 0.26; dot(ctx, x - h * 0.14, t, h * 0.09); ctx.beginPath(); ctx.moveTo(x - h * 0.14, t + h * 0.04); ctx.quadraticCurveTo(x + h * 0.06, t + h * 0.12, x + h * 0.2, t - h * 0.06); ctx.stroke(); }
        ctx.beginPath(); ctx.moveTo(x + h * 0.2, y - h * 0.34); ctx.lineTo(x - h * 0.02, y + h * 0.45); ctx.stroke();
      }
      if (kind.endsWith('.')) dot(ctx, x + h * 0.4, y, h * 0.06);
    },
    /** Дуга от прошлой ноты к этой: щипок был там, здесь звук рождает левая рука. */
    slur(ctx, a, b, r, tech) {
      const y = Math.min(a.y, b.y) - r * 0.95, mid = (a.x + b.x) / 2, lift = Math.min(r * 0.9, Math.abs(b.x - a.x) * 0.3);
      pen(ctx, Math.max(2.5, r * 0.12), T.tech); ctx.beginPath(); ctx.moveTo(a.x, y); ctx.quadraticCurveTo(mid, y - lift * 2, b.x, y); ctx.stroke();
      text(ctx, tech === 'h' ? 'H' : 'P', mid, y - lift - r * 0.1, Math.max(15, r * 0.62), T.tech, { weight: 900, edge: T.tagEdge });
    },
    /** Подтяжка на грифе: струна от порожка до края сдвинута пальцем к соседней, стрелка — куда вести, рядом — на сколько. */
    pushed(ctx, { x0, x1, at, push, r, semis }) {
      const y = at.y + push, dir = Math.sign(push), tip = y + dir * r * 0.5, size = Math.max(17, r * 0.62);
      for (const [col, w, dy] of [[T.bent[1], 6, 3], [T.bent[0], 3.5, 0]]) { pen(ctx, w, col); ctx.beginPath(); ctx.moveTo(x0, at.y + dy); ctx.lineTo(at.x, y + dy); ctx.lineTo(x1, at.y + dy); ctx.stroke(); }
      pen(ctx, Math.max(3, r * 0.14), T.tech); ctx.beginPath(); ctx.moveTo(at.x, at.y + dir * r * 0.9); ctx.lineTo(at.x, tip); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(at.x, tip + dir * r * 0.4); ctx.lineTo(at.x - r * 0.3, tip); ctx.lineTo(at.x + r * 0.3, tip); ctx.fill();
      text(ctx, semis === 1 ? '½' : '1 тон', at.x + r * 0.7, tip, size, T.tech, { weight: 900, align: 'left', edge: T.tagEdge });
    },
    /** Подтяжка: стрелка вверх от ноты и насколько тянуть. */
    bend(ctx, p, r, semis, minY = -Infinity) {
      const x = p.x + r * 1.75, top = Math.max(minY + r * 0.35, p.y - r * 1.9), label = semis === 1 ? '½' : '1 тон', size = Math.max(15, r * 0.6);
      pen(ctx, Math.max(2.5, r * 0.12), T.tech); ctx.beginPath(); ctx.moveTo(p.x + r * 1.05, p.y); ctx.quadraticCurveTo(x, p.y, x, top); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x, top - r * 0.3); ctx.lineTo(x - r * 0.22, top + r * 0.08); ctx.lineTo(x + r * 0.22, top + r * 0.08); ctx.fill();
      text(ctx, label, x + r * 0.4, top + size * 0.2, size, T.tech, { weight: 900, align: 'left', edge: T.tagEdge });
    },
  };
}
