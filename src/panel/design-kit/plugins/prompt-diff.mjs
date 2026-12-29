// Native ESM resolves this sibling from design-kit/plugins/prompt-diff.mjs.
import {
  SNAPSHOT_LIMIT, STORAGE_KEY, createState, deserializeState, serializeState,
  diffLines, diffRows, diffInline, compareVariables, buildMarkdownReport, copyFinal, filterSnapshots,
  saveSnapshot, deleteSnapshot, loadSnapshot, rollbackSnapshot,
} from './diff-core.mjs';

const PAGE_SIZE = 120;

const styles = `
.pd-drawer {
  --gold:#e5c583; --mint:#83e2ba; --dim:#98b3a8; --rule:#29463c; --ink:#e8f3ec;
  box-sizing:border-box; container-type:inline-size; color-scheme:dark;
  width:100%; min-width:0; max-height:100%; overflow:auto; margin:0; padding:0;
  background:radial-gradient(ellipse at top left,#153b30,transparent 320px),#0a1b17;
  border:1px solid #37554a; border-radius:14px; color:var(--ink);
  font:13px/1.55 system-ui,"Microsoft YaHei",sans-serif;
}
.pd-drawer * { box-sizing:border-box; min-width:0; scrollbar-color:#45685b transparent }
.pd-drawer :is(h2,h3,ol,p) { margin:0; padding:0; color:inherit }
.pd-drawer h2 { font-size:17px; font-weight:650; letter-spacing:.03em }
.pd-drawer h3 { font-size:14px; font-weight:600 }
.pd-drawer .muted { color:var(--dim); font-size:12px; font-variant-numeric:tabular-nums }
.pd-drawer .between,.pd-drawer .pd-row { display:flex; flex-wrap:wrap; align-items:center; gap:7px }
.pd-drawer .between { justify-content:space-between }
.pd-drawer .pd-block { padding:14px; border-bottom:1px solid var(--rule) }
.pd-drawer .pd-head { border-top:2px solid #a98e55; background:#18453332 }
.pd-drawer .pd-brand { color:var(--gold); font:600 10px/1.6 ui-monospace,monospace; letter-spacing:.18em }
.pd-drawer .pd-brand::before { content:''; display:inline-block; width:6px; height:6px; margin:0 8px 0 2px; transform:rotate(45deg); border:1px solid; background:#735924 }
.pd-drawer .btn { appearance:none; margin:0; padding:6px 10px; border:1px solid #3b5b4e; border-radius:7px; background:#153229; color:var(--ink); font:inherit; font-weight:500; cursor:pointer; white-space:nowrap }
.pd-drawer .btn-primary { background:linear-gradient(#eed499,#d3af68); color:#202314; border-color:#efd18b; font-weight:650 }
.pd-drawer .btn-small { font-size:12px; padding:4px 8px }
.pd-drawer .btn:disabled { cursor:default; opacity:.55 }
.pd-drawer .btn:hover:enabled { border-color:var(--gold); color:var(--gold) }
.pd-drawer .btn-primary:hover:enabled { background:#f4d99f; color:#15211c }
.pd-drawer :is(.btn,.control):focus-visible { outline:2px solid var(--gold); outline-offset:2px }
.pd-drawer .pd-editors { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px }
.pd-drawer .field { display:grid; gap:7px; margin:0 }
.pd-drawer .pd-key { color:var(--gold); font:600 12px ui-monospace,monospace }
.pd-drawer .field:last-child .pd-key { color:var(--mint) }
.pd-drawer .control { width:100%; border:1px solid #365248; border-radius:8px; background:#071410; color:var(--ink); padding:8px 10px; box-shadow:inset 0 2px 5px #0002; font:inherit }
.pd-drawer .control::placeholder { color:#7d998d; opacity:1 }
.pd-drawer textarea.control { min-height:96px; resize:vertical; font:13px/1.7 ui-monospace,monospace; tab-size:2 }
.pd-drawer .field:last-child textarea { border-color:#3d7863 }
.pd-drawer .pd-switch { gap:2px; padding:2px; background:#061511; border:1px solid var(--rule); border-radius:8px }
.pd-drawer .pd-switch .btn { border-color:transparent; color:var(--dim); background:transparent; padding:2px 10px; border-radius:5px }
.pd-drawer .pd-switch [aria-pressed=true] { color:var(--gold); background:#294438 }
.pd-drawer .pd-log { max-height:260px; overflow:auto; margin:10px 0; background:#071511; border:1px solid var(--rule); border-radius:8px; font:12px/1.7 ui-monospace,monospace; tab-size:2 }
.pd-drawer .pd-empty { padding:16px 4px; text-align:center; font-family:system-ui,sans-serif }
.pd-drawer .pd-pair { display:grid; grid-template-columns:1fr 1fr }
.pd-drawer .pd-pair > :last-child { border-left:1px solid #42625370 }
.pd-drawer .pd-line { display:flex; gap:5px; padding:3px 6px; color:#c0d4ca }
.pd-drawer .pd-ln { flex:none; min-width:2ch; text-align:right; color:#829f92; user-select:none }
.pd-drawer .pd-sign { flex:none; width:1ch; font-weight:bold; user-select:none }
.pd-drawer .pd-text { white-space:pre-wrap; overflow-wrap:anywhere; unicode-bidi:plaintext }
.pd-drawer .pd-highlight { background:#26694c; color:#ecfff3; border-radius:3px; box-shadow:inset 0 -1px #69c89f }
.pd-drawer .pd-remove .pd-highlight { background:#81402e; color:#fff2e6; box-shadow:inset 0 -1px #e8967d }
.pd-drawer .pd-notice { margin-top:8px; color:var(--gold); font-size:12px }
.pd-drawer .pd-pager { margin-bottom:10px }
.pd-drawer [hidden] { display:none }
.pd-drawer .pd-variables { flex:1 1 12em; max-height:110px; overflow:auto }
.pd-drawer .pd-manual textarea { margin-top:8px }
.pd-drawer .pd-chip { font:12px/1.65 ui-monospace,monospace; padding:0 6px; border-radius:5px; overflow-wrap:anywhere; background:#20362e }
.pd-drawer .pd-add { background:#10382b; color:var(--mint) }
.pd-drawer .pd-remove { background:#3c2420; color:#ffb5a1 }
.pd-drawer .pd-note { display:flex; gap:8px; margin-top:10px }
.pd-drawer .pd-note .btn { flex:none; color:var(--gold) }
.pd-drawer .pd-search { margin-top:8px; font-size:12px }
.pd-drawer .pd-history { max-height:300px; overflow:auto; list-style:none }
.pd-drawer .pd-entry { margin-top:10px; padding:10px 0 1px; border-top:1px solid var(--rule) }
.pd-drawer .pd-title { flex:1 1 9em; font-weight:600; color:var(--gold) }
.pd-drawer .pd-clip { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; unicode-bidi:plaintext }
.pd-drawer .pd-preview { margin:3px 0 8px; color:#c5d8cc }
.pd-drawer [data-action=delete] { color:#ffb5a1; margin-left:auto; background:transparent; border-color:transparent }
.pd-drawer .pd-status { padding:9px 14px; color:var(--mint); overflow-wrap:anywhere }
@container (max-width:340px) {
  .pd-drawer .pd-editors { grid-template-columns:1fr }
  .pd-drawer textarea.control { height:98px }
  .pd-drawer .pd-block { padding:11px }
  .pd-drawer .btn-small { padding:4px 6px }
}
`;

