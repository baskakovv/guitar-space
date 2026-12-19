// Рисование сцены песни на canvas 2D. Каждая функция первым доводом берёт ctx; цвета — только из theme; неподвижные картинки кэшируются.
import { stringColor } from '../../core/notes.js';
import { fingerStyle } from '../visuals/finger-style.js';

const TAU = Math.PI * 2;
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const WHITE = '#ffffff';

const rgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const mixCache = new Map();
function mix(a, b, k) {
  const key = `${a}${b}${k}`;
  let v = mixCache.get(key);
  if (!v) { const p = rgb(a), q = rgb(b); v = `#${p.map((x, i) => Math.round(x + (q[i] - x) * k).toString(16).padStart(2, '0')).join('')}`; if (mixCache.size > 500) mixCache.clear(); mixCache.set(key, v); }
  return v;
}
const fade = (hex, a) => `rgb(${rgb(hex).join(' ')} / ${Math.max(0, Math.min(1, a)).toFixed(3)})`;
const isLight = (hex) => { const [r, g, b] = rgb(hex); return 0.299 * r + 0.587 * g + 0.114 * b > 140; };

function domCanvas(w, h) {
  const k = Math.min(globalThis.devicePixelRatio || 1, 2), canvas = document.createElement('canvas');
  canvas.width = Math.ceil(w * k); canvas.height = Math.ceil(h * k);
  const ctx = canvas.getContext('2d'); ctx.scale(k, k);
  return { canvas, ctx };
}

export function text(ctx, t, x, y, size, col, { weight = 800, align = 'center', edge = null } = {}) {
  ctx.font = `${weight} ${size}px ${FONT}`; ctx.textAlign = align; ctx.textBaseline = 'middle';
  if (edge) { ctx.lineWidth = size * 0.22; ctx.lineJoin = 'round'; ctx.strokeStyle = edge; ctx.strokeText(t, x, y + size * 0.04); }
  ctx.fillStyle = col; ctx.fillText(t, x, y + size * 0.04);
}
function roundRect(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, Math.max(0, w), Math.max(0, h), Math.max(0, Math.min(r, w / 2, h / 2))); }
function disc(ctx, x, y, r) { ctx.beginPath(); ctx.arc(x, y, Math.max(0, r), 0, TAU); }
function tick(ctx, x, y, r, col) {
  ctx.strokeStyle = col; ctx.lineWidth = r * 0.3; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(x - r * 0.46, y + r * 0.02); ctx.lineTo(x - r * 0.12, y + r * 0.38); ctx.lineTo(x + r * 0.5, y - r * 0.36); ctx.stroke();
}
function cross(ctx, x, y, r, col) {
  ctx.strokeStyle = col; ctx.lineWidth = r * 0.28; ctx.lineCap = 'round'; ctx.beginPath();
  ctx.moveTo(x - r * 0.36, y - r * 0.36); ctx.lineTo(x + r * 0.36, y + r * 0.36); ctx.moveTo(x + r * 0.36, y - r * 0.36); ctx.lineTo(x - r * 0.36, y + r * 0.36); ctx.stroke();
}

