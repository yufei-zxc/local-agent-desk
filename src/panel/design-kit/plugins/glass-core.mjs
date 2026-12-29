function preset(id, name, angle, colors) {
  const stops = colors.map((color, i) => Object.freeze({ color, position: i * 50 }));
  return Object.freeze({ id, name, type: 'linear', angle, stops: Object.freeze(stops) });
}

export const GRADIENT_PRESETS = Object.freeze([
  preset('jade', '翡翠晨曦', 135, ['#ACF6CE', '#36D6AE', '#087C83']),
  preset('aurora', '极光青蓝', 125, ['#72F8DE', '#21BDF4', '#4456E9']),
  preset('glacier', '冰川银白', 145, ['#F8FCFF', '#DBE8F7', '#9EB7D4']),
  preset('obsidian', '曜石暗夜', 135, ['#505C78', '#242F45', '#0B1021']),
  preset('sunset', '暖霞落日', 125, ['#FFDA8B', '#FF926D', '#ED567E']),
  preset('ocean', '深海鲸影', 145, ['#20B6C5', '#10649D', '#102956']),
  preset('sakura', '樱粉雾紫', 130, ['#FFD1E3', '#EEAAE8', '#A286ED']),
  preset('matcha', '抹茶清茶', 135, ['#E2F8A8', '#A1D981', '#459576']),
]);

function roundToThousandth(value) {
  return Math.round(value * 1000) / 1000;
}

// Only decimal numbers and opaque hex colors cross the CSS boundary.
export function boundedNumber(value, min, max, fallback) {
  if (typeof value === 'string' && /^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(value.trim())) {
    value = Number(value);
  }
  if (!Number.isFinite(value)) return fallback;
  return roundToThousandth(Math.min(max, Math.max(min, value)));
}

export function parseHex(value) {
  if (typeof value !== 'string') return null;
  const hex = value.trim();
  if (!/^#[0-9A-Fa-f]{3}(?:[0-9A-Fa-f]{3})?$/.test(hex)) return null;
  return (hex.length === 4 ? hex.replace(/[0-9A-Fa-f]/g, '$&$&') : hex).toUpperCase();
}

export function normalizeStops(stops) {
  const source = Array.isArray(stops) ? stops : [];
  const warnings = [];
  const clean = Array.from(source, (stop, index) => {
    const color = parseHex(stop?.color);
    if (!color) warnings.push(`第 ${index + 1} 个色标颜色无效，已回退为 #000000。`);
    const position = boundedNumber(stop?.position, 0, 100, null);
    if (position === null) warnings.push(`第 ${index + 1} 个色标位置无效，已自动分配。`);
    return {
      color: color ?? '#000000',
      position: position ?? Math.round(index * 100 / Math.max(1, source.length - 1)),
    };
  });
  if (clean.length < 2) {
    warnings.push('渐变至少需要两个色标，已自动补齐。');
    const defaults = GRADIENT_PRESETS[0].stops;
    if (!clean.length || clean[0].position > 50) clean.unshift({ ...defaults[0] });
    if (clean.length < 2) clean.push({ ...defaults[2] });
  }
  // Array.sort is stable: two stops at the same position can form a hard edge.
  clean.sort((a, b) => a.position - b.position);
  return { stops: clean, warnings };
}

export function reverseStops(stops) {
  // Mirror positions rather than reversing the array: tied stops keep their order.
  return normalizeStops(stops).stops
    .map(({ color, position }) => ({ color, position: roundToThousandth(100 - position) }))
    .sort((a, b) => a.position - b.position);
}

export function distributeStopsEvenly(stops) {
  return normalizeStops(stops).stops.map(({ color }, index, ordered) => ({
    color,
    position: roundToThousandth(index * 100 / (ordered.length - 1)),
  }));
}

export function normalizeGradientConfig(config) {
  const type = ['linear', 'radial', 'conic'].includes(config?.type) ? config.type : 'linear';
  const angle = type === 'conic' ? config.startAngle ?? config.angle : config?.angle;
  return {
    type,
    angle: boundedNumber(angle, 0, 360, type === 'conic' ? 0 : 135),
    shape: config?.shape === 'ellipse' ? 'ellipse' : 'circle',
    centerX: boundedNumber(config?.centerX, 0, 100, 50),
    centerY: boundedNumber(config?.centerY, 0, 100, 50),
    stops: normalizeStops(config?.stops ?? GRADIENT_PRESETS[0].stops).stops,
  };
}

export function gradientImage(config) {
  const { type, angle, shape, centerX, centerY, stops } = normalizeGradientConfig(config);
  const colors = stops.map(({ color, position }) => `${color} ${position}%`).join(', ');
  if (type === 'radial') return `radial-gradient(${shape} at ${centerX}% ${centerY}%, ${colors})`;
  if (type === 'conic') return `conic-gradient(from ${angle}deg, ${colors})`;
  return `linear-gradient(${angle}deg, ${colors})`;
}

export function buildGradientCss(config) {
  return `background-image: ${gradientImage(config)};`;
}

export function normalizeGlassConfig(config) {
  return {
    color: parseHex(config?.color) ?? '#FFFFFF',
    opacity: boundedNumber(config?.opacity, 0, 1, 0.24),
    blur: boundedNumber(config?.blur, 0, 100, 18),
    saturation: boundedNumber(config?.saturation, 0, 300, 140),
    borderOpacity: boundedNumber(config?.borderOpacity, 0, 1, 0.5),
    radius: boundedNumber(config?.radius, 0, 100, 24),
    fallback: ['none', 'reduced-motion'].includes(config?.fallback) ? config.fallback : 'opaque',
  };
}

function channels(hex) {
  return [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16));
}

