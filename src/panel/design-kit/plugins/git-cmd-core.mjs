export const GROUP_LABELS = Object.freeze({
  branch: '分支', undo: '撤销', sync: '同步', inspect: '历史排查', stash: '暂存', cleanup: '清理',
});
export const SHELL_LABELS = Object.freeze({ powershell: 'PowerShell', bash: 'Bash / zsh' });
export const RISK_LABELS = Object.freeze({ safe: '低风险', caution: '需谨慎', danger: '高风险' });

// Only fixed template text can supply Git options. Each field contributes one argument.
function checkShell(shell) {
  if (shell !== 'bash' && shell !== 'powershell') {
    throw new RangeError('Shell 必须是 bash 或 powershell');
  }
}

export function quoteShellArg(value, shell = 'bash') {
  checkShell(shell);
  const text = String(value);
  if (text.includes('\0')) throw new TypeError('参数不能包含 NUL 字符');
  // PowerShell also treats typographic single quotes as string delimiters.
  const escaped = shell === 'powershell'
    ? text.replace(/['\u2018-\u201b]/g, '$&$&')
    : text.replaceAll("'", "'\\''");
  return `'${escaped}'`;
}

export function validateBranchName(name) {
  const invalid = reason => ({ valid: false, reason });
  if (typeof name !== 'string' || !name) return invalid('分支名不能为空');
  if (name.startsWith('-')) return invalid('分支名不能以 - 开头');
  if (/\s|[\x00-\x1f\x7f]/u.test(name)) return invalid('分支名不能包含空格或控制字符');
  if (/[~^:?*\[\\]/.test(name)) return invalid('分支名不能包含 ~ ^ : ? * [ 或反斜杠');
  if (name.includes('..') || name.includes('@{')) return invalid('分支名不能包含 .. 或 @{');
  if (name === '@' || name === 'HEAD') return invalid('请避开保留名称 @ 和 HEAD');
  if (name.endsWith('.')) return invalid('分支名不能以点结尾');
  for (const part of name.split('/')) {
    if (!part) return invalid('分支名不能以 / 开头、结尾或包含连续的 /');
    if (part.startsWith('.') || part.endsWith('.lock')) {
      return invalid('分支路径的每一段都不能以点开头或以 .lock 结尾');
    }
  }
  return { valid: true, reason: '' };
}

function field(name, label, kind, defaultValue, hint) {
  return Object.freeze({
    name, label, kind, type: kind === 'count' ? 'number' : 'text', required: true,
    defaultValue, hint,
  });
}

const newBranch = field('branch', '新分支名', 'branch', 'feature/login', '例如 feature/login 或 fix/header');
const branch = field('branch', '分支名', 'branch', 'feature/login', '填写本地分支的完整名称');
const mainBranch = field('branch', '分支名', 'branch', 'main', '填写要同步的分支名称');
const start = field('startPoint', '起始位置', 'ref', 'main', '分支名、标签或提交哈希');
const remote = field('remote', '远程仓库', 'remote', 'origin', '填写已配置的远程名称，如 origin');
const target = field('ref', '目标提交', 'ref', 'HEAD~1', 'HEAD~1 表示当前提交的上一个提交');
const commit = field('ref', '提交引用', 'ref', 'HEAD', '填写提交哈希、标签或 HEAD');
const file = field('path', '文件路径', 'path', 'README.md', '相对当前目录的路径，按字面值匹配');
const directory = field('path', '清理路径', 'path', 'build/', '指定待清理的文件或目录，不展开通配符');
const count = field('limit', '显示条数', 'count', '20', '输入 1 至 500 的整数');
const stash = field('stash', '暂存记录', 'stash', 'stash@{0}', 'stash@{0} 是最近一条暂存记录');

function fieldError(kind, value, group) {
  if (!value.trim()) return '不能为空';
  if (value.includes('\0')) return '不能包含 NUL 字符';
  switch (kind) {
    case 'branch':
      // A leading '+' is a force refspec in push/pull, even when shell-quoted.
      if (group === 'sync' && value.startsWith('+')) return '同步分支不能以 + 开头';
      return validateBranchName(value).reason;
    case 'ref': {
      // A deliberately small subset of revisions: names, hashes and ancestry suffixes.
      const base = /^([^~^]+)(?:[~^]\d*)*$/.exec(value)?.[1];
      if (base !== 'HEAD' && !validateBranchName(base).valid) return '请填写有效的分支、标签或提交引用';
      break;
    }
    case 'remote':
      if (!/^[\p{L}\p{N}_][\p{L}\p{N}._-]*$/u.test(value) || !validateBranchName(value).valid) {
        return '请使用已配置的远程名称，不接受 URL 或命令选项';
      }
      break;
    case 'count':
      if (!/^[1-9]\d{0,2}$/.test(value) || Number(value) > 500) return '必须是 1 至 500 的整数';
      break;
    case 'stash':
      if (!/^stash@\{\d+\}$/.test(value)) return '格式应为 stash@{序号}';
      break;
    case 'path':
      if (/^(?:[\\/]|[a-z]:)/i.test(value) || value.split(/[\\/]/).includes('..')) {
        return '请使用当前目录内的相对路径';
      }
      break;
  }
  return '';
}

function defineRecipe(definition) {
  const { syntax, fields } = definition;
  Object.freeze(fields);
  Object.freeze(definition.checks);
  return Object.freeze({
    ...definition,
    build(params = {}, shell = 'bash') {
      checkShell(shell);
      if (!params || typeof params !== 'object' || Array.isArray(params)) {
        throw new TypeError('参数必须为对象');
      }
      const args = fields.map(({ name, label, defaultValue, kind }) => {
        const raw = Object.hasOwn(params, name) ? params[name] : defaultValue;
        const value = kind === 'count' && typeof raw === 'number' ? String(raw) : raw;
        const reason = typeof value === 'string' ? fieldError(kind, value, definition.group) : '必须是字符串';
        if (reason) {
          const error = new TypeError(`${label}：${reason}`);
          error.field = name;
          throw error;
        }
        return quoteShellArg(value, shell);
      });
      return [syntax, ...args].join(' ');
    },
  });
}

export const GIT_RECIPES = Object.freeze([
  {
    id: 'branch-create', group: 'branch', title: '创建并切换分支', riskLevel: 'safe',
    summary: '从指定起点创建一个新分支，并立即切换到该分支。',
    checks: ['确认起始提交正确，新分支名尚未使用。'],
    syntax: 'git switch -c', fields: [newBranch, start],
  },
  {
    id: 'branch-switch', group: 'branch', title: '切换已有分支', riskLevel: 'safe',
    summary: '切换到指定分支。若本地修改会被覆盖，Git 通常会中止切换。',
    checks: ['核对目标分支，确认本地改动是否应一起带过去。'],
    syntax: 'git switch', fields: [branch],
  },
  {
    id: 'branch-rename', group: 'branch', title: '重命名本地分支', riskLevel: 'caution',
    summary: '为本地分支改名，同时保留它的提交和引用日志。',
    checks: ['核对旧分支名和新分支名。', '确认哪些上游关联和团队脚本需要同步调整。'],
    syntax: 'git branch -m', fields: [branch, field('newBranch', '新分支名', 'branch', 'feature/auth', '不能与已有分支重名')],
    warning: '远程分支不会同步改名，请确认上游跟踪关系。',
  },
  {
    id: 'branch-merged', group: 'branch', title: '列出已合并分支', riskLevel: 'safe',
    summary: '列出已完全合入指定提交的本地分支，便于清理前核对。',
    checks: ['确认用来判断合并状态的目标提交。'],
    syntax: 'git branch --merged', fields: [commit],
  },
  {
    id: 'unstage', group: 'undo', title: '取消文件暂存', riskLevel: 'caution',
    summary: '将指定路径从暂存区恢复到 HEAD 的版本，保留工作区修改。',
    checks: ['核对路径覆盖的文件范围。', '查看暂存差异，确认是否需要保留部分暂存的改动。'],
    syntax: 'git --literal-pathspecs restore --staged --', fields: [file],
    warning: '若文件只暂存了部分修改，之前的分块选择将丢失。',
  },
  {
    id: 'revert', group: 'undo', title: '反向撤销提交', riskLevel: 'caution',
    summary: '创建一个新提交，抵消指定提交的改动，保留原有历史。',
    checks: ['查看目标提交涉及的文件和改动。', '确认当前分支正确且工作区干净，预留处理冲突的时间。'],
    syntax: 'git revert --no-edit', fields: [commit],
    warning: '可能产生冲突。请先确认工作区干净，并检查要撤销的提交。',
  },
  {
    id: 'reset-soft', group: 'undo', title: '软重置提交', riskLevel: 'caution',
    summary: '将当前分支指针移到目标提交，保留暂存区和工作区的内容。',
    checks: ['核对目标提交与当前分支之间的提交范围。', '确认这些提交是否已共享，避免改写协作者依赖的历史。'],
    syntax: 'git reset --soft', fields: [target],
    warning: '会改变本地分支历史；已推送的提交建议使用反向撤销。',
  },
  {
    id: 'reset-hard', group: 'undo', title: '硬重置提交', riskLevel: 'danger',
    summary: '将当前分支、暂存区和工作区一起重置到指定提交。',
    checks: [
      '先在当前提交创建备份分支，另行保存未提交的改动。',
      '核对目标提交和将被覆盖的文件。',
      '查看 reflog 并记下原 HEAD；引用日志不能恢复未提交的内容。',
    ],
    syntax: 'git reset --hard', fields: [target], saferAlternative: 'reset-soft',
    warning: '会丢弃已跟踪文件的未提交修改，也可能覆盖阻挡检出的未跟踪文件。请先备份。',
  },
  {
    id: 'restore-file', group: 'undo', title: '丢弃文件修改', riskLevel: 'danger',
    summary: '用暂存区的版本覆盖工作区中的指定文件。',
    checks: ['先查看文件差异，备份要保留的修改。', '确认路径没有包含其他文件。', '核对暂存区版本，确认可以用它覆盖工作区。'],
    syntax: 'git --literal-pathspecs restore --worktree --', fields: [file], saferAlternative: 'diff-file',
    warning: '未暂存的修改将被覆盖，通常无法通过 Git 恢复。建议先查看差异。',
  },
  {
    id: 'fetch', group: 'sync', title: '获取远程更新', riskLevel: 'safe',
    summary: '下载远程对象并更新远程跟踪引用，不合并到当前分支。',
    checks: ['确认远程名称指向预期仓库。'],
    syntax: 'git fetch', fields: [remote],
  },
  {
    id: 'pull-ff', group: 'sync', title: '仅快进拉取', riskLevel: 'caution',
    summary: '拉取远程分支，只允许快进更新，历史分叉时停止。',
    checks: ['确认远端分支与当前本地分支对应。', '查看待拉取的提交，保存可能受影响的本地修改。'],
    syntax: 'git pull --ff-only', fields: [remote, mainBranch],
    warning: '更新的是当前检出的本地分支，请确认它与远程分支对应。',
  },
  {
    id: 'push', group: 'sync', title: '推送并关联上游', riskLevel: 'caution',
    summary: '推送指定本地分支，并将远程同名分支设为它的上游。',
    checks: ['核对远端地址与分支名。', '检查即将发布的提交，确认要同时设置上游。'],
    syntax: 'git push -u', fields: [remote, branch],
    warning: '提交将发布到远程仓库，请核对推送目标和提交内容。',
  },
  {
    id: 'push-force-with-lease', group: 'sync', title: '带租约强制推送', riskLevel: 'caution',
    summary: '仅当远程分支仍与本地记录的预期位置一致时，才允许强制更新。',
    checks: ['核对远端最新提交与本地租约依据是否一致。', '与协作者确认将被改写的提交范围。'],
    syntax: 'git push --force-with-lease', fields: [remote, branch],
    warning: '仍会改写远程历史。后台 fetch 可能更新租约依据，请先与协作者确认。',
  },
  {
    id: 'push-force', group: 'sync', title: '强制推送', riskLevel: 'danger',
    summary: '强制将指定本地分支推送到远程，不要求快进更新。',
    checks: [
      '先确认远端仓库和目标分支，记录远端最新提交。',
      '为远端原提交建立备份分支，与协作者确认覆盖范围。',
      '检查是否可改用带租约强制推送。',
    ],
    syntax: 'git push --force', fields: [remote, branch], saferAlternative: 'push-force-with-lease',
    warning: '可能覆盖他人尚未同步的远程提交。建议改用带租约的推送并核对历史。',
  },
  {
    id: 'status', group: 'inspect', title: '查看工作区状态', riskLevel: 'safe',
    summary: '以简洁格式显示分支信息、暂存区和工作区变更。',
    checks: ['确认当前目录属于要查看的仓库。'],
    syntax: 'git status --short --branch', fields: [],
  },
  {
    id: 'log', group: 'inspect', title: '浏览提交图谱', riskLevel: 'safe',
    summary: '以单行图谱展示最近的提交、分支与标签。',
    checks: ['确认当前分支和需要查看的提交条数。'],
    syntax: 'git log --graph --oneline --decorate -n', fields: [count],
  },
  {
    id: 'show', group: 'inspect', title: '查看提交详情', riskLevel: 'safe',
    summary: '显示提交信息和各文件的增删统计。',
    checks: ['核对提交引用是否指向要查看的版本。'],
    syntax: 'git show --stat', fields: [commit],
  },
  {
    id: 'diff-file', group: 'inspect', title: '查看文件差异', riskLevel: 'safe',
    summary: '对比工作区与暂存区，查看指定路径尚未暂存的修改。',
    checks: ['确认文件路径；这里只显示未暂存的差异。'],
    syntax: 'git --literal-pathspecs diff --', fields: [file],
  },
  {
    id: 'reflog', group: 'inspect', title: '追踪 HEAD 变动', riskLevel: 'safe',
    summary: '查询本地 HEAD 的移动记录，定位重置或变基前的提交。',
    checks: ['确认使用的是发生变动的本地仓库。'],
    syntax: 'git reflog -n', fields: [count],
  },
  {
    id: 'stash-push', group: 'stash', title: '暂存当前改动', riskLevel: 'caution',
    summary: '将已跟踪文件的改动保存到一条带说明的 stash 记录。',
    checks: ['核对工作区与暂存区将被移走的修改。', '检查是否还有需要单独保存的未跟踪文件。'],
    syntax: 'git stash push -m', fields: [field('message', '暂存说明', 'text', 'WIP: login', '简要描述本次改动')],
    warning: '已保存的改动会从工作区移走。默认不包含未跟踪文件。',
  },
  {
    id: 'stash-list', group: 'stash', title: '列出暂存记录', riskLevel: 'safe',
    summary: '查看所有 stash 记录的编号、分支和说明。',
    checks: ['确认所在仓库，按说明和分支辨认记录。'],
    syntax: 'git stash list', fields: [],
  },
  {
    id: 'stash-apply', group: 'stash', title: '应用暂存记录', riskLevel: 'caution',
    summary: '将指定记录中的改动应用到当前工作区，同时保留原记录。',
    checks: ['预览记录内容，核对目标分支。', '保存可能与暂存记录冲突的工作区修改。'],
    syntax: 'git stash apply', fields: [stash],
    warning: '应用时可能产生冲突，请先检查当前工作区状态。',
  },
  {
    id: 'stash-show', group: 'stash', title: '预览暂存内容', riskLevel: 'safe',
    summary: '以补丁格式查看指定暂存记录包含的文件修改。',
    checks: ['核对最新的暂存记录编号。'],
    syntax: 'git stash show --patch', fields: [stash],
  },
  {
    id: 'stash-drop', group: 'stash', title: '删除暂存记录', riskLevel: 'danger',
    summary: '从 stash 列表中移除指定记录。',
    checks: ['先预览记录并备份仍需保留的改动。', '重新核对记录编号和说明。', '确认后续操作不会依赖删除前的编号。'],
    syntax: 'git stash drop', fields: [stash], saferAlternative: 'stash-show',
    warning: '删除后可能无法找回尚未应用的改动，后续记录也会重新编号。请先预览内容。',
  },
  {
    id: 'branch-delete', group: 'cleanup', title: '删除已合并分支', riskLevel: 'caution',
    summary: '删除已完全合入其上游（无上游时为 HEAD）的本地分支。',
    checks: ['确认删除的是目标本地分支。', '核对其上游和合并状态，确认不再需要该分支引用。'],
    syntax: 'git branch -d', fields: [branch],
    warning: '本地分支及其引用日志会被删除，远程分支不受影响。',
  },
  {
    id: 'branch-delete-force', group: 'cleanup', title: '强制删除分支', riskLevel: 'danger',
    summary: '跳过合并检查，直接删除指定本地分支。',
    checks: ['先为目标分支的最新提交创建备份分支。', '查看尚未合并的提交，记录分支末端哈希。', '确认不能改用带合并检查的删除命令。'],
    syntax: 'git branch -D', fields: [branch], saferAlternative: 'branch-delete',
    warning: '未合并的提交可能失去分支引用。建议先使用带合并检查的删除命令。',
  },
  {
    id: 'clean-dry-run', group: 'cleanup', title: '预览清理范围', riskLevel: 'safe',
    summary: '列出指定路径下将被清理的未跟踪文件和目录，不实际删除。',
    checks: ['核对清理路径和预览列表，预览本身不会删除文件。'],
    syntax: 'git --literal-pathspecs clean -nd --', fields: [directory],
  },
  {
    id: 'clean-force', group: 'cleanup', title: '清理未跟踪文件', riskLevel: 'danger',
    summary: '删除指定路径下未被 Git 跟踪且未被忽略的文件和目录。',
    checks: ['先用相同路径预览清理范围。', '将需要保留的未跟踪文件备份到清理范围外。', '逐项核对文件和目录；reflog 无法恢复它们。'],
    syntax: 'git --literal-pathspecs clean -fd --', fields: [directory], saferAlternative: 'clean-dry-run',
    warning: '文件会被直接删除，无法通过 Git 恢复。请先预览并核对清理范围。',
  },
].map(defineRecipe));

const recipesById = new Map(GIT_RECIPES.map(recipe => [recipe.id, recipe]));

function getRecipe(recipeId) {
  const recipe = recipesById.get(recipeId);
  if (!recipe) throw new RangeError('未知的 Git 命令模板');
  return recipe;
}

export function buildGitCommand(recipeId, params = {}, shell = 'bash') {
  const recipe = getRecipe(recipeId);
  const alternative = recipesById.get(recipe.saferAlternative);
  return {
    command: recipe.build(params, shell),
    riskLevel: recipe.riskLevel,
    warnings: recipe.warning ? [recipe.warning] : [],
    saferAlternative: alternative ? alternative.build(params, shell) : null,
    explanation: recipe.summary,
  };
}

export function explainCommandRisk(recipeId) {
  return [...getRecipe(recipeId).checks];
}

export function summarizeRecipesByRisk(recipes = GIT_RECIPES) {
  const counts = { total: 0, safe: 0, caution: 0, danger: 0, withAlternative: 0 };
  for (const recipe of recipes) {
    if (!Object.hasOwn(RISK_LABELS, recipe?.riskLevel)) continue;
    counts.total++;
    counts[recipe.riskLevel]++;
    if (recipe.saferAlternative) counts.withAlternative++;
  }
  return counts;
}

// GFM table delimiters also apply inside inline code. Keep each entry on one line.
function markdownCell(text) {
  return text.replace(/\r\n?|\n/g, '\\n').replaceAll('|', '\\|');
}

function markdownCommand(command) {
  let fence = '`';
  while (command.includes(fence)) fence += '`';
  return fence + markdownCell(command) + fence;
}

export function exportRecipesMarkdown(recipeIds = [], shell = 'bash') {
  checkShell(shell);
  // Resolve IDs against the catalog only: no form values, unknown IDs or duplicate rows.
  const ids = new Set(recipeIds);
  const recipes = GIT_RECIPES.filter(recipe => ids.has(recipe.id));
  if (!recipes.length) return '暂无可导出的收藏模板。请先点击模板旁的星标，再导出 Markdown 速查卡。';

  const counts = summarizeRecipesByRisk(recipes);
  const lines = [
    '# Git 命令速查卡', '',
    `Shell：**${SHELL_LABELS[shell]}** · 共 ${counts.total} 条 · 低风险 ${counts.safe} · 需谨慎 ${counts.caution} · 高风险 ${counts.danger}`,
    '', '> 以下命令使用模板默认值。使用前请核对仓库、分支和路径；安全替代也可能修改仓库。',
  ];
  for (const [group, label] of Object.entries(GROUP_LABELS)) {
    const members = recipes.filter(recipe => recipe.group === group);
    if (!members.length) continue;
    lines.push('', `## ${label}`, '', '| 模板 | 风险级别 | 默认示例命令 | 说明 | 安全替代 |', '| --- | --- | --- | --- | --- |');
    for (const recipe of members) {
      const { command, riskLevel, explanation, warnings, saferAlternative } = buildGitCommand(recipe.id, {}, shell);
      const cells = [
        markdownCell(recipe.title), `${RISK_LABELS[riskLevel]} (${riskLevel})`, markdownCommand(command),
        markdownCell([explanation, ...warnings].join(' ')), saferAlternative ? markdownCommand(saferAlternative) : '—',
      ];
      lines.push(`| ${cells.join(' | ')} |`);
    }
  }
  return lines.join('\n') + '\n';
}
