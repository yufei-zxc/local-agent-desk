// 自检告警段负测（2027-01-01）
import assert from 'node:assert';
import { renderSelfCheck, checkDrift } from './selfcheck.mjs';
let n = 0; const ok = (c, m) => { assert(c, m); n++; };
const base = { version: '1.3.1', date: '2027-01-01', suites: 23, pass: [], failures: [] };
ok(!renderSelfCheck(base).includes('告警'), '无告警无段');
ok(!renderSelfCheck({ ...base, alerts: [] }).includes('告警'), '空告警无段');
const dup = renderSelfCheck({ ...base, alerts: ['x', 'x', 'y'] });
ok((dup.match(/⚠️/g) || []).length === 2, '重复告警去重');
ok(renderSelfCheck({ ...base, failures: ['boom'] }).includes('❌'), '失败仍标红');
const ctx = { suites: 24, version: '1.3.1', logActual: '28', alertActual: '9', file: 'x.md' };
ok(checkDrift('24套件 v1.3.1 调度日志28断言 自检告警9断言', ctx).length === 0, '口径一致无漂移');
ok(checkDrift('21套件', ctx).length === 1, '套件数漂移检出');
ok(checkDrift('v1.2.10', ctx).length === 1, '版本漂移检出');
ok(checkDrift('调度日志24断言', ctx).length === 1, '断言数漂移检出');
ok(checkDrift('自检告警4断言', ctx).length === 1, '告警断言漂移检出');
ok(checkDrift('21套件 21套件', ctx).length === 1, '漂移去重');
console.log(`SELFCHECK ALERT PASS ${n} assertions`);