export function glassStyleValues(config) {
  const glass = normalizeGlassConfig(config);
  return {
    background: `rgba(${channels(glass.color).join(', ')}, ${glass.opacity})`,
    filter: `blur(${glass.blur}px) saturate(${glass.saturation}%)`,
    border: `1px solid rgba(255, 255, 255, ${glass.borderOpacity})`,
    radius: `${glass.radius}px`,
    shadow: '0 12px 36px rgba(8, 47, 49, 0.14)',
  };
}

export function buildGlassCss(config) {
  const glass = normalizeGlassConfig(config);
  const values = glassStyleValues(glass);
  let css = `.glass-card {
  background: ${values.background};
  -webkit-backdrop-filter: ${values.filter};
  backdrop-filter: ${values.filter};
  border: ${values.border};
  border-radius: ${values.radius};
  box-shadow: ${values.shadow};
}`;
  if (glass.fallback === 'opaque') {
    css += `

/* 无透明降级：浏览器不支持背景滤镜时使用纯色。 */
@supports not ((-webkit-backdrop-filter: blur(1px)) or (backdrop-filter: blur(1px))) {
  .glass-card { background: ${glass.color}; }
}`;
  } else if (glass.fallback === 'reduced-motion') {
    css += `

@media (prefers-reduced-motion: reduce) {
  .glass-card { transition: none; animation: none; }
}`;
  }
  return css;
}

export function buildTailwindGlassClass(config) {
  const { color, opacity, blur, saturation, radius, borderOpacity } = normalizeGlassConfig(config);
  return [
    `bg-[${color}]/[${opacity}]`,
    `backdrop-blur-[${blur}px]`,
    `backdrop-saturate-[${saturation}%]`,
    `rounded-[${radius}px]`,
    'border',
    `border-white/[${borderOpacity}]`,
  ].join(' ');
}

export function buildCssVariablesSnippet(gradientConfig, glassConfig) {
  const glass = normalizeGlassConfig(glassConfig);
  const values = glassStyleValues(glass);
  return `:root {
  --gradient: ${gradientImage(gradientConfig)};
  --glass-background: ${values.background};
  --glass-blur: ${glass.blur}px;
  --glass-saturation: ${glass.saturation}%;
  --glass-filter: blur(var(--glass-blur)) saturate(var(--glass-saturation));
  --glass-border: ${values.border};
  --glass-radius: ${values.radius};
  --glass-shadow: ${values.shadow};
}`;
}

export function computeStopContrast(hexColor) {
  const [r, g, b] = channels(parseHex(hexColor) ?? '#000000').map(channel => {
    const v = channel / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const white = 1.05 / (luminance + 0.05);
  const black = (luminance + 0.05) / 0.05;
  return { white, black, recommended: white > black ? '#FFFFFF' : '#000000' };
}
