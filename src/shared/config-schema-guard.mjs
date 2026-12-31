import { isDeepStrictEqual } from 'node:util';
import { isProxy } from 'node:util/types';

export const CONFIG_DEFAULTS = Object.freeze({
  __proto__: null,
  port: 3000,
  maxConcurrent: 4,
  timeoutMs: 60_000,
  pollIntervalMs: 1_000,
  sseMaxClients: 100,
  sseHeartbeatMs: 15_000,
  logLevel: 'info',
  drivers: Object.freeze([]),
});

const envNames = {
  port: 'PORT',
  maxConcurrent: 'MAX_CONCURRENT',
  timeoutMs: 'TIMEOUT_MS',
  pollIntervalMs: 'POLL_INTERVAL_MS',
  sseMaxClients: 'SSE_MAX_CLIENTS',
  sseHeartbeatMs: 'SSE_HEARTBEAT_MS',
  logLevel: 'LOG_LEVEL',
};
const legacyNames = {
  maxConcurrency: 'maxConcurrent',
  requestTimeoutMs: 'timeoutMs',
  ssePingMs: 'sseHeartbeatMs',
};
const logLevels = new Set(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent']);
const forbidden = new Set(['__proto__', 'constructor', 'prototype']);
const sensitive = /key|token|secret|password|passwd|cookie|credential|auth/i;
const REDACTED = '[REDACTED]';
const CHANGED = '[CHANGED]';

function childPath(parent, key, array) {
  if (array) return `${parent}[${key}]`;
  if (!/^[A-Za-z_$][\w$]*$/.test(key)) return `${parent}[${JSON.stringify(key)}]`;
  return parent ? `${parent}.${key}` : key;
}

function isContainer(value) {
  return value !== null && typeof value === 'object';
}

function isRecord(value) {
  return isContainer(value) && !Array.isArray(value);
}

// 输入边界：只复制自有 JSON 数据属性，不读取访问器，也不调用序列化钩子。
function snapshot(input, mask) {
  const ancestors = new Set();

  function copy(value, path) {
    if (value === null || typeof value === 'string' || typeof value === 'boolean' || Number.isFinite(value)) {
      return value;
    }
    const location = path || 'config';
    if (!isContainer(value) || isProxy(value)) throw new TypeError(`${location} 必须是 JSON 数据`);
    const array = Array.isArray(value);
    const proto = Object.getPrototypeOf(value);
    if (array ? proto !== Array.prototype : proto !== null && proto !== Object.prototype) {
      throw new TypeError(`${location} 只接受纯对象或普通数组`);
    }
    if (ancestors.has(value)) throw new TypeError(`${location} 存在循环引用`);
    ancestors.add(value);

    const result = array ? [] : Object.create(null);
    for (const key of Reflect.ownKeys(value)) {
      if (array && key === 'length') continue;
      if (typeof key !== 'string') throw new TypeError(`${location} 存在非字符串键`);
      const field = childPath(path, key, array);
      if (forbidden.has(key)) throw new TypeError(`${field} 是禁止的键`);
      if (array && key !== String(result.length)) throw new TypeError(`${location} 必须是连续数组`);
      if (mask && sensitive.test(key)) {
        result[key] = mask;
        continue;
      }
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) {
        throw new TypeError(`${field} 必须是可枚举的数据属性`);
      }
      result[key] = copy(descriptor.value, field);
    }
    if (array && result.length !== value.length) throw new TypeError(`${location} 不允许数组空位`);
    ancestors.delete(value);
    return result;
  }

  return copy(input, '');
}

function deepFreeze(value) {
  if (!isContainer(value) || Object.isFrozen(value)) return value;
  for (const child of Object.values(value)) deepFreeze(child);
  return Object.freeze(value);
}

function mergeRecords(base, overrides) {
  const merged = Object.assign(Object.create(null), base);
  for (const [key, value] of Object.entries(overrides)) {
    merged[key] = isRecord(merged[key]) && isRecord(value) ? mergeRecords(merged[key], value) : value;
  }
  return merged;
}

