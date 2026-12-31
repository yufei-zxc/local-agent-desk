const HIDDEN_MIN_MS = 15_000
const MAX_TIMER_MS = 2_147_483_647

function checkCallback(name, value) {
  if (typeof value !== 'function') throw new TypeError(`${name} 必须是函数`)
}

function checkMs(name, value, min = 1) {
  if (!Number.isInteger(value) || value < min || value > MAX_TIMER_MS) {
    throw new RangeError(`${name} 必须是 ${min} 到 ${MAX_TIMER_MS} 之间的整数`)
  }
}

function checkBackoff(baseMs, maxMs) {
  checkMs('baseMs', baseMs)
  checkMs('maxMs', maxMs, baseMs)
}

export function computeReconnectDelay(attempt, {
  baseMs = 1000, maxMs = 30_000, jitter = 0.2, hidden = false, random = Math.random,
} = {}) {
  if (!Number.isSafeInteger(attempt) || attempt < 0) {
    throw new RangeError('attempt 必须是非负安全整数')
  }
  checkBackoff(baseMs, maxMs)
  if (!Number.isFinite(jitter) || jitter < 0 || jitter > 1) {
    throw new RangeError('jitter 必须在 0 到 1 之间')
  }
  if (typeof hidden !== 'boolean') throw new TypeError('hidden 必须是布尔值')
  checkCallback('random', random)

  const sample = jitter === 0 ? 0.5 : random()
  if (!Number.isFinite(sample) || sample < 0 || sample > 1) {
    throw new RangeError('random 必须返回 0 到 1 之间的数')
  }
  const limit = hidden ? Math.max(maxMs, HIDDEN_MIN_MS) : maxMs
  const target = hidden ? limit : Math.min(limit, baseMs * 2 ** attempt)
  const delay = Math.round(target * (1 + jitter * (2 * sample - 1)))
  return Math.max(hidden ? HIDDEN_MIN_MS : 1, Math.min(limit, delay))
}

async function invokeSafely(callback, ...args) {
  try {
    await callback?.(...args)
  } catch {
    // 隔离外部回调和清理操作的同步异常与异步拒绝。
  }
}

export function bindDocumentVisibility(client, doc = globalThis.document) {
  if (typeof doc?.addEventListener !== 'function') return () => {}
  checkCallback('client.setHidden', client?.setHidden)

  function sync() {
    if (!client) return
    const hidden = typeof doc.hidden === 'boolean' ? doc.hidden : doc.visibilityState === 'hidden'
    client.setHidden(hidden)
  }

  doc.addEventListener('visibilitychange', sync)
  sync()
  return () => {
    if (!client) return
    // 即使宿主不支持移除监听器，已排队的事件也不能再触达客户端。
    client = null
    doc.removeEventListener?.('visibilitychange', sync)
  }
}

function createTimer() {
  let current = null

  function cancel() {
    if (!current) return
    const { handle } = current
    current = null
    clearTimeout(handle)
  }

  function schedule(delay, callback) {
    cancel()
    // 浏览器可复用数字句柄，用独立对象区分每一次调度。
    const timer = {}
    current = timer
    timer.handle = setTimeout(() => {
      if (current !== timer) return
      current = null
      callback()
    }, delay)
    if (typeof timer.handle?.unref === 'function') timer.handle.unref()
  }

  return { schedule, cancel, get pending() { return current !== null } }
}

function listen(source, handlers) {
  const entries = Object.entries(handlers)
  if (typeof source.addEventListener === 'function') {
    for (const [type, handler] of entries) source.addEventListener(type, handler)
    return () => {
      for (const [type, handler] of entries) source.removeEventListener?.(type, handler)
    }
  }
  for (const [type, handler] of entries) source[`on${type}`] = handler
  return () => {
    for (const [type] of entries) source[`on${type}`] = null
  }
}

