// Подделка DOM для тестов шагов: достаточно для h(), классов, кликов и поиска по классу.
export function fakeDom() {
  const mk = (tag) => {
    const cl = new Set();
    const e = { tag, children: [], dataset: {}, attrs: {}, listeners: {}, className: '', textContent: '', parent: null, style: { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; } }, disabled: false,
      classList: { add: (c) => cl.add(c), remove: (c) => cl.delete(c), toggle: (c, on) => (on ? cl.add(c) : cl.delete(c)), has: (c) => cl.has(c) },
      append(...k) { for (const x of k) { if (typeof x === 'object') x.parent = e; e.children.push(x); } },
      prepend(...k) { for (const x of k) if (typeof x === 'object') x.parent = e; e.children.unshift(...k); },
      replaceChildren(...k) { e.children = []; e.append(...k); },
      remove() { if (e.parent) e.parent.children = e.parent.children.filter((c) => c !== e); e.parent = null; },
      setAttribute(k, v) { e.attrs[k] = v; if (k === 'disabled') e.disabled = true; if (k === 'hidden') e.hidden = true; }, getAttribute: (k) => e.attrs[k],
      removeAttribute(k) { delete e.attrs[k]; if (k === 'disabled') e.disabled = false; if (k === 'hidden') e.hidden = false; },
      addEventListener(t, f) { (e.listeners[t] ??= []).push(f); }, click() { if (!e.disabled) (e.listeners.click ?? []).forEach((f) => f({ target: e, stopPropagation() {} })); },
      focus() { globalThis.document.activeElement = e; }, querySelector: () => null };
    return e;
  };
  globalThis.document = { createElement: mk, createTextNode: (text) => ({ text, textContent: text }), body: mk('body'), activeElement: null, addEventListener() {}, removeEventListener() {} };
  return mk;
}
export const textOf = (e) => (typeof e !== 'object' || e == null ? String(e ?? '') : [e.textContent, ...(e.children ?? []).map(textOf)].join(''));
export const findAll = (e, pred, out = []) => { if (e && typeof e === 'object') { if (pred(e)) out.push(e); (e.children ?? []).forEach((c) => findAll(c, pred, out)); } return out; };
export const buttons = (root) => findAll(root, (e) => e.tag === 'button');
export const byLabel = (root, label) => buttons(root).find((b) => textOf(b).includes(label));
