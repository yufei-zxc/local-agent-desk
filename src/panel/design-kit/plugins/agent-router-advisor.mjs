import {
  BUDGETS, DEFAULT_INPUT, HISTORY_LIMIT, MAX_CONCURRENCY, PREFERENCES, PRIVACY_LEVELS, TASKS,
  formatDispatchCard, normalizeHistory, normalizeInput, recommend, recordDecision,
} from './advisor-core.mjs';
import { styles } from './advisor-styles.mjs';

const icons = {
  compass: 'M12 1v3m0 16v3M1 12h3m16 0h3M12 2.7a9.3 9.3 0 1 0 0 18.6 9.3 9.3 0 1 0 0-18.6ZM17.3 6.7l-3.2 7.4-7.4 3.2 3.2-7.4 7.4-3.2Zm-7.4 3.2 4.2 4.2',
  module: 'm12 2 9 5v10l-9 5-9-5V7l9-5ZM3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5',
  refactor: 'M6 8v8m0-4h7a5 5 0 0 0 5-5M6 3a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5Zm0 13a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5Zm12-14a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5Z',
  sensitive: 'M12 2 4 5v6q0 7 8 11 8-4 8-11V5l-8-3Zm-3.5 10 2.3 2.3 4.7-5',
  brainstorm: 'M10 4q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9Zm8-3v7m-3.5-3.5h7M19 17v5m-2.5-2.5h5',
  summary: 'M5 2h10l4 4v16H5V2Zm9 0v5h5M8 11h8m-8 4h8m-8 4h4',
  debug: 'M10 3a7 7 0 1 0 0 14 7 7 0 1 0 0-14Zm5 12 6 6M5 10h2l2-4 2 8 2-4h2',
  reset: 'M4 4v5h5M4 9a8.5 8.5 0 1 1 .4 7',
  minus: 'M5 12h14', plus: 'M5 12h14M12 5v14',
  tick: 'm4 12 5 5L20 6',
  save: 'M6 3h12v18l-6-4-6 4V3Zm3 6h6m-3-3v6',
  copy: 'M9 8h11v13H9V8Zm6-3V3H4v13h2',
  history: 'M2 5v5h5m-5 0a10 10 0 1 1 2 8m8-12v6l4 2',
  chevron: 'm6 9 6 6 6-6',
};

const mounts = new WeakMap();