/** createPainter({theme, makeCanvas}) — makeCanvas(w, h) → {canvas, ctx}; см. Interfaces задачи 4 плана. */
export function createPainter({ theme: T, makeCanvas = domCanvas }) {
  let pool = new Map();
  const cached = (key, w, h, draw) => {
    let o = pool.get(key);
    if (!o) { const m = makeCanvas(w, h); draw(m.ctx); o = m.canvas; pool.set(key, o); }
    return o;
  };

  function glow(ctx, x, y, r, col, a) {
    const o = cached(`glow|${col}`, 128, 128, (g) => {
      const q = g.createRadialGradient(64, 64, 0, 64, 64, 64);
      q.addColorStop(0, fade(col, 0.9)); q.addColorStop(0.35, fade(col, 0.35)); q.addColorStop(1, fade(col, 0));
      g.fillStyle = q; g.fillRect(0, 0, 128, 128);
    });
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = a; ctx.drawImage(o, x - r, y - r, r * 2, r * 2); ctx.restore();
  }

  /** Камушек ноты: картинка на целый радиус, рисуется с точным (рост грифа и «дыхание» не плодят картинок). */
  // ring — цвет ноты по ободу (камень закрашен цветом пальца); k — во сколько раз крупнее номер
  function gem(ctx, x, y, r, col, t, { ring = null, k: tk = 1 } = {}) {
    const R = Math.max(4, Math.round(r)), S = R * 1.3;
    const o = cached(`gem|${col}|${t}|${R}|${ring ?? ''}|${tk}`, S * 2, S * 2, (g) => {
      g.fillStyle = T.noteShadow; g.beginPath(); g.ellipse(S, S + R * 0.3, R * 1.02, R * 0.9, 0, 0, TAU); g.fill();
      g.fillStyle = mix(col, T.shade, 0.45); disc(g, S, S + R * 0.1, R); g.fill();
      const q = g.createLinearGradient(0, S - R, 0, S + R);
      q.addColorStop(0, mix(col, WHITE, 0.42)); q.addColorStop(0.5, col); q.addColorStop(1, mix(col, T.shade, 0.18));
      g.fillStyle = q; disc(g, S, S, R * 0.96); g.fill();
      g.fillStyle = T.noteShine; g.beginPath(); g.ellipse(S, S - R * 0.56, R * 0.5, R * 0.2, 0, 0, TAU); g.fill();
      if (ring) { g.lineWidth = R * 0.2; g.strokeStyle = ring; disc(g, S, S, R * 0.9); g.stroke(); }
      text(g, t, S, S, R * (t.length > 1 ? 1 : 1.16) * tk, isLight(col) ? T.inkDark : WHITE);
    });
    const k = r / R;
    ctx.drawImage(o, x - S * k, y - S * k, S * 2 * k, S * 2 * k);
  }

  return {
    reset() { pool = new Map(); },
    glow,

    /** Полоса дорожки: фон, затемнение прошедшего. */
    band(ctx, w, lane, nowX) {
      const q = ctx.createLinearGradient(0, lane.y, 0, lane.y + lane.h);
      for (const [p, c] of T.band) q.addColorStop(p, c);
      ctx.fillStyle = q; ctx.fillRect(0, lane.y, w, lane.h);
      ctx.fillStyle = T.bandEdge; ctx.fillRect(0, lane.y, w, 2);
      ctx.fillStyle = T.past; ctx.fillRect(0, lane.y + 2, nowX, lane.h - 2);
    },
    /** Шесть струн цветами открытых нот. yOf(string) — y струны. */
    strings(ctx, w, yOf) {
      for (let s = 1; s <= 6; s++) {
        const y = yOf(s), th = 1.6 + s * 0.6, col = stringColor(s);
        ctx.fillStyle = T.stringShadow; ctx.fillRect(0, y + th + 2, w, th);
        const q = ctx.createLinearGradient(0, 0, w, 0);
        q.addColorStop(0, fade(col, 0.45)); q.addColorStop(0.27, mix(col, WHITE, 0.2)); q.addColorStop(1, fade(col, 0.42));
        ctx.fillStyle = q; ctx.fillRect(0, y - th / 2, w, th);
      }
    },
    /** Номера струн слева, поверх уплывающих нот. */
    stringBadges(ctx, yOf, r) {
      for (let s = 1; s <= 6; s++) {
        ctx.fillStyle = T.badgeEdge; disc(ctx, 30, yOf(s), r); ctx.fill();
        ctx.lineWidth = 3; ctx.strokeStyle = stringColor(s); ctx.stroke();
        text(ctx, String(s), 30, yOf(s), r * 1.05, WHITE);
      }
    },
    beat(ctx, x, lane) { ctx.fillStyle = T.beat; ctx.fillRect(x, lane.y + lane.h * 0.07, 1.5, lane.h * 0.8); },
    barline(ctx, x, lane, no) {
      ctx.fillStyle = T.bar; ctx.fillRect(x, lane.y + lane.h * 0.04, 2.5, lane.h * 0.83);
      text(ctx, String(no), x + 8, lane.y + Math.max(9, lane.h * 0.06), 15, T.barText, { align: 'left', weight: 700 });
    },
    syllable(ctx, x, y, t, size, alpha = 1) { if (alpha <= 0) return; ctx.save(); ctx.globalAlpha = alpha; text(ctx, t, x, y, size, T.syllable, { weight: 700 }); ctx.restore(); },
    /** Линия «сейчас». tone 'ok' | 'no' | null, k 0…1 — сила отсвета; glowing — рисовать ли мягкий луч. */
    nowLine(ctx, x, lane, { tone = null, k = 0, glowing = true } = {}) {
      const col = tone === 'ok' ? T.ok : T.no, lit = tone && k > 0;
      if (glowing) {
        const q = ctx.createLinearGradient(x - 90, 0, x + 90, 0), edge = lit ? fade(col, 0) : fade(WHITE, 0);
        q.addColorStop(0, edge); q.addColorStop(0.5, lit ? fade(col, 0.2 + 0.16 * k) : T.beam); q.addColorStop(1, edge);
        ctx.fillStyle = q; ctx.fillRect(x - 90, lane.y + 2, 180, lane.h - 2);
      }
      ctx.fillStyle = lit ? mix(WHITE, col, Math.round(k * 7) / 10) : WHITE;
      ctx.fillRect(x - 2.5, lane.y + lane.h * 0.05, 5, lane.h * 0.84);
    },
    /** Тонкое кольцо попадания: k 0…1 — сколько прошло. */
    ring(ctx, x, y, r, k) {
      if (k >= 1) return;
      ctx.save(); ctx.globalAlpha = (1 - k) * 0.7; ctx.strokeStyle = T.ok; ctx.lineWidth = r * 0.1; disc(ctx, x, y, r * (1.12 + k * 0.4)); ctx.stroke(); ctx.restore();
    },
    /** Хвост длительности: from…to; litTo — до какого x он уже прозвучал верно. */
    tail(ctx, from, to, y, r, col, { state = null, litTo = null } = {}) {
      if (to - from < r * 0.5) return;
      const c = state === 'miss' ? T.off : col;
      ctx.fillStyle = fade(c, { miss: 0.18, wrong: 0.28 }[state] ?? 0.5); roundRect(ctx, from, y - r * 0.3, to - from, r * 0.6, r * 0.3); ctx.fill();
      if (state === 'hit' && litTo > from) { ctx.fillStyle = mix(col, WHITE, 0.35); roundRect(ctx, from, y - r * 0.3, Math.min(to, litTo) - from, r * 0.6, r * 0.3); ctx.fill(); }
    },
    /** Нота дорожки: номер лада остаётся при любом исходе; рядом — тонкий обод и маленький значок. current — белый обод нынешней ноты. */
    note(ctx, { x, y, r, col, text: t, view, finger = null, current = false }) {
      const q = r * view.scale;
      ctx.save();
      const a0 = ctx.globalAlpha;
      ctx.globalAlpha = a0 * view.alpha;
      gem(ctx, x, y, q, view.grey ? T.off : col, t);
      if (view.ring) {
        ctx.globalAlpha = a0 * Math.min(1, view.alpha * 1.5);
        ctx.strokeStyle = view.ring === 'ok' ? T.ok : T.no; ctx.lineWidth = q * 0.13; disc(ctx, x, y, q * 1.1); ctx.stroke();
      } else if (current) { ctx.strokeStyle = WHITE; ctx.lineWidth = Math.max(2, r * 0.11); disc(ctx, x, y, r * 1.12); ctx.stroke(); }
      if (view.badge) {
        const bx = x + q * 0.72, by = y - q * 0.72, br = q * 0.46;
        ctx.fillStyle = view.badge === 'ok' ? T.okBadge : T.noBadge; ctx.strokeStyle = T.badgeEdge; ctx.lineWidth = q * 0.12; disc(ctx, bx, by, br); ctx.fill(); ctx.stroke();
        (view.badge === 'ok' ? tick : cross)(ctx, bx, by, br * 0.95, WHITE);
      } else if (finger && !view.grey) { // буква правой руки у нижнего края; после исхода её место не нужно
        const st = fingerStyle(finger), fr = Math.max(9, r * 0.36), fx = x - r * 0.74, fy = y + r * 0.78;
        ctx.fillStyle = st.color; ctx.strokeStyle = T.badgeEdge; ctx.lineWidth = 2; disc(ctx, fx, fy, fr); ctx.fill(); ctx.stroke();
        text(ctx, st.label, fx, fy, fr * 1.5, T.inkDark);
      }
      ctx.restore();
    },
    /** Подложка аккорда: имя (если известно), стрелка удара (если направление есть в данных), значок исхода на месте стрелки. */
    chord(ctx, { x, ys, r, name = null, nameY = 0, arrowY, up = null, state = null }) {
      const y1 = Math.min(...ys), y2 = Math.max(...ys), tone = { hit: T.ok, wrong: T.no, miss: T.off }[state];
      ctx.fillStyle = tone ? fade(tone, 0.16) : T.chordBox; roundRect(ctx, x - r * 1.15, y1 - r * 1.2, r * 2.3, y2 - y1 + r * 2.4, r * 1.1); ctx.fill();
      if (name && !state) text(ctx, name, x, nameY, Math.max(18, r * 1.3), WHITE);
      if (state) (state === 'hit' ? tick : cross)(ctx, x, arrowY, r * 0.8, tone);
      else if (up != null) this.arrow(ctx, x, arrowY, r * 0.8, up);
    },
    arrow(ctx, x, y, s, up) {
      ctx.save(); ctx.translate(x, y); if (up) ctx.scale(1, -1);
      ctx.fillStyle = up ? T.up : WHITE; ctx.beginPath();
      ctx.moveTo(-s * 0.22, -s * 0.7); ctx.lineTo(s * 0.22, -s * 0.7); ctx.lineTo(s * 0.22, 0); ctx.lineTo(s * 0.62, 0); ctx.lineTo(0, s * 0.75); ctx.lineTo(-s * 0.62, 0); ctx.lineTo(-s * 0.22, 0);
      ctx.fill(); ctx.restore();
    },

    /**
     * Гриф в прямоугольнике box (номера ладов внутри, снизу). sprite {key, w, h} — размер готовой картинки: пока гриф растёт, она
     * растягивается, а не рисуется заново. → pos(string, fret) → {x, y}; fret 0 — у головы, слева от порожка.
     */
    neck(ctx, box, { frets, sprite }) {
      const PAD = 10, FOOT = 26;
      const geo = (w, h) => {
        const L = w - PAD * 2, H = h - PAD - FOOT, head = L * (frets > 6 ? 0.085 : 0.13), k = frets > 6 ? 0.965 : 0.94, tot = 1 - k ** frets;
        const fx = (i) => head + ((L - head - 6) * (1 - k ** i)) / tot;
        return { L, H, head, fx, mid: (f) => (f <= 0 ? head * 0.46 : (fx(f - 1) + fx(f)) / 2), st: (s) => H * 0.1 + ((s - 1) * H * 0.8) / 5 };
      };
      const img = cached(`neck|${sprite.key}|${frets}|${Math.round(sprite.w)}x${Math.round(sprite.h)}`, sprite.w, sprite.h, (g) => {
        const { L, H, head, fx, mid, st } = geo(sprite.w, sprite.h);
        const fill = (x, y, w, h, r, f) => { g.fillStyle = f; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
        fill(0, 0, sprite.w, sprite.h, 20, T.neckBox);
        g.save(); g.translate(PAD, PAD);
        const hq = g.createLinearGradient(0, 0, 0, H); hq.addColorStop(0, T.neckHead[0]); hq.addColorStop(1, T.neckHead[1]);
        fill(0, 0, head + 10, H, [H * 0.09, 0, 0, H * 0.09], hq);
        const wq = g.createLinearGradient(0, 0, 0, H); for (const [p, c] of T.wood) wq.addColorStop(p, c);
        fill(head, 0, L - head, H, [0, H * 0.05, H * 0.05, 0], wq);
        g.save(); g.globalAlpha = 0.16;
        for (let i = 0; i < 22; i++) { g.fillStyle = T.grain[i % 2]; g.beginPath(); g.ellipse(head + (L - head) * (0.12 + 0.76 * ((i * 0.377) % 1)), H * ((i * 0.618) % 1), L * 0.1, H * 0.006 + 0.6, 0, 0, TAU); g.fill(); }
        g.restore();
        for (let i = 1; i <= frets; i++) {
          const X = fx(i); g.fillStyle = T.fretShadow; g.fillRect(X + 2, 0, 3, H);
          const m = g.createLinearGradient(X - 3, 0, X + 3, 0); m.addColorStop(0, T.fret[0]); m.addColorStop(0.4, T.fret[1]); m.addColorStop(1, T.fret[2]);
          g.fillStyle = m; g.fillRect(X - 2.5, 0, 5, H);
        }
        for (let f = 1; f <= frets; f++) if ([3, 5, 7, 9, 12, 15, 17, 19, 21, 24].includes(f)) for (const p of f % 12 ? [0.5] : [0.3, 0.7]) { g.fillStyle = T.dot; disc(g, mid(f), H * p, Math.max(4, H * 0.026)); g.fill(); }
        const n = g.createLinearGradient(head - 9, 0, head + 3, 0); n.addColorStop(0, T.nut[0]); n.addColorStop(0.5, T.nut[1]); n.addColorStop(1, T.nut[2]);
        g.fillStyle = n; g.fillRect(head - 9, 0, 12, H);
        for (let s = 1; s <= 6; s++) {
          const Y = st(s), th = 1.6 + s * 0.62 * (H > 260 ? 1.25 : 1), m = g.createLinearGradient(0, Y - th / 2, 0, Y + th / 2);
          g.fillStyle = T.stringShadow; g.fillRect(6, Y + th * 0.9, L - 8, th);
          m.addColorStop(0, mix(stringColor(s), WHITE, 0.6)); m.addColorStop(1, mix(stringColor(s), T.stringDark, 0.3)); g.fillStyle = m; g.fillRect(6, Y - th / 2, L - 8, th);
        }
        for (let f = 1; f <= frets; f++) text(g, String(f), mid(f), H + FOOT / 2 + 1, Math.min(22, Math.max(14, H * 0.075)), T.neckText, { weight: 700 });
        g.restore();
      });
      ctx.drawImage(img, box.x, box.y, box.w, box.h);
      const G = geo(box.w, box.h);
      return (string, fret) => ({ x: box.x + PAD + G.mid(fret), y: box.y + PAD + G.st(string) });
    },
    /**
     * Метка на грифе: палец (или «0» на открытой струне), рядом название ноты; maxX — правый край грифа.
     * finger (1–4) — ладовая нота: камень цвета пальца, кольцо цвета ноты, номер крупнее в 1,25 раза (как fingerBadge на грифе урока).
     */
    mark(ctx, { x, y }, { r, col, text: t, open = false, name = null, alpha = 1, shine = 0, maxX = Infinity, finger = null }) {
      ctx.save(); ctx.globalAlpha = alpha;
      if (shine) glow(ctx, x, y, r * 2.3, col, shine);
      if (open) { ctx.lineWidth = r * 0.26; ctx.strokeStyle = col; ctx.fillStyle = T.openFill; disc(ctx, x, y, r * 0.82); ctx.fill(); ctx.stroke(); text(ctx, t, x, y, r * 0.95, WHITE); }
      else if (finger) gem(ctx, x, y, r, fingerStyle(finger).color, t, { ring: col, k: 1.25 });
      else gem(ctx, x, y, r, col, t);
      if (name) {
        const size = Math.max(16, r * 0.8); ctx.font = `700 ${size}px ${FONT}`;
        const w = ctx.measureText(name).width + size * 1.1, right = x + r * 1.15 + w <= maxX, cx = right ? x + r * 1.15 + w / 2 : x - r * 1.15 - w / 2;
        ctx.fillStyle = T.pill; roundRect(ctx, cx - w / 2, y - size * 0.8, w, size * 1.6, size); ctx.fill();
        text(ctx, name, cx, y, size, WHITE, { weight: 700 });
      }
      ctx.restore();
    },
    /** Исход на грифе (только в разучивании): ✓ на верном месте, ✕ там, где услышали. */
    verdict(ctx, { x, y }, r, kind, alpha) {
      ctx.save(); ctx.globalAlpha = alpha;
      ctx.fillStyle = kind === 'ok' ? T.okBadge : T.pill; ctx.strokeStyle = kind === 'ok' ? T.ok : T.no; ctx.lineWidth = r * 0.2; disc(ctx, x, y, r * 0.9); ctx.fill(); ctx.stroke();
      (kind === 'ok' ? tick : cross)(ctx, x, y, r * 0.9, WHITE); ctx.restore();
    },
    /** Пунктир от нынешней метки грифа к следующей; lift — насколько дуга поднимается. */
    hop(ctx, from, to, lift, alpha = 1) {
      ctx.save(); ctx.globalAlpha = alpha; ctx.setLineDash([4, 12]); ctx.lineCap = 'round'; ctx.strokeStyle = T.hop; ctx.lineWidth = 4.5;
      ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.quadraticCurveTo((from.x + to.x) / 2, Math.min(from.y, to.y) - lift, to.x, to.y); ctx.stroke(); ctx.restore();
    },
    /** Тёмная плашка «✕ Не та: слышу до»: правым краем к xRight, но не левее 62. */
    plate(ctx, xRight, y, size, t, alpha) {
      ctx.save(); ctx.globalAlpha = alpha; ctx.font = `700 ${size}px ${FONT}`;
      const w = ctx.measureText(t).width + size * 2.5, x = Math.max(62, xRight - w);
      ctx.fillStyle = T.plate; roundRect(ctx, x, y - size, w, size * 2, size); ctx.fill();
      cross(ctx, x + size * 1.1, y, size * 0.62, T.plateNo); text(ctx, t, x + size * 1.75, y, size, WHITE, { weight: 700, align: 'left' }); ctx.restore();
    },
    /** «рано / вовремя / поздно» у ноты. */
    tag(ctx, x, y, kind, alpha) {
      const t = T.tags[kind]; if (!t || alpha <= 0) return;
      ctx.save(); ctx.globalAlpha = alpha; text(ctx, t[0], x, y, 18, t[1], { weight: 900, edge: T.tagEdge }); ctx.restore();
    },
  };
}
