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

  /** 校准是硬前置：没校准就不许派单，否则等于在用猜的选择器改写用户界面。 */
  #assertCalibrated(sel) {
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
      let hasComposer = await session.evaluate(
        `Boolean(document.querySelector(${JSON.stringify(sel.ui.composer)}))`,
      );
      steps.push({ step: 'composer-check', ok: hasComposer });
      if (!hasComposer && sel.ui.newTaskButton) {
        const clicked = await session.clickByLabel(sel.ui.newTaskButton, { exact: false });
        steps.push({ step: 'new-task', ok: clicked.ok, reason: clicked.reason });
        await sleep(timing.afterClickMs ?? 600);
        hasComposer = await session.evaluate(
          `Boolean(document.querySelector(${JSON.stringify(sel.ui.composer)}))`,
        );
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

      // 3) 发送
      const sent = await session.clickByLabel(sel.ui.sendButton, { exact: true });
      if (!sent.ok) throw new CdpError(`点击发送失败：${sent.reason}`);
      await sleep(timing.afterSendMs ?? 1200);

      const after = await session.evaluate(`(() => ({
        url: location.href,
        inputText: (document.querySelector(${JSON.stringify(sel.ui.composer)})?.innerText || '').trim(),
        tail: (document.body.innerText || '').slice(-1200),
      }))()`);
      const inputCleared = after.inputText.length === 0;
      const workingDetected = isWorking(after.tail, sel.markers?.working);
      steps.push({ step: 'send', ok: inputCleared || workingDetected, inputCleared, workingDetected, url: after.url });
      if (!inputCleared && !workingDetected) {
        // 输入框没清空、页面也没有干活标记 —— 多半是没发出去（按钮禁用/焦点丢失）
        throw new CdpError('发送未生效：输入框未清空且页面无执行标记');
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

    // 产物优先：文件在且页面不显示在干活，就算完成（内容对不对由 verifier 判）
    if (artifact.exists && !working) {
      return {
        status: 'done',
        message: `产物已落盘（${artifact.size} 字节）`,
        artifactPath: task.outputPath,
        elapsedMs: elapsed,
        pageTail,
      };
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
