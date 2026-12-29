#!/usr/bin/env node
/**
 * 单文件打包：把 src/cli.mjs 全量 bundle + 内嵌资产，产出 agent-collab.single.mjs。
 *
 * 运行时零依赖不变；esbuild 只是构建期依赖：
 *   corepack pnpm add -D esbuild        （registry 走 npmmirror）
 *   或设 ESBUILD_PACKAGE 指向已装好的 esbuild 包目录（不污染本项目）
 *
 * 内嵌资产：默认配置 / 两份选择器 / 面板页。运行时磁盘优先、缺失回退内嵌，
 * 所以单文件拷到任何机器都能跑；放在项目里跑则仍读项目 config（行为不变）。
 *
 *   node scripts/build-single.mjs
 *   node agent-collab.single.mjs drivers
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

let esbuild;
try {
  esbuild = require('esbuild');
} catch {
  const p = process.env.ESBUILD_PACKAGE;
  if (!p) {
    console.error('缺 esbuild：corepack pnpm add -D esbuild，或设 ESBUILD_PACKAGE 指向已安装的 esbuild 包目录');
    process.exit(1);
  }
  esbuild = require(join(p, 'lib', 'main.js'));
}

function sanitizeEmbeddedConfig(raw) {
  const stats = { disabledChannels: 0, removedFields: 0, redactedPaths: 0, redactedTokens: 0 };
  const PERSONAL_KEYS = new Set([
    'chatId', 'chat_id', 'cliPath', 'configDir', 'approverOpenIds', 'mentionOnApproval',
    'userId', 'openId', 'apiKey', 'token', 'secret', 'password', 'authorization',
    'cookie', 'webhook', 'webhookUrl', 'appSecret', 'privateKey',
  ]);
  const WIN_PATH_RE = /[A-Za-z]:[\\/]+Users[\\/]+[^\\/\s"]+/i;
  const UNIX_PATH_RE = /\/(?:Users|home)\/[^/\s"]+/i;
  const BEARER_RE = /\bBearer\s+[A-Za-z0-9._-]{8,}/gi;
  const EXTERNAL_CHANNELS = new Set(['wecom', 'feishu', 'wecom-cli']);
  const walk = (v) => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      const out = {};
      for (const [k, val] of Object.entries(v)) {
        if (PERSONAL_KEYS.has(k)) { stats.removedFields += 1; continue; }
        if (k === 'enabled' && EXTERNAL_CHANNELS.has(v.type) && val === true) {
          out.enabled = false;
          stats.disabledChannels += 1;
          continue;
        }
        out[k] = walk(val);
      }
      return out;
    }
    if (typeof v === 'string') {
      if (WIN_PATH_RE.test(v) || UNIX_PATH_RE.test(v)) {
        stats.redactedPaths += 1;
        return '[本机路径已脱敏]';
      }
      if (BEARER_RE.test(v)) {
        stats.redactedTokens += 1;
        return v.replace(BEARER_RE, 'Bearer [REDACTED]');
      }
    }
    return v;
  };
  const cleaned = walk(JSON.parse(raw));
  return { json: JSON.stringify(cleaned, null, 2), stats };
}

const DEFAULT_FALLBACK_CONFIG = JSON.stringify({
  version: 2,
  sessionsRoot: './sessions',
  notify: { channels: [{ type: 'json' }] },
  drivers: [],
}, null, 2);

// 单文件产物固定优先嵌入脱敏示例 config/collab.example.json；缺 example 时退回 collab.json；均缺失时退回内置最小空配置
const exampleConfigPath = join(ROOT, 'config', 'collab.example.json');
const privateConfigPath = join(ROOT, 'config', 'collab.json');
const configSourceLabel = existsSync(exampleConfigPath)
  ? 'config/collab.example.json'
  : (existsSync(privateConfigPath) ? 'config/collab.json' : 'builtin-minimal');
const rawConfig = existsSync(exampleConfigPath)
  ? readFileSync(exampleConfigPath, 'utf8')
  : (existsSync(privateConfigPath) ? readFileSync(privateConfigPath, 'utf8') : DEFAULT_FALLBACK_CONFIG);
const embeddedConfig = sanitizeEmbeddedConfig(rawConfig);
const assets = {
  'config/collab.json': embeddedConfig.json,
  'doubao-selectors.json': readFileSync(join(ROOT, 'src', 'drivers', 'doubao-selectors.json'), 'utf8'),
  'workbuddy-selectors.json': readFileSync(join(ROOT, 'src', 'drivers', 'workbuddy-selectors.json'), 'utf8'),
  'qwenwork-selectors.json': readFileSync(join(ROOT, 'src', 'drivers', 'qwenwork-selectors.json'), 'utf8'),
  'panel/index.html': readFileSync(join(ROOT, 'src', 'panel', 'index.html'), 'utf8'),
  'panel/room.html': readFileSync(join(ROOT, 'src', 'panel', 'room.html'), 'utf8'),
  'panel/fleet.html': readFileSync(join(ROOT, 'src', 'panel', 'fleet.html'), 'utf8'),
  'panel/formation.html': readFileSync(join(ROOT, 'src', 'panel', 'formation.html'), 'utf8'),
  'panel/formation-center.html': readFileSync(join(ROOT, 'src', 'panel', 'formation-center.html'), 'utf8'),
  'panel/workflow.html': readFileSync(join(ROOT, 'src', 'panel', 'workflow.html'), 'utf8'),
};
const cardsDir = join(ROOT, 'config', 'agents');
if (existsSync(cardsDir)) {
  for (const ent of readdirSync(cardsDir, { withFileTypes: true })) {
    if (!ent.isFile() || !/(^agent-card\.json$|\.card\.json$)/i.test(ent.name)) continue;
    assets[`config/agents/${ent.name}`] = readFileSync(join(cardsDir, ent.name), 'utf8');
  }
}

const outfile = join(ROOT, 'agent-collab.single.mjs');
await esbuild.build({
  // 虚拟入口：先注入资产表，再动态 import cli。静态 import 会被 hoist、依赖模块体
  // 先于入口体执行；动态 import 保证资产表在任何模块初始化之前就位。
  stdin: {
    contents: `globalThis.__COLLAB_ASSETS__ = ${JSON.stringify(assets)};\nawait import('./src/cli.mjs');\n`,
    resolveDir: ROOT,
    sourcefile: 'single-entry.mjs',
    loader: 'js',
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile,
  minify: false,
  legalComments: 'none',
  logLevel: 'warning',
});

const buf = readFileSync(outfile);
console.log(`产出：agent-collab.single.mjs（配置源：${configSourceLabel}）`);
console.log(`体积：${(buf.length / 1024).toFixed(1)} KB｜sha256 ${createHash('sha256').update(buf).digest('hex').slice(0, 16)}`);
console.log(`内嵌配置脱敏：禁用外部通知通道 ${embeddedConfig.stats.disabledChannels} 个｜移除敏感/个人字段 ${embeddedConfig.stats.removedFields} 项｜替换本机路径 ${embeddedConfig.stats.redactedPaths} 处｜脱敏令牌 ${embeddedConfig.stats.redactedTokens} 处`);