// 仅对接近的字段给出拼写建议，避免将未知字段自动映射到其他设置。
function spellingHint(name) {
  return Object.keys(CONFIG_DEFAULTS).find((field) => {
    if (Math.abs(field.length - name.length) > 2) return false;
    let row = Array.from({ length: field.length + 1 }, (_, i) => i);
    for (const letter of name.toLowerCase()) {
      const next = [row[0] + 1];
      for (const [i, expected] of [...field.toLowerCase()].entries()) {
        next.push(Math.min(row[i + 1] + 1, next[i] + 1, row[i] + Number(letter !== expected)));
      }
      row = next;
    }
    return row.at(-1) <= 2;
  });
}

function checkDrivers(drivers, errors) {
  if (!Array.isArray(drivers)) {
    errors.push('drivers 必须是数组');
    return;
  }
  const ids = new Set();
  for (const [index, driver] of drivers.entries()) {
    const path = `drivers[${index}]`;
    if (!isRecord(driver)) {
      errors.push(`${path} 必须是纯对象`);
      continue;
    }
    for (const field of ['id', 'kind']) {
      const text = driver[field];
      if (typeof text !== 'string' || !/^[^\s\p{Cc}]+$/u.test(text.trim())) {
        errors.push(`${path}.${field} 必须是非空且不含空白或控制字符的标识符`);
        continue;
      }
      driver[field] = text.trim();
      if (field === 'id') {
        if (ids.has(driver.id)) errors.push(`${path}.id 重复`);
        ids.add(driver.id);
      }
    }
  }
}

function scalarError(field, value) {
  if (field === 'port') {
    if (!Number.isInteger(value) || value < 1 || value > 65535) return 'port 必须是 1 至 65535 的整数';
  } else if (field === 'logLevel') {
    if (!logLevels.has(value)) return `logLevel 仅支持 ${[...logLevels].join('、')}`;
  } else if (!Number.isSafeInteger(value) || value <= 0) {
    return `${field} 必须是正安全整数`;
  }
}

function resolveConfig(rawConfig, defaults) {
  const raw = snapshot(rawConfig);
  const base = defaults === CONFIG_DEFAULTS ? defaults : snapshot(defaults);
  if (!isRecord(raw) || !isRecord(base)) throw new TypeError('配置和默认值必须是纯对象');

  const errors = [];
  const warnings = [];
  for (const key of Object.keys(raw)) {
    if (Object.hasOwn(CONFIG_DEFAULTS, key) || Object.hasOwn(base, key)) continue;
    const hint = spellingHint(key);
    warnings.push(`已忽略未知字段 ${JSON.stringify(key)}，${hint ? `是否想写 ${hint}？` : '请检查拼写。'}`);
    delete raw[key];
  }

  const config = mergeRecords(base, raw);
  for (const field of Object.keys(envNames)) {
    if (!Object.hasOwn(config, field)) continue;
    const error = scalarError(field, config[field]);
    if (error) errors.push(error);
  }
  if (Object.hasOwn(config, 'drivers')) checkDrivers(config.drivers, errors);

  const ok = errors.length === 0;
  return { ok, config: ok ? deepFreeze(config) : null, errors, warnings };
}

export function validateWorkbenchConfig(rawConfig) {
  try {
    return resolveConfig(rawConfig, CONFIG_DEFAULTS);
  } catch (error) {
    const message = error instanceof TypeError ? error.message : '配置结构过深或无法读取';
    return { ok: false, config: null, errors: [message], warnings: [] };
  }
}

export function mergeSafeDefaults(rawConfig, defaults = CONFIG_DEFAULTS) {
  const { config, errors } = resolveConfig(rawConfig, defaults);
  if (errors.length) throw new TypeError(errors.join('；'));
  return config;
}

// 预处理只复制，不补默认值。无法安全复制时保留失败状态，交给最终校验拒绝。
function copyForValidation(input) {
  try {
    const copy = snapshot(input);
    return isRecord(copy) ? copy : null;
  } catch {
    return null;
  }
}

export function migrateLegacyConfig(rawConfig) {
  const config = copyForValidation(rawConfig);
  const migrations = [];
  if (!config) return { config, migrations };

  for (const [legacy, current] of Object.entries(legacyNames)) {
    if (!Object.hasOwn(config, legacy)) continue;
    if (Object.hasOwn(config, current)) {
      migrations.push(`已保留 ${current}，忽略旧字段 ${legacy}。`);
    } else {
      config[current] = config[legacy];
      migrations.push(`已将 ${legacy} 迁移为 ${current}。`);
    }
    delete config[legacy];
  }
  return { config, migrations };
}

