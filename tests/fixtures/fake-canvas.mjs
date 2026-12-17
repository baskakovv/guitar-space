// Подделка canvas 2D: запоминает надписи (с прозрачностью и местом) и имена вызовов. Надписи картинок из кэша переносятся при drawImage.
export function fakeCanvas(w = 100, h = 100) {
  const texts = [], calls = [], stack = [];
  const canvas = { width: w, height: h, style: {}, texts, dataset: {}, attrs: {}, setAttribute(k, v) { canvas.attrs[k] = v; }, remove() {} };
  const st = { globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1, font: '' };
  const own = {
    canvas,
    save() { stack.push({ ...st }); }, restore() { Object.assign(st, stack.pop() ?? {}); },
    fillText(t, x, y) { texts.push({ t: String(t), x, y, alpha: st.globalAlpha, fill: st.fillStyle }); calls.push('fillText'); },
    measureText: (t) => ({ width: String(t).length * 10 }),
    createLinearGradient: () => ({ addColorStop() {} }), createRadialGradient: () => ({ addColorStop() {} }),
    drawImage(img, x, y) { calls.push('drawImage'); for (const t of img.texts ?? []) texts.push({ ...t, x: x + t.x, y: y + t.y, alpha: st.globalAlpha * t.alpha }); },
    clearRect() { texts.length = 0; calls.length = 0; calls.push('clearRect'); },
    stroke() { calls.push(`stroke:${st.strokeStyle}`); },
  };
  const ctx = new Proxy(own, {
    get: (o, k) => (k in o ? o[k] : k in st ? st[k] : (...a) => { calls.push(String(k)); void a; }),
    set: (o, k, v) => { st[k] = v; return true; },
  });
  canvas.getContext = () => ctx;
  return { canvas, ctx, texts, calls };
}
export const fakeMakeCanvas = (w, h) => { const f = fakeCanvas(w, h); return { canvas: f.canvas, ctx: f.ctx }; };
