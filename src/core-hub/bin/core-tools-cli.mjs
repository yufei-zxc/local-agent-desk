#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import { createCoreToolsHub } from '../core-tools-hub.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_PLUGINS_DIR = resolve(HERE, '../../panel/design-kit/plugins');

function parseArgs(argv) {
  let pluginsDir = process.env.CORE_TOOLS_PLUGINS_DIR || DEFAULT_PLUGINS_DIR;
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--plugins-dir' && argv[i + 1]) {
      pluginsDir = argv[++i];
    } else if (argv[i].startsWith('--plugins-dir=')) {
      pluginsDir = argv[i].slice('--plugins-dir='.length);
    } else {
      positional.push(argv[i]);
    }
  }
  return { pluginsDir, command: positional[0], rest: positional.slice(1) };
}

async function run(argv) {
  const { pluginsDir, command, rest } = parseArgs(argv);
  const hub = createCoreToolsHub({ pluginsDir });
  if (command === 'describe' && rest.length === 1 && rest[0]) return hub.describe(rest[0]);
  if (rest.length === 0) {
    if (command === 'list') return hub.list();
    if (command === 'brief') return hub.buildAssistantBrief();
    if (command === 'mcp-defs') return hub.toMcpToolDefinitions();
  }
  return {
    ok: false, code: 'USAGE',
    usage: 'core-tools-cli list | describe <id> | brief | mcp-defs [--plugins-dir <path>]',
  };
}

const result = await run(process.argv.slice(2));
if (result.ok === false) {
  process.exitCode = result.code === 'USAGE' ? 2 : 1;
  console.error(JSON.stringify(result));
} else {
  console.log(typeof result === 'string' ? result : JSON.stringify(result, null, 2));
}
