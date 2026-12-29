const validTime = value => Number.isFinite(value) && value >= 0;
const clampBpm = bpm => Math.max(30, Math.min(260, Number.isFinite(bpm) ? bpm : 120));

export const TEMPO_PRESETS = Object.freeze([
  { id: 'largo', label: '慢板', bpm: 60, scene: '呼吸放松' },
  { id: 'andante', label: '行板', bpm: 84, scene: '慢走热身' },
  { id: 'allegro', label: '快板', bpm: 120, scene: '日常跟拍' },
  { id: 'presto', label: '急板', bpm: 160, scene: '敏捷训练' },
].map(Object.freeze));

export function computeReactionStats(samples) {
  const times = Array.isArray(samples) ? samples.filter(validTime).sort((a, b) => a - b) : [];
  const count = times.length;
  if (!count) {
    return { count, minMs: null, maxMs: null, avgMs: null, medianMs: null, rating: null };
  }

  const mid = Math.floor(count / 2);
  const medianMs = count % 2 ? times[mid] : (times[mid - 1] + times[mid]) / 2;
  const avgMs = times.reduce((sum, ms) => sum + ms, 0) / count;
  const rating = avgMs < 200 ? '闪电' : avgMs < 300 ? '敏捷' : avgMs < 400 ? '稳健' : '放松';
  return { count, minMs: times[0], maxMs: times[count - 1], avgMs, medianMs, rating };
}

export function calculateBpmFromTaps(timestamps) {
  if (!Array.isArray(timestamps)) return null;
  // Only the latest uninterrupted run matters. Twelve taps give eleven intervals.
  let end, start, count = 0;
  for (let i = timestamps.length - 1; i >= 0 && count < 12; i--) {
    const time = timestamps[i];
    if (!validTime(time) || (count && time >= start)) continue;
    if (count && start - time > 3000) break;
    if (!count) end = time;
    start = time;
    count++;
  }
  if (count < 2) return null;
  return clampBpm(Math.round(60000 * (count - 1) / (end - start)));
}

export function bpmToIntervalMs(bpm) {
  return 60000 / clampBpm(bpm);
}

export function evaluateBeatOffset(tapTimeMs, beatTimeMs, intervalMs) {
  const offsetMs = tapTimeMs - beatTimeMs;
  const interval = Number.isFinite(intervalMs) && intervalMs > 0 ? intervalMs : 500;
  const distance = Math.abs(offsetMs);
  let judgment;
  if (distance <= Math.min(30, interval * 0.06)) judgment = 'perfect';
  else if (distance <= Math.min(80, interval * 0.16)) judgment = 'good';
  else judgment = offsetMs < 0 ? 'early' : 'late';
  return { offsetMs, judgment };
}

// Use the same reducer for batch results and live practice, without retaining every tap.
export function recordBeatResult(summary, result) {
  const { offsetMs, judgment } = result ?? {};
  if (!Number.isFinite(offsetMs) || !['perfect', 'good', 'early', 'late'].includes(judgment)) {
    return summary;
  }
  const total = summary.total + 1;
  const perfectCount = summary.perfectCount + (judgment === 'perfect' ? 1 : 0);
  const goodCount = summary.goodCount + (judgment === 'good' ? 1 : 0);
  return {
    total, perfectCount, goodCount,
    accuracyPercent: (perfectCount + goodCount) * 100 / total,
    avgAbsOffsetMs: (summary.avgAbsOffsetMs * summary.total + Math.abs(offsetMs)) / total,
    meanSignedOffsetMs: (summary.meanSignedOffsetMs * summary.total + offsetMs) / total,
  };
}

export function summarizeBeatSession(results) {
  const empty = {
    total: 0, perfectCount: 0, goodCount: 0,
    accuracyPercent: 0, avgAbsOffsetMs: 0, meanSignedOffsetMs: 0,
  };
  return Array.isArray(results) ? results.reduce(recordBeatResult, empty) : empty;
}

export function formatBeatTrend(meanSignedOffsetMs) {
  if (!Number.isFinite(meanSignedOffsetMs)) return '等待跟拍';
  if (Math.abs(meanSignedOffsetMs) <= 15) return '节奏非常稳定';
  return meanSignedOffsetMs < 0 ? '略微偏早，试着放稳呼吸' : '略微偏晚，可提前半拍预判';
}

export function createReactionRound(totalTrials = 5) {
  return {
    totalTrials: Number.isSafeInteger(totalTrials) && totalTrials > 0 ? totalTrials : 5,
    samples: [], falseStart: false, falseStarts: 0, completed: false,
  };
}

export function recordTrialResult(round, elapsedMs, falseStart = false) {
  if (round.completed) return round;
  if (falseStart) return { ...round, falseStart: true, falseStarts: round.falseStarts + 1 };
  if (!validTime(elapsedMs)) return round;
  const samples = [...round.samples, elapsedMs];
  return { ...round, samples, falseStart: false, completed: samples.length === round.totalTrials };
}

function cleanStats(stats) {
  return {
    bestAvgMs: validTime(stats?.bestAvgMs) ? stats.bestAvgMs : null,
    bestSingleMs: validTime(stats?.bestSingleMs) ? stats.bestSingleMs : null,
    bpm: clampBpm(stats?.bpm),
  };
}

export function serializeRhythmStats(stats) {
  return JSON.stringify(cleanStats(stats));
}

export function deserializeRhythmStats(json) {
  try {
    return cleanStats(JSON.parse(json));
  } catch {
    return cleanStats(null);
  }
}
