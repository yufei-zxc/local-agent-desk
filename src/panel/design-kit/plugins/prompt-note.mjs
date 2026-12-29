import { el, button, field } from '../src/ui.mjs';

export function mount(root, api) {
  const note = el('textarea', 'control');
  note.rows = 4;
  note.maxLength = 2000;
  note.placeholder = '输入常用提示词…';
  note.value = api.storage.read('请把会议记录整理为摘要、决策与待办事项。');
  const bar = el('div', 'between');
  const status = el('small', '', '编辑后自动保存');
  const copy = button('复制提示词', 'btn btn-primary btn-small', async () => {
    if (await api.copy(note.value)) api.toast('提示词已复制');
  }, 'copy');
  copy.disabled = !note.value.trim();
  note.addEventListener('input', () => {
    copy.disabled = !note.value.trim();
    status.textContent = api.storage.write(note.value) ? '已保存到本机' : '仅本次打开有效';
  });
  bar.append(status, copy);
  root.append(field('快捷提示词', note), bar);
  return () => root.replaceChildren();
}
