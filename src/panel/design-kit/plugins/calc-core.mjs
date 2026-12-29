const MAX_EXPRESSION = 4096;
const HISTORY_LIMIT = 15;

export const CALC_PRESETS = Object.freeze([
  { label: '黄金比例', expression: '(1 + sqrt(5)) / 2', description: '计算黄金矩形的长宽比。' },
  { label: '圆面积', expression: 'pi * 10^2', description: '计算半径为 10 的圆的面积。' },
  { label: 'DPI 缩放', expression: '24 * 144 / 96', description: '将 96 DPI 下的 24 px 缩放到 144 DPI。' },
  { label: '百分比增长', expression: '(150 - 120) / 120 * 100', description: '从 120 增至 150，求增长率（%）。' },
  { label: '等比字体阶梯', expression: '16 * 1.25^3', description: '从 16 px 起，按 1.25 倍放大 3 级。' },
  { label: '弧度转角度', expression: '(pi / 3) * 180 / pi', description: '将 π/3 弧度换算为度。' },
].map(Object.freeze));

const FUNCTIONS = {
  sqrt: Math.sqrt, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil,
  sin: Math.sin, cos: Math.cos, tan: Math.tan, ln: Math.log, log10: Math.log10,
};
const PRECEDENCE = { '+': 1, '-': 1, '*': 2, '/': 2, '%': 2, 'u+': 3, 'u-': 3, '^': 4 };

function finite(value, message = '结果超出可计算范围') {
  if (!Number.isFinite(value)) throw new RangeError(message);
  return Object.is(value, -0) ? 0 : value;
}

/** 只在显示时舍入，保留 ans 和换算中间值的精度。 */
export function formatNumber(value) {
  finite(value);
  if (Number.isSafeInteger(value)) return String(value);
  const rounded = Number(value.toPrecision(15));
  return String(Number.isFinite(rounded) ? rounded : value);
}

