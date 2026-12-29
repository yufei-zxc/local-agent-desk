/** Styles are kept in a module so consumers can opt into a single style tag. */
export const CSS = `
:root {
  --rfp-page: #f1eee8;
  --rfp-surface: #fffdf9;
  --rfp-surface-raised: #ffffff;
  --rfp-border: #d9d3c8;
  --rfp-border-strong: #bcb3a5;
  --rfp-text: #282723;
  --rfp-muted: #716d65;
  --rfp-subtle: #eeeae2;
  --rfp-emerald: #087f61;
  --rfp-emerald-strong: #05664e;
  --rfp-emerald-soft: #e0f2eb;
  --rfp-focus: #1c9a7a;
  --rfp-shadow: 0 12px 30px rgb(61 52 39 / 9%);
}

:root[data-theme="obsidian"] {
  --rfp-page: #111514;
  --rfp-surface: #171c1b;
  --rfp-surface-raised: #202725;
  --rfp-border: #394542;
  --rfp-border-strong: #52625d;
  --rfp-text: #f1f5f1;
  --rfp-muted: #b3beb8;
  --rfp-subtle: #252e2b;
  --rfp-emerald: #53d8b0;
  --rfp-emerald-strong: #83edc9;
  --rfp-emerald-soft: #173e35;
  --rfp-focus: #74e7c3;
  --rfp-shadow: 0 16px 36px rgb(0 0 0 / 30%);
}

.rfp {
  box-sizing: border-box;
  color: var(--rfp-text);
  background: var(--rfp-page);
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  line-height: 1.45;
  padding: 1.25rem;
}

.rfp *,
.rfp *::before,
.rfp *::after {
  box-sizing: border-box;
}

.rfp__heading {
  margin: 0;
  font-size: 1.2rem;
  letter-spacing: .02em;
}

.rfp__lead {
  color: var(--rfp-muted);
  margin: .35rem 0 1rem;
  font-size: .92rem;
}

.rfp__grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  grid-auto-rows: 1fr;
  gap: .8rem;
}

.rfp__card {
  appearance: none;
  position: relative;
  display: flex;
  min-width: 0;
  min-height: 9.5rem;
  flex-direction: column;
  align-items: flex-start;
  border: 1px solid var(--rfp-border);
  border-radius: .85rem;
  padding: 1rem;
  color: var(--rfp-text);
  background: var(--rfp-surface-raised);
  box-shadow: 0 2px 0 rgb(0 0 0 / 3%);
  cursor: pointer;
  font: inherit;
  text-align: left;
  transition: transform .18s ease, opacity .18s ease;
}

.rfp__card:hover {
  transform: translateY(-2px);
}

.rfp__card:focus-visible,
.rfp__preset:focus-visible,
.rfp__cli-button:focus-visible {
  outline: 3px solid var(--rfp-focus);
  outline-offset: 2px;
}

.rfp__card.is-selected {
  border: 2px solid var(--rfp-emerald);
  padding: calc(1rem - 1px);
  background: var(--rfp-emerald-soft);
  box-shadow: var(--rfp-shadow);
}

.rfp__name {
  max-width: 62%;
  overflow: hidden;
  padding-right: 0;
  font-size: 1.05rem;
  font-weight: 700;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rfp__badge {
  position: absolute;
  top: .8rem;
  right: 2.2rem;
  max-width: 45%;
  overflow: hidden;
  border-radius: 999px;
  padding: .2rem .5rem;
  color: var(--rfp-muted);
  background: var(--rfp-subtle);
  font-size: .72rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rfp__marker {
  position: absolute;
  top: .55rem;
  right: .55rem;
  display: grid;
  width: 1.35rem;
  height: 1.35rem;
  place-items: center;
  border-radius: 50%;
  color: #fff;
  background: var(--rfp-emerald-strong);
  font-size: .82rem;
  font-weight: 800;
  opacity: 0;
  transform: scale(.7);
}

.rfp__card.is-selected .rfp__marker {
  opacity: 1;
  transform: scale(1);
}

.rfp__summary {
  width: 100%;
  margin-top: 1.15rem;
  overflow: hidden;
  color: var(--rfp-muted);
  font-size: .86rem;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.rfp__players {
  margin-top: auto;
  padding-top: .85rem;
  color: var(--rfp-emerald-strong);
  font-size: .82rem;
  font-weight: 650;
}

.rfp__detail {
  margin-top: 1rem;
  border-radius: .75rem;
  padding: .85rem 1rem;
  background: var(--rfp-surface);
}

.rfp__detail-title {
  margin: 0 0 .2rem;
  font-size: .9rem;
  font-weight: 700;
}

.rfp__detail-text {
  margin: 0;
  color: var(--rfp-muted);
  font-size: .9rem;
}

.rfp__presets {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: .5rem;
  margin-top: 1rem;
}

.rfp__presets-label {
  color: var(--rfp-muted);
  font-size: .82rem;
}

.rfp__preset,
.rfp__cli-button {
  border: 1px solid var(--rfp-border);
  border-radius: 999px;
  padding: .4rem .7rem;
  color: var(--rfp-text);
  background: var(--rfp-surface);
  cursor: pointer;
  font: inherit;
  font-size: .82rem;
}

.rfp__preset:hover,
.rfp__cli-button:hover {
  border-color: var(--rfp-border-strong);
  transform: translateY(-1px);
}

.rfp__cli {
  display: flex;
  min-width: 0;
  align-items: center;
  gap: .65rem;
  margin-top: .9rem;
  border-top: 1px solid var(--rfp-border);
  padding-top: .8rem;
}

.rfp__cli-label {
  color: var(--rfp-muted);
  font-size: .8rem;
}

.rfp__cli-items {
  display: flex;
  min-width: 0;
  flex-wrap: wrap;
  gap: .45rem;
}

@media (max-width: 559px) {
  .rfp__grid {
    grid-template-columns: 1fr;
  }
}

@media (prefers-reduced-motion: reduce) {
  .rfp__card,
  .rfp__marker,
  .rfp__preset,
  .rfp__cli-button {
    transition: none;
  }

  .rfp__card:hover,
  .rfp__preset:hover,
  .rfp__cli-button:hover {
    transform: none;
  }
}
`;

/** Add the shared style tag once to the supplied document. */
export function injectFormatPickerStyles(doc) {
  if (!doc || typeof doc.createElement !== 'function') {
    throw new TypeError('injectFormatPickerStyles requires a document-like object');
  }

  let existing = null;
  if (typeof doc.querySelector === 'function') {
    existing = doc.querySelector('style[data-room-format-picker]');
  }
  if (existing) {
    return existing;
  }

  const style = doc.createElement('style');
  style.setAttribute('data-room-format-picker', '');
  style.textContent = CSS;
  const parent = doc.head || doc.documentElement || doc.body;
  if (!parent || typeof parent.appendChild !== 'function') {
    throw new TypeError('The document-like object has no style parent');
  }
  parent.appendChild(style);
  return style;
}
