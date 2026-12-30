const LINEAR = [0, 0, 1, 1];

export const EASING_PRESETS = Object.freeze([
  ['jade-gentle', 'Jade Gentle', [0.22, 0.8, 0.36, 1]],
  ['ease-out-expo', 'Ease Out Expo', [0.16, 1, 0.3, 1]],
  ['snappy-ui', 'Snappy UI', [0.3, 0, 0.2, 1]],
  ['material-standard', 'Material Standard', [0.4, 0, 0.2, 1]],
  ['ease-in-out-cubic', 'Ease In Out Cubic', [0.65, 0, 0.35, 1]],
  ['overshoot-soft', 'Overshoot Soft', [0.34, 1.56, 0.64, 1]],
  ['anticipate', 'Anticipate', [0.36, 0, 0.66, -0.56]],
  ['linear', 'Linear', LINEAR],
].map(([id, name, points]) => Object.freeze({ id, name, points: Object.freeze(points) })));

const clamp = (n, low, high) => Math.min(high, Math.max(low, n));

export function normalizeBezier(points) {
  return LINEAR.map((fallback, i) => {
    const n = Array.isArray(points) ? points[i] : undefined;
    if (!Number.isFinite(n)) return fallback;
    return i % 2 ? clamp(n, -0.6, 1.6) : clamp(n, 0, 1);
  });
}

// Subtract decimal editor values in safe integer units, so e.g. 0.34 ↔ 0.66
// remains exact and a second flip can recover the matching preset.
function complement(value) {
  const scale = 1e15;
  const units = Math.round(value * scale);
  return units / scale === value ? (scale - units) / scale : 1 - value;
}

export function reverseBezier(points) {
  const [x1, y1, x2, y2] = normalizeBezier(points);
  return [complement(x2), complement(y2), complement(x1), complement(y1)];
}

export function normalizeDuration(ms) {
  return Number.isFinite(ms) ? clamp(Math.round(ms), 100, 1200) : 480;
}

// Bernstein form, with fixed endpoints 0 and 1 on both axes.
function coordinate(t, p, q) {
  const u = 1 - t;
  return t * (3 * u * (u * p + t * q) + t * t);
}

function evaluate([x1, y1, x2, y2], x) {
  if (!Number.isFinite(x) || x <= 0) return 0;
  if (x >= 1) return 1;
  if (x1 === y1 && x2 === y2) return x;

  let low = 0, high = 1, t = x;
  // Keep the root bracketed even during Newton steps. Near a horizontal
  // tangent of x(t), a small x residual alone says little about y accuracy.
  for (let i = 0; i < 8; i++) {
    const error = coordinate(t, x1, x2) - x;
    if (error === 0) return coordinate(t, y1, y2);
    if (error > 0) high = t;
    else low = t;
    const u = 1 - t;
    const slope = 3 * (u * u * x1 + 2 * u * t * (x2 - x1) + t * t * (1 - x2));
    if (slope < 1e-8) break;
    const next = t - error / slope;
    if (Math.abs(next - t) < 1e-11) return coordinate(t, y1, y2);
    if (next <= low || next >= high) break;
    t = next;
  }
  while (high - low > 1e-11) {
    t = (low + high) / 2;
    if (coordinate(t, x1, x2) > x) high = t;
    else low = t;
  }
  return coordinate((low + high) / 2, y1, y2);
}

export function evaluateCubicBezier(points, x) {
  return evaluate(normalizeBezier(points), x);
}

// Solve y'(t) / 3 = a*t² + b*t + c. The extrema do not depend on the
// horizontal sampling density, even for a very short anticipation phase.
function extrema([, p, , q]) {
  const a = 1 - 3 * q + 3 * p;
  const b = 2 * (q - 2 * p);
  const discriminant = b * b - 4 * a * p;
  let minY = 0, peakY = 1;
  if (discriminant > 0) {
    const k = -0.5 * (b + (b < 0 ? -1 : 1) * Math.sqrt(discriminant));
    const roots = a === 0 ? [-p / b] : [k / a, p / k];
    for (const t of roots) {
      if (t > 0 && t < 1) {
        const y = coordinate(t, p, q);
        minY = Math.min(minY, y);
        peakY = Math.max(peakY, y);
      }
    }
  }
  return { hasOvershoot: peakY > 1, hasUndershoot: minY < 0, peakY, minY };
}

