import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PluginCatalog } from '../src/panel/pluginCatalog.mjs';

const root = mkdtempSync(join(tmpdir(), 'plugin-catalog-'));
const pluginsDir = join(root, 'plugins');
const archiveDir = join(root, 'plugins-archive');
const hostDir = join(root, 'panel');
mkdirSync(pluginsDir, { recursive: true });
mkdirSync(hostDir, { recursive: true });
writeFileSync(join(pluginsDir, 'alpha.mjs'), 'export const a=1;');
writeFileSync(join(pluginsDir, 'alpha-core.mjs'), 'export const c=1;');
writeFileSync(join(pluginsDir, 'beta.mjs'), 'export const b=1;');
writeFileSync(join(pluginsDir, 'loose.mjs'), 'export const l=1;');
writeFileSync(join(hostDir, 'fleet.html'), "<script>import('/design-kit/plugins/beta.mjs')</script>");
const registryPath = join(root, 'plugins.json');
writeFileSync(registryPath, JSON.stringify([
  { id: 'alpha', name: 'Alpha', entry: './plugins/alpha.mjs', enabled: true, order: 1 },
  { id: 'beta', name: 'Beta', entry: './plugins/beta.mjs', enabled: true, order: 2 },
  { id: 'gone', name: 'Gone', entry: './plugins/gone.mjs', enabled: true, order: 3 },
]));
const statePath = join(root, 'state.json');
const cat = new PluginCatalog({ registryPath, pluginsDir, archiveDir, statePath, hostDirs: [hostDir] });

let list = cat.list();
assert.equal(list.counts.total, 3);
assert.equal(list.counts.enabled, 2);
assert.equal(list.counts.missing, 1);
assert.deepEqual(list.looseFiles, ['loose.mjs']);

// 停用/启用落盘，重启后仍在
assert.equal(cat.toggle('alpha', false).enabled, false);
const cat2 = new PluginCatalog({ registryPath, pluginsDir, archiveDir, statePath, hostDirs: [hostDir] });
assert.equal(cat2.list().plugins.find((p) => p.id === 'alpha').enabled, false);
assert.equal(cat2.toggle('alpha', true).enabled, true);

// 被宿主页引用拒绝卸载
assert.throws(() => cat2.uninstall('beta'), /被宿主页引用/);
assert.ok(existsSync(join(pluginsDir, 'beta.mjs')));

// 卸载归档（含 core 拆分件），不删源；重复卸载幂等
const un = cat2.uninstall('alpha');
assert.equal(un.archived, true);
assert.ok(!existsSync(join(pluginsDir, 'alpha.mjs')));
assert.ok(existsSync(join(archiveDir, 'alpha', 'alpha.mjs')));
assert.ok(existsSync(join(archiveDir, 'alpha', 'alpha-core.mjs')));
assert.equal(cat2.uninstall('alpha').archived, true);
assert.throws(() => cat2.toggle('alpha', true), /先恢复/);

// 恢复移回
const re = cat2.restore('alpha');
assert.equal(re.archived, false);
assert.equal(re.enabled, true);
assert.ok(existsSync(join(pluginsDir, 'alpha.mjs')));

// 非法/不存在
assert.throws(() => cat2.toggle('../x', true), /不合法/);
assert.throws(() => cat2.toggle('nope', true), /没有这个插件/);
assert.throws(() => cat2.uninstall('gone'), /无可归档/);

console.log('plugin-catalog tests ok');