function parseEnvValue(field, value) {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  if (field === 'logLevel') return text.toLowerCase();
  if (/^\d+$/.test(text)) return Number(text);
}

export function applyEnvOverrides(config, envMap = {}, prefix = 'WB_') {
  const result = { config: copyForValidation(config), warnings: [] };
  if (!result.config) return result;
  if (!isContainer(envMap) || isProxy(envMap) || Array.isArray(envMap) ||
      typeof prefix !== 'string' || !/^[a-zA-Z0-9_-]*$/.test(prefix)) {
    result.warnings.push('环境变量映射或前缀无效，已保留原配置。');
    return result;
  }

  // 只从固定白名单构造名称。禁止枚举环境或执行环境变量的访问器。
  for (const [field, suffix] of Object.entries(envNames)) {
    const name = prefix + suffix;
    if (sensitive.test(name)) continue;
    const entry = Object.getOwnPropertyDescriptor(envMap, name);
    if (!entry) continue;
    const value = Object.hasOwn(entry, 'value') ? parseEnvValue(field, entry.value) : undefined;
    const error = scalarError(field, value);
    if (error) {
      result.warnings.push(`环境变量 ${name} 无效（${error}），已保留原值。`);
    } else {
      result.config[field] = value;
    }
  }
  return result;
}

export function redactConfigForDiagnostics(config) {
  try {
    return snapshot(config, REDACTED);
  } catch {
    return REDACTED;
  }
}

function ownData(object, key) {
  if (!isContainer(object) || isProxy(object)) return undefined;
  const entry = Object.getOwnPropertyDescriptor(object, key);
  if (entry && Object.hasOwn(entry, 'value')) return entry.value;
}

export function formatConfigReport(validationResult) {
  const errors = ownData(validationResult, 'errors');
  const warnings = ownData(validationResult, 'warnings');
  const config = ownData(validationResult, 'config');
  const hasErrorsList = !isProxy(errors) && Array.isArray(errors);
  const errorCount = hasErrorsList ? errors.length : 0;
  const warningCount = !isProxy(warnings) && Array.isArray(warnings) ? warnings.length : 0;
  const summary = !isProxy(config) && isRecord(config) ? redactConfigForDiagnostics(config) : null;
  const ok = ownData(validationResult, 'ok') === true && errorCount === 0 && summary !== null;

  // 自由文本可能包含原值，报告仅提取已知字段名，不拼接错误或警告原文。
  const fields = new Set();
  if (hasErrorsList) {
    for (const key of Object.keys(errors)) {
      const message = ownData(errors, key);
      if (typeof message !== 'string') continue;
      const field = /^(\w+)(?: |\[)/.exec(message)?.[1];
      if (field && Object.hasOwn(CONFIG_DEFAULTS, field)) fields.add(field);
    }
  }
  return [
    `工作台配置校验${ok ? '通过' : '失败'}`,
    `错误数：${errorCount}${fields.size ? `（${[...fields].join('、')}）` : ''}`,
    `警告数：${warningCount}`,
    '脱敏配置摘要：',
    summary === null ? '无可用配置' : JSON.stringify(summary, null, 2),
  ].join('\n');
}

export function diffConfigChanges(prevConfig, nextConfig) {
  const changes = [];

  function visit(before, after, path, masked) {
    if (before === after) return;
    if (masked) {
      if (!isDeepStrictEqual(before, after)) {
        changes.push({ path, oldValue: CHANGED, newValue: CHANGED });
      }
      return;
    }
    if (isContainer(before) && isContainer(after) && Array.isArray(before) === Array.isArray(after)) {
      const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
      for (const key of keys) {
        const left = Object.hasOwn(before, key) ? before[key] : undefined;
        const right = Object.hasOwn(after, key) ? after[key] : undefined;
        visit(left, right, childPath(path, key, Array.isArray(before)), sensitive.test(key));
      }
      return;
    }
    // 整棵子树新增、删除或改变类型时，也必须遮蔽其内部的敏感字段。
    changes.push({
      path: path || '$',
      oldValue: isContainer(before) ? snapshot(before, CHANGED) : before,
      newValue: isContainer(after) ? snapshot(after, CHANGED) : after,
    });
  }

  visit(snapshot(prevConfig), snapshot(nextConfig), '', false);
  return changes;
}