function createView(doc) {
  function el(tag, className, ...children) {
    const node = doc.createElement(tag);
    node.className = className;
    if (children.length === 1 && typeof children[0] === 'string') node.textContent = children[0];
    else node.append(...children);
    return node;
  }

  function button(action, label, kind = 'btn-secondary btn-small') {
    const node = el('button', `btn ${kind}`, label);
    node.type = 'button';
    node.dataset.action = action;
    return node;
  }

  function editor(key, name, hint) {
    const count = el('span', 'muted');
    const input = el('textarea', 'control');
    input.rows = 5;
    input.spellcheck = false;
    input.placeholder = hint;
    input.setAttribute('aria-label', name);
    const caption = el('span', 'between',
      el('span', 'pd-row', el('span', 'pd-key', key), name), count);
    return { input, count, field: el('label', 'field', caption, input) };
  }

  const left = editor('A', '基准版', '粘贴原始提示词…');
  const right = editor('B', '当前版', '输入新版本…');
  const copy = button('copy', '复制当前版', 'btn-primary');
  const swap = button('swap', '交换左右');
  const added = el('span', 'pd-chip pd-add');
  const removed = el('span', 'pd-chip pd-remove');
  const split = button('split', '并排');
  const unified = button('unified', '逐行');
  const notice = el('p', 'pd-notice');
  notice.setAttribute('role', 'status');
  const log = el('div', 'pd-log');
  log.tabIndex = 0;
  log.setAttribute('role', 'region');
  log.setAttribute('aria-label', '行级差异');
  const prev = button('prev', '上一页');
  const next = button('next', '下一页');
  const pageLabel = el('span', 'muted');
  const pager = el('div', 'between pd-pager', prev, pageLabel, next);
  const variables = el('div', 'pd-row pd-variables');
  const report = button('copy-report', '复制差异报告');
  const manual = el('div', 'pd-manual');
  const total = el('span', 'muted');
  total.setAttribute('aria-live', 'polite');
  const note = el('input', 'control');
  note.type = 'text';
  note.placeholder = '快照备注（可选）';
  note.setAttribute('aria-label', '快照备注');
  const save = button('save', '保存快照', 'btn-secondary');
  const search = el('input', 'control pd-search');
  search.type = 'search';
  search.placeholder = '搜索快照备注或正文…';
  search.setAttribute('aria-label', '搜索快照备注或正文');
  const history = el('ol', 'pd-history');
  const storage = el('span', 'muted', '读取中…');
  const message = el('span', 'pd-message');
  const status = el('div', 'between pd-status', storage, message);
  status.setAttribute('role', 'status');

  const panel = el('fieldset', 'pd-drawer',
    el('style', '', styles),
    el('header', 'pd-block pd-head between',
      el('div', '', el('div', 'pd-brand', 'PROMPT DIFF'), el('h2', '', '提示词版本对比器')),
      el('div', 'pd-row', swap, copy)),
    el('div', 'pd-block pd-editors', left.field, right.field),
    el('section', 'pd-block',
      el('div', 'between',
        el('div', 'pd-row', el('h3', '', '行级差异'), added, removed),
        el('div', 'pd-row pd-switch', split, unified)),
      notice, log, pager, el('div', 'between', variables, report), manual),
    el('section', 'pd-block',
      el('div', 'pd-row', el('h3', '', '版本快照'), total),
      el('div', 'pd-note', note, save), search, history),
    status);
  panel.setAttribute('aria-label', '提示词版本对比器');

  function cell(line, change, ...numbers) {
    if (!line) return el('div', 'pd-padding');
    const sign = { add: '+', remove: '−', same: '' }[line.type];
    const text = el('span', 'pd-text');
    const delta = line.type === 'add' ? change?.added : change?.removed;
    if (delta) {
      if (change.prefix) text.append(el('span', '', change.prefix));
      text.append(el('mark', 'pd-highlight', delta));
      if (change.suffix) text.append(el('span', '', change.suffix));
    } else {
      text.textContent = line.text;
    }
    return el('div', `pd-line pd-${line.type}`,
      ...numbers.map(n => el('span', 'pd-ln', String(n))),
      el('span', 'pd-sign', sign), text);
  }

  let diff;
  let paired;
  let page;

  function renderPage(offset = 0) {
    page += offset;
    const start = page * PAGE_SIZE;
    let a = 0;
    let b = 0;
    let index = 0;
    let more = false;
    const rows = doc.createDocumentFragment();
    if (!diff.lines.length) {
      rows.append(el('p', 'muted pd-empty', '输入提示词后，差异会显示在这里'));
    }
    for (const [old, current, peer] of diffRows(diff.lines, paired)) {
      if (index === start + PAGE_SIZE) {
        more = true;
        break;
      }
      const aNo = old ? ++a : '';
      const bNo = current ? ++b : '';
      if (index++ < start) continue;
      const before = old ?? peer;
      const after = current ?? peer;
      const change = before && after && before !== after ? diffInline(before.text, after.text) : null;
      if (paired) {
        rows.append(el('div', 'pd-pair', cell(old, change, aNo), cell(current, change, bNo)));
      } else {
        rows.append(cell(old ?? current, change, aNo, bNo));
      }
    }
    log.replaceChildren(rows);
    log.scrollTop = 0;
    pager.hidden = !page && !more;
    pageLabel.textContent = `第 ${page + 1} 页`;
    prev.disabled = page === 0;
    next.disabled = !more;
  }

  function renderDiff(state) {
    diff = diffLines(state.left, state.right);
    paired = state.mode === 'split';
    split.setAttribute('aria-pressed', String(paired));
    unified.setAttribute('aria-pressed', String(!paired));
    added.textContent = `+${diff.added}`;
    removed.textContent = `-${diff.removed}`;
    notice.textContent = diff.message ?? '';
    notice.hidden = !diff.degraded;
    manual.replaceChildren();
    const firstChange = diff.lines.findIndex(line => line.type !== 'same');
    page = Math.floor(Math.max(0, firstChange) / PAGE_SIZE);
    renderPage();
    left.count.textContent = `${diff.lines.length - diff.added} 行`;
    right.count.textContent = `${diff.lines.length - diff.removed} 行`;
    swap.disabled = state.left === state.right;
    copy.disabled = save.disabled = !state.right.trim();

    const names = compareVariables(state.left, state.right);
    variables.replaceChildren(el('span', 'muted', '变量'));
    for (const [items, label, kind] of [[names.added, '新增 ', 'pd-add'],
      [names.missing, '缺失 ', 'pd-remove'], [names.shared, '', 'pd-same']]) {
      for (const name of items.slice(0, 40)) variables.append(el('span', `pd-chip ${kind}`, label + name));
      if (items.length > 40) variables.append(el('span', 'muted', `另有 ${items.length - 40} 个`));
    }
    if (!names.added.length && !names.missing.length && !names.shared.length) {
      variables.append(el('span', 'muted', '未检测到占位符'));
    }
  }

  function renderHistory(entries) {
    const matches = filterSnapshots(entries, search.value);
    const count = search.value.trim() ? `匹配 ${matches.length} · ` : '';
    total.textContent = `${count}${entries.length} / ${SNAPSHOT_LIMIT}`;
    history.replaceChildren();
    if (!matches.length) {
      const hint = search.value.trim() ? '未找到匹配的快照，请更换关键词' : '保存当前版，随时载入或回滚';
      history.append(el('li', 'muted pd-empty', hint));
    }
    for (const entry of matches) {
      const actions = el('div', 'pd-row');
      for (const [action, label] of [['load-left', '载入左侧'], ['load-right', '载入右侧'],
        ['rollback', '回滚'], ['delete', '删除']]) {
        const control = button(action, label);
        control.dataset.id = entry.id;
        if (action === 'rollback') control.title = '自动备份当前版，再恢复此快照';
        actions.append(control);
      }
      const date = new Date(entry.createdAt).toLocaleString('zh-CN', { hour12: false });
      history.append(el('li', 'pd-entry',
        el('div', 'between', el('span', 'pd-title pd-clip', entry.note || '未命名快照'),
          el('time', 'muted', date)),
        el('p', 'pd-preview pd-clip', entry.text), actions));
    }
  }

  function selectReport(text) {
    const output = el('textarea', 'control');
    output.readOnly = true;
    output.setAttribute('aria-label', '差异报告 Markdown');
    output.value = text;
    manual.replaceChildren(output);
    output.focus();
    output.select();
  }

  return { panel, left: left.input, right: right.input, note, search, save, storage, message,
    renderDiff, renderPage, renderHistory, selectReport };
}

