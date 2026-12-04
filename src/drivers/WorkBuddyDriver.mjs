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

const SELECTORS_PATH = fileURLToPath(new URL('./workbuddy-selectors.json', import.meta.url));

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
      kind: 'workbuddy',
      capabilities: spec.capabilities ?? {
        'file-write': 0.95, 'local-exec': 0.95, 'doc-gen': 0.9, 'gui-control': 0.8,
      },
      permissionLevel: spec.permissionLevel ?? 'write',
      // 默认比豆包便宜：同样占桌面，但能产出文档/表格，不只是跑命令
      cost: spec.cost ?? 2.5,
    });
    this.selectorsPath = spec.selectorsPath ?? SELECTORS_PATH;
    this.endpointOverride = spec.endpoint ?? null;
    this.sel = null;
  }

  #loadSelectors() {
    if (this.sel) return this.sel;
    if (!existsSync(this.selectorsPath)) {
      throw new CdpError(`选择器文件不存在：${this.selectorsPath}`);
    }
    this.sel = JSON.parse(readFileSync(this.selectorsPath, 'utf8'));
    if (this.endpointOverride) this.sel.endpoint = this.endpointOverride;
    return this.sel;
  }

  /** 连上目标页；每次独立会话，避免长连接悬挂。 */
  async #connect() {
    const sel = this.#loadSelectors();
    const targets = await listTargets(sel.endpoint);
    const target = pickTarget(targets, sel.target);
    if (!target) {
      throw new CdpError(
        `未找到 WorkBuddy 页面 target（期望 url 含 ${(sel.target.urlIncludes ?? []).join(' / ') || '任意'}）。` +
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
          detail: 'WorkBuddy 可驱动',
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
      const prompt = buildPrompt(task);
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

      const handle = {
        handleId: `wb-${randomUUID().slice(0, 8)}`,
        taskId: task.taskId,
        driverId: this.id,
        assignedAt: Date.now(),
        steps,
        url: after.url,
      };
      this._jobs.set(handle.handleId, {
        task,
        handle,
        aborted: false,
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
    try {
      const { session } = await this.#connect();
      try {
        const text = await session.bodyText();
        pageTail = text.slice(-600);
        working = isWorking(text, sel.markers?.working);
        if (isDone(text, sel.markers?.done)) working = false;
      } finally {
        session.close();
      }
    } catch (error) {
      pageError = error.message;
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
