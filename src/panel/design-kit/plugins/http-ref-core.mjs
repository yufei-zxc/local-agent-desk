// All nested values are primitives except the tag lists. Search results share these records.
function catalog(entries) {
  for (const entry of entries) {
    if (entry.tags) Object.freeze(entry.tags);
    Object.freeze(entry);
  }
  return Object.freeze(entries);
}

function status(code, phrase, zhTitle, summary, whenToUse, retryable, ...tags) {
  return { code, phrase, group: `${Math.floor(code / 100)}xx`, zhTitle, summary, whenToUse, retryable, tags };
}

export const HTTP_STATUSES = catalog([
  status(100, 'Continue', '继续发送', '服务器已接受请求头，客户端可以继续发送请求体。',
    '上传大文件时配合 Expect: 100-continue 使用，发送请求体后仍需等待最终响应。', false, 'expect', '上传'),
  status(101, 'Switching Protocols', '切换协议', '服务器同意将当前连接切换到客户端请求的协议。',
    '处理 HTTP/1.1 的 Upgrade 请求时，先验证握手条件，再在原连接上接管新协议。', false, 'upgrade', 'websocket', '握手'),
  status(103, 'Early Hints', '早期提示', '最终响应就绪前，先提示浏览器预加载关键资源。',
    '页面生成耗时较长时，提前发送带有 preload 的 Link 头，随后正常返回页面。', false, 'link', 'preload', '性能'),

  status(200, 'OK', '请求成功', '服务器成功处理了请求，并返回相应内容。',
    '读取资源或返回操作结果时使用。创建新资源可用 201，无响应体可用 204。', false, '成功', 'get'),
  status(201, 'Created', '已创建', '请求成功，并创建了一个或多个新资源。',
    'POST 创建资源后，用 Location 指向新资源的地址，可同时返回资源详情。', false, 'post', 'put', 'location'),
  status(202, 'Accepted', '已接受', '请求已进入处理流程，任务尚未完成。',
    '提交异步任务时，返回任务标识和进度查询地址；不要把接收成功当作执行成功。', false, '异步', '队列', 'async'),
  status(203, 'Non-Authoritative Information', '非权威信息', '中间代理修改了源站成功响应中的内容。',
    '转换代理改写 200 响应的表示后，可用此码告知下游内容已被转换。', false, '代理', 'proxy'),
  status(204, 'No Content', '无内容', '操作已经成功，响应中没有正文。',
    '删除或保存成功且无需返回数据时使用，不发送响应体或 Content-Length。', false, 'delete', 'put', '空响应'),
  status(205, 'Reset Content', '重置内容', '操作成功，客户端应重置发起请求的界面。',
    '表单提交后需要清空输入区时使用，响应体必须为空。', false, '表单', '重置'),
  status(206, 'Partial Content', '部分内容', '服务器返回了请求指定的部分资源。',
    '断点续传或视频拖动时，单段响应使用 Content-Range 标明实际字节范围。', false, 'range', '下载', '断点续传'),
  status(207, 'Multi-Status', '多状态', '一次请求包含多个资源各自的处理结果。',
    'WebDAV 批量操作中，用 multistatus XML 正文列出每个资源的状态。', false, 'webdav', '批量'),

  status(300, 'Multiple Choices', '多种选择', '资源有多个可选表示，客户端可自行选择。',
    '提供不同语言或格式的候选地址；有首选项时可用 Location 指出。', false, '协商', '重定向'),
  status(301, 'Moved Permanently', '永久移动', '资源已有永久新地址，后续请求应改用新地址。',
    '站点迁移时设置 Location。某些客户端会将 POST 改成 GET，需保留方法时用 308。', false, 'location', '永久重定向', 'seo'),
  status(302, 'Found', '临时移动', '资源暂时位于另一地址，原地址仍有效。',
    '临时跳转时设置 Location。必须保留原请求方法和正文时用 307。', false, 'location', '临时重定向'),
  status(303, 'See Other', '查看其他资源', '客户端可到另一地址获取操作结果。',
    '表单 POST 成功后，用 Location 引导浏览器以 GET 读取结果页，避免刷新时重复提交。', false, 'post', 'get', '重定向'),
  status(304, 'Not Modified', '未修改', '缓存副本仍有效，无需重新传输资源正文。',
    '条件 GET 或 HEAD 验证通过时返回，保留相关缓存头和验证器，不发送正文。', false, 'etag', 'cache', '协商缓存'),
  status(307, 'Temporary Redirect', '临时重定向', '临时更换地址，重定向时保留请求方法和正文。',
    '临时迁移上传或写入接口时，用 Location 指向可处理原请求的地址。', false, 'location', '跳转'),
  status(308, 'Permanent Redirect', '永久重定向', '永久更换地址，重定向时保留请求方法和正文。',
    '永久迁移 API 时使用。客户端可能缓存此跳转，发布前先确认目标地址。', false, 'location', '跳转'),

  status(400, 'Bad Request', '错误请求', '请求语法、格式或消息边界有误，服务器无法处理。',
    'JSON 解析失败或请求格式不合法时，说明出错位置，客户端修正后再提交。', false, '参数', '语法', 'json'),
  status(401, 'Unauthorized', '需要身份验证', '请求缺少有效的身份凭据，当前身份未获确认。',
    '未登录或登录已失效时，返回 WWW-Authenticate 指明认证方式。已认证但无权访问通常用 403。', false, '认证', '登录', '未授权', 'auth'),
  status(402, 'Payment Required', '需要付款', '为支付场景保留的状态码，尚无统一处理语义。',
    '仅在接口契约明确时用于欠费或额度不足，并在响应中说明处理方式。', false, '计费', '额度'),
  status(403, 'Forbidden', '禁止访问', '服务器理解了请求，但拒绝执行此操作。',
    '权限不足或策略禁止时使用。需要隐藏资源是否存在时，可考虑返回 404。', false, '权限', '授权', 'auth'),
  status(404, 'Not Found', '未找到', '找不到目标资源，或服务器不愿透露它是否存在。',
    '检查 URL、路由和资源标识。若已知资源被永久移除，可改用 410。', false, '路由', '不存在', '丢失'),
  status(405, 'Method Not Allowed', '方法不允许', '目标资源不支持当前 HTTP 请求方法。',
    '路径存在但方法不匹配时，必须通过 Allow 列出该资源支持的方法。', false, 'allow', '路由'),
  status(406, 'Not Acceptable', '无可接受的表示', '没有满足客户端内容协商条件的资源表示。',
    '无法按 Accept 或 Accept-Language 提供内容且不愿忽略偏好时，列出可用格式。', false, 'accept', '内容协商'),
  status(407, 'Proxy Authentication Required', '需要代理认证', '请求需先通过代理服务器的身份验证。',
    '由代理返回 Proxy-Authenticate 说明认证要求，区别于源服务器返回的 401。', false, '代理', '认证'),
  status(408, 'Request Timeout', '请求超时', '服务器等待完整请求的时间过长。',
    '检查网络与上传耗时，在新连接上重试幂等请求。写操作先确认未被执行。', true, '超时', '网络'),
  status(409, 'Conflict', '资源冲突', '请求与资源当前状态冲突，无法完成操作。',
    '版本冲突或唯一键重复时，返回冲突原因，先取得最新状态再决定如何合并。', false, '并发', '版本'),
  status(410, 'Gone', '已永久移除', '目标资源已不可用，且这一变化很可能是永久的。',
    '确认旧接口或页面已下线且没有替代地址时使用，客户端应移除旧链接。', false, '删除', '下线'),
  status(411, 'Length Required', '需要内容长度', '服务器要求请求明确提供正文长度。',
    '发送前确定实际字节数并设置 Content-Length，不按字符数计算。', false, 'content-length', '上传'),
  status(412, 'Precondition Failed', '前置条件失败', '请求头中的一个或多个前置条件不成立。',
    'If-Match 与当前 ETag 不符时拒绝覆盖，客户端应先读取最新版本。', false, 'etag', '并发', '条件请求'),
  status(413, 'Content Too Large', '请求体过大', '请求正文超过服务器允许的大小。',
    '提示上传大小上限，缩小文件或分片上传。若限制是暂时的，可返回 Retry-After。', false, 'payload too large', '上传', '大小限制'),
  status(414, 'URI Too Long', '地址过长', '请求目标地址超出服务器可处理的长度。',
    '检查重定向循环或过长的查询字符串，必要时改用支持请求体的查询接口。', false, 'url', '参数'),
  status(415, 'Unsupported Media Type', '不支持的媒体类型', '服务器不支持请求正文的格式或内容编码。',
    '核对 Content-Type、Content-Encoding 与实际正文，按接口支持的格式发送。', false, 'mime', 'json', '上传'),
  status(416, 'Range Not Satisfiable', '范围无法满足', '请求的资源范围无效或与可用范围不重叠。',
    '字节范围越界时，用 Content-Range 告知当前资源总长度，客户端再修正偏移量。', false, 'range', '续传'),
  status(417, 'Expectation Failed', '预期无法满足', '请求链路无法满足 Expect 头中的要求。',
    '若 Expect: 100-continue 不受支持，可移除该请求头后再提交。', false, 'expect', '上传'),
  status(418, "I'm a Teapot", '我是茶壶', '源自茶壶协议的趣味状态码，现为保留码。',
    '可用于演示或测试，正式接口应使用能准确描述错误的标准状态码。', false, '彩蛋', 'htcpcp'),
  status(421, 'Misdirected Request', '请求发错服务器', '当前连接上的服务器无法为目标源提供响应。',
    '检查主机名与连接复用设置，针对目标源建立独立连接后再发送。', true, 'http/2', '连接复用'),
  status(422, 'Unprocessable Content', '内容无法处理', '正文格式正确，但内容未通过语义校验。',
    '字段值不合法或违反业务规则时，列出具体字段和修正建议。', false, 'unprocessable entity', '参数', '校验', 'validation'),
  status(423, 'Locked', '资源已锁定', '操作涉及的源资源或目标资源已被锁定。',
    'WebDAV 写入前检查锁状态，取得有效的锁或待锁释放后再操作。', false, 'webdav', '锁'),
  status(424, 'Failed Dependency', '依赖操作失败', '请求依赖的其他操作失败，当前操作无法执行。',
    '在 WebDAV 组合操作中标明依赖失败，优先处理最初出错的步骤。', false, 'webdav', '批量'),
  status(425, 'Too Early', '请求过早', '服务器不愿承担处理早期数据可能导致的重放风险。',
    '等待 TLS 握手完成后再发送请求，重试时不再使用 0-RTT 早期数据。', true, 'tls', '0-rtt'),
  status(426, 'Upgrade Required', '需要升级协议', '必须切换到服务器支持的协议才能处理请求。',
    '在 HTTP/1.1 中通过 Upgrade 列出所需协议，客户端协商升级后再请求。', false, 'upgrade', '协议'),
  status(428, 'Precondition Required', '需要前置条件', '服务器要求使用条件请求以避免并发覆盖。',
    '先读取资源的 ETag，再带上 If-Match 提交更新。已有条件但不匹配时用 412。', false, 'etag', '并发', '条件请求'),
  status(429, 'Too Many Requests', '请求过多', '客户端在给定时间内超过了请求频率限制。',
    '优先按 Retry-After 等待；未指定时，限制并发并采用带随机抖动的指数退避。', true, '限流', 'rate limit', '配额'),
  status(431, 'Request Header Fields Too Large', '请求头过大', '单个请求头或全部请求头的大小超过限制。',
    '精简 Cookie 和自定义头，避免在请求头中携带大块业务数据。', false, 'cookie', 'header'),
  status(451, 'Unavailable For Legal Reasons', '因法律原因不可用', '法律要求限制了对目标资源的访问。',
    '适用时说明限制依据，并可用 rel="blocked-by" 的 Link 标识实施限制的实体。', false, '访问限制'),

  status(500, 'Internal Server Error', '服务器内部错误', '服务器遇到意外情况，未能完成请求。',
    '服务端记录错误并返回跟踪标识。确认是暂时故障后，仅对幂等操作做有限次重试。', true, '异常', '后端'),
  status(501, 'Not Implemented', '尚未实现', '服务器不支持完成请求所需的功能。',
    '服务器完全不识别或不支持该方法时使用。仅特定资源不允许时用 405。', false, '方法', '功能'),
  status(502, 'Bad Gateway', '网关错误', '网关或代理从上游服务器收到了无效响应。',
    '检查上游服务和代理日志。对幂等请求短暂退避后重试，限制总次数。', true, '代理', '上游', 'nginx'),
  status(503, 'Service Unavailable', '服务不可用', '服务因维护或临时过载而无法处理请求。',
    '可用 Retry-After 提示恢复时间。客户端按提示等待，并限制重试并发。', true, '维护', '过载', '退避'),
  status(504, 'Gateway Timeout', '网关超时', '网关或代理未在规定时间内收到上游响应。',
    '排查上游耗时和超时配置。上游可能仍在执行，非幂等写操作应先查询结果。', true, '代理', '上游', '超时'),
  status(505, 'HTTP Version Not Supported', 'HTTP 版本不受支持', '服务器不支持请求所用的 HTTP 主版本。',
    '核对客户端与代理的协议配置，改用双方支持的 HTTP 版本。', false, '协议', '版本'),
  status(507, 'Insufficient Storage', '存储空间不足', '服务器没有足够空间保存完成请求所需的数据。',
    '检查磁盘空间和存储配额，释放空间后再由用户发起写入。', false, 'webdav', '容量'),
  status(508, 'Loop Detected', '检测到循环', '服务器处理资源时遇到无限循环。',
    '检查 WebDAV 深度遍历中的循环绑定，修复资源关系后再执行。', false, 'webdav', '递归'),
  status(511, 'Network Authentication Required', '需要网络认证', '接入网络前需要先完成身份验证。',
    '供网络接入代理提示用户完成门户登录，应用自身的登录要求应使用 401。', false, '门户', '网络', 'wifi'),
]);

