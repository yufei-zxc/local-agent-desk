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
import { readFileSync } from 'node:fs';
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

const assets = {
  'config/collab.json': readFileSync(join(ROOT, 'config', 'collab.json'), 'utf8'),
  'doubao-selectors.json': readFileSync(join(ROOT, 'src', 'drivers', 'doubao-selectors.json'), 'utf8'),
  'workbuddy-selectors.json': readFileSync(join(ROOT, 'src', 'drivers', 'workbuddy-selectors.json'), 'utf8'),
  'qwenwork-selectors.json': readFileSync(join(ROOT, 'src', 'drivers', 'qwenwork-selectors.json'), 'utf8'),
  'panel/index.html': readFileSync(join(ROOT, 'src', 'panel', 'index.html'), 'utf8'),
  'panel/room.html': readFileSync(join(ROOT, 'src', 'panel', 'room.html'), 'utf8'),
  'panel/formation.html': readFileSync(join(ROOT, 'src', 'panel', 'formation.html'), 'utf8'),
  'panel/formation-center.html': readFileSync(join(ROOT, 'src', 'panel', 'formation-center.html'), 'utf8'),
  'panel/workflow.html': readFileSync(join(ROOT, 'src', 'panel', 'workflow.html'), 'utf8'),
};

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
console.log(`产出：${outfile}`);
console.log(`体积：${(buf.length / 1024).toFixed(1)} KB｜sha256 ${createHash('sha256').update(buf).digest('hex').slice(0, 16)}`);