// 文件地址、盘符、共享目录、绝对路径和显式相对路径。避开网页地址中的双斜杠。
const pathStart = /(?:file:[\\/]{1,3}(?:[a-z]:[\\/])?|(?:[a-z]:|~|\.{1,2})[\\/]|(?<!:)[\\/]{2}|[\\/](?=[^\s\\/'"<>]))/;
// 未加引号时，允许目录名内有空格，但不跨越空格后另起的绝对路径。
const folder = /[^\r\n\\/:="'<>|,;，。；：！？、\[\]{}]*(?<!\s)[\\/]/;
const leaf = /[^\s'"<>|,;，。；！？、()（）\[\]{}]*/;
const localPath = new RegExp(
  String.raw`(?<![\w./\\<\-])(?:(['"])${pathStart.source}.*?\1|${pathStart.source}(?:${folder.source})*${leaf.source})`,
  'giu',
);

// 只识别字段名和赋值边界，不依赖特定服务的密钥形状。
const field = /(?:authorization|auth|password|passwd|pwd|(?:client[-_ ]?)?secret|(?:(?:api|access|private|secret)[-_ ]?)?key|(?:(?:access|refresh|id)[-_ ]?)?token|(?:session|driver)[-_ ]?id|cookie)/;
const value = /"(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?|[^\s,;，；&'"<>}）)]+/;
const credential = new RegExp(
  String.raw`(?<![a-z0-9])(?:['"]?${field.source}['"]?\s*[:=：]\s*(?:(?:bearer|basic)\s+)?|bearer\s+)(?:${value.source})`,
  'giu',
);

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function limit(value, fallback) {
  return Number.isFinite(value) ? Math.max(0, Math.floor(value)) : fallback;
}

function clean(input) {
  if (typeof input !== 'string') return '';
  return input.toWellFormed()
    .replace(/[\t\r\n\u2028\u2029]/gu, ' ')
    .replace(/[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, '');
}

function normalize(input) {
  return clean(input).replace(/\s+/gu, ' ').trim();
}

function redact(text, redactPaths = true) {
  const safe = redactPaths ? text.replace(localPath, '[路径已脱敏]') : text;
  return safe.replace(credential, '[凭据已脱敏]');
}

// 所有预算都以 UTF-16 码元计。若边界落在代理对中间，则向左退一位。
function prefix(text, width) {
  if (text.length <= width) return text;
  const last = text.charCodeAt(width - 1);
  return text.slice(0, last >= 0xd800 && last <= 0xdbff ? width - 1 : width);
}

export function sanitizePublicText(input, { maxLen = 600, redactPaths = true } = {}) {
  return prefix(redact(clean(input), redactPaths), limit(maxLen, 600));
}

const placeholder = /^(?:[（(【\[]\s*)?(?:本轮|本次)?(?:发言失败|调用失败|发言超时|失败|超时|未能发言|未发言|无(?:有效)?发言(?:内容)?|无内容|failed|error|timeout)(?:\s*[:：].*)?[。)）】\]]?$/iu;

function bodyOf(speech) {
  return normalize(typeof speech === 'string' ? speech : speech?.text ?? speech?.content);
}

function identifier(value) {
  return Number.isFinite(value) ? String(value) : normalize(value);
}

const nameLimit = 32;
const driverLabel = /\b(?:driver|drv)[:_-][\w.-]+/iu;

function publicLabel(text) {
  return redact(text).replaceAll('<', '＜').replaceAll('>', '＞');
}

export function sanitizeParticipantMap(participants, { redactDriverIds = true } = {}) {
  const rows = asArray(participants);
  // 只投影公开字段。即使关闭前缀推断，也不能从别名或其他成员的资料带出已知内部标识。
  const hidden = [...new Set(rows.map(row => identifier(row?.driverId)).filter(Boolean))];
  function visible(text, width) {
    if (hidden.some(id => text.includes(id)) || (redactDriverIds && driverLabel.test(text))) return '';
    return shorten(publicLabel(text), width, false);
  }

  const result = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
    const id = visible(identifier(row.id ?? row.actorId), 64);
    const name = visible(normalize(row.name ?? row.displayName ?? row.nickname), nameLimit);
    if (!id && !name) continue;
    result.push({
      id, name: name || shorten(id, nameLimit, false),
      title: visible(normalize(row.title), 64),
      role: visible(normalize(row.role), 32),
    });
  }
  return result;
}

function participantName(actorId, names) {
  const id = identifier(actorId);
  if (!id) return '';
  let name;
  if (names instanceof Map) {
    name = names.get(actorId) ?? names.get(id);
  } else if (names && typeof names === 'object' && !Array.isArray(names) && Object.hasOwn(names, id)) {
    name = names[id];
  }
  const label = normalize(name) || id;
  return driverLabel.test(label) ? '成员' : publicLabel(label);
}

export function dedupeRoomSpeeches(speeches, { skipPlaceholders = [] } = {}) {
  const skip = new Set(asArray(skipPlaceholders).map(normalize));
  const seen = new Set();
  const kept = [];
  let droppedEmpty = 0;
  let droppedDuplicate = 0;
  let previousActor;
  let previousBody;

  for (const speech of asArray(speeches)) {
    const body = bodyOf(speech);
    if (!body || skip.has(body) || placeholder.test(body) || speech.failed === true ||
        speech.ok === false || speech.isPlaceholder === true ||
        ['failed', 'error', 'timeout'].includes(speech.status)) {
      droppedEmpty++;
      continue;
    }

    const seq = identifier(speech.seq);
    const actor = identifier(speech.actorId);
    const repeatedSeq = seq !== '' && seen.has(seq);
    if (seq !== '') seen.add(seq);
    if (repeatedSeq || (actor === previousActor && body === previousBody)) {
      droppedDuplicate++;
      continue;
    }
    kept.push(speech);
    previousActor = actor;
    previousBody = body;
  }

  return { speeches: kept, droppedEmpty, droppedDuplicate };
}

function failureDetail(failure, displayName) {
  const actor = displayName(failure?.actorId);
  const reason = typeof failure === 'string' ? failure :
    failure?.reason ?? failure?.message ?? failure?.error?.message ?? failure?.error;
  return [actor, redact(normalize(reason))].filter(Boolean).join('：');
}

function shorten(body, width, closing) {
  if (body.length <= width || width < 5) return prefix(body, width);
  if (!closing) return prefix(body, width - 1) + '…';

  // 超长收尾发言保留首尾，让末句中的决议仍可见。
  const head = prefix(body, Math.floor((width - 1) / 2));
  let start = body.length - (width - head.length - 1);
  const first = body.charCodeAt(start);
  if (first >= 0xdc00 && first <= 0xdfff) start++;
  return head + '…' + body.slice(start);
}

function summaryCounts(failureCount, timeoutCount) {
  return [
    failureCount && `失败${failureCount}次`,
    timeoutCount && `超时${timeoutCount}次`,
  ].filter(Boolean).join('，');
}

export function buildBoundedConclusion({
  topic = '', speeches = [], failures = [], timeouts = [], participantNames,
  maxTotalChars = 2400, maxPerSpeech = 400,
} = {}) {
  const { speeches: valid } = dedupeRoomSpeeches(speeches);
  const speechCount = valid.length;
  const failureCount = asArray(failures).length;
  const timeoutCount = asArray(timeouts).length;
  const title = redact(normalize(topic));
  const stats = summaryCounts(failureCount, timeoutCount);
  const perSpeech = limit(maxPerSpeech, 400);
  let truncated = false;
  // 每行预扣一个换行，最后一行没有换行，所以初始多给一位。
  let room = limit(maxTotalChars, 2400) + 1;

  function displayName(actorId) {
    const name = participantName(actorId, participantNames);
    if (name.length > nameLimit) truncated = true;
    return shorten(name, nameLimit, false);
  }

  function take(label, body, { reserve = 0, bodyLimit = Infinity, closing = false, optional = false } = {}) {
    if (!body) return '';
    const width = Math.max(0, room - reserve - 1);
    const wanted = Math.min(body.length, bodyLimit);
    if (label.length + wanted > width) {
      truncated = true;
      // 次要行若只能塞下无上下文的几个字，直接省略。
      if (optional && width < label.length + Math.min(5, wanted)) return '';
      if (!optional && (wanted <= width || label.length * 2 > width)) label = '';
    }
    const available = Math.min(bodyLimit, width - label.length);
    if (body.length > available) truncated = true;
    const piece = shorten(body, available, closing);
    if (!piece) return '';
    const line = label + piece;
    room -= line.length + 1;
    return line;
  }

  const lines = [];
  function takeSpeech(speech, reserve = 0, closing = false) {
    const actor = displayName(speech.actorId) || '成员';
    const line = take(`${actor}：`, redact(bodyOf(speech)), {
      reserve, bodyLimit: perSpeech, closing, optional: !closing,
    });
    if (line) lines.push(line);
  }

  // 先为议题留出至多三分之一，再从最新发言向前分配，按时间顺序展示。
  const titleReserve = title && room >= 6 ? Math.min(title.length + 4, Math.floor(room / 3)) : 0;
  if (speechCount) takeSpeech(valid.at(-1), titleReserve, true);
  let counts = '';
  if (stats && (room > stats.length + titleReserve || (!title && !lines.length))) {
    counts = take('', stats);
  } else if (stats) {
    truncated = true;
  }
  const heading = take('议题：', title);
  let details = '';
  if (failureCount && counts) {
    const sample = failures.slice(0, 3).map(item => failureDetail(item, displayName)).filter(Boolean).join('；');
    if (failureCount > 3) truncated = true;
    details = take('失败摘要：', sample, { bodyLimit: 240, optional: true });
  }
  for (let i = speechCount - 2; i >= 0 && room >= 4 && perSpeech > 0; i--) {
    takeSpeech(valid[i]);
  }
  const includedCount = lines.length;
  if (includedCount < speechCount) truncated = true;
  const fallback = !title && !speechCount && !stats ? take('', '暂无有效发言，无法生成会议结论。') : '';
  const text = [heading, ...lines.reverse(), counts, details, fallback].filter(Boolean).join('\n');
  return { text, speechCount, includedCount, truncated, failureCount, timeoutCount };
}

const cardLimit = 4096;
const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };
const markdownSyntax = /[\\`*_{}\[\]()#+.!|~=-]/u;

function count(value, fallback = 0) {
  return Number.isSafeInteger(value) && value >= 0 ? value : fallback;
}

export function formatConclusionMarkdown(conclusionObj, { title = '会议结论' } = {}) {
  const data = conclusionObj ?? {};
  const speechCount = count(data.speechCount);
  const includedCount = Math.min(speechCount, count(data.includedCount, speechCount));
  const failures = count(data.failureCount);
  const timeouts = count(data.timeoutCount);
  let truncated = data.truncated === true || includedCount < speechCount;

  // 按转义后的长度计费，每次写入一个完整字符及其转义序列。
  function literal(input, width) {
    let output = '';
    let read = 0;
    for (const char of input) {
      read += char.length;
      const part = entities[char] ?? (markdownSyntax.test(char) ? `\\${char}` : char);
      if (output.length + part.length + (read < input.length ? 1 : 0) > width) {
        truncated = true;
        return output + '…';
      }
      output += part;
    }
    return output;
  }

  // 导出也可接收独立传入的结论。先对整段脱敏，兼容字段名与值分行的错误信息。
  const source = typeof data.text === 'string' ? data.text : '';
  const lines = redact(source.split(/\r\n?|\n/u).map(normalize).join('\n')).split('\n').filter(Boolean);
  const heading = lines[0]?.match(/^议题[：:]\s*(.*)$/u);
  if (heading) lines.shift();
  const topic = redact(normalize(data.topic)) || heading?.[1] || '未提供';
  const stats = summaryCounts(failures, timeouts);
  const body = lines.filter(line => line !== stats).join('\n\n') || '暂无可展示的结论。';
  const header = [
    `# ${literal(redact(normalize(title)) || '会议结论', 80)}`,
    '',
    `- 议题：${literal(topic, 256)}`,
    `- 有效发言数：${speechCount}（收录 ${includedCount} 条）`,
    `- 失败：${failures} 次；超时：${timeouts} 次`,
  ].join('\n');
  const note = '\n- 提示：部分内容已截断。';
  const section = '\n\n## 结论\n\n';
  const content = literal(body, cardLimit - header.length - note.length - section.length);
  return header + (truncated ? note : '') + section + content;
}
