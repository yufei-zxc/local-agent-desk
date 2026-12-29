export const SOUND_CHANNELS = Object.freeze([
  { id: 'rain', label: '细雨', description: '雨滴轻落窗沿', defaultGain: 0.55, filterType: 'lowpass', baseFreq: 3200 },
  { id: 'ocean', label: '潮汐', description: '海浪缓缓起伏', defaultGain: 0.15, filterType: 'lowpass', baseFreq: 900 },
  { id: 'breeze', label: '林风', description: '微风穿过树梢', defaultGain: 0.3, filterType: 'bandpass', baseFreq: 1250 },
  { id: 'brown', label: '暖褐噪', description: '低沉温暖的底噪', defaultGain: 0.45, filterType: 'lowpass', baseFreq: 480 },
  { id: 'chime', label: '柔风铃', description: '清透悠长的余音', defaultGain: 0.1, filterType: 'lowpass', baseFreq: 3600 },
].map(Object.freeze));

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const gain = (value, fallback) => Number.isFinite(value) ? clamp(value, 0, 1) : fallback;

export function normalizeMix(mix) {
  return Object.fromEntries(SOUND_CHANNELS.map(({ id, defaultGain }) =>
    [id, gain(mix?.[id], defaultGain)]));
}

function preset(id, label, mix) {
  return Object.freeze({ id, label, mix: Object.freeze(normalizeMix(mix)) });
}

export const AMBIENT_PRESETS = Object.freeze([
  preset('coding', '深夜编程'),
  preset('reading', '雨窗阅读', { rain: 0.8, ocean: 0, breeze: 0.25, brown: 0.2, chime: 0.12 }),
  preset('nap', '午后小憩', { rain: 0.1, ocean: 0.25, breeze: 0.5, brown: 0.35, chime: 0.18 }),
  preset('ocean', '深海静谧', { rain: 0, ocean: 0.85, breeze: 0.2, brown: 0.3, chime: 0 }),
]);

export const TIMER_MINUTES = Object.freeze([0, 15, 30, 60]);
export const FADE_SECONDS = 30;

export function computeFadeGain(remainingSec, totalSec, fadeWindowSec = FADE_SECONDS) {
  if (!Number.isFinite(remainingSec) || remainingSec <= 0 ||
      !Number.isFinite(totalSec) || totalSec <= 0) return 0;
  if (!Number.isFinite(fadeWindowSec) || fadeWindowSec <= 0) return 1;
  const x = gain(remainingSec / Math.min(totalSec, fadeWindowSec), 1);
  // Smoothstep: both ends have zero slope, including for very short timers.
  return x * x * (3 - 2 * x);
}

export function generateNoiseBufferSamples(kind, length, rng = Math.random) {
  if (!['white', 'pink', 'brown'].includes(kind)) throw new RangeError('未知噪声类型');
  if (!Number.isSafeInteger(length) || length < 0) throw new RangeError('采样长度必须是非负整数');
  const samples = new Float32Array(length);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  let brown = 0;
  for (let i = 0; i < length; i++) {
    const white = 2 * gain(rng(), 0.5) - 1;
    let sample = white;
    if (kind === 'pink') {
      // Paul Kellet's seven-state approximation to a -3 dB/octave spectrum.
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      sample = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
    } else if (kind === 'brown') {
      // A leaky integrator prevents a random walk into a permanent DC offset.
      brown = (brown + 0.02 * white) / 1.02;
      sample = 3.5 * brown;
    }
    samples[i] = clamp(sample, -1, 1);
  }
  return samples;
}

function preferences(prefs) {
  return {
    mix: normalizeMix(prefs?.mix),
    masterVolume: gain(prefs?.masterVolume, 0.6),
    timerMinutes: TIMER_MINUTES.includes(prefs?.timerMinutes) ? prefs.timerMinutes : 0,
  };
}

export function serializeAmbientPrefs(prefs) {
  return JSON.stringify(preferences(prefs));
}

export function deserializeAmbientPrefs(json) {
  try {
    return preferences(typeof json === 'string' ? JSON.parse(json) : json);
  } catch {
    return preferences();
  }
}

export const MAX_CUSTOM_SCENES = 6;
export const SCENE_NAME_LIMIT = 24;
const channelIds = SOUND_CHANNELS.map(channel => channel.id);

export function cleanSceneName(value) {
  if (typeof value !== 'string') throw new TypeError('配方名称必须是文字');
  const text = value.replace(/[\p{Cc}\p{Bidi_Control}\u200B\u2028\u2029\uFEFF]/gu, '').trim();
  const name = Array.from(text).slice(0, SCENE_NAME_LIMIT).join('').trim();
  if (!name) throw new TypeError('请输入配方名称');
  return name;
}

// Exact own data fields only. No inherited values, accessors, extra keys (including
// __proto__, constructor and prototype) or user-defined serialization hooks.
function checkFields(record, keys) {
  if (!record || typeof record !== 'object' ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(record)) ||
      Reflect.ownKeys(record).length !== keys.length ||
      !keys.every(key => Object.hasOwn(Object.getOwnPropertyDescriptor(record, key) ?? {}, 'value'))) {
    throw new TypeError('配方字段不完整或含有未知字段');
  }
}

function sceneGain(value) {
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new RangeError('配方音量必须是 0 到 1 的有限数值');
  }
  return value;
}

function checkedScenes(scenes) {
  if (!Array.isArray(scenes) || Object.getPrototypeOf(scenes) !== Array.prototype) {
    throw new TypeError('配方必须是数组');
  }
  if (scenes.length > MAX_CUSTOM_SCENES) throw new RangeError(`最多保存 ${MAX_CUSTOM_SCENES} 个配方`);
  if (Reflect.ownKeys(scenes).length !== scenes.length + 1) throw new TypeError('配方列表格式无效');
  return Array.from({ length: scenes.length }, (_, i) => {
    const scene = Object.getOwnPropertyDescriptor(scenes, i)?.value;
    checkFields(scene, ['name', 'mix', 'masterVolume']);
    checkFields(scene.mix, channelIds);
    return {
      name: cleanSceneName(scene.name),
      mix: Object.fromEntries(channelIds.map(id => [id, sceneGain(scene.mix[id])])),
      masterVolume: sceneGain(scene.masterVolume),
    };
  });
}

export function serializeCustomScenes(scenes) {
  return JSON.stringify(checkedScenes(scenes));
}

// Unlike preferences, a bad import must be distinguishable from an empty library.
export function deserializeCustomScenes(json) {
  if (typeof json !== 'string' || json.length > 16384) throw new TypeError('配方 JSON 无效或过长');
  return checkedScenes(JSON.parse(json));
}