function shortTime(at) {
  const date = new Date(at);
  const two = n => String(n).padStart(2, '0');
  return `${two(date.getMonth() + 1)}/${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

export function mount(root, api) {
  mounts.get(root)?.();
  const doc = root.ownerDocument;
  const actions = new WeakMap();
  let disposed = false;
  let input = { ...DEFAULT_INPUT };
  let history = [];
  let decision;

  function element(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = doc.createElementNS(ns, 'path');
    path.setAttribute('d', icons[name]);
    svg.append(path);
    return svg;
  }

  function button(className, label, action, symbol) {
    const node = element('button', className);
    node.type = 'button';
    if (symbol) node.append(icon(symbol));
    if (label) node.append(element('span', '', label));
    actions.set(node, action);
    return node;
  }

  const drawer = element('section', 'ara-drawer');
  drawer.setAttribute('aria-label', '分工路由参谋');
  const header = element('header', 'drawer-heading');
  header.append(icon('compass'), element('h2', '', '分工路由参谋'), element('span', 'local-badge', '本地 · 零消耗'));
  const body = element('fieldset', 'drawer-body');
  body.setAttribute('aria-label', '路由条件与建议');
  drawer.append(element('style', '', styles), header, body);

  const choices = [];
  function group(key, title, options) {
    const tasks = key === 'task';
    const row = element('div', tasks ? 'task-grid' : 'choice-group');
    row.setAttribute('role', 'group');
    row.setAttribute('aria-label', title);
    for (const option of options) {
      const action = () => change({ ...input, [key]: option.id });
      const node = button(tasks ? 'task-option' : 'choice', option.name, action, tasks ? option.id : null);
      choices.push({ node, key, id: option.id });
      row.append(node);
    }
    if (tasks) return row;
    const line = element('div', 'condition');
    line.append(element('span', 'condition-label', title), row);
    return line;
  }

  const taskHeading = element('div', 'task-heading');
  const reset = button('text-button', '恢复默认', () => change(DEFAULT_INPUT), 'reset');
  taskHeading.append(element('h3', '', '任务类型'), reset);
  const conditions = element('div', 'conditions');
  conditions.append(group('budget', '预算敏感度', BUDGETS), group('privacy', '隐私等级', PRIVACY_LEVELS),
    group('preference', '偏好权重', PREFERENCES));

  const usage = element('div', 'condition');
  const occupancy = element('div', 'occupancy');
  const meter = element('div', 'meter');
  meter.setAttribute('aria-hidden', 'true');
  const bars = Array.from({ length: MAX_CONCURRENCY }, () => element('span', 'slot'));
  meter.append(...bars);
  const stepper = element('div', 'stepper');
  const less = button('step', '', () => change({ ...input, active: input.active - 1 }), 'minus');
  const more = button('step', '', () => change({ ...input, active: input.active + 1 }), 'plus');
  less.setAttribute('aria-label', '减少并发占用');
  more.setAttribute('aria-label', '增加并发占用');
  const count = element('output', 'active-count');
  count.setAttribute('aria-label', '已占用并发');
  stepper.append(less, count, more);
  occupancy.append(meter, stepper);
  usage.append(element('span', 'condition-label', '并发占用'), occupancy);
  conditions.append(usage);
  body.append(taskHeading, group('task', '任务类型', TASKS), conditions);

  const card = element('section', 'advice-card');
  card.setAttribute('aria-label', '派单建议');
  const result = element('div', 'result');
  result.setAttribute('aria-live', 'polite');
  result.setAttribute('aria-atomic', 'true');
  const headline = element('div', 'headline');
  const primary = element('h3', 'primary-role');
  const isolation = element('span', 'isolation');
  const isolationText = element('span');
  isolation.append(icon('sensitive'), isolationText);
  headline.append(element('span', 'role-label', '主推荐'), primary, isolation);
  const profile = element('p', 'profile');
  const facts = element('div', 'facts');
  const backup = element('strong', 'backup-role');
  const capacityLabel = element('span', 'capacity-label');
  const concurrency = element('strong', 'concurrency');
  facts.append(element('span', '', '备选'), backup, capacityLabel, concurrency);
  result.append(headline, profile, facts);
  const rules = element('ul', 'rules');
  rules.setAttribute('aria-label', '关键安全提醒');
  const toolbar = element('div', 'card-actions');
  const save = button('save-button', '记录决策', () => {
    history = recordDecision(history, input, Date.now());
    renderHistory();
    persist();
    notify('已记录本次决策');
  }, 'save');
  const copy = button('copy-button', '复制派单卡', copyCard, 'copy');
  toolbar.append(save, copy);
  const manual = element('textarea', 'manual-copy');
  manual.setAttribute('aria-label', '手动复制派单建议卡');
  manual.readOnly = true;
  manual.rows = 6;
  const status = element('p', 'action-status');
  status.setAttribute('role', 'status');
  card.append(result, rules, toolbar, manual, status);

  const recent = element('section', 'recent');
  const historyToggle = button('history-toggle', '最近决策', () => expandHistory(historyBody.hidden), 'history');
  const historyCount = element('span', 'history-count');
  historyToggle.append(historyCount, icon('chevron'));
  const historyBody = element('div', 'history-body');
  const historyList = element('div', 'history-list');
  const clear = button('text-button clear-history', '清空记录', () => {
    history = [];
    renderHistory();
    persist();
    historyToggle.focus();
    notify('已清空决策记录');
  });
  historyBody.append(historyList, clear);
  recent.append(historyToggle, historyBody);
  const storageNote = element('p', 'storage-note');
  storageNote.setAttribute('role', 'status');
  body.append(card, recent, storageNote);

  function expandHistory(open) {
    historyBody.hidden = !open;
    historyToggle.setAttribute('aria-expanded', String(open));
  }

  function renderHistory() {
    historyCount.textContent = `${history.length} / ${HISTORY_LIMIT}`;
    clear.hidden = !history.length;
    historyList.replaceChildren();
    if (!history.length) historyList.append(element('p', 'empty-history', '记录决策后，可在这里恢复最近的方案。'));
    for (const entry of history) {
      const route = recommend(entry.input);
      const item = button('history-entry', '', () => {
        change(entry.input);
        expandHistory(false);
        historyToggle.focus();
        notify('已恢复当时的选项和并发占用');
      });
      const description = element('span', 'history-description');
      description.append(element('strong', '', route.task.name), element('span', '', route.primary.name));
      item.append(description, element('span', 'history-time', shortTime(entry.at)), element('span', 'restore', '恢复'));
      historyList.append(item);
    }
  }

  function render() {
    decision = recommend(input);
    for (const { node, key, id } of choices) {
      const selected = key === 'privacy' ? decision.privacy : input[key];
      node.setAttribute('aria-pressed', String(selected === id));
      node.disabled = key === 'privacy' && input.task === 'sensitive';
      node.title = node.disabled ? '敏感配置任务锁定高隐私' : '';
    }
    count.textContent = `${input.active} / ${MAX_CONCURRENCY}`;
    bars.forEach((bar, i) => bar.setAttribute('data-used', String(i < input.active)));
    less.disabled = input.active === 0;
    more.disabled = input.active === MAX_CONCURRENCY;
    primary.textContent = decision.primary.name;
    profile.textContent = decision.privacy === 'high' ? '高隐私任务只在本地隔离副本中执行，原件不外发。' : decision.primary.profile;
    isolationText.textContent = decision.sandboxLabel;
    isolation.setAttribute('data-required', String(decision.requiresSandbox));
    backup.textContent = decision.backup.name;
    backup.title = decision.backup.backupNote;
    capacityLabel.textContent = decision.concurrency ? '建议新增' : '派单状态';
    concurrency.textContent = decision.concurrency ? `${decision.concurrency} 路` : '等待空位';
    concurrency.title = `本方案总上限 ${decision.limit} 路，已占用 ${input.active} 路`;
    rules.replaceChildren(...decision.reminders.map(text => {
      const row = element('li');
      row.append(icon('tick'), element('span', '', text));
      return row;
    }));
    manual.hidden = true;
    manual.value = '';
    status.textContent = '';
  }

  function change(next) {
    input = normalizeInput(next);
    render();
    persist();
  }

  async function notify(text) {
    status.textContent = text;
    try {
      await api?.toast?.(text);
    } catch {
      // 宿主提示不可用时仍有卡片内的实时状态。
    }
  }

  async function copyCard() {
    const current = decision;
    const text = formatDispatchCard(current);
    copy.disabled = true;
    let copied = false;
    try {
      if (typeof api?.copy === 'function') copied = (await api.copy(text)) !== false;
    } catch {
      // 下方提供手动复制。
    }
    if (disposed) return;
    copy.disabled = false;
    if (decision !== current) return;
    manual.hidden = copied;
    if (!copied) {
      manual.value = text;
      manual.focus();
      manual.select();
    }
    notify(copied ? '派单建议卡已复制' : '已选中派单卡，请手动复制');
  }

  const temporary = '本地存储不可用，选项与记录仅在本次打开时保留。';
  let writing = false;
  let dirty = false;

  // 异步宿主串行写入；写入期间的连续调整只提交最后一份快照。
  async function persist() {
    if (typeof api?.storage?.write !== 'function') return;
    dirty = true;
    if (writing) return;
    writing = true;
    while (dirty) {
      dirty = false;
      try {
        const saved = api.storage.write({ input: { ...input }, history: normalizeHistory(history) });
        const ok = typeof saved?.then === 'function' ? await saved : saved;
        if (!disposed) storageNote.textContent = ok === false ? temporary : '';
      } catch {
        if (!disposed) storageNote.textContent = temporary;
      }
    }
    writing = false;
  }

  async function restore() {
    const fallback = { input: { ...DEFAULT_INPUT }, history: [] };
    try {
      let data = api?.storage?.read?.(fallback);
      if (typeof data?.then === 'function') {
        body.disabled = true;
        card.hidden = true;
        storageNote.textContent = '正在恢复本地选项…';
        data = await data;
      }
      if (disposed) return;
      input = normalizeInput(data?.input);
      history = normalizeHistory(data?.history);
      storageNote.textContent = typeof api?.storage?.write === 'function' ? '' : temporary;
    } catch {
      if (disposed) return;
      storageNote.textContent = '无法恢复本地记录，已使用默认选项。';
    }
    body.disabled = false;
    card.hidden = false;
    render();
    renderHistory();
  }

  function onClick(event) {
    if (disposed || body.disabled) return;
    for (let node = event.target; node && node !== drawer; node = node.parentNode) {
      const action = actions.get(node);
      if (action) {
        if (!node.disabled) action();
        return;
      }
    }
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    drawer.removeEventListener('click', onClick);
    drawer.remove();
    mounts.delete(root);
  }

  expandHistory(false);
  drawer.addEventListener('click', onClick);
  root.append(drawer);
  mounts.set(root, dispose);
  restore();
  return dispose;
}
