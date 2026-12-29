export const DECK_LABELS = Object.freeze({
  vscode: 'VS Code',
  browser: '浏览器',
  windows: '操作系统',
  'git-cli': 'Git CLI',
  markdown: 'Markdown',
  'vim-basic': 'Vim 基础',
});

// A chord is pressed simultaneously. A literal is typed in order, including spaces.
function chord(id, title, summary, winKeys, macKeys, tags) {
  return { id, title, summary, winKeys, macKeys, tags, kind: 'chord' };
}

function literal(id, title, summary, text, tags) {
  return { id, title, summary, winKeys: [text], macKeys: [text], tags, kind: 'literal' };
}

function group(deck, rows) {
  return Object.freeze(rows.map(row => Object.freeze({
    ...row, deck, id: `${deck}-${row.id}`,
    winKeys: Object.freeze(row.winKeys), macKeys: Object.freeze(row.macKeys),
    tags: Object.freeze(row.tags),
  })));
}

export const SHORTCUT_DECKS = Object.freeze({
  vscode: group('vscode', [
    chord('palette', '打开命令面板', '快速查找并执行编辑器中的任意命令。', ['Ctrl', 'Shift', 'P'], ['Cmd', 'Shift', 'P'], ['命令', 'command palette']),
    chord('quick-open', '快速打开文件', '输入文件名，跳转到工作区中的文件。', ['Ctrl', 'P'], ['Cmd', 'P'], ['搜索', 'quick open']),
    chord('comment', '切换行注释', '为当前行或选中的多行添加或取消注释。', ['Ctrl', '/'], ['Cmd', '/'], ['编辑', 'comment']),
    chord('format', '格式化文档', '使用已配置的格式化工具整理当前文件。', ['Shift', 'Alt', 'F'], ['Shift', 'Option', 'F'], ['排版', 'format document']),
    chord('terminal', '切换集成终端', '在编辑器底部显示或隐藏终端面板。', ['Ctrl', '`'], ['Ctrl', '`'], ['terminal', '命令行']),
    chord('search', '全局搜索', '在整个工作区中查找文本。', ['Ctrl', 'Shift', 'F'], ['Cmd', 'Shift', 'F'], ['查找', 'search']),
    chord('select-next', '选中下一个匹配项', '逐个选中相同文本，用多个光标一起编辑。', ['Ctrl', 'D'], ['Cmd', 'D'], ['多光标', 'multi cursor']),
    chord('rename', '重命名符号', '同步更新变量或函数及其引用处的名称。', ['F2'], ['F2'], ['重构', 'rename']),
    chord('move-up', '向上移动行', '将当前行或选中代码块向上移动一行。', ['Alt', 'ArrowUp'], ['Option', 'ArrowUp'], ['编辑', 'move line']),
    chord('copy-down', '向下复制行', '在下方插入当前行或选区的副本。', ['Shift', 'Alt', 'ArrowDown'], ['Shift', 'Option', 'ArrowDown'], ['编辑', 'copy line']),
    chord('sidebar', '切换主侧边栏', '显示或隐藏侧边栏，调整编辑空间。', ['Ctrl', 'B'], ['Cmd', 'B'], ['布局', 'sidebar']),
    chord('split', '拆分编辑器', '在旁边的编辑器组中打开当前文件。', ['Ctrl', '\\'], ['Cmd', '\\'], ['分屏', 'split editor']),
  ]),
  browser: group('browser', [
    chord('restore-tab', '恢复关闭的标签页', '重新打开最近关闭的标签页或窗口。', ['Ctrl', 'Shift', 'T'], ['Cmd', 'Shift', 'T'], ['撤销', 'reopen tab']),
    chord('new-tab', '新建标签页', '在当前浏览器窗口中打开一个新标签页。', ['Ctrl', 'T'], ['Cmd', 'T'], ['标签', 'new tab']),
    chord('address', '聚焦地址栏', '选中当前网址，直接输入新地址或搜索词。', ['Ctrl', 'L'], ['Cmd', 'L'], ['导航', 'url', 'location']),
    chord('close-tab', '关闭当前标签页', '关闭正在浏览的页面。', ['Ctrl', 'W'], ['Cmd', 'W'], ['标签', 'close tab']),
    chord('refresh', '刷新页面', '重新加载当前网页。', ['Ctrl', 'R'], ['Cmd', 'R'], ['刷新', 'reload']),
    chord('find', '页内查找', '在当前页面中搜索并定位文字。', ['Ctrl', 'F'], ['Cmd', 'F'], ['搜索', 'find']),
    chord('bookmark', '添加书签', '将当前网页保存到浏览器书签中。', ['Ctrl', 'D'], ['Cmd', 'D'], ['收藏', 'bookmark']),
    chord('new-window', '新建窗口', '打开独立的浏览器窗口。', ['Ctrl', 'N'], ['Cmd', 'N'], ['窗口', 'new window']),
    chord('incognito', '打开无痕窗口', '在 Chrome 中开启新的无痕浏览会话。', ['Ctrl', 'Shift', 'N'], ['Cmd', 'Shift', 'N'], ['隐私', 'incognito']),
    chord('zoom-in', '放大网页', '增大当前页面的显示比例。', ['Ctrl', '+'], ['Cmd', '+'], ['缩放', 'zoom in']),
    chord('zoom-reset', '重置缩放', '将页面缩放恢复为默认比例。', ['Ctrl', '0'], ['Cmd', '0'], ['缩放', 'zoom reset']),
    chord('devtools', '打开开发者工具', '在 Chrome 中检查页面结构与控制台。', ['Ctrl', 'Shift', 'I'], ['Cmd', 'Option', 'I'], ['调试', 'devtools']),
  ]),
  windows: group('windows', [
    chord('screenshot', '区域截图', '框选屏幕的一部分并截取图像。', ['Win', 'Shift', 'S'], ['Cmd', 'Shift', '4'], ['截屏', 'screenshot']),
    chord('switch', '切换应用', '在已打开的应用之间快速切换。', ['Alt', 'Tab'], ['Cmd', 'Tab'], ['多任务', 'switch app']),
    chord('lock', '锁定屏幕', '立即锁屏，返回时需重新验证身份。', ['Win', 'L'], ['Ctrl', 'Cmd', 'Q'], ['安全', 'lock']),
    chord('search', '系统搜索', '打开系统搜索或聚焦搜索，查找应用和文件。', ['Win', 'S'], ['Cmd', 'Space'], ['启动', 'spotlight']),
    chord('emoji', '打开表情面板', '在输入位置插入表情和特殊符号。', ['Win', '.'], ['Ctrl', 'Cmd', 'Space'], ['输入', 'emoji']),
    chord('overview', '查看所有窗口', '打开任务视图或调度中心，浏览各个桌面。', ['Win', 'Tab'], ['Ctrl', 'ArrowUp'], ['多任务', 'mission control']),
    chord('desktop', '显示桌面', '暂时移开窗口，查看桌面上的文件。', ['Win', 'D'], ['F11'], ['窗口', 'desktop']),
    chord('input', '切换输入法', '在已启用的键盘布局或输入法间切换。', ['Win', 'Space'], ['Ctrl', 'Space'], ['语言', 'input source']),
    chord('tasks', '管理无响应的应用', '打开任务管理器或强制退出窗口。', ['Ctrl', 'Shift', 'Esc'], ['Cmd', 'Option', 'Esc'], ['进程', 'task manager']),
    chord('folder', '新建文件夹', '在资源管理器或访达的当前位置创建文件夹。', ['Ctrl', 'Shift', 'N'], ['Cmd', 'Shift', 'N'], ['文件', 'finder', 'new folder']),
    chord('properties', '查看文件信息', '打开所选项目的属性或显示简介窗口。', ['Alt', 'Enter'], ['Cmd', 'I'], ['文件', '属性', 'properties']),
    chord('rename', '重命名文件', '编辑资源管理器或访达中的文件名。', ['F2'], ['Enter'], ['文件', 'finder', 'rename']),
  ]),
  'git-cli': group('git-cli', [
    literal('status', '查看工作区状态', '列出已暂存、未暂存和未跟踪的文件。', 'git status', ['状态', '工作树']),
    literal('diff', '比较未暂存的修改', '对比工作区与暂存区的内容差异。', 'git diff', ['差异', '对比']),
    literal('cached', '查看待提交的修改', '比较暂存区与最近一次提交的差异。', 'git diff --cached', ['暂存', 'staged']),
    literal('add', '暂存当前目录', '将当前目录及其子目录的改动加入暂存区。', 'git add .', ['暂存', 'stage']),
    literal('commit', '提交暂存内容', '打开编辑器，填写本次提交说明。', 'git commit', ['提交', '记录']),
    literal('log', '查看精简提交历史', '每行显示一个提交的短哈希与标题。', 'git log --oneline', ['日志', '历史']),
    literal('branch', '列出本地分支', '查看所有本地分支和当前所在分支。', 'git branch', ['分支', '本地']),
    literal('switch', '切回上一分支', '返回上一次检出的分支。', 'git switch -', ['分支', '切换']),
    literal('fetch', '获取远端更新', '下载远端对象和引用，不合并到当前分支。', 'git fetch', ['远程', '同步']),
    literal('pull', '拉取并整合更新', '将上游分支的更新整合到当前分支。', 'git pull', ['拉取', '同步']),
    literal('push', '推送本地提交', '将本地提交推送到已配置的远端分支。', 'git push', ['推送', '同步']),
    literal('stash', '列出贮藏记录', '查看暂时搁置的工作进度。', 'git stash list', ['暂存工作', '贮藏']),
  ]),
  markdown: group('markdown', [
    literal('heading', '一级标题', '用 text 作为标题，标记后空一格。', '# text', ['标题', 'heading', 'h1']),
    literal('strong', '粗体文字', '用成对的双星号强调 text。', '**text**', ['加粗', 'bold']),
    literal('em', '斜体文字', '用一对星号将 text 设为斜体。', '*text*', ['强调', 'italic']),
    literal('strike', '删除线', '用成对的双波浪号标记要划掉的 text。', '~~text~~', ['划掉', 'strikethrough']),
    literal('code', '行内代码', '将 text 标记为一小段代码。', '`text`', ['代码', 'inline code']),
    literal('fence', '开始代码块', '用反引号开启语言标识为 js 的代码块。', '```js', ['围栏', 'code block']),
    literal('quote', '引用段落', '引用 text，标记后空一格。', '> text', ['引用', 'blockquote']),
    literal('list', '无序列表', '用短横线创建内容为 text 的列表项。', '- text', ['项目符号', 'list']),
    literal('task', '待办事项', '用短横线和空复选框标记待完成的 text。', '- [ ] text', ['任务', 'checkbox']),
    literal('link', '插入链接', '链接文字用 text，目标地址用 url。', '[text](url)', ['超链接', 'link']),
    literal('image', '插入图片', '替代文字用 text，图片地址用 url。', '![text](url)', ['图像', 'image']),
    literal('table', '表格行', '用竖线包围 A、B 两列，每个值两侧空一格。', '| A | B |', ['表格', 'table']),
  ]),
  'vim-basic': group('vim-basic', [
    literal('insert', '进入插入模式', '在普通模式下，从光标之前开始插入。', 'i', ['编辑', 'insert']),
    literal('append', '在光标后插入', '在当前字符之后进入插入模式。', 'a', ['编辑', 'append']),
    literal('open', '向下另起一行', '在下一行插入空行并进入插入模式。', 'o', ['换行', 'open']),
    literal('first', '跳到文件开头', '将光标移动到文件第一行。', 'gg', ['移动', '顶部']),
    literal('last', '跳到文件末尾', '将光标移动到文件最后一行。', 'G', ['移动', '底部']),
    literal('word', '移动到下一个词', '将光标移到下一个单词的开头。', 'w', ['移动', 'word']),
    literal('delete', '删除整行', '删除光标所在行并存入寄存器。', 'dd', ['剪切', 'delete']),
    literal('yank', '复制整行', '将当前行复制到寄存器。', 'yy', ['复制', 'yank']),
    literal('paste', '在光标后粘贴', '将寄存器中的内容放在光标之后。', 'p', ['粘贴', 'put']),
    literal('undo', '撤销操作', '回退最近的一次文本修改。', 'u', ['撤销', 'undo']),
    literal('write', '保存文件', '输入写入命令，实际使用时按回车执行。', ':w', ['保存', 'write']),
    literal('quit', '退出窗口', '输入退出命令，实际使用时按回车执行。', ':q', ['退出', 'quit']),
  ]),
});

