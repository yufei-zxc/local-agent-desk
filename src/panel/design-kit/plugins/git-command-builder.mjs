import {
  GIT_RECIPES, GROUP_LABELS, RISK_LABELS as RISKS, SHELL_LABELS as SHELLS,
  buildGitCommand, explainCommandRisk, exportRecipesMarkdown, summarizeRecipesByRisk,
} from './git-cmd-core.mjs';
import { injectGitCmdStyles } from './git-cmd-styles.mjs';

const GROUPS = [['all', '全部'], ...Object.entries(GROUP_LABELS), ['favorites', '收藏']];
const BY_ID = new Map(GIT_RECIPES.map(recipe => [recipe.id, recipe]));
const STORAGE_KEY = 'git-command-builder.preferences.v1';
const memory = new WeakMap();

// Storage may be synchronous (Web Storage) or promise-based (workbench API).
function preferences(api, doc, win) {
  const stores = [() => api.storage, () => win.localStorage];
  const unavailable = new Set();
  function access(value, index = 0) {
    const writing = value !== undefined;
    if (index === stores.length) {
      if (writing) memory.set(doc, value);
      return memory.get(doc);
    }
    const fallback = () => access(value, index + 1);
    if (unavailable.has(index)) return fallback();
    const failed = () => {
      unavailable.add(index);
      return fallback();
    };
    const accept = result => {
      if (writing) return result === false ? failed() : undefined;
      if (typeof result === 'string') {
        try { result = JSON.parse(result); } catch { return fallback(); }
      }
      return result && typeof result === 'object' && !Array.isArray(result) ? result : fallback();
    };
    try {
      const store = stores[index]();
      if (!store) return fallback();
      const web = typeof store.getItem === 'function';
      const result = writing
        ? (web ? store.setItem(STORAGE_KEY, JSON.stringify(value)) : store.set(STORAGE_KEY, value))
        : (web ? store.getItem(STORAGE_KEY) : store.get(STORAGE_KEY));
      return result?.then ? Promise.resolve(result).then(accept).catch(failed) : accept(result);
    } catch {
      return failed();
    }
  }

  // Serialize async writes so a slow earlier save cannot undo a later selection.
  let pending;
  return {
    load: () => access(),
    save(value) {
      pending = pending ? pending.then(() => access(value)) : access(value);
      if (!pending?.then) pending = undefined;
    },
  };
}

async function copyText(api, win, text) {
  for (const get of [() => api.clipboard, () => win.navigator?.clipboard]) {
    try {
      const clipboard = get();
      if (!clipboard) continue;
      const result = typeof clipboard === 'function'
        ? await clipboard.call(api, text) : await clipboard.writeText(text);
      if (result !== false) return true;
    } catch { /* Try the browser clipboard when the host cannot write. */ }
  }
  return false;
}

const ICONS = {
  logo: 'M6 8v8m12-8v1a6 6 0 0 1-6 6H9 M9 5a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M21 5a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M9 19a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  all: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  branch: 'M6 3v12 M18 9a9 9 0 0 1-9 9 M21 6a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  undo: 'M3 10h11a6 6 0 0 1 0 12h-3 M9 4l-6 6 6 6',
  sync: 'M3 10a9 9 0 0 1 15-5l3 3 M21 3v5h-5 M21 14a9 9 0 0 1-15 5l-3-3 M3 21v-5h5',
  inspect: 'M3 4v5h5 M3.5 9a9 9 0 1 1 0 6 M12 7v5l3 2',
  stash: 'M3 4h18v5H3z M5 9v11h14V9 M10 13h4',
  cleanup: 'M3 6h18 M9 6V3h6v3 M5 6l1 15h12l1-15 M10 10v7 M14 10v7',
  favorites: 'M12 2.5l3 6.1 6.8 1-4.9 4.8 1.1 6.8-6-3.2-6 3.2 1.1-6.8-4.9-4.8 6.8-1z',
  search: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0 M15 15l6 6',
  powershell: 'M5 4h16l-3 16H2z M9 8l4 4-6 4 M13 16h2',
  bash: 'M12 2v20 M17 6H9a3 3 0 0 0 0 6h6a3 3 0 0 1 0 6H6',
  settings: 'M3 7h4 M11 7h10 M3 17h10 M17 17h4 M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M17 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  reset: 'M3 4v6h6 M3.5 10A9 9 0 1 1 4 16',
  terminal: 'M4 5l7 7-7 7 M12 19h8',
  copy: 'M9 9h12v12H9z M5 15H3V3h12v2',
  export: 'M14 3H5v18h14v-7 M12 12l9-9 M15 3h6v6',
  checklist: 'M3 6l2 2 4-4 M12 6h9 M3 13l2 2 4-4 M12 13h9 M12 20h9 M4 20h2',
  shield: 'M12 2l8 3v6c0 5-3 8-8 11-5-3-8-6-8-11V5z M8 12l3 3 5-6',
  warning: 'M2 20L12 3l10 17z M12 9v4 M12 16v.3',
  arrow: 'M4 12h16 M14 6l6 6-6 6',
};