function header(name, direction, zhTitle, summary, example, ...tags) {
  return { name, direction, zhTitle, summary, example, tags };
}

export const HTTP_HEADERS = catalog([
  header('Accept', 'request', '可接受的媒体类型', '告知服务端期望的响应格式，可用 q 指定偏好权重。', 'application/json', '内容协商', 'mime'),
  header('Accept-Encoding', 'request', '可接受的压缩方式', '列出客户端支持的内容编码，供服务端选择。', 'gzip, br', '压缩', '内容协商'),
  header('Accept-Language', 'request', '语言偏好', '按偏好权重列出客户端期望的自然语言。', 'zh-CN, en;q=0.8', '国际化', 'i18n', '内容协商'),
  header('Authorization', 'request', '身份凭据', '按服务端要求提供认证信息，仅通过安全连接发送。', '<credentials>', '认证', '鉴权', '登录'),
  header('Cookie', 'request', '客户端 Cookie', '浏览器按域、路径和站点规则发送已保存的 Cookie。', '<cookie>', '会话', 'session'),
  header('Expect', 'request', '请求预期', '发送较大的请求体之前，可先等待服务器确认。', '100-continue', '上传', '100'),
  header('Host', 'request', '目标主机', '指定目标主机和可选端口，HTTP/1.1 请求必须提供。', 'example.com', '域名', '路由'),
  header('If-Match', 'request', '匹配后执行', '仅当资源的强实体标签匹配时执行，避免覆盖并发更新。', '"<etag>"', '并发', '条件请求', '412'),
  header('If-None-Match', 'request', '不匹配时执行', '缓存验证时携带已有实体标签，未变化的 GET 可返回 304。', '"<etag>"', '缓存', '条件请求', '304'),
  header('If-Modified-Since', 'request', '修改时间条件', '仅在指定时间之后有修改时才传输资源正文。', '<http-date>', '缓存', '条件请求', '304'),
  header('Origin', 'request', '请求来源', '标识请求发起方的源，包含协议、主机和可选端口。', 'https://example.com', '跨域', 'cors'),
  header('Range', 'request', '请求范围', '请求资源的一部分，字节范围的起止位置均包含在内。', 'bytes=0-1023', '下载', '续传', '206'),
  header('Referer', 'request', '来源页面', '按来源策略提供发起请求的页面地址或源，可能被省略。', 'https://example.com/', '来源', 'referrer'),
  header('User-Agent', 'request', '客户端标识', '说明发起请求的客户端软件信息，不宜作为能力判断依据。', '<client>', '浏览器', 'ua'),

  header('Cache-Control', 'both', '缓存控制', '指定缓存行为；max-age 以秒计，禁止存储时用 no-store。', 'max-age=3600', 'cache', '强缓存'),
  header('Content-Encoding', 'both', '内容编码', '说明正文应用的编码，例如传输前采用的压缩方式。', 'gzip', '压缩'),
  header('Content-Length', 'both', '内容长度', '以字节表示消息内容的长度，不能按字符数量计算。', '1024', '字节', '大小'),
  header('Content-Type', 'both', '内容类型', '声明正文的实际媒体类型，文本可按需附带字符集。', 'application/json', 'mime', '格式'),
  header('Transfer-Encoding', 'both', '传输编码', 'HTTP/1.1 分块传输时使用，不与 Content-Length 同时发送。', 'chunked', '流式', '分块'),

  header('Accept-Ranges', 'response', '范围请求支持', '声明资源支持的范围单位，便于客户端断点续传。', 'bytes', '下载', '206'),
  header('Access-Control-Allow-Origin', 'response', '允许的跨域源', '指定可读取响应的源；携带凭据时必须使用明确的源。', 'https://example.com', '跨域', 'cors'),
  header('Access-Control-Allow-Methods', 'response', '允许的跨域方法', '在预检响应中列出跨域请求允许使用的方法。', 'GET, POST', '跨域', 'cors', '预检'),
  header('Access-Control-Allow-Headers', 'response', '允许的跨域请求头', '在预检响应中声明允许携带的请求头。', 'Content-Type', '跨域', 'cors', '预检'),
  header('Allow', 'response', '支持的方法', '列出资源允许使用的请求方法，405 响应必须提供。', 'GET, HEAD', '405', '方法'),
  header('Content-Disposition', 'response', '内容展示方式', '指定内联展示或作为附件下载，可建议文件名。', 'attachment; filename="report.pdf"', '下载', '附件'),
  header('Content-Range', 'response', '内容范围', '说明本次响应的字节区间与完整资源的总长度。', 'bytes 0-1023/4096', '下载', '续传', '206'),
  header('Content-Security-Policy', 'response', '内容安全策略', '限制页面能加载的资源来源，按实际资源类型设置指令。', "default-src 'self'", 'csp', '安全'),
  header('ETag', 'response', '实体标签', '标识资源的特定版本，配合条件请求验证缓存或更新。', '"<etag>"', '缓存', '协商缓存', '304'),
  header('Expires', 'response', '过期时间', '指定缓存过期的绝对时间，优先级低于 max-age。', '<http-date>', '缓存', 'cache'),
  header('Last-Modified', 'response', '最后修改时间', '提供资源的最后修改时间，用于后续条件请求。', '<http-date>', '缓存', '协商缓存', '304'),
  header('Location', 'response', '目标地址', '指向新建资源或重定向目标，允许使用相对地址。', '/items/42', '跳转', '重定向', '201'),
  header('Retry-After', 'response', '重试等待时间', '提示客户端再次请求前等待的秒数或目标日期。', '60', '429', '503', '限流'),
  header('Set-Cookie', 'response', '设置 Cookie', '指示浏览器保存 Cookie，多个 Cookie 应分别发送。', '<cookie>; Secure; HttpOnly; SameSite=Lax', '会话', 'session'),
  header('Strict-Transport-Security', 'response', '强制安全传输', '通过 HTTPS 告知浏览器在指定期限内只使用安全连接。', 'max-age=31536000', 'hsts', '安全'),
  header('Vary', 'response', '缓存区分字段', '列出影响响应选择的请求头，缓存应据此区分副本。', 'Accept-Encoding', '缓存', '内容协商'),
  header('WWW-Authenticate', 'response', '认证质询', '在 401 响应中告知客户端可用的身份验证方式。', '<challenge>', '401', '认证', '鉴权'),
  header('X-Content-Type-Options', 'response', '禁用类型嗅探', '要求浏览器遵守声明的内容类型，尤其是脚本和样式。', 'nosniff', 'mime', '安全'),
]);

