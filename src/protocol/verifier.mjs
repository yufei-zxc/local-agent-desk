/**
 * 验收器 —— 机器校验产物，不信「我做好了」这类口头回报。
 *
 * 判据全部来自任务自带的 acceptance，不给执行成员留解释空间。
 * 每条检查独立记录，失败时能直接看出是「没产出」「产出太短」还是「内容不符」。
 */
import { statSync, readFileSync, existsSync } from 'node:fs';

/**
 * @param {object} task normalizeTask 的产物
 * @returns {{ok: boolean, checks: Array<{name: string, ok: boolean, detail: string}>}}
 */
export function verify(task) {
  const checks = [];
  const push = (name, ok, detail) => checks.push({ name, ok, detail });
  const acc = task.acceptance ?? {};
  const path = task.outputPath;

  if (!existsSync(path)) {
    push('产物存在', false, `未找到 ${path}`);
    return { ok: false, checks, verdict: '产物不存在' };
  }

  let stat;
  try {
    stat = statSync(path);
  } catch (error) {
    push('产物可读', false, `stat 失败：${error.message}`);
    return { ok: false, checks, verdict: '产物不可读' };
  }
  if (!stat.isFile()) {
    push('产物是文件', false, `${path} 不是普通文件`);
    return { ok: false, checks, verdict: '产物类型不符' };
  }
  push('产物存在', true, `${stat.size} 字节`);

  const minBytes = Number.isFinite(acc.minBytes) ? acc.minBytes : 1;
  push('体积达标', stat.size >= minBytes, `${stat.size} >= ${minBytes} 字节`);

  let text = '';
  try {
    text = readFileSync(path, acc.encoding ?? 'utf8');
  } catch (error) {
    push('内容可解码', false, `${acc.encoding ?? 'utf8'} 解码失败：${error.message}`);
    return { ok: false, checks, verdict: '内容不可解码' };
  }

  for (const needle of acc.mustContain ?? []) {
    push(`包含「${truncate(needle)}」`, text.includes(needle),
      text.includes(needle) ? '已命中' : '未命中');
  }

  for (const pattern of acc.mustMatch ?? []) {
    let ok = false;
    let detail = '';
    try {
      ok = new RegExp(pattern, 'm').test(text);
      detail = ok ? `匹配 /${pattern}/` : `不匹配 /${pattern}/`;
    } catch (error) {
      detail = `正则非法：${error.message}`;
    }
    push(`匹配 /${truncate(pattern)}/`, ok, detail);
  }

  for (const needle of acc.mustNotContain ?? []) {
    const hit = text.includes(needle);
    push(`不含「${truncate(needle)}」`, !hit, hit ? '出现了禁止内容' : '未出现');
  }

  const requiredKeys = acc.requiredKeys ?? [];
  if (requiredKeys.length) {
    try {
      const parsed = JSON.parse(text);
      for (const key of requiredKeys) {
        push(`JSON 键 ${key}`, Object.hasOwn(parsed, key),
          Object.hasOwn(parsed, key) ? '存在' : '缺失');
      }
    } catch (error) {
      push('JSON 可解析', false, error.message);
    }
  }

  const ok = checks.every((c) => c.ok);
  const failed = checks.filter((c) => !c.ok).map((c) => c.name);
  return {
    ok,
    checks,
    verdict: ok ? '验收通过' : `验收不通过：${failed.join('、')}`,
  };
}

function truncate(s, n = 24) {
  const str = String(s);
  return str.length > n ? str.slice(0, n) + '…' : str;
}
