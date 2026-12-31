import { isDeepStrictEqual } from 'node:util';

// 历史只跟随状态对象存活，不随补丁序列化，也不暴露给调用方修改。
const histories = new WeakMap();
const orderedLists = new WeakSet();

function asList(events) {
  return Array.isArray(events) ? events : [];
}

function seqOf(event) {
  const seq = event?.seq;
  return Number.isSafeInteger(seq) ? seq : null;
}

function limitOr(value, fallback) {
  return Number.isSafeInteger(value) && value >= 0 ? value : fallback;
}

export function computeTimelineSignature(events, roomId = '') {
  const list = asList(events);
  const tail = list.at(-1);
  const content = tail?.content ?? tail?.text ?? tail?.message;
  // 只编码固定数量的标量，避免字段分隔符冲突，也不读取正文内容。
  return JSON.stringify([
    String(roomId), list.length, seqOf(list[0]), seqOf(tail),
    typeof tail?.type === 'string' ? tail.type : '',
    typeof content === 'string' ? content.length : 0,
  ]);
}

function consecutive(list, start = 0, lastSeq = null) {
  for (let i = start; i < list.length; i++) {
    const seq = seqOf(list[i]);
    if (seq === null || (lastSeq !== null && seq !== lastSeq + 1)) return false;
    lastSeq = seq;
  }
  return true;
}

function isRecord(value) {
  return value != null && Object.getPrototypeOf(value) === Object.prototype;
}

// 冻结不会固定 getter 的返回值；数组下标和事件字段都必须是数据属性。
function isFixedList(list) {
  if (!Object.isFrozen(list)) return false;
  for (let i = 0; i < list.length; i++) {
    const event = Object.getOwnPropertyDescriptor(list, i)?.value;
    if (!isRecord(event) || !Object.isFrozen(event)) return false;
    for (const key of Object.getOwnPropertyNames(event)) {
      const field = Object.getOwnPropertyDescriptor(event, key);
      if (!Object.hasOwn(field, 'value') ||
          (field.value !== null && typeof field.value === 'object')) return false;
    }
  }
  return true;
}

function saveState(list, roomId, signature, prefix, added) {
  const state = Object.freeze({
    roomId, signature, length: list.length,
    firstSeq: seqOf(list[0]), lastSeq: seqOf(list.at(-1)),
  });
  const continuous = prefix !== undefined || consecutive(list);
  let snapshot;
  if (isFixedList(list)) {
    snapshot = list;
    if (continuous) orderedLists.add(list);
  } else if (prefix !== undefined) {
    // 复用已校验的历史对象，只深拷贝本次新增的记录。
    snapshot = prefix.concat(structuredClone(added));
  } else {
    snapshot = structuredClone(list);
  }
  histories.set(state, { snapshot, continuous });
  return state;
}

function sameEvent(saved, current) {
  if (Object.is(saved, current)) return true;
  if (!isRecord(saved) || !isRecord(current)) return isDeepStrictEqual(saved, current);

  // 扁平事件只比较字段名和标量值，嵌套数据交给深比较。
  const keys = Object.keys(saved);
  if (keys.length !== Object.keys(current).length) return false;
  for (const key of keys) {
    if (!Object.hasOwn(current, key)) return false;
    const a = saved[key];
    const b = current[key];
    if (!Object.is(a, b) && !isDeepStrictEqual(a, b)) return false;
  }
  return true;
}

function matchesPrefix(snapshot, list) {
  if (snapshot === list) return true;
  for (let i = 0; i < snapshot.length; i++) {
    if (!sameEvent(snapshot[i], list[i])) return false;
  }
  return true;
}

export function planTimelinePatch(prevState, nextEvents, roomId = '') {
  const list = asList(nextEvents);
  const signature = computeTimelineSignature(list, roomId);
  const previous = histories.get(prevState);
  if (previous && prevState.roomId === roomId) {
    const { snapshot, continuous } = previous;
    const startIndex = snapshot.length;
    // 首尾签名相同也可能存在等长改写或中间事件被替换。
    if (signature === prevState.signature && matchesPrefix(snapshot, list)) {
      return { action: 'noop', nextState: prevState };
    }
    if (list.length > startIndex && continuous &&
        consecutive(list, startIndex, prevState.lastSeq) && matchesPrefix(snapshot, list)) {
      const added = list.slice(startIndex);
      const nextState = saveState(list, roomId, signature, snapshot, added);
      return { action: 'append', startIndex, added, nextState };
    }
  }
  const nextState = saveState(list, roomId, signature);
  return { action: 'replace', items: list.slice(), nextState };
}

// 直接复制拼接结果的尾部，避免先分配完整的长列表再裁剪。
function joinLatest(base, added, limit) {
  if (added.length >= limit) return added.slice(added.length - limit);
  const items = base.slice(Math.max(0, base.length + added.length - limit));
  for (const event of added) items.push(event);
  return items;
}

