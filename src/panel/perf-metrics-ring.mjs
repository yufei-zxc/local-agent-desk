function isDuration(value) {
  return Number.isFinite(value) && value >= 0;
}

export function computePercentiles(samples, percentiles = [50, 95, 99]) {
  if (!Array.isArray(samples) || !Array.isArray(percentiles)) {
    throw new TypeError('samples and percentiles must be arrays');
  }
  for (const p of percentiles) {
    if (!Number.isFinite(p) || p < 0 || p > 100) {
      throw new RangeError('Percentiles must be finite numbers in [0, 100]');
    }
  }
  for (const sample of samples) {
    if (!isDuration(sample)) {
      throw new RangeError('Samples must be finite non-negative numbers');
    }
  }

  const sorted = samples.toSorted((a, b) => a - b);
  const result = {};
  for (const p of percentiles) {
    const key = `p${p}`;
    if (sorted.length === 0) {
      result[key] = null;
      continue;
    }
    const index = (sorted.length - 1) * p / 100;
    const lower = Math.floor(index);
    const upper = Math.ceil(index);
    result[key] = sorted[lower] + (sorted[upper] - sorted[lower]) * (index - lower);
  }
  return result;
}

function checkInteger(value, name, minimum) {
  if (!Number.isSafeInteger(value) || value < minimum) {
    throw new RangeError(`${name} must be an integer >= ${minimum}`);
  }
}

function byDescendingP95(a, b) {
  return b.p95 - a.p95;
}

function routeSnapshot(route) {
  const { routeKey, ring, count, errorCount, slowCount, minMs, maxMs, totalMs } = route;
  const sampleCount = Math.min(count, ring.length);
  // 写满后，下一个写入位置就是当前最早的样本。
  const start = count < ring.length ? 0 : count % ring.length;
  const samples = new Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    samples[i] = ring[(start + i) % ring.length];
  }

  return Object.freeze({
    routeKey,
    count,
    errorCount,
    slowCount,
    minMs,
    maxMs,
    totalMs,
    avgMs: totalMs / count,
    errorRate: errorCount / count,
    slowRate: slowCount / count,
    sampleCount,
    samples: Object.freeze(samples),
    ...computePercentiles(samples),
  });
}

export function createPerfMetricsCollector({
  maxSamplesPerRoute = 256,
  maxRoutes = 128,
  slowThresholdMs = 500,
} = {}) {
  checkInteger(maxSamplesPerRoute, 'maxSamplesPerRoute', 1);
  checkInteger(maxRoutes, 'maxRoutes', 1);
  if (!isDuration(slowThresholdMs)) {
    throw new RangeError('slowThresholdMs must be a finite non-negative number');
  }

  // Map 从最久未访问到最近访问排列，批量查询直接遍历，不改变次序。
  const routes = new Map();

  function touch(routeKey) {
    const route = routes.get(routeKey);
    if (route) {
      routes.delete(routeKey);
      routes.set(routeKey, route);
    }
    return route;
  }

  function addRoute(routeKey) {
    let ring;
    if (routes.size === maxRoutes) {
      const oldest = routes.values().next().value;
      routes.delete(oldest.routeKey);
      // 复用淘汰路由的内存，新路由只读取自己写过的槽位。
      ring = oldest.ring;
    } else {
      ring = new Float64Array(maxSamplesPerRoute);
    }
    const route = {
      routeKey, ring, count: 0, errorCount: 0, slowCount: 0,
      minMs: Infinity, maxMs: 0, totalMs: 0,
    };
    routes.set(routeKey, route);
    return route;
  }

  function record(routeKey, durationMs, { status = 200, ok = true } = {}) {
    if (typeof routeKey !== 'string' || routeKey.length === 0) {
      throw new TypeError('routeKey must be a non-empty string');
    }
    if (!isDuration(durationMs)) return false;

    const isError = status >= 400 || ok === false;
    const route = touch(routeKey) ?? addRoute(routeKey);
    route.ring[route.count % maxSamplesPerRoute] = durationMs;
    route.count++;
    if (isError) route.errorCount++;
    if (durationMs >= slowThresholdMs) route.slowCount++;
    route.minMs = Math.min(route.minMs, durationMs);
    route.maxMs = Math.max(route.maxMs, durationMs);
    route.totalMs += durationMs;
    return true;
  }

  function getRoute(routeKey) {
    const route = touch(routeKey);
    return route ? routeSnapshot(route) : null;
  }

  function getSlowRoutes({ limit = 10, minSamples = 1 } = {}) {
    checkInteger(limit, 'limit', 0);
    checkInteger(minSamples, 'minSamples', 0);
    const ranked = [];
    if (limit > 0 && minSamples <= maxSamplesPerRoute) {
      for (const route of routes.values()) {
        if (route.count >= minSamples) ranked.push(routeSnapshot(route));
      }
      ranked.sort(byDescendingP95);
    }
    return Object.freeze(ranked.slice(0, limit));
  }

  function snapshot() {
    const byKey = Object.create(null);
    let totalCount = 0;
    let errorCount = 0;
    let slowCount = 0;
    for (const route of routes.values()) {
      byKey[route.routeKey] = routeSnapshot(route);
      totalCount += route.count;
      errorCount += route.errorCount;
      slowCount += route.slowCount;
    }
    return Object.freeze({
      routeCount: routes.size,
      totalCount,
      errorCount,
      slowCount,
      routes: Object.freeze(byKey),
    });
  }

  function reset(routeKey) {
    if (arguments.length === 0) routes.clear();
    else routes.delete(routeKey);
  }

  return { record, getRoute, getSlowRoutes, snapshot, reset };
}

