const count = value => Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
const clamp = (value, max) => Math.max(0, Math.min(value || 0, max));

// [start, end) includes overscan. A hidden viewport keeps the full spacer height.
export function computeVisibleWindow({
  total, scrollTop, viewportHeight, rowHeight = 44, overscan = 6,
}) {
  if (!Number.isFinite(rowHeight) || rowHeight <= 0) {
    throw new RangeError('rowHeight must be finite and positive');
  }
  total = count(total);
  overscan = count(overscan);
  const height = Math.max(0, viewportHeight || 0);
  const top = clamp(scrollTop, total * rowHeight - height);
  const start = height ? Math.max(0, Math.floor(top / rowHeight) - overscan) : 0;
  const end = height ? Math.min(total, Math.ceil((top + height) / rowHeight) + overscan) : 0;
  return {
    start, end,
    topPad: start * rowHeight,
    bottomPad: (total - end) * rowHeight,
    visibleCount: end - start,
  };
}

function renderText(row, item) {
  row.textContent = String(item ?? '');
}

export function createBoundedListView({
  container, rowHeight = 44, overscan = 6, maxPool = 80, maxItems = 5000,
  followTail = true, renderRow = renderText, onRowClick,
}) {
  const doc = container.ownerDocument;
  const win = doc.defaultView;
  const topPad = doc.createElement('div');
  const bottomPad = doc.createElement('div');
  const mounted = new Map();
  const pool = [];
  const items = [];
  let head = 0;
  let lastStart = -1;
  let lastTotal = 0;
  let tailTarget = 0;
  let lastTop = 0;
  let disposed = false;
  maxPool = count(maxPool);
  maxItems = count(maxItems);

  // The ring owns at most maxItems references, even for a single oversized batch.
  const itemAt = index => items[(head + index) % maxItems];
  function write(batch) {
    for (let i = Math.max(0, batch.length - maxItems); i < batch.length; i++) {
      if (items.length < maxItems) items.push(batch[i]);
      else {
        items[head] = batch[i];
        head = (head + 1) % maxItems;
      }
    }
  }

  function createRow() {
    const row = doc.createElement('div');
    row.style.height = `${rowHeight}px`;
    row.style.boxSizing = 'border-box';
    row.style.overflow = 'hidden';
    return row;
  }

  function paint(force = false) {
    if (disposed) return;
    const { start, end, topPad: above, bottomPad: below } = computeVisibleWindow({
      total: items.length, scrollTop: container.scrollTop,
      viewportHeight: container.clientHeight, rowHeight, overscan,
    });
    if (!force && items.length === lastTotal && start === lastStart && end - start === mounted.size) return;
    lastStart = start;
    lastTotal = items.length;
    topPad.style.height = `${above}px`;
    bottomPad.style.height = `${below}px`;

    // Release first so even a jump across the entire list reuses the same nodes.
    for (const [index, row] of mounted) {
      if (index >= start && index < end) continue;
      mounted.delete(index);
      row.remove();
      row.textContent = '';
      pool.push(row);
    }

    // Reverse insertion keeps overlapping rows in place, in document order.
    let before = bottomPad;
    for (let index = end - 1; index >= start; index--) {
      const current = mounted.get(index);
      const row = current ?? pool.pop() ?? createRow();
      if (!current) {
        row.dataset.index = String(index);
        mounted.set(index, row);
        container.insertBefore(row, before);
      }
      if (!current || force) {
        if (current) row.textContent = '';
        renderRow(row, itemAt(index), index);
      }
      before = row;
    }
    // Only cap idle rows, after the new window has reused all it needs.
    if (pool.length > maxPool) pool.length = maxPool;
  }

  function click(event) {
    let row = event.target;
    while (row && row.parentNode !== container) row = row.parentNode;
    const index = Number(row?.dataset?.index);
    if (row && mounted.get(index) === row) onRowClick?.(itemAt(index), index, event);
  }

  const bottom = () => Math.max(0, items.length * rowHeight - container.clientHeight);
  function move(top, behavior) {
    const reduce = win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (container.scrollTo) container.scrollTo({ top, behavior: reduce ? 'instant' : behavior });
    else container.scrollTop = top;
  }

  // Let an in-flight smooth scroll finish before targeting the latest batch.
  // Upward movement hands control back to the reader immediately.
  function follow() {
    const top = container.scrollTop;
    const end = bottom();
    if ((tailTarget && top < lastTop) || top + 0.5 >= end) {
      tailTarget = 0;
      return;
    }
    lastTop = top;
    if (top + 0.5 < tailTarget) return;
    move(end, 'smooth');
    tailTarget = container.scrollTop + 0.5 < end ? end : 0;
    if (!tailTarget) paint();
  }

  function refresh() {
    paint();
    if (tailTarget) follow();
  }
  const Observer = win?.ResizeObserver ?? globalThis.ResizeObserver;
  const observer = Observer ? new Observer(refresh) : null;
  const oldAnchor = container.style.overflowAnchor;
  paint();
  container.style.overflowAnchor = 'none';
  container.replaceChildren(topPad, bottomPad);
  container.addEventListener('click', click);
  container.addEventListener('scroll', refresh, { passive: true });
  observer?.observe(container);

  return {
    update(nextItems) {
      if (disposed) return;
      tailTarget = 0;
      head = 0;
      items.length = 0;
      write(nextItems);
      paint(true);
    },
    append(newItems) {
      if (disposed || !newItems.length || !maxItems) return;
      const top = container.scrollTop;
      const pinned = followTail && container.clientHeight > 0 &&
        (tailTarget ? top >= lastTop : bottom() - top <= rowHeight);
      const dropped = Math.max(0, items.length + newItems.length - maxItems);
      write(newItems);
      if (!pinned) tailTarget = 0;
      if (dropped && top > 0 && !tailTarget) {
        // Preserve a surviving anchor. Never rewind a pinned reader through a
        // whole replacement batch when the previous viewport has been evicted.
        const anchor = top - dropped * rowHeight;
        if (!pinned || anchor >= 0) move(Math.max(0, anchor), 'instant');
      }
      paint(dropped > 0);
      if (pinned) follow();
    },
    resize: refresh,
    scrollToIndex(index) {
      if (disposed || !items.length) return;
      tailTarget = 0;
      const offset = clamp(Math.floor(index), items.length - 1) * rowHeight;
      move(Math.min(offset, bottom()), 'auto');
      refresh();
    },
    stats() {
      return {
        total: items.length, mountedRows: mounted.size, poolSize: pool.length,
        listeners: disposed ? 0 : 1, // Delegated clicks only.
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      observer?.disconnect();
      container.removeEventListener('scroll', refresh);
      container.removeEventListener('click', click);
      container.replaceChildren();
      container.style.overflowAnchor = oldAnchor;
      mounted.clear();
      pool.length = 0;
      tailTarget = 0;
      items.length = 0;
    },
  };
}
