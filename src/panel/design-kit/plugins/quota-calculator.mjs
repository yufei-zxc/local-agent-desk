import { el, input, field } from '../src/ui.mjs';

export function mount(root, api) {
  const controls = el('div', 'tool-inputs');
  const amount = value => input({ type: 'number', value, min: '0', max: '999999999', step: '1', required: true });
  const saved = api.storage.read({});
  const total = amount(saved.total ?? 10000);
  const used = amount(saved.used ?? 3600);
  const result = el('output', 'result');
  const format = n => n.toLocaleString('zh-CN');
  function calculate() {
    if (!total.validity.valid || !used.validity.valid) {
      result.textContent = '请输入不超过 9 位的非负整数';
      return;
    }
    const remaining = total.valueAsNumber - used.valueAsNumber;
    const ratio = total.valueAsNumber ? remaining / total.valueAsNumber : 0;
    result.textContent = remaining < 0 ? `已超出 ${format(-remaining)}`
      : `剩余额度 ${format(remaining)} · ${(ratio * 100).toFixed(1)}%`;
  }
  controls.append(field('总额度', total), field('已使用', used));
  controls.addEventListener('input', () => {
    api.storage.write({ total: total.value, used: used.value });
    calculate();
  });
  root.append(controls, result);
  calculate();
  return () => root.replaceChildren();
}
