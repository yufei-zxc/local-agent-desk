export const HISTORY_LIMIT = 12;
export const PREVIEW_LIMIT = 64;
export const SUMMARY_LIMIT = 128;

function uint32(value) {
  if (!Number.isInteger(value) || value < 0 || value > 0xffff_ffff) {
    throw new RangeError('IPv4 数值必须是 0 到 4294967295 之间的整数');
  }
  return value >>> 0;
}

export function parseIpv4(text) {
  if (typeof text !== 'string' || text.length < 7 || text.length > 15) {
    throw new TypeError('请输入完整的 IPv4 地址，例如 192.168.1.1');
  }
  const parts = text.split('.');
  if (parts.length !== 4) throw new TypeError('IPv4 地址应包含四段十进制数');
  let address = 0;
  for (const part of parts) {
    if (!/^(?:0|[1-9][0-9]{0,2})$/.test(part)) {
      throw new TypeError('IPv4 各段必须是十进制数字，且不能有前导零');
    }
    const octet = Number(part);
    if (octet > 255) throw new RangeError('IPv4 各段的取值范围是 0 到 255');
    address = ((address << 8) | octet) >>> 0;
  }
  return address;
}

function octets(value) {
  const ip = uint32(value);
  return [ip >>> 24, (ip >>> 16) & 255, (ip >>> 8) & 255, ip & 255];
}

export function formatIpv4(value) {
  return octets(value).join('.');
}

export function toBinaryOctets(value) {
  return octets(value).map(part => part.toString(2).padStart(8, '0'));
}

export function classifyIpv4(value) {
  const [a, b, c, d] = octets(value);
  if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) {
    return 'RFC 1918 私有';
  }
  if (a === 127) return '回环';
  if (a === 169 && b === 254) return '链路本地';
  if (a === 100 && b >= 64 && b <= 127) return 'CGNAT';
  if (a === 192 && b === 0 && c === 2) return '文档示例 TEST-NET-1';
  if (a === 198 && b === 51 && c === 100) return '文档示例 TEST-NET-2';
  if (a === 203 && b === 0 && c === 113) return '文档示例 TEST-NET-3';
  if (a >= 224 && a < 240) return '组播';
  if (a === 0 || a >= 240 || (a === 198 && (b === 18 || b === 19)) ||
      (a === 192 && b === 0 && c === 0 && d !== 9 && d !== 10) ||
      (a === 192 && b === 88 && c === 99)) return '保留';
  return '公网';
}

function parseRange(input) {
  if (typeof input !== 'string' || input.length > 18) {
    throw new TypeError('请输入 IPv4 CIDR，例如 192.168.1.0/24');
  }
  const slash = input.indexOf('/');
  if (slash < 0) throw new TypeError('请在 IPv4 地址后添加前缀长度，例如 /24');
  const address = parseIpv4(input.slice(0, slash));
  const suffix = input.slice(slash + 1);
  if (!/^(?:0|[1-9][0-9]?)$/.test(suffix) || Number(suffix) > 32) {
    throw new RangeError('CIDR 前缀必须是 0 到 32 之间的整数，且不能有前导零');
  }
  const prefix = Number(suffix);
  // JS 位移量按 32 取模；/0 的地址数也不能被截断为 uint32。
  const totalAddresses = 2 ** (32 - prefix);
  const wildcard = (totalAddresses - 1) >>> 0;
  const mask = ~wildcard >>> 0;
  const start = (address & mask) >>> 0;
  const end = (start | wildcard) >>> 0;
  return { address, prefix, mask, wildcard, start, end, totalAddresses };
}

export function parseCidr(input) {
  const { address, prefix, mask, wildcard, start, end, totalAddresses } = parseRange(input);
  const network = formatIpv4(start);
  // RFC 3021 点对点链路与单主机路由均不扣除端点。
  const reservedPerEnd = prefix < 31 ? 1 : 0;
  return {
    input,
    ip: formatIpv4(address),
    prefix,
    canonical: `${network}/${prefix}`,
    isCanonical: address === start,
    network,
    broadcast: formatIpv4(end),
    mask: formatIpv4(mask),
    wildcard: formatIpv4(wildcard),
    firstHost: formatIpv4(start + reservedPerEnd),
    lastHost: formatIpv4(end - reservedPerEnd),
    totalAddresses,
    usableHosts: totalAddresses - 2 * reservedPerEnd,
    scope: classifyIpv4(address),
  };
}

export function splitSubnet(cidr, newPrefix) {
  const { start, prefix } = parseRange(cidr);
  if (!Number.isInteger(newPrefix) || newPrefix <= prefix || newPrefix > 32) {
    throw new RangeError('目标前缀必须是大于原前缀且不超过 32 的整数');
  }
  const totalCount = 2 ** (newPrefix - prefix);
  const step = 2 ** (32 - newPrefix);
  const subnets = Array.from({ length: Math.min(totalCount, PREVIEW_LIMIT) }, (_, i) =>
    `${formatIpv4(start + i * step)}/${newPrefix}`);
  return { subnets, totalCount, truncated: totalCount > subnets.length };
}

function coverRange(start, end) {
  const cidrs = [];
  let cursor = start;
  while (cursor <= end) {
    // 最低置位给出起点对齐的最大块；地址 0 可以对齐整个 IPv4 空间。
    let size = cursor === 0 ? 2 ** 32 : (cursor & -cursor) >>> 0;
    while (size > end - cursor + 1) size /= 2;
    cidrs.push(`${formatIpv4(cursor)}/${32 - Math.log2(size)}`);
    // 最后一跳允许到达 2^32，此处转 uint32 会回绕到 0。
    cursor += size;
  }
  return cidrs;
}

