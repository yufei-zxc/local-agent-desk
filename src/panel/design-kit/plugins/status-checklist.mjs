import { el, button } from '../src/ui.mjs';

export function mount(root, api) {
  const items = ['已检查工作台视图', '已核对插件权限', '已备份注册表清单'];
  const saved = api.storage.read([]);
  const boxes = items.map((text, i) => {
    const label = el('label', 'row check-item');
    const box = el('input');
    box.type = 'checkbox';
    box.checked = saved?.[i] === true;
    box.addEventListener('change', update);
    label.append(box, text);
    root.append(label);
    return box;
  });
  const bar = el('div', 'between');
  const count = el('output', 'muted');
  function update() {
    const state = boxes.map(box => box.checked);
    count.textContent = `已完成 ${state.filter(Boolean).length} / ${state.length}`;
    api.storage.write(state);
  }
  bar.append(count, button('重置', 'btn btn-secondary btn-small', () => {
    boxes.forEach(box => { box.checked = false; });
    update();
  }));
  root.append(bar);
  update();
  return () => root.replaceChildren();
}