function mime(ext, mime, zhTitle, note) {
  return { ext, mime, category: mime.split('/')[0], zhTitle, note };
}

export const MIME_TYPES = catalog([
  mime('html', 'text/html', '网页文档', '返回 HTML 页面时建议明确指定 charset=utf-8。'),
  mime('css', 'text/css', '层叠样式表', '外部样式表应声明此类型，避免浏览器拒绝加载。'),
  mime('js', 'text/javascript', 'JavaScript 脚本', '同样适用于 .mjs 模块；模块加载会严格检查媒体类型。'),
  mime('txt', 'text/plain', '纯文本', '适合日志和未格式化文本，按实际编码声明字符集。'),
  mime('csv', 'text/csv', '逗号分隔表格', '导出表格时注意字符集和含逗号字段的引号转义。'),
  mime('md', 'text/markdown', 'Markdown 文档', '用于传输 Markdown 源文，渲染后的页面使用 text/html。'),
  mime('ics', 'text/calendar', '日历文件', '用于传输 iCalendar 日程或会议邀请。'),
  mime('json', 'application/json', 'JSON 数据', '用于结构化 API 数据，跨系统交换时使用 UTF-8。'),
  mime('xml', 'application/xml', 'XML 文档', '适用于通用 XML，确保编码与文档声明一致。'),
  mime('pdf', 'application/pdf', 'PDF 文档', '浏览器可内联预览；强制下载时配合 Content-Disposition。'),
  mime('zip', 'application/zip', 'ZIP 压缩包', '用于打包下载多个文件，通常无需再次压缩。'),
  mime('gz', 'application/gzip', 'Gzip 压缩文件', '用于 .gz 文件本身；HTTP 传输压缩使用 Content-Encoding。'),
  mime('wasm', 'application/wasm', 'WebAssembly 模块', '浏览器流式编译需要正确的 WebAssembly 媒体类型。'),
  mime('bin', 'application/octet-stream', '通用二进制数据', '无法确定具体二进制格式时使用，已知类型应优先明确声明。'),
  mime('docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'Word 文档', '用于 Office Open XML 文字文档，下载时保留 .docx 后缀。'),
  mime('xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Excel 工作簿', '用于 Office Open XML 电子表格，区别于 CSV 纯文本。'),
  mime('png', 'image/png', 'PNG 图片', '支持无损压缩与透明通道，适合截图和图标。'),
  mime('jpg', 'image/jpeg', 'JPEG 图片', '也适用于 .jpeg，常用于照片等连续色调图像。'),
  mime('gif', 'image/gif', 'GIF 图片', '支持多帧动画，颜色数量有限。'),
  mime('webp', 'image/webp', 'WebP 图片', '支持有损、无损压缩以及透明通道。'),
  mime('svg', 'image/svg+xml', 'SVG 矢量图', '基于 XML 的可缩放图形，常用于图标和图表。'),
  mime('avif', 'image/avif', 'AVIF 图片', '高压缩率的图像格式，可通过 Accept 协商兼容格式。'),
  mime('ico', 'image/vnd.microsoft.icon', 'ICO 图标', '常用于站点图标 favicon.ico，可包含多种尺寸。'),
  mime('mp3', 'audio/mpeg', 'MP3 音频', '用于 MPEG 音频文件，支持范围请求可改善拖动体验。'),
  mime('wav', 'audio/wav', 'WAV 音频', '常用于未压缩音频，文件体积通常较大。'),
  mime('ogg', 'audio/ogg', 'Ogg 音频', '适用于仅包含音频流的 Ogg 容器。'),
  mime('mp4', 'video/mp4', 'MP4 视频', '用于 MP4 视频容器，支持按字节范围加载便于拖动播放。'),
  mime('webm', 'video/webm', 'WebM 视频', '适用于 WebM 视频容器，播放能力还取决于编码格式。'),
  mime('woff', 'font/woff', 'WOFF 字体', '用于网页字体资源，跨域加载时检查 CORS 响应头。'),
  mime('woff2', 'font/woff2', 'WOFF 2 字体', '压缩率较高，适合现代浏览器的网页字体。'),
  mime('ttf', 'font/ttf', 'TrueType 字体', '用于 TrueType 字体文件，网页传输可优先考虑 WOFF 2。'),
]);

function port(port, service, protocol, note) {
  return { port, service, protocol, note };
}

export const COMMON_PORTS = catalog([
  port(22, 'SSH', 'TCP', '远程终端和 Git over SSH 常用的默认端口。'),
  port(53, 'DNS', 'TCP/UDP', '普通域名查询常用 UDP，大响应等场景也会使用 TCP。'),
  port(80, 'HTTP', 'TCP', '明文 HTTP 的默认端口，网址中通常可以省略。'),
  port(123, 'NTP', 'UDP', '网络时间同步服务，用于校准系统时钟。'),
  port(443, 'HTTPS', 'TCP/UDP', 'HTTPS 默认端口，HTTP/1.1 和 HTTP/2 用 TCP，HTTP/3 用 QUIC over UDP。'),
  port(1025, 'Mailpit SMTP', 'TCP', '本地邮件测试的 SMTP 接收端口，网页界面默认使用 8025。'),
  port(1433, 'SQL Server', 'TCP', 'Microsoft SQL Server 默认实例常用的数据库连接端口。'),
  port(3000, 'Next.js / Express', 'TCP', 'Next.js 开发服务器默认端口，也常见于 Express 示例。'),
  port(3306, 'MySQL', 'TCP', 'MySQL 和 MariaDB 经典协议的默认数据库端口。'),
  port(4173, 'Vite Preview', 'TCP', 'vite preview 本地预览构建产物的默认端口。'),
  port(4200, 'Angular CLI', 'TCP', 'ng serve 启动 Angular 本地开发服务器的默认端口。'),
  port(5000, 'Flask', 'TCP', 'Flask 开发服务器常用端口，也常用于本地 API 服务。'),
  port(5173, 'Vite', 'TCP', 'Vite 开发服务器默认端口，被占用时通常会尝试下一个可用端口。'),
  port(5432, 'PostgreSQL', 'TCP', 'PostgreSQL 数据库默认端口，常用客户端命令为 psql。'),
  port(5672, 'RabbitMQ', 'TCP', 'RabbitMQ 默认 AMQP 消息连接端口，并非管理界面端口。'),
  port(6379, 'Redis', 'TCP', 'Redis 键值存储与缓存服务的默认端口。'),
  port(8000, 'Django / Python', 'TCP', 'Django runserver 和 Python http.server 常用的默认端口。'),
  port(8080, 'HTTP Alt / Tomcat', 'TCP', 'HTTP 的常用备用端口，也常用于 Tomcat 和 Spring Boot。'),
  port(8125, 'StatsD', 'UDP', 'StatsD 常用的指标接收端口，客户端发送计数和计时数据。'),
  port(8443, 'HTTPS Alt', 'TCP', '本地 TLS 服务常用的 HTTPS 备用端口。'),
  port(9090, 'Prometheus', 'TCP', 'Prometheus 指标查询界面和 HTTP API 的默认端口。'),
  port(9200, 'Elasticsearch', 'TCP', 'Elasticsearch HTTP 接口常用起始端口，提供搜索与索引服务。'),
  port(11211, 'Memcached', 'TCP', 'Memcached 内存缓存服务常用的客户端连接端口。'),
  port(27017, 'MongoDB', 'TCP', 'MongoDB 常规实例默认使用的数据库连接端口。'),
]);

const sources = new Map([
  ['status', HTTP_STATUSES], ['statuses', HTTP_STATUSES],
  ['header', HTTP_HEADERS], ['headers', HTTP_HEADERS],
  ['mime', MIME_TYPES], ['mimes', MIME_TYPES],
  ['port', COMMON_PORTS], ['ports', COMMON_PORTS],
]);

// The UI, stored favorites and Markdown export all use the same v1 identifiers.
export function entryId(entry) {
  if (Number.isInteger(entry?.code)) return `status:${entry.code}`;
  if (typeof entry?.name === 'string') return `header:${entry.name.toLowerCase()}`;
  if (typeof entry?.ext === 'string') return `mime:${entry.ext.toLowerCase()}`;
  if (Number.isInteger(entry?.port)) return `port:${entry.port}`;
  return '';
}

const entriesById = new Map(
  [...HTTP_STATUSES, ...HTTP_HEADERS, ...MIME_TYPES, ...COMMON_PORTS].map(row => [entryId(row), row]),
);

export function lookupStatusByCode(code) {
  if (typeof code === 'string') code = code.trim();
  else if (!Number.isInteger(code)) return null;
  return entriesById.get(`status:${code}`) ?? null;
}

/** Match a literal substring in any one field. The filter never modifies the catalog. */
export function searchEntries(kind, query = '', filter = {}) {
  const source = sources.get(kind);
  if (!source) return [];
  const options = typeof filter === 'string' ? { group: filter } : filter ?? {};
  const group = String(options.group ?? options.direction ?? options.category ?? options.protocol ?? 'all').toLowerCase();
  const needle = String(query ?? '').trim().toLowerCase();
  const numeric = /^\d+$/.test(needle);
  const matches = source.filter(entry => {
    if (source === HTTP_STATUSES && options.retryableOnly && !entry.retryable) return false;
    const value = entry.group ?? entry.direction ?? entry.category ?? entry.protocol;
    if (group && group !== 'all' && value.toLowerCase() !== group) return false;
    if (!needle) return true;
    // An advice paragraph may mention a different code, e.g. 403 refers to 404.
    const number = entry.code ?? entry.port;
    if (numeric && number !== undefined) return String(number).includes(needle);
    const fields = Object.values(entry).flat();
    if (entry.ext) fields.push(`.${entry.ext}`);
    return fields.some(field => typeof field !== 'boolean' && String(field).toLowerCase().includes(needle));
  });
  if (needle && matches.length > 1) {
    const exact = matches.findIndex(entry => [entry.name, entry.phrase, entry.ext, entry.mime, entry.service]
      .some(value => value?.toLowerCase() === needle));
    if (exact > 0) matches.unshift(...matches.splice(exact, 1));
  }
  return matches;
}

// These status codes need a different response shape from a normal final response.
const responseHeaders = {
  201: { Location: '/items/42' },
  206: { 'Content-Range': 'bytes 0-2/10' },
  301: { Location: '/new' }, 302: { Location: '/new' }, 303: { Location: '/result' },
  307: { Location: '/new' }, 308: { Location: '/new' },
  401: { 'WWW-Authenticate': '<challenge>' }, 405: { Allow: 'GET, HEAD' },
  407: { 'Proxy-Authenticate': '<challenge>' }, 416: { 'Content-Range': 'bytes */10' },
  426: { Connection: 'Upgrade', Upgrade: 'example/1' },
  429: { 'Retry-After': '60' }, 503: { 'Retry-After': '60' },
};

export function buildResponseSnippet(entry) {
  if (entry?.name) return `${entry.name}: ${entry.example}`;
  if (entry?.mime) return `Content-Type: ${entry.mime}`;
  if (entry?.port) return String(entry.port);
  if (!entry?.code) return '';
  const { code, phrase } = entry;
  if (code === 100) return 'res.writeContinue();';
  if (code === 101) return 'socket.write("HTTP/1.1 101 Switching Protocols\\r\\nConnection: Upgrade\\r\\nUpgrade: example/1\\r\\n\\r\\n");';
  if (code === 103) return `res.writeEarlyHints({ link: '</style.css>; rel=preload; as=style' });`;
  const headers = responseHeaders[code];
  const args = headers ? `, ${JSON.stringify(headers)}` : '';
  const body = [204, 205, 304].includes(code) ? '' : JSON.stringify(code === 206 ? 'abc' : phrase);
  return `res.writeHead(${code}${args});\nres.end(${body});`;
}

const headerDirections = { request: '请求', response: '响应', both: '通用' };

/** Export in catalog order. Neither unknown IDs nor their text enter the document. */
export function formatFavoritesMarkdown(favoriteIds) {
  const selected = new Set(favoriteIds ?? []);
  const sections = [];
  function section(title, entries, columns, cells) {
    const rows = entries.filter(entry => selected.has(entryId(entry)));
    if (!rows.length) return;
    const line = values => `| ${values.join(' | ')} |`;
    sections.push([`## ${title}`, '', line(columns), line(columns.map(() => '---')),
      ...rows.map(row => line(cells(row)))].join('\n'));
  }

  section('状态码', HTTP_STATUSES, ['状态码', '含义', '说明', '使用建议'], row => [
    `**${row.code} ${row.phrase}**`, row.zhTitle, row.summary, row.whenToUse,
  ]);
  section('请求响应头', HTTP_HEADERS, ['字段示例', '方向', '含义', '说明'], row => [
    `\`${buildResponseSnippet(row)}\``, headerDirections[row.direction], row.zhTitle, row.summary,
  ]);
  section('MIME 类型', MIME_TYPES, ['扩展名', 'Content-Type', '类型', '说明'], row => [
    `\`.${row.ext}\``, `\`${row.mime}\``, row.zhTitle, row.note,
  ]);
  section('常用端口', COMMON_PORTS, ['端口', '服务', '协议', '说明'], row => [
    `\`${row.port}\``, row.service, row.protocol, row.note,
  ]);
  if (!sections.length) return '暂无收藏。点击卡片上的星标，即可将条目加入速查卡。';
  return `# HTTP 收藏速查卡\n\n${sections.join('\n\n')}\n`;
}

const localUrl = 'http://127.0.0.1:8080';
const requestValues = {
  'If-Match': '<etag>', 'If-None-Match': '<etag>',
  Host: '127.0.0.1:8080', Origin: '<value>', Referer: '<value>',
};

/** Only interpolate trusted catalog fields. Port numbers are labels, never destinations. */
export function buildCurlHint(entry) {
  const row = entriesById.get(entryId(entry));
  if (!row) return '';
  const report = text => `-w "\\n${text}\\n"`;
  let options;
  if (row.code) {
    options = report(`Reference: ${row.code}, final HTTP status: %{http_code}`);
  } else if (row.name) {
    // Inspect response-only and framing headers rather than sending them on an empty GET.
    if (row.direction === 'response' || ['Content-Encoding', 'Content-Length', 'Transfer-Encoding'].includes(row.name)) {
      options = report(`${row.name}: %header{${row.name.toLowerCase()}}`);
    } else {
      options = `-H "${row.name}: ${requestValues[row.name] ?? row.example}"`;
    }
  } else if (row.mime) {
    options = `-H "Accept: ${row.mime}" ${report('Content-Type: %{content_type}')}`;
  } else {
    options = report(`Reference port: ${row.port}, connected port: %{remote_port}`);
  }
  return `curl -i -sS ${options} ${localUrl}`;
}
