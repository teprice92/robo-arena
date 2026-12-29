/** h('button.primary', { onclick }, 'Text', child) — text is always set as text, never HTML. */
export function h(spec, props = {}, ...children) {
  const [tag, ...classes] = spec.split('.');
  const el = document.createElement(tag || 'div');
  if (classes.length) el.className = classes.join(' ');
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'style') for (const [name, value] of Object.entries(v)) el.style.setProperty(name, value);
    else if (k.startsWith('on')) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat().filter(c => c !== null && c !== undefined && c !== false));
  return el;
}

const focusable = root => [...root.querySelectorAll('button:not(:disabled), textarea:not([readonly])')].filter(e => e.offsetParent);

/** Moves focus to the nearest control in a direction. Used by gamepads and arrow keys. */
export function moveFocus(root, dx, dy) {
  const all = focusable(root);
  if (!all.length) return;
  const from = document.activeElement;
  if (!all.includes(from)) { all[0].focus(); return; }
  const mid = e => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; };
  const [x, y] = mid(from);
  // Left and right stay inside a [data-row], so overshooting its end does not land on some far button.
  const row = dx ? from.closest('[data-row]') : null;
  let best = null, score = Infinity;
  for (const e of all) {
    if (e === from || (row && !row.contains(e))) continue;
    const [ex, ey] = mid(e);
    const along = (ex - x) * dx + (ey - y) * dy, across = Math.abs((ex - x) * dy) + Math.abs((ey - y) * dx);
    if (along <= 4) continue;
    if (along + across * 2.5 < score) { score = along + across * 2.5; best = e; }
  }
  best?.focus();
  best?.scrollIntoView({ block: 'nearest' });
}