function storageFor(api, doc) {
  try {
    const store = api?.storage;
    if (typeof store?.read === 'function' || typeof store?.write === 'function') return store;
    const local = doc.defaultView?.localStorage;
    if (local) return {
      read: () => local.getItem(STORAGE_KEY),
      write: state => local.setItem(STORAGE_KEY, serializeState(state)),
    };
  } catch {
    // Some embedded documents deny even the storage getter.
  }
  return {};
}

// Sync hosts see edits immediately. For async hosts keep just the newest pending edit.
function createWriter(store, status) {
  let writing = false;
  let pending = null;

  function finish(ok) {
    writing = false;
    if (pending) {
      const latest = pending;
      pending = null;
      write(latest);
    } else {
      status(ok ? '已保存到本地' : '写入失败，仅本次有效');
    }
  }

  function write(state) {
    if (writing) {
      pending = state;
      return;
    }
    try {
      const result = store.write(state);
      if (typeof result?.then === 'function') {
        writing = true;
        status('保存中…');
        Promise.resolve(result).then(value => finish(value !== false), () => finish(false));
      } else {
        finish(result !== false);
      }
    } catch {
      finish(false);
    }
  }
  return write;
}

export function mount(root, api) {
  const doc = root.ownerDocument ?? globalThis.document;
  const view = createView(doc);
  const { panel, left, right, note } = view;
  const store = storageFor(api, doc);
  let state;
  let persist;
  let disposed = false;

  function render(next) {
    const previous = state;
    state = next;
    if (left.value !== next.left) left.value = next.left;
    if (right.value !== next.right) right.value = next.right;
    if (previous?.left !== next.left || previous?.right !== next.right || previous?.mode !== next.mode) {
      view.renderDiff(next);
    }
    if (previous?.snapshots !== next.snapshots) view.renderHistory(next.snapshots);
  }

  async function notify(text) {
    view.message.textContent = text;
    try {
      await api?.toast?.(text);
    } catch {
      // The inline status is also available without a host toast.
    }
  }

  function commit(next, message) {
    if (next !== state) {
      render(next);
      persist?.(next);
    }
    if (message) notify(message);
    else view.message.textContent = '';
  }

  async function copyText(report = false) {
    const { left: before, right: current } = state;
    const text = report ? buildMarkdownReport(before, current) : current;
    const copied = await copyFinal(text, value => {
      if (typeof api?.copy === 'function') return api.copy(value);
      const clipboard = doc.defaultView?.navigator?.clipboard;
      if (typeof clipboard?.writeText !== 'function') return false;
      return clipboard.writeText(value);
    });
    if (disposed || state.right !== current || (report && state.left !== before)) return;
    if (!copied) {
      if (report) view.selectReport(text);
      else {
        right.focus();
        right.select();
      }
    }
    const name = report ? '差异报告' : '当前版';
    notify(copied ? `已复制${name}` : `已选中${name}，请手动复制`);
  }

  function saveCurrent() {
    if (view.save.disabled) return;
    const next = saveSnapshot(state, note.value);
    note.value = '';
    commit(next, '已保存快照');
  }

  function onInput({ target }) {
    if (!state) return;
    if (target === view.search) return view.renderHistory(state.snapshots);
    if (target === left) commit({ ...state, left: left.value });
    if (target === right) commit({ ...state, right: right.value });
  }

  function onKey(event) {
    if (state && event.target === note && event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      saveCurrent();
    }
  }

  function onClick({ target }) {
    if (!state || target.disabled) return;
    const { action, id } = target.dataset;
    switch (action) {
      case 'copy': return copyText();
      case 'copy-report': return copyText(true);
      case 'prev': return view.renderPage(-1);
      case 'next': return view.renderPage(1);
      case 'save': return saveCurrent();
      case 'swap': return commit({ ...state, left: state.right, right: state.left }, '已交换左右版本');
      case 'split':
      case 'unified': return commit({ ...state, mode: action });
      case 'load-left': return commit(loadSnapshot(state, id, 'left'), '已载入基准版');
      case 'load-right': return commit(loadSnapshot(state, id, 'right'), '已载入当前版');
      case 'rollback': return commit(rollbackSnapshot(state, id), '已回滚当前版');
      case 'delete': return commit(deleteSnapshot(state, id), '已删除快照');
    }
  }

  function restore(value, failed = false) {
    if (disposed) return;
    if (!failed && typeof store.write === 'function') {
      persist = createWriter(store, text => {
        if (!disposed) view.storage.textContent = text;
      });
    }
    view.storage.textContent = persist ? '本地存储' : '仅本次有效';
    render(deserializeState(value));
    panel.disabled = false;
  }

  panel.disabled = true;
  panel.addEventListener('input', onInput);
  panel.addEventListener('keydown', onKey);
  panel.addEventListener('click', onClick);
  root.append(panel);
  try {
    const saved = store.read?.(createState());
    if (typeof saved?.then === 'function') {
      Promise.resolve(saved).then(value => restore(value), () => restore(null, true));
    } else {
      restore(saved);
    }
  } catch {
    restore(null, true);
  }

  return function dispose() {
    if (disposed) return;
    disposed = true;
    panel.removeEventListener('input', onInput);
    panel.removeEventListener('keydown', onKey);
    panel.removeEventListener('click', onClick);
    panel.remove();
  };
}
