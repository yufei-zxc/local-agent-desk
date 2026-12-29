const MAX_SIZE = 5;
const EPSILON = 1e-10;

function clean(value) {
  if (!Number.isFinite(value)) throw new Error('计算结果超出数值范围，请减小输入数值。');
  return Math.abs(value) < EPSILON ? 0 : value;
}

function shape(a) {
  if (!Array.isArray(a) || !a.length || !Array.isArray(a[0]) || !a[0].length) {
    throw new Error('请输入非空的二维矩阵。');
  }
  const cols = a[0].length;
  if (a.length > MAX_SIZE || cols > MAX_SIZE) throw new Error('矩阵最多支持 5×5。');
  for (const row of a) {
    if (!Array.isArray(row) || row.length !== cols) throw new Error('矩阵各行列数不一致。');
    for (const value of row) {
      if (!Number.isFinite(value)) throw new Error('矩阵元素必须为有限数字。');
    }
  }
  return [a.length, cols];
}

function squareSize(a, operation) {
  const [rows, cols] = shape(a);
  if (rows !== cols) throw new Error(`${operation}需要方阵，请确保行数和列数相同。`);
  return rows;
}

function build(rows, cols, entry) {
  return Array.from({ length: rows }, (_, i) =>
    Array.from({ length: cols }, (_, j) => clean(entry(i, j))));
}

function combine(a, b, sign) {
  const [rows, cols] = shape(a);
  const [br, bc] = shape(b);
  if (rows !== br || cols !== bc) throw new Error('加减法要求两个矩阵的行数和列数分别相同。');
  return build(rows, cols, (i, j) => a[i][j] + sign * b[i][j]);
}

export function addMatrices(a, b) {
  return combine(a, b, 1);
}

export function subtractMatrices(a, b) {
  return combine(a, b, -1);
}

export function scaleMatrix(a, k) {
  const [rows, cols] = shape(a);
  if (!Number.isFinite(k)) throw new Error('数乘系数必须为有限数字。');
  return build(rows, cols, (i, j) => a[i][j] * k);
}

// 快速幂中的小量可能在下一次乘法中放大，只在对外返回时清理。
function product(a, b) {
  return a.map(row => b[0].map((_, j) => row.reduce((sum, x, k) => sum + x * b[k][j], 0)));
}

function cleanMatrix(a) {
  return a.map(row => row.map(clean));
}

export function multiplyMatrices(a, b) {
  const [, cols] = shape(a);
  const [br] = shape(b);
  if (cols !== br) throw new Error('乘法要求矩阵 A 的列数等于矩阵 B 的行数。');
  return cleanMatrix(product(a, b));
}

export function transposeMatrix(a) {
  const [rows, cols] = shape(a);
  return build(cols, rows, (i, j) => a[j][i]);
}

export function matrixTrace(a) {
  squareSize(a, '求迹');
  return clean(a.reduce((sum, row, i) => sum + row[i], 0));
}

// 最高只有五阶，按首行展开可避免整数行列式中的除法误差。仅在最终结果上清理小量。
function determinant(a) {
  if (a.length === 1) return a[0][0];
  if (a.length === 2) return a[0][0] * a[1][1] - a[0][1] * a[1][0];
  let sum = 0;
  for (const [j, value] of a[0].entries()) {
    if (value === 0) continue;
    const minor = a.slice(1).map(row => row.filter((_, k) => k !== j));
    sum += (j % 2 ? -value : value) * determinant(minor);
  }
  return sum;
}

export function matrixDeterminant(a) {
  squareSize(a, '计算行列式');
  return clean(determinant(a));
}

// 求秩和求逆都按原列尺度识别舍入残差，避免将很小但独立的列当作零列。
function pivotRow(a, work, start, col) {
  let pivot = start;
  for (let i = start + 1; i < work.length; i++) {
    if (Math.abs(work[i][col]) > Math.abs(work[pivot][col])) pivot = i;
  }
  const scale = Math.max(...a.map(row => Math.abs(row[col])));
  const tolerance = Number.EPSILON * Math.max(a.length, a[0].length) * scale;
  return Math.abs(work[pivot][col]) <= tolerance ? -1 : pivot;
}

export function matrixRank(a) {
  const [rows, cols] = shape(a);
  const work = a.map(row => row.slice());
  let rank = 0;
  for (let col = 0; col < cols && rank < rows; col++) {
    const pivot = pivotRow(a, work, rank, col);
    if (pivot === -1) continue;
    [work[rank], work[pivot]] = [work[pivot], work[rank]];
    for (let i = rank + 1; i < rows; i++) {
      const factor = work[i][col] / work[rank][col];
      for (let j = col + 1; j < cols; j++) work[i][j] -= factor * work[rank][j];
    }
    rank++;
  }
  return rank;
}

export function frobeniusNorm(a) {
  shape(a);
  return clean(Math.hypot(...a.flat()));
}

