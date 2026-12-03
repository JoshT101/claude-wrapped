// Small DOM helpers. Everything a visitor pasted goes in through textContent, never as markup.

export const $ = id => document.getElementById(id);

// el('div', { class: 'row' }, child, 'text', ...): an element with attributes and children
export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (v === true) node.setAttribute(k, '');
    else if (v !== false && v != null) node.setAttribute(k, v);
  }
  for (const c of children) node.append(c);   // strings become text nodes
  return node;
}

// Roll-button labels (jjt-canvas roll-button.html): each letter becomes a window holding it twice,
// so hover can roll a fresh copy up from below. The button keeps the whole word as its accessible name.
export function rollLabel(lab, text = lab.textContent) {
  lab.closest('button, a')?.setAttribute('aria-label', text);
  lab.replaceChildren(...[...text].map((c, i) => {
    const s = el('span', { 'aria-hidden': 'true', text: c === ' ' ? ' ' : c });
    s.dataset.c = s.textContent;
    s.style.setProperty('--i', i);
    return s;
  }));
}

// Two arrows per disc: one showing, one waiting off to the left for hover.
export function fillArrows(root = document) {
  const tpl = $('arrow');
  root.querySelectorAll('.arr:empty').forEach(a => a.append(tpl.content.cloneNode(true), tpl.content.cloneNode(true)));
}
