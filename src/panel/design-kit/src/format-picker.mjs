import {
  DEFAULT_FORMATS,
  DEFAULT_PRESETS,
  formatPlayerRange,
  normalizeFormats,
} from './format-catalog.mjs';
import { injectFormatPickerStyles } from './format-picker-styles.mjs';

const COMPONENT_CLASS = 'rfp';
const mountedRoots = new WeakMap();

function makeElement(doc, tag, className, text) {
  const element = doc.createElement(tag);
  if (className) {
    element.className = className;
  }
  if (text !== undefined) {
    element.textContent = text;
  }
  return element;
}

function setAttribute(element, name, value) {
  element.setAttribute(name, String(value));
}

function getDocument(root) {
  if (root && root.ownerDocument) {
    return root.ownerDocument;
  }
  if (typeof document !== 'undefined') {
    return document;
  }
  return null;
}

function presetLabel(preset) {
  if (typeof preset.label === 'string' && preset.label.trim()) {
    return preset.label.trim();
  }
  if (typeof preset.name === 'string' && preset.name.trim()) {
    return preset.name.trim();
  }
  return preset.id;
}

/**
 * Mount the room-format picker into a DOM element.
 *
 * The component only accepts normalized, web-runnable formats as radio cards;
 * CLI formats are rendered as lightweight action buttons below the grid.
 */