export function sampleBezierCurve(points, steps = 40) {
  const curve = normalizeBezier(points);
  const count = Number.isFinite(steps) ? clamp(Math.floor(steps), 1, 4096) : 40;
  const samples = Array.from({ length: count + 1 }, (_, i) => {
    const x = i / count;
    return { x, y: evaluate(curve, x) };
  });
  return { points: samples, ...extrema(curve) };
}

export function exportEasingSnippet(points, durationMs, format = 'css') {
  const values = normalizeBezier(points).join(', ');
  const easing = `cubic-bezier(${values})`;
  const ms = normalizeDuration(durationMs);
  switch (format) {
    case 'css':
      return `.element {
  transition: transform ${ms}ms
    ${easing};
}`;
    case 'keyframes':
      return `@keyframes slide-in {
  from { transform: translateX(-48px); opacity: 0; }
  to { transform: translateX(0); opacity: 1; }
}

.element {
  animation: slide-in ${ms}ms
    ${easing} both;
}

@media (prefers-reduced-motion: reduce) {
  .element { animation: none; }
}`;
    case 'motion':
      return `const transition = {
  duration: ${ms / 1000},
  ease: [${values}],
};`;
    case 'waapi':
      return `element.animate([
  { transform: 'translateX(-48px)', opacity: 0 },
  { transform: 'translateX(0)', opacity: 1 },
], {
  duration: ${ms},
  easing: '${easing}',
  fill: 'both',
});`;
    case 'gsap':
      return `// CSS: transition: transform ${ms}ms ${easing};
// GSAP: register CustomEase and supply the four control values.
import { gsap } from 'gsap';
import { CustomEase } from 'gsap/CustomEase';

gsap.registerPlugin(CustomEase);
gsap.to('.element', {
  x: 48,
  duration: ${ms / 1000},
  ease: CustomEase.create('uiEase', '${values}'),
});`;
    default:
      throw new RangeError('Unknown easing format');
  }
}

export const RECIPE_LIMIT = 8;

function cleanRecipe(item) {
  if (!item || Object.getPrototypeOf(item) !== Object.prototype) return null;
  if (!Object.hasOwn(item, 'points') || !Array.isArray(item.points) || item.points.length !== 4 ||
      !LINEAR.every((_, i) => Object.hasOwn(item.points, i) && Number.isFinite(item.points[i]))) return null;
  if (!Object.hasOwn(item, 'name') || typeof item.name !== 'string') return null;
  const name = item.name.trim().slice(0, 40);
  if (!name) return null;
  return {
    name,
    points: normalizeBezier(item.points),
    durationMs: normalizeDuration(Object.hasOwn(item, 'durationMs') ? item.durationMs : undefined),
  };
}

function cleanRecipes(list) {
  if (!Array.isArray(list)) return [];
  const result = [];
  for (const item of list) {
    const recipe = cleanRecipe(item);
    if (recipe) result.push(recipe);
    if (result.length === RECIPE_LIMIT) break;
  }
  return result;
}

export function serializeEasingPresets(list) {
  return JSON.stringify(cleanRecipes(list));
}

function parseRecipeJSON(json) {
  if (typeof json !== 'string') throw new TypeError('配方必须是 JSON 文本。');
  return JSON.parse(json, (key, value) => {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') {
      throw new SyntaxError('Invalid recipe key');
    }
    return value;
  });
}

export function deserializeEasingPresets(json) {
  try {
    return cleanRecipes(parseRecipeJSON(json));
  } catch {
    return [];
  }
}

// Explicit imports replace the entire library. Unlike tolerant storage recovery,
// never silently drop an entry, clamp a value or truncate a backup.
export function parseEasingBackup(json) {
  let list;
  try {
    list = parseRecipeJSON(json);
  } catch {
    throw new SyntaxError('JSON 格式错误或包含保留字段。');
  }
  if (!Array.isArray(list) || !list.length || list.length > RECIPE_LIMIT) {
    throw new RangeError(`请提供含 1–${RECIPE_LIMIT} 条配方的 JSON 数组。`);
  }
  return list.map((item, index) => {
    const recipe = cleanRecipe(item);
    if (!recipe || Object.keys(item).length !== 3 || !Object.hasOwn(item, 'durationMs') ||
        recipe.name !== item.name.trim() || recipe.durationMs !== item.durationMs ||
        recipe.points.some((n, i) => n !== item.points[i])) {
      throw new TypeError(`第 ${index + 1} 条配方无效，请检查名称、控制点和时长。`);
    }
    return recipe;
  });
}