export function createAdaptiveStreamClient({
  createSource, onPoll, onEvent, onStateChange,
  baseMs = 1000, maxMs = 30_000, pollIntervalMs = 5000, quietGateMs = 4500,
  now = () => Date.now(),
} = {}) {
  checkCallback('createSource', createSource)
  checkCallback('onPoll', onPoll)
  if (onEvent !== undefined) checkCallback('onEvent', onEvent)
  if (onStateChange !== undefined) checkCallback('onStateChange', onStateChange)
  checkCallback('now', now)
  checkBackoff(baseMs, maxMs)
  checkMs('pollIntervalMs', pollIntervalMs)
  checkMs('quietGateMs', quietGateMs, 0)

  let state = 'idle'
  let hidden = false
  let lastEventId = ''
  let lastEventAt = null
  let lastActivityAt = now()
  if (!Number.isFinite(lastActivityAt)) throw new TypeError('now 必须返回有限时间戳')
  const counts = { attempts: 0, eventsReceived: 0, pollTicks: 0, pollSuppressed: 0, reconnects: 0 }
  let connection = null
  const pollTimer = createTimer()
  const reconnectTimer = createTimer()
  let pendingPoll = null

  function transition(next) {
    const previous = state
    state = next
    invokeSafely(onStateChange, next, previous)
  }

  function stopTimers() {
    pollTimer.cancel()
    reconnectTimer.cancel()
  }

  function cancelPoll() {
    const pending = pendingPoll
    pendingPoll = null
    pending?.abort()
  }

  async function poll() {
    if (state === 'closed') return
    if (pendingPoll || (lastEventAt !== null && now() - lastEventAt < quietGateMs)) {
      counts.pollSuppressed++
      return
    }
    const controller = new AbortController()
    pendingPoll = controller
    counts.pollTicks++
    try {
      const result = onPoll({ signal: controller.signal, lastEventId })
      if (result?.then) await result
      if (!controller.signal.aborted) lastActivityAt = now()
    } catch {
      // 刷新失败时保留原活动时间，下一轮仍可重试。
    } finally {
      if (pendingPoll === controller) pendingPoll = null
    }
  }

  function schedulePoll() {
    const delay = hidden
      ? Math.min(MAX_TIMER_MS, Math.max(HIDDEN_MIN_MS, 3 * pollIntervalMs))
      : pollIntervalMs
    pollTimer.schedule(delay, () => {
      schedulePoll()
      poll()
    })
  }

  function scheduleReconnect() {
    const delay = computeReconnectDelay(counts.attempts - 1, { baseMs, maxMs, hidden })
    reconnectTimer.schedule(delay, retry)
  }

  function retry() {
    if (state === 'closed' || connection) return
    counts.reconnects++
    connect()
  }

  function reconnectNow() {
    if (state === 'polling' && reconnectTimer.pending) {
      // 保留轮询截止时间。没有待执行的重连时，握手已经在进行中。
      reconnectTimer.cancel()
    } else if (state === 'open' && connection) {
      disconnect()
      cancelPoll()
      if (state === 'closed') return
      transition('connecting')
    } else {
      return
    }
    retry()
  }

  function disconnect() {
    const old = connection
    connection = null
    if (!old?.source) return
    invokeSafely(old.detach)
    invokeSafely(() => old.source.close())
  }

  function connect() {
    // 每次握手独有的标记，使上一条连接排队中的回调失效。
    const current = {}
    connection = current
    const active = () => connection === current && state !== 'closed'

    function open() {
      if (!active() || state === 'open') return
      stopTimers()
      counts.attempts = 0
      cancelPoll()
      if (active()) transition('open')
    }

    function message(event) {
      open()
      if (!active()) return
      lastActivityAt = lastEventAt = now()
      if (typeof event.lastEventId === 'string') lastEventId = event.lastEventId
      counts.eventsReceived++
      cancelPoll()
      if (active()) invokeSafely(onEvent, event)
    }

    function error() {
      if (!active()) return
      disconnect()
      if (state === 'closed') return
      counts.attempts++
      scheduleReconnect()
      // 重试失败不能重置轮询时钟，否则快速重试会饿死兜底刷新。
      if (state !== 'polling') {
        schedulePoll()
        transition('polling')
      }
    }

    try {
      const source = createSource({ lastEventId })
      if (!active()) return source.close()
      current.source = source
      current.detach = listen(source, { open, message, error })
    } catch {
      error()
    }
  }

  function setHidden(value) {
    if (state === 'closed') return
    if (typeof value !== 'boolean') throw new TypeError('hidden 必须是布尔值')
    if (hidden === value) return
    hidden = value
    // 中止旧刷新时可能同步触发切页，只调整仍在等待的任务。
    if (pollTimer.pending) schedulePoll()
    if (reconnectTimer.pending) scheduleReconnect()
    if (!hidden && now() - lastActivityAt > quietGateMs) poll()
  }

  function dispose() {
    if (state === 'closed') return
    transition('closed')
    stopTimers()
    cancelPoll()
    disconnect()
  }

  transition('connecting')
  connect()
  return { setHidden, reconnectNow, dispose, stats: () => Object.freeze({ state, ...counts, lastEventId }) }
}
