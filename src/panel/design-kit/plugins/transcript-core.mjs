// Metadata occupies one line, while a message can span several lines.
function label(value) {
  if (Number.isFinite(value)) return String(value);
  return typeof value === 'string' ? value.trim().replace(/\s+/gu, ' ') : '';
}

function message(...values) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim().replace(/\r\n?/g, '\n');
  }
  return '';
}

const statusType = /^(?:system|phase|status|state|progress|presence|heartbeat)(?:[.:_-]|$)|^(?:room|meeting|session|agent)\.(?:started|ended|joined|left|status|state|phase)(?:\.|$)/i;
const systemName = /^(?:system|系统)$/i;

function normalizeEvent(item, index) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
  const type = label(item.type) || 'message';
  const speaker = label(item.speaker) || label(item.name) || label(item.author) || label(item.role);
  const system = statusType.test(type) || systemName.test(speaker) || systemName.test(label(item.role));
  let text = message(item.text, item.content, item.message);
  if (system && !text) text = label(item.phase) || label(item.to) || label(item.status) || type;
  if (!text) return null;
  return {
    seq: Number.isSafeInteger(item.seq) ? item.seq : index + 1,
    type,
    speaker: system ? '系统' : speaker || '未署名',
    text,
    ts: label(item.ts ?? item.timestamp),
    system,
  };
}