// Give each deck a place in the first screen of the combined view.
const groups = Object.values(SHORTCUT_DECKS);
const entries = [];
for (let i = 0; groups.some(group => i < group.length); i++) {
  for (const group of groups) if (group[i]) entries.push(group[i]);
}
const aliases = new Map(Object.entries({
  control: 'Ctrl', ctrl: 'Ctrl', shift: 'Shift', alt: 'Alt', option: 'Alt', opt: 'Alt',
  meta: 'Meta', command: 'Meta', cmd: 'Meta', win: 'Meta', windows: 'Meta', os: 'Meta',
  '⌃': 'Ctrl', '⇧': 'Shift', '⌥': 'Alt', '⌘': 'Meta', ' ': 'Space', spacebar: 'Space',
  space: 'Space', escape: 'Esc', esc: 'Esc', return: 'Enter', enter: 'Enter', tab: 'Tab',
  left: 'ArrowLeft', right: 'ArrowRight', up: 'ArrowUp', down: 'ArrowDown',
  '←': 'ArrowLeft', '→': 'ArrowRight', '↑': 'ArrowUp', '↓': 'ArrowDown',
}));
const modifiers = { Ctrl: 'ctrlKey', Alt: 'altKey', Shift: 'shiftKey', Meta: 'metaKey' };
const macSymbols = { Ctrl: '⌃', Shift: '⇧', Alt: '⌥', Meta: '⌘' };
const arrows = { ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→' };

export function isMac(platform) {
  return ['mac', 'macos', 'darwin'].includes(String(platform).toLowerCase());
}

function canonical(key) {
  const value = String(key);
  return aliases.get(value.toLowerCase()) ?? value;
}

export function keysFor(entry, platform) {
  return isMac(platform) ? entry.macKeys : entry.winKeys;
}

export function formatKeyCombo(keys, platform = 'win') {
  const mac = isMac(platform);
  return keys.map(raw => {
    const key = canonical(raw);
    if (Object.hasOwn(arrows, key)) return arrows[key];
    if (mac && Object.hasOwn(macSymbols, key)) return macSymbols[key];
    return key === 'Meta' ? 'Win' : key;
  });
}

function keyTerms(keys, platform) {
  const formatted = formatKeyCombo(keys, platform);
  return [keys.join(' '), keys.join('+'), keys.join(' + '), formatted.join(''),
    formatted.join(' '), formatted.join('+'), formatted.join(' + ')];
}

export function searchShortcuts(query = '', deck = 'all', platform = 'win') {
  const needle = String(query ?? '').trim().toLowerCase();
  const source = !deck || deck === 'all' ? entries
    : Object.hasOwn(SHORTCUT_DECKS, deck) ? SHORTCUT_DECKS[deck] : [];
  if (!needle) return source.slice();
  const other = isMac(platform) ? 'win' : 'mac';
  return source.filter(entry => [entry.title, entry.summary, entry.deck, DECK_LABELS[entry.deck],
    ...entry.tags, ...keyTerms(keysFor(entry, platform), platform), ...keyTerms(keysFor(entry, other), other),
  ].some(term => term.toLowerCase().includes(needle)));
}

export function summarizeDecks(favoriteIds = []) {
  const favorites = new Set(favoriteIds ?? []);
  const decks = Object.entries(SHORTCUT_DECKS).map(([deck, cards]) => ({
    deck,
    label: DECK_LABELS[deck],
    total: cards.length,
    favorited: cards.filter(card => favorites.has(card.id)).length,
  }));
  return {
    decks,
    total: entries.length,
    favorited: decks.reduce((sum, group) => sum + group.favorited, 0),
  };
}

export function pickQuizCandidate(entries, excludeId, rng = Math.random) {
  if (!entries.length) return null;
  const alternatives = excludeId == null ? entries : entries.filter(entry => entry.id !== excludeId);
  const pool = alternatives.length ? alternatives : entries;
  return pool.length === 1 ? pool[0] : pool[Math.floor(rng() * pool.length)];
}

function cell(value) {
  return String(value).replaceAll('\\', '\\\\').replaceAll('|', '\\|').replace(/[\r\n]+/g, ' ');
}

function codeCell(value) {
  // Choose a delimiter longer than any run inside, including Markdown code examples.
  const fence = '`'.repeat(1 + Math.max(0, ...(value.match(/`+/g) ?? []).map(run => run.length)));
  const pad = value.startsWith('`') || value.endsWith('`') ? ' ' : '';
  return fence + pad + value.replaceAll('|', '\\|').replace(/[\r\n]+/g, ' ') + pad + fence;
}

function markdownTable(entries, platforms) {
  const labels = platforms.map(platform => isMac(platform) ? 'macOS' : 'Windows');
  const columns = ['分组', '功能', ...(labels.length === 1 ? ['快捷键 / 输入'] : labels), '说明'];
  const row = cells => `| ${cells.join(' | ')} |`;
  const rows = [`# 快捷键速查卡 · ${labels.join(' / ')}`, '', row(columns), row(columns.map(() => '---'))];
  for (const entry of entries) {
    const keys = platforms.map(platform => codeCell(formatKeyCombo(keysFor(entry, platform), platform).join(' + ')));
    rows.push(row([cell(DECK_LABELS[entry.deck] ?? entry.deck), cell(entry.title), ...keys, cell(entry.summary)]));
  }
  return rows.join('\n') + '\n';
}

export function buildCheatsheetMarkdown(entries, platform = 'win') {
  return markdownTable(entries, [platform]);
}

export function buildDualPlatformMarkdown(entries) {
  return markdownTable(entries, ['win', 'mac']);
}

const codeNames = { Backquote: '`', Slash: '/', Backslash: '\\', Period: '.', Comma: ',',
  Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", NumpadAdd: '+' };

function fromCode(code = '') {
  if (Object.hasOwn(codeNames, code)) return codeNames[code];
  return String(code).replace(/^(?:Key(?=[A-Z]$)|Digit(?=\d$)|Numpad(?=\d$))/, '');
}

export function matchPressedKeys(eventLike, expectedKeys, platform = 'win') {
  if (!eventLike || eventLike.isComposing || !Array.isArray(expectedKeys)) return false;
  const expected = formatKeyCombo(expectedKeys, platform).map(canonical);
  const ordinary = expected.filter(key => !Object.hasOwn(modifiers, key));
  if (ordinary.length !== 1 || !ordinary[0]) return false;
  const target = ordinary[0].toLowerCase();
  const code = fromCode(eventLike.code);
  const key = canonical(eventLike.key || code).toLowerCase();
  for (const [mod, flag] of Object.entries(modifiers)) {
    // A plus sign often requires Shift on the main keyboard, but not on the keypad.
    if (target === '+' && mod === 'Shift' && !expected.includes('Shift')) continue;
    if (Boolean(eventLike[flag]) !== expected.includes(mod)) return false;
  }
  if (target === '+' && eventLike.shiftKey && code === '=') return true;
  return target === key || target === canonical(code).toLowerCase();
}
