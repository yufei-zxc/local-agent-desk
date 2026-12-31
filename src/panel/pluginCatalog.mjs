/**
 * 插件清单（服务端状态）—— 启用/停用/卸载（归档）一处管。
 *
 * 为什么要有：插件抽屉的开关只存浏览器 localStorage，换浏览器/端口就掉，
 * 也没有卸载。状态落服务端 sessions/.plugin-catalog.json 后，所有页面一致；
 * 卸载 = 把入口文件（及同名前缀 -core/-styles）移进 design-kit/plugins-archive/<id>/，
 * 不删源，restore 移回即可。注册表仍是 design-kit/registry/plugins.example.json，
 * 本模块只叠加状态，不改注册表文件（避免和长链生成冲突）。
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync, copyFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

export class PluginCatalogError extends Error {
  constructor(message, field = 'id', status = 400) {
    super(message);
    this.name = 'PluginCatalogError';
    this.field = field;
    this.status = status;
  }
}

const ID_RE = /^[\w][\w.-]*$/;

export class PluginCatalog {
  /**
   * @param {{registryPath: string, pluginsDir: string, archiveDir: string, statePath: string, log?: Function}} opts
   */
  constructor(opts) {
    this.registryPath = opts.registryPath;
    this.pluginsDir = opts.pluginsDir;
    this.archiveDir = opts.archiveDir;
    this.statePath = opts.statePath;
    // 宿主文件目录（panel 顶层 + design-kit）：被静态引用的插件不许卸载，移走宿主页会直接报错
    this.hostDirs = Array.isArray(opts.hostDirs) ? opts.hostDirs : [];
    this.log = opts.log ?? (() => {});
    this.state = { version: 1, disabled: [], archived: {} };
    this.load();
  }

  load() {
    if (!existsSync(this.statePath)) return this.state;
    try {
      const raw = JSON.parse(readFileSync(this.statePath, 'utf8'));
      this.state = {
        version: 1,
        disabled: Array.isArray(raw.disabled) ? raw.disabled.filter((x) => typeof x === 'string') : [],
        archived: raw.archived && typeof raw.archived === 'object' ? raw.archived : {},
      };
    } catch (error) {
      try { copyFileSync(this.statePath, `${this.statePath}.corrupt-${Date.now()}`); } catch { /* 不阻断 */ }
      this.log({ action: 'plugin-catalog-load-failed', error: error.message });
      this.state = { version: 1, disabled: [], archived: {} };
    }
    return this.state;
  }

  save() {
    mkdirSync(dirname(this.statePath), { recursive: true });
    if (existsSync(this.statePath)) {
      try { copyFileSync(this.statePath, `${this.statePath}.bak`); } catch { /* 不阻断 */ }
    }
    const tmp = `${this.statePath}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
    renameSync(tmp, this.statePath);
  }

  registry() {
    try {
      const raw = JSON.parse(readFileSync(this.registryPath, 'utf8'));
      return Array.isArray(raw) ? raw.filter((p) => p && typeof p.id === 'string') : [];
    } catch {
      return [];
    }
  }

  #entryFile(plugin) {
    const entry = String(plugin.entry ?? '');
    const name = basename(entry);
    return /^[\w.-]+\.mjs$/.test(name) ? name : `${plugin.id}.mjs`;
  }

  /** 入口 + 同名前缀的 -core/-styles 拆分文件（存在才算）。 */
  #filesOf(plugin) {
    const entry = this.#entryFile(plugin);
    const stem = entry.replace(/\.mjs$/, '');
    const names = [entry, `${stem}-core.mjs`, `${stem}-styles.mjs`];
    return [...new Set(names)];
  }

  list() {
    const disabled = new Set(this.state.disabled);
    const plugins = this.registry().map((p) => {
      const files = this.#filesOf(p);
      const present = files.filter((f) => existsSync(join(this.pluginsDir, f)));
      const archived = Boolean(this.state.archived[p.id]);
      return {
        id: p.id,
        name: p.name ?? p.id,
        version: p.version ?? '',
        description: p.description ?? '',
        icon: p.icon ?? '',
        slot: p.slot ?? 'drawer',
        order: p.order ?? 0,
        permissions: Array.isArray(p.permissions) ? p.permissions : [],
        entry: this.#entryFile(p),
        files: present,
        installed: present.length > 0,
        archived,
        archivedAt: this.state.archived[p.id]?.at ?? null,
        enabled: !archived && present.length > 0 && p.enabled !== false && !disabled.has(p.id),
      };
    }).sort((a, b) => a.order - b.order);
    // 未注册的散文件也报出来（盘点用）：不含已注册入口及其拆分件
    const known = new Set(plugins.flatMap((p) => this.#filesOf(p)));
    let loose = [];
    try {
      loose = readdirSync(this.pluginsDir).filter((f) => f.endsWith('.mjs') && !known.has(f)).sort();
    } catch { /* 目录不存在则空 */ }
    const counts = {
      total: plugins.length,
      enabled: plugins.filter((p) => p.enabled).length,
      disabled: plugins.filter((p) => p.installed && !p.archived && !p.enabled).length,
      archived: plugins.filter((p) => p.archived).length,
      missing: plugins.filter((p) => !p.installed && !p.archived).length,
      looseFiles: loose.length,
    };
    return { plugins, looseFiles: loose, counts };
  }

  #find(id) {
    const pid = String(id ?? '').trim();
    if (!ID_RE.test(pid)) throw new PluginCatalogError(`插件 id 不合法：${pid || '(空)'}`);
    const plugin = this.registry().find((p) => p.id === pid);
    if (!plugin) throw new PluginCatalogError(`注册表里没有这个插件：${pid}`, 'id', 404);
    return plugin;
  }

  toggle(id, enabled) {
    const plugin = this.#find(id);
    if (typeof enabled !== 'boolean') throw new PluginCatalogError('enabled 必须是布尔值', 'enabled');
    if (this.state.archived[plugin.id]) throw new PluginCatalogError('插件已卸载归档，先恢复再启用', 'id', 409);
    const set = new Set(this.state.disabled);
    if (enabled) set.delete(plugin.id); else set.add(plugin.id);
    this.state.disabled = [...set].sort();
    this.save();
    return this.list().plugins.find((p) => p.id === plugin.id);
  }

  /** 卸载 = 归档移走文件，不删源。已归档重复调用幂等。 */
  uninstall(id) {
    const plugin = this.#find(id);
    if (this.state.archived[plugin.id]) {
      return this.list().plugins.find((p) => p.id === plugin.id);
    }
    const files = this.#filesOf(plugin).filter((f) => existsSync(join(this.pluginsDir, f)));
    if (!files.length) throw new PluginCatalogError('插件文件不在盘上，无可归档', 'id', 409);
    const refs = this.#hostReferences(files);
    if (refs.length) {
      throw new PluginCatalogError(`被宿主页引用，不能卸载（先停用）：${refs.join('、')}`, 'id', 409);
    }
    const destDir = join(this.archiveDir, plugin.id);
    mkdirSync(destDir, { recursive: true });
    for (const f of files) {
      const dest = join(destDir, f);
      if (existsSync(dest)) throw new PluginCatalogError(`归档区已有同名文件：${f}，先人工处理`, 'id', 409);
    }
    for (const f of files) renameSync(join(this.pluginsDir, f), join(destDir, f));
    this.state.archived[plugin.id] = { at: new Date().toISOString(), files };
    this.state.disabled = this.state.disabled.filter((x) => x !== plugin.id);
    this.save();
    return this.list().plugins.find((p) => p.id === plugin.id);
  }

  /** 扫宿主目录顶层文件，看谁引用了这些插件文件名。 */
  #hostReferences(files) {
    const refs = [];
    for (const dir of this.hostDirs) {
      let names = [];
      try { names = readdirSync(dir); } catch { continue; }
      for (const name of names) {
        if (!/\.(html|mjs|js)$/.test(name)) continue;
        let text = '';
        try { text = readFileSync(join(dir, name), 'utf8'); } catch { continue; }
        if (files.some((f) => text.includes(`plugins/${f}`))) refs.push(name);
      }
    }
    return [...new Set(refs)];
  }

  /** 恢复 = 把归档文件移回原位。 */
  restore(id) {
    const plugin = this.#find(id);
    const rec = this.state.archived[plugin.id];
    if (!rec) throw new PluginCatalogError('这个插件没有归档记录', 'id', 409);
    const srcDir = join(this.archiveDir, plugin.id);
    const files = Array.isArray(rec.files) ? rec.files : this.#filesOf(plugin);
    for (const f of files) {
      if (!/^[\w.-]+\.mjs$/.test(f)) continue;
      const src = join(srcDir, f);
      const dest = join(this.pluginsDir, f);
      if (existsSync(src) && !existsSync(dest)) renameSync(src, dest);
    }
    delete this.state.archived[plugin.id];
    this.save();
    return this.list().plugins.find((p) => p.id === plugin.id);
  }
}
