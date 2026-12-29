// All registry operations are pure. Entries are data, never import targets here.
export const SLOTS = Object.freeze(['drawer', 'bento', 'header']);
export const PERMISSIONS = Object.freeze(['storage:local', 'clipboard:write', 'ui:toast']);

const slug = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const release = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;
const entryPath = /^(?:\.\/)?(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.m?js$/;
const text = (s, max, pattern) => typeof s === 'string' && s.length > 0 &&
  s.length <= max * 2 && [...s].length <= max && s === s.trim() &&
  !/[\u0000-\u001f\u007f-\u009f]/u.test(s) && (!pattern || pattern.test(s));

const rules = {
  id: v => text(v, 48, slug),
  name: v => text(v, 40),
  version: v => text(v, 32, release),
  description: v => text(v, 160),
  icon: v => text(v, 48, slug),
  slot: v => SLOTS.includes(v),
  entry: v => text(v, 192, entryPath),
  enabled: v => typeof v === 'boolean',
  order: v => Number.isInteger(v) && v >= 0 && v <= 9999,
  permissions: v => Array.isArray(v) && v.length <= PERMISSIONS.length &&
    new Set(v).size === v.length && Array.from(v).every(p => PERMISSIONS.includes(p))
};

export function validatePluginManifest(manifest) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest)) {
    return { valid: false, errors: ['插件清单必须是对象'] };
  }
  const errors = [];
  for (const [key, check] of Object.entries(rules)) {
    if (!Object.hasOwn(manifest, key)) errors.push(`缺少字段 ${key}`);
    else if (!check(manifest[key])) errors.push(`字段 ${key} 不符合规范`);
  }
  for (const key of Object.keys(manifest)) {
    if (!Object.hasOwn(rules, key)) errors.push(`未知字段 ${key}`);
  }
  return { valid: errors.length === 0, errors };
}

export function loadRegistry(input) {
  const records = typeof input === 'string' ? JSON.parse(input) : input;
  if (!Array.isArray(records) || records.length > 256) {
    throw new TypeError('注册表必须是包含至多 256 项的数组');
  }
  const ids = new Set();
  const plugins = Array.from(records, (manifest, i) => {
    const { valid, errors } = validatePluginManifest(manifest);
    if (!valid) throw new TypeError(`plugins[${i}]: ${errors.join('；')}`);
    if (ids.has(manifest.id)) throw new TypeError(`重复 ID: ${manifest.id}`);
    ids.add(manifest.id);
    return { ...manifest, permissions: [...manifest.permissions] };
  });
  // ECMAScript stable sort preserves input order for equal weights.
  return plugins.sort((a, b) => a.order - b.order);
}

export function togglePlugin(registry, id, enabled) {
  const next = loadRegistry(registry);
  const plugin = next.find(item => item.id === id);
  if (!plugin) throw new RangeError(`未知插件: ${id}`);
  if (enabled !== undefined && typeof enabled !== 'boolean') throw new TypeError('enabled 必须是布尔值');
  plugin.enabled = enabled ?? !plugin.enabled;
  return next;
}

export function reorderPlugins(registry, orderedIds) {
  const byId = new Map(loadRegistry(registry).map(p => [p.id, p]));
  if (!Array.isArray(orderedIds) || orderedIds.length !== byId.size || new Set(orderedIds).size !== byId.size) {
    throw new TypeError('请提供全部插件 ID，每个恰好一次');
  }
  return Array.from(orderedIds, (id, i) => {
    if (!byId.has(id)) throw new RangeError(`未知插件: ${id}`);
    return { ...byId.get(id), order: (i + 1) * 10 };
  });
}

// Reset weights as well as position, including ties in the source manifest.
export function resetPluginOrder(registry, defaults) {
  const current = new Map(loadRegistry(registry).map(p => [p.id, p]));
  const baseline = loadRegistry(defaults);
  if (baseline.length !== current.size || baseline.some(p => !current.has(p.id))) {
    throw new RangeError('默认清单与当前插件 ID 不一致');
  }
  return baseline.map(({ id, order }) => ({ ...current.get(id), order }));
}

export function getPluginsBySlot(registry, slot, { includeDisabled = false } = {}) {
  if (!SLOTS.includes(slot)) throw new RangeError(`未知槽位: ${slot}`);
  return loadRegistry(registry).filter(p => p.slot === slot && (includeDisabled || p.enabled));
}

export function generatePluginScaffold(fields) {
  const id = fields?.id;
  const manifest = loadRegistry([{
    name: id, version: '1.0.0', description: '一个新的工作台插件',
    icon: 'puzzle', slot: 'drawer', entry: `./plugins/${id}.mjs`,
    enabled: true, order: 100, permissions: [], ...fields
  }])[0];
  // Metadata is passed at mount time, never interpolated into source code.
  const source = `export function mount(root, api) {
  const title = root.ownerDocument.createElement('strong');
  title.textContent = api.manifest.name;
  root.replaceChildren(title);
  return () => root.replaceChildren();
}
`;
  return { manifest, source };
}
