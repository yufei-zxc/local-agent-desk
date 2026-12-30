#!/usr/bin/env node
import { createCoreToolsHub } from '../core-tools-hub.mjs';

async function run([command, ...args]) {
  const hub = createCoreToolsHub({ pluginsDir: process.env.CORE_TOOLS_PLUGINS_DIR });
  if (command === 'describe' && args.length === 1 && args[0]) return hub.describe(args[0]);
  if (args.length === 0) {
    if (command === 'list') return hub.list();
    if (command === 'brief') return hub.buildAssistantBrief();
    if (command === 'mcp-defs') return hub.toMcpToolDefinitions();
  }
  return {
    ok: false, code: 'USAGE',
    usage: 'core-tools-cli list | describe <id> | brief | mcp-defs',
  };
}

const result = await run(process.argv.slice(2));
if (result.ok === false) {
  process.exitCode = result.code === 'USAGE' ? 2 : 1;
  console.error(JSON.stringify(result));
} else {
  console.log(typeof result === 'string' ? result : JSON.stringify(result, null, 2));
}
