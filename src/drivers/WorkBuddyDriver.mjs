/**
 * WorkBuddyDriver —— 通过 CDP 驱动 WorkBuddy 桌面端（Electron）执行本地任务。
 *
 * 为什么走 CDP：WorkBuddy 没有 CLI、没有本地 HTTP API（2026-12-04 实测：
 * 安装目录无 bin、`which workbuddy` 为空、官方文档无 headless 说明、
 * 运行实例的 /json/version 全部不通）。它是纯 GUI 的 Electron 应用，
 * 唯一可编程入口就是渲染层的调试协议。
 *
 * 与 DoubaoDriver 的关键差异：
 *  1. WorkBuddy 是**任务制**：一次任务一个会话，产物落到工作目录（不是聊天窗口里贴文字）；
 *  2. WorkBuddy 有更强的本地能力（skill / 连接器 / 资料库），适合做「产物整理者」，
 *     但也因为它会自主决定怎么做，prompt 里的产物路径必须写死；
 *  3. WorkBuddy 的工作目录可能限制写入范围——如果 agent 拒绝写到 outputPath，
 *     验收会失败，这是**可见的失败**，不做静默兜底。
 *
 * 选择器全部来自 workbuddy-selectors.json，且必须先校准：
 * 未校准时 health() 返回失败、assign() 抛错，路由会把它淘汰掉，不会误发任务。
 * 校准流程见该文件的 _howToCalibrate。
 */
import { existsSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { MemberBase, sleep } from './MemberDriver.mjs';
import { CdpSession, CdpError, listTargets, pickTarget } from './cdp.mjs';
import { buildPrompt, inspectArtifact, isWorking, isDone, checkSelectors } from './driverUtils.mjs';
import { readTextAsset } from '../assets.mjs';

const SELECTORS_PATH = fileURLToPath(new URL('./workbuddy-selectors.json', import.meta.url));

/**
 * P0-A 会话锁定的纯函数判定（导出供测试直接打真实逻辑）。
 *
 * 背景：WorkBuddy 的 CDP 目标只有 1 个 renderer，所有会话共用渲染进程，
 * 切会话是前端路由，URL 不变（实测 wbSeedToken 是启动种子，不是会话 ID）。
 * 所以会话身份只能靠「我们注入指令里的一次性跟踪码是否还在页面正文里」。
 *
 * state 取值：
 *   match    —— 跟踪码在页面里，确认是当前任务会话
 *   switched —— 曾确认过跟踪码、现在不在了：用户切走了，必须显式失败
 *   unknown  —— 页面读不到，或跟踪码从未被确认过（渲染延迟），不能妄断
 *   unlocked —— 没有锁（旧句柄兼容），保持原行为
 */
export function sessionLockVerdict(text, lock, currentUrl = null) {
  if (!lock) return { state: 'unlocked' };
  // URL 模式：会话切换会改 hash 里的 chat id，不依赖正文是否还在渲染
  if (lock.mode === 'url') {
    if (!lock.url || typeof currentUrl !== 'string') return { state: 'unknown' };
    if (currentUrl === lock.url) return { state: 'match' };
    return { state: lock.confirmed ? 'switched' : 'unknown' };
  }
  if (!lock.trackId) return { state: 'unlocked' };
  if (typeof text !== 'string') return { state: 'unknown' };
  if (text.includes(lock.trackId)) return { state: 'match' };
  return { state: lock.confirmed ? 'switched' : 'unknown' };
}

export class WorkBuddyDriver extends MemberBase {
  /**
   * @param {object} [spec]
   * @param {string} [spec.id]
   * @param {string} [spec.selectorsPath]
   * @param {string} [spec.endpoint] 覆盖调试端口，便于换端口时不用改文件
   */
  constructor(spec = {}) {
    super({
      id: spec.id ?? 'workbuddy',
      // kind 可覆盖：同一套 CDP 驱动逻辑也用于其它 Electron 应用（如 dsh），
      // 换的是选择器文件与端口，不是驱动实现。
      kind: spec.kind ?? 'workbuddy',
      capabilities: spec.capabilities ?? {
        'file-write': 0.95, 'local-exec': 0.95, 'doc-gen': 0.9, 'gui-control': 0.8,
      },
      permissionLevel: spec.permissionLevel ?? 'write',
      // 默认比豆包便宜：同样占桌面，但能产出文档/表格，不只是跑命令
      cost: spec.cost ?? 2.5,
    });
    this.selectorsPath = spec.selectorsPath ?? SELECTORS_PATH;
    this.endpointOverride = spec.endpoint ?? null;
    // 测试接缝：注入假的 CDP 连接（返回 {session, sel, target}），
    // 让单测能不打真实 UI 就跑 assign/readResult/abort 的完整逻辑。
    this._connectOverride = typeof spec.connect === 'function' ? spec.connect : null;
    this.sel = null;
  }

  #loadSelectors() {
    if (this.sel) return this.sel;
    let text;
    try {
      text = readTextAsset(this.selectorsPath, 'workbuddy-selectors.json');
    } catch {
      throw new CdpError(`选择器文件不存在：${this.selectorsPath}`);
    }
    this.sel = JSON.parse(text);
    if (this.endpointOverride) this.sel.endpoint = this.endpointOverride;
    return this.sel;
  }

  /** 连上目标页；每次独立会话，避免长连接悬挂。 */
  async #connect() {
    const sel = this.#loadSelectors();
    if (this._connectOverride) return this._connectOverride(sel);
    const targets = await listTargets(sel.endpoint);
    const target = pickTarget(targets, sel.target);
    if (!target) {
      throw new CdpError(
        `未找到 ${sel.name ?? 'WorkBuddy'} 页面 target（期望 url 含 ${(sel.target.urlIncludes ?? []).join(' / ') || '任意'}）。` +
        `当前：${targets.map((t) => `${t.type}:${(t.url || '').slice(0, 50)}`).join(' | ') || '空'}`,
      );
    }
    const session = await CdpSession.connect(target.webSocketDebuggerUrl);
    await session.send('Page.enable');
    return { session, sel, target };
  }

  /** 轮询等输入框出现：新建任务会让输入区整块重挂载，不等就会撞在空档上。 */
  async #waitComposer(session, selector, timeoutMs = 8000) {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const ok = await session.evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`);
      if (ok) return true;
      if (Date.now() > deadline) return false;
      await sleep(300);
    }
  }

  /** 校准是硬前置：没校准就不许派单，否则等于在用猜的选择器改写用户界面。 */  #assertCalibrated(sel) {
    const check = checkSelectors(sel);
    if (!check.ok) {
      const err = new CdpError(`选择器未校准（${check.missing.join('；')}）。按 ${this.selectorsPath} 里的 _howToCalibrate 操作`);
      err.code = 'uncalibrated';
      throw err;
    }
  }

  async health() {
    try {
      const sel = this.#loadSelectors();
      try {
        this.#assertCalibrated(sel);
      } catch (error) {
        return { ok: false, detail: error.message, meta: { code: error.code } };
      }
      const { session } = await this.#connect();
      try {
        const hasComposer = await session.evaluate(
          `Boolean(document.querySelector(${JSON.stringify(sel.ui.composer)}))`,
        );
        const url = await session.url();
        if (!hasComposer) {
          return { ok: false, detail: '已连上页面但未找到输入框（可能停在了非任务页）', meta: { url } };
        }
        return {
          ok: true,
          detail: `${sel.name ?? 'WorkBuddy'} 可驱动`,
          meta: { url, composer: sel.ui.composer },
        };
      } finally {
        session.close();
      }
    } catch (error) {
      return { ok: false, detail: error.message, meta: { kind: error.name } };
    }
  }

  async assign(task) {
    const sel = this.#loadSelectors();
    this.#assertCalibrated(sel);
    const timing = sel.timing ?? {};
    const steps = [];
    const { session } = await this.#connect();

    try {
      // 1) 确保处于可输入的任务页
      //    alwaysNewTask：WorkBuddy 的输入框在会话页里也一直存在，只判「有没有输入框」
      //    会把新任务写进当前正在看的对话（可能就是用户自己的会话）。所以校准后默认先点「新建任务」。
      //    点击会触发整块输入区重挂载，固定 sleep 会撞在 DOM 空档里 —— 必须轮询等它回来。
      let hasComposer = await this.#waitComposer(session, sel.ui.composer, 3000);
      steps.push({ step: 'composer-check', ok: hasComposer });

      if ((sel.ui.alwaysNewTask || !hasComposer) && sel.ui.newTaskButton) {
        const clicked = await session.clickByLabel(sel.ui.newTaskButton, { exact: false });
        steps.push({ step: 'new-task', ok: clicked.ok, reason: clicked.reason });
        if (clicked.ok) {
          await sleep(timing.afterClickMs ?? 600);
          hasComposer = await this.#waitComposer(session, sel.ui.composer, 10000);
          steps.push({ step: 'composer-after-new-task', ok: hasComposer });
        }
      }
      if (!hasComposer) {
        throw new CdpError('无法进入任务输入页：输入框不存在，且新建入口不可用');
      }

      // 2) 写入指令
      //    P0-A 会话锁定：WorkBuddy 只有 1 个渲染进程，切会话是前端路由，URL 完全不变
      //    （实测 wbSeedToken 是启动种子，不是会话 ID）。唯一可靠的会话身份是消息正文。
      //    给指令注入一次性跟踪码，发送后以它为会话指纹；readResult 每轮比对，
      //    用户切到别的会话时立即判 failed，绝不把别人的会话当成本任务的结果。
      const trackId = `wb-${randomUUID().slice(0, 8)}`;
      const prompt = `${buildPrompt(task)}\n（系统跟踪码：${trackId}，仅用于会话校验，无需写入产物）`;
      await session.insertTextInto(sel.ui.composer, prompt);
      await sleep(timing.afterInsertMs ?? 400);
      const filled = await session.evaluate(
        `(document.querySelector(${JSON.stringify(sel.ui.composer)})?.innerText || '').trim()`,
      );
      if (!filled || filled.length < 10) {
        throw new CdpError('输入框写入失败（内容为空或过短）');
      }
      steps.push({ step: 'fill-prompt', ok: true, chars: filled.length });

      // 3) 发送：先按键，未清空再点按钮。
      //    不能反过来：按钮在输入为空时是 disabled，而「找到并点到」会返回 ok，
      //    于是永远走不到回车兜底，表现为「点了发送但没发出去」。
      //    判定「是否已发出」不能用 innerText 是否为空：首页/新会话的输入框里
      //    常驻占位文案（今天帮你做些什么？…），永远非空。改成看指令是否还在输入框里。
      const promptHead = prompt.slice(0, 24);
      const readComposer = async () =>
        session.evaluate(
          `(document.querySelector(${JSON.stringify(sel.ui.composer)})?.innerText || '').trim()`,
        );
      const stillHoldingPrompt = async () => (await readComposer()).includes(promptHead);

      const attempts = [];
      if (sel.ui.sendKey) {
        await session.pressKey(sel.ui.sendKey);
        await sleep(timing.afterSendMs ?? 1200);
        attempts.push({ via: 'key', holding: await stillHoldingPrompt() });
      }
      if (attempts.at(-1)?.holding && sel.ui.sendButton) {
        const clicked = await session.clickByLabel(sel.ui.sendButton, { exact: true });
        await sleep(timing.afterSendMs ?? 1200);
        attempts.push({
          via: 'button',
          clicked: clicked.ok,
          reason: clicked.reason,
          holding: await stillHoldingPrompt(),
        });
      }
      steps.push({ step: 'send-attempts', attempts });
      if (attempts.length === 0) {
        throw new CdpError('发送失败：既没有发送键也没有发送按钮');
      }

      const after = await session.evaluate(`(() => ({
        url: location.href,
        inputText: (document.querySelector(${JSON.stringify(sel.ui.composer)})?.innerText || '').trim(),
        tail: (document.body.innerText || '').slice(-1200),
      }))()`);
      const inputCleared = !after.inputText.includes(promptHead);
      const workingDetected = isWorking(after.tail, sel.markers?.working);
      steps.push({ step: 'send', ok: inputCleared || workingDetected, inputCleared, workingDetected, url: after.url });
      if (!inputCleared && !workingDetected) {
        // 指令还留在输入框里、页面也没有干活标记 —— 没发出去（按钮禁用/焦点丢失）
        throw new CdpError('发送未生效：指令仍在输入框里，且页面无执行标记');
      }

      // P0-A：布防会话锁。默认用正文跟踪码；URL 模式用 hash 里的 chat id
      // （千问办公切会话会改 URL，正文在切换动画里可能短暂读不到，不能一次读空就判切走）。
      const lockMode = sel.session?.mode === 'url' ? 'url' : 'text';
      let lockedUrl = after.url;
      if (lockMode === 'url') {
        // 发送后应用可能还在建会话：URL 会从草稿页跳到 chat=xxx。等它连续两次不变再锁，
        // 否则会把草稿页 URL 当会话指纹，下一次轮询就误判「会话被切换」。
        let last = after.url;
        let stable = 0;
        for (let i = 0; i < 12; i += 1) {
          await sleep(400);
          const current = await session.url().catch(() => last);
          if (current && current !== last) { last = current; stable = 0; }
          else { stable += 1; if (stable >= 2) break; }
        }
        lockedUrl = last;
      }
      const lockSeen = after.tail.includes(trackId);
      const sessionLock = lockMode === 'url'
        ? { mode: 'url', url: lockedUrl, confirmed: true }
        : { trackId, confirmed: lockSeen };
      steps.push({ step: 'session-lock', ok: lockMode === 'url' ? Boolean(lockedUrl) : lockSeen, trackId, mode: lockMode, url: lockMode === 'url' ? lockedUrl : undefined });

      const handle = {
        handleId: `wb-${randomUUID().slice(0, 8)}`,
        taskId: task.taskId,
        driverId: this.id,
        assignedAt: Date.now(),
        steps,
        url: lockedUrl,
        sessionLock,
      };
      this._jobs.set(handle.handleId, {
        task,
        handle,
        aborted: false,
        sessionLock,
        deadline: Date.now() + (task.deadlineMs ?? timing.hardTimeoutMs ?? 600000),
      });
      return handle;
    } finally {
      session.close();
    }
  }

  async readResult(handle) {
    const job = this._jobs.get(handle?.handleId);
    if (!job) return { status: 'failed', message: `未知句柄 ${handle?.handleId}` };
    if (job.aborted) return { status: 'failed', message: '已被中止', aborted: true };

    const task = job.task;
    const sel = this.#loadSelectors();
    const timing = sel.timing ?? {};
    const elapsed = Date.now() - handle.assignedAt;
    const deadline = job.deadline ?? (handle.assignedAt + (task.deadlineMs ?? timing.hardTimeoutMs ?? 600000));
    const artifact = inspectArtifact(task.outputPath);

    let working = false;
    let pageTail = '';
    let pageError = null;
    let fullText = null;
    let currentUrl = null;
    try {
      const { session } = await this.#connect();
      try {
        currentUrl = await session.url().catch(() => null);
        const text = await session.bodyText();
        fullText = text;
        pageTail = text.slice(-600);
        working = isWorking(text, sel.markers?.working);
        if (isDone(text, sel.markers?.done)) working = false;
      } finally {
        session.close();
      }
    } catch (error) {
      pageError = error.message;
    }

    // P0-A 会话锁比对：必须先于产物/页面标记判定。
    // 单渲染进程里 readResult 读到的永远是「当前屏幕上的会话」，用户切走后
    // 若继续判定，就会把别人的会话状态当成本任务结果。这里显式失败，不静默读错。
    // 页面连不上（fullText=null）时无法比对，保持原行为并如实暴露 pageError。
    const verdict = sessionLockVerdict(fullText, job.sessionLock, currentUrl);
    if (verdict.state === 'match') job.sessionLock.confirmed = true;
    if (verdict.state === 'switched') {
      return {
        status: 'failed',
        message: '会话已被切换，无法读取任务结果',
        sessionSwitched: true,
        artifactPath: artifact.exists ? task.outputPath : null,
        elapsedMs: elapsed,
        pageTail,
      };
    }

    // 产物优先：必须是「本次派单之后写的」新文件，且页面不再显示在干活，才算完成。
    // 只判 exists 会把上一轮遗留的旧产物当成本次结果——这是最容易骗过验收的一条假通过路径。
    const freshArtifact = artifact.exists && artifact.mtimeMs >= handle.assignedAt - 2000;
    if (freshArtifact) {
      const stable = job.lastMtime === artifact.mtimeMs ? (job.stableCount ?? 0) + 1 : 0;
      job.lastMtime = artifact.mtimeMs;
      job.stableCount = stable;
      // 页面标记可能滞后（刚写完还显示「思考中」）：文件连续两次轮询未变也判完成
      if (!working || stable >= 2) {
        return {
          status: 'done',
          message: `产物已落盘（${artifact.size} 字节）`,
          artifactPath: task.outputPath,
          elapsedMs: elapsed,
          pageTail,
        };
      }
    }
    if (Date.now() > deadline) {
      return {
        status: 'failed',
        message: `超时（${Math.round(elapsed / 1000)}s）未完成`,
        artifactPath: artifact.exists ? task.outputPath : null,
        elapsedMs: elapsed,
        pageTail,
      };
    }
    return { status: 'running', elapsedMs: elapsed, artifactExists: artifact.exists, working, pageError };
  }

  async abort(handle) {
    const job = this._jobs.get(handle?.handleId);
    if (!job) return { ok: false, detail: '未知句柄' };
    job.aborted = true;
    const sel = this.#loadSelectors();
    if (!sel.ui?.stopButton) {
      return { ok: true, detail: '已停止跟踪（未配置停止按钮，WorkBuddy 侧任务可能仍在运行）' };
    }
    try {
      const { session } = await this.#connect();
      try {
        // P0-A：会话已切走时绝不能点「停止」——那个按钮属于屏幕上别人的会话，
        // 点了会停掉用户自己的任务。只停止跟踪，如实说明。
        const text = await session.bodyText();
        const verdict = sessionLockVerdict(text, job.sessionLock);
        if (verdict.state === 'match') job.sessionLock.confirmed = true;
        if (verdict.state === 'switched') {
          return { ok: true, detail: '会话已被切换，未点击停止（避免停掉其他会话的任务），已停止跟踪' };
        }
        const clicked = await session.clickByLabel(sel.ui.stopButton, { exact: false });
        return clicked.ok
          ? { ok: true, detail: '已点击停止并停止跟踪' }
          : { ok: true, detail: `未找到停止按钮（${clicked.reason}），已停止跟踪` };
      } finally {
        session.close();
      }
    } catch (error) {
      return { ok: true, detail: `停止操作失败（${error.message}），已停止跟踪` };
    }
  }
}