export function inspectMatrixProperties(a) {
  const rank = matrixRank(a);
  const rows = a.length;
  const cols = a[0].length;
  const isSquare = rows === cols;
  return {
    rows, cols, isSquare, rank, frobeniusNorm: frobeniusNorm(a),
    isSymmetric: isSquare ? a.every((row, i) => row.every((x, j) => Math.abs(x - a[j][i]) < EPSILON)) : null,
    isIdentity: isSquare ? a.every((row, i) => row.every((x, j) => Math.abs(x - Number(i === j)) < EPSILON)) : null,
    isSingular: isSquare ? rank < rows : null,
  };
}

function invert(a, n) {
  const aug = a.map((row, i) => [...row, ...row.map((_, j) => Number(i === j))]);
  for (let col = 0; col < n; col++) {
    const pivot = pivotRow(a, aug, col, col);
    if (pivot === -1) throw new Error('矩阵为奇异矩阵，不存在逆矩阵。');
    const divisor = aug[pivot][col];
    [aug[pivot], aug[col]] = [aug[col], aug[pivot]];
    for (let j = 0; j < 2 * n; j++) aug[col][j] /= divisor;
    for (let i = 0; i < n; i++) {
      if (i === col) continue;
      const factor = aug[i][col];
      for (let j = 0; j < 2 * n; j++) aug[i][j] -= factor * aug[col][j];
    }
  }
  return aug.map(row => row.slice(n));
}

export function inverseMatrix(a) {
  return cleanMatrix(invert(a, squareSize(a, '求逆')));
}

function positivePower(base, exp) {
  if (exp === 1) return base;
  const half = positivePower(base, Math.floor(exp / 2));
  const square = product(half, half);
  return exp % 2 ? product(square, base) : square;
}

export function matrixPower(a, exp) {
  const n = squareSize(a, '矩阵乘方');
  if (!Number.isInteger(exp) || exp < -4 || exp > 8) {
    throw new Error('矩阵幂的指数必须是 -4 到 8 之间的整数。');
  }
  if (exp === 0) return build(n, n, (i, j) => Number(i === j));
  const base = exp < 0 ? invert(a, n) : a;
  return cleanMatrix(positivePower(base, Math.abs(exp)));
}

export function parseMatrixEntry(text) {
  const value = Number(text);
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text) || !Number.isFinite(value)) {
    throw new Error('请输入有效的数字。');
  }
  return clean(value);
}

export function parseMatrixText(text) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('请粘贴非空矩阵。');
  const lines = text.trim().split(/\r\n?|\n/).filter(line => line.trim());
  if (lines.length > MAX_SIZE) throw new Error('矩阵最多支持 5×5。');
  const matrix = [];
  for (const [i, line] of lines.entries()) {
    const tokens = line.trim().split(/\s*[,，]\s*|\s+/);
    if (tokens.length > MAX_SIZE) throw new Error('矩阵最多支持 5×5。');
    if (i && tokens.length !== matrix[0].length) {
      throw new Error(`第 ${i + 1} 行列数不一致，请确保每行的列数相同。`);
    }
    matrix.push(tokens.map((token, j) => {
      try {
        return parseMatrixEntry(token);
      } catch {
        throw new Error(`第 ${i + 1} 行第 ${j + 1} 列不是有效数字。`);
      }
    }));
  }
  return matrix;
}

export function formatNumber(value, format = 'text') {
  const x = clean(value);
  const text = String(Number.isInteger(x) ? x : Number(x.toPrecision(12)));
  return format === 'latex' ? text.replace(/e\+?(-?\d+)$/, '\\times 10^{$1}') : text;
}

export function formatMatrixLatex(a, env = 'bmatrix') {
  shape(a);
  if (env !== 'bmatrix' && env !== 'pmatrix') throw new Error('LaTeX 仅支持 bmatrix 或 pmatrix 环境。');
  const body = a.map(row => row.map(x => formatNumber(x, 'latex')).join(' & ')).join(' \\\\\n  ');
  return `\\begin{${env}}\n  ${body}\n\\end{${env}}`;
}

export function formatMatrixMarkdown(a) {
  shape(a);
  const line = cells => `| ${cells.join(' | ')} |`;
  return [
    line(a[0].map((_, j) => `C${j + 1}`)),
    line(a[0].map(() => '---')),
    ...a.map(row => line(row.map(formatNumber))),
  ].join('\n');
}

function preset(id, name, matrix) {
  return Object.freeze({ id, name, matrix: Object.freeze(matrix.map(row => Object.freeze(row))) });
}

export const MATRIX_PRESETS = Object.freeze([
  preset('identity', '单位阵', [[1, 0, 0], [0, 1, 0], [0, 0, 1]]),
  preset('rotation', '2D 旋转 90°', [[0, -1], [1, 0]]),
  preset('symmetric', '对称测试阵', [[4, 1, 2], [1, 3, 0], [2, 0, 5]]),
  preset('upper', '上三角阵', [[1, 2, 3], [0, 4, 5], [0, 0, 6]]),
]);