export async function measureAsync(collector, routeKey, fn, { clock = () => performance.now() } = {}) {
  let start;
  try {
    start = clock();
  } catch {
    return fn();
  }

  let ok = false;
  try {
    const result = await fn();
    ok = true;
    return result;
  } finally {
    // 计时或写入失败时，仍然保留业务函数的返回值或原始异常。
    try {
      const end = clock();
      if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
        collector.record(routeKey, end - start, { status: ok ? 200 : 500, ok });
      }
    } catch {
      // 监控失败不改变请求结果。
    }
  }
}

export function detectLatencyRegressions(baselineMap, currentSnapshot, {
  ratioThreshold = 2,
  minDeltaMs = 50,
  minSamples = 5,
} = {}) {
  if (!Number.isFinite(ratioThreshold) || ratioThreshold < 1) {
    throw new RangeError('ratioThreshold must be a finite number >= 1');
  }
  if (!isDuration(minDeltaMs)) {
    throw new RangeError('minDeltaMs must be a finite non-negative number');
  }
  checkInteger(minSamples, 'minSamples', 0);

  const alerts = [];
  if (baselineMap == null) return Object.freeze(alerts);
  for (const [routeKey, current] of Object.entries(currentSnapshot.routes)) {
    const currentP95 = current.p95;
    if (!isDuration(currentP95) || (current.sampleCount ?? current.count) < minSamples) continue;

    let baseline;
    if (baselineMap instanceof Map) {
      baseline = baselineMap.get(routeKey);
    } else if (Object.hasOwn(baselineMap, routeKey)) {
      baseline = baselineMap[routeKey];
    }
    // 数值基线只提供 P95；传入旧快照的 routes 时也检查基线窗口。
    const baselineP95 = typeof baseline === 'number' ? baseline : baseline?.p95;
    if (!Number.isFinite(baselineP95) || baselineP95 <= 0) continue;
    const baselineCount = baseline.sampleCount ?? baseline.count;
    if (baselineCount !== undefined && baselineCount < minSamples) continue;

    const ratio = currentP95 / baselineP95;
    const deltaMs = currentP95 - baselineP95;
    if (deltaMs > 0 && ratio >= ratioThreshold && deltaMs >= minDeltaMs) {
      alerts.push(Object.freeze({ routeKey, baselineP95, currentP95, ratio, deltaMs }));
    }
  }
  alerts.sort((a, b) => b.ratio - a.ratio || b.deltaMs - a.deltaMs);
  return Object.freeze(alerts);
}

function escapeTableCell(text) {
  return text
    .replace(/[\r\n\t\u2028\u2029]+/g, ' ')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replace(/[\\|`*_~[\]]/g, '\\$&');
}

export function formatMetricsMarkdown(snapshot, { topN = 10 } = {}) {
  checkInteger(topN, 'topN', 0);
  const routes = Object.values(snapshot.routes);
  if (routes.length === 0) return '## 性能摘要\n\n暂无数据。';

  const lines = [
    '## 性能摘要',
    '',
    `共 ${routes.length} 条路由，${snapshot.totalCount} 次请求，${snapshot.errorCount} 次错误，${snapshot.slowCount} 次慢请求。`,
    '',
    '| 路由 | 请求数 | 错误率 | P50 (ms) | P95 (ms) | P99 (ms) |',
    '| :--- | ---: | ---: | ---: | ---: | ---: |',
  ];
  for (const route of routes.sort(byDescendingP95).slice(0, topN)) {
    const { routeKey, count, errorRate, p50, p95, p99 } = route;
    lines.push(`| ${escapeTableCell(routeKey)} | ${count} | ${(errorRate * 100).toFixed(2)}% | ${p50.toFixed(2)} | ${p95.toFixed(2)} | ${p99.toFixed(2)} |`);
  }
  return lines.join('\n');
}
