function assertFinitePositiveNumber(value, name) {
  if (typeof value !== 'number') {
    throw new TypeError(`${name} must be a finite positive number`);
  }
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} must be a finite positive number`);
  }
}

export function computeScore(impact, effort) {
  assertFinitePositiveNumber(impact, 'impact');
  assertFinitePositiveNumber(effort, 'effort');
  const score = impact / effort;
  if (!Number.isFinite(score)) {
    throw new RangeError('computed score must be a finite number');
  }
  return score;
}

function deepClone(value, seen) {
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (seen && seen.has(value)) {
    return seen.get(value);
  }
  if (value instanceof Date) {
    return new Date(value.getTime());
  }
  if (value instanceof RegExp) {
    return new RegExp(value.source, value.flags);
  }
  if (Array.isArray(value)) {
    const map = seen || new WeakMap();
    const arr = new Array(value.length);
    map.set(value, arr);
    for (let i = 0; i < value.length; i += 1) {
      if (i in value) {
        const elem = value[i];
        arr[i] = elem !== null && typeof elem === 'object' ? deepClone(elem, map) : elem;
      }
    }
    return arr;
  }
  if (value instanceof Map) {
    const map = seen || new WeakMap();
    const copy = new Map();
    map.set(value, copy);
    for (const [k, v] of value.entries()) {
      copy.set(
        k !== null && typeof k === 'object' ? deepClone(k, map) : k,
        v !== null && typeof v === 'object' ? deepClone(v, map) : v,
      );
    }
    return copy;
  }
  if (value instanceof Set) {
    const map = seen || new WeakMap();
    const copy = new Set();
    map.set(value, copy);
    for (const v of value.values()) {
      copy.add(v !== null && typeof v === 'object' ? deepClone(v, map) : v);
    }
    return copy;
  }

  const copy = {};
  let map = seen;
  if (map) {
    map.set(value, copy);
  }
  const keys = Object.keys(value);
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i];
    const prop = value[key];
    let clonedProp;
    if (prop !== null && typeof prop === 'object') {
      if (!map) {
        map = new WeakMap();
        map.set(value, copy);
      }
      clonedProp = deepClone(prop, map);
    } else {
      clonedProp = prop;
    }
    if (key === '__proto__') {
      Object.defineProperty(copy, key, {
        value: clonedProp,
        enumerable: true,
        writable: true,
        configurable: true,
      });
    } else {
      copy[key] = clonedProp;
    }
  }
  return copy;
}

function cloneItemWithScore(item, score) {
  const cloned = deepClone(item);
  Object.defineProperty(cloned, 'score', {
    value: score,
    enumerable: true,
    writable: true,
    configurable: true,
  });
  return cloned;
}

function compareDequeue(a, b) {
  if (a.score !== b.score) {
    return b.score - a.score;
  }
  return a.seq - b.seq;
}

function compareEvict(a, b) {
  if (a.score !== b.score) {
    return a.score - b.score;
  }
  return a.seq - b.seq;
}

class IndexedHeap {
  #data = [];
  #compare;
  #getIdx;
  #setIdx;

  constructor(compare, getIdx, setIdx) {
    this.#compare = compare;
    this.#getIdx = getIdx;
    this.#setIdx = setIdx;
  }

  peek() {
    return this.#data[0];
  }

  push(node) {
    const idx = this.#data.length;
    this.#data.push(node);
    this.#setIdx(node, idx);
    this.#siftUp(idx);
  }

  pop() {
    if (this.#data.length === 0) {
      return undefined;
    }
    return this.removeAt(0);
  }

  removeAt(idx) {
    const lastIdx = this.#data.length - 1;
    const removed = this.#data[idx];
    const last = this.#data.pop();
    this.#setIdx(removed, -1);

    if (idx < lastIdx) {
      this.#data[idx] = last;
      this.#setIdx(last, idx);
      this.#siftUp(idx);
      this.#siftDown(this.#getIdx(last));
    }

    return removed;
  }

  clear() {
    for (const node of this.#data) {
      this.#setIdx(node, -1);
    }
    this.#data.length = 0;
  }

  #swap(i, j) {
    const a = this.#data[i];
    const b = this.#data[j];
    this.#data[i] = b;
    this.#data[j] = a;
    this.#setIdx(b, i);
    this.#setIdx(a, j);
  }

  #siftUp(idx) {
    let current = idx;
    while (current > 0) {
      const parent = Math.floor((current - 1) / 2);
      if (this.#compare(this.#data[current], this.#data[parent]) < 0) {
        this.#swap(current, parent);
        current = parent;
      } else {
        break;
      }
    }
  }

  #siftDown(idx) {
    const len = this.#data.length;
    let current = idx;
    while (true) {
      const left = current * 2 + 1;
      const right = left + 1;
      let best = current;

      if (left < len && this.#compare(this.#data[left], this.#data[best]) < 0) {
        best = left;
      }
      if (right < len && this.#compare(this.#data[right], this.#data[best]) < 0) {
        best = right;
      }
      if (best === current) {
        break;
      }
      this.#swap(current, best);
      current = best;
    }
  }
}

export class SparkPriorityQueue {
  #capacity;
  #entries = new Map();
  #maxHeap;
  #minHeap;
  #seq = 0;

  constructor(options = {}) {
    if (options === null || typeof options !== 'object' || Array.isArray(options)) {
      throw new TypeError('options must be a plain object');
    }

    const { capacity = 100 } = options;
    if (typeof capacity !== 'number') {
      throw new TypeError('capacity must be a positive integer');
    }
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new RangeError('capacity must be a positive integer');
    }

    this.#capacity = capacity;
    this.#maxHeap = new IndexedHeap(
      compareDequeue,
      (node) => node.maxIdx,
      (node, idx) => {
        node.maxIdx = idx;
      },
    );
    this.#minHeap = new IndexedHeap(
      compareEvict,
      (node) => node.minIdx,
      (node, idx) => {
        node.minIdx = idx;
      },
    );
  }

  get capacity() {
    return this.#capacity;
  }

  get size() {
    return this.#entries.size;
  }

  isEmpty() {
    return this.#entries.size === 0;
  }

  has(id) {
    return this.#entries.has(id);
  }

  enqueue(item) {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      throw new TypeError('item must be a non-null object');
    }

    const { id, impact, effort } = item;
    if (typeof id !== 'string') {
      throw new TypeError('item.id must be a non-empty string');
    }
    if (id.trim().length === 0) {
      throw new RangeError('item.id must be a non-empty string');
    }

    const score = computeScore(impact, effort);

    if (this.#entries.has(id)) {
      return false;
    }

    let evictTarget = null;
    if (this.#entries.size >= this.#capacity) {
      const lowest = this.#minHeap.peek();
      if (score <= lowest.score) {
        return false;
      }
      evictTarget = lowest;
    }

    const clonedItem = cloneItemWithScore(item, score);

    if (evictTarget) {
      this.#minHeap.pop();
      this.#maxHeap.removeAt(evictTarget.maxIdx);
      this.#entries.delete(evictTarget.id);
    }

    const node = {
      id,
      item: clonedItem,
      score,
      seq: this.#seq++,
      maxIdx: -1,
      minIdx: -1,
    };

    this.#entries.set(id, node);
    this.#maxHeap.push(node);
    this.#minHeap.push(node);
    return true;
  }

  dequeue() {
    const top = this.#maxHeap.pop();
    if (!top) {
      return undefined;
    }
    this.#minHeap.removeAt(top.minIdx);
    this.#entries.delete(top.id);
    return top.item;
  }

  peek() {
    const top = this.#maxHeap.peek();
    return top ? deepClone(top.item) : undefined;
  }

  remove(id) {
    const node = this.#entries.get(id);
    if (!node) {
      return false;
    }
    this.#entries.delete(id);
    this.#maxHeap.removeAt(node.maxIdx);
    this.#minHeap.removeAt(node.minIdx);
    return true;
  }

  clear() {
    this.#entries.clear();
    this.#maxHeap.clear();
    this.#minHeap.clear();
    this.#seq = 0;
  }

  toArray() {
    return Array.from(this.#entries.values())
      .sort(compareDequeue)
      .map((node) => deepClone(node.item));
  }
}
