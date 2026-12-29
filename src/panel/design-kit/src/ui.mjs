export const $ = selector => document.querySelector(selector);
export const $$ = selector => [...document.querySelectorAll(selector)];

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const use = document.createElementNS(ns, 'use');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', `/design-kit/assets/icons.svg#${name}`);
  svg.append(use);
  return svg;
}

export function button(label, classes, click, symbol) {
  const btn = el('button', classes);
  btn.type = 'button';
  if (symbol) btn.append(icon(symbol));
  if (classes === 'icon-btn') {
    btn.setAttribute('aria-label', label);
    btn.title = label;
  } else btn.append(label);
  if (click) btn.addEventListener('click', click);
  return btn;
}

export function field(label, input) {
  const wrapper = el('label', 'field', label);
  wrapper.append(input);
  return wrapper;
}

export function input(attrs = {}) {
  return Object.assign(el('input', 'control'), attrs);
}

let toastTimer;
export function notify(text) {
  const toast = $('#toast');
  const owner = $('#modal').open ? $('#modal') : $('#drawer').open ? $('#drawer') : document.body;
  owner.append(toast);
  toast.textContent = text;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 2000);
}

export function modal(title, ...nodes) {
  const dialog = $('#modal');
  $('#modal-title').textContent = title;
  $('#modal-content').replaceChildren(...nodes);
  if (!dialog.open) dialog.showModal();
}

export function modalActions(label, click, variant = 'primary') {
  const actions = el('div', 'modal-actions');
  const confirm = button(label, `btn btn-${variant}`, click);
  if (!click) confirm.type = 'submit';
  actions.append(button('取消', 'btn btn-secondary', () => $('#modal').close()), confirm);
  return actions;
}

export async function copy(text, success = '已复制到剪贴板') {
  try {
    await navigator.clipboard.writeText(text);
    if (success) notify(success);
    return true;
  } catch {
    const area = el('textarea', 'control');
    area.readOnly = true;
    area.rows = 8;
    area.value = text;
    modal('请选择并手动复制', area);
    area.select();
    return false;
  }
}
