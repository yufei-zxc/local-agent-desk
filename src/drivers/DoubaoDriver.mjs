/**
 * DoubaoDriver —— 通过 CDP 驱动豆包「工作 + 本地电脑」模式执行任务。
 *
 * P0 实测结论（2026-12-04）：任务创建、环境选择、权限配置、结果回读的 UI 全在 web 层，
 * CDP 可全程触达；执行引擎在 native（agent_infra），对 driver 透明。
 *
 * 复用的三条实测要点：
 *  1. 输入框是 TipTap ProseMirror，必须 Input.insertText，直接改 innerText 无效；
 *  2. 发送按钮是 button[aria-label="发送"]，不能用位置启发式（会误点模型选择器）；
 *  3. 完成判定 = 产物文件落盘 + 页面不在「正在工作中」。
 *
 * 所有选择器来自 selectors.json，UI 改版只改配置。
 */
import { existsSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { MemberBase, sleep } from './MemberDriver.mjs';
import { REPORT_PROMPT_LINES } from './driverUtils.mjs';
import { CdpSession, CdpError, listTargets, pickTarget } from './cdp.mjs';
import { embeddedAsset } from '../assets.mjs';

const SELECTORS_PATH = fileURLToPath(new URL('./doubao-selectors.json', import.meta.url));

export class DoubaoDriver extends MemberBase {
  /**
   * @param {object} [spec]
   * @param {string} [spec.id]
   * @param {string} [spec.selectorsPath]
   * @param {boolean} [spec.autoGrantPermission] 是否允许自动点「本地电脑/全部允许」
   */
  constructor(spec = {}) {
    super({
      id: spec.id ?? 'doubao',
      kind: 'doubao',
      capabilities: spec.capabilities ?? ['file-write', 'local-exec', 'gui-control'],
      permissionLevel: spec.permissionLevel ?? 'write',
      cost: spec.cost,
    });
    this.selectorsPath = spec.selectorsPath ?? SELECTORS_PATH;
    this.autoGrantPermission = spec.autoGrantPermission !== false;
    this.sel = null;
    this._selLoaded = null;
  }

  async #loadSelectors() {
    if (this.sel) return this.sel;
    if (!this._selLoaded) {
      this._selLoaded = readFile(this.selectorsPath, 'utf8')
        .catch(() => {
          const emb = embeddedAsset('doubao-selectors.json');
          if (emb == null) throw new CdpError(`选择器文件不存在：${this.selectorsPath}`);
          return emb;
        })
        .then((raw) => {
          this.sel = JSON.parse(raw);
          return this.sel;
        });
    }
    return this._selLoaded;
  }

  /** 连接目标页面（每次调用独立会话，避免长连接悬挂）。 */
  async #connect() {
    const sel = await this.#loadSelectors();
    const targets = await listTargets(sel.endpoint);
    const target = pickTarget(targets, sel.target);
    if (!target) {
      throw new CdpError(
        `未找到豆包聊天页 target（期望 url 含 ${sel.target.urlIncludes.join(' / ')}）。` +
        `当前 targets：${targets.map((t) => `${t.type}:${(t.url || '').slice(0, 50)}`).join(' | ') || '空'}`,
      );
    }
    const session = await CdpSession.connect(target.webSocketDebuggerUrl);
    await session.send('Page.enable');
    return { session, sel, target };
  }

  async health() {
    try {
      const { session, sel, target } = await this.#connect();
      try {
        const hasInput = await session.evaluate(
          `Boolean(document.querySelector(${JSON.stringify(sel.chat.inputSelector)}))`,
        );
        const url = await session.url();
        if (!hasInput) {
          return { ok: false, detail: '页面已连接但未找到输入框（可能不在工作模式）', meta: { url } };
        }
        const env = await session.probe(sel.chat.envButton);
        const perm = await session.probe(sel.chat.permissionButton);
        const envSelected = Boolean(env?.selected);
        return {
          ok: true,
          detail: `豆包可驱动（${envSelected ? '本地电脑已就绪' : '执行环境未确认'}）`,
          meta: {
            url,
            envFound: Boolean(env?.found),
            envSelected,
            permissionFound: Boolean(perm?.found),
            permissionText: perm?.text ?? null,
            permissionAll: /全部允许/.test(perm?.text ?? ''),
          },
        };
      } finally {
        session.close();
      }
    } catch (error) {
      return { ok: false, detail: error.message, meta: { kind: error.name } };
    }
  }

  async assign(task) {
    const sel = await this.#loadSelectors();
    const timing = sel.timing;
    const steps = [];
    const { session } = await this.#connect();

    try {
      // 1. 确保在工作模式（找不到输入框时尝试点「新工作任务」）
      let hasInput = await session.evaluate(
        `Boolean(document.querySelector(${JSON.stringify(sel.chat.inputSelector)}))`,
      );
      if (!hasInput) {
        const clicked = await session.clickByLabel(sel.chat.newTaskButton, { exact: false });
        steps.push({ step: 'open-work-mode', ok: clicked.ok, reason: clicked.reason });
        await sleep(timing.afterClickMs);
        hasInput = await session.evaluate(
          `Boolean(document.querySelector(${JSON.stringify(sel.chat.inputSelector)}))`,
        );
      }
      if (!hasInput) {
        throw new CdpError('无法进入工作模式：点「新工作任务」后仍未出现输入框');
      }
      steps.push({ step: 'input-ready', ok: true });

      // 2. 执行环境与权限
      //    「本地电脑」是环境切换按钮（data-testid=chat_input_action_mode，选中态靠 class 高亮）；
      //    「全部允许」是权限下拉触发器（菜单），盲目点击会弹菜单挡住输入框，因此只校验不自作主张切换。
      const env = await session.probe(sel.chat.envButton);
      if (!env?.found) {
        steps.push({ step: 'env-local', ok: false, note: '未找到「本地电脑」按钮' });
      } else if (env.selected) {
        steps.push({ step: 'env-local', ok: true, note: '已处于本地电脑' });
      } else if (!this.autoGrantPermission) {
        steps.push({ step: 'env-local', ok: false, note: '未选中本地电脑，且配置禁止自动切换' });
      } else {
        const clicked = await session.clickByLabel(sel.chat.envButton);
        await sleep(timing.afterClickMs);
        const after = await session.probe(sel.chat.envButton);
        const switched = Boolean(after?.selected);
        steps.push({
          step: 'env-local', ok: switched, clicked: clicked.ok,
          note: switched ? '已切到本地电脑' : '点击后仍未选中（可能是下拉菜单，需人工选择）',
        });
        if (!switched) {
          // 若因此弹出了菜单，按 Esc 收起，避免遮挡输入框导致后续写入失败
          await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
          await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
          await sleep(300);
        }
        if (!switched && env.selected !== true) {
          // 环境不确定时不硬发任务：宁可失败，也不要让任务跑到云端去
          throw new CdpError(`无法确认处于「本地电脑」执行环境（按钮状态未知），已中止派单`);
        }
      }

      const perm = await session.probe(sel.chat.permissionButton);
      const permText = perm?.text ?? '';
      steps.push({
        step: 'permission-check',
        ok: Boolean(perm?.found),
        permission: permText,
        note: /全部允许/.test(permText)
          ? '权限为「全部允许」'
          : `当前权限为「${permText || '未知'}」，未自动切换（该项是下拉菜单，需人工确认）`,
      });

      // 3. 组装指令：把产物路径与验收要求明确写进 prompt，减少歧义
      const prompt = buildPrompt(task);
      await session.insertTextInto(sel.chat.inputSelector, prompt);
      await sleep(timing.afterInsertMs);
      const filled = await session.evaluate(
        `(document.querySelector(${JSON.stringify(sel.chat.inputSelector)})?.innerText || '').trim()`,
      );
      if (!filled || filled.length < 10) {
        throw new CdpError('输入框写入失败（内容为空或过短）');
      }
      steps.push({ step: 'fill-prompt', ok: true, chars: filled.length });

      // 4. 发送
      const sent = await session.clickByLabel(sel.chat.sendButton, { exact: true });
      if (!sent.ok) throw new CdpError(`点击发送失败：${sent.reason}`);
      await sleep(timing.afterSendMs);

      const after = await session.evaluate(`(() => ({
        url: location.href,
        inputText: (document.querySelector(${JSON.stringify(sel.chat.inputSelector)})?.innerText || '').trim(),
        text: (document.body.innerText || '').slice(-1200),
      }))()`);

      const inputCleared = after.inputText.length === 0;
      const workingDetected = isWorking(after.text, sel.chat.workingMarkers);
      steps.push({
        step: 'send',
        ok: inputCleared || workingDetected,
        inputCleared,
        url: after.url,
        workingDetected,
      });

      const handle = {
        handleId: `doubao-${randomUUID().slice(0, 8)}`,
        taskId: task.taskId,
        driverId: this.id,
        assignedAt: Date.now(),
        steps,
        sentOk: inputCleared || workingDetected,
      };
      this._jobs.set(handle.handleId, { task, handle, aborted: false, deadline: Date.now() + (task.deadlineMs ?? timing.hardTimeoutMs) });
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
    const sel = await this.#loadSelectors();
    const elapsed = Date.now() - job.handle.assignedAt;
    const deadline = job.deadline ?? (job.handle.assignedAt + (task.deadlineMs ?? sel.timing.hardTimeoutMs));
    const artifact = inspectArtifact(task.outputPath);

    let working = false;
    let pageTail = '';
    let pageError = null;
    try {
      const conn = await this.#connect();
      try {
        const text = await conn.session.bodyText();
        pageTail = text.slice(-600);
        working = isWorking(text, sel.chat.workingMarkers);
        const done = sel.chat.doneMarkers?.some((m) => text.includes(m)) ?? false;
        if (done && working) working = false;
      } finally {
        conn.session.close();
      }
    } catch (error) {
      pageError = error.message;
    }

    // 产物落盘优先于页面文案：文件存在即视为有产出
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
    return {
      status: 'running',
      elapsedMs: elapsed,
      artifactExists: artifact.exists,
      working,
      pageError,
    };
  }

  async abort(handle) {
    const job = this._jobs.get(handle?.handleId);
    if (!job) return { ok: false, detail: '未知句柄' };
    job.aborted = true;
    // 诚实记录：豆包任务在客户端内无法通过 CDP 可靠终止，只能停止跟踪
    return { ok: true, detail: '已停止跟踪（豆包侧任务可能仍在运行，需人工确认）' };
  }
}

function buildPrompt(task) {
  const lines = [
    task.brief,
    '',
    `【产物要求】`,
    `- 必须把结果写入这个绝对路径：${task.outputPath}`,
    `- 不要只回复文字说明，必须真实创建该文件`,
  ];
  const acc = task.acceptance ?? {};
  if (acc.minBytes > 1) lines.push(`- 文件不少于 ${acc.minBytes} 字节`);
  if (acc.mustContain?.length) lines.push(`- 内容需包含：${acc.mustContain.join('、')}`);
  // 回报约定与 driverUtils.buildPrompt 共用同一份文案，避免两个 driver 说法不一致。
  lines.push(...REPORT_PROMPT_LINES);
  return lines.join('\n');
}

function isWorking(text, markers = []) {
  return markers.some((m) => text.includes(m));
}

function inspectArtifact(path) {
  if (!path || !existsSync(path)) return { exists: false, size: 0 };
  try {
    const st = statSync(path);
    return { exists: st.isFile(), size: st.size, mtimeMs: st.mtimeMs };
  } catch {
    return { exists: false, size: 0 };
  }
}