export function mountFormatPicker(root, options = {}) {
  if (!root || typeof root.appendChild !== 'function' || typeof root.ownerDocument === 'undefined') {
    throw new TypeError('mountFormatPicker requires a DOM element root');
  }

  const doc = getDocument(root);
  if (!doc || typeof doc.createElement !== 'function') {
    throw new TypeError('mountFormatPicker requires a document-like ownerDocument');
  }

  const previousMount = mountedRoots.get(root);
  if (previousMount) {
    previousMount.dispose();
  }
  injectFormatPickerStyles(doc);

  const normalized = normalizeFormats(
    Object.prototype.hasOwnProperty.call(options, 'formats') ? options.formats : DEFAULT_FORMATS,
  );
  const presets = Array.isArray(options.presets) ? options.presets : DEFAULT_PRESETS;
  const onChange = typeof options.onChange === 'function' ? options.onChange : null;
  const onCliClick = typeof options.onCliClick === 'function' ? options.onCliClick : null;
  const showPresets = options.showPresets !== false;
  const webFormats = normalized.webFormats;
  const cliFormats = normalized.cliFormats;
  const cards = [];
  const cardById = new Map();
  const cleanups = [];
  let disposed = false;

  const requestedValue = typeof options.value === 'string' ? options.value : null;
  const defaultFormat = webFormats.find((format) => format.defaultSelected) || webFormats[0] || null;
  let selectedFormat = webFormats.find((format) => format.id === requestedValue) || defaultFormat;

  const addListener = (element, eventName, listener) => {
    element.addEventListener(eventName, listener);
    cleanups.push(() => element.removeEventListener(eventName, listener));
  };

  // Replacing textContent clears a previous mount without parsing any markup.
  root.textContent = '';
  const container = makeElement(doc, 'section', COMPONENT_CLASS);
  const heading = makeElement(doc, 'h2', 'rfp__heading', '选择会议形式');
  const lead = makeElement(doc, 'p', 'rfp__lead', '根据参与人数和交流节奏，选择一个适合当前房间的形式。');
  const grid = makeElement(doc, 'div', 'rfp__grid');
  setAttribute(grid, 'role', 'radiogroup');
  setAttribute(grid, 'aria-label', '会议形式');

  const detail = makeElement(doc, 'section', 'rfp__detail');
  const detailTitle = makeElement(doc, 'h3', 'rfp__detail-title');
  const detailText = makeElement(doc, 'p', 'rfp__detail-text');
  detail.appendChild(detailTitle);
  detail.appendChild(detailText);

  function updateDetail() {
    if (!selectedFormat) {
      detailTitle.textContent = '尚未选择会议形式';
      detailText.textContent = '请先选择一个可用的会议形式。';
      return;
    }
    detailTitle.textContent = `当前形式：${selectedFormat.name}`;
    detailText.textContent = selectedFormat.desc;
  }

  function updateCards() {
    for (const card of cards) {
      const isSelected = selectedFormat && card.format.id === selectedFormat.id;
      card.element.className = isSelected ? 'rfp__card is-selected' : 'rfp__card';
      setAttribute(card.element, 'aria-checked', isSelected);
      setAttribute(card.element, 'tabindex', isSelected ? 0 : -1);
    }
    updateDetail();
  }

  function selectFormat(format, preset) {
    if (disposed || !format) {
      return false;
    }
    selectedFormat = format;
    updateCards();
    if (onChange) {
      onChange(format, preset);
    }
    return true;
  }

  function focusCard(index) {
    if (cards.length === 0) {
      return;
    }
    const nextIndex = (index + cards.length) % cards.length;
    for (let cardIndex = 0; cardIndex < cards.length; cardIndex += 1) {
      setAttribute(cards[cardIndex].element, 'tabindex', cardIndex === nextIndex ? 0 : -1);
    }
    const target = cards[nextIndex].element;
    if (typeof target.focus === 'function') {
      target.focus();
    }
  }

  for (const format of webFormats) {
    const cardElement = makeElement(doc, 'button', 'rfp__card');
    setAttribute(cardElement, 'type', 'button');
    setAttribute(cardElement, 'role', 'radio');
    setAttribute(cardElement, 'aria-label', `${format.name}，${formatPlayerRange(format.minPlayers, format.maxPlayers)}`);

    const name = makeElement(doc, 'span', 'rfp__name', format.name);
    const badge = makeElement(doc, 'span', 'rfp__badge', format.badge);
    const marker = makeElement(doc, 'span', 'rfp__marker', '✓');
    setAttribute(marker, 'aria-hidden', 'true');
    const summary = makeElement(doc, 'span', 'rfp__summary', format.summary);
    const players = makeElement(doc, 'span', 'rfp__players', formatPlayerRange(format.minPlayers, format.maxPlayers));

    cardElement.appendChild(name);
    cardElement.appendChild(badge);
    cardElement.appendChild(marker);
    cardElement.appendChild(summary);
    cardElement.appendChild(players);
    grid.appendChild(cardElement);

    const card = { element: cardElement, format };
    cards.push(card);
    cardById.set(format.id, card);

    addListener(cardElement, 'click', () => {
      selectFormat(format);
    });
    addListener(cardElement, 'keydown', (event) => {
      const currentIndex = cards.indexOf(card);
      if (currentIndex < 0) {
        return;
      }

      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
        event.preventDefault();
        focusCard(currentIndex + 1);
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
        event.preventDefault();
        focusCard(currentIndex - 1);
      } else if (event.key === 'Home') {
        event.preventDefault();
        focusCard(0);
      } else if (event.key === 'End') {
        event.preventDefault();
        focusCard(cards.length - 1);
      } else if (event.key === 'Enter' || event.key === ' ' || event.key === 'Spacebar') {
        event.preventDefault();
        selectFormat(format);
      }
    });
  }

  const cli = makeElement(doc, 'div', 'rfp__cli');
  const cliLabel = makeElement(doc, 'span', 'rfp__cli-label', '命令行扩展');
  const cliItems = makeElement(doc, 'div', 'rfp__cli-items');
  cli.appendChild(cliLabel);
  cli.appendChild(cliItems);
  for (const format of cliFormats) {
    const cliButton = makeElement(doc, 'button', 'rfp__cli-button', `${format.name} · ${formatPlayerRange(format.minPlayers, format.maxPlayers)}`);
    setAttribute(cliButton, 'type', 'button');
    setAttribute(cliButton, 'aria-label', `${format.name}，${format.summary}`);
    cliItems.appendChild(cliButton);
    if (onCliClick) {
      addListener(cliButton, 'click', () => {
        if (!disposed) {
          onCliClick(format);
        }
      });
    }
  }

  const availablePresets = presets.filter(
    (preset) => preset && typeof preset === 'object' && typeof preset.id === 'string' && cardById.has(preset.formatId),
  );
  let presetsSection = null;
  if (showPresets && availablePresets.length > 0) {
    presetsSection = makeElement(doc, 'div', 'rfp__presets');
    const presetsLabel = makeElement(doc, 'span', 'rfp__presets-label', '快捷预设');
    presetsSection.appendChild(presetsLabel);
    for (const preset of availablePresets) {
      const presetButton = makeElement(doc, 'button', 'rfp__preset', presetLabel(preset));
      setAttribute(presetButton, 'type', 'button');
      setAttribute(presetButton, 'aria-label', `选择预设：${presetLabel(preset)}`);
      presetsSection.appendChild(presetButton);
      addListener(presetButton, 'click', () => {
        selectPreset(preset.id);
      });
    }
  }

  container.appendChild(heading);
  container.appendChild(lead);
  container.appendChild(grid);
  container.appendChild(detail);
  if (presetsSection) {
    container.appendChild(presetsSection);
  }
  if (cliFormats.length > 0) {
    container.appendChild(cli);
  }
  root.appendChild(container);

  updateCards();

  function setValue(id) {
    if (disposed || typeof id !== 'string') {
      return false;
    }
    const card = cardById.get(id);
    return selectFormat(card ? card.format : null);
  }

  function selectPreset(presetId) {
    if (disposed || typeof presetId !== 'string') {
      return false;
    }
    const preset = presets.find((candidate) => candidate && candidate.id === presetId);
    if (!preset || typeof preset.formatId !== 'string') {
      return false;
    }
    const card = cardById.get(preset.formatId);
    return selectFormat(card ? card.format : null, preset);
  }

  function dispose() {
    if (disposed) {
      return;
    }
    disposed = true;
    for (const cleanup of cleanups.splice(0)) {
      cleanup();
    }
    if (mountedRoots.get(root) === controller) {
      mountedRoots.delete(root);
    }
    root.textContent = '';
  }

  const controller = {
    getValue: () => selectedFormat ? selectedFormat.id : null,
    setValue,
    selectPreset,
    dispose,
  };
  mountedRoots.set(root, controller);
  return controller;
}
