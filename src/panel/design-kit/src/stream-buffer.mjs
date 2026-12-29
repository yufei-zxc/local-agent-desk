// One outstanding frame for all producers. The scheduler can also be a manual
// frame clock; neither the queue nor its listeners need a browser document.
export class StreamBuffer {
  #requestFrame;
  #cancelFrame;
  #frame = null;
  #pending = new Map();
  #lanes = new Map();
  #direct;
  #listeners = new Set();
  #destroyed = false;

  constructor({
    direct = false,
    requestFrame = callback => globalThis.requestAnimationFrame(callback),
    cancelFrame = handle => globalThis.cancelAnimationFrame(handle),
  } = {}) {
    this.#requestFrame = requestFrame;
    this.#cancelFrame = cancelFrame;
    this.#direct = direct;
  }

  subscribe(listener) {
    if (this.#destroyed) return () => {};
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  // A new generation gets a new signal and sequence space. A late callback
  // holding an old handle can never write into the replacement generation.
  open(agentId, { firstChunkId = 0 } = {}) {
    if (this.#destroyed) throw new Error('StreamBuffer is destroyed');
    if (!Number.isSafeInteger(firstChunkId) || firstChunkId < 0) throw new RangeError('Invalid firstChunkId');
    this.#lanes.get(agentId)?.controller.abort();
    const controller = new AbortController();
    const { signal } = controller;
    const waiting = new Map();
    this.#lanes.set(agentId, { controller, waiting, next: firstChunkId });
    signal.addEventListener('abort', () => {
      waiting.clear();
      this.#pending.delete(agentId);
      if (!this.#pending.size) this.#cancel();
    }, { once: true });
    return {
      signal,
      abort: () => controller.abort(),
      push: (text, chunkId) => !signal.aborted && this.push(agentId, text, chunkId),
    };
  }

  push(agentId, chunk, chunkId) {
    if (this.#destroyed) return false;
    if (typeof agentId !== 'string' || !agentId || typeof chunk !== 'string') {
      throw new TypeError('Expected an agent ID and a text chunk');
    }
    let lane = this.#lanes.get(agentId);
    if (lane?.controller.signal.aborted) return false;
    if (chunkId === undefined) return this.#enqueue(agentId, chunk);
    if (!Number.isSafeInteger(chunkId) || chunkId < 0) return false;
    if (!lane) {
      this.open(agentId);
      lane = this.#lanes.get(agentId);
    }
    if (chunkId < lane.next || lane.waiting.has(chunkId)) return false;
    lane.waiting.set(chunkId, chunk);
    // Numbered empty fragments close a gap but never cause an empty render.
    while (lane.waiting.has(lane.next)) {
      const text = lane.waiting.get(lane.next);
      lane.waiting.delete(lane.next++);
      this.#enqueue(agentId, text);
    }
    return chunk !== '';
  }

  #enqueue(agentId, chunk) {
    if (!chunk) return false;
    if (this.#direct) {
      const batch = [{ agentId, text: chunk, chunkCount: 1 }];
      for (const listener of this.#listeners) listener(batch);
      return true;
    }
    if (!this.#pending.has(agentId)) this.#pending.set(agentId, []);
    this.#pending.get(agentId).push(chunk);
    if (this.#frame === null) {
      const frame = {};
      this.#frame = frame;
      frame.handle = this.#requestFrame(() => {
        if (this.#frame !== frame) return;
        this.#frame = null;
        this.flush();
      });
    }
    return true;
  }

  #cancel() {
    if (this.#frame === null) return;
    const { handle } = this.#frame;
    this.#frame = null;
    this.#cancelFrame(handle);
  }

  flush() {
    this.#cancel();
    if (!this.#pending.size) return [];
    const batch = Array.from(this.#pending, ([agentId, chunks]) => ({
      agentId, text: chunks.join(''), chunkCount: chunks.length,
    }));
    // Reentrant pushes from a subscriber belong to the next frame.
    this.#pending.clear();
    for (const listener of this.#listeners) listener(batch);
    return batch;
  }

  destroy() {
    this.#destroyed = true;
    for (const lane of this.#lanes.values()) lane.controller.abort();
    this.#lanes.clear();
    this.#cancel();
    this.#pending.clear();
    this.#listeners.clear();
  }
}
