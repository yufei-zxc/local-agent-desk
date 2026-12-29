import {
  ACTIVE_LIMIT, ASSISTANT_MIN, DANGER_AT, HANDOFF_AT, HARD_LIMIT, LABEL_LIMIT, SESSION_LIMIT,
  STATUSES, USER_MIN, assistantLevel, checkClosure, filterSessions, gateLine, increment,
  inspectionReport, levelLabel, passesTo95, registerSession, remainingTurns, removeSession,
  restoreSessions, setStatus, summarize, waterAdvice, waterLevel,
} from './ruler-core.mjs';

const MARKS = [0, ASSISTANT_MIN, HANDOFF_AT, DANGER_AT, 100];
const MILESTONES = [
  ['qualify', ASSISTANT_MIN, '合格线'], ['handoff', HANDOFF_AT, '建议交接线'], ['limit', HARD_LIMIT, '硬上限'],
];

function shortTime(timestamp) {
  const date = new Date(timestamp);
  const two = n => String(n).padStart(2, '0');
  return `${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument ?? document;
  const actions = new WeakMap();
  let sessions = [];
  let filter = '全部';
  let disposed = false;
  let writable = false;
  let pendingWrite;
  let viewRevision = 0;

  function el(tag, classes, text) {
    const node = doc.createElement(tag);
    if (classes) node.className = classes;
    if (text != null) node.textContent = text;
    return node;
  }

  function button(text, run, classes = 'btn-secondary btn-small') {
    const node = el('button', `btn ${classes}`, text);
    node.type = 'button';
    actions.set(node, run);
    return node;
  }

  function onClick(event) {
    actions.get(event.target)?.();
  }

  function textInput(name, title, placeholder, type = 'text') {
    const input = el('input', 'control');
    input.type = type;
    input.name = name;
    input.autocomplete = 'off';
    input.setAttribute('aria-label', title);
    input.placeholder = placeholder;
    input.maxLength = LABEL_LIMIT;
    return input;
  }

  const panel = el('section', 'session-ruler');
  panel.setAttribute('aria-label', '会话轮次标尺');
  const header = el('header', 'between');
  const total = el('span', 'muted');
  header.append(el('h2', 'sr-title', '会话轮次标尺'), total);
  const summary = el('div', 'between sr-summary');
  const qualified = el('span', 'sr-qualified');
  const short = el('span', 'sr-short');
  const lamp = el('span', 'sr-lamp');
  summary.append(qualified, short, lamp);
  const historyRow = el('label', 'sr-history', '历史战绩');
  const history = textInput('history', '历史累计通过数 / 总数', '如 34 / 36');
  const forecast = el('span', 'muted', '选填通过数 / 总数');
  forecast.setAttribute('role', 'status');
  historyRow.append(history, forecast);
  const warning = el('div', 'sr-warning');
  warning.setAttribute('role', 'status');

  function updateForecast() {
    const text = history.value.trim();
    const pair = /^(\d+)\s*[/／]\s*(\d+)$/.exec(text);
    let needed;
    if (pair) {
      try {
        needed = passesTo95(Number(pair[1]), Number(pair[2]));
      } catch (error) {
        forecast.textContent = error.message;
        return;
      }
    } else {
      forecast.textContent = text ? '格式：通过数 / 总数' : '选填通过数 / 总数';
      return;
    }
    forecast.textContent = needed ? `再通过 ${needed} 条可达 95%` : '已达 95%，还需 0 条';
  }

  const form = el('form', 'sr-form');
  form.autocomplete = 'off';
  const fields = el('div', 'sr-fields');
  function field(name, title, type) {
    const label = el('label', 'field', title);
    const input = el('input', 'control');
    input.name = name;
    input.type = type;
    if (type === 'number') {
      input.min = '0';
      input.max = String(Number.MAX_SAFE_INTEGER);
      input.step = '1';
      input.value = '0';
    }
    label.append(input);
    fields.append(label);
    return input;
  }
  const label = field('label', '脱敏代号', 'text');
  label.required = true;
  label.maxLength = LABEL_LIMIT;
  label.placeholder = '如 A07';
  const user = field('userTurns', '用户轮', 'number');
  const assistant = field('assistantTurns', '助手轮', 'number');
  const formFooter = el('div', 'between');
  const tags = textInput('tags', '本地备注 / 标签', '备注 / 标签（可选，仅本地）');
  const hint = el('div', 'sr-note');
  const submit = el('button', 'btn btn-primary', '＋ 登记会话');
  submit.type = 'submit';
  submit.disabled = true;
  formFooter.append(tags, submit);
  const formError = el('div', 'sr-error');
  formError.setAttribute('role', 'alert');
  form.append(fields, formFooter, hint, formError);

  const storageNote = el('div', 'sr-note', '正在读取本地记录…');
  storageNote.setAttribute('role', 'status');
  const toolbar = el('div', 'between sr-toolbar');
  const search = textInput('search', '搜索代号或标签', '搜索代号、备注或标签', 'search');
  const reportFeedback = el('div', 'sr-note');
  reportFeedback.setAttribute('role', 'status');
  const reportButton = button('复制巡检报告', () => {
    const rows = visibleRows();
    if (rows.length) copyText(inspectionReport(rows), '巡检报告', reportFeedback);
  }, 'btn-small sr-copy');
  reportButton.title = '仅复制当前筛选结果，不含备注或标签';
  reportButton.disabled = true;
  toolbar.append(search, reportButton);
  const filters = el('div', 'sr-filters');
  filters.setAttribute('role', 'group');
  filters.setAttribute('aria-label', '按状态筛选');
  const tabs = ['全部', ...STATUSES].map(status => {
    const tab = button(status, () => {
      filter = status;
      render();
    }, 'btn-small sr-tab');
    filters.append(tab);
    return { status, tab };
  });
  const list = el('div', 'sr-list');
  panel.append(el('style', '', styles), header, summary, historyRow, warning, form, storageNote,
    toolbar, reportFeedback, filters, list);

  function onInput(event) {
    if (event.target === history) updateForecast();
    if (event.target === search) render();
  }

  function ruler(turns) {
    const scale = el('div', 'sr-scale');
    scale.setAttribute('aria-hidden', 'true');
    for (const mark of MARKS.slice(0, -1)) {
      const level = assistantLevel(mark);
      const band = el('span', 'sr-band', level);
      band.setAttribute('data-level', level);
      band.append(el('span', 'sr-mark', String(mark)));
      scale.append(band);
    }
    scale.append(el('span', 'sr-end', '100+'));
    if (turns != null) {
      const pin = el('span', 'sr-pin');
      pin.style.left = `${Math.min(100, turns)}%`;
      scale.append(pin);
    }
    return scale;
  }

  function milestoneBar(turns) {
    const remaining = remainingTurns(turns);
    const strip = el('div', 'sr-milestones');
    for (const [key, target, name] of MILESTONES) {
      const title = `距 ${target} 轮${name}`;
      const cell = el('div', 'sr-milestone');
      cell.setAttribute('data-level', assistantLevel(target));
      const progress = el('progress');
      progress.max = target;
      progress.value = target - remaining[key];
      progress.setAttribute('aria-label', title);
      cell.append(el('span', '', title), progress, el('span', '', `剩 ${remaining[key]} 轮`));
      strip.append(cell);
    }
    return strip;
  }

  async function copyText(text, name, feedback) {
    const revision = viewRevision;
    let copied = false;
    try {
      copied = typeof api?.copy === 'function' && (await api.copy(text)) !== false;
    } catch { /* 剪贴板不可用时展示可选文本。 */ }
    if (disposed || revision !== viewRevision) return;
    if (!copied) {
      const manual = el('textarea', 'control');
      manual.readOnly = true;
      manual.rows = Math.min(8, 2 + text.split('\n').length);
      manual.value = text;
      manual.setAttribute('aria-label', name);
      feedback.replaceChildren(el('span', '', `请手动复制下方${name}：`), manual);
      manual.focus();
      manual.select();
      return;
    }
    feedback.replaceChildren();
    const message = `已复制${name}`;
    if (typeof api?.toast === 'function') {
      try {
        await api.toast(message);
        return;
      } catch { /* 宿主提示不可用时在卡片内反馈。 */ }
    }
    if (!disposed && revision === viewRevision) feedback.textContent = message;
  }

  function metrics(title, value, min) {
    const group = el('span', 'sr-metric', title);
    group.append(el('b', '', String(value)), el('span', 'muted', `/ ${min}`));
    return group;
  }

  function card(row) {
    const item = el('article', 'result sr-card');
    const details = el('div');
    const tools = el('div', 'sr-tools');
    const feedback = el('div', 'sr-note');
    feedback.setAttribute('role', 'status');

    function showDetails() {
      const high = row.assistantTurns >= HANDOFF_AT;
      const tone = high ? assistantLevel(row.assistantTurns) : waterLevel(row);
      const badge = el('span', 'sr-badge', levelLabel(row));
      badge.setAttribute('data-level', tone);
      const heading = el('div', 'sr-heading');
      heading.append(el('strong', 'sr-label', row.label), el('span', 'muted', row.status), badge);
      const counts = el('div', 'sr-counts');
      counts.append(metrics('用户', row.userTurns, USER_MIN), metrics('助手', row.assistantTurns, ASSISTANT_MIN),
        el('span', 'muted sr-time', shortTime(row.updatedAt)));
      details.replaceChildren(heading);
      if (row.tags) details.append(el('div', 'muted sr-tags', row.tags));
      details.append(counts, ruler(row.assistantTurns));
      if (row.status === '进行中') details.append(milestoneBar(row.assistantTurns));
      if (high && row.status === '进行中') {
        const tip = el('div', 'sr-tip', waterAdvice(row));
        tip.setAttribute('data-level', tone);
        details.append(tip);
      }
    }

    // 用记录引用区分同名会话。计数时原位更新，保留快捷键焦点和列表位置。
    function count(role, step) {
      let next;
      try {
        next = increment(row, role, step);
      } catch (error) {
        feedback.textContent = error.message;
        return;
      }
      sessions = sessions.map(entry => entry === row ? next : entry);
      row = next;
      feedback.replaceChildren();
      showDetails();
      showTools();
      updateSummary();
      save();
    }

    function change(status) {
      sessions = status ? sessions.map(entry => entry === row ? setStatus(row, status) : entry)
        : removeSession(sessions, row);
      render();
      save();
    }

    function confirmDelete() {
      tools.replaceChildren(el('span', 'muted', '删除这条记录？'), button('取消', showTools),
        button('确认删除', () => change(null), 'btn-small sr-delete'));
    }

    function requestClosure() {
      const check = checkClosure(row);
      if (check.ok) return change('已结单');
      const message = el('span', 'sr-gap', `未达标：${check.reason}。强制结单不计入合格数。`);
      message.setAttribute('role', 'alert');
      tools.replaceChildren(message, button('继续推进', showTools),
        button('确认强制结单', () => change('已结单'), 'btn-small sr-delete'));
    }

    function showTools() {
      tools.replaceChildren(button('复制门禁', () => copyText(gateLine(row), '门禁自检行', feedback), 'btn-small sr-copy'));
      if (row.status === '进行中') {
        tools.append(button('标记已结单', requestClosure));
      } else {
        tools.append(button('恢复进行中', () => change('进行中')));
      }
      if (row.status !== '已归档') tools.append(button('归档', () => change('已归档')));
      tools.append(button('删除', confirmDelete, 'btn-small sr-delete'));
    }

    showDetails();
    showTools();
    item.append(details);
    if (row.status === '进行中') {
      const quick = el('div', 'sr-quick');
      quick.append(button('+1 用户轮', () => count('user', 1)), button('+1 助手轮', () => count('assistant', 1)),
        button('+5 助手轮', () => count('assistant', 5)));
      item.append(quick);
    }
    item.append(tools, feedback);
    return item;
  }

  function updateSummary() {
    viewRevision++;
    reportFeedback.replaceChildren();
    const { qualified: passed, short: low, active, warning: over } = summarize(sessions);
    total.textContent = `已登记 ${sessions.length} / ${SESSION_LIMIT}`;
    qualified.textContent = `已结单合格 ${passed}`;
    short.textContent = `偏短 ${low}`;
    lamp.textContent = `进行中 ${active} / ${ACTIVE_LIMIT}`;
    lamp.setAttribute('data-over', String(over));
    warning.textContent = over ? `并发超限：已有 ${active} 条进行中，建议先结单或交接。` : '';
    hint.textContent = sessions.length === SESSION_LIMIT ? `已满 ${SESSION_LIMIT} 条，新增将移除最早更新项` : '';
  }

  function visibleRows() {
    return filterSessions(sessions, filter, search.value);
  }

  function render() {
    updateSummary();
    for (const { tab, status } of tabs) {
      tab.textContent = `${status} ${filterSessions(sessions, status).length}`;
      tab.setAttribute('aria-pressed', String(filter === status));
    }
    const visible = visibleRows();
    reportButton.disabled = visible.length === 0;
    if (visible.length) {
      list.replaceChildren(...visible.map(card));
    } else {
      const empty = el('div', 'result sr-empty');
      if (search.value.trim()) {
        empty.append(el('strong', '', '当前筛选下没有匹配的会话'), button('清空搜索', () => {
          search.value = '';
          render();
          search.focus();
        }));
      } else {
        const title = filter === '全部' ? '登记第一条会话，开始计数' : `暂无「${filter}」会话`;
        empty.append(el('strong', '', title), ruler(), el('span', 'muted', `上方为助手轮次刻度，用户不足 ${USER_MIN} 轮也计为偏短。`));
      }
      list.replaceChildren(empty);
    }
  }

  function onSubmit(event) {
    event.preventDefault();
    if (submit.disabled) return;
    try {
      sessions = registerSession(sessions, {
        label: label.value, tags: tags.value, userTurns: Number(user.value), assistantTurns: Number(assistant.value),
      });
    } catch (error) {
      formError.textContent = error.message;
      return;
    }
    label.value = tags.value = search.value = '';
    user.value = assistant.value = '0';
    formError.textContent = '';
    if (filter !== '进行中') filter = '全部';
    render();
    save();
    label.focus();
  }

  function save() {
    if (!writable) return;
    // 快速连击也按修改顺序写入；每次操作都会生成新的数组快照。
    const snapshot = sessions;
    function report(result) {
      if (!disposed) storageNote.textContent = result === false ? '本地保存失败，最新修改仅在当前抽屉中可见。' : '';
    }
    function write() {
      try {
        const result = api.storage.write(snapshot);
        if (result?.then) return Promise.resolve(result).then(report, () => report(false));
        report(result);
      } catch { report(false); }
    }
    pendingWrite = pendingWrite ? pendingWrite.then(write) : write();
  }

  function ready(value, readOK) {
    if (disposed) return;
    sessions = restoreSessions(value);
    writable = readOK && typeof api?.storage?.write === 'function';
    storageNote.textContent = writable ? '' : '本地存储不可用，本次修改仅在当前抽屉中保留。';
    submit.disabled = false;
    render();
  }

  function load() {
    if (typeof api?.storage?.read !== 'function') return ready([], false);
    let stored;
    try {
      stored = api.storage.read([]);
    } catch {
      return ready([], false);
    }
    if (stored?.then) {
      Promise.resolve(stored).then(value => ready(value, true), () => ready([], false));
    } else {
      ready(stored, true);
    }
  }

  form.addEventListener('submit', onSubmit);
  panel.addEventListener('click', onClick);
  panel.addEventListener('input', onInput);
  root.append(panel);
  load();

  return function dispose() {
    if (disposed) return pendingWrite;
    disposed = true;
    form.removeEventListener('submit', onSubmit);
    panel.removeEventListener('click', onClick);
    panel.removeEventListener('input', onInput);
    panel.remove();
    return pendingWrite;
  };
}

const styles = `
.session-ruler {
  --mint: #80e5bd; --gold: #d7b778; --ink: #e4f4ed; --dim: #99b8ad;
  --edge: #264d41; --red: #ff9784;
  box-sizing: border-box; min-width: 0; max-height: 100%; overflow: auto;
  padding: 14px; color-scheme: dark; color: var(--ink);
  font: 13px/1.5 system-ui, sans-serif; font-variant-numeric: tabular-nums;
  background: radial-gradient(ellipse 95% 260px at 8% 0, #143e32, transparent), #081b17;
  border-top: 2px solid #a8884c; scrollbar-color: #386254 #081b17;
}
.session-ruler *, .session-ruler *::before, .session-ruler *::after { box-sizing: border-box; }
.session-ruler .between, .session-ruler .sr-heading, .session-ruler .sr-counts,
.session-ruler .sr-tools { display: flex; align-items: center; gap: 8px; }
.session-ruler .between { justify-content: space-between; }
.session-ruler .muted { color: var(--dim); font-size: 12px; }
.session-ruler .sr-title {
  display: flex; align-items: center; gap: 9px; margin: 0; color: var(--ink);
  font-size: 17px; font-weight: 650; letter-spacing: .04em;
}
.session-ruler .sr-title::before {
  content: ''; width: 24px; height: 14px; border: 1px solid var(--gold); border-radius: 3px;
  background: repeating-linear-gradient(90deg, transparent 0 3px, var(--gold) 3px 4px) left top / 100% 55% no-repeat;
  transform: rotate(-14deg);
}
.session-ruler .sr-summary {
  margin-top: 10px; padding: 7px 9px; border: 1px solid #37604e; border-radius: 8px;
  background: #0a241e; color: var(--dim); font-size: 12px;
}
.session-ruler .sr-qualified { color: var(--mint); }
.session-ruler .sr-history {
  display: grid; grid-template-columns: auto minmax(74px, 28%) 1fr; align-items: center;
  gap: 8px; margin-top: 8px; color: var(--gold); font-size: 12px; overflow-wrap: anywhere;
}
.session-ruler .sr-history .control { padding: 4px 6px; text-align: center; }
.session-ruler .sr-toolbar { margin-top: 10px; }
.session-ruler .sr-toolbar .btn { min-height: 34px; }
.session-ruler .sr-lamp {
  display: inline-flex; align-items: center; gap: 7px; padding: 4px 9px; white-space: nowrap;
  font-size: 12px; border: 1px solid #32614f; border-radius: 20px; color: var(--mint); background: #09291f;
}
.session-ruler .sr-lamp::before {
  content: ''; width: 7px; height: 7px; border-radius: 50%; background: currentColor; box-shadow: 0 0 7px currentColor;
}
.session-ruler .sr-lamp[data-over="true"], .session-ruler .sr-warning {
  color: #ffdc64; border-color: #917434; background: #392f14;
}
.session-ruler .sr-warning { margin-top: 10px; padding: 7px 10px; font-size: 12px; border-left: 3px solid; }
.session-ruler .sr-form {
  margin: 10px 0 0; padding: 11px; border-radius: 10px; border: 1px solid #64563a; background: #102c24;
}
.session-ruler .sr-fields { display: grid; grid-template-columns: minmax(0, 1fr) 20% 20%; gap: 8px; margin-bottom: 10px; }
.session-ruler .field { display: grid; gap: 5px; min-width: 0; margin: 0; font-size: 12px; color: var(--gold); }
.session-ruler .control {
  width: 100%; min-width: 0; padding: 7px 8px; border-radius: 6px; border: 1px solid #35584b;
  font: inherit; font-size: 13px; color: var(--ink); background: #071d17;
}
.session-ruler .control::placeholder { color: #82a397; }
.session-ruler .btn {
  display: inline-flex; align-items: center; justify-content: center; min-height: 32px;
  border-radius: 6px; border: 1px solid transparent; padding: 5px 12px;
  font: inherit; white-space: nowrap; cursor: pointer; color: var(--ink); background: transparent;
}
.session-ruler .btn:disabled { opacity: .55; cursor: default; }
.session-ruler .btn-small { min-height: 29px; font-size: 12px; padding: 4px 8px; }
.session-ruler .btn-primary { background: linear-gradient(#91ecc9, #64cca4); color: #062a1e; font-weight: 700; }
.session-ruler .btn-secondary { background: #173b31; color: #cff2e3; border-color: #32594b; }
.session-ruler .btn:hover:not(:disabled) { border-color: var(--gold); box-shadow: inset 0 0 0 1px #d7b77844; }
.session-ruler :is(.btn, .control):focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }
.session-ruler .sr-note, .session-ruler .sr-error, .session-ruler .sr-tip { margin-top: 7px; color: var(--gold); font-size: 12px; }
.session-ruler .sr-note textarea { display: block; margin-top: 5px; resize: vertical; }
.session-ruler .sr-error, .session-ruler .sr-delete { color: var(--red); }
.session-ruler :is(.sr-note, .sr-error, .sr-warning):empty { display: none; }
.session-ruler .sr-filters {
  display: grid; grid-template-columns: repeat(4, 1fr); gap: 3px; margin: 6px 0 10px; border-bottom: 1px solid var(--edge);
}
.session-ruler .sr-tab { border-radius: 4px 4px 0 0; border-bottom: 2px solid transparent; color: var(--dim); padding: 6px 1px; }
.session-ruler .sr-tab[aria-pressed="true"] { color: var(--gold); border-bottom-color: var(--gold); background: #ccb2770d; }
.session-ruler .sr-list { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; }
.session-ruler .result { padding: 12px; border-radius: 10px; border: 1px solid var(--edge); background: #102922; }
.session-ruler .sr-empty { padding: 20px 14px; border-style: dashed; color: #c1ded1; text-align: center; }
.session-ruler .sr-empty .sr-scale { margin-block: 16px; }
.session-ruler .sr-empty .btn { display: flex; margin: 10px auto 0; }
.session-ruler .sr-label { flex: 1; min-width: 0; font-size: 14px; overflow-wrap: anywhere; }
.session-ruler .sr-tags { margin-top: 4px; overflow-wrap: anywhere; }
.session-ruler [data-level="偏短"] { --tone: #a2bbbb; }
.session-ruler [data-level="健康"] { --tone: var(--mint); }
.session-ruler [data-level="交接"] { --tone: #eac174; }
.session-ruler [data-level="危险"] { --tone: var(--red); }
.session-ruler .sr-badge { padding: 1px 7px; border-radius: 5px; font-size: 12px; color: var(--tone); border: 1px solid currentColor; }
.session-ruler .sr-tip { color: var(--tone); }
.session-ruler .sr-counts { flex-wrap: wrap; gap: 3px 16px; margin-top: 6px; }
.session-ruler .sr-metric { display: inline-flex; align-items: baseline; gap: 5px; color: #c6dfd4; font-size: 12px; }
.session-ruler .sr-metric b { color: var(--ink); font-size: 19px; font-weight: 600; }
.session-ruler .sr-time { margin-left: auto; font-size: 11px; }
.session-ruler .sr-scale {
  display: grid; grid-template-columns: ${MARKS.slice(1).map((mark, i) => `${mark - MARKS[i]}fr`).join(' ')};
  position: relative; margin: 8px 6px 0; height: 42px; font-size: 11px; line-height: 14px; color: var(--dim);
}
.session-ruler .sr-band { position: relative; text-align: center; color: var(--tone); }
.session-ruler .sr-band::before {
  content: ''; position: absolute; inset: 17px 1px auto 0; height: 7px; background: var(--tone); opacity: .64;
}
.session-ruler .sr-scale::after {
  content: ''; position: absolute; inset: 17px 0 auto; height: 7px;
  background: repeating-linear-gradient(90deg, #09231bcc 0 1px, transparent 1px 5%),
              repeating-linear-gradient(90deg, #09231b99 0 1px, transparent 1px 1%) top / 100% 3px no-repeat;
}
.session-ruler .sr-mark, .session-ruler .sr-end { position: absolute; bottom: 0; color: var(--dim); }
.session-ruler .sr-mark { left: 0; transform: translateX(-50%); }
.session-ruler .sr-end { right: -6px; }
.session-ruler .sr-pin {
  position: absolute; z-index: 1; top: 14px; width: 3px; height: 13px; transform: translateX(-50%);
  border-radius: 2px; background: #fff7d9; box-shadow: 0 0 0 1px #081b17, 0 0 5px #ffe497;
}
.session-ruler .sr-milestones {
  display: grid; grid-template-columns: 1fr 1.28fr 1fr; gap: 10px; margin-top: 9px;
  padding-top: 7px; border-top: 1px dashed var(--edge); text-align: center; font-size: 11px; color: var(--dim);
}
.session-ruler .sr-milestone { min-width: 0; }
.session-ruler .sr-milestone span:last-child { color: var(--tone); font-size: 12px; }
.session-ruler .sr-milestone progress {
  display: block; width: 100%; height: 4px; margin: 4px 0; border: 0; border-radius: 4px;
  overflow: hidden; appearance: none; background: #29473f; accent-color: var(--tone);
}
.session-ruler .sr-milestone progress::-webkit-progress-bar { background: #29473f; }
.session-ruler .sr-milestone progress::-webkit-progress-value { background: var(--tone); }
.session-ruler .sr-milestone progress::-moz-progress-bar { background: var(--tone); }
.session-ruler .sr-gap { flex-basis: 100%; color: var(--gold); font-size: 12px; }
.session-ruler .sr-quick { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin-top: 10px; }
.session-ruler .sr-tools { flex-wrap: wrap; gap: 5px; border-top: 1px solid var(--edge); padding-top: 9px; margin-top: 10px; }
.session-ruler .sr-copy { margin-right: auto; color: var(--mint); border-color: #3c8067; }
`;