function dialogueLines(source, result) {
  const rows = [];
  for (const line of source.split(/\r\n?|\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const colon = trimmed.search(/[:：]/);
    // A path or URL at the beginning of a continuation isn't a new speaker.
    if (colon > 0 && !/^(?:[a-z]:[\\/]|\w+:\/\/)/i.test(trimmed)) {
      rows.push({ speaker: trimmed.slice(0, colon), text: trimmed.slice(colon + 1).trim() });
    } else if (rows.length && colon !== 0) {
      rows[rows.length - 1].text += `\n${trimmed}`;
    } else {
      result.skipped++;
    }
  }
  return rows;
}

/** Accept a pasted string or already decoded data. Preserve the original timeline order. */
export function parseTranscript(input) {
  const result = { source: 'empty', topic: '', events: [], skipped: 0, error: '' };
  let data = input;
  if (typeof data === 'string') {
    data = data.trim();
    if (!data) return result;
    if (/^[\[{]/.test(data)) {
      result.source = 'json';
      try {
        data = JSON.parse(data);
      } catch {
        result.error = 'JSON 格式有误，请检查引号、逗号与括号。';
        return result;
      }
    } else {
      result.source = 'text';
      data = dialogueLines(data, result);
    }
  }
  if (result.source !== 'text') result.source = 'json';
  const rows = Array.isArray(data) ? data : data?.events ?? data?.messages;
  if (!Array.isArray(rows)) {
    result.error = '请提供事件数组，或含 events / messages 数组的对象。';
    return result;
  }
  result.topic = label(data.topic) || label(data.title);
  rows.forEach((row, index) => {
    const event = normalizeEvent(row, index);
    if (event) result.events.push(event);
    else result.skipped++;
  });
  if (!result.events.length) {
    result.error = result.source === 'text' ? '请按「发言人：内容」分行输入。' : '未找到可导出的记录。';
  }
  return result;
}

function selectEvents(events, { speakers, hideSystem = true, keyword, includeContext = false } = {}) {
  const selected = speakers == null ? null : new Set(speakers);
  const eligible = events.filter(event => event.system ? !hideSystem : !selected || selected.has(event.speaker));
  const query = typeof keyword === 'string' ? keyword.trim().toLowerCase() : '';
  if (!query) return { events: eligible, hitCount: eligible.length };

  // Mark direct hits first. Context never expands recursively or crosses a selection boundary.
  const hits = eligible.map(({ speaker, text }) =>
    speaker.toLowerCase().includes(query) || text.toLowerCase().includes(query));
  const kept = eligible.filter((_, i) => hits[i] || (includeContext && (hits[i - 1] || hits[i + 1])));
  return { events: kept, hitCount: hits.filter(Boolean).length };
}

/** Status entries can be visible without becoming speakers. An empty selection is intentional. */
export function filterEvents(events, options) {
  return selectEvents(events, options).events;
}

/** Count non-whitespace Unicode code points, including punctuation, before output escaping. */
export function computeStats(events) {
  const people = new Map();
  let turns = 0;
  let totalChars = 0;
  for (const { speaker, text, system } of events) {
    if (system) continue;
    if (!people.has(speaker)) people.set(speaker, { speaker, turns: 0, chars: 0 });
    const person = people.get(speaker);
    person.turns++;
    turns++;
    for (const char of text) {
      if (/\s/u.test(char)) continue;
      person.chars++;
      totalChars++;
    }
  }
  const speakers = Array.from(people.values(), person => ({
    ...person,
    percent: totalChars ? Math.round(1000 * person.chars / totalChars) / 10 : 0,
  }));
  return { turns, totalChars, speakers };
}

// Match text only. Quoted paths may contain spaces. Avoid matching the path part of a web address.
const pathStart = String.raw`(?:file:\/\/(?:\/(?=[a-z]:))?)?(?:[a-z]:[\\/]|\/(?:home|users|root|private|tmp|var|mnt|volumes|opt|data)\/)`;
const quotedPath = new RegExp(`(["'\`])${pathStart}[^"'\`\\r\\n]+\\1`, 'gi');
const barePath = new RegExp(`(?<![\\w./\\\\-])${pathStart}[^\\s"'\`<>|,;:!?(){}\\[\\]，。；：、！？（）【】]+`, 'gi');

export function redactPaths(text) {
  return text.replace(quotedPath, '$1【路径已隐藏】$1').replace(barePath, '【路径已隐藏】');
}

function markdown(value) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replace(/[\\`*_\[\]{}|~#]/g, '\\$&');
}

function statusText(event) {
  if (/^(?:message|system)$/i.test(event.type) || event.text === event.type) return event.text;
  return `${event.type} · ${event.text}`;
}

function minutes(topic, events, stats, show) {
  const lines = [
    `# ${show(topic || '会议纪要')}`, '',
    '## 发言统计', '',
    `${stats.turns} 轮发言 · ${stats.speakers.length} 位发言人 · ${stats.totalChars} 字`, '',
    '| 发言人 | 轮次 | 字数 | 字数占比 |',
    '| :--- | ---: | ---: | ---: |',
  ];
  for (const { speaker, turns, chars, percent } of stats.speakers) {
    lines.push(`| ${show(speaker)} | ${turns} | ${chars} | ${percent}% |`);
  }
  lines.push('', '## 会议实录');
  for (const event of events) {
    const time = event.ts ? ` · ${show(event.ts)}` : '';
    const content = event.system ? statusText(event) : event.text;
    lines.push('', `**${event.seq}. ${show(event.speaker)}**${time}`, '',
      `> ${show(content).replaceAll('\n', '\n> ')}`);
  }
  return lines.join('\n');
}

function summary(topic, events, show) {
  const groups = new Map();
  for (const event of events) {
    const key = event.system ? null : event.speaker;
    if (!groups.has(key)) groups.set(key, new Set());
    const content = event.system ? statusText(event) : event.text;
    groups.get(key).add(content.replace(/\s+/gu, ' '));
  }
  const lines = [topic ? `# ${show(topic)} · 发言摘要` : '# 发言摘要'];
  for (const [speaker, points] of groups) {
    lines.push('', `## ${speaker === null ? '系统动态' : show(speaker)}`, '');
    for (const point of points) lines.push(`- ${show(point)}`);
  }
  return lines.join('\n');
}

function plainText(topic, events, show) {
  const lines = [show(topic || '会议实录'), '────────────────────'];
  for (const event of events) {
    const time = event.ts ? `[${show(event.ts)}] ` : '';
    const content = event.system ? statusText(event) : event.text;
    lines.push(`${time}${show(event.speaker)}：${show(content).replaceAll('\n', '\n  ')}`);
  }
  return lines.join('\n');
}

const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

// All supplied text goes into text nodes only. Styles, attributes and markup are fixed.
function readingCard(topic, events, stats, clean) {
  const show = value => clean(String(value)).replace(/[&<>"']/g, char => entities[char]);
  const title = show(topic || '会议实录');
  const rows = stats.speakers.map(person =>
    `<tr><th scope="row">${show(person.speaker)}</th><td>${person.turns}</td><td>${person.chars}</td><td>${person.percent}%</td></tr>`);
  const entries = events.map(event => {
    const time = event.ts ? `<time>${show(event.ts)}</time>` : '';
    const body = event.system ? statusText(event) : event.text;
    return `<li${event.system ? ' class="system"' : ''}>
<header><span>${show(event.seq)}</span><strong>${show(event.speaker)}</strong>${time}</header>
<p>${show(body)}</p>
</li>`;
  });
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>${title}</title>
<style>
* { box-sizing: border-box; }
:root { --paper:#0c2822; --ink:#ecf3ec; --muted:#adcbc0; --jade:#8fe3be; --gold:#ebc784; --rule:#32574b; }
body { margin:0; padding:clamp(12px,4vw,44px); background:#061813; color:var(--ink); font:16px/1.75 system-ui,sans-serif; }
main { max-width:800px; margin:auto; padding:clamp(18px,5vw,55px); background:var(--paper); border:1px solid var(--rule); border-top:4px double var(--gold); overflow-wrap:anywhere; }
.label { display:flex; align-items:center; gap:12px; color:var(--gold); font:600 11px/1.5 system-ui,sans-serif; letter-spacing:.18em; }
.label::after { content:""; flex:1; height:1px; background:var(--rule); }
h1 { margin:.6em 0 .95em; font:600 clamp(24px,5vw,38px)/1.35 'Songti SC',serif; }
h2 { margin:1.8em 0 .9em; color:var(--gold); font-size:17px; letter-spacing:.1em; }
dl { display:grid; grid-template-columns:repeat(3,1fr); padding:16px 0; border:1px solid var(--rule); border-radius:10px; background:#13372e; text-align:center; }
dl div + div { border-left:1px solid var(--rule); }
dt, time, header span { color:var(--muted); font-size:13px; }
dd { margin:4px 0 0; color:var(--gold); font:28px/1.2 Georgia,serif; }
table { width:100%; border-collapse:collapse; font-size:14px; font-variant-numeric:tabular-nums; }
th, td { padding:7px 4px; border-bottom:1px solid var(--rule); text-align:right; }
th:first-child { text-align:left; width:40%; }
thead { color:var(--muted); }
ol { margin:0; padding:0; list-style:none; }
li { position:relative; margin-left:5px; padding:0 0 22px 22px; border-left:1px solid var(--rule); }
li:last-child { padding-bottom:0; border-left-color:transparent; }
li::before { content:""; position:absolute; left:-5px; top:9px; width:8px; height:8px; border:1px solid var(--gold); background:var(--paper); transform:rotate(45deg); }
header { display:flex; flex-wrap:wrap; gap:4px 10px; align-items:baseline; color:var(--jade); }
time { margin-left:auto; }
p { margin:4px 0 0; white-space:pre-wrap; }
.system, .system header { font-size:14px; color:var(--muted); }
@page { margin:16mm; }
@media print {
  :root { --paper:white; --ink:#142820; --muted:#40594f; --jade:#155840; --gold:#77551a; --rule:#b6c9bf; }
  body, main, dl { padding:0; background:white; }
  body { font-size:11pt; }
  main { border:0; max-width:none; }
  dl { padding:9px 0; }
  h1, h2, header { break-after:avoid; }
  dl, tr, li { break-inside:avoid; }
  p { widows:2; orphans:2; }
}
</style>
</head>
<body>
<main>
<div class="label">◆ ROOM TRANSCRIPT</div>
<h1>${title}</h1>
<dl aria-label="发言统计">
<div><dt>发言轮次</dt><dd>${stats.turns}</dd></div>
<div><dt>发言人</dt><dd>${stats.speakers.length}</dd></div>
<div><dt>总字数</dt><dd>${stats.totalChars}</dd></div>
</dl>
${rows.length ? `<table aria-label="发言分布">
<thead><tr><th>发言人</th><th>轮次</th><th>字数</th><th>字数占比</th></tr></thead>
<tbody>
${rows.join('\n')}
</tbody>
</table>` : ''}
<h2>会议实录</h2>
<ol>
${entries.join('\n')}
</ol>
</main>
</body>
</html>`;
}

/** The preview and the exported text always use exactly the same filtered statistics. */
export function buildExport(transcript, options = {}) {
  const { events, hitCount } = selectEvents(transcript.events, options);
  const stats = computeStats(events);
  const result = { stats, hitCount, eventCount: events.length, text: '' };
  if (!events.length) return result;
  const clean = options.redactPaths ? redactPaths : value => value;
  const show = value => markdown(clean(value));
  const { topic } = transcript;
  switch (options.format) {
    case 'html': result.text = readingCard(topic, events, stats, clean); break;
    case 'text': result.text = plainText(topic, events, clean); break;
    case 'summary': result.text = summary(topic, events, show); break;
    default: result.text = minutes(topic, events, stats, show);
  }
  return result;
}
