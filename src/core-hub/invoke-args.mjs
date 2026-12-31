import { Buffer } from 'node:buffer';
import { isProxy } from 'node:util/types';

export const ERROR_CODES = Object.freeze({
  INVALID_ARGS: 'INVALID_ARGS',
  UNKNOWN_EXPORT: 'UNKNOWN_EXPORT',
  NOT_A_FUNCTION: 'NOT_A_FUNCTION',
  ARITY_MISMATCH: 'ARITY_MISMATCH',
  NON_SERIALIZABLE: 'NON_SERIALIZABLE',
  MAX_DEPTH_EXCEEDED: 'MAX_DEPTH_EXCEEDED',
  EXEC_ERROR: 'EXEC_ERROR',
});

const forbiddenKeys = new Set(['__proto__', 'constructor', 'prototype']);

function failure(code, message) {
  return { ok: false, code, message };
}

function nonSerializable(message) {
  return failure(ERROR_CODES.NON_SERIALIZABLE, message);
}

function isPlainContainer(value) {
  if (value === null || typeof value !== 'object' || isProxy(value)) return false;
  const proto = Object.getPrototypeOf(value);
  if (Array.isArray(value)) return proto === Array.prototype;
  return proto === Object.prototype || proto === null;
}

export function validateJsonValue(value, {
  maxDepth = 16, maxNodes = 4000, maxStringLength = 262144, maxBytes = 524288,
} = {}) {
  if (!Number.isSafeInteger(maxDepth) || maxDepth < 0 ||
      !Number.isSafeInteger(maxNodes) || maxNodes < 1) {
    return failure(ERROR_CODES.INVALID_ARGS, 'maxDepth 必须是非负安全整数，maxNodes 必须是正安全整数。');
  }
  if (!Number.isSafeInteger(maxStringLength) || maxStringLength < 0 ||
      !Number.isSafeInteger(maxBytes) || maxBytes < 1) {
    return failure(ERROR_CODES.INVALID_ARGS, 'maxStringLength 必须是非负安全整数，maxBytes 必须是正安全整数。');
  }

  const stack = [{ value, depth: 0 }];
  const ancestors = new Set();
  let nodes = 1;
  let textUnits = 0;

  function byteLimitError() {
    return nonSerializable(`JSON 序列化后的 UTF-8 字节数超过上限 ${maxBytes}。`);
  }

  // 先按节点和文本的最小占用量拦截大值，避免为重复引用拼出巨大的 JSON。
  function checkString(text) {
    if (text.length > maxStringLength) {
      return nonSerializable(`字符串或属性名长度超过上限 ${maxStringLength}。`);
    }
    textUnits += text.length;
    return nodes + textUnits > maxBytes ? byteLimitError() : null;
  }

  while (stack.length) {
    const { value: current, depth, leaving } = stack.pop();
    // 只跟踪当前路径，允许不同分支共享同一个无环对象。
    if (leaving) {
      ancestors.delete(current);
      continue;
    }
    if (depth > maxDepth) {
      return failure(ERROR_CODES.MAX_DEPTH_EXCEEDED, `JSON 嵌套深度超过上限 ${maxDepth}。`);
    }
    if (current === null || typeof current === 'boolean') continue;
    if (typeof current === 'string') {
      const error = checkString(current);
      if (error) return error;
      continue;
    }
    if (typeof current === 'number') {
      if (!Number.isFinite(current)) return nonSerializable('JSON 数字必须是有限数。');
      continue;
    }
    if (typeof current !== 'object') return nonSerializable(`JSON 不支持 ${typeof current} 类型。`);
    if (!isPlainContainer(current)) return nonSerializable('JSON 容器必须是普通对象或数组。');
    if (ancestors.has(current)) return nonSerializable('JSON 值中存在循环引用。');

    const array = Array.isArray(current);
    const keys = array ? null : Reflect.ownKeys(current);
    const size = array ? current.length : keys.length;
    nodes += size;
    if (nodes > maxNodes) return nonSerializable(`JSON 节点数超过上限 ${maxNodes}。`);
    if (nodes + textUnits > maxBytes) return byteLimitError();
    if (array && Reflect.ownKeys(current).length !== size + 1) {
      return nonSerializable('JSON 数组不能有空位或额外属性。');
    }

    ancestors.add(current);
    stack.push({ value: current, leaving: true });
    for (let i = size - 1; i >= 0; i--) {
      const key = array ? i : keys[i];
      if (typeof key === 'symbol') return nonSerializable('JSON 不支持 Symbol 属性名。');
      if (forbiddenKeys.has(key)) {
        return failure(ERROR_CODES.INVALID_ARGS, `JSON 对象禁止包含原型污染键 ${key}。`);
      }
      if (!array) {
        const error = checkString(key);
        if (error) return error;
      }
      // 读取描述符，避免校验本身触发访问器。
      const property = Object.getOwnPropertyDescriptor(current, key);
      if (!property?.enumerable || !Object.hasOwn(property, 'value')) {
        return nonSerializable('JSON 属性必须是可枚举的数据属性，数组不能有空位。');
      }
      stack.push({ value: property.value, depth: depth + 1 });
    }
  }

  // 结构校验通过后才序列化，精确计入键名、标点、转义和多字节字符。
  try {
    if (Buffer.byteLength(JSON.stringify(value), 'utf8') > maxBytes) return byteLimitError();
  } catch {
    return nonSerializable('该值无法序列化为 JSON。');
  }
  return { ok: true, code: null, message: '' };
}