export function applyTimelinePatch(currentList, patch, { maxItems = 5000 } = {}) {
  const base = patch?.action === 'replace' ? asList(patch.items) : asList(currentList);
  const added = patch?.action === 'append' ? asList(patch.added) : [];
  const items = joinLatest(base, added, limitOr(maxItems, 5000));
  return { items, trimmed: base.length + added.length - items.length };
}

function windowResult(items, truncated, cursor) {
  return { items, truncated, nextAfterSeq: items.at(-1)?.seq ?? cursor };
}

function unorderedWindow(list, cursor, limit) {
  const sorted = list.filter(item => {
    const seq = seqOf(item);
    return seq !== null && seq > cursor;
  }).sort((a, b) => a.seq - b.seq);
  const start = Math.max(0, sorted.length - limit);
  return windowResult(sorted.slice(start), start > 0, cursor);
}

export function sliceEventsAfterSeq(events, afterSeq = 0, { maxItems = 200 } = {}) {
  const list = asList(events);
  const cursor = Number.isSafeInteger(afterSeq) ? afterSeq : 0;
  const limit = limitOr(maxItems, 200);
  const knownOrder = orderedLists.has(list);
  const items = [];
  let truncated = false;
  let lastSeq = Infinity;

  // 可变输入仍须检查较早的记录，游标之前可能藏有乱序的新事件。
  for (let i = list.length - 1; i >= 0; i--) {
    const event = list[i];
    const seq = seqOf(event);
    if (seq === null) continue;
    if (seq > lastSeq) return unorderedWindow(list, cursor, limit);
    lastSeq = seq;
    if (seq <= cursor) {
      if (knownOrder) break;
    } else if (items.length < limit) {
      items.push(event);
    } else {
      truncated = true;
      if (knownOrder) break;
    }
  }
  if (!knownOrder && isFixedList(list)) orderedLists.add(list);
  return windowResult(items.reverse(), truncated, cursor);
}

export function buildRoomDeltaResponse(events, {
  roomId = '', afterSeq = 0, maxItems = 200, clientSig = '',
} = {}) {
  const list = asList(events);
  const sig = computeTimelineSignature(list, roomId);
  const total = list.length;
  if (clientSig === sig) return { mode: 'noop', sig, total };

  if (Number.isSafeInteger(afterSeq) && afterSeq > 0) {
    const delta = sliceEventsAfterSeq(list, afterSeq, { maxItems });
    return { mode: 'delta', sig, total, afterSeq, ...delta };
  }

  // 全量快照保留输入顺序和无序号事件，游标取窗口中最大的有效序号。
  const start = Math.max(0, total - limitOr(maxItems, 200));
  const items = list.slice(start);
  let nextAfterSeq = 0;
  for (const item of items) nextAfterSeq = Math.max(nextAfterSeq, seqOf(item) ?? 0);
  return { mode: 'full', sig, total, nextAfterSeq, truncated: start > 0, items };
}

function strictlyIncreasing(list, previous = -Infinity) {
  for (const event of list) {
    const seq = seqOf(event);
    if (seq === null || seq <= previous) return false;
    previous = seq;
  }
  return true;
}

export function mergeUniqueEvents(baseEvents, incomingEvents, { maxItems = 5000 } = {}) {
  const base = asList(baseEvents);
  const incoming = asList(incomingEvents);
  const limit = limitOr(maxItems, 5000);
  if (limit === 0) return [];

  // 常规轮询只收到更晚的记录，无需创建索引或排序。
  if (strictlyIncreasing(base) && strictlyIncreasing(incoming, seqOf(base.at(-1)) ?? -Infinity)) {
    return joinLatest(base, incoming, limit);
  }

  const bySeq = new Map();
  const unnumbered = [];
  for (const list of [base, incoming]) {
    for (const event of list) {
      const seq = seqOf(event);
      if (seq === null) unnumbered.push(event);
      else bySeq.set(seq, event);
    }
  }
  const numbered = [...bySeq.values()].sort((a, b) => a.seq - b.seq);
  return joinLatest(numbered, unnumbered, limit);
}

export function createRoomDeltaTracker({ maxRooms = 64 } = {}) {
  const capacity = limitOr(maxRooms, 64);
  const rooms = new Map();
  const counts = { noopCount: 0, appendCount: 0, replaceCount: 0, evictions: 0 };

  function touch(roomId, state) {
    rooms.delete(roomId);
    rooms.set(roomId, state);
  }

  return {
    update(roomId, events) {
      const patch = planTimelinePatch(rooms.get(roomId), events, roomId);
      touch(roomId, patch.nextState);
      counts[`${patch.action}Count`]++;
      if (rooms.size > capacity) {
        rooms.delete(rooms.keys().next().value);
        counts.evictions++;
      }
      return patch;
    },
    get(roomId) {
      const state = rooms.get(roomId);
      if (state) touch(roomId, state);
      return state;
    },
    delete(roomId) {
      return rooms.delete(roomId);
    },
    stats() {
      return { trackedRooms: rooms.size, ...counts };
    },
  };
}