export function rangeToCidrs(startIp, endIp) {
  const start = parseIpv4(startIp);
  const end = parseIpv4(endIp);
  if (start > end) throw new RangeError('起始 IP 不能大于结束 IP');
  return coverRange(start, end);
}

function* summaryLines(inputs) {
  if (Array.isArray(inputs)) {
    yield* inputs;
  } else if (typeof inputs === 'string') {
    // 惰性分行，大段粘贴超限时无需先为全部行分配数组。
    for (const [line] of inputs.matchAll(/[^\r\n]*(?:\r\n?|\n|$)/g)) yield line;
  } else {
    throw new TypeError('网段聚合需要多行文本或数组');
  }
}

export function summarizeCidrs(inputs) {
  const ranges = [];
  const invalid = [];
  let line = 0;
  let inputCount = 0;
  for (const item of summaryLines(inputs)) {
    line++;
    const input = typeof item === 'string' ? item.trim() : null;
    if (input === '') continue;
    if (++inputCount > SUMMARY_LIMIT) {
      throw new RangeError(`网段聚合最多支持 ${SUMMARY_LIMIT} 条非空输入，请分批处理`);
    }
    try {
      if (input === null) throw new TypeError('请输入 IPv4 地址或 CIDR 字符串');
      const { start, end } = parseRange(input.includes('/') ? input : `${input}/32`);
      ranges.push({ start, end });
    } catch (error) {
      invalid.push({ line, input, message: error.message });
    }
  }

  ranges.sort((a, b) => a.start - b.start);
  const merged = [];
  for (const range of ranges) {
    const last = merged.at(-1);
    if (last && range.start <= last.end + 1) last.end = Math.max(last.end, range.end);
    else merged.push(range);
  }
  const cidrs = merged.flatMap(({ start, end }) => coverRange(start, end));
  return { cidrs, inputCount, outputCount: cidrs.length, invalid };
}

export function containsIp(cidr, ip) {
  const { start, end } = parseRange(cidr);
  const address = parseIpv4(ip);
  return address >= start && address <= end;
}

export function cidrsOverlap(cidrA, cidrB) {
  const a = parseRange(cidrA);
  const b = parseRange(cidrB);
  const start = Math.max(a.start, b.start);
  const end = Math.min(a.end, b.end);
  if (start > end) return { overlaps: false, cidr: null, start: null, end: null };
  // 两个对齐的 CIDR 相交时，交集必为前缀较长的那个网段。
  const network = formatIpv4(start);
  return {
    overlaps: true,
    cidr: `${network}/${Math.max(a.prefix, b.prefix)}`,
    start: network,
    end: formatIpv4(end),
  };
}

const reportFields = [
  ['input', '输入 CIDR'], ['ip', '输入地址'], ['prefix', '前缀长度'],
  ['canonical', '规范网段'], ['isCanonical', '主机位全为零'], ['scope', '输入地址作用域'],
  ['network', '网络地址'], ['broadcast', '广播地址（范围上界）'],
  ['mask', '子网掩码'], ['wildcard', '通配符掩码'],
  ['firstHost', '首个可用主机'], ['lastHost', '末个可用主机'],
  ['totalAddresses', '总地址数'], ['usableHosts', '可用主机数'],
];

function csvCell(value) {
  const text = String(value);
  // 双引号只处理 CSV 分隔符；电子表格仍可能将单元格解释为公式。
  const unsafe = /^[\s\p{Cc}\p{Cf}]*[=+\-@＝＋－＠\t\r\n]/u.test(text);
  return `"${unsafe ? "'" : ''}${text.replaceAll('"', '""')}"`;
}

function markdownCell(value) {
  return String(value).replaceAll('\\', '\\\\').replaceAll('|', '\\|')
    .replaceAll('<', '&lt;').replaceAll('>', '&gt;').replace(/[\r\n]+/g, ' ');
}

export function exportCidrReport(info, format) {
  const fields = reportFields.map(([key, label]) => [label, info[key]]);
  switch (format) {
    case 'json':
      return JSON.stringify(Object.fromEntries(reportFields.map(([key]) => [key, info[key]])), null, 2);
    case 'csv':
      return [0, 1].map(i => fields.map(pair => csvCell(pair[i])).join(',')).join('\r\n');
    case 'markdown':
      return ['# IPv4 子网报告', '', '| 项目 | 值 |', '| --- | --- |',
        ...fields.map(([label, value]) => `| ${label} | ${markdownCell(value)} |`)].join('\n');
    default:
      throw new RangeError('支持的报告格式为 markdown、csv、json');
  }
}

function cleanHistory(list) {
  if (!Array.isArray(list)) return [];
  const result = new Set();
  for (const item of list) {
    // 仅保留可重新解析的原始字符串，不复制或合并外部对象的任何属性。
    if (typeof item !== 'string') continue;
    try {
      parseRange(item);
      result.add(item);
    } catch {
      continue;
    }
    if (result.size === HISTORY_LIMIT) break;
  }
  return [...result];
}

export function serializeCidrHistory(list) {
  return JSON.stringify(cleanHistory(list));
}

export function deserializeCidrHistory(json) {
  if (typeof json !== 'string' || json.length > 4096) return [];
  try {
    return cleanHistory(JSON.parse(json));
  } catch {
    return [];
  }
}