export function resolveInvokeArgs(rawArgs, limits = {}) {
  function resolve(mode, args) {
    const check = validateJsonValue(args, limits);
    return check.ok ? { ok: true, mode, args } : check;
  }

  if (rawArgs === undefined || rawArgs === null) return resolve('empty', []);
  if (!isPlainContainer(rawArgs)) {
    return failure(ERROR_CODES.INVALID_ARGS, 'args 必须是普通对象或位置参数数组，也可以省略或传 null。');
  }
  if (Array.isArray(rawArgs)) return resolve('positional', rawArgs);

  const field = Object.getOwnPropertyDescriptor(rawArgs, 'args');
  if (field?.enumerable && Object.hasOwn(field, 'value') && !isProxy(field.value) &&
      Array.isArray(field.value) && Reflect.ownKeys(rawArgs).length === 1) {
    return resolve('wrapped-positional', field.value);
  }
  return resolve('object', [rawArgs]);
}

export function buildInvokeInputSchema() {
  return {
    type: ['object', 'array'],
    description: '普通对象作为单个选项参数；数组表示位置参数；仅含 args 数组的对象 {"args":[...]} 表示显式位置参数。无参时可省略。',
    propertyNames: { not: { enum: [...forbiddenKeys] } },
  };
}

function inspectDescriptor(target, key) {
  // 代理的描述符查询本身也可以执行用户代码。
  if (target == null || typeof key !== 'string' || isProxy(target)) return undefined;
  try {
    return Object.getOwnPropertyDescriptor(target, key);
  } catch {
    return undefined;
  }
}

export function describeInvokeSignature(mod, fnName) {
  const field = inspectDescriptor(mod, fnName);
  const isFunction = !!field && Object.hasOwn(field, 'value') && typeof field.value === 'function';
  const length = isFunction && inspectDescriptor(field.value, 'length');
  const count = length && Object.hasOwn(length, 'value') ? length.value : null;
  const arity = Number.isSafeInteger(count) && count >= 0 ? count : null;
  return Object.freeze({
    exists: field !== undefined,
    isFunction,
    arity,
    suggestedMode: arity === null ? null : arity === 0 ? 'empty' : 'positional',
  });
}

export function sanitizeErrorForCaller(err) {
  // 抛出的值可能是代理或带访问器的任意对象，不读取其任何属性。
  return { code: ERROR_CODES.EXEC_ERROR, message: '执行模块导出函数时发生错误。' };
}

export async function invokeExportSafely(
  mod, fnName, rawArgs, options = {},
) {
  try {
    if (mod == null || typeof fnName !== 'string' || !Object.hasOwn(mod, fnName)) {
      return failure(ERROR_CODES.UNKNOWN_EXPORT, '模块没有指定的自有导出。');
    }
    const fn = mod[fnName];
    if (typeof fn !== 'function') {
      return failure(ERROR_CODES.NOT_A_FUNCTION, '指定的模块导出不是函数。');
    }

    // 在等待插件前固定本次调用的限制，避免调用方复用配置时影响在途请求。
    const { maxDepth, maxNodes, maxStringLength, maxBytes, strictArity = false } = options;
    const limits = { maxDepth, maxNodes, maxStringLength, maxBytes };
    const resolved = resolveInvokeArgs(rawArgs, limits);
    if (!resolved.ok) return resolved;
    const { args, mode } = resolved;
    if (args.length === 0 && fn.length >= 1) {
      return failure(ERROR_CODES.ARITY_MISMATCH, '该函数需要参数，请传入位置参数数组或选项对象。');
    }
    if (strictArity && args.length !== fn.length) {
      return failure(ERROR_CODES.ARITY_MISMATCH, '严格模式下，实参数量必须与函数声明的参数数量一致。');
    }

    const result = await fn(...args);
    const check = validateJsonValue(result, limits);
    if (!check.ok) return check;
    return { ok: true, result, mode };
  } catch (err) {
    return { ok: false, ...sanitizeErrorForCaller(err) };
  }
}