function elements(doc) {
  function el(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = `gcb-${className}`;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = doc.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const path = doc.createElementNS(ns, 'path');
    path.setAttribute('d', ICONS[name]);
    svg.appendChild(path);
    return svg;
  }
  function button(className, label, glyph) {
    const node = el('button', className);
    node.type = 'button';
    if (glyph) node.appendChild(icon(glyph));
    if (label) node.appendChild(el('span', '', label));
    return node;
  }
  function badge(risk) {
    const node = el('span', 'badge', RISKS[risk]);
    node.setAttribute('data-risk', risk);
    return node;
  }
  return { el, icon, button, badge };
}

function listen(target, event, handler, cleanups) {
  target.addEventListener(event, handler);
  cleanups.push(() => target.removeEventListener(event, handler));
}

function clear(cleanups) {
  for (const release of cleanups.splice(0)) release();
}

export function mount(root, api = {}) {
  const doc = root.ownerDocument;
  const win = doc.defaultView ?? globalThis;
  const { el, icon, button, badge } = elements(doc);
  const store = preferences(api, doc, win);
  const cleanups = [];
  const fieldCleanups = [];
  const on = (node, event, fn) => listen(node, event, fn, cleanups);
  let disposed = false;
  let shell = 'powershell';
  let group = 'all';
  const favorites = new Set();
  let selected = null;
  let params = {};
  let command = '';
  let revision = 0;
  let loaded = false;
  const changed = new Set();
  const touchedStars = new Set();
  let editing = false;

  function save(key) {
    if (!loaded) {
      changed.add(key);
      return;
    }
    store.save({ shell, group, favorites: [...favorites] });
  }

  const app = el('section', 'app');
  app.setAttribute('aria-label', 'Git 命令构建器');
  const header = el('header', 'header');
  const logo = el('div', 'logo');
  logo.appendChild(icon('logo'));
  const dialect = el('div', 'dialect');
  dialect.setAttribute('role', 'group');
  dialect.setAttribute('aria-label', 'Shell 方言');
  const shellButtons = new Map();
  for (const [id, label] of Object.entries(SHELLS)) {
    const choice = button('shell', label, id);
    choice.setAttribute('data-shell', id);
    on(choice, 'click', () => {
      shell = id;
      save('shell');
      updateShell();
    });
    dialect.appendChild(choice);
    shellButtons.set(id, choice);
  }
  const exportButton = button('export', '', 'export');
  exportButton.setAttribute('data-action', 'export');
  exportButton.setAttribute('aria-label', '导出收藏 MD');
  const exportLabel = el('span', '', '导出收藏 MD');
  exportLabel.setAttribute('aria-live', 'polite');
  exportButton.appendChild(exportLabel);
  on(exportButton, 'click', exportFavorites);
  header.append(logo, el('h1', 'title', 'Git 命令构建器'), el('span', 'shell-label', 'Shell 方言'), dialect, exportButton);

  const manual = el('label', 'manual', '剪贴板不可用，请手动复制 Markdown 速查卡：');
  const markdown = el('textarea', 'markdown');
  markdown.readOnly = true;
  markdown.spellcheck = false;
  markdown.rows = 6;
  manual.appendChild(markdown);
  let exportRevision = 0;
  let exportTimer;

  const tabs = el('nav', 'groups');
  tabs.setAttribute('aria-label', '模板分组');
  const groupButtons = new Map();
  const favoriteCount = el('span', 'number');
  for (const [id, label] of GROUPS) {
    const tab = button('group', label, id);
    tab.setAttribute('data-group', id);
    if (id === 'favorites') tab.appendChild(favoriteCount);
    on(tab, 'click', () => {
      group = id;
      save('group');
      filterList();
    });
    groupButtons.set(id, tab);
    tabs.appendChild(tab);
  }

  const main = el('div', 'main');
  const library = el('aside', 'library');
  const libraryHead = el('div', 'library-head');
  const count = el('span', 'number');
  const listTitle = el('h2', 'subtitle', '命令模板');
  const riskSummary = el('span', 'risk-summary');
  riskSummary.setAttribute('data-role', 'risk-summary');
  const riskCounts = new Map();
  for (const risk of Object.keys(RISKS)) {
    const indicator = badge(risk);
    riskCounts.set(risk, indicator);
    riskSummary.appendChild(indicator);
  }
  listTitle.append(count, riskSummary);
  const searchBox = el('label', 'search-box');
  const search = el('input', 'search');
  search.type = 'search';
  search.placeholder = '搜索模板或 Git 命令';
  search.setAttribute('aria-label', search.placeholder);
  search.setAttribute('data-role', 'search');
  search.autocomplete = 'off';
  on(search, 'input', filterList);
  searchBox.append(icon('search'), search, el('kbd', '', '/'));
  libraryHead.append(listTitle, searchBox);
  const list = el('div', 'list');
  list.setAttribute('data-role', 'list');
  const rows = new Map();
  for (const recipe of GIT_RECIPES) {
    const row = el('div', 'row');
    const pick = button('pick');
    pick.setAttribute('data-recipe', recipe.id);
    const caption = el('span', 'caption');
    caption.append(el('span', 'row-title', recipe.title), badge(recipe.riskLevel));
    const syntax = recipe.syntax.replace(' --literal-pathspecs', '').replace(/ --$/, '');
    pick.append(caption, el('code', 'syntax', syntax));
    const star = button('star', '', 'favorites');
    star.setAttribute('data-favorite', recipe.id);
    on(pick, 'click', () => {
      editing = true;
      if (recipe !== selected) select(recipe);
    });
    on(star, 'click', () => {
      if (!loaded) touchedStars.add(recipe.id);
      toggleFavorite(recipe.id);
      resetExport();
      save('favorites');
      filterList(false);
    });
    row.append(pick, star);
    list.appendChild(row);
    const keywords = [recipe.title, syntax, recipe.id, recipe.summary].join(' ').toLowerCase();
    rows.set(recipe, { row, pick, star, keywords });
  }
  const noResults = el('p', 'empty-note', '没有匹配的模板');
  library.append(libraryHead, list, noResults);

  const detail = el('article', 'detail');
  const editor = el('section', 'editor');
  const intro = el('div', 'intro');
  const symbol = el('span', 'symbol');
  const heading = el('div', 'heading');
  const title = el('h2', 'recipe-title');
  const summary = el('p', 'summary');
  heading.append(title, summary);
  intro.append(symbol, heading);

  const notice = el('div', 'notice');
  const warning = el('p', 'warning');
  const safer = button('safer');
  safer.setAttribute('data-action', 'safer');
  const saferText = el('span');
  safer.append(icon('shield'), saferText, icon('arrow'));
  on(safer, 'click', () => {
    if (!command || !selected?.saferAlternative) return;
    const alternative = BY_ID.get(selected.saferAlternative);
    search.value = '';
    if (group !== 'all' && group !== alternative.group) {
      group = alternative.group;
      save('group');
    }
    editing = true;
    select(alternative, params);
    filterList(false);
    rows.get(alternative).row.scrollIntoView?.({ block: 'nearest' });
    title.focus();
  });
  const noticeBody = el('div', 'notice-body');
  noticeBody.append(warning, safer);
  notice.append(icon('warning'), noticeBody);

  const settings = el('div', 'settings');
  const formTitle = el('h3', 'subtitle');
  formTitle.append(icon('settings'), el('span', '', '参数设置'));
  const reset = button('reset', '恢复默认', 'reset');
  reset.setAttribute('data-action', 'reset');
  const fields = el('div', 'fields');
  const controls = new Map();
  on(reset, 'click', () => {
    for (const field of selected.fields) {
      params[field.name] = controls.get(field.name).input.value = field.defaultValue;
    }
    preview();
  });
  settings.append(formTitle, reset);
  editor.append(intro, notice, settings, fields);

  const terminal = el('section', 'terminal');
  const bar = el('div', 'bar');
  const shellName = el('span', 'shell-name');
  const copy = button('copy', '复制命令', 'copy');
  copy.setAttribute('data-action', 'copy');
  on(copy, 'click', copyCommand);
  bar.append(icon('terminal'), el('h3', 'subtitle', '命令预览'), shellName, copy);
  const code = el('code', 'command');
  code.setAttribute('data-role', 'preview');
  code.setAttribute('aria-live', 'polite');
  code.setAttribute('dir', 'ltr');
  const pre = el('pre', 'pre');
  pre.appendChild(code);
  terminal.append(bar, pre);
  const info = el('div', 'info');
  const feedback = el('span', 'feedback');
  feedback.setAttribute('role', 'status');
  const shortcut = el('span', 'shortcut');
  shortcut.append(el('kbd', '', 'Ctrl'), el('span', '', '+'), el('kbd', '', 'Enter'), el('span', '', '复制'));
  info.append(icon('shield'), feedback, shortcut);
  const checklist = el('section', 'checklist');
  checklist.setAttribute('data-role', 'checklist');
  const checkTitle = el('h3', 'subtitle');
  const reminder = el('span', 'reminder', '高风险，请先逐项确认');
  checkTitle.append(icon('checklist'), el('span', '', '执行前检查清单'), reminder);
  const steps = el('ol', 'steps');
  checklist.append(checkTitle, steps);
  detail.append(editor, terminal, info, checklist);

  const empty = el('div', 'empty');
  const emptyTitle = el('h2', 'subtitle');
  const emptyHint = el('p', 'summary');
  const showAll = button('show-all', '查看全部模板');
  on(showAll, 'click', () => {
    group = 'all';
    search.value = '';
    save('group');
    filterList();
  });
  empty.append(icon('search'), emptyTitle, emptyHint, showAll);
  main.append(library, detail, empty);
  app.append(header, manual, tabs, main);

  function toggleFavorite(id) {
    if (favorites.has(id)) favorites.delete(id);
    else favorites.add(id);
  }

  function updateShell() {
    for (const [id, choice] of shellButtons) choice.setAttribute('aria-pressed', String(shell === id));
    shellName.textContent = SHELLS[shell];
    resetExport();
    preview();
  }

  function filterList(scroll = true) {
    for (const [id, tab] of groupButtons) tab.setAttribute('aria-pressed', String(group === id));
    favoriteCount.textContent = String(favorites.size);
    const query = search.value.trim().toLowerCase();
    const matches = [];
    for (const [recipe, { row, star, keywords }] of rows) {
      const starred = favorites.has(recipe.id);
      star.setAttribute('aria-pressed', String(starred));
      star.title = `${starred ? '取消收藏' : '收藏'}：${recipe.title}`;
      star.setAttribute('aria-label', star.title);
      const included = group === 'all' || group === recipe.group || (group === 'favorites' && starred);
      row.hidden = !included || !keywords.includes(query);
      if (!row.hidden) matches.push(recipe);
    }
    if (scroll) list.scrollTop = 0;
    const stats = summarizeRecipesByRisk(matches);
    count.textContent = String(stats.total);
    riskSummary.title = `${stats.withAlternative} 条模板提供安全替代命令`;
    for (const [risk, indicator] of riskCounts) {
      indicator.textContent = String(stats[risk]);
      indicator.title = `${RISKS[risk]} ${stats[risk]} 条`;
      indicator.setAttribute('aria-label', indicator.title);
    }
    noResults.hidden = empty.hidden = matches.length > 0;
    detail.hidden = matches.length === 0;
    if (!matches.length) {
      const noStars = group === 'favorites' && !favorites.size;
      emptyTitle.textContent = noStars ? '还没有收藏模板' : '未找到相关命令';
      emptyHint.textContent = noStars ? '点击模板旁的星标，将常用命令放到这里。' : '试试其他关键词，或切换模板分组。';
    }
    if (!matches.includes(selected)) select(matches[0] ?? null);
  }

  function select(recipe, initial = {}) {
    clear(fieldCleanups);
    fields.replaceChildren();
    controls.clear();
    selected = recipe;
    params = {};
    checklist.hidden = !recipe;
    steps.replaceChildren();
    for (const [item, { row, pick }] of rows) {
      row.setAttribute('data-active', String(item === recipe));
      pick.setAttribute('aria-pressed', String(item === recipe));
    }
    if (recipe) {
      checklist.setAttribute('data-risk', recipe.riskLevel);
      reminder.hidden = recipe.riskLevel !== 'danger';
      for (const step of explainCommandRisk(recipe.id)) steps.appendChild(el('li', '', step));
      editor.setAttribute('data-risk', recipe.riskLevel);
      symbol.replaceChildren(icon(recipe.group));
      title.tabIndex = -1;
      title.replaceChildren(el('span', '', recipe.title), badge(recipe.riskLevel));
      summary.textContent = recipe.summary;
      notice.hidden = !recipe.warning;
      warning.textContent = recipe.warning ?? '';
      safer.hidden = !recipe.saferAlternative;
      if (recipe.saferAlternative) {
        saferText.textContent = `切换到更安全替代命令：${BY_ID.get(recipe.saferAlternative).title}`;
      }
      reset.hidden = !recipe.fields.length;
      if (!recipe.fields.length) fields.appendChild(el('p', 'summary', '此命令无需填写参数。'));
      for (const field of recipe.fields) {
        const { name } = field;
        const label = el('label', 'field');
        const input = el('input', 'input');
        input.type = field.type;
        input.name = name;
        input.setAttribute('data-field', name);
        input.setAttribute('aria-label', field.label);
        input.required = field.required;
        input.spellcheck = false;
        input.autocomplete = 'off';
        input.placeholder = field.defaultValue;
        params[name] = input.value = initial[name] ?? field.defaultValue;
        const hint = el('span', 'hint', field.hint);
        label.append(el('span', 'field-label', field.label), input, hint);
        controls.set(name, { input, hint, field });
        listen(input, 'input', () => {
          editing = true;
          params[name] = input.value;
          preview();
        }, fieldCleanups);
        fields.appendChild(label);
      }
    }
    preview();
  }

  function preview() {
    revision++;
    command = '';
    code.replaceChildren();
    feedback.textContent = '仅生成命令文本，不会执行任何 Git 操作';
    feedback.removeAttribute('data-status');
    for (const { input, hint, field } of controls.values()) {
      input.setAttribute('aria-invalid', 'false');
      hint.textContent = field.hint;
    }
    if (selected) {
      try {
        const result = buildGitCommand(selected.id, params, shell);
        command = result.command;
        if (result.saferAlternative) safer.title = result.saferAlternative;
        // Color only the known template tokens; user input stays a single text node.
        const tokens = selected.syntax.split(' ');
        tokens.forEach((token, i) => {
          const style = i === 0 ? 'git' : token.startsWith('-') ? 'flag' : 'verb';
          code.appendChild(el('span', style, (i ? ' ' : '') + token));
        });
        code.appendChild(el('span', 'args', command.slice(selected.syntax.length)));
      } catch (error) {
        const invalid = controls.get(error.field);
        if (!invalid) throw error;
        invalid.input.setAttribute('aria-invalid', 'true');
        invalid.hint.textContent = error.message;
        safer.removeAttribute('title');
      }
    }
    pre.setAttribute('data-invalid', String(!command));
    copy.disabled = safer.disabled = !command;
  }

  async function copyCommand() {
    if (disposed || !command || copy.disabled) return;
    const current = revision;
    copy.disabled = true;
    const ok = await copyText(api, win, command);
    if (disposed || current !== revision) return;
    copy.disabled = false;
    const message = ok ? '命令已复制到剪贴板' : '复制失败，请手动选择上方命令复制';
    const type = ok ? 'success' : 'error';
    feedback.textContent = message;
    feedback.setAttribute('data-status', type);
    notify(message, type);
  }

  function resetExport() {
    exportRevision++;
    clearTimeout(exportTimer);
    exportLabel.textContent = '导出收藏 MD';
    exportButton.disabled = !favorites.size;
    exportButton.title = favorites.size
      ? `复制 ${favorites.size} 条收藏的 ${SHELLS[shell]} 默认示例为 Markdown`
      : '请先收藏模板';
    manual.hidden = true;
    markdown.value = '';
  }

  async function exportFavorites() {
    if (disposed || !favorites.size || exportButton.disabled) return;
    resetExport();
    const current = exportRevision;
    const text = exportRecipesMarkdown(favorites, shell);
    exportButton.disabled = true;
    const ok = await copyText(api, win, text);
    if (disposed || current !== exportRevision) return;
    resetExport();
    if (ok) {
      exportLabel.textContent = '已复制 MD';
      exportTimer = setTimeout(resetExport, 2200);
      notify(`已复制 ${favorites.size} 条收藏的 Markdown 速查卡`, 'success');
    } else {
      markdown.value = text;
      manual.hidden = false;
      markdown.focus();
      markdown.select?.();
      notify('自动复制失败，请手动复制 Markdown 速查卡', 'error');
    }
  }

  async function notify(message, type) {
    try {
      if (typeof api.toast === 'function') await api.toast(message, type);
      else await api.toast?.[type]?.(message);
    } catch { /* The inline status is always available. */ }
  }

  on(app, 'keydown', event => {
    if (event.isComposing) return;
    if (event.target.tagName === 'TEXTAREA') return;
    if (event.key === '/' && event.target.tagName !== 'INPUT' && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      search.focus();
    } else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && command) {
      event.preventDefault();
      copyCommand();
    }
  });

  function restore(saved = {}) {
    // Preserve interactions that took place while the host was loading preferences.
    if (!changed.has('shell') && typeof saved.shell === 'string' && Object.hasOwn(SHELLS, saved.shell)) shell = saved.shell;
    if (!changed.has('group') && !editing && groupButtons.has(saved.group)) group = saved.group;
    if (Array.isArray(saved.favorites)) {
      for (const id of saved.favorites) if (BY_ID.has(id) && !touchedStars.has(id)) favorites.add(id);
    }
    loaded = true;
    if (changed.size) save();
    if (disposed) return;
    filterList();
    updateShell();
  }

  const releaseStyles = injectGitCmdStyles(doc);
  const saved = store.load();
  if (saved?.then) {
    filterList();
    updateShell();
    saved.then(restore);
  } else {
    restore(saved);
  }
  root.appendChild(app);
  return {
    dispose() {
      if (disposed) return;
      disposed = true;
      clearTimeout(exportTimer);
      clear(fieldCleanups);
      clear(cleanups);
      controls.clear();
      rows.clear();
      app.remove();
      releaseStyles();
    },
  };
}