const digit = c => c >= '0' && c <= '9';
const letter = c => (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z');

// 数字直接成为数值 token；其余 token 只能是标识符、运算符或括号。
function tokenize(source) {
  if (typeof source !== 'string' || !source.trim()) throw new SyntaxError('请输入算式');
  if (source.length > MAX_EXPRESSION) throw new SyntaxError(`算式不能超过 ${MAX_EXPRESSION} 个字符`);
  const tokens = [];
  let i = 0;
  while (i < source.length) {
    const start = i;
    const c = source[i];
    if (/\s/u.test(c)) {
      i++;
    } else if (digit(c) || c === '.') {
      while (digit(source[i])) i++;
      if (source[i] === '.') {
        if (i === start && !digit(source[i + 1])) throw new SyntaxError('小数点后缺少数字');
        i++;
        while (digit(source[i])) i++;
      }
      // 支持把显示为科学计数法的结果直接粘贴回算式。
      if (source[i] === 'e' || source[i] === 'E') {
        i++;
        if (source[i] === '+' || source[i] === '-') i++;
        if (!digit(source[i])) throw new SyntaxError('科学计数法缺少指数');
        while (digit(source[i])) i++;
      }
      tokens.push(finite(Number(source.slice(start, i)), '数字超出可计算范围'));
    } else if (letter(c)) {
      while (letter(source[i]) || digit(source[i])) i++;
      tokens.push(source.slice(start, i).toLowerCase());
    } else if ('+-*/%^()'.includes(c)) {
      tokens.push(c);
      i++;
    } else {
      throw new SyntaxError(`第 ${i + 1} 个字符“${c}”不受支持`);
    }
  }
  return tokens;
}

function toPostfix(tokens, ans) {
  const constants = { pi: Math.PI, e: Math.E, ans };
  const output = [];
  const stack = [];
  let needOperand = true;
  for (const [i, token] of tokens.entries()) {
    if (typeof token === 'number' || Object.hasOwn(constants, token)) {
      if (!needOperand) throw new SyntaxError('两个值之间缺少运算符');
      output.push(typeof token === 'number' ? token : constants[token]);
      needOperand = false;
    } else if (token === '(') {
      if (!needOperand) throw new SyntaxError('左括号前缺少运算符');
      stack.push(token);
    } else if (token === ')') {
      while (stack.length && stack.at(-1) !== '(') output.push(stack.pop());
      if (!stack.length) throw new SyntaxError('括号不匹配，缺少左括号');
      if (needOperand) throw new SyntaxError('右括号前缺少数值');
      stack.pop();
      if (Object.hasOwn(FUNCTIONS, stack.at(-1))) output.push(stack.pop());
    } else if (Object.hasOwn(PRECEDENCE, token)) {
      if (needOperand) {
        if (token !== '+' && token !== '-') throw new SyntaxError(`运算符 ${token} 前缺少数值`);
        // 前缀符号不能弹出尚缺右操作数的乘方：-2^2 = -4，而 2^-2 = 0.25。
        stack.push(`u${token}`);
        continue;
      }
      const priority = PRECEDENCE[token];
      while (PRECEDENCE[stack.at(-1)] > priority ||
             (PRECEDENCE[stack.at(-1)] === priority && token !== '^')) {
        output.push(stack.pop());
      }
      stack.push(token);
      needOperand = true;
    } else {
      if (!Object.hasOwn(FUNCTIONS, token)) {
        throw new SyntaxError(`${tokens[i + 1] === '(' ? '未知函数' : '未知标识符'}：${token}`);
      }
      if (!needOperand) throw new SyntaxError('函数前缺少运算符');
      if (tokens[i + 1] !== '(') throw new SyntaxError(`请使用 ${token}(数值) 调用函数`);
      stack.push(token);
    }
  }
  if (stack.includes('(')) throw new SyntaxError('括号不匹配，缺少右括号');
  if (needOperand) throw new SyntaxError('算式末尾缺少数值');
  return output.concat(stack.reverse());
}

function binary(op, left, right) {
  switch (op) {
    case '+': return left + right;
    case '-': return left - right;
    case '*': return left * right;
    case '/':
      if (right === 0) throw new RangeError('除数不能为零');
      return left / right;
    case '%':
      if (right === 0) throw new RangeError('取余时除数不能为零');
      return left % right;
    case '^':
      if (left < 0 && !Number.isInteger(right)) throw new RangeError('负数的非整数次幂不在支持范围内');
      if (left === 0 && right < 0) throw new RangeError('零不能取负数次幂');
      return left ** right;
  }
}

/** 对白名单算式执行调度场算法，再用独立的数值栈求值。三角函数使用弧度。 */
export function evaluateExpression(expression, ans = 0) {
  const postfix = toPostfix(tokenize(expression), finite(ans, '上次结果必须是有限数值'));
  const values = [];
  for (const token of postfix) {
    if (typeof token === 'number') {
      values.push(token);
      continue;
    }
    const right = values.pop();
    if (token === 'u-' || token === 'u+') {
      values.push(token === 'u-' ? -right : right);
    } else if (Object.hasOwn(FUNCTIONS, token)) {
      if (token === 'sqrt' && right < 0) throw new RangeError('被开方数不能为负数');
      if ((token === 'ln' || token === 'log10') && right <= 0) throw new RangeError('对数的真数必须大于零');
      values.push(finite(FUNCTIONS[token](right)));
    } else {
      values.push(finite(binary(token, values.pop(), right)));
    }
  }
  return finite(values[0]);
}

// 以 0.1 mm 为基准，让长度系数及其平方都能用安全整数表示。
const LENGTH = { mm: 10, cm: 100, m: 10000, km: 10000000, in: 254, ft: 3048 };
const FACTORS = {
  length: LENGTH,
  area: {
    mm2: LENGTH.mm ** 2, cm2: LENGTH.cm ** 2, m2: LENGTH.m ** 2,
    km2: LENGTH.km ** 2, ha: 10_000 * LENGTH.m ** 2, ft2: LENGTH.ft ** 2,
  },
  // 以米/小时为基准：一英里为 1609.344 米，一海里为 1852 米。
  speed: { m_s: 3600, km_h: 1000, mph: 1609.344, knot: 1852 },
  weight: { g: 1, kg: 1000, lb: 453.59237, oz: 28.349523125 },
  angle: { deg: Math.PI / 180, rad: 1 },
  // CSS 每英寸为 72 pt、96 px。
  css: { px: 1, rem: 16, pt: 96 / 72 },
};
const ABSOLUTE_ZERO = { C: -273.15, F: -459.67, K: 0 };

export const UNIT_GROUPS = Object.freeze({
  length: Object.freeze(Object.keys(FACTORS.length)),
  area: Object.freeze(Object.keys(FACTORS.area)),
  speed: Object.freeze(Object.keys(FACTORS.speed)),
  weight: Object.freeze(Object.keys(FACTORS.weight)),
  temperature: Object.freeze(Object.keys(ABSOLUTE_ZERO)),
  angle: Object.freeze(Object.keys(FACTORS.angle)),
  css: Object.freeze(Object.keys(FACTORS.css)),
});

const SYMBOLS = {
  C: '°C', F: '°F', deg: '°', mm2: 'mm²', cm2: 'cm²', m2: 'm²', km2: 'km²', ft2: 'ft²',
  m_s: 'm/s', km_h: 'km/h', knot: 'kn',
};

export function unitSymbol(unit) {
  return Object.hasOwn(SYMBOLS, unit) ? SYMBOLS[unit] : unit;
}

function temperature(value, from, to) {
  if (value < ABSOLUTE_ZERO[from]) throw new RangeError('温度不能低于绝对零度');
  if (value === ABSOLUTE_ZERO[from]) return ABSOLUTE_ZERO[to];
  if (from === to) return value;
  let celsius = value;
  if (from === 'F') celsius = (value - 32) / 1.8;
  if (from === 'K') celsius = value - 273.15;
  if (to === 'F') return celsius * 1.8 + 32;
  if (to === 'K') return celsius + 273.15;
  return celsius;
}

export function convertUnit(value, from, to, group, options = {}) {
  finite(value, '请输入有效的换算数值');
  if (!Object.hasOwn(UNIT_GROUPS, group)) throw new RangeError('未知单位组');
  const units = UNIT_GROUPS[group];
  if (!units.includes(from) || !units.includes(to)) throw new RangeError('请选择同组的有效单位');
  if (group === 'temperature') return finite(temperature(value, from, to));

  const factors = FACTORS[group];
  const rootPx = options.rootPx ?? FACTORS.css.rem;
  if (group === 'css' && (!Number.isFinite(rootPx) || rootPx <= 0)) {
    throw new RangeError('根字号必须是大于零的数值');
  }
  const factor = unit => unit === 'rem' ? rootPx : factors[unit];
  return finite(value * (factor(from) / factor(to)));
}

export function formatConversionLine(value, from, to, group, options) {
  const result = convertUnit(value, from, to, group, options);
  return `${formatNumber(value)} ${unitSymbol(from)} = ${formatNumber(result)} ${unitSymbol(to)}`;
}

// 只保留数据字段，坏记录不影响同一批中的其他有效记录。最新的排在前面。
function cleanHistory(entries) {
  if (!Array.isArray(entries)) return [];
  const history = [];
  for (const entry of entries) {
    const expression = entry?.expression;
    if (typeof expression !== 'string' || expression.length > MAX_EXPRESSION || !expression.trim()) continue;
    if (!Number.isFinite(entry.result)) continue;
    history.push({ expression: expression.trim(), result: entry.result });
    if (history.length === HISTORY_LIMIT) break;
  }
  return history;
}

export function appendHistory(history, expression, result) {
  const entry = typeof expression === 'string' ? { expression, result } : expression;
  return cleanHistory([entry, ...cleanHistory(history)]);
}

export function serializeHistory(history) {
  return JSON.stringify(cleanHistory(history));
}

export function deserializeHistory(json) {
  if (typeof json !== 'string') return [];
  try {
    return cleanHistory(JSON.parse(json));
  } catch {
    return [];
  }
}
