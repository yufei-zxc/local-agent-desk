const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// 配色切换：暖灰 + 六套（石墨 / 深空靛蓝 / 琥珀暖调 / 终端绿 / 高对比 / 明亮纸感）
const THEMES = [
  { id: 'dark', label: '暖灰' },
  { id: 'graphite', label: '石墨' },
  { id: 'indigo', label: '深空靛蓝' },
  { id: 'amber', label: '琥珀暖调' },
  { id: 'terminal', label: '终端绿' },
  { id: 'contrast', label: '高对比' },
  { id: 'paper', label: '明亮纸感' },
];

// ---------------------------------------------------------------- 第四轮动效：差分标记
// 列表都是 innerHTML 整块重建，直接给卡片挂 animation 会每次刷新重播。
// 所以只给「这次新出现」的节点加 .is-new，且每次渲染有预算上限；首屏只播容器入场。
const MOTION_BUDGET = { session: 3, task: 3, approval: 2, fleet: 6 };
const seenIds = {
  sessions: new Set(), tasks: new Set(), approvals: new Set(), fleet: new Set(),
  drivers: new Map(), status: new Map(), conn: new Map(),
};
let motionPrimed = false;    // 首屏播种完成前不逐卡动画
let themeVeilArmed = false;  // 首屏那次 applyTheme 不播遮罩
let veilTimer = null;        // 遮罩兜底：减动效/降级主题下 animationend 不会来

function markNew(root, selector, idOf, seenSet, budget) {
  if (!root) return;
  const live = new Set();
  const fresh = [];
  for (const el of root.querySelectorAll(selector)) {
    const id = idOf(el);
    if (!id) continue;
    live.add(id);
    if (!seenSet.has(id)) fresh.push([el, id]);
  }
  for (const id of [...seenSet]) if (!live.has(id)) seenSet.delete(id);
  for (const [, id] of fresh) seenSet.add(id);
  if (motionPrimed) fresh.slice(-budget).forEach(([el]) => el.classList.add('is-new'));
}

/** 任务卡状态真的从 A 变 B 才回执一次；同状态刷新不重播 */
function markStatus(root) {
  if (!root) return;
  const now = new Map();
  let ignited = 0;
  // 派单后的首轮：这个会话的任务第一次出现，prev 是 undefined，也要算「刚开跑」
  const firstRun = pendingIgniteSession !== null && current === pendingIgniteSession;
  for (const el of root.querySelectorAll('.tcard')) {
    const id = el.dataset.task;
    if (!id) continue;
    // 状态记账按会话分开：任务号只在会话内唯一，跨会话共用会互相污染
    const key = current + '|' + id;
    const cls = ['run', 'await', 'good', 'bad'].find((c) => el.classList.contains(c)) || 'todo';
    const prev = seenIds.status.get(key);
    if (motionPrimed && prev && prev !== cls) el.classList.add('is-status');
    // 任务真正开跑：点火一次（描边辉光 + 一道扫光），每次渲染最多 3 张
    const justStarted = prev ? prev !== 'run' : firstRun;
    if (motionPrimed && cls === 'run' && justStarted && !ignitedOnce.has(id)
        && ignited < 3 && !reduceMotion()) {
      ignited += 1;
      ignitedOnce.add(id);
      el.classList.add('is-ignite');
      const sweep = document.createElement('i');
      sweep.className = 'ignite';
      sweep.setAttribute('aria-hidden', 'true');
      el.appendChild(sweep);
      setTimeout(() => { el.classList.remove('is-ignite'); sweep.remove(); }, 700);
    }
    now.set(key, cls);
  }
  for (const id of [...seenIds.status.keys()]) if (!now.has(id)) seenIds.status.delete(id);
  for (const [id, v] of now) seenIds.status.set(id, v);
}

// ---------------------------------------------------------------- v7 启动动效

const motionQuery = window.matchMedia
  ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
function reduceMotion() {
  return !!(motionQuery && motionQuery.matches);
}

/** 工作台启动遮罩：step 1 连接 → 2 拉数据 → 3 就绪，然后淡出。 */
/** 最短停留 = Act1 三层汇聚环全部落位（最晚 #3 在 820）+ 60ms 换气 = 880。
    v9 是 760（单层环 700+60）；v10 加了 9 个层次，Act1 撑到 820，换气点同步后移。
    数据更慢则按 dataAt+BOOT_ACT2_MIN 顺延，不靠固定时长硬等。 */
const BOOT_MIN_STAY = 880;
/** 慢数据时 Act2 至少要露这么久，否则「在整理」这句话一闪而过等于没有 */
const BOOT_ACT2_MIN = 400;
/** 硬上限：数据再慢也不让遮罩挡住工作台（必须 > BOOT_MIN_STAY） */
const BOOT_HARD_CAP = 2600;
/** 各步最早出现时刻：rail 第一段 0→34% 用 600ms，与 step2 的落点对齐
    （v9 是 500；环 #2 落位 790、#3 落位 820，600 让「排队」在两圈环之间进入） */
const BOOT_STEP_AT = { 1: 0, 2: 600 };

const boot = {
  el: null, done: false, cleared: false, dataReady: false, dataAt: 0,
  timer: null, t0: 0, at: 0, defer: null, stepDefer: null,
  /**
   * 推进步骤。两个约束：
   * 1) 单调不回退 —— refreshAll 会被轮询/SSE 反复调用，不能把已点亮的点打回去；
   * 2) 不早于 BOOT_STEP_AT[n] —— 配速让进度看起来是「在走」而不是「卡住」。
   */
  step(n, text) {
    const el = this.el;
    if (!el || this.done || n <= this.at) return;
    const apply = () => {
      this.stepDefer = null;
      if (this.done || n <= this.at) return;
      this.at = n;
      el.dataset.step = String(n);
      const t = $('boot-step');
      if (t && text) t.textContent = text;
      // rail 第二段的时长必须 = 从此刻到 BOOT_MIN_STAY 的剩余时间。
      // 写死 900ms 只在「数据 <700ms 到达」时正确；慢路径下条会在遮罩退场后才走满，
      // 「条走满 = 放行」的因果就断了。用变量把这条不变量钉死在结构里。
      if (n === 2) {
        const remain = Math.max(160, BOOT_MIN_STAY - (performance.now() - this.t0));
        el.style.setProperty('--boot-act2', Math.round(remain) + 'ms');
      }
    };
    const wait = (BOOT_STEP_AT[n] ?? 0) - (performance.now() - this.t0);
    if (wait > 0) {
      if (!this.stepDefer) this.stepDefer = setTimeout(apply, wait);
      return;
    }
    apply();
  },
  /**
   * 放行遮罩。放行时刻 act3At = max(BOOT_MIN_STAY, dataAt + BOOT_ACT2_MIN)：
   * 数据快 → 760ms 就走（Act1 汇聚环刚好收完）；数据慢 → 从数据到达起再留 400ms
   * 给 Act2「整理」露脸，上限仍由 BOOT_HARD_CAP 兜。
   * 推迟期间不重复排期；F 的动效继续留在 motion 队列里，等真正清场才冲刷。
   *
   * 「状态机完成」(done) 与「视觉清场」(cleared) 是两件事：
   * 遮罩退场 0–300ms、三栏透明度 0–160ms + 位移 300–440ms，F 段动效（#launch-beam
   * z-index 80 < 遮罩 90，扫 620ms）若在 t=0 冲刷，前 300ms 全被正在淡出的遮罩盖住；
   * 且 .session.is-launched / .tcard.is-ignite 挂在正在位移的栏上，点火辉光会糊成一团。
   * 所以 flush 推迟到 +480ms（300+140+40），与 el.hidden 同帧。
   */
  finish() {
    const el = this.el;
    if (!el || this.done) return;
    // 慢数据时 Act2 要够长：act3At 顺延到 dataAt + BOOT_ACT2_MIN
    const act3At = this.dataAt ? Math.max(BOOT_MIN_STAY, (this.dataAt - this.t0) + BOOT_ACT2_MIN) : BOOT_MIN_STAY;
    const wait = act3At - (performance.now() - this.t0);
    if (wait > 0) {
      if (!this.defer) this.defer = setTimeout(() => { this.defer = null; this.finish(); }, wait);
      return;
    }
    if (this.stepDefer) { clearTimeout(this.stepDefer); this.stepDefer = null; }
    // 先把最后一步点亮，再置 done：step() 在 done 后是空操作
    this.at = 3;
    el.dataset.step = '3';
    const t = $('boot-step');
    // 硬上限触发时数据可能还没到 —— 无条件写「就绪」是虚假状态
    if (t) t.textContent = this.dataReady ? '就绪' : '加载较慢，仍在连接…';
    this.done = true;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    document.documentElement.classList.add('is-booted');
    // 遮罩根本不会出现的场景：立即视为已清场，F 的回执不能白等
    if (reduceMotion() || getComputedStyle(el).display === 'none') {
      el.hidden = true; this.cleared = true; motion.flush(); return;
    }
    el.classList.add('is-done');
    // 兜底：contrast / terminal 下 animation 是 none，animationend 不会来
    setTimeout(() => {
      el.hidden = true;
      this.cleared = true;
      motion.flush();          // ← F 段动效在遮罩彻底消失后才冲刷
    }, 480);                   // ← 从 520 改为 480，对齐右栏落定
  },
};

/* ============================================================
   A ↔ F 接口层：工作台启动（A）放行之前，任务启动（F）的动效一律排队。
   为什么需要：#boot 的 z-index 是 90，#launch-beam 是 80、#toast 是 50，
   遮罩没退场就播 F 的动效会被整块盖住，1.5s 后类被摘掉 = 彻底丢失。
   ⚠️ 必须定义在 boot 初始化之前：初始化早退分支要同步调用 motion.flush()，
   放在后面会踩 const 的 TDZ（ReferenceError）。
   ============================================================ */
const motion = {
  queue: [],
  /** boot 是否已清场（F 的所有动效都要先过这道门） */
  ready() { return boot.cleared; },
  /** 只做 boot 门控，不判减动效：给 toast 这类「丢了就丢信息」的回执用 */
  whenReady(fn) {
    if (this.ready()) { fn(); return; }
    this.queue.push(fn);
  },
  /** boot 门控 + 减动效双判定：给纯装饰动效用，减动效下直接丢弃 */
  play(fn) {
    if (reduceMotion()) return;
    this.whenReady(fn);
  },
  flush() {
    const q = this.queue.splice(0);
    for (const fn of q) {
      try { fn(); } catch { /* 单个动效失败不阻断其它 */ }
    }
  },
};

boot.el = $('boot');
boot.t0 = performance.now();
// CSS 变量解耦：rail 第一段与 BOOT_STEP_AT[2] 硬绑定、第二段与 BOOT_MIN_STAY 硬绑定。
// 改这两个常量时 CSS 自动跟随，不会再出现「条走完了遮罩还在」或「遮罩走了条没满」。
boot.el.style.setProperty('--boot-act1', BOOT_STEP_AT[2] + 'ms');
boot.el.style.setProperty('--boot-min',  BOOT_MIN_STAY + 'ms');
// 硬上限 2.6s：数据再慢也不让遮罩挡住工作台（必须大于最短停留 1.6s）
boot.timer = setTimeout(() => boot.finish(), BOOT_HARD_CAP);
// 绝对兜底：无论 CSS 处于什么降级状态，4.2s 后遮罩必须消失。
// CSS 的 boot-failsafe 可能被「contrast/terminal 全局 animation:none」或减动效规则杀掉；
// 这一层不依赖 CSS、不依赖 animation、不依赖 getComputedStyle，是真正可靠的。
setTimeout(() => {
  if (!boot.el) return;
  boot.el.hidden = true;
  if (!boot.done) { boot.done = true; document.documentElement.classList.add('is-booted'); }
  if (!boot.cleared) { boot.cleared = true; motion.flush(); }
}, 4200);
// 后台标签页的 setTimeout 被节流到 ≥1s，可能把 2600ms 的 timer 拖到 3600ms+，
// 用户切回来会看到「卡住的遮罩」。不重播 —— 用户没见过的那一段不该补播。
//
// 2026-12-08 20:10 补：双击「启动工作台」时浏览器只把已有窗口拉到前面、页面不重载
// （启动器日志 opened=False → revealed hidden window(s)=1），加载时播一次的动效就永远看不见。
// 所以补一条重播：窗口隐藏够久（≥REPLAY_AFTER）再露出来时，把遮罩淡入淡出再演一遍。
//
// 2026-12-10 22:45 改：原来阈值 30s、且 focus 分支没判离开时长（bootReplayAt 初值是 0，
// 条件恒假），结果是「页面加载后第一次切窗口必播一次」。用户反馈切工作台总在演动画，故：
//   1) 离开时长门槛 30s → 10 分钟：随手切标签不演，真的离开一会儿才演；
//   2) 新增跨加载冷却：localStorage 记上次重播时刻，30 分钟内全局最多一次；
//   3) focus 分支补离开时长判断；手动点顶栏「A」用 force 绕过冷却（主动点了就该演）。
const BOOT_REPLAY_AFTER_MS = 10 * 60 * 1000;
/** 跨加载冷却：30 分钟内最多重播一次，刷新页面也不重置 */
const BOOT_REPLAY_COOLDOWN_MS = 30 * 60 * 1000;
const BOOT_REPLAY_KEY = 'collab.bootReplayAt';
/** 上次重播的墙钟时刻（跨加载），读不到当 0 */
function lastBootReplayAt() {
  try { return Number(localStorage.getItem(BOOT_REPLAY_KEY)) || 0; } catch { return 0; }
}
/** 是否处于冷却期 */
function bootReplayCooling() {
  const last = lastBootReplayAt();
  return last > 0 && Date.now() - last < BOOT_REPLAY_COOLDOWN_MS;
}
let hiddenSinceAt = 0;
let bootReplayAt = 0;
/**
 * 重播启动动效。**不受减动效偏好限制**：
 * 这台 Windows 是「调整为最佳性能」(VisualFXSetting=2)，浏览器因此报
 * prefers-reduced-motion: reduce，而 CSS 里三条规则把这个状态当成「不要动效」——
 * `#boot { display: none !important }` + `animation: none !important`。
 * 用户反复要「看到启动效果」，所以这里改用 Web Animations API 播：
 * 它不受 CSS 层 animation:none !important 影响，配合 display 的内联 !important 盖住隐藏。
 * 代价：开着减动效时点「A」也会播一次 —— 这是用户明确要的，不是 bug。
 */
function replayBoot(force) {
  const el = boot.el;
  if (!el) return;
  if (bootReplayAt && performance.now() - bootReplayAt < 5000) return;   // 冷却：连点也不刷
  // 跨加载冷却：30 分钟内只演一次。force=true（手动点「A」）不受此限。
  if (!force && bootReplayCooling()) return;
  bootReplayAt = performance.now();
  try { localStorage.setItem(BOOT_REPLAY_KEY, String(Date.now())); } catch { /* 存不了就不跨加载 */ }

  // 2026-12-08 20:55：陨石那一版撤掉，回到纯开场。
  // 保留：紫青辉光底、logo 发光脉冲、进度条流光、百分比；进度条一路走满，不再卡 93%。
  const DUR = 2400;   // 3.5s 嫌长，收到 2.4s：够看清三段节奏，又不至于干等

  el.classList.remove('is-done');
  // ⚠️ 必须连 data-step 一起重置：只摘 is-done 的话 data-step 仍停在 3，
  //    #boot[data-step="3"] .fx-arc / .fx-node { animation: none; opacity: 0 }（1719 行）
  //    会让紫弧和节点整段不出现；文案和步骤点也直接是「就绪」终态，
  //    而进度条才刚开始走 —— 画面自相矛盾（2026-12-08 22:30 逐帧实测）。
  //    不加 is-done 是故意的：#boot.is-done 会触发 boot-out + boot-core-out 退场，
  //    那会让 logo 和圆环在重播中途就消失。想要冲击波得先解决这个冲突。
  el.setAttribute('data-step', '1');
  const stepEl = $('boot-step');
  if (stepEl) stepEl.textContent = '正在连接工作台…';
  el.hidden = false;
  el.style.setProperty('display', 'grid', 'important');
  el.style.setProperty(
    'background',
    'radial-gradient(circle at 50% 46%, rgba(124,92,255,.30), rgba(56,189,248,.16) 42%, rgba(8,10,15,.99) 74%)',
    'important',
  );

  const anims = [];
  const cleanup = [];
  try {
    anims.push(el.animate([
      { opacity: 0 }, { opacity: 1, offset: 0.06 },
      { opacity: 1, offset: 0.88 }, { opacity: 0 },
    ], { duration: DUR, easing: 'ease-out' }));

    const mark = el.querySelector('.boot-mark');
    if (mark) {
      anims.push(mark.animate([
        { transform: 'scale(.9)', filter: 'drop-shadow(0 0 14px rgba(124,92,255,.5))' },
        { transform: 'scale(1.06)', filter: 'drop-shadow(0 0 34px rgba(124,92,255,1))', offset: 0.32 },
        { transform: 'scale(1)', filter: 'drop-shadow(0 0 24px rgba(124,92,255,.8))', offset: 0.72 },
        { transform: 'scale(1.02)', filter: 'drop-shadow(0 0 30px rgba(56,189,248,.9))' },
      ], { duration: DUR, easing: 'ease-in-out' }));
    }

    // ---- 进度条：一路走满，前快后慢 ----
    const rail = el.querySelector('.boot-rail i');
    if (rail) {
      rail.style.setProperty('transform-origin', 'left center', 'important');
      rail.style.setProperty('background', 'linear-gradient(90deg,#7c5cff,#38bdf8,#22d3ee,#a78bfa,#7c5cff)', 'important');
      rail.style.setProperty('background-size', '200% 100%', 'important');
      rail.style.setProperty('box-shadow', '0 0 20px rgba(56,189,248,.95), 0 0 40px rgba(124,92,255,.5)', 'important');
      anims.push(rail.animate([
        { transform: 'scaleX(0)' },
        { transform: 'scaleX(.35)', offset: 0.35 },
        { transform: 'scaleX(.72)', offset: 0.65 },
        { transform: 'scaleX(1)' },
      ], { duration: DUR - 200, easing: 'cubic-bezier(.32,.04,.22,1)' }));
      anims.push(rail.animate([
        { backgroundPosition: '0% 50%' }, { backgroundPosition: '200% 50%' },
      ], { duration: 1200, iterations: 3, easing: 'linear' }));
    }
    const railBox = el.querySelector('.boot-rail');
    if (railBox) {
      const sheen = document.createElement('i');
      Object.assign(sheen.style, {
        position: 'absolute', top: '0', bottom: '0', left: '0', width: '38%',
        pointerEvents: 'none', borderRadius: '6px',
        background: 'linear-gradient(90deg, transparent, rgba(255,255,255,.98), transparent)',
        mixBlendMode: 'screen',
      });
      railBox.appendChild(sheen);
      cleanup.push(() => sheen.remove());
      anims.push(sheen.animate([
        { transform: 'translateX(-120%)', opacity: 0 },
        { opacity: 1, offset: 0.12 },
        { transform: 'translateX(320%)', opacity: 1, offset: 0.86 },
        { opacity: 0 },
      ], { duration: (DUR - 200) / 2, iterations: 2, easing: 'ease-in-out' }));

      // ---- 百分比：跟进度条同一条曲线 ----
      const pct = document.createElement('b');
      pct.className = 'boot-pct';
      Object.assign(pct.style, {
        display: 'inline-block', marginLeft: '10px', fontSize: '13px', fontWeight: '600',
        fontVariantNumeric: 'tabular-nums', letterSpacing: '.5px', lineHeight: '1',
        color: '#e2f4ff', textShadow: '0 0 12px rgba(56,189,248,.95)',
        pointerEvents: 'none', whiteSpace: 'nowrap', verticalAlign: 'baseline',
      });
      pct.textContent = '0%';
      (el.querySelector('.boot-step') || railBox.parentElement).appendChild(pct);
      cleanup.push(() => pct.remove());
      const t0 = performance.now();
      let rafId = 0;
      const tickPct = () => {
        const p = Math.min(1, (performance.now() - t0) / (DUR - 200));
        // 与 rail 的关键帧一致：0.35 @ .35、0.72 @ .65、1.0 @ 1
        let v;
        if (p <= 0.35) v = (p / 0.35) * 0.35;
        else if (p <= 0.65) v = 0.35 + ((p - 0.35) / 0.30) * 0.37;
        else v = 0.72 + ((p - 0.65) / 0.35) * 0.28;
        pct.textContent = `${Math.round(v * 100)}%`;
        if (p < 1) rafId = requestAnimationFrame(tickPct);
      };
      rafId = requestAnimationFrame(tickPct);
      cleanup.push(() => { if (rafId) cancelAnimationFrame(rafId); });
    }
  } catch { /* WAAPI 不可用就只做显隐 */ }

  // 按 DUR 的固定节奏推进 step。首次加载走 boot.step()，但它单调不回退
  // （重播时 boot.at 已是 3、boot.done 已是 true，step() 会直接 return），所以这里直接改 DOM。
  // 比例取首次加载实测：step2@561/1316≈0.43，step3@839/1316≈0.64。
  const stepTimers = [
    setTimeout(() => {
      el.setAttribute('data-step', '2');
      if (stepEl) stepEl.textContent = '已连接，整理看板…';
    }, Math.round(DUR * 0.43)),
    setTimeout(() => {
      el.setAttribute('data-step', '3');
      if (stepEl) stepEl.textContent = '就绪';
    }, Math.round(DUR * 0.64)),
  ];

  setTimeout(() => {
    for (const t of stepTimers) clearTimeout(t);
    for (const a of anims) { try { a.cancel(); } catch { /* 已结束 */ } }
    for (const fn of cleanup) { try { fn(); } catch { /* 已移除 */ } }
    el.hidden = true;
    el.style.removeProperty('display');
    el.style.removeProperty('background');
  }, DUR + 80);
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') { hiddenSinceAt = performance.now(); return; }
  if (!boot.done) { boot.finish(); return; }
  if (!hiddenSinceAt || performance.now() - hiddenSinceAt < BOOT_REPLAY_AFTER_MS) return;
  hiddenSinceAt = 0;
  replayBoot();
});
// 窗口拿到焦点也试一次：有些窗口管理器只 focus 不改 visibility，这条是兜底。
// ⚠️ 必须自己判离开时长：原来只判 bootReplayAt，初值 0 让条件恒假，
//    页面加载后第一次切窗口就整段重播一次（用户反馈「每次切换都有动画」）。
window.addEventListener('focus', () => {
  if (!boot.done) return;
  if (!hiddenSinceAt) return;                                  // 没记录过离开 → 不演
  const away = performance.now() - hiddenSinceAt;
  hiddenSinceAt = 0;
  if (away < BOOT_REPLAY_AFTER_MS) return;                     // 离开不够久 → 不演
  replayBoot();
});
// 手动重播：点顶栏的「A」。这是唯一 100% 不依赖浏览器行为的入口 ——
// 「双击启动器看不到动效」那件事上已经证明，浏览器会不会重载页面不归我们管。
(() => {
  const mark = document.querySelector('header .brand-mark');
  if (!mark) return;
  mark.style.cursor = 'pointer';
  mark.title = '点一下重播启动动效';
  mark.addEventListener('click', () => { bootReplayAt = 0; replayBoot(true); });
})();
// 遮罩根本不会出现的场景（减动效 / 高对比 / 终端绿 都是 display:none）：
// 必须直接视为「已放行」，否则 F 的回执会被白白排队到 1.4s 硬上限才送达。
if (reduceMotion() || getComputedStyle(boot.el).display === 'none') {
  boot.el.hidden = true;
  boot.done = true;
  boot.cleared = true;
  if (boot.timer) { clearTimeout(boot.timer); boot.timer = null; }
  document.documentElement.classList.add('is-booted');
  motion.flush();
}

/** 任务启动：派单成功时一条 --run 光带扫过顶栏下沿。 */
function launchBeam() {
  const el = $('launch-beam');
  if (!el) return;
  motion.play(() => {
    el.classList.remove('on');
    void el.offsetWidth;              // 强制回流，保证同帧重播
    el.classList.add('on');
    clearTimeout(el._t);
    el._t = setTimeout(() => { el.classList.remove('on'); }, 700);
  });
}

/** 任务启动：把刚派出去的那个会话卡点亮一次。 */
function launchSession(sessionId) {
  if (!sessionId) return;
  motion.play(() => {
    const row = document.querySelector(`#sessions .session[data-id="${CSS.escape(sessionId)}"]`);
    if (!row) return;
    row.classList.add('is-launched');
    clearTimeout(row._t);
    row._t = setTimeout(() => row.classList.remove('is-launched'), 1500);
  });
}

/**
 * 任务启动 · 首轮点火登记：派单成功后新会话的任务是第一次出现在看板上，
 * markStatus 靠「prev 存在且变化」才点火，新会话 prev 是 undefined，会漏掉最关键的那一下。
 * 所以派单成功时登记会话 id，首轮渲染把这个会话里所有 run 卡各点一次火。
 */
let pendingIgniteSession = null;
const ignitedOnce = new Set();
function armIgnite(sessionId) {
  pendingIgniteSession = sessionId || null;
}
function disarmIgnite() {
  pendingIgniteSession = null;
}

/** 连接模式：只有「非 ok → ok」给一次回执 */
/** 一次性回执类：下一帧挂上，animationend 或超时后摘掉，不再用 void offsetWidth 强制同步布局 */
function pulseOnce(el, cls, ms = 900) {
  if (!el) return;
  el.classList.remove(cls);
  requestAnimationFrame(() => {
    el.classList.add(cls);
    const off = () => {
      el.classList.remove(cls);
      el.removeEventListener('animationend', onEnd);
      clearTimeout(timer);
    };
    const onEnd = (ev) => { if (ev.target === el) off(); };
    el.addEventListener('animationend', onEnd);
    const timer = setTimeout(off, ms);
  });
}

function markConn(el, cls) {
  if (!el) return;
  const prev = seenIds.conn.get(el.id);
  if (motionPrimed && prev && prev !== 'ok' && cls === 'ok') {
    pulseOnce(el, 'is-online', 700);
  }
  seenIds.conn.set(el.id, cls);
}

/** 成员探活：ok/bad 真的翻转才回执 */
function markMemberDots(root) {
  if (!root) return;
  const now = new Map();
  for (const el of root.querySelectorAll('.mcard')) {
    const id = el.dataset.driver;
    if (!id) continue;
    const ok = Boolean(el.querySelector('.dot.ok'));
    const prev = seenIds.drivers.get(id);
    if (motionPrimed && prev !== undefined && prev !== ok) el.classList.add('is-changed');
    now.set(id, ok);
  }
  for (const id of [...seenIds.drivers.keys()]) if (!now.has(id)) seenIds.drivers.delete(id);
  for (const [id, v] of now) seenIds.drivers.set(id, v);
}

/** 计数：数字变了才跳一下 */
function bumpCount(el, next) {
  if (!el) return;
  const prev = el.textContent;
  el.textContent = String(next);
  if (!motionPrimed || prev === String(next)) return;
  pulseOnce(el, 'is-bump', 600);
}

/** 主题切换：渐变与 background-image 不可插值，改用一次性遮罩淡出 */
function playThemeVeil() {
  const root = document.documentElement;
  if (veilTimer) { clearTimeout(veilTimer); veilTimer = null; }
  root.classList.remove('theme-in');
  void root.offsetWidth;
  root.classList.add('theme-in');
  // 减动效模式与降级主题会把 ::after 的动画用 !important 关掉，animationend 永不触发；
  // 没有这行兜底，theme-in 会一直挂着、::after 以不透明底色盖住整页。
  veilTimer = setTimeout(() => {
    veilTimer = null;
    root.classList.remove('theme-in');
  }, 700);
}
document.addEventListener('animationend', (ev) => {
  if (ev.target === document.documentElement && ev.animationName === 'theme-veil') {
    document.documentElement.classList.remove('theme-in');
  }
});

function applyTheme(id) {
  const normalized = (id === 'obsidian' || id === 'dark') ? 'obsidian' : 'paper';
  document.documentElement.dataset.theme = normalized;
  try { localStorage.setItem('agent-collab-theme', normalized); } catch { /* 隐身模式忽略 */ }
  const btn = $('theme-btn');
  if (btn) btn.textContent = normalized === 'obsidian' ? '配色：深色' : '配色：浅色';
  if (themeVeilArmed) playThemeVeil();
}
applyTheme(document.documentElement.dataset.theme || 'paper');
themeVeilArmed = true;
$('theme-btn').addEventListener('click', () => {
  const cur = document.documentElement.dataset.theme === 'obsidian' ? 'obsidian' : 'paper';
  applyTheme(cur === 'obsidian' ? 'paper' : 'obsidian');
});
// 账本和批准记录都是 ISO/UTC 串，直接显示会让人对不上本地时间
const fmtTime = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
};
let current = null;      // 当前会话 id
let currentTab = 'tasks';
let busy = false;
let timer = null;

// ---- S1 状态：单向数据流。SSE/轮询只改状态或触发 refreshAll，渲染函数互不调用。
let detailData = null;          // 当前会话的 /api/session 快照
// sessionId -> Map(taskId -> {phase, driverId})。不按 current 过滤写入：
// SSE 的 assigned 事件可能先于 submit 拿到 sessionId 到达，按 current 过滤会丢运行态。
const liveBySession = new Map();
function liveFor(sessionId) {
  if (!liveBySession.has(sessionId)) liveBySession.set(sessionId, new Map());
  return liveBySession.get(sessionId);
}
let lockInfo = { busy: false }; // GUI 桌面占用
let connMode = 'poll';          // sse | poll | offline
let formTasks = [newFormTask()];
let formMode = 'form';
let formErr = null;             // {field, index, message}
// 当前 WorkBuddy 账号下可绑定的会话；只做展示与选择，真正的账号/epoch 校验在服务端
let convCatalog = { driverId: 'workbuddy-ui', accountKey: null, accountName: null, epoch: null, items: [] };
let convLoading = false;
let es = null;
let esRetry = null;
let refreshScheduled = false;

function newFormTask() {
  return { title: '', brief: '', caps: 'file-write', permission: 'write', role: 'execute', output: '', minBytes: '1', mustContain: '', workspace: '', allowed: '', preferredDriverId: '', conversationRef: null };
}
/** 逗号或换行分隔的路径清单 → 数组。 */
const splitPaths = (s) => String(s ?? '').split(/[,，\n]/).map((x) => x.trim()).filter(Boolean);

// ---- 任务动态：记录怎么显示
/** 任务的位置：由方案里的哪个位置做。和 presets.mjs 的 ROLES 一致。 */
const ROLES = ['decide', 'execute', 'review'];
const ROLE_LABEL = { decide: '裁决', execute: '执行', review: '审查' };
const ACTIVITY_KIND = { assigned: ['分派', ''], change: ['改动', ''], blocked: ['受阻', 'warn'], failed: ['失败', 'bad'], note: ['留言', ''], decision: ['人工决定', ''] };

/** 取一天里的时刻（时:分:秒）。账本和动态记录的时间都是 ISO 串，直接显示会对不上本地时间。 */
const clock = (iso) => fmtTime(iso).slice(6);

/** 每条任务最近一次的改动记录：看板卡片和抽屉都用它。后面的记录覆盖前面的。 */
function changesByTask(activity) {
  const map = new Map();
  for (const r of activity ?? []) if (r.kind === 'change') map.set(r.taskId, r);
  return map;
}

/** 时间线，新的在上。每条记录：时间、类型、谁、说明、改了哪些文件、范围外的改动。 */
function renderTimeline(records) {
  if (!records?.length) return '<div class="empty" style="padding:14px">还没有动态记录</div>';
  const rows = records.slice().reverse().map((r) => {
    const [label, cls] = ACTIVITY_KIND[r.kind] ?? [String(r.kind ?? '未知'), ''];
    let head = `<span class="pill${cls ? ' ' + cls : ''}">${esc(label)}</span>`;
    if (r.kind === 'change') {
      const verdict = r.acceptance === 'passed' ? ['验收通过', 'ok'] : (r.acceptance === 'blocked' ? ['受阻', 'warn'] : ['验收不通过', 'bad']);
      head = `<span class="pill ${verdict[1]}">${esc(label)} · ${verdict[0]}</span>`;
    } else if (r.kind === 'decision') {
      head = `<span class="pill${r.decision === 'reject' ? ' bad' : ' ok'}">${esc(r.decision === 'reject' ? '拒绝' : '批准')}</span>`;
    }
    const who = r.kind === 'assigned'
      ? `<span class="who">派给 <span class="mono">${esc(r.actor ?? '没有成员')}</span></span>`
      : (r.actor ? `<span class="who"><span class="mono">${esc(r.actor)}</span></span>` : '');
    const lines = [];
    if (r.kind === 'note' || r.kind === 'blocked' || r.kind === 'failed') {
      if (r.summary) lines.push(`<div class="sum">${esc(r.summary)}</div>`);
    } else if (r.kind === 'decision') {
      if (r.summary) lines.push(`<div class="sum">${esc(r.summary)}</div>`);
    } else if (r.kind === 'change') {
      // 说明只在报告里成员自己写了结论时才是结论；其余情况是验收原因或「未提供说明」，照原样显示，不冠以「结论」
      if (r.summary) lines.push(`<div class="sum">${esc(r.summary)}</div>`);
      if (r.collectError) lines.push(`<div class="err">改动：采集失败：${esc(r.collectError)}</div>`);
      else if (r.files?.length) {
        const shown = r.files.slice(0, 8).map(formatChange).join('、');
        lines.push(`<div class="files">改动：${r.files.length > 8 ? `共 ${r.files.length} 个文件，前 8 个：` : ''}${esc(shown)}</div>`);
      }
      if (r.outOfScope?.length) lines.push(`<div class="oos">⚠ 改了允许范围之外的文件：${esc(r.outOfScope.slice(0, 20).join('、'))}${r.outOfScope.length > 20 ? ` 等 ${r.outOfScope.length} 个` : ''}</div>`);
      if (r.commit?.after) lines.push(`<div class="files">任务结束时的提交号：<span class="mono">${esc(String(r.commit.after).slice(0, 12))}</span></div>`);
      if (r.reportPath) lines.push(`<div class="files">报告：<span class="mono">${esc(r.reportPath)}</span></div>`);
    }
    return `<div class="tl"><span class="when">${esc(clock(r.at))}</span>
      <div class="what"><div class="l1">${head}${who}${r.taskId ? `<span class="mono" style="color:var(--muted)">${esc(r.taskId)}</span>` : ''}</div>${lines.join('')}</div></div>`;
  });
  return '<div class="timeline" title="改动清单是面板在每条任务结束时自动采集的">' + rows.join('') + '</div>';
}

/** 文件清单的显示写法，和 activity.mjs 的 formatChange 保持一致（发给成员的进度摘要用的就是它）。 */
function formatChange(c) {
  const name = c.path;
  if (c.status === 'added') return `${name}（新增${c.added ? ` ${c.added} 行` : ''}）`;
  if (c.status === 'deleted') return `${name}（删除）`;
  if (c.status === 'reverted') return `${name}（已还原）`;
  if (c.status === 'renamed') return `${name}（由 ${c.from} 改名${c.added || c.deleted ? `，另有修改 +${c.added} −${c.deleted}` : ''}）`;
  return `${name}（修改 +${c.added} −${c.deleted}）`;
}

/** 自动审查的状态：执行会话的详情头部显示。 */
function autoReviewPill(ar) {
  if (!ar) return '';
  if (ar.state === 'dispatched') {
    return `<span class="pill ok">已派审查单</span>${ar.reviewSessionId ? `<button class="ghost" data-act="open-review" data-id="${esc(ar.reviewSessionId)}">查看审查会话</button>` : ''}`;
  }
  if (ar.state === 'skipped') return `<span class="pill warn" title="${esc(ar.reason ?? '')}">未派审查单</span><span class="fp">${esc(ar.reason ?? '')}</span>`;
  if (ar.state === 'failed') return `<span class="pill bad" title="${esc(ar.error ?? '')}">审查单没有派成</span><span class="fp">${esc(ar.error ?? '')}</span>`;
  return '<span class="pill">执行通过后自动派审查单</span>';
}

const LEDGER_MAX_ITEMS = 5000;
const LEDGER_ROW_HEIGHT = 28;
let ledgerListView = null;
let ledgerListHost = null;
let ledgerListSession = null;
let ledgerModulePromise = null;

function disposeLedgerView() {
  if (ledgerListView) {
    try { ledgerListView.dispose(); } catch { /* ignore */ }
    ledgerListView = null;
  }
  ledgerListHost = null;
  ledgerListSession = null;
}

function renderLedgerRow(row, e) {
  const obj = e && typeof e === 'object' ? e : {};
  const t = String(obj.at || '').slice(11, 19);
  const { at, step, ...rest } = obj;
  const detail = Object.keys(rest).length ? JSON.stringify(rest) : '';
  row.className = 'ledger-row';
  row.title = detail ? `${t} ${step ?? ''} ${detail.slice(0, 1200)}` : `${t} ${step ?? ''}`;
  const ts = document.createElement('span');
  ts.className = 't';
  ts.textContent = t;
  const st = document.createElement('span');
  st.className = 's';
  st.textContent = String(step ?? '');
  const dt = document.createElement('span');
  dt.className = 'd';
  dt.textContent = detail.slice(0, 220);
  row.append(ts, st, dt);
}

function syncLedgerStats() {
  const el = $('ledger-bounded-stats');
  if (!el || !ledgerListView) return;
  const s = ledgerListView.stats();
  el.textContent = `已挂载 ${s.mountedRows} 行 · 池 ${s.poolSize} · 总计 ${s.total}`;
}

async function mountLedgerView(d, restoreScroll = null) {
  const host = $('ledger-bounded-host');
  if (!host || !d?.ledger?.length) return;
  const sid = d.id;
  try {
    ledgerModulePromise ??= import('/design-kit/src/bounded-log-list.mjs');
    const { createBoundedListView } = await ledgerModulePromise;
    if (sid !== current || currentTab !== 'ledger' || !host.isConnected) return;
    disposeLedgerView();
    const view = createBoundedListView({
      container: host,
      rowHeight: LEDGER_ROW_HEIGHT,
      overscan: 8,
      maxPool: 80,
      maxItems: LEDGER_MAX_ITEMS,
      followTail: true,
      renderRow: renderLedgerRow,
      onRowClick: (item) => {
        try {
          navigator.clipboard?.writeText(JSON.stringify(item)).then(
            () => toast('已复制该条账本 JSON'),
            () => toast(String(item?.step ?? '无法写入剪贴板'), true),
          );
        } catch { /* ignore */ }
      },
    });
    view.update(d.ledger);
    ledgerListView = view;
    ledgerListHost = host;
    ledgerListSession = sid;
    if (restoreScroll != null && Number.isFinite(restoreScroll)) {
      host.scrollTop = restoreScroll;
      view.resize();
    }
    syncLedgerStats();
  } catch (err) {
    if (host.isConnected) {
      host.textContent = `虚拟列表加载失败：${err?.message || err}`;
    }
  }
}

function toast(msg, isErr, kind) {
  const el = $('toast');
  el.textContent = msg;
  el.className = 'on' + (isErr ? ' err' : '') + (kind ? ' ' + kind : '');
  clearTimeout(el._t);
  el._t = setTimeout(() => { el.className = isErr ? 'err' : ''; }, kind === 'launch' ? 5200 : 4000);
}

async function api(path, opts) {
  const res = await fetch(path, opts);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(data.error || (res.status + ' ' + res.statusText));
    e.status = res.status;
    e.field = data.field;
    e.index = data.index;
    e.data = data;
    throw e;
  }
  return data;
}

const statusPill = (r) => {
  if (r.accepted) return '<span class="pill ok">通过</span>';
  if (r.status === 'pending') return '<span class="pill warn">待批准</span>';
  // blocked 是成员主动说「卡住了」，不是做坏了：黄色警报，不是红色失败（服务端也不扣熔断）
  if (r.status === 'blocked') return '<span class="pill warn">受阻</span>';
  // 跳过是「上游没通过」，不是这条做错了：灰色，不进失败统计
  if (r.status === 'skipped') return '<span class="pill">已跳过</span>';
  if (r.status === 'done') return '<span class="pill ok">完成</span>';
  if (r.status === 'aborted') return '<span class="pill bad">已拒绝</span>';
  return '<span class="pill bad">' + esc(r.status) + '</span>';
};

// ---------------------------------------------------------------- 待审批队列

async function loadApprovals() {
  const { pending } = await api('/api/approvals');
  const list = Array.isArray(pending) ? pending : [];
  bumpCount($('pending-count'), list.length);
  $('stage')?.classList.toggle('has-approvals', list.length > 0);
  const box = $('approvals');
  if (!list.length) {
    box.innerHTML = `<div class="approval-empty">
      <div class="ae-icon" aria-hidden="true">✓</div>
      <div class="ae-title">没有待批准的不可逆动作</div>
      <div class="ae-sub">讨论产出的只读 / 写入任务会直接执行。</div>
    </div>`;
    return;
  }
  box.innerHTML = list.map((a) => `
    <div class="card approval" data-task="${esc(a.taskId)}" data-session="${esc(a.sessionId)}">
      <div class="head">
        <div style="flex:1">
          <div class="title">${esc(a.title)}</div>
          <div class="sub">
            <span class="mono">${esc(a.taskId)}</span> · 权限 <b>${esc(a.permissionNeeded)}</b>
            · 会话 ${esc(a.sessionId)} · 提请于 ${fmtTime(a.requestedAt)}
          </div>
          <div class="brief">${esc(a.brief || '（无指令描述）')}</div>
          <div class="sub" style="margin-top:6px">
            产物 <span class="fp">${esc(a.outputPath)}</span><br>
            指纹 <span class="fp">${esc(a.fingerprint)}</span> · 批准时校验，内容被改动则拒绝执行
          </div>
          <div class="acts">
            <button class="primary" data-act="approve">批准并续跑</button>
            <button class="danger" data-act="reject">拒绝</button>
            <button class="ghost" data-act="route">路由预览</button>
            <button class="ghost" data-act="open">打开会话</button>
          </div>
        </div>
      </div>
      <div class="route-slot"></div>
    </div>`).join('');
  markNew(box, '.approval', (el) => `${el.dataset.session}|${el.dataset.task}`, seenIds.approvals, MOTION_BUDGET.approval);
}

async function decide(sessionId, taskIds, decision) {
  if (busy) return;
  busy = true;
  // 只禁用当前这张批准卡里的按钮：全量 disable 会把本该禁用的按钮（如提交中）一起放开
  const scope = document.querySelector('.approval[data-session="' + CSS.escape(sessionId) + '"]') ?? document;
  const touched = [];
  scope.querySelectorAll('button').forEach((b) => { if (!b.disabled) { touched.push(b); b.disabled = true; } });
  toast(decision === 'approve' ? '已提交批准，正在续跑…' : '已提交拒绝…');
  try {
    const r = await api('/api/decide', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId, taskIds, decision, decidedBy: 'panel' }),
    });
    const ok = (r.results || []).filter((x) => x.accepted).length;
    toast(`续跑完成：${ok}/${(r.results || []).length} 通过验收` + (r.pendingApprovals ? `，仍有 ${r.pendingApprovals} 条待批准` : ''));
    await refreshAll();
  } catch (e) {
    toast('失败：' + e.message, true);
  } finally {
    busy = false;
    touched.forEach((b) => { b.disabled = false; });   // 只恢复自己动过的
  }
}

$('approvals').addEventListener('click', async (ev) => {
  const btn = ev.target.closest('button[data-act]');
  if (!btn) return;
  const card = btn.closest('.approval');
  const sessionId = card.dataset.session;
  const taskId = card.dataset.task;
  const act = btn.dataset.act;

  if (act === 'approve') return decide(sessionId, [taskId], 'approve');
  if (act === 'reject') return decide(sessionId, [taskId], 'reject');
  if (act === 'open') { current = sessionId; currentTab = 'tasks'; return refreshAll(); }

  if (act === 'route') {
    const slot = card.querySelector('.route-slot');
    if (slot.dataset.on === '1') { slot.innerHTML = ''; slot.dataset.on = '0'; return; }
    slot.innerHTML = '<div class="route-box" style="margin:10px 14px">计算中…</div>';
    slot.dataset.on = '1';
    try {
      const d = await api(`/api/route?id=${encodeURIComponent(sessionId)}&taskId=${encodeURIComponent(taskId)}`);
      slot.innerHTML = `<div class="route-box" style="margin:10px 14px">${renderRoute(d)}</div>`;
    } catch (e) {
      slot.innerHTML = `<div class="route-box" style="margin:10px 14px;color:var(--bad-text)">${esc(e.message)}</div>`;
    }
  }
});

function renderRoute(d) {
  const num = (v, digits = 0) => {
    const n = Number(v);
    return Number.isFinite(n) ? n.toFixed(digits) : '—';   // 旧会话/手改文件里可能是字符串，toFixed 会抛
  };
  const rows = [];
  if (d.picked) {
    rows.push(`<div class="route-row pick">
      <span class="id">→ ${esc(d.picked.driverId)}</span>
      <span class="num">${num(d.picked.score, 3)}</span>
      <span style="color:var(--muted)">将派给 · fit ${num(d.picked.fit)} · avail ${num(d.picked.availability)} · cost ${num(d.picked.cost)}
      ${d.picked.healthOk === false ? ' · <span style="color:var(--bad)">探活失败</span>' : ''}</span>
    </div>`);
  } else {
    rows.push('<div class="route-row rej"><span class="id">无可接单成员</span></div>');
  }
  // 中标者已在上面高亮，排名表里跳过，避免同一个 id 连出两行
  for (const c of d.ranked || []) {
    if (d.picked && c.driverId === d.picked.driverId) continue;
    rows.push(`<div class="route-row">
      <span class="id">${esc(c.driverId)}</span>
      <span class="num">${num(c.score, 3)}</span>
      <span style="color:var(--dim)">fit ${num(c.fit)} · avail ${num(c.availability)} · cost ${num(c.cost)}</span>
    </div>`);
  }
  for (const r of d.rejected || []) {
    rows.push(`<div class="route-row rej">
      <span class="id">${esc(r.driverId)}</span>
      <span class="num">—</span>
      <span style="color:var(--dim)">淘汰：${esc(r.reason)}</span>
    </div>`);
  }
  return `<div class="sub" style="margin-bottom:6px">打分 = fit×0.6 + availability×0.25 + cost×0.15，硬约束先淘汰</div>` + rows.join('');
}

// ---------------------------------------------------------------- 会话列表

/*
 * 会话列表分批渲染。
 * 一次 refreshAll 会把上百条会话拼成一个大字符串一次解析，实测 148 条时在
 * 2x + CPU 4x 下会打出 202ms 的长任务（启动动效正好撞在上面，画面冻住）。
 * 这里先铺首批，剩下的按帧追加，并把「谁是最新一次渲染」记在 generation 上：
 * 数据换代之后旧批次立刻停手，避免旧列表盖掉新列表。
 */
let sessionRenderGen = 0;
const SESSION_FIRST_BATCH = 48;
const SESSION_CHUNK = 24;
let sessionsExpanded = false;
let lastSessionRenderSig = '';
let lastSseActivityAt = 0;
const _sessionDisplayCache = new WeakMap();
let allSessions = [];
let sessionFilter = 'all';
let sessionQuery = '';
let leftCollapsed = false;
try { leftCollapsed = localStorage.getItem('collab.leftCollapsed') === '1'; } catch {}
let boardCompact = false;
try { boardCompact = localStorage.getItem('collab.boardCompact') === '1'; } catch {}

function isEmptySystemDir(s) {
  const c = s?.counts || {};
  return !String(s?.objective || '').trim() && !s?.startedAt && !c.total && !s?.pendingApprovals && !s?.hasSummary;
}
function isSessionRunning(s) {
  return Boolean(s?.running && !isEmptySystemDir(s));
}
function isSessionAttn(s) {
  if (isEmptySystemDir(s)) return false;
  const c = s?.counts || {};
  return Boolean(s?.pendingApprovals || c.failed || c.blocked || s?.running || !c.accepted);
}
function isSessionOkOnly(s) {
  const c = s?.counts || {};
  return Boolean(c.accepted && !isSessionAttn(s));
}
function fmtShortTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function sessionFieldSig(s) {
  const c = s?.counts || {};
  return `${s?.id ?? ''}|${s?.objective ?? ''}|${s?.startedAt ?? ''}|${c.total ?? 0},${c.accepted ?? 0},${c.pending ?? 0},${c.blocked ?? 0},${c.failed ?? 0}|${s?.pendingApprovals ?? 0}|${s?.hasSummary ? 1 : 0}|${s?.running ? 1 : 0}`;
}
function getSessionDisplayCached(s) {
  if (!s || typeof s !== 'object') {
    const info = parseSessionDisplay(s);
    return { info, hay: `${info.title} ${info.metaLabel} ${s?.objective || ''} ${s?.id || ''}`.toLowerCase() };
  }
  const sig = sessionFieldSig(s);
  const hit = _sessionDisplayCache.get(s);
  if (hit && hit.sig === sig) return hit;
  const info = parseSessionDisplay(s);
  const rec = { sig, info, hay: `${info.title} ${info.metaLabel} ${s.objective || ''} ${s.id || ''}`.toLowerCase() };
  _sessionDisplayCache.set(s, rec);
  return rec;
}
function parseSessionDisplay(s) {
  const id = String(s?.id || '');
  const rawObj = String(s?.objective || '').trim();
  const roundMatch = id.match(/-r(\d+)$/i);
  const round = roundMatch ? Number(roundMatch[1]) : null;
  const sysDir = isEmptySystemDir(s);

  let kind = 'task';
  let metaLabel = '协作派单';
  let shortTag = '派单';
  let body = rawObj;

  const roomMatch = rawObj.match(/^会议厅\s+([^\s：:]+)[：:]\s*([\s\S]*)$/);
  if (roomMatch) {
    const roomKey = roomMatch[1];
    body = roomMatch[2].trim();
    kind = 'room';
    let mode = '会议讨论';
    let shortMode = '会议';
    if (/roundtable/i.test(roomKey)) { mode = '圆桌讨论'; shortMode = '圆桌'; }
    else if (/direct/i.test(roomKey)) { mode = '直聊'; shortMode = '直聊'; }
    else if (/quick/i.test(roomKey)) { mode = '快聊'; shortMode = '快聊'; }
    else if (/werewolf/i.test(roomKey)) { mode = '狼人杀'; shortMode = '狼人杀'; }
    metaLabel = round ? `${mode} · 第 ${round} 轮` : mode;
    shortTag = round ? `${shortMode} R${round}` : shortMode;
    if (/^会议厅真实运行[。.]?$/.test(body)) {
      const cleanKey = roomKey.replace(/^live-/i, '').replace(/-\d{10,}$/, '');
      body = cleanKey ? `会议厅联调 · ${cleanKey}` : '会议厅联调';
    }
  } else if (sysDir) {
    kind = 'sysdir';
    metaLabel = '记录目录';
    shortTag = '目录';
    body = id;
  } else {
    const hay = `${id} ${rawObj}`;
    if (/代码审查|动效审查|code-review|review-impl|审查提交/i.test(hay)) {
      kind = 'review'; metaLabel = '代码审查'; shortTag = '审查';
    } else if (/review|审查|复核|复审|评审/i.test(hay)) {
      kind = 'review'; metaLabel = '方案复核'; shortTag = '复核';
    } else if (/approval|审批/i.test(hay)) {
      kind = 'approval'; metaLabel = '审批验证'; shortTag = '审批';
    } else if (/bind|绑定/i.test(hay)) {
      kind = 'bind'; metaLabel = '会话绑定'; shortTag = '绑定';
    }
  }

  let title = body;
  if (!sysDir && title) {
    // 取首段主旨，去除冗长背景/现状与模板引导词
    title = title.split(/\r?\n/).map((l) => l.trim()).find(Boolean) || title;
    title = title.replace(/^议题[：:]\s*/, '');
    title = title.replace(/(?:每人一句话(?:表态)?\s*[—\-–：:]+\s*|两个座位轮流说[：:]\s*|两位成员各用一句话介绍[：:]\s*)/g, '');
    const cut = title.search(/(?:\s+|[。！？；])\s*(?:现状|背景|已落地的实现|用户[^：:]{0,6}的原话|同时保留)[：:]/);
    if (cut > 0) title = title.slice(0, cut);
    title = title.replace(/[？?。.]?\s*(?:你赞成吗|你赞成还是反对)?[？?]?\s*(?:请)?(?:给?一个理由|说明理由)[。.]?$/, '');
    title = title.replace(/\s+/g, ' ').replace(/[：:；;，,、—\-–。]+$/, '').trim();
  }
  if (title === '显式任务清单派单') {
    const suffix = id.replace(/^\d{8,17}-/, '').trim();
    if (suffix && suffix !== id) title = suffix;
  }
  if (!title) {
    const fallback = rawObj.split(/\r?\n/).map((l) => l.trim()).find(Boolean);
    title = fallback || id.replace(/^\d{8,17}-/, '') || id;
  }
  return { title, metaLabel, shortTag, kind, isSysDir: sysDir, rawTitle: rawObj || id };
}
function syncStageClasses() {
  const st = $('stage');
  const hasCur = Boolean(current);
  st?.classList.toggle('has-session', hasCur);
  st?.classList.toggle('left-collapsed', hasCur && leftCollapsed);
  if ($('btn-back-overview')) $('btn-back-overview').hidden = !hasCur;
  if ($('btn-collapse-left')) $('btn-collapse-left').hidden = !hasCur;
  if ($('btn-expand-left')) $('btn-expand-left').hidden = !(hasCur && leftCollapsed);
  if ($('btn-board-overview')) $('btn-board-overview').hidden = !(hasCur && leftCollapsed);
  const bp = $('board-pane');
  if (bp) bp.classList.toggle('is-compact', hasCur && boardCompact);
  const tb = $('btn-toggle-board');
  if (tb) {
    tb.hidden = !hasCur;
    tb.textContent = boardCompact ? '展开看板' : '收起看板';
  }
  if (!hasCur && $('detail-section')) $('detail-section').hidden = true;
}

function sessionRowHtml(s) {
  const c = s.counts || {};
  const info = getSessionDisplayCached(s).info;
  const pills = [];
  if (s.pendingApprovals) pills.push(`<span class="pill warn">待批 ${s.pendingApprovals}</span>`);
  if (c.accepted) pills.push(`<span class="pill ok">通过 ${c.accepted}/${c.total ?? c.accepted}</span>`);
  if (c.failed) pills.push(`<span class="pill bad">未过 ${c.failed}</span>`);
  if (c.blocked) pills.push(`<span class="pill warn">受阻 ${c.blocked}</span>`);
  if (c.skipped) pills.push(`<span class="pill">跳过 ${c.skipped}</span>`);
  if (isSessionRunning(s)) pills.push('<span class="pill">运行中</span>');

  let cls = 'session';
  if (s.id === current) cls += ' active';
  if (info.isSysDir) cls += ' is-sysdir';
  else if (isSessionAttn(s)) {
    cls += ' is-attn';
    if (c.failed) cls += ' is-bad';
    else if (s.pendingApprovals || c.blocked) cls += ' is-warn';
    else if (isSessionRunning(s)) cls += ' is-run';
  } else {
    cls += ' is-ok';
  }

  const tip = [info.rawTitle, info.metaLabel, s.startedAt ? fmtTime(s.startedAt) : '', `ID：${s.id}`]
    .filter(Boolean).join('\n');
  const shortTime = fmtShortTime(s.startedAt);
  const fullTime = s.startedAt ? fmtTime(s.startedAt) : '';

  return `<div class="${cls}" data-id="${esc(s.id)}" title="${esc(tip)}" role="button" tabindex="0" aria-current="${s.id === current ? 'true' : 'false'}">
      <span class="obj">${esc(info.title)}</span>
      <span class="s2">${pills.join(' ')}</span>
      <span class="s3"><span class="time" title="${esc(fullTime)}">${esc(shortTime)}</span><span class="stag" title="${esc(info.metaLabel)}">${esc(info.shortTag)}</span><span class="sid smeta" title="会话 ID：${esc(s.id)}">${esc(info.metaLabel)}</span></span>
    </div>`;
}

function updateSessionFilterCounts() {
  const total = allSessions.length;
  let attn = 0, run = 0, ok = 0;
  for (const s of allSessions) {
    if (isSessionRunning(s)) run++;
    if (isSessionAttn(s)) attn++;
    else if (isSessionOkOnly(s)) ok++;
  }
  if ($('sf-n-all')) $('sf-n-all').textContent = total;
  if ($('sf-n-attn')) $('sf-n-attn').textContent = attn;
  if ($('sf-n-run')) $('sf-n-run').textContent = run;
  if ($('sf-n-ok')) $('sf-n-ok').textContent = ok;
  for (const b of document.querySelectorAll('#session-filters .sf-btn')) {
    const on = b.dataset.sf === sessionFilter;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  }
  const clr = $('session-search-clear');
  if (clr) clr.hidden = !sessionQuery;
}

function renderSessions() {
  syncStageClasses();
  updateSessionFilterCounts();
  $('session-count').textContent = allSessions.length;
  const box = $('sessions');
  if (!allSessions.length) {
    lastSessionRenderSig = '__empty__';
    box.innerHTML = '<div class="empty">还没有会话。点右上角「新建协作」派一单，或跑 <code>node src/cli.mjs demo</code>。</div>';
    return;
  }
  const tokens = sessionQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
  let list = allSessions.filter((s) => {
    if (sessionFilter === 'attn' && !isSessionAttn(s)) return false;
    if (sessionFilter === 'run' && !isSessionRunning(s)) return false;
    if (sessionFilter === 'ok' && !isSessionOkOnly(s)) return false;
    if (tokens.length) {
      const { hay } = getSessionDisplayCached(s);
      for (const tok of tokens) { if (!hay.includes(tok)) return false; }
    }
    return true;
  });
  // 未选会话时三段排序：需关注 → 已通过 → 空记录目录（目录沉底不扰视）
  if (!current && sessionFilter === 'all' && !tokens.length) {
    const attn = [], okList = [], sysList = [];
    for (const s of list) {
      if (isEmptySystemDir(s)) sysList.push(s);
      else if (isSessionAttn(s)) attn.push(s);
      else okList.push(s);
    }
    list = attn.concat(okList, sysList);
  }
  if (!list.length) {
    const emptySig = `__nomatch__|${sessionFilter}|${sessionQuery}`;
    if (lastSessionRenderSig === emptySig) return;
    lastSessionRenderSig = emptySig;
    box.innerHTML = '<div class="empty">没有匹配的会话。试试清空搜索或切换筛选条件。</div>';
    return;
  }
  // 首屏限渲染前 48 张卡片（展开态保留全量；当前选中项超出上限时保留可见）
  let visible = list;
  let remaining = 0;
  if (!sessionsExpanded && !tokens.length && list.length > SESSION_FIRST_BATCH) {
    visible = list.slice(0, SESSION_FIRST_BATCH);
    if (current && !visible.some((s) => s.id === current)) {
      const sel = list.find((s) => s.id === current);
      if (sel) visible = visible.concat(sel);
    }
    remaining = Math.max(0, list.length - visible.length);
  }
  // 渲染签名短路：列表顺序、关键状态与视图筛选完全一致时 0 次 DOM 写入
  const parts = [`${sessionFilter}|${sessionQuery}|${current ?? ''}|${sessionsExpanded ? 1 : 0}|${remaining}|${list.length}`];
  for (const s of visible) {
    const c = s.counts || {};
    parts.push(`${s.id}:${c.accepted ?? 0},${c.failed ?? 0},${c.blocked ?? 0},${c.pending ?? 0},${s.pendingApprovals ?? 0},${s.running ? 1 : 0}`);
  }
  const nextSig = parts.join(';');
  if (nextSig === lastSessionRenderSig) return;
  lastSessionRenderSig = nextSig;

  const gen = ++sessionRenderGen;
  const moreBtnHtml = (sessionsExpanded && list.length > SESSION_FIRST_BATCH && !tokens.length)
    ? `<div class="sessions-more-wrap"><button type="button" class="sessions-more-btn" data-sessions-toggle="collapse">收起部分（保留前 ${SESSION_FIRST_BATCH} 条）</button></div>`
    : (remaining > 0 ? `<div class="sessions-more-wrap"><button type="button" class="sessions-more-btn" data-sessions-toggle="expand">显示更多（剩余 ${remaining} 条）</button></div>` : '');
  const first = visible.slice(0, SESSION_FIRST_BATCH);
  box.innerHTML = first.map(sessionRowHtml).join('') + (first.length >= visible.length ? moreBtnHtml : '');
  let i = first.length;
  const finish = () => {
    if (first.length < visible.length && moreBtnHtml) box.insertAdjacentHTML('beforeend', moreBtnHtml);
    markNew(box, '.session', (el) => el.dataset.id, seenIds.sessions, MOTION_BUDGET.session);
  };
  if (i >= visible.length) { finish(); return; }
  const pump = () => {
    if (gen !== sessionRenderGen) return;
    if (i >= visible.length) { finish(); return; }
    const batch = visible.slice(i, i + SESSION_CHUNK);
    i += SESSION_CHUNK;
    box.insertAdjacentHTML('beforeend', batch.map(sessionRowHtml).join(''));
    if (i < visible.length) requestAnimationFrame(pump);
    else finish();
  };
  requestAnimationFrame(pump);
}

async function loadSessions() {
  const { sessions } = await api('/api/sessions');
  allSessions = Array.isArray(sessions) ? sessions : [];
  renderSessions();
}

let sessionSearchTimer = null;
$('session-filters')?.addEventListener('click', (ev) => {
  const btn = ev.target.closest('button.sf-btn');
  if (!btn) return;
  sessionFilter = btn.dataset.sf || 'all';
  renderSessions();
});
$('session-search')?.addEventListener('input', (ev) => {
  sessionQuery = ev.target.value || '';
  if ($('session-search-clear')) $('session-search-clear').hidden = !sessionQuery;
  clearTimeout(sessionSearchTimer);
  sessionSearchTimer = setTimeout(renderSessions, 120);
});
$('session-search-clear')?.addEventListener('click', () => {
  clearTimeout(sessionSearchTimer);
  sessionQuery = '';
  if ($('session-search')) { $('session-search').value = ''; $('session-search').focus(); }
  renderSessions();
});
function goOverview() {
  current = null;
  detailData = null;
  syncStageClasses();
  renderSessions();
  renderBoard();
}
$('btn-back-overview')?.addEventListener('click', goOverview);
$('btn-board-overview')?.addEventListener('click', goOverview);
$('btn-collapse-left')?.addEventListener('click', () => {
  leftCollapsed = true;
  try { localStorage.setItem('collab.leftCollapsed', '1'); } catch {}
  syncStageClasses();
});
$('btn-expand-left')?.addEventListener('click', () => {
  leftCollapsed = false;
  try { localStorage.setItem('collab.leftCollapsed', '0'); } catch {}
  syncStageClasses();
});
$('btn-toggle-board')?.addEventListener('click', () => {
  boardCompact = !boardCompact;
  try { localStorage.setItem('collab.boardCompact', boardCompact ? '1' : '0'); } catch {}
  syncStageClasses();
});
syncStageClasses();

$('sessions').addEventListener('click', (ev) => {
  const moreBtn = ev.target.closest('button[data-sessions-toggle]');
  if (moreBtn) {
    sessionsExpanded = moreBtn.dataset.sessionsToggle === 'expand';
    renderSessions();
    return;
  }
  const row = ev.target.closest('.session');
  if (!row) return;
  current = row.dataset.id;
  currentTab = 'tasks';
  refreshAll();
});

// 会话行是 div：Enter/Space 等同点击，键盘也能切会话
$('sessions').addEventListener('keydown', (ev) => {
  if (ev.key !== 'Enter' && ev.key !== ' ') return;
  const row = ev.target.closest?.('.session');
  if (!row) return;
  ev.preventDefault();
  row.click();
});

// ---------------------------------------------------------------- 详情

async function loadDetail() {
  if (!current) { detailData = null; return; }
  const sid = current;   // 请求发出时选中的会话；返回时若已切走就丢弃，避免旧响应盖掉新会话
  const sec = $('detail-section');
  sec.hidden = false;
  const box = $('detail');
  // 自动刷新会把详情整块重绘。留言框里没发出去的内容、光标位置和动态列表的滚动位置要留着，
  // 否则留言打到一半就被清空（真机上每 5 秒刷新一次）。
  const noteText = $('note-text');
  const draft = {
    text: noteText?.value ?? '',
    by: $('note-by')?.value ?? '',
    focus: document.activeElement?.id ?? null,
    caret: noteText?.selectionStart ?? null,
    // 留言框收进 details 后，展开态也得跟着重绘一起留住，否则每 5 秒自己合上
    noteOpen: $('note-fold')?.open ?? false,
    // 动态列表的滚动位置在 .tab-body 上（.timeline 自身不再滚动，见样式里的说明）
    scroll: box.querySelector('.tab-body')?.scrollTop ?? null,
    ledgerScroll: ledgerListHost?.scrollTop ?? null,
    ledgerSid: ledgerListSession,
  };
  try {
    // 产物清单和会话详情一起拉：看板的「产物」角标现在按「文件真的在」判定，
    // 晚一步拉就会先用旧口径画一版，角标闪一下再消失。
    const [d] = await Promise.all([
      api('/api/session?id=' + encodeURIComponent(sid)),
      loadSessionArtifacts(sid),
    ]);
    if (sid !== current) return;   // 慢响应回来时用户已切走
    detailData = d;
    // 中途进入/刷新页面时 SSE 历史事件已错过：用账本尾播种运行态，看板不至于全落「待派」
    if (!d.results?.length && liveFor(current).size === 0) {
      for (const e of d.ledger ?? []) putLive(current, e);
    }
    // 等接口这段时间里用户可能刚点开留言框：重绘前再读一次，别把它合上
    if ($('note-fold')) draft.noteOpen = $('note-fold').open;
    disposeLedgerView();
    box.innerHTML = renderDetail(d);
    if (currentTab === 'ledger' && d.ledger?.length) {
      void mountLedgerView(d, draft.ledgerSid === sid ? draft.ledgerScroll : null);
    }
    syncArtEntry();
    // 有草稿、或本来是展开的，就保持展开；否则维持默认的收起态
    const fold = $('note-fold');
    if (fold) fold.open = draft.noteOpen || !!draft.text || draft.focus === 'note-text' || draft.focus === 'note-by';
    // 草稿恢复与当前标签页无关：重建后输入框都在 DOM 里，不恢复就等于切一次页签丢一次草稿
    if (draft.text || draft.focus === 'note-text' || draft.focus === 'note-by') {
      if ($('note-text') && draft.text) $('note-text').value = draft.text;
      if ($('note-by') && draft.by) $('note-by').value = draft.by;
      // 只把焦点还给留言框本身：以前按 activeElement.id 还原，刷新/配色按钮也会被强行拉焦点
      const target = (draft.focus === 'note-text' || draft.focus === 'note-by') ? $(draft.focus) : null;
      if (target) {
        target.focus();
        if (draft.focus === 'note-text' && draft.caret != null) { try { target.setSelectionRange(draft.caret, draft.caret); } catch { /* 不是文本框时忽略 */ } }
      }
    }
    if (draft.scroll != null) { const tb = box.querySelector('.tab-body'); if (tb) tb.scrollTop = draft.scroll; }
  } catch (e) {
    disposeLedgerView();
    detailData = null;
    box.innerHTML = `<div class="empty" style="color:var(--bad-text)">${esc(e.message)}</div>`;
  }
}

// ---------------------------------------------------------------- 会话产物（源头是 /api/artifacts，不经过 results）
// 上一版的教训：产物入口只挂在任务卡角标上，角标又依赖 results 里那条记录。
// 一条 results 对不上的会话（会议产物根本不进 results、跑失败停在 pending 的会话）
// 就会连一个产物按钮都没有——修复「写了」，用户看到的跟没修一样。
// 现在这条链路完全绕开 results：N 就是 artifacts 目录里实打实的文件数。
const artState = { id: null, ok: false, at: 0, files: [], bytes: 0, total: 0 };

function sizeText(n) {
  return n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`;
}

/** 拉某个会话的产物清单。服务端每次请求都实时扫盘，at 是这一次扫描的时刻。 */
async function loadSessionArtifacts(sid) {
  try {
    const p = await api('/api/artifacts?id=' + encodeURIComponent(sid));
    if (sid !== current) return artState;
    Object.assign(artState, {
      id: sid, ok: true, at: p.at ?? 0,
      files: Array.isArray(p.files) ? p.files : [], bytes: p.bytes ?? 0, total: p.total ?? (p.files ?? []).length,
    });
  } catch {
    if (sid === current) Object.assign(artState, { id: sid, ok: false, at: 0, files: [], bytes: 0, total: 0 });
  }
  return artState;
}

/** 产物按任务归堆：taskId → 文件数组。落盘但归不到任务的文件 taskId 为 null，不进这张表。 */
function artByTask() {
  const m = new Map();
  for (const f of artState.files) {
    if (!f.taskId) continue;
    if (!m.has(f.taskId)) m.set(f.taskId, []);
    m.get(f.taskId).push(f);
  }
  return m;
}

const artStamp = () => (artState.at ? new Date(artState.at).toLocaleTimeString('zh-CN', { hour12: false }) : '');

/** 详情区头部那个常驻入口：有产物才出现，文案带文件数和快照时刻。 */
function syncArtEntry() {
  const btn = $('art-entry');
  if (!btn) return;
  if (!artState.ok || !artState.files.length) { btn.hidden = true; return; }
  const stamp = artStamp();
  btn.hidden = false;
  btn.textContent = `产物 ${artState.files.length}${stamp ? ` · ${stamp}` : ''}`;
  btn.title = `本会话 ${artState.files.length} 个文件 · ${sizeText(artState.bytes)}${stamp ? ` · 快照 ${stamp}` : ''}`;
}

/** 产物清单 HTML：名字左、大小右，图片/PDF 可在线看，其余给下载。 */
function artListHtml() {
  const rows = artState.files.map((f) => {
    const href = `/api/artifact?id=${encodeURIComponent(artState.id)}&name=${encodeURIComponent(f.name)}&raw=1`;
    const tail = f.preview === 'inline'
      ? '" target="_blank" rel="noopener">查看</a>'
      : '&download=1" download>下载</a>';
    return `<li>
      <span class="nm mono" title="${esc(f.name)}${f.taskId ? ` · ${esc(f.taskId)}` : ''}">${esc(f.name)}</span>
      <span class="fp">${sizeText(f.size)}${f.taskId ? '' : ' · 未挂任务'}</span>
      <a href="${href}${tail}
    </li>`;
  }).join('');
  return rows
    ? `<ul class="art-all">${rows}</ul>`
    : '<div class="empty" style="padding:10px">这个会话还没有产物</div>';
}

/** 填#art-all 与计数行。抽屉首屏和任务抽屉用的是同一份数据、同一个函数。 */
function paintArtList() {
  const box = $('art-all');
  const countEl = $('art-all-count');
  if (artState.id !== current) {
    if (countEl) countEl.textContent = '';
    if (box) box.innerHTML = '<div class="empty" style="padding:10px">读取中…</div>';
    return;
  }
  const stamp = artStamp();
  if (countEl) {
    countEl.textContent = artState.files.length
      ? `${artState.files.length} 个 · ${sizeText(artState.bytes)}${stamp ? ` · ${stamp} 快照` : ''}` : '';
  }
  if (box) box.innerHTML = artListHtml();
}

/** 会话级产物抽屉：打开就是清单第一屏，不滚、不等任何请求。 */
function openArtDrawer() {
  if (!current) return;
  $('drawer-title').textContent = '本会话产物';
  setDrawer(true);
  const body = $('drawer-body');
  body.innerHTML = `
    <h4>本会话产物 <span id="art-all-count" class="fp"></span></h4>
    <div id="art-all"></div>
    <div class="sub" style="margin-top:8px">这是这个会话 artifacts 目录里实打实落盘的文件。要看某一条任务的正文和验收明细，点看板上那张任务卡。</div>`;
  paintArtList();
}

function renderDetail(d) {
  const c = d.counts || {};
  // 条数并进 tab 标签：原来动态区顶部有一行「共 N 条，新的在上」常驻 21px，
  // 现在改成 tab 上的计数徽标（和任务看板、任务执行用的是同一个 .count），排序说明进 title。
  const actN = (d.activity ?? []).length;
  const tabs = [
    ['tasks', '任务与验收'],
    ['activity', `动态<span class="count" title="共 ${actN} 条，新的在上">${actN}</span>`],
    ['ledger', '账本'],
    ['approvals', '批准记录'],
    ['plan', '讨论终稿'],
  ];
  const info = parseSessionDisplay(d);
  const head = `<div class="detail-head">
    <span class="obj" title="${esc(info.rawTitle)}">${esc(info.title)}</span>
    <span class="pill detail-meta" data-copy-id="${esc(d.id)}" title="点击复制会话 ID：${esc(d.id)}" role="button" tabindex="0">${esc(info.metaLabel)}</span>
    ${c.accepted ? `<span class="pill ok">通过 ${c.accepted}/${c.total}</span>` : ''}
    ${d.pending?.length ? `<span class="pill warn">待批 ${d.pending.length}</span>` : ''}
    ${autoReviewPill(d.autoReview)}
    <button class="ghost" id="art-entry" hidden title="本会话产物">产物</button>
    <button class="ghost" id="reload-detail">重新加载</button>
  </div>
  <div class="tabs" role="tablist">${tabs.map(([k, label]) => {
    const on = k === currentTab;
    // 真 button + roving tabindex：选中的 tabindex=0，其余 -1，靠左右方向键移动（见下面的 keydown）
    return `<button type="button" role="tab" class="tab${on ? ' on' : ''}" data-tab="${k}"
      aria-selected="${on}" aria-controls="tab-body" tabindex="${on ? 0 : -1}">${label}</button>`;
  }).join('')}</div>
  <div class="tab-body" id="tab-body" role="tabpanel">${renderTab(d)}</div>`;
  return head;
}

function renderTab(d) {
  if (currentTab === 'activity') {
    // 留言会写进动态，下一位成员接单时随进度摘要收到。署名只是提示，面板分不出是谁写的。
    // 整块收进 details：默认只占一行 summary，点开才见输入框（展开态由 loadDetail 的 draft 记住）。
    const noteBox = `<details class="note-fold" id="note-fold">
      <summary>给成员留言<span class="sub">最多 2000 字，会带给下一位接单的成员</span></summary>
      <div class="note-box">
        <input type="text" id="note-text" maxlength="2000" placeholder="说给正在执行或接下来接单的成员（最多 2000 字）">
        <input type="text" id="note-by" maxlength="40" placeholder="署名（可不填）" value="${esc(operatorName())}">
        <button class="primary" data-act="post-note">留言</button>
      </div>
    </details>`;
    // 「共 N 条，新的在上」已并进 tab 标签的计数徽标，「改动清单是自动采集的」放进 .timeline 的 title，
    // 动态区顶部不再有任何常驻说明行 —— 原来这两块加起来 21px，比一条动态的标题还高。
    return noteBox + renderTimeline(d.activity);
  }

  if (currentTab === 'ledger') {
    if (!d.ledger?.length) return '<div class="empty">账本为空</div>';
    const total = d.ledger.length;
    const capped = total > LEDGER_MAX_ITEMS ? `（虚拟化上限保留最新 ${LEDGER_MAX_ITEMS} 条）` : '（虚拟化滚动 · 点击行复制 JSON）';
    return `<div class="ledger-bounded-meta"><span>共 ${total} 条 ${capped}</span><span id="ledger-bounded-stats"></span></div>`
      + `<div class="ledger ledger-bounded" id="ledger-bounded-host" data-ledger-session="${esc(d.id)}" role="log" aria-label="会话账本日志"></div>`;
  }

  if (currentTab === 'approvals') {
    if (!d.approvals?.length) return '<div class="empty">没有不可逆动作，无需批准</div>';
    return `<table><thead><tr><th>状态</th><th>任务</th><th>权限</th><th>决定人</th><th>时间</th><th>指纹</th></tr></thead><tbody>
      ${d.approvals.map((a) => `<tr>
        <td>${a.status === 'pending' ? '<span class="pill warn">待批</span>'
          : a.status === 'approved' ? '<span class="pill ok">已批准</span>'
          : '<span class="pill bad">已拒绝</span>'}</td>
        <td>${esc(a.title)}<div class="fp">${esc(a.taskId)}</div></td>
        <td class="mono">${esc(a.permissionNeeded)}</td>
        <td>${esc(a.decidedBy || '—')}${a.note ? `<div class="fp">${esc(a.note)}</div>` : ''}</td>
        <td class="mono">${fmtTime(a.decidedAt || a.requestedAt)}</td>
        <td class="fp">${esc(a.fingerprint)}</td>
      </tr>`).join('')}
    </tbody></table>`;
  }

  if (currentTab === 'plan') {
    if (!d.plan) return '<div class="empty">本会话跳过了讨论</div>';
    return `<pre class="plan">${esc(d.plan)}</pre>`;
  }

  // tasks
  if (!d.results?.length) {
    return `<div class="empty">还没有结果${d.tasks?.length ? '（任务已拆解，执行中或中断）' : ''}</div>`;
  }
  const roleOf = new Map((d.tasks ?? []).map((t) => [t.taskId, t.role]));
  return `<table><thead><tr><th>#</th><th>任务</th><th>成员</th><th>路由分</th><th>状态</th><th>验收</th></tr></thead><tbody>
    ${d.results.map((r, i) => {
      const checks = (r.verification?.checks || []).map((c) =>
        `<li><span class="${c.ok ? 'y' : 'n'}">${c.ok ? '✓' : '✗'}</span> ${esc(c.name)}：${esc(c.detail)}</li>`).join('');
      return `<tr>
        <td class="mono">${i + 1}</td>
        <td>${esc(r.title)}<div class="fp">${esc(r.taskId)}${roleOf.get(r.taskId) ? ` · ${ROLE_LABEL[roleOf.get(r.taskId)] ?? ''}` : ''}</div>
          ${checks ? `<ul class="checks">${checks}</ul>` : ''}</td>
        <td class="mono">${esc(r.driverId || '—')}</td>
        <td class="mono">${r.routing?.score != null ? r.routing.score : '—'}</td>
        <td>${statusPill(r)}</td>
        <td style="color:var(--muted)">${esc(r.reason || '')}</td>
      </tr>`;
    }).join('')}
  </tbody></table>`;
}

$('detail').addEventListener('click', async (ev) => {
  const tab = ev.target.closest('.tab');
  if (tab) { currentTab = tab.dataset.tab; loadDetail(); return; }
  if (ev.target.id === 'reload-detail') loadDetail();
  if (ev.target.id === 'art-entry') { openArtDrawer(); return; }
  const copyEl = ev.target.closest?.('[data-copy-id]');
  if (copyEl) {
    const rawId = copyEl.dataset.copyId;
    try { await navigator.clipboard.writeText(rawId); toast(`已复制会话 ID：${rawId}`); }
    catch { toast(`会话 ID：${rawId}`); }
    return;
  }
  const review = ev.target.closest('button[data-act="open-review"]');
  if (review) { current = review.dataset.id; currentTab = 'tasks'; refreshAll(); return; }
  if (ev.target.closest('button[data-act="post-note"]')) postNote();
});

// 详情区 tab 的方向键：roving tabindex 下 Tab 键只进一次，左右键在 tab 之间移动。
// 只处理 #detail .tabs 里的 tab，抽屉的 .art-tabs 不走这条。
$('detail').addEventListener('keydown', (ev) => {
  if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft' && ev.key !== 'Home' && ev.key !== 'End') return;
  const cur = ev.target.closest?.('#detail .tabs .tab');
  if (!cur) return;
  const list = [...cur.closest('.tabs').querySelectorAll('.tab')];
  const i = list.indexOf(cur);
  const next = ev.key === 'Home' ? list[0]
    : ev.key === 'End' ? list[list.length - 1]
    : list[(i + (ev.key === 'ArrowRight' ? 1 : -1) + list.length) % list.length];
  ev.preventDefault();
  currentTab = next.dataset.tab;
  // loadDetail 会整块重建 DOM，重建后要把焦点放回新的选中 tab，否则焦点掉到 body 上
  Promise.resolve(loadDetail()).then(() => {
    $('detail').querySelector(`#detail .tabs .tab[data-tab="${currentTab}"]`)?.focus();
  });
});

/** 往当前会话留一条言。内容和署名原样交给接口，接口负责长度校验和落盘。 */
async function postNote() {
  const text = $('note-text')?.value.trim() ?? '';
  if (!text) { toast('留言内容不能为空', true); return; }
  const btn = $('detail').querySelector('button[data-act="post-note"]');
  if (btn) btn.disabled = true;
  try {
    await api('/api/session/notes', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId: current, text, by: $('note-by')?.value.trim() || '' }),
    });
    toast('已留言，下一位接单的成员会在指令开头看到');
    // 发出去的内容不再算草稿：先清空输入框，再重绘（重绘会把没发出去的草稿原样放回去）
    if ($('note-text')) $('note-text').value = '';
    await loadDetail();
  } catch (e) {
    toast('留言失败：' + e.message, true);
    if (btn) btn.disabled = false;
  }
}

// ---------------------------------------------------------------- S1 顶栏：连接模式 / 桌面占用

function renderConn() {
  const el = $('conn-mode');
  const map = { sse: ['SSE 实时', 'ok'], poll: ['5s 轮询', 'warn'], offline: ['离线', 'bad'] };
  const [label, cls] = map[connMode] ?? map.poll;
  el.textContent = label;
  el.className = 'pill ' + cls;
  markConn(el, cls);
}

function renderBanner() {
  const el = $('gui-banner');
  el.hidden = !lockInfo.busy;
  if (lockInfo.busy) {
    el.innerHTML = `<span>桌面占用中：GUI 派单串行，第二单会被 409 挡住</span>
      <span class="mono">${esc(lockInfo.driverId)}</span>
      <span>会话 <span class="mono">${esc(lockInfo.sessionId)}</span></span>
      <span>自 ${fmtTime(lockInfo.busySince)}</span>`;
  }
}

async function loadLock() {
  lockInfo = await api('/api/lock');
}

// ---------------------------------------------------------------- S1 看板

/** 列归属：results 是终态权威；运行态靠 SSE 账本推的 liveMap。
 *  设计稿（v3 第 1.3 节）：approval 单独进「待批准」列，「待验收」不再单列，verifying 留在「执行中」。 */
function columnOf(task, result, live) {
  if (result) {
    if (result.accepted) return 'done';
    if (result.status === 'pending') return 'await'; // 待批准
    return 'done'; // failed / rejected / aborted 都进已结束列，用红pill区分
  }
  const phase = live?.phase;
  if (phase === 'approval') return 'await';
  if (phase === 'running' || phase === 'verifying') return 'run';
  if (phase === 'accepted' || phase === 'rejected' || phase === 'failed' || phase === 'aborted') return 'done';
  return 'todo';
}

function renderBoard() {
  const box = $('board');
  $('board-session').textContent = current ?? '未选会话';
  const cols = [
    ['todo', '待派'], ['run', '执行中'], ['await', '待批准'], ['done', '已结束'],
  ];
  if (!detailData?.tasks?.length) {
    box.innerHTML = `<div class="board-empty">
      <div class="be-icon" aria-hidden="true"></div>
      <div class="be-title">${current ? '这个会话还没有任务' : '从左侧选一个会话'}</div>
      <div class="be-sub">${current ? '看板会显示每条任务的执行、验收和改动记录。' : '选中会话后查看任务看板；也可以直接新建一次协作。'}</div>
      <div class="be-actions"><button class="primary" data-act="empty-new">新建协作</button></div>
    </div>`;
    return;
  }
  const results = new Map((detailData.results ?? []).map((r) => [r.taskId, r]));
  const liveMap = liveFor(current);
  const changes = changesByTask(detailData.activity);
  const statusById = new Map([...results].map(([id, r]) => [id, r.status]));
  // 产物角标的口径：这个会话的产物清单已经拿到了，就按「文件真的在」判；没拿到（接口失败）才退回旧口径，
  // 免得一次网络抖动把所有角标都抹掉。
  const artFiles = (artState.ok && artState.id === current) ? artByTask() : null;
  const buckets = { todo: [], run: [], await: [], done: [] };
  for (const t of detailData.tasks) {
    const r = results.get(t.taskId);
    const live = liveMap.get(t.taskId);
    buckets[columnOf(t, r, live)].push({ t, r, live });
  }
  box.innerHTML = cols.map(([k, label]) => `
    <div class="bcol"><h3>${label}<span class="count">${buckets[k].length}</span></h3>
      <div class="body">${buckets[k].map(({ t, r, live }) => {
        const cls = r ? (r.accepted ? 'good' : (r.status === 'skipped' ? '' : (r.status === 'pending' || r.status === 'blocked' ? 'await' : 'bad')))
          : (live?.phase === 'running' || live?.phase === 'verifying' ? 'run' : (live?.phase === 'approval' ? 'await' : ''));
        const pill = r ? statusPill(r)
          : live?.phase === 'running' ? '<span class="pill">执行中</span>'
          : live?.phase === 'verifying' ? '<span class="pill warn">待验收</span>'
          : live?.phase === 'approval' ? '<span class="pill warn">待批准</span>'
          : '<span class="pill">待派</span>';
        // 依赖：还没结束的上游直接写在卡片上，不用点进抽屉才知道在等谁
        const depList = Array.isArray(t.dependsOn) ? t.dependsOn : [];
        const depChip = depList.length
          ? `<span class="pill" title="依赖：${esc(depList.join('、'))}">依赖 ${depList.length}</span>` : '';
        const waitingOn = r ? [] : depList.filter((id) => statusById.get(id) !== 'done');
        const waitChip = waitingOn.length
          ? `<span class="pill" title="上游还没结束">等 ${esc(waitingOn.join('、'))}</span>` : '';
        // 改动文件数来自任务结束时采集的记录；改了允许范围之外的文件时用黄色标出来
        const c = changes.get(t.taskId);
        const changed = c ? (c.collectError
          ? `<span class="chg" style="color:var(--bad-text)">改动：采集失败</span>`
          : `${c.files?.length ? `<span class="chg">改动 ${c.files.length} 个文件</span>` : ''}${c.outOfScope?.length ? `<span class="pill warn" title="${esc(c.outOfScope.slice(0, 20).join('、'))}">范围外 ${c.outOfScope.length}</span>` : ''}`) : '';
        // v10：产物角标改成按「文件真的在」判定。旧条件是「有 outputPath 且 results 状态不是 pending」，
        // 会议产物不进 results、173 条 outputPath 里还有 10 条压根没落盘——旧条件要么不亮，
        // 要么亮了点开 404。现在直接查 artifacts 清单里有没有这条任务的文件。
        const mine = artFiles ? artFiles.get(t.taskId) : null;
        const hasArt = artFiles
          ? Boolean(mine && mine.length)
          : (Boolean(t.outputPath) && Boolean(r && r.status !== 'pending'));
        const artChip = hasArt
          ? `<span class="pill ok art-chip" title="产物：${esc((mine && mine.length ? mine.map((f) => f.name).join('、') : '') || t.outputPath || '')}">产物${mine && mine.length > 1 ? ` ${mine.length}` : ''}</span>` : '';
        return `<div class="tcard ${cls}" data-task="${esc(t.taskId)}" role="button" tabindex="0" aria-label="任务 ${esc(t.taskId)}：${esc(t.title)}">
          <div class="t">${esc(t.title)}</div>
          <div class="s"><span class="mono">${esc(t.taskId)}</span>${pill}${artChip}${depChip}${waitChip}
            ${r?.driverId || live?.driverId ? `<span class="mono">${esc(r?.driverId || live?.driverId)}</span>` : ''}${changed}</div>
        </div>`;
      }).join('') || '<div class="bcol-empty">暂无任务</div>'}</div>
    </div>`).join('');
  markNew(box, '.tcard', (el) => `${current}|${el.dataset.task}`, seenIds.tasks, MOTION_BUDGET.task);
  markStatus(box);
}

// 任务卡是 div：Enter/Space 等同点击，键盘也能打开抽屉
$('board').addEventListener('keydown', (ev) => {
  if (ev.key !== 'Enter' && ev.key !== ' ') return;
  const card = ev.target.closest?.('.tcard');
  if (!card) return;
  ev.preventDefault();
  card.click();
});

$('board').addEventListener('click', (ev) => {
  if (ev.target.closest('[data-act="empty-new"]')) {
    document.querySelector('header [data-act="new-dispatch"]').click();
    return;
  }
  const card = ev.target.closest('.tcard');
  if (!card || !current) return;
  // 产物清单已经固定在抽屉第一屏，点角标不再需要「等抽屉渲染完再滚到锚点」——
  // 那一步在清单请求还没回来时会静默失败，用户停在顶部，看见的跟修之前一模一样。
  openDrawer(card.dataset.task)
    .catch((e) => toast('抽屉打开失败：' + (e?.message ?? e), true, 'bad'));
});

// ---------------------------------------------------------------- 编队泳道（借自 fleet.html）
// 数据来自 /api/fleet（只读，读最近若干会话的 ledger.jsonl，按成员归成泳道）。
// 与看板是两个维度：看板按状态分列回答「现在卡在哪」，编队按成员分行 + 时间横排回答「谁在干什么、跑了多久」。
let fleetData = null;
let fleetView = false;
let fleetWindow = 'all';
let fleetSelected = null;

const FLEET_STATUS = {
  done: '完成', rejected: '验收不通过', failed: '失败', blocked: '卡住',
  pending: '待批', unrouted: '没派出去', skipped: '跳过', running: '在跑',
};
const FLEET_LEGEND = [
  ['done', '完成'], ['failed', '失败 / 打回'], ['blocked', '卡住 / 待批'],
  ['running', '在跑'], ['skipped', '跳过'],
];

const pad2 = (n, w = 2) => String(n).padStart(w, '0');
const hhmmss = (ms) => { const d = new Date(ms); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`; };
const durText = (ms) => {
  if (ms == null || !Number.isFinite(ms)) return '—';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  return `${(ms / 60000).toFixed(1)}min`;
};

/** 时间窗：全部 / 近 2 小时 / 近 30 分钟。 */
function fleetRange() {
  if (!fleetData || fleetData.from == null) return null;
  const to = fleetData.to;
  if (fleetWindow === '2h') return [Math.max(fleetData.from, to - 2 * 3600 * 1000), to];
  if (fleetWindow === '30m') return [Math.max(fleetData.from, to - 30 * 60 * 1000), to];
  return [fleetData.from, Math.max(fleetData.to, fleetData.from + 60000)];
}

async function loadFleet() {
  if (!fleetView) return;
  try {
    fleetData = await api('/api/fleet?limit=120');
    renderFleet();
  } catch (e) {
    $('fleet').innerHTML = `<div class="fleet-empty" style="color:var(--bad-text)">读不到编队数据：${esc(e.message)}</div>`;
  }
}

function renderFleet() {
  const box = $('fleet');
  const r = fleetRange();
  if (!r || !fleetData?.lanes?.length) {
    box.innerHTML = '<div class="fleet-empty">还没有账本记录。<br>派一单之后这里就会长出泳道。</div>';
    return;
  }
  const [t0, t1] = r;
  const span = Math.max(t1 - t0, 1);
  const c = fleetData.counted || {};
  const ticks = [];
  for (let i = 0; i <= 6; i += 1) ticks.push(`<span style="left:${(i / 6) * 100}%">${hhmmss(t0 + (span * i) / 6)}</span>`);

  const lanes = fleetData.lanes.map((lane) => {
    const inWindow = lane.tasks.filter((t) => (t.end ?? t.start) >= t0 && t.start <= t1);
    const segs = inWindow.map((t, i) => {
      const start = Math.max(t.start, t0);
      // 没结束就取当前时间：在跑色带随时间自己变长，不需要定时器或动画
      const end = Math.max(t.end ?? Date.now(), start);
      const left = ((start - t0) / span) * 100;
      // 最小宽度双保险：JS 侧 0.12% 配 CSS min-width:3px，几十毫秒的任务也可见
      const width = Math.max(((end - start) / span) * 100, 0.12);
      const tip = `${lane.name}｜${FLEET_STATUS[t.status] ?? t.status}｜${hhmmss(t.start)}（${durText(t.ms)}）\n${t.sessionLabel ?? ''}`;
      // 稳定 id：差分标记靠它认「这次才出现」。没有它的话整块 innerHTML 重建会让入场动画每次刷新都重播。
      const fid = `${lane.name}|${t.taskId ?? t.sessionId ?? ''}|${t.start}`;
      // 呼吸点只给够宽的在跑色带：3px 的方块放不下 6px 的点，会溢出到轨道外
      const dot = t.status === 'running' && width >= 1.2 ? ' has-dot' : '';
      return `<button type="button" class="fleet-seg ${esc(t.status)}${dot}" style="left:${left}%;width:${width}%"
        data-lane="${esc(lane.name)}" data-i="${i}" data-fid="${esc(fid)}" title="${esc(tip)}" aria-label="${esc(tip)}"></button>`;
    }).join('');
    return `<div class="fleet-lane">
      <div class="fleet-head"><span class="nm" title="${esc(lane.name)}">${esc(lane.name)}</span>
        <span class="meta">${lane.tasks.length} 单 · 完成 ${lane.done} · 失败 ${lane.failed} · 均 ${durText(lane.avgMs)}</span></div>
      <div class="fleet-track">${segs}</div>
    </div>`;
  }).join('');

  const legend = FLEET_LEGEND.map(([k, label]) => `<span><i style="background:var(--${k === 'done' ? 'ok' : k === 'failed' ? 'bad' : k === 'blocked' ? 'warn' : k === 'running' ? 'run' : 'dim'})"></i>${label}</span>`).join('');
  const win = [['all', '全部'], ['2h', '近 2 小时'], ['30m', '近 30 分钟']]
    .map(([k, label]) => `<button type="button" data-fwin="${k}" class="${k === fleetWindow ? 'on' : ''}">${label}</button>`).join('');

  box.innerHTML = `<div class="fleet-legend">${legend}
      <span class="hint">横向一根时间轴，一行一个成员；点方块看详情</span>
      <span class="view-switch" style="margin-left:auto" role="group" aria-label="时间窗">${win}</span>
    </div>
    <div class="fleet-axis"><div></div><div class="ticks">${ticks.join('')}</div></div>
    ${lanes}
    <div class="fleet-detail" id="fleet-detail" hidden></div>
    <div class="fleet-legend" style="margin:10px 0 0"><span class="hint">${c.sessions ?? 0} 个会话 / ${c.tasks ?? 0} 单 · ${hhmmss(t0)} → ${hhmmss(t1)}（跨度 ${durText(span)}）</span></div>`;

  // 差分标记：只给这次新出现的方块加入场动画，预算 MOTION_BUDGET.fleet 个。
  // 不做这一步的话，自动刷新里每次 loadFleet 都会让全屏方块重播一遍，看起来是闪烁不是动效。
  markNew(box, '.fleet-seg', (el) => el.dataset.fid, seenIds.fleet, MOTION_BUDGET.fleet);
  box.querySelectorAll('.fleet-seg.is-new').forEach((el, n) => el.style.setProperty('--i', n));

  if (fleetSelected) showFleetDetail(fleetSelected);
}

function showFleetDetail(sel) {
  const lane = fleetData?.lanes?.find((l) => l.name === sel.lane);
  const t = lane?.tasks?.[sel.i];
  const box = $('fleet-detail');
  if (!box) return;
  if (!t) { box.hidden = true; return; }
  // 只有真的换了选中方块才重播淡入；自动刷新重建 DOM 时 sel 没变，不能每次都闪一下
  const changed = !fleetSelected || fleetSelected.lane !== sel.lane || fleetSelected.i !== sel.i;
  fleetSelected = sel;
  box.hidden = false;
  box.innerHTML = `<div class="ft">${esc(t.sessionLabel || t.sessionId || '（无标签）')}</div>
    <div class="fr">
      <span>状态 <b>${esc(FLEET_STATUS[t.status] ?? t.status)}</b></span>
      <span>成员 <b>${esc(t.driverId ?? '未指派')}</b></span>
      <span>耗时 <b>${esc(durText(t.ms))}</b></span>
      <span>开始 <b>${esc(hhmmss(t.start))}</b></span>
      <span>任务 <b>${esc(t.taskId ?? '—')}</b></span>
    </div>
    ${t.verdict ? `<div class="fv">结论：${esc(t.verdict)}</div>` : ''}`;
  if (changed) { box.classList.remove('is-in'); void box.offsetWidth; box.classList.add('is-in'); }
}

/** 视图切换：看板 <-> 编队。编队数据按需拉取，切回看板不丢看板状态。 */
function setFleetView(on) {
  fleetView = on;
  $('board').hidden = on;
  $('fleet').hidden = !on;
  $('view-board').classList.toggle('on', !on);
  $('view-fleet').classList.toggle('on', on);
  $('view-board').setAttribute('aria-pressed', String(!on));
  $('view-fleet').setAttribute('aria-pressed', String(on));
  if (on) loadFleet();
}

$('view-board').addEventListener('click', () => setFleetView(false));
$('view-fleet').addEventListener('click', () => setFleetView(true));

$('fleet').addEventListener('click', (ev) => {
  const win = ev.target.closest('[data-fwin]');
  if (win) { fleetWindow = win.dataset.fwin; fleetSelected = null; renderFleet(); return; }
  const seg = ev.target.closest('.fleet-seg');
  if (seg) showFleetDetail({ lane: seg.dataset.lane, i: Number(seg.dataset.i) });
});

// ---------------------------------------------------------------- S1 产物抽屉

// ---------------------------------------------------------------- 产物渲染（M3）

/**
 * 极简 Markdown：先转义再替换，禁原始 HTML；链接强制新窗口 + noopener。
 * 只支持标题、列表、代码块、行内代码、粗体、链接——够看报告，不追求完整语法。
 */
function renderMarkdown(src) {
  const inline = (s) => {
    const codes = [];
    // 先摘出行内代码占位，避免 ** / [link]() 改写破坏代码原文
    const protectedText = String(s ?? '').replace(/\u0000/g, '').replace(/`([^`]+)`/g, (_, code) => {
      const idx = codes.push(`<code>${esc(code)}</code>`) - 1;
      return `\u0000CODE_${idx}\u0000`;
    });
    return esc(protectedText)
      .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
      .replace(/\u0000CODE_(\d+)\u0000/g, (_, idx) => codes[Number(idx)] ?? '');
  };
  const lines = String(src ?? '').replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let inCode = false;
  let list = null; // 'ul' | 'ol'
  const closeList = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const line of lines) {
    if (/^```/.test(line.trim())) {
      closeList();
      if (inCode) { out.push('</code></pre>'); inCode = false; } else { out.push('<pre class="code"><code>'); inCode = true; }
      continue;
    }
    if (inCode) { out.push(esc(line)); continue; }
    const h = /^(#{1,4})\s+(.*)$/.exec(line);
    if (h) { closeList(); const n = h[1].length + 2; out.push(`<h${n}>${inline(h[2])}</h${n}>`); continue; }
    const ul = /^\s*[-*]\s+(.*)$/.exec(line);
    const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (ul || ol) {
      const kind = ul ? 'ul' : 'ol';
      if (list !== kind) { closeList(); out.push(`<${kind}>`); list = kind; }
      out.push(`<li>${inline((ul ?? ol)[1])}</li>`);
      continue;
    }
    closeList();
    if (!line.trim()) continue;
    out.push(`<p>${inline(line)}</p>`);
  }
  closeList();
  if (inCode) out.push('</code></pre>');
  return out.join('\n');
}

/** 统一 diff：按行着色，<details> 按文件折叠。 */
function renderDiff(payload) {
  if (!payload || payload.reason) {
    return `<div class="empty" style="padding:10px">${esc(payload?.message || payload?.reason || '没有可显示的 diff')}</div>`;
  }
  const files = Array.isArray(payload.files) ? payload.files : [];
  const body = files.map((f) => {
    const lines = String(f.diff ?? '').split('\n').map((line) => {
      let cls = '';
      if (line.startsWith('@@')) cls = 'hunk';
      else if (line.startsWith('+') && !line.startsWith('+++')) cls = 'add';
      else if (line.startsWith('-') && !line.startsWith('---')) cls = 'del';
      return `<span class="${cls}">${esc(line) || ' '}</span>`;
    }).join('');
    return `<details open><summary class="mono">${esc(f.path)}</summary><pre class="diff">${lines}</pre></details>`;
  }).join('');
  const note = payload.truncated ? '<div class="sub" style="color:var(--warn-text)">diff 已截断到 200KB</div>' : '';
  return `<div class="sub" style="color:var(--muted);margin-bottom:4px">基线：${esc(payload.base || 'git HEAD')}</div>${body}${note}`;
}

async function openDrawer(taskId) {
  const d = detailData;
  const task = d?.tasks?.find((t) => t.taskId === taskId);
  const result = d?.results?.find((r) => r.taskId === taskId);
  $('drawer-title').textContent = task?.title ?? taskId;
  setDrawer(true);
  const body = $('drawer-body');
  const checks = (result?.verification?.checks || []).map((c) =>
    `<li><span class="${c.ok ? 'y' : 'n'}">${c.ok ? '✓' : '✗'}</span> ${esc(c.name)}：${esc(c.detail)}</li>`).join('');
  // 这一条任务的动态：分派、改动、受阻、失败，以及别人针对这条任务留的言
  const records = (d?.activity ?? []).filter((r) => r.taskId === taskId);
  // 成员在聊天里回的原话（老会话没有这个字段，就整块不显示）
  const replyBlock = result?.reply
    ? '<h4>成员回复</h4><pre class="art">' + esc(result.reply) + '</pre>'
    : '';
  // 上下游：直接给可点的任务号，省得自己在看板里找
  const deps = Array.isArray(task?.dependsOn) ? task.dependsOn : [];
  const downstream = (d?.tasks ?? [])
    .filter((t) => Array.isArray(t.dependsOn) && t.dependsOn.includes(taskId))
    .map((t) => t.taskId);
  const jump = (id) => `<button class="link" data-jump="${esc(id)}">${esc(id)}</button>`;
  const relBlock = (deps.length || downstream.length)
    ? `<h4>上下游</h4><div class="sub">上游：${deps.length ? deps.map(jump).join('、') : '无'}　下游：${downstream.length ? downstream.map(jump).join('、') : '无'}</div>`
    : '';
  body.innerHTML = `
    <h4>本会话产物 <span id="art-all-count" class="fp"></span></h4>
    <div id="art-all"></div>
    <h4>验收明细</h4>
    ${checks ? `<ul class="checks">${checks}</ul>` : '<div class="empty" style="padding:10px">尚未验收（执行中或中断）</div>'}
    ${result?.reason ? `<div class="sub" style="color:var(--muted);margin-top:6px">${esc(result.reason)}</div>` : ''}
    ${replyBlock}
    ${relBlock}
    <h4>动态</h4><div class="sub" style="margin-bottom:4px">这条任务的分派、改动和留言，新的在上。整个会话的动态在会话详情的「动态」标签页</div>${renderTimeline(records)}
    <h4>产物 / 改动</h4>
    <div class="art-tabs" role="tablist" aria-label="产物视图">
      <button type="button" role="tab" id="art-tab-body" class="tab on" data-art="body"
        aria-selected="true" aria-controls="art-slot" tabindex="0">正文</button>
      <button type="button" role="tab" id="art-tab-diff" class="tab" data-art="diff"
        aria-selected="false" aria-controls="diff-slot" tabindex="-1">改动 diff</button>
    </div>
    <div id="art-slot" role="tabpanel" aria-labelledby="art-tab-body"><div class="empty" style="padding:10px">读取中…</div></div>
    <div id="diff-slot" role="tabpanel" aria-labelledby="art-tab-diff" hidden><div class="empty" style="padding:10px">读取中…</div></div>
    <h4>路由算式</h4><div id="route-slot"><div class="empty" style="padding:10px">计算中…</div></div>`;
  // 槽位节点在写 innerHTML 后立刻取：await 期间抽屉被切到别的任务，旧节点已脱离文档，
  // 后面对它的写入自然落空，不会把产物/路由写进另一条任务的抽屉
  const artSlot = $('art-slot');
  const routeSlot = $('route-slot');
  // v10：产物按扩展名分流。图片/PDF 走原始字节流直接渲染，其它二进制只给下载口，
  // 文本仍走 256KB 截断的预览通道（那条通道故意不解码二进制，别混用）。
  const outPath = String(task?.outputPath ?? '');
  const outExt = (/\.([a-z0-9]+)$/i.exec(outPath)?.[1] ?? '').toLowerCase();
  const RAW_URL = `/api/artifact?id=${encodeURIComponent(current)}&taskId=${encodeURIComponent(taskId)}&raw=1`;
  const DL_URL = RAW_URL + '&download=1';
  const INLINE_IMG_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp']);
  const BINARY_EXT = new Set(['zip', 'gz', 'tar', '7z', 'rar', 'exe', 'dll', 'so', 'dylib',
    'woff', 'woff2', 'ttf', 'otf', 'mp3', 'mp4', 'wav', 'avi', 'mov', 'bmp', 'ico', 'svg', 'html', 'htm']);
  const artKind = INLINE_IMG_EXT.has(outExt) ? 'img' : outExt === 'pdf' ? 'pdf' : '';
  const artBin = !artKind && BINARY_EXT.has(outExt);
  const artTools = outPath ? `<div class="art-tools">
      <a href="${DL_URL}" download>下载产物</a>
      <button type="button" class="plain" data-copy="${esc(outPath)}">复制路径</button>
      <span class="path mono">${esc(outPath)}</span>
    </div>` : '';
  const [art, route] = await Promise.allSettled([
    artKind || artBin
      ? Promise.resolve({ bypass: true })
      : fetch(`/api/artifact?id=${encodeURIComponent(current)}&taskId=${encodeURIComponent(taskId)}`).then(async (res) => {
        const text = await res.text();
        if (!res.ok) {
          let msg = text;
          try { msg = JSON.parse(text).error; } catch { /* 保留原文 */ }
          throw new Error(`${res.status} ${msg}`);
        }
        return { text, truncated: res.headers.get('x-truncated') === '1' };
      }),
    // 历史任务用 results 里冻结的路由算式；实时 /api/route 只作无结果时的预览兜底
    // （load 是进程内累计量，事后重算会和当时派单不符）。
    result?.routing
      ? Promise.resolve({
          picked: {
            driverId: result.routing.driverId, score: result.routing.score, fit: result.routing.fit,
            availability: result.routing.availability, cost: result.routing.cost,
          },
          ranked: result.routing.candidates, rejected: result.routing.rejected, frozen: true,
        })
      : api(`/api/route?id=${encodeURIComponent(current)}&taskId=${encodeURIComponent(taskId)}`),
  ]);
  if (artSlot) {
    const isMd = /\.md$/i.test(task?.outputPath ?? '');
    if (artKind === 'img') {
      artSlot.innerHTML = artTools + `<img class="art-img" src="${RAW_URL}" alt="${esc(outPath)}">`;
    } else if (artKind === 'pdf') {
      artSlot.innerHTML = artTools + `<iframe class="art-pdf" src="${RAW_URL}" title="产物预览"></iframe>`;
    } else if (artBin) {
      artSlot.innerHTML = artTools + `<div class="empty" style="padding:10px">${esc(outExt)} 不在浏览器里预览，点上面「下载产物」拿原文件</div>`;
    } else {
      artSlot.innerHTML = artTools + (art.status === 'fulfilled'
        ? (isMd
          ? `<div class="md-body">${renderMarkdown(art.value.text)}</div>`
          : `<pre class="art">${esc(art.value.text)}</pre>`)
          + (art.value.truncated ? '<div class="sub" style="color:var(--warn-text)">已截断到 256KB（X-Truncated: 1）</div>' : '')
        : `<div class="empty" style="padding:10px;color:var(--bad-text)">${esc(art.reason?.message ?? art.reason)}</div>`);
    }
  }
  // 本会话产物清单已经固定在抽屉第一屏（见 openArtDrawer 同一份数据）。
  // 这里不再单独请求一次接口：loadDetail 已经把 artState 填好，重扫只会让「角标数」和「清单数」对不上。
  paintArtList();

  if (routeSlot) {
    // 渲染失败也要给结论，别让槽位永远停在「计算中…」
    let routeHtml;
    try {
      routeHtml = route.status === 'fulfilled'
        ? `<div class="route-box">${renderRoute(route.value)}</div>${route.value.frozen ? '' : '<div class="sub" style="color:var(--muted)">实时预览：该任务尚无结果，算式随当前负载变化</div>'}`
        : `<div class="empty" style="padding:10px;color:var(--bad-text)">${esc(route.reason?.message ?? route.reason)}</div>`;
    } catch (error) {
      routeHtml = `<div class="empty" style="padding:10px;color:var(--bad-text)">路由算式渲染失败：${esc(error?.message ?? error)}</div>`;
    }
    routeSlot.innerHTML = routeHtml;
  }

  // 产物两个标签：正文 / 改动 diff。diff 懒加载，没点就不跑 git。
  const artTabs = [...body.querySelectorAll('[data-art]')];
  const diffSlot = $('diff-slot');
  let diffLoaded = false;
  /** 切产物 tab：同步 on 类、aria-selected 和 roving tabindex，再切两个槽位的显隐。 */
  const selectArt = (btn) => {
    const toDiff = btn.dataset.art === 'diff';
    artTabs.forEach((b) => {
      const on = b === btn;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
    });
    if (artSlot) artSlot.hidden = toDiff;
    if (diffSlot) diffSlot.hidden = !toDiff;
    return toDiff;
  };
  artTabs.forEach((btn) => {
    btn.onclick = async () => {
      const toDiff = selectArt(btn);
      if (!toDiff || diffLoaded) return;
      diffLoaded = true;
      diffSlot.innerHTML = '<div class="empty" style="padding:10px">读取中…</div>';
      try {
        const data = await api(`/api/artifact?id=${encodeURIComponent(current)}&taskId=${encodeURIComponent(taskId)}&mode=diff`);
        diffSlot.innerHTML = renderDiff(data);
      } catch (error) {
        diffSlot.innerHTML = `<div class="empty" style="padding:10px;color:var(--bad-text)">${esc(error.message)}</div>`;
      }
    };
    // roving tabindex：Tab 键只进一次，左右键在两个 tab 之间移动，Home/End 跳首尾
    btn.onkeydown = (ev) => {
      if (ev.key !== 'ArrowRight' && ev.key !== 'ArrowLeft' && ev.key !== 'Home' && ev.key !== 'End') return;
      ev.preventDefault();
      const i = artTabs.indexOf(btn);
      const next = ev.key === 'Home' ? artTabs[0]
        : ev.key === 'End' ? artTabs[artTabs.length - 1]
        : artTabs[(i + (ev.key === 'ArrowRight' ? 1 : -1) + artTabs.length) % artTabs.length];
      next.focus();
      next.click();
    };
  });
  // 上下游跳转
  body.querySelectorAll('[data-jump]').forEach((el) => {
    el.onclick = () => openDrawer(el.dataset.jump).catch((e) => toast('抽屉打开失败：' + (e?.message ?? e), true, 'bad'));
  });
  // 复制产物绝对路径：用户接下来多半要粘进终端或资源管理器，别让他手抄
  body.querySelectorAll('[data-copy]').forEach((el) => {
    el.onclick = async () => {
      const text = el.dataset.copy ?? '';
      try {
        await navigator.clipboard.writeText(text);
        toast('已复制路径');
      } catch {
        // 无剪贴板权限（非安全上下文）时退化为选中，至少不用手抄
        const r = document.createRange();
        r.selectNodeContents(el.closest('.art-tools')?.querySelector('.path') ?? el);
        const s = getSelection();
        s.removeAllRanges();
        s.addRange(r);
        toast('已选中路径，按 Ctrl+C 复制', true);
      }
    };
  });
}

let drawerTimer = null;      // 抽屉退出的兜底定时器
let drawerDone = null;       // 抽屉退出的 animationend 监听
let drawerOpener = null;     // 打开抽屉前的焦点元素，关闭时归还

/** 关抽屉后把焦点还给打开它的那张卡，键盘用户不会掉到 body 上 */
function restoreDrawerFocus() {
  const el = drawerOpener;
  drawerOpener = null;
  if (el && el.isConnected && typeof el.focus === 'function') el.focus();
}

function setDrawer(open) {
  const d = $('drawer');
  const mask = $('drawer-mask');
  // 每次切换先撤掉上一次的退出监听与兜底，否则「关掉又马上重开」会被旧定时器/旧监听关回去
  if (drawerTimer) { clearTimeout(drawerTimer); drawerTimer = null; }
  if (drawerDone) { d.removeEventListener('animationend', drawerDone); drawerDone = null; }
  if (open) {
    if (d.hidden) drawerOpener = document.activeElement;
    d.classList.remove('is-closing');
    mask.classList.remove('is-closing');
    d.hidden = false;
    mask.hidden = false;
    // 焦点必须进抽屉，否则读屏/键盘还留在背后那层
    requestAnimationFrame(() => {
      const close = d.querySelector('[data-act="close-drawer"]');
      (close || d).focus?.();
    });
    return;
  }
  if (d.hidden) return;
  restoreDrawerFocus();
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce) { d.hidden = true; mask.hidden = true; return; }
  d.classList.add('is-closing');
  mask.classList.add('is-closing');
  // contrast 主题下动画是 none，不会触发 animationend，直接隐藏
  if (getComputedStyle(d).animationName === 'none') {
    d.hidden = true; mask.hidden = true;
    d.classList.remove('is-closing'); mask.classList.remove('is-closing');
    return;
  }
  drawerDone = (ev) => {
    if (ev && ev.target !== d) return;
    if (drawerTimer) { clearTimeout(drawerTimer); drawerTimer = null; }
    if (drawerDone) { d.removeEventListener('animationend', drawerDone); drawerDone = null; }
    d.hidden = true;
    mask.hidden = true;
    d.classList.remove('is-closing');
    mask.classList.remove('is-closing');
  };
  d.addEventListener('animationend', drawerDone);
  drawerTimer = setTimeout(drawerDone, 400);   // 兜底，别让抽屉卡在可见态
}

// 焦点陷阱：抽屉开着时 Tab / Shift+Tab 只在抽屉内部循环，Esc 关闭
$('drawer').addEventListener('keydown', (ev) => {
  const d = $('drawer');
  if (ev.key === 'Escape') { ev.preventDefault(); setDrawer(false); return; }
  if (ev.key !== 'Tab') return;
  const items = [...d.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')]
    .filter((el) => !el.disabled && el.getClientRects().length > 0);
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  if (ev.shiftKey && (document.activeElement === first || document.activeElement === d)) {
    ev.preventDefault(); last.focus();
  } else if (!ev.shiftKey && document.activeElement === last) {
    ev.preventDefault(); first.focus();
  }
});

$('drawer').addEventListener('click', (ev) => {
  if (ev.target.closest('button[data-act="close-drawer"]')) setDrawer(false);
});
$('drawer-mask').addEventListener('click', () => setDrawer(false));
// 设计稿 8.2 要求的第二条关闭路径：esc。只在抽屉开着时接管，别的不拦。
document.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Escape' || $('drawer').hidden) return;
  ev.preventDefault();
  setDrawer(false);
});

// ---------------------------------------------------------------- S1 派单表单

/** 会话下拉：只列当前账号可见的会话；已失效的留在列表里但不可选。 */
function conversationOptions(t) {
  // 任务自己没选、但这个成员绑过对话时，下拉按绑定那条显示 —— 派单也确实会走它（见 buildPayload）
  const bound = t.conversationRef ? null : memberBindings[t.preferredDriverId];
  const current = t.conversationRef ?? (t.preferredDriverId && bound
    ? { driverId: t.preferredDriverId, conversationId: bound.conversationId, title: bound.title || bound.conversationId }
    : null);
  const currentValue = current ? `${current.driverId}|${current.conversationId}` : '';
  const rows = [...convCatalog.items];
  if (currentValue && !rows.some((c) => `${c.driverId}|${c.conversationId}` === currentValue)) {
    rows.unshift({
      driverId: current.driverId,
      conversationId: current.conversationId,
      title: current.title || current.conversationId,
      time: null,
      status: 'unknown',
    });
  }
  const options = ['<option value="">不绑定：按路由派单（成员有绑定就跟绑定，没绑定才新建会话）</option>'];
  for (const c of rows) {
    const value = `${c.driverId}|${c.conversationId}`;
    const dead = c.status === 'revoked';
    const mark = dead ? '（已失效）' : (c.status === 'unknown' ? '（未刷新）' : '');
    options.push(`<option value="${esc(value)}"${value === currentValue ? ' selected' : ''}${dead ? ' disabled' : ''}>${esc(c.title || c.conversationId)}${c.time ? ` · ${esc(c.time)}` : ''}${mark}</option>`);
  }
  return options.join('');
}

function renderFormRows() {
  $('form-rows').innerHTML = formTasks.map((t, i) => {
    const inv = (k) => (formErr && formErr.index === i && formErr.field === k ? ' invalid' : '');
    // 折叠态也要能看出「这条填过东西没有」：数一下折进去的必填外项
    const filled = ['output', 'caps', 'minBytes', 'mustContain', 'workspace', 'allowed']
      .filter((k) => String(t[k] ?? '').trim()).length
      + (t.permission && t.permission !== 'write' ? 1 : 0)
      + ($('f-plan') && $('f-plan').value && t.role && t.role !== 'execute' ? 1 : 0)
      + (t.conversationRef ? 1 : 0);
    return `<div class="ftask" data-idx="${i}">
      <div class="head"><span class="n">这件事 ${i + 1}</span>
        ${formTasks.length > 1 ? `<button class="ghost danger" data-act="del-task">删除</button>` : ''}</div>
      <div class="grid">
        <div class="full"><label>这件事叫什么 *</label><input type="text" data-k="title" class="${inv('title')}" value="${esc(t.title)}" placeholder="例如：改登录页"></div>
        <div class="full"><label>具体要求 *</label><textarea data-k="brief" class="${inv('brief')}" placeholder="说清要它做成什么样、验收标准是什么">${esc(t.brief)}</textarea></div>
      </div>
      <details class="more">
        <summary>更多设置<span class="sub">${filled ? `已填 ${filled} 项` : '结果文件名、谁来做、验收、改动范围、接着哪个对话'}</span></summary>
        <div class="grid">
          <div><label>结果存成什么文件</label><input type="text" data-k="output" class="${inv('outputPath')}" value="${esc(t.output)}" placeholder="例如 report.md，不填自动编号"></div>
          <div><label>需要什么能力（逗号分隔）</label><input type="text" data-k="caps" value="${esc(t.caps)}" placeholder="file-write, local-exec"></div>
          <div><label>权限</label><select data-k="permission" class="${inv('permissionNeeded')}">
            ${['read', 'write', 'irreversible'].map((p) => `<option value="${p}"${p === t.permission ? ' selected' : ''}>${({ read: '只读', write: '可改文件', irreversible: '不可逆操作（需人工批准）' })[p] ?? p}</option>`).join('')}
          </select></div>
          <div><label title="选了方案才生效：按这个位置找到方案里对应的成员。没选方案时不发送这一项">谁来做（选了方案才生效）</label><select data-k="role" class="${inv('role')}">
            ${ROLES.map((k) => `<option value="${k}"${k === (ROLES.includes(t.role) ? t.role : 'execute') ? ' selected' : ''}>${ROLE_LABEL[k]}</option>`).join('')}
          </select></div>
          <div><label>结果至少多少字节</label><input type="text" data-k="minBytes" value="${esc(t.minBytes)}"></div>
          <div><label>结果里必须出现这些词（逗号分隔）</label><input type="text" data-k="mustContain" value="${esc(t.mustContain)}"></div>
          <div><label>这条任务单独的项目目录（不填用上面的）</label><input type="text" data-k="workspace" class="${inv('workspace')}" value="${esc(t.workspace)}" placeholder="绝对路径"></div>
          <div><label>这条任务单独允许改的子目录（不填用上面的）</label><input type="text" data-k="allowed" class="${inv('allowedPaths')}" value="${esc(t.allowed)}" placeholder="相对项目目录，逗号分隔"></div>
          <div class="full"><label title="选中后任务会绑定到该成员的这个会话；账号切换或会话失效会在服务端被拒绝，不会误写进别的会话">接着这个对话做（可选）</label>
            <select data-k="conversation">${conversationOptions(t)}</select>
            <div class="sub" style="color:var(--dim);font-size:11px;margin-top:2px">${convCatalog.accountKey ? `当前账号 ${esc(convCatalog.accountName || convCatalog.accountKey)} · epoch ${esc(convCatalog.epoch)}` : '不选也行：这个成员绑过对话就跟着走，没绑定才会新开一个'}</div>
          </div>
        </div>
      </details>
    </div>`;
  }).join('');
}

/** 只刷新「接着这个对话」下拉：用于会话列表响应到达时，避免整块重绘打断正在填的表单 */
function updateConversationSelects() {
  document.querySelectorAll('#form-rows .ftask').forEach((row, i) => {
    const sel = row.querySelector('select[data-k="conversation"]');
    if (!sel || !formTasks[i]) return;
    const keep = sel.value;
    sel.innerHTML = conversationOptions(formTasks[i]);
    if ([...sel.options].some((o) => o.value === keep)) sel.value = keep;
  });
}

function buildPayload() {
  const tasks = formTasks.map((t) => {
    // 成员绑过对话、这条任务却没写 ref 时补上：否则派单会新开一条对话，正是绑定要解决的问题。
    // 只对已指定成员的任务兜底；没指定成员说明路由还没定，不替它猜该进谁的对话。
    const bound = t.conversationRef ? null : memberBindings[t.preferredDriverId];
    const ref = t.conversationRef ?? (t.preferredDriverId && bound
      ? {
        driverId: t.preferredDriverId,
        accountKey: (convCatalog.items || []).find((c) => c.driverId === t.preferredDriverId)?.accountKey ?? t.preferredDriverId,
        conversationId: bound.conversationId,
        title: bound.title,
      }
      : null);
    return {
      title: t.title.trim(),
      brief: t.brief.trim(),
      requiredCapabilities: t.caps.split(',').map((s) => s.trim()).filter(Boolean),
      permissionNeeded: t.permission,
      ...(t.output.trim() ? { outputPath: t.output.trim() } : {}),
      acceptance: {
        minBytes: Number(t.minBytes) || 1,
        mustContain: t.mustContain.split(',').map((s) => s.trim()).filter(Boolean),
      },
      // 单条任务可以有自己的改动范围；没填的由服务端用整张单的
      ...(t.workspace.trim() ? { workspace: t.workspace.trim() } : {}),
      ...(splitPaths(t.allowed).length ? { allowedPaths: splitPaths(t.allowed) } : {}),
      // 没选方案时位置没有依据，不发送；服务端对「写了位置却没选方案」返回 400
      ...($('f-plan').value && ROLES.includes(t.role) ? { role: t.role } : {}),
      // 绑定会话时同时指定成员，避免路由把这条任务派给另一家；账号 epoch 在服务端冻结
      ...(ref ? { conversationRef: ref, preferredDriverId: ref.driverId } : {}),
      ...(!ref && t.preferredDriverId ? { preferredDriverId: t.preferredDriverId } : {}),
    };
  });
  return {
    objective: $('f-objective').value.trim(),
    skipDiscussion: $('f-skip').checked,
    tasks,
    ...($('f-workspace').value.trim() ? { workspace: $('f-workspace').value.trim() } : {}),
    ...(splitPaths($('f-allowed').value).length ? { allowedPaths: splitPaths($('f-allowed').value) } : {}),
    // 选了方案就带上，服务端负责注入铁律与交接格式（前端不重复注入）
    ...($('f-plan').value ? { planId: $('f-plan').value } : {}),
    ...($('f-team').value ? { teamId: $('f-team').value } : {}),
    // 选了方案、又取消了「执行通过后自动派审查单」时才写 autoReview:false；勾选时不写，由服务端按方案决定
    ...($('f-plan').value && !$('f-auto-review').checked ? { autoReview: false } : {}),
    // 服务端默认不派给假人；只有勾选「允许假人参与」时才放开
    ...($('f-allow-mock').checked ? { excludeMocks: false } : {}),
  };
}

/** 客户端先校验一遍常见错，服务端仍是唯一权威（400 带 field/index 回显）。 */
function clientValidate(payload) {
  if (!Array.isArray(payload.tasks) || !payload.tasks.length) return { field: 'tasks', message: '至少一个任务' };
  for (let i = 0; i < payload.tasks.length; i++) {
    const t = payload.tasks[i];
    if (!t.title) return { field: 'title', index: i, message: `第 ${i + 1} 件事缺名字` };
    if (!t.brief) return { field: 'brief', index: i, message: `第 ${i + 1} 件事缺具体要求` };
    if (t.outputPath) {
      if (/^[A-Za-z]:[\\/]/.test(t.outputPath) || t.outputPath.startsWith('\\\\')) {
        return { field: 'outputPath', index: i, message: `第 ${i + 1} 件事：结果文件只写文件名或子路径，绝对路径由系统放进会话目录` };
      }
      if (t.outputPath.includes(':') || t.outputPath.split(/[\\/]/).includes('..')) {
        return { field: 'outputPath', index: i, message: `第 ${i + 1} 件事：结果文件不能带盘符或 ..` };
      }
    }
  }
  return null;
}

function showFormErr(err) {
  formErr = err;
  $('dispatch-err').textContent = err ? err.message : '';
  renderFormRows();
}

/** 读取当前 WorkBuddy 账号的可见会话；只读，不新建、不点击、不改账号。 */
async function loadConversations() {
  if (convLoading) return;
  convLoading = true;
  const status = $('f-conv-status');
  if (status) status.textContent = '读取当前 WorkBuddy 账号会话中…';
  try {
    const r = await api(`/api/conversations?driver=${encodeURIComponent(convCatalog.driverId || 'workbuddy-ui')}`);
    if (!r.ok) {
      if (status) status.textContent = `读取失败：${r.error || '未知原因'}。仍可不绑定派单`;
      toast(r.error || '读取会话失败', true);
      return;
    }
    convCatalog = {
      driverId: r.driverId,
      accountKey: r.accountKey,
      accountName: r.accountName,
      epoch: r.epoch,
      items: r.conversations ?? [],
    };
    if (status) {
      status.textContent = `${r.accountName || r.accountKey} · epoch ${r.epoch} · ${convCatalog.items.length} 个可见会话；选中后任务绑定该会话`;
    }
    // 表单正在被填写时不整块重绘：只换「接着这个对话」下拉，避免输入框失焦、输入法组合被打断
    const form = $('dispatch-card');
    const editing = form && !form.hidden && form.contains(document.activeElement);
    if (editing) updateConversationSelects();
    else renderFormRows();
  } catch (e) {
    if (status) status.textContent = `读取失败：${e.message}。仍可不绑定派单`;
    toast(`读取会话失败：${e.message}`, true);
  } finally {
    convLoading = false;
  }
}

async function submitDispatch() {
  let payload;
  if (formMode === 'json') {
    try {
      payload = JSON.parse($('json-mode').value);
    } catch (e) {
      showFormErr({ field: 'json', message: 'JSON 解析失败：' + e.message });
      return;
    }
  } else {
    payload = buildPayload();
  }
  const cv = clientValidate(payload);
  if (cv) { showFormErr(cv); return; }
  showFormErr(null);
  const btn = document.querySelector('#dispatch-card [data-act="submit"]');
  if (btn?.classList.contains('is-launching')) return;   // 派发中不重复提交
  const label = btn?.textContent ?? '';
  const launchedAt = Date.now();
  btn?.classList.add('is-launching');
  if (btn) btn.textContent = '正在派发…';
  try {
    const r = await api('/api/dispatch', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    // 回执也过 boot 门控：遮罩没退场时 toast 会被盖住，等放行后再弹
    motion.whenReady(() => toast(`已派单：${r.taskCount} 个任务，会话 ${r.sessionId}`, false, 'launch'));
    current = r.sessionId;
    currentTab = 'tasks';
    sessionFilter = 'all';
    sessionQuery = '';
    if ($('session-search')) $('session-search').value = '';
    closePanels();
    armIgnite(r.sessionId);          // F → 看板：首轮渲染给这个会话的 run 卡点火
    launchBeam();                    // F：光带（boot 未放行则排队）
    await refreshAll();
    launchSession(r.sessionId);      // F：点亮刚派出的会话卡（DOM 已重建）
    disarmIgnite();                  // 首轮点火已完成，撤掉登记
  } catch (e) {
    if (e.status === 409) {
      toast(`桌面被占用：${e.data?.blockedBy ?? '?'} 自 ${fmtTime(e.data?.busySince)}，GUI 派单串行`, true);
      await loadLock();
      renderBanner();
      return;
    }
    showFormErr({ field: e.field ?? 'root', index: e.index, message: e.message });
  } finally {
    // 派发态至少驻留 220ms：POST 很快时按钮会一闪而过，「任务启动」的第一个信号就丢了
    const dwell = 220 - (Date.now() - launchedAt);
    if (dwell > 0) await new Promise((r) => setTimeout(r, dwell));
    btn?.classList.remove('is-launching');
    if (btn) btn.textContent = label;
  }
}

$('dispatch-card').addEventListener('input', (ev) => {
  const input = ev.target.closest('[data-k]');
  if (!input) return;
  const row = input.closest('.ftask');
  if (!row) return;
  const task = formTasks[Number(row.dataset.idx)];
  if (input.dataset.k === 'conversation') {
    const [driverId, conversationId] = String(input.value).split('|');
    const picked = convCatalog.items.find((c) => c.driverId === driverId && c.conversationId === conversationId);
    if (!picked || !driverId || !conversationId) {
      task.conversationRef = null;
      task.preferredDriverId = '';
    } else {
      task.conversationRef = {
        driverId: picked.driverId,
        accountKey: convCatalog.accountKey,
        conversationId: picked.conversationId,
        accountEpoch: convCatalog.epoch,
        title: picked.title || picked.conversationId,
      };
      task.preferredDriverId = picked.driverId;
      // 2026-12-08 21:15 补：原来这里只写内存里的 task.conversationRef，
      // 既不记成员绑定也不写服务端 —— 刷新页面/重启电脑就没了，下次新建的任务行也不会自动带上。
      // 用户报的「绑定对话不起作用，重启就不行」就是这条路径。选一次就记住这个成员用哪个对话。
      const prevBind = memberBindings[picked.driverId];
      if (!prevBind || prevBind.conversationId !== picked.conversationId) {
        memberBindings[picked.driverId] = {
          conversationId: picked.conversationId,
          title: picked.title || picked.conversationId,
          accountKey: convCatalog.accountKey ?? null,
        };
        saveMemberBindings();
        pushMemberBinding(picked.driverId);
      }
    }
    return;
  }
  task[input.dataset.k] = input.value;
});

$('dispatch-card').addEventListener('click', (ev) => {
  const btn = ev.target.closest('button[data-act]');
  if (!btn) return;
  const act = btn.dataset.act;
  if (act === 'load-conversations') { loadConversations(); return; }
  if (act === 'add-task') { formTasks.push(newFormTask()); renderFormRows(); return; }
  if (act === 'del-task') {
    const row = btn.closest('.ftask');
    formTasks.splice(Number(row.dataset.idx), 1);
    renderFormRows();
    return;
  }
  if (act === 'mode-json') {
    formMode = 'json';
    $('json-mode').value = JSON.stringify(buildPayload(), null, 2);
    $('form-mode').hidden = true;
    $('json-wrap').hidden = false;
    return;
  }
  if (act === 'mode-form') {
    if (formMode === 'json') {
      try {
        const p = JSON.parse($('json-mode').value);
        if (Array.isArray(p.tasks)) {
          formTasks = p.tasks.map((t) => ({
            title: t.title ?? '', brief: t.brief ?? '',
            caps: (t.requiredCapabilities ?? []).map((c) => (typeof c === 'string' ? c : c.id)).join(', '),
            permission: t.permissionNeeded ?? 'write',
            role: ROLES.includes(t.role) ? t.role : 'execute',
            output: t.outputPath ?? '', minBytes: String(t.acceptance?.minBytes ?? 1),
            mustContain: (t.acceptance?.mustContain ?? []).join(', '),
            workspace: t.workspace ?? '', allowed: (t.allowedPaths ?? []).join(', '),
            preferredDriverId: t.preferredDriverId ?? '',
            conversationRef: t.conversationRef ?? null,
          }));
          if (typeof p.workspace === 'string') $('f-workspace').value = p.workspace;
          if (Array.isArray(p.allowedPaths)) $('f-allowed').value = p.allowedPaths.join(', ');
          // JSON 里写了 autoReview 才改勾选框；没写相当于默认勾选
          if (p.autoReview === false) $('f-auto-review').checked = false;
          else if (p.autoReview === true) $('f-auto-review').checked = true;
        }
      } catch { toast('JSON 不合法，保留表单原内容', true); return; }
    }
    formMode = 'form';
    $('form-mode').hidden = false;
    $('json-wrap').hidden = true;
    renderFormRows();
    return;
  }
  if (act === 'apply-plan') { applyPlanTemplate(); return; }
  if (act === 'submit') submitDispatch();
});

$('f-plan').addEventListener('change', updatePlanHint);

/** 面板区：派单 / 方案与团队 / 底座与插件 从顶栏唤出时占满内容区，替代三栏；「返回看板」回到三栏。 */
function syncPanelButtons(active) {
  document.querySelector('header button[data-act="toggle-presets"]')?.classList.toggle('is-active', active === 'presets');
  document.querySelector('header button[data-act="toggle-plugins"]')?.classList.toggle('is-active', active === 'plugins');
}

function closePanels() {
  $('panel-zone').hidden = true;
  $('stage').hidden = false;
  syncPanelButtons(null);
}

function openPanel(which) {
  closeCardPop?.();
  closeBindPop?.();
  $('panel-zone').hidden = false;
  $('stage').hidden = true;
  $('dispatch-sec').hidden = which !== 'dispatch';
  $('presets-sec').hidden = which !== 'presets';
  if ($('plugins-sec')) $('plugins-sec').hidden = which !== 'plugins';
  syncPanelButtons(which);
}

$('panel-zone').addEventListener('click', (ev) => {
  if (ev.target.closest('button[data-act="close-panel"]')) { closePanels(); return; }
  if (ev.target.closest('button[data-act="probe-drivers"]')) {
    const btn = ev.target.closest('button[data-act="probe-drivers"]');
    btn.disabled = true;
    loadDrivers({ probe: true })
      .then(() => loadPlugins())
      .then(() => toast('已完成成员实时探活'))
      .catch((e) => toast('探活失败：' + e.message, true))
      .finally(() => { btn.disabled = false; });
  }
});

document.querySelector('header').addEventListener('click', (ev) => {
  const pl = ev.target.closest('button[data-act="toggle-plugins"]');
  if (pl) {
    const open = $('panel-zone').hidden || $('plugins-sec')?.hidden;
    if (open) { openPanel('plugins'); loadPlugins(); } else closePanels();
    return;
  }
  const t = ev.target.closest('button[data-act="toggle-presets"]');
  if (t) {
    const open = $('panel-zone').hidden || $('presets-sec').hidden;
    if (open) { openPanel('presets'); loadPresets(); } else closePanels();
    return;
  }
  const btn = ev.target.closest('button[data-act="new-dispatch"]');
  if (!btn) return;
  const open = $('panel-zone').hidden || $('dispatch-sec').hidden;
  if (!open) { closePanels(); return; }
  openPanel('dispatch');
  renderFormRows();
  renderDispatchPickers();
  if (!convCatalog.accountKey && !convLoading) loadConversations();
});

// ---------------------------------------------------------------- 任务执行可视化

let agentRuns = [];
let agentCurrent = null;
const A_CN = { pending: '待办', in_progress: '进行中', completed: '已完成', blocked: '受阻', deleted: '已移除' };

function fmtDur(ms) {
  if (ms == null) return '';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m${String(s % 60).padStart(2, '0')}s`;
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}m`;
}
function taskElapsed(t) {
  if (!t.startedAt) return null;
  const start = Date.parse(t.startedAt);
  if (Number.isNaN(start)) return null;
  const end = t.endedAt ? Date.parse(t.endedAt) : Date.now();
  return Math.max(0, end - start);
}

async function loadAgentTasks() {
  try {
    const d = await api('/api/agent-tasks');
    agentRuns = d.runs ?? [];
    agentCurrent = d.current ?? null;
    renderAgentTasks();
  } catch (e) {
    // 读失败不打断主流程，但要留痕：光标悬停百分比能看到原因，不再静默
    if ($('agent-percent')) $('agent-percent').title = '进度读取失败：' + (e?.message ?? e);
  }
}

function renderAgentTasks() {
  const card = $('agent-run-card');
  if (!agentCurrent) {
    $('agent-percent').textContent = '—';
    card.innerHTML = '<div class="empty">还没有执行批次。豆包接到需求后会在这里列出拆解与完成情况。</div>';
    return;
  }
  const r = agentCurrent;
  const histOpen = $('agent-history')?.open ?? false;   // 重建前记住展开态，别每次刷新都折叠
  const p = r.progress ?? {
    percent: 0, completed: 0, effective: (r.tasks ?? []).length,
    running: 0, pending: 0, blocked: 0, deleted: 0, allDone: false,
  };
  $('agent-percent').textContent = `${Number(p.percent) || 0}%`;
  // 有批次在跑时自动展开；收起由人决定，这里不强制关闭
  if (!p.allDone) $('agent-fold').open = true;
  const rows = (r.tasks ?? []).map((t, i) => `<div class="atask ${t.status === 'in_progress' ? 'running' : ''} ${t.status === 'completed' ? 'done' : ''}" data-tid="${esc(t.id)}">
    <span class="num">${i + 1}</span>
    <span class="abadge ${esc(t.status)}">${A_CN[t.status] ?? esc(t.status)}</span>
    <span><span class="subj">${esc(t.subject)}</span>${t.detail ? `<div class="det">${esc(t.detail)}</div>` : ''}</span>
    <span class="dur" data-start="${esc(t.startedAt ?? '')}" data-end="${esc(t.endedAt ?? '')}">${fmtDur(taskElapsed(t))}</span>
  </div>`).join('');
  const history = agentRuns.slice(1);
  card.innerHTML = `
    <div class="arun-head">
      <span class="arun-title">${esc(r.title)}</span>
      <span class="arun-note">${esc(r.note ?? '')}</span>
    </div>
    <div class="abar ${p.allDone ? '' : 'busy'}"><i style="width:${p.percent}%"></i></div>
    <div class="astats">
      <span>完成 ${p.completed}/${p.effective}</span>
      <span>进行中 ${p.running}</span>
      <span>待办 ${p.pending}</span>
      ${p.blocked ? `<span style="color:var(--warn-text)">受阻 ${p.blocked}</span>` : ''}
      ${p.deleted ? `<span>已移除 ${p.deleted}</span>` : ''}
      <span style="color:var(--dim)">更新于 ${fmtTime(r.updatedAt)}</span>
    </div>
    <div class="atasks">${rows}</div>
    ${history.length ? `<details id="agent-history"><summary>历史批次（${history.length}）</summary>
      ${history.map((h) => `<div class="hitem"><span style="flex:1">${esc(h.title)}</span>
        <span style="color:var(--dim)">${h.progress?.completed ?? 0}/${h.progress?.effective ?? 0}</span>
        <span class="abadge ${h.progress?.allDone ? 'completed' : 'pending'}">${Number(h.progress?.percent) || 0}%</span></div>`).join('')}
    </details>` : ''}`;
  // 恢复展开态：用户展开的历史批次不该被 5s 轮询折叠回去
  if (histOpen) $('agent-history')?.setAttribute('open', '');
}

// 进行中的任务耗时每秒走字：只改文本，不整块重绘，避免打断用户展开的历史批次
setInterval(() => {
  if (document.hidden) return;   // 页面不可见时不跑 DOM 遍历，省电
  document.querySelectorAll('#agent-run-card .dur').forEach((el) => {
    const start = el.dataset.start;
    if (!start) return;
    const s = Date.parse(start);
    if (Number.isNaN(s)) return;
    const e = el.dataset.end ? Date.parse(el.dataset.end) : Date.now();
    el.textContent = fmtDur(Math.max(0, e - s));
  });
}, 1000);

// ---------------------------------------------------------------- 方案 / 团队预设

let presetsData = { teams: [], plans: [], products: [], roles: ['decide', 'execute', 'review'] };
let teamDraft = null;
let planDraft = null;
const ROLE_CN = { decide: '裁决 / 派发', execute: '执行', review: '审查' };
const uid = (p) => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

function presetError(msg) { $('preset-err').textContent = msg || ''; }

async function loadPresets() {
  try {
    presetsData = await api('/api/presets');
  } catch (e) { presetError('预设读取失败：' + e.message); return; }
  $('preset-count').textContent = presetsData.teams.length + presetsData.plans.length;
  if (!teamDraft) teamDraft = presetsData.teams[0] ? structuredClone(presetsData.teams[0]) : newTeamDraft();
  if (!planDraft) planDraft = presetsData.plans[0] ? structuredClone(presetsData.plans[0]) : newPlanDraft();
  renderPresets();
  renderDispatchPickers();
  await loadGates(planDraft?.id);
}

// ---- 就绪门槛：每条门槛过没过，由服务端判定（探活类看成员状态，人工确认类看确认记录）

let gateCache = {}; // 方案 id -> 门槛状态数组

async function loadGates(planId) {
  if (!planId) { renderGates(); return; }
  try {
    const d = await api('/api/plan-preview?id=' + encodeURIComponent(planId));
    gateCache[planId] = d.gates ?? [];
  } catch {
    // 方案还没保存（或已删除）时没有门槛可查：按「未刷新」显示方案里列出的门槛
    gateCache[planId] = null;
  }
  renderGates();
}

function renderGates() {
  const box = $('plan-gates-box');
  const el = $('plan-gates');
  const plan = planDraft;
  const cached = plan ? gateCache[plan.id] : null;
  const gates = cached ?? ((plan?.gates ?? []).map((g) => ({ ...g, ok: false, detail: '状态还没刷新' })));
  box.hidden = !gates.length;
  if (!gates.length) { el.innerHTML = ''; return; }
  el.innerHTML = gates.map((g) => {
    const manual = g.kind !== 'health';
    const action = manual
      ? (g.ok
        ? `<button class="ghost" data-gact="unconfirm">取消确认</button>`
        : '<button class="ghost" data-gact="confirm">我已确认</button>')
      : '<button class="ghost" data-gact="recheck">重新探活</button>';
    return `<div class="prow gate" data-gid="${esc(g.id)}">
      <span class="dot ${g.ok ? 'ok' : 'warn'}"></span>
      <span>
        <span>${esc(g.label || g.id)}</span> <span class="fp">${manual ? '人工确认' : '探活'}${g.driverId ? ` · ${esc(g.driverId)}` : ''}</span>
        ${g.how ? `<div class="fp">${esc(g.how)}</div>` : ''}
        <div class="fp">${esc(g.detail || '')}</div>
      </span>
      ${action}
    </div>`;
  }).join('') + `<p class="pnote">已通过 ${gates.filter((g) => g.ok).length} / ${gates.length}</p>`;
}

function newTeamDraft() {
  return { id: uid('team'), name: '', members: [], _new: true };
}
function newPlanDraft() {
  return {
    id: uid('plan'), name: '', objective: '', builtin: false, teamId: null, allowFallbackReview: false,
    roles: { decide: { driverId: '', model: '' }, execute: { driverId: '', model: '' }, review: { driverId: '', model: '' } },
    rules: [], handoff: { execute: [], review: [] }, gates: [], fallback: [], tasks: [], _new: true,
  };
}

/** 团队里已配置的模型，供方案设置快捷选择。 */
function teamModels() {
  const t = presetsData.teams.find((x) => x.id === (planDraft?.teamId || teamDraft?.id));
  const set = new Set();
  for (const m of t?.members ?? []) if (m.model) set.add(m.model);
  return [...set];
}

// 模型手记：系统里没有「列某个成员有哪些模型」的接口（各家都是 GUI，读不到清单），
// 所以候选只来自三处——团队成员配过的、历史方案用过的、你自己填过被我记住的。
const MODEL_MEMO_KEY = 'collab.modelMemo';
function modelMemo() {
  try { return JSON.parse(localStorage.getItem(MODEL_MEMO_KEY) || '{}') || {}; } catch { return {}; }
}
function rememberModel(driverId, model) {
  const id = String(driverId || '').trim();
  const m = String(model || '').trim();
  if (!id || !m) return;
  const memo = modelMemo();
  const set = new Set(Array.isArray(memo[id]) ? memo[id] : []);
  set.add(m);
  memo[id] = [...set].slice(-20);
  try { localStorage.setItem(MODEL_MEMO_KEY, JSON.stringify(memo)); } catch { /* 存不了就只在本次会话里生效 */ }
}
/** 某个成员可选的模型：自己填过的 + 团队配过的 + 历史方案用过的。 */
function modelsForDriver(driverId) {
  const id = String(driverId || '').trim();
  if (!id) return [];
  const set = new Set(modelMemo()[id] ?? []);
  for (const t of presetsData.teams ?? []) {
    for (const m of t.members ?? []) if (m.driverId === id && m.model) set.add(m.model);
  }
  for (const p of presetsData.plans ?? []) {
    for (const k of presetsData.roles ?? []) {
      const r = p.roles?.[k];
      if (r?.driverId === id && r.model) set.add(r.model);
    }
  }
  return [...set];
}
function teamMemberIds() {
  const t = presetsData.teams.find((x) => x.id === planDraft?.teamId);
  return t ? t.members.filter((m) => m.enabled !== false).map((m) => m.driverId) : null;
}

function renderPresets() {
  // 团队下拉
  const tOpts = presetsData.teams.map((t) => `<option value="${esc(t.id)}"${t.id === teamDraft.id ? ' selected' : ''}>${esc(t.name)}</option>`);
  if (teamDraft._new) tOpts.unshift(`<option value="${esc(teamDraft.id)}" selected>（新建团队）</option>`);
  $('team-pick').innerHTML = tOpts.join('') || '<option value="">（还没有团队）</option>';
  $('team-name').value = teamDraft.name ?? '';

  // 产品 + 模型：只列真实注册的成员
  $('team-members').innerHTML = presetsData.products.map((p) => {
    const m = teamDraft.members.find((x) => x.driverId === p.id);
    return `<div class="prow" data-driver="${esc(p.id)}">
      <input type="checkbox" data-tk="enabled"${m ? ' checked' : ''}>
      <span style="font-size:12px">${esc(p.id)} <span style="color:var(--dim)">(${esc(p.kind)})</span></span>
      <input type="text" data-tk="model" placeholder="模型名（仅标注）" value="${esc(m?.model ?? '')}">
    </div>`;
  }).join('') || '<div class="empty">没有可用产品</div>';

  // 方案下拉
  const pOpts = presetsData.plans.map((p) => `<option value="${esc(p.id)}"${p.id === planDraft.id ? ' selected' : ''}>${esc(p.name)}${p.builtin ? '（内置）' : ''}</option>`);
  if (planDraft._new) pOpts.unshift(`<option value="${esc(planDraft.id)}" selected>（新建方案）</option>`);
  $('plan-pick').innerHTML = pOpts.join('');
  $('plan-ro').innerHTML = planDraft.builtin ? '<span class="ro-badge">内置只读 · 复制后可改</span>' : '';
  $('plan-name').value = planDraft.name ?? '';
  $('plan-objective').value = planDraft.objective ?? '';
  $('plan-fallback').checked = planDraft.allowFallbackReview === true;
  $('plan-team').innerHTML = ['<option value="">（不绑定）</option>']
    .concat(presetsData.teams.map((t) => `<option value="${esc(t.id)}"${t.id === planDraft.teamId ? ' selected' : ''}>${esc(t.name)}</option>`)).join('');
  $('plan-rules').value = (planDraft.rules ?? []).join('\n');
  $('plan-handoff-e').value = (planDraft.handoff?.execute ?? []).join('\n');
  $('plan-handoff-r').value = (planDraft.handoff?.review ?? []).join('\n');

  // 角色位：成员优先来自绑定团队；模型候选按这一行选中的成员给（每行一个 datalist）
  const allowed = teamMemberIds();
  const pool = allowed ?? presetsData.products.map((p) => p.id);
  $('plan-roles').innerHTML = presetsData.roles.map((k) => {
    const r = planDraft.roles?.[k] ?? { driverId: '', model: '' };
    const opts = ['<option value="">（未指定）</option>']
      .concat(pool.map((id) => `<option value="${esc(id)}"${id === r.driverId ? ' selected' : ''}>${esc(id)}</option>`));
    // 已选但不在团队里的成员要保留，否则一渲染就被抹掉
    if (r.driverId && !pool.includes(r.driverId)) opts.push(`<option value="${esc(r.driverId)}" selected>${esc(r.driverId)}（不在该团队）</option>`);
    const ms = modelsForDriver(r.driverId);
    return `<div class="prow role" data-role="${k}">
      <label>${ROLE_CN[k]}</label>
      <select data-rk="driverId">${opts.join('')}</select>
      <input type="text" list="dl-model-${esc(k)}" data-rk="model" placeholder="模型（点一下选，也可手填）" value="${esc(r.model ?? '')}">
      <datalist id="dl-model-${esc(k)}">${ms.map((m) => `<option value="${esc(m)}">`).join('')}</datalist>
    </div>`;
  }).join('') + (allowed ? '' : '<p class="pnote">未绑定团队，成员候选为全部已注册产品。</p>');

  renderPlanTasks();
  // 内置只读：禁用编辑控件，避免用户白填一遍再被服务端拒
  const ro = planDraft.builtin === true;
  $('plan-card').querySelectorAll('input,select,textarea').forEach((el) => {
    if (el.id === 'plan-pick') return;
    el.disabled = ro;
  });
  $('plan-card').querySelectorAll('button[data-pact]').forEach((b) => {
    const a = b.dataset.pact;
    b.disabled = (ro && (a === 'plan-save' || a === 'plan-del' || a === 'plan-add-task'));
  });
}

function renderPlanTasks() {
  const ts = planDraft.tasks ?? [];
  $('plan-tasks').innerHTML = ts.map((t, i) => `<div class="ftask" data-pidx="${i}">
    <div class="head"><span class="n">模板 ${i + 1}</span>
      <button class="ghost danger" data-pact="plan-del-task">删除</button></div>
    <div class="grid">
      <div><label>标题</label><input type="text" data-pk="title" value="${esc(t.title)}"></div>
      <div><label title="由方案里的哪个位置做，不写按「执行」算">位置</label><select data-pk="role">
        ${ROLES.map((k) => `<option value="${k}"${k === (ROLES.includes(t.role) ? t.role : 'execute') ? ' selected' : ''}>${ROLE_LABEL[k]}</option>`).join('')}
      </select></div>
      <div><label>能力（逗号分隔）</label><input type="text" data-pk="caps" value="${esc((t.caps ?? []).join(', '))}"></div>
      <div class="full"><label>指令 brief</label><textarea data-pk="brief">${esc(t.brief)}</textarea></div>
      <div><label>最小字节</label><input type="text" data-pk="minBytes" value="${esc(t.minBytes ?? 1)}"></div>
      <div><label>必须包含（逗号分隔）</label><input type="text" data-pk="mustContain" value="${esc((t.mustContain ?? []).join(', '))}"></div>
      <div><label>改动目录（可选，绝对路径）</label><input type="text" data-pk="workspace" value="${esc(t.workspace ?? '')}" placeholder="留空则派单时填"></div>
      <div><label>允许改动（可选，逗号分隔）</label><input type="text" data-pk="allowedPaths" value="${esc((t.allowedPaths ?? []).join(', '))}" placeholder="相对改动目录，例如 src/, docs/"></div>
    </div>
  </div>`).join('') || '<div class="empty" style="padding:12px">还没有模板任务，派单时手填也可以</div>';
}

/** 派单卡片里的方案 / 团队下拉。 */
function renderDispatchPickers() {
  const cur = $('f-plan').value;
  $('f-plan').innerHTML = ['<option value="">不用方案：系统自动挑人</option>']
    .concat(presetsData.plans.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}${p.builtin ? '（内置）' : ''}</option>`)).join('');
  if (cur) $('f-plan').value = cur;
  const curT = $('f-team').value;
  $('f-team').innerHTML = ['<option value="">按方案里定的来</option>']
    .concat(presetsData.teams.map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`)).join('');
  if (curT) $('f-team').value = curT;
  updatePlanHint();
}

function updatePlanHint() {
  const p = presetsData.plans.find((x) => x.id === $('f-plan').value);
  // 折叠态的回显：不展开也知道当前是按方案派还是自动挑人
  const sum = $('f-plan-summary');
  if (sum) sum.textContent = p ? `当前：${p.name}` : '不用方案：系统自动挑人';
  // 「干完后自动找人复核」只有在选了方案且方案指定了复核人时才有生效路径，
  // 否则它就是个点了没反应的死控件——直接禁用并说明，别让人白勾。
  const reviewer = p?.roles?.review?.driverId ?? null;
  const wrap = $('f-auto-review-wrap');
  const box = $('f-auto-review');
  if (wrap && box) {
    const usable = Boolean(p && reviewer);
    box.disabled = !usable;
    wrap.classList.toggle('disabled', !usable);
    wrap.title = usable
      ? `执行全部验收通过后，按方案里的复核位另派一张复核单给 ${reviewer}`
      : '先选一个方案、并且方案里指定了复核人，这一项才生效';
  }
  if (!p) { $('f-plan-hint').textContent = ''; }
  else {
    const auto = !reviewer
      ? '。方案的复核位没有指定成员，不会自动派复核单'
      : (!box.checked ? '' : `。执行通过后自动派复核单给 ${reviewer}`);
    $('f-plan-hint').textContent = `会额外附上 ${p.rules?.length ?? 0} 条硬性规矩和交接格式${p.tasks?.length ? `，方案自带 ${p.tasks.length} 个任务模板` : '（没有模板任务，要手填）'}${auto}`;
  }
  // 方案变了，任务行里「谁来做」的选项才有意义：重绘一次让折叠计数跟上
  if (Array.isArray(formTasks) && $('form-rows')) renderFormRows();
}
$('f-auto-review').addEventListener('change', updatePlanHint);

/** 套用模板：只填原始模板，不填展开后的 brief —— 展开由服务端做，避免铁律注入两遍。 */
function applyPlanTemplate() {
  const p = presetsData.plans.find((x) => x.id === $('f-plan').value);
  if (!p) { toast('先选一个方案', true); return; }
  if (!$('f-objective').value.trim() && p.objective) $('f-objective').value = p.objective;
  if (p.tasks?.length) {
    formTasks = p.tasks.map((t) => ({
      title: t.title ?? '', brief: t.brief ?? '',
      caps: (t.caps ?? []).join(', '), permission: t.permission ?? 'write',
      role: ROLES.includes(t.role) ? t.role : 'execute',
      output: t.output ?? '', minBytes: String(t.minBytes ?? 1),
      mustContain: (t.mustContain ?? []).join(', '),
      workspace: t.workspace ?? '', allowed: (t.allowedPaths ?? []).join(', '),
      preferredDriverId: t.preferredDriverId ?? '',
      conversationRef: t.conversationRef ?? null,
    }));
    renderFormRows();
    toast(`已套用「${p.name}」的 ${p.tasks.length} 个模板任务`);
  } else {
    toast(`「${p.name}」没有模板任务，请手填任务；铁律与交接会在派单时自动注入`);
  }
}

async function saveTeam() {
  const members = [];
  $('team-members').querySelectorAll('.prow').forEach((row) => {
    const on = row.querySelector('[data-tk="enabled"]').checked;
    if (!on) return;
    members.push({ driverId: row.dataset.driver, model: row.querySelector('[data-tk="model"]').value.trim() });
  });
  const payload = { id: teamDraft.id, name: $('team-name').value.trim(), members };
  try {
    const r = await api('/api/teams', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
    presetError('');
    toast(`团队「${r.team.name}」已保存`);
    teamDraft = structuredClone(r.team);
    await loadPresets();
  } catch (e) { presetError(e.message); toast(e.message, true); }
}

function collectPlanDraft() {
  const roles = {};
  $('plan-roles').querySelectorAll('.prow.role').forEach((row) => {
    roles[row.dataset.role] = {
      driverId: row.querySelector('[data-rk="driverId"]').value || null,
      model: row.querySelector('[data-rk="model"]').value.trim(),
    };
  });
  const lines = (v) => v.split('\n').map((s) => s.trim()).filter(Boolean);
  return {
    ...planDraft,
    name: $('plan-name').value.trim(),
    objective: $('plan-objective').value.trim(),
    teamId: $('plan-team').value || null,
    allowFallbackReview: $('plan-fallback').checked,
    roles,
    rules: lines($('plan-rules').value),
    handoff: { execute: lines($('plan-handoff-e').value), review: lines($('plan-handoff-r').value) },
    tasks: planDraft.tasks ?? [],
  };
}

async function savePlan() {
  const payload = collectPlanDraft();
  try {
    const r = await api('/api/plans', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
    // 存过的模型记下来，下次这个成员的候选里就有它（系统读不到各家模型清单，只能靠这个攒）
    for (const role of Object.values(payload.roles ?? {})) {
      if (role?.driverId && role?.model) rememberModel(role.driverId, role.model);
    }
    presetError('');
    toast(`方案「${r.plan.name}」已保存`);
    planDraft = structuredClone(r.plan);
    await loadPresets();
  } catch (e) { presetError(e.message); toast(e.message, true); }
}

$('presets-sec').addEventListener('input', (ev) => {
  const el = ev.target;
  // 所有可编辑字段都必须即时写回 draft。
  // 不写回会真丢数据：切「绑定团队」等操作会触发 renderPresets 重绘，
  // 重绘是从 draft 取值的，只在保存时读 DOM 等于把中途输入全抹掉（真机实测 lost=true）。
  const lines = (v) => v.split('\n').map((s) => s.trim()).filter(Boolean);
  if (el.id === 'team-name') { teamDraft.name = el.value; return; }
  if (el.id === 'plan-name') { planDraft.name = el.value; return; }
  if (el.id === 'plan-objective') { planDraft.objective = el.value; return; }
  if (el.id === 'plan-rules') { planDraft.rules = lines(el.value); return; }
  if (el.id === 'plan-handoff-e') { planDraft.handoff.execute = lines(el.value); return; }
  if (el.id === 'plan-handoff-r') { planDraft.handoff.review = lines(el.value); return; }
  const rRow = el.closest('.prow.role');
  if (rRow && el.dataset.rk === 'model') {
    const k = rRow.dataset.role;
    planDraft.roles[k] = { ...(planDraft.roles[k] ?? {}), model: el.value };
    return;
  }
  const tRow = el.closest('.prow[data-driver]');
  if (tRow && el.dataset.tk === 'model') {
    const id = tRow.dataset.driver;
    const m = teamDraft.members.find((x) => x.driverId === id);
    if (m) m.model = el.value;
    return;
  }
  const pTask = el.closest('.ftask[data-pidx]');
  // 下拉框在部分浏览器里只触发 change、不触发 input：两处都写回，重复写入同一个值没有副作用
  if (pTask && el.dataset.pk) {
    const t = planDraft.tasks[Number(pTask.dataset.pidx)];
    const k = el.dataset.pk;
    if (!t) return;
    if (k === 'caps' || k === 'mustContain' || k === 'allowedPaths') t[k] = el.value.split(',').map((s) => s.trim()).filter(Boolean);
    else if (k === 'minBytes') t[k] = Number(el.value) || 1;
    else if (k === 'role') t[k] = ROLES.includes(el.value) ? el.value : 'execute';
    else t[k] = el.value;
  }
});

$('presets-sec').addEventListener('change', (ev) => {
  const el = ev.target;
  const pTaskSel = el.closest('.ftask[data-pidx]');
  if (pTaskSel && el.dataset.pk) {
    const t = planDraft.tasks[Number(pTaskSel.dataset.pidx)];
    if (t && el.dataset.pk === 'role') { t.role = ROLES.includes(el.value) ? el.value : 'execute'; return; }
  }
  if (el.id === 'team-pick') {
    const t = presetsData.teams.find((x) => x.id === el.value);
    teamDraft = t ? structuredClone(t) : newTeamDraft();
    renderPresets();
    return;
  }
  if (el.id === 'plan-pick') {
    const p = presetsData.plans.find((x) => x.id === el.value);
    planDraft = p ? structuredClone(p) : newPlanDraft();
    $('plan-preview-out').innerHTML = '';
    presetError('');
    renderPresets();
    loadGates(planDraft.id).catch(() => {});
    return;
  }
  if (el.id === 'plan-team') { planDraft.teamId = el.value || null; renderPresets(); return; }
  if (el.id === 'plan-fallback') { planDraft.allowFallbackReview = el.checked; return; }
  const tRow = el.closest('.prow[data-driver]');
  if (tRow && el.dataset.tk === 'enabled') {
    const id = tRow.dataset.driver;
    if (el.checked) {
      if (!teamDraft.members.some((x) => x.driverId === id)) teamDraft.members.push({ driverId: id, model: '' });
    } else {
      teamDraft.members = teamDraft.members.filter((x) => x.driverId !== id);
    }
    return;
  }
  const rRow = el.closest('.prow.role');
  if (rRow && el.dataset.rk === 'driverId') {
    planDraft.roles[rRow.dataset.role] = {
      ...(planDraft.roles[rRow.dataset.role] ?? {}),
      driverId: el.value || null,
    };
    // 换了成员，模型候选跟着换（候选：这个人以前用过的模型）
    const dlEl = rRow.querySelector('datalist');
    if (dlEl) dlEl.innerHTML = modelsForDriver(el.value).map((m) => `<option value="${esc(m)}">`).join('');
  }
});

$('presets-sec').addEventListener('click', async (ev) => {
  // 就绪门槛的按钮不走 data-pact：确认不是修改方案，内置只读方案也能确认
  const gBtn = ev.target.closest('button[data-gact]');
  if (gBtn) {
    const gateId = gBtn.closest('.prow.gate')?.dataset.gid;
    const act = gBtn.dataset.gact;
    if (act === 'recheck') { await loadGates(planDraft.id); return; }
    if (!gateId || !planDraft?.id) return;
    let by = operatorName();
    if (act === 'confirm') {
      const entered = window.prompt('确认人署名（会记下名字和时间）', by);
      if (entered === null) return; // 点了取消：不记录
      by = entered;
      try { localStorage.setItem('collab-operator', by); } catch { /* 存不了就只在本次生效 */ }
    }
    gBtn.disabled = true;
    try {
      if (act === 'confirm') {
        await api('/api/gates/confirm', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ planId: planDraft.id, gateId, by }),
        });
        toast('已记录确认');
      } else {
        await api(`/api/gates/confirm?planId=${encodeURIComponent(planDraft.id)}&gateId=${encodeURIComponent(gateId)}`, { method: 'DELETE' });
        toast('已取消确认');
      }
    } catch (e) {
      toast(e.message, true);
      gBtn.disabled = false;
      return;
    }
    await loadGates(planDraft.id);
    return;
  }
  const btn = ev.target.closest('button[data-pact]');
  if (!btn) return;
  const act = btn.dataset.pact;
  if (act === 'team-new') { teamDraft = newTeamDraft(); renderPresets(); return; }
  if (act === 'team-save') { await saveTeam(); return; }
  if (act === 'team-del') {
    try {
      await api('/api/teams?id=' + encodeURIComponent(teamDraft.id), { method: 'DELETE' });
      toast('团队已删除'); teamDraft = null; await loadPresets();
    } catch (e) { presetError(e.message); toast(e.message, true); }
    return;
  }
  if (act === 'plan-new') { planDraft = newPlanDraft(); presetError(''); renderPresets(); return; }
  if (act === 'plan-save') { await savePlan(); return; }
  if (act === 'plan-del') {
    try {
      await api('/api/plans?id=' + encodeURIComponent(planDraft.id), { method: 'DELETE' });
      toast('方案已删除'); planDraft = null; await loadPresets();
    } catch (e) { presetError(e.message); toast(e.message, true); }
    return;
  }
  if (act === 'plan-clone') {
    const id = uid('plan');
    try {
      const r = await api('/api/plans/clone', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ srcId: planDraft.id, id, name: `${planDraft.name}（副本）` }),
      });
      toast('已复制为自定义方案，可以改了');
      planDraft = structuredClone(r.plan);
      await loadPresets();
    } catch (e) { presetError(e.message); toast(e.message, true); }
    return;
  }
  if (act === 'plan-add-task') {
    planDraft.tasks = planDraft.tasks ?? [];
    planDraft.tasks.push({ title: '', brief: '', caps: ['file-write'], permission: 'write', role: 'execute', output: '', minBytes: 1, mustContain: [], workspace: '', allowedPaths: [] });
    renderPlanTasks();
    return;
  }
  if (act === 'plan-del-task') {
    const row = btn.closest('.ftask[data-pidx]');
    planDraft.tasks.splice(Number(row.dataset.pidx), 1);
    renderPlanTasks();
    return;
  }
  if (act === 'plan-preview') {
    try {
      const d = await api('/api/plan-preview?id=' + encodeURIComponent(planDraft.id));
      // 预览响应里带着门槛状态，顺手刷新，省一次请求
      gateCache[planDraft.id] = d.gates ?? [];
      renderGates();
      $('plan-preview-out').innerHTML = `<div class="pbox" style="margin-top:10px">
        <h4>下发预览（${d.tasks.length} 个任务，不会建会话）${d.sample ? ' · 该方案无模板任务，下面用示例任务演示注入内容' : ''}</h4>
        <pre class="art">${esc(d.tasks[0]?.brief ?? '')}</pre></div>`;
    } catch (e) { presetError(e.message); toast(e.message, true); }
  }
});

// ---------------------------------------------------------------- S1 SSE

function scheduleRefresh() {
  if (refreshScheduled) return;
  refreshScheduled = true;
  setTimeout(() => { refreshScheduled = false; refreshAll(); }, 250);
}

/** SSE 账本事件 → 运行态。只改状态，刷新统一走 refreshAll。 */
function putLive(sessionId, entry) {
  if (!sessionId || !entry?.taskId) return;
  const map = liveFor(sessionId);
  const step = entry.step;
  const prev = map.get(entry.taskId) ?? {};
  if (step === 'task.assigned') map.set(entry.taskId, { ...prev, phase: 'running', driverId: entry.driver });
  else if (step === 'task.tick') map.set(entry.taskId, { ...prev, phase: entry.status === 'done' ? 'verifying' : 'running' });
  else if (step === 'task.verified') map.set(entry.taskId, { ...prev, phase: entry.ok ? 'accepted' : 'rejected' });
  else if (step === 'task.pending') map.set(entry.taskId, { ...prev, phase: 'approval' });
  else if (step === 'task.failed') map.set(entry.taskId, { ...prev, phase: 'failed' });
  else if (step === 'task.rejected') map.set(entry.taskId, { ...prev, phase: 'aborted' });
  // 会话级运行态只留最近 20 场，避免长开页面无限涨
  if (liveBySession.size > 20) liveBySession.delete(liveBySession.keys().next().value);
}

function connectSSE() {
  if (es) return;
  try {
    es = new EventSource('/api/stream');
  } catch {
    connMode = 'poll';
    renderConn();
    return;
  }
  es.onopen = () => { connMode = 'sse'; renderConn(); esFailures = 0; };
  es.addEventListener('ledger.append', (e) => {
    lastSseActivityAt = Date.now();
    try {
      const d = JSON.parse(e.data);
      putLive(d.sessionId, d.entry);
      if (d.sessionId === current && currentTab === 'ledger' && ledgerListView && d.entry) {
        ledgerListView.append([d.entry]);
        if (detailData && Array.isArray(detailData.ledger)) {
          detailData.ledger.push(d.entry);
          if (detailData.ledger.length > LEDGER_MAX_ITEMS) {
            detailData.ledger.splice(0, detailData.ledger.length - LEDGER_MAX_ITEMS);
          }
        }
        syncLedgerStats();
      }
    } catch { /* 坏帧忽略 */ }
    scheduleRefresh();
  });
  es.addEventListener('job.phase', (e) => {
    lastSseActivityAt = Date.now();
    try {
      const d = JSON.parse(e.data);
      if (d.lock) { lockInfo = d.lock; renderBanner(); }
      if (d.phase === 'warning') toast(`告警：${d.reason}（${d.driverId}）`, true);
    } catch { /* 坏帧忽略 */ }
    scheduleRefresh();
  });
  es.addEventListener('session.updated', () => { lastSseActivityAt = Date.now(); scheduleRefresh(); });
  es.addEventListener('agentTasks.updated', () => { lastSseActivityAt = Date.now(); loadAgentTasks(); });
  // 手动熔断、自动熔断、门槛确认之后服务端会发这两种事件；成员走零探活 /api/agent-cards 秒刷
  es.addEventListener('drivers.changed', () => { loadDrivers({ probe: false }).catch(() => {}); });
  es.addEventListener('presets.changed', () => { loadGates(planDraft?.id).catch(() => {}); });
  // 另一个标签页改了绑定：跟着刷新，避免两边看到不同的「绑」
  es.addEventListener('memberBindings.changed', () => { loadMemberBindings().then(() => loadDrivers({ probe: false })).catch(() => {}); });
  es.onerror = () => {
    if (!es) return;
    // SSE 不可用 → 退回 5s 轮询；重连按 2s→4s→8s→16s→30s 指数退避并加 ±20% 抖动防惊群，页面隐藏时最长 60s 一次
    es.close();
    es = null;
    connMode = 'poll';
    renderConn();
    clearTimeout(esRetry);
    esFailures = Math.min(esFailures + 1, 5);
    const base = Math.min(2000 * 2 ** (esFailures - 1), 30000);
    const raw = document.hidden ? Math.max(base, 60000) : base;
    const delay = Math.round(raw * (0.8 + Math.random() * 0.4));
    esRetry = setTimeout(connectSSE, delay);
  };
}
let esFailures = 0;   // 连续失败次数，onopen 后归零

// ---------------------------------------------------------------- 启动

let driversData = [];
let agentCardsData = [];
let agentCardsDiagnostics = null;
let pluginsData = null;
let initialProbeDone = false;
let cardPopTarget = null;

// 成员显示名：优先采用只读 AgentCard.name，再回退模拟成员短名与 id
const DRIVER_SHORT_NAMES = { 'mock-planner': 'x1', 'mock-writer': 'x2' };
const driverName = (d) => d?.card?.name || DRIVER_SHORT_NAMES[d?.id] || (d?.id ?? '');

function normalizeCardEntry(entry) {
  const c = entry?.card || {};
  const rt = entry?.runtime || {};
  const h = rt.health || null;
  const ok = h ? Boolean(h.ok) : true;
  return {
    id: c.agentId,
    kind: c.kind || 'unknown',
    ok,
    probed: Boolean(h),
    cost: c.execution?.cost ?? null,
    detail: h?.detail || (h ? '' : '尚未探活（点击探活刷新）'),
    creditProbe: h?.creditProbe || c.execution?.creditProbe || 'none',
    circuit: rt.circuit || { tripped: false },
    card: c,
    runtime: rt,
  };
}

function updatePluginsBadge(diag) {
  const badge = $('plugins-badge');
  if (!badge) return;
  const hasWarn = Boolean(diag && ((diag.skipped?.length || 0) + (diag.unmatched?.length || 0) + (diag.strippedAudit?.length || 0) > 0));
  badge.hidden = !hasWarn;
}

// 成员级会话绑定：服务端为唯一真相（/api/member-bindings），localStorage 只当启动缓存。
// ⚠️ 原来只存 localStorage，而 localStorage 按 origin 隔离：面板端口从 7788 顺延到 7789–7797、
//    或者启动脚本用系统默认浏览器打开（Chrome 换 Edge）、或者清一次缓存，绑定就整份消失。
//    这就是「绑定老是掉」的根，不是绑定逻辑本身有问题。
let memberBindings = {};
try {
  memberBindings = JSON.parse(localStorage.getItem('collab.memberBindings') || '{}') || {};
} catch { memberBindings = {}; }
function saveMemberBindings() {
  try { localStorage.setItem('collab.memberBindings', JSON.stringify(memberBindings)); } catch { /* 存不了就只在本次会话生效 */ }
}

/** 从服务端拉绑定，成功就覆盖本地（服务端是真相）；失败保留 localStorage 缓存，离线也能看。
 *  ⚠️ 服务端为空、本地却有绑定 → 这是「以前只存本地」的老数据，必须反向迁上去，
 *     不能直接拿空表覆盖 —— 否则这次升级本身就等于把用户现有绑定清掉一次（第一次打开必丢）。 */
async function loadMemberBindings() {
  try {
    const r = await api('/api/member-bindings');
    const list = Array.isArray(r?.bindings) ? r.bindings : [];
    if (!list.length) {
      const local = Object.entries(memberBindings).filter(([, v]) => v && v.conversationId);
      if (local.length) {
        for (const [driverId, v] of local) {
          await api('/api/member-bindings', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ driverId, conversationId: v.conversationId, title: v.title, accountKey: v.accountKey ?? null }),
          }).catch(() => {});
        }
      }
      return;                       // 本地那份就是真相，保持不动
    }
    const next = {};
    for (const row of list) {
      if (row && row.driverId && row.conversationId) {
        next[row.driverId] = { conversationId: row.conversationId, title: row.title || row.conversationId, accountKey: row.accountKey ?? null };
      }
    }
    memberBindings = next;
    saveMemberBindings();
  } catch { /* 服务端读不到就用缓存，不打扰用户 */ }
}

/** 单条写服务端。失败只提示一次，不阻断本地绑定（下次打开还在）。 */
async function pushMemberBinding(driverId) {
  const b = memberBindings[driverId];
  if (!b) return;
  try {
    await api('/api/member-bindings', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ driverId, conversationId: b.conversationId, title: b.title, accountKey: b.accountKey ?? null }),
    });
  } catch (e) {
    toast(`绑定没能存到服务端（${e.message}）：换浏览器或换端口后会丢，请重试`, true);
  }
}

async function dropMemberBinding(driverId) {
  try {
    await api(`/api/member-bindings?driver=${encodeURIComponent(driverId)}`, { method: 'DELETE' });
  } catch { /* 删不掉也不阻断本地取消 */ }
}

// 工作台专用对话的用量：判断一个对话是不是快满了（满了就换「工作台豆包-2」）
let usageCache = { at: 0, list: [] };
async function loadUsage() {
  if (Date.now() - usageCache.at < 20000 && usageCache.list.length) return usageCache.list;
  try {
    const r = await api('/api/workbench-conversations?limit=300');
    usageCache = { at: Date.now(), list: r.conversations ?? [] };
  } catch { usageCache = { at: Date.now(), list: [] }; }
  return usageCache.list;
}
function usageOf(conversationId) {
  return usageCache.list.find((c) => c.conversationId === conversationId) ?? null;
}
function usageText(u) {
  if (!u) return '还没跑过工作台的单';
  const kb = u.bytes >= 1024 ? (u.bytes / 1024).toFixed(1) + 'KB' : u.bytes + 'B';
  const lv = u.level === 'full' ? ' · 该换新对话了' : (u.level === 'warm' ? ' · 已过半' : '');
  return '跑过 ' + u.tasks + ' 单 · 产物累计 ' + kb + lv;
}
let bindTarget = null;

function closeBindPop() {
  $('bind-pop').classList.remove('on');
  bindTarget = null;
}

function openBindPop(driverId, anchorEl) {
  bindTarget = driverId;
  const pop = $('bind-pop');
  const cur = memberBindings[driverId];
  $('bp-title').textContent = `会话绑定 · ${driverId}`;
  $('bp-cur').textContent = cur ? `当前绑定：${cur.conversationId}` : '当前没绑定：派给它的单会新建对话';
  loadUsage().then((list) => {
    const u = cur ? list.find((c) => c.conversationId === cur.conversationId) : null;
    const el = $('bp-usage');
    if (el) el.textContent = u ? usageText(u) : (cur ? '这个对话还没跑过工作台的单' : '');
  });
  // 绑着的对话在客户端里还在不在：读得到列表才判断，读不到不猜（避免误报让人白白重绑）
  if (cur) {
    api(`/api/conversations?driver=${encodeURIComponent(driverId)}`).then((r) => {
      if (bindTarget !== driverId) return;              // 弹层已经换人/关掉了
      const ids = (r?.conversations ?? []).map((c) => String(c?.conversationId ?? ''));
      if (!ids.length) return;                          // 列表读不到（驱动没开/没登录）就不下结论
      if (ids.includes(cur.conversationId)) return;
      const note = $('bp-note');
      if (note) note.textContent = `⚠️ 绑定的对话 ${cur.conversationId} 在客户端侧栏里已经找不到了（可能被删、被归档，或换了账号）——派单会报「绑定会话打不开」，建议重绑一个。`;
    }).catch(() => { /* 读失败就保持原提示 */ });
  }
  $('bp-input').value = '';
  $('bp-items').innerHTML = '';
  $('bp-note').textContent = '能读列表就读列表；读不到就手填 id，一样能用。';
  pop.classList.add('on');
  const r = anchorEl.getBoundingClientRect();
  const width = Math.min(380, window.innerWidth * 0.86);
  pop.style.left = `${Math.max(10, Math.min(r.left, window.innerWidth - width - 12))}px`;
  pop.style.top = `${Math.max(10, Math.min(r.bottom + 8, window.innerHeight - 280))}px`;
}

/** 绑定落到单上：表单里还没绑定对话的任务，一起改成「这个成员 + 这个对话」。 */
function applyMemberBinding(driverId, conversationId, title) {
  const id = String(conversationId || '').trim();
  if (!id) return;
  memberBindings[driverId] = { conversationId: id, title: title || id };
  saveMemberBindings();
  const accountKey = (convCatalog.items || []).find((c) => c.driverId === driverId)?.accountKey ?? driverId;
  memberBindings[driverId].accountKey = accountKey;
  pushMemberBinding(driverId);
  let changed = 0;
  for (const t of formTasks) {
    if (t.conversationRef) continue;
    t.conversationRef = { driverId, accountKey, conversationId: id, title: title || id };
    t.preferredDriverId = driverId;
    changed += 1;
  }
  if (changed) renderFormRows();
  loadDrivers();
  toast(`${driverId} 绑到 ${id.slice(0, 16)}…；${changed} 条任务改走这个对话`);
}

$('bp-save').addEventListener('click', () => {
  if (!bindTarget) return;
  const v = $('bp-input').value.trim();
  if (!v) { $('bp-note').textContent = '先填一个对话 id。'; return; }
  applyMemberBinding(bindTarget, v, v);
  closeBindPop();
});

$('bp-clear').addEventListener('click', () => {
  if (!bindTarget) return;
  delete memberBindings[bindTarget];
  saveMemberBindings();
  dropMemberBinding(bindTarget);
  let changed = 0;
  for (const t of formTasks) {
    if (t.conversationRef?.driverId === bindTarget) {
      t.conversationRef = null;
      t.preferredDriverId = '';
      changed += 1;
    }
  }
  if (changed) renderFormRows();
  loadDrivers();
  toast(`${bindTarget} 的绑定已取消`);
  closeBindPop();
});

$('bp-list').addEventListener('click', async () => {
  if (!bindTarget) return;
  $('bp-note').textContent = '正在读对话列表…';
  $('bp-items').innerHTML = '';
  try {
    const r = await api(`/api/conversations?driver=${encodeURIComponent(bindTarget)}`);
    if (!r.ok) throw new Error(r.error || '读取失败');
    const items = r.conversations ?? [];
    $('bp-note').textContent = r.note || (items.length ? `共 ${items.length} 个对话，点一个就绑上。` : '没有可读的对话，手填 id。');
    $('bp-items').innerHTML = items.map((c) => {
      const name = String(c.title || c.conversationId).slice(0, 60);
      return `<div class="bp-item" data-pick="${esc(c.conversationId)}" data-title="${esc(name)}">${esc(name)}<span class="sub">${esc(c.conversationId)} · ${esc(usageText(usageOf(c.conversationId)))}</span></div>`;
    }).join('');
    for (const el of $('bp-items').querySelectorAll('[data-pick]')) {
      el.addEventListener('click', () => {
        applyMemberBinding(bindTarget, el.dataset.pick, el.dataset.title);
        closeBindPop();
      });
    }
  } catch (error) {
    $('bp-note').textContent = `读不到列表：${error.message}。手填 id 一样能用。`;
  }
});

function closeCardPop() {
  const pop = $('card-pop');
  if (pop) pop.classList.remove('on');
  cardPopTarget = null;
}

function renderCardPop(driverId) {
  const pop = $('card-pop');
  if (!pop) return;
  const d = driversData.find((x) => x.id === driverId);
  if (!d) {
    pop.innerHTML = `<div class="cp-head"><div class="cp-title-wrap"><div class="cp-name">${esc(driverId)}</div><div class="cp-sub">未找到工牌数据</div></div><button type="button" class="ghost mini" data-card-act="close">关闭</button></div>`;
    return;
  }
  const c = d.card || {};
  const cir = d.circuit ?? { tripped: false };
  const creditUnknown = d.creditProbe === 'ui-menu-only';
  const dotCls = cir.tripped ? 'bad' : (!d.ok ? 'bad' : (!d.probed || creditUnknown ? 'warn' : 'ok'));
  const statusText = cir.tripped ? (cir.manual ? '手动熔断' : '已熔断')
    : (!d.probed ? '待探活' : (d.ok ? '在线可用' : '离线不可用'));
  const caps = Array.isArray(c.capabilities) ? c.capabilities : [];
  const tags = Array.isArray(c.tags) ? c.tags : [];
  const sup = c.execution?.supports || {};
  const supText = [
    sup.inlineCapture ? '内联抓图' : '',
    sup.listConversations ? '读对话列表' : '',
  ].filter(Boolean).join(' · ') || '基础收发';
  const stripped = (agentCardsDiagnostics?.strippedAudit || []).filter((x) => x && x.agentId === d.id);
  const b = memberBindings[d.id];
  const endpoint = c.transport?.endpoint || '无';
  pop.innerHTML = `
    <div class="cp-head">
      <div class="cp-title-wrap">
        <div class="cp-name"><span class="dot ${dotCls}"></span>${esc(driverName(d))}<span class="pill">${esc(c.kind || d.kind)}</span></div>
        <div class="cp-sub">${esc(d.id)}${c.version ? ` · v${esc(c.version)}` : ''}</div>
        <div class="cp-badges">
          <span class="pill ${cir.tripped || !d.ok ? 'bad' : (!d.probed || creditUnknown ? 'warn' : 'ok')}">${esc(statusText)}</span>
          <span class="pill" title="工牌仅作只读能力声明，权限/审批/锁均以服务端规则为准">${esc(c.authority === 'declaration-only' ? '仅声明' : (c.authority || '只读'))}</span>
          ${creditUnknown ? '<span class="pill warn">额度未核</span>' : ''}
          ${b ? '<span class="pill ok">已绑对话</span>' : ''}
        </div>
      </div>
      <button type="button" class="ghost mini" data-card-act="close" title="关闭（Esc）">关闭</button>
    </div>
    ${c.description ? `<p class="cp-desc">${esc(c.description)}</p>` : ''}
    ${creditUnknown ? '<div class="cp-warn">⚠ 积分余额仅在客户端头像菜单可见，只读探活无法读取。余额耗尽时会先派单失败一次再自动熔断，请人工确认余额。</div>' : ''}
    ${cir.tripped ? `<div class="cp-bad">熔断原因：${esc(cir.reason || '未填')}${cir.expiresAt ? ` · 预计 ${esc(fmtTime(cir.expiresAt))} 恢复` : ''}</div>` : ''}
    ${stripped.length ? `<div class="cp-warn">诊断：该工牌有越权字段已被服务端自动剥离（${esc(stripped.map((x) => (x.keys || []).join(', ')).join('；'))}）。</div>` : ''}
    <div class="cp-specs">
      <div class="cp-spec"><span class="k">协议 / 端点</span><span class="v" title="${esc(`${c.transport?.type || '—'} · ${endpoint}`)}">${esc(c.transport?.type || '—')} · ${esc(endpoint)}</span></div>
      <div class="cp-spec"><span class="k">执行池 / 成本</span><span class="v">${esc(c.execution?.pool || '—')} · cost ${esc(d.cost ?? '—')}</span></div>
      <div class="cp-spec"><span class="k">额度探测</span><span class="v">${esc(d.creditProbe || 'none')}</span></div>
      <div class="cp-spec"><span class="k">附加支持</span><span class="v" title="${esc(supText)}">${esc(supText)}</span></div>
    </div>
    ${caps.length ? `<div class="cp-sec-title">能力声明（${caps.length}）</div><div class="cap-list">${caps.map((cap) => {
      const pct = Math.max(0, Math.min(100, Math.round(Number(cap.level || 0) * 100)));
      return `<div class="cap-row"><span class="cap-id" title="${esc(cap.id)}">${esc(cap.id)}</span><span class="cap-bar"><i style="width:${pct}%"></i></span><span class="cap-val">${esc(Number(cap.level || 0).toFixed(2))}</span></div>`;
    }).join('')}</div>` : ''}
    ${tags.length ? `<div class="cp-sec-title">标签</div><div class="cp-tags">${tags.map((t) => `<span class="pill">${esc(t)}</span>`).join('')}</div>` : ''}
    <div class="cp-runtime">运行态：${esc(d.detail || '—')}${b ? `<br>绑定对话：<span class="mono">${esc(b.conversationId)}</span>` : ''}</div>
    <div class="cp-foot">
      <button type="button" class="ghost mini" data-card-act="probe">立即探活</button>
      <button type="button" class="ghost mini" data-card-act="bind">${b ? '换绑对话' : '绑定对话'}</button>
      <span class="spacer"></span>
      ${cir.tripped
        ? `<button type="button" class="ghost mini" data-card-act="reset">解除熔断</button>`
        : `<button type="button" class="danger mini" data-card-act="trip">手动熔断</button>`}
    </div>
  `;
}

function openCardPop(driverId, anchorEl) {
  closeBindPop();
  cardPopTarget = driverId;
  const pop = $('card-pop');
  if (!pop) return;
  renderCardPop(driverId);
  pop.classList.add('on');
  const r = anchorEl.getBoundingClientRect();
  const width = Math.min(440, window.innerWidth * 0.92);
  pop.style.left = `${Math.max(10, Math.min(r.left, window.innerWidth - width - 12))}px`;
  pop.style.top = `${Math.max(10, Math.min(r.bottom + 8, window.innerHeight - 360))}px`;
}

async function circuitAction(driverId, act) {
  let reason = null;
  if (act === 'trip') {
    reason = window.prompt(`熔断 ${driverId} 的原因（会显示在成员状态里，别人能看到为什么）`, '');
    if (reason === null) return;
  }
  try {
    await api('/api/drivers/circuit', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ driverId, action: act, reason, by: operatorName() }),
    });
    toast(act === 'trip' ? `已熔断 ${driverId}：冷却期内不会派单给它` : `已解除 ${driverId} 的熔断`);
    await loadDrivers({ probe: false });
    if (!$('plugins-sec')?.hidden) renderPlugins();
  } catch (e) {
    toast(e.message, true);
  }
}

document.addEventListener('click', (ev) => {
  const btn = ev.target.closest?.('[data-bind]');
  if (btn) {
    ev.stopPropagation();
    closeCardPop();
    openBindPop(btn.dataset.bind, btn);
    return;
  }
  const cact = ev.target.closest?.('#card-pop [data-card-act]');
  if (cact && cardPopTarget) {
    const act = cact.dataset.cardAct;
    const targetId = cardPopTarget;
    if (act === 'close') { closeCardPop(); return; }
    if (act === 'bind') {
      closeCardPop();
      const anchor = document.querySelector(`#drivers [data-bind="${CSS.escape(targetId)}"]`) || cact;
      openBindPop(targetId, anchor);
      return;
    }
    if (act === 'probe') {
      cact.disabled = true;
      loadDrivers({ probe: true })
        .then(() => toast(`已完成 ${targetId} 实时探活`))
        .catch((e) => toast('探活失败：' + e.message, true))
        .finally(() => { cact.disabled = false; });
      return;
    }
    if (act === 'trip' || act === 'reset') {
      cact.disabled = true;
      circuitAction(targetId, act).finally(() => { cact.disabled = false; });
      return;
    }
  }
  const chip = ev.target.closest?.('[data-card-open]');
  if (chip) {
    const id = chip.dataset.cardOpen;
    if (cardPopTarget === id && $('card-pop')?.classList.contains('on')) closeCardPop();
    else openCardPop(id, chip);
    return;
  }
  const bpop = $('bind-pop');
  if (bpop && bpop.classList.contains('on') && !bpop.contains(ev.target)) closeBindPop();
  const cpop = $('card-pop');
  if (cpop && cpop.classList.contains('on') && !cpop.contains(ev.target)) closeCardPop();
});

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') {
    closeCardPop();
    closeBindPop();
  }
});

async function loadDrivers(opts = {}) {
  const probe = Boolean(opts && opts.probe);
  try {
    let nextList = null;
    if (probe) {
      const dr = await api('/api/drivers');
      const probed = Array.isArray(dr?.drivers) ? dr.drivers : [];
      try {
        const cr = await api('/api/agent-cards');
        if (Array.isArray(cr?.cards)) {
          agentCardsData = cr.cards;
          agentCardsDiagnostics = cr.diagnostics ?? null;
          if (cr.lock) { lockInfo = cr.lock; renderBanner(); }
          nextList = cr.cards.map(normalizeCardEntry);
        }
      } catch { /* 回退到 drivers 返回 */ }
      if (!nextList) nextList = probed;
    } else {
      let usedCards = false;
      try {
        const cr = await api('/api/agent-cards');
        if (Array.isArray(cr?.cards)) {
          usedCards = true;
          agentCardsData = cr.cards;
          agentCardsDiagnostics = cr.diagnostics ?? null;
          if (cr.lock) { lockInfo = cr.lock; renderBanner(); }
          nextList = cr.cards.map(normalizeCardEntry);
          const real = nextList.filter((d) => d.kind !== 'mock');
          if (real.length && real.every((d) => !d.probed) && !initialProbeDone) {
            initialProbeDone = true;
            setTimeout(() => loadDrivers({ probe: true }).catch(() => {}), 30);
          }
        }
      } catch { /* 兼容旧后端/模拟环境，回退 /api/drivers */ }
      if (!usedCards) {
        const dr = await api('/api/drivers');
        nextList = Array.isArray(dr?.drivers) ? dr.drivers : [];
      }
    }
    driversData = nextList ?? [];
    updatePluginsBadge(agentCardsDiagnostics);
    // 顶部成员状态条只放真成员：模拟成员（mock）不放上去，它们只在演练里用
    const shown = driversData.filter((d) => d.kind !== 'mock');
    $('drivers').innerHTML = shown.map((d) => {
      const c = d.circuit ?? { tripped: false };
      const creditUnknown = d.ok && !c.tripped && d.creditProbe === 'ui-menu-only';
      const cls = c.tripped ? 'bad' : (!d.ok ? 'bad' : (!d.probed || creditUnknown ? 'warn' : 'ok'));
      const tip = c.tripped
        ? `已熔断：${c.reason || '未填'}${c.expiresAt ? `，${fmtTime(c.expiresAt)} 恢复` : ''}（点击查看工牌）`
        : `${!d.probed ? '待探活' : (d.ok ? '可用' : '不可用')} ${d.detail || ''}${creditUnknown ? ' · 额度未核' : ''}（点击查看工牌）`;
      const b = memberBindings[d.id];
      const bindTip = b ? `已绑定对话 ${b.conversationId}（点开可换）` : '绑定这个成员用哪个对话';
      const btn = `<button class="bind-btn${b ? ' bound' : ''}" type="button" data-bind="${esc(d.id)}" title="${esc(bindTip)}">绑</button>`;
      const creditTag = creditUnknown ? '<em class="drv-credit">未核</em>' : '';
      return `<span class="drv-chip${c.tripped ? ' tripped' : ''}" data-card-open="${esc(d.id)}" title="${esc(tip)}" role="button" tabindex="0"><span class="dot ${cls}"></span><span class="drv-name">${esc(driverName(d))}</span>${creditTag}${c.tripped ? '（熔断）' : ''}${btn}</span>`;
    }).join('');
    $('drivers').title = shown.map((d) => `${driverName(d)}(${d.kind}) ${d.ok ? '可用' : '不可用'} ${d.detail || ''}`).join('\n');
    if (!shown.length) $('drivers').textContent = '未配置成员';
    renderMembers();
    if (cardPopTarget && $('card-pop')?.classList.contains('on')) renderCardPop(cardPopTarget);
    if (!$('plugins-sec')?.hidden && pluginsData) renderPlugins();
  } catch { /* 驱动探活失败不影响主流程 */ }
}

$('drivers')?.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Enter' && ev.key !== ' ') return;
  const chip = ev.target.closest?.('[data-card-open]');
  if (!chip || ev.target.closest('[data-bind]')) return;
  ev.preventDefault();
  openCardPop(chip.dataset.cardOpen, chip);
});

async function loadPlugins() {
  const body = $('plugins-body');
  if (!body) return;
  try {
    const data = await api('/api/plugins');
    if (!data || !data.registry) {
      pluginsData = null;
      if ($('plugins-count')) $('plugins-count').textContent = '0';
      body.innerHTML = '<div class="card empty">当前后端未提供 /api/plugins 底座元数据。</div>';
      return;
    }
    pluginsData = data;
    if (data.cards) {
      agentCardsDiagnostics = data.cards;
      updatePluginsBadge(data.cards);
    }
    renderPlugins();
  } catch (e) {
    body.innerHTML = `<div class="card empty" style="color:var(--bad-text)">读取底座信息失败：${esc(e.message)}</div>`;
  }
}

function renderPlugins() {
  const body = $('plugins-body');
  if (!body || !pluginsData?.registry) return;
  const reg = pluginsData.registry;
  const drivers = Array.isArray(reg.drivers) ? reg.drivers : [];
  const rulesets = Array.isArray(reg.rulesets) ? reg.rulesets : [];
  const notifiers = Array.isArray(reg.notifiers) ? reg.notifiers : [];
  const verifiers = Array.isArray(reg.verifiers) ? reg.verifiers : [];
  const diag = pluginsData.cards || agentCardsDiagnostics || {};
  const totalSlots = drivers.length + rulesets.length + notifiers.length + verifiers.length;
  if ($('plugins-count')) $('plugins-count').textContent = totalSlots;

  const skipped = Array.isArray(diag.skipped) ? diag.skipped : [];
  const unmatched = Array.isArray(diag.unmatched) ? diag.unmatched : [];
  const stripped = Array.isArray(diag.strippedAudit) ? diag.strippedAudit : [];
  const hasWarn = Boolean(skipped.length || unmatched.length || stripped.length);
  const diagDetail = hasWarn ? JSON.stringify({ skipped, unmatched, strippedAudit: stripped }, null, 2) : '';

  const slotCard = (title, list, renderItem) => `
    <div class="card pg-slot">
      <h3>${esc(title)} <span class="count">${list.length}</span></h3>
      <div class="pg-list">${list.length ? list.map(renderItem).join('') : '<div class="empty" style="padding:12px">当前槽位暂无注册项（预留扩展）</div>'}</div>
    </div>`;

  const cardTiles = driversData.map((d) => {
    const c = d.card || {};
    const cir = d.circuit ?? { tripped: false };
    const creditUnknown = d.creditProbe === 'ui-menu-only';
    const dotCls = cir.tripped ? 'bad' : (!d.ok ? 'bad' : (!d.probed || creditUnknown ? 'warn' : 'ok'));
    const statusText = cir.tripped ? '已熔断' : (!d.probed ? '待探活' : (d.ok ? '可用' : '离线'));
    return `<div class="pg-card" data-pg-driver="${esc(d.id)}">
      <div class="top">
        <span class="dot ${dotCls}"></span>
        <b>${esc(driverName(d))}</b>
        <span class="pill">${esc(c.kind || d.kind)}</span>
        <span class="pill ${cir.tripped || !d.ok ? 'bad' : (!d.probed || creditUnknown ? 'warn' : 'ok')}" style="margin-left:auto">${esc(statusText)}</span>
      </div>
      <div class="desc">${esc(c.description || d.detail || '—')}</div>
      <div class="fp">${esc(d.id)} · ${esc(c.transport?.type || '—')} · ${esc(c.execution?.pool || '—')} · cost ${esc(d.cost ?? '—')}${creditUnknown ? ' · 额度未核' : ''}</div>
      <div class="acts">
        <button type="button" class="ghost mini" data-pg-act="card" data-id="${esc(d.id)}">查看工牌</button>
        ${d.kind !== 'mock' ? (cir.tripped
          ? `<button type="button" class="ghost mini" data-pg-act="reset" data-id="${esc(d.id)}">解除熔断</button>`
          : `<button type="button" class="danger mini" data-pg-act="trip" data-id="${esc(d.id)}">手动熔断</button>`) : ''}
      </div>
    </div>`;
  }).join('');

  body.innerHTML = `
    <div class="pg-stats">
      <div class="pg-stat"><div class="k">Driver 驱动槽位</div><div class="v">${drivers.length}</div></div>
      <div class="pg-stat"><div class="k">Ruleset 规则槽位</div><div class="v">${rulesets.length}</div></div>
      <div class="pg-stat"><div class="k">Notify 通知槽位</div><div class="v">${notifiers.length}</div></div>
      <div class="pg-stat"><div class="k">Verifier 验收槽位</div><div class="v">${verifiers.length}</div></div>
      <div class="pg-stat"><div class="k">AgentCard 工牌数</div><div class="v">${esc(diag.totalCards ?? driversData.length)}</div></div>
    </div>
    <div class="pg-diag${hasWarn ? ' warn' : ''}">
      <div>${hasWarn
        ? `⚠ 本地工牌加载存在诊断提醒：跳过 ${skipped.length} · 未匹配 ${unmatched.length} · 剥离字段 ${stripped.length}`
        : `✓ 工牌目录健康（共 ${esc(diag.totalCards ?? driversData.length)} 张，无跳过 / 未匹配 / 越权字段）`}</div>
      ${diag.cardsDir ? `<div class="fp" style="margin-top:4px">目录：${esc(diag.cardsDir)}</div>` : ''}
      ${diagDetail ? `<pre>${esc(diagDetail)}</pre>` : ''}
    </div>
    <div class="pg-grid">
      ${slotCard('Driver · 驱动', drivers, (x) => `<div class="pg-item"><div class="main"><div class="nm mono">${esc(x.kind)}</div><div class="sub">协议：${esc(x.manifest?.protocol || '—')}</div></div><span class="pill">${x.manifest?.builtin ? '内置' : '插件'}</span></div>`)}
      ${slotCard('Ruleset · 会议规则', rulesets, (x) => `<div class="pg-item"><div class="main"><div class="nm">${esc(x.name || x.id)} <span class="fp">${esc(x.id)}</span></div><div class="sub">${esc(x.tagline || '')} · ${esc(x.minPlayers ?? '?')}–${esc(x.maxPlayers ?? '?')} 人</div></div><span class="pill${x.panelCreate ? ' ok' : ''}">${x.panelCreate ? '可建局' : '预设'}</span></div>`)}
      ${slotCard('Notify · 通知通道', notifiers, (x) => `<div class="pg-item"><div class="main"><div class="nm mono">${esc(x.type)}</div><div class="sub">通道协议：${esc(x.manifest?.protocol || '—')}</div></div><span class="pill">${x.manifest?.builtin ? '内置' : '插件'}</span></div>`)}
      ${slotCard('Verifier · 验收器', verifiers, (x) => `<div class="pg-item"><div class="main"><div class="nm mono">${esc(x.id || x.name || 'custom')}</div><div class="sub">${esc(x.manifest?.description || '')}</div></div><span class="pill">扩展</span></div>`)}
    </div>
    <div class="cp-sec-title" style="margin-top:6px">只读 Agent 工牌全览（${driversData.length}）· authority: declaration-only</div>
    <div class="pg-cards-grid">${cardTiles || '<div class="empty">暂无工牌</div>'}</div>
  `;
}

$('plugins-sec')?.addEventListener('click', (ev) => {
  const btn = ev.target.closest('button[data-pg-act]');
  if (!btn) return;
  const act = btn.dataset.pgAct;
  const id = btn.dataset.id;
  if (!id) return;
  if (act === 'card') { openCardPop(id, btn); return; }
  if (act === 'trip' || act === 'reset') {
    btn.disabled = true;
    circuitAction(id, act).finally(() => { btn.disabled = false; });
  }
});

function renderMembers() {
  const el = $('members-body');
  if (!el) return;
  // 右栏成员状态也只放真成员：模拟成员不上桌，演练时才在下拉里出现
  const realMembers = driversData.filter((d) => d.kind !== 'mock');
  if (!realMembers.length) { el.innerHTML = '<div class="empty">没有配置成员</div>'; return; }
  // 右栏 360px：两行一张卡。第一行 id / kind / cost + 熔断按钮，第二行状态（熔断原因或 detail）。
  // 2026-12-12：原来三行（第三行只放一个按钮），单卡 98px，三张占右栏 36%，压成两行后约 56px。
  el.innerHTML = realMembers.map((d) => {
    const c = d.circuit ?? { tripped: false };
    // 三态：熔断 / 连得上但额度不可读 / 连得上且额度不适用。
    // 「额度未核」不能说成绿灯——这正是用户骂的「积分空了照样亮绿灯」。
    const creditUnknown = d.ok && !c.tripped && d.creditProbe === 'ui-menu-only';
    const dotCls = c.tripped ? 'bad' : (d.ok ? (creditUnknown ? 'warn' : 'ok') : 'bad');
    const creditTip = creditUnknown
      ? '额度未核：探活只证明页面连得上；积分余额只在头像菜单里，只读探测拿不到。余额为 0 时会先派单失败一次才熔断。'
      : '';
    const tip = [d.detail, creditTip, c.tripped
      ? `熔断原因：${c.reason || '未填'}${c.expiresAt ? `，${fmtTime(c.expiresAt)} 恢复` : ''}` : '']
      .filter(Boolean).join('；');
    // 第二行：状态词恒定在最左，后面跟 detail 或熔断原因。
    // 2026-12-12：上一版把「未熔断」做成 detail 为空时的兜底，健康成员的那行就只剩 detail，
    // 用户问「最上面的状态怎么没了」——dot 的绿点不能代替字。状态词必须常显。
    // 三态：已熔断（红）/ 连不上（红，探活失败）/ 未熔断（灰）。红点配「未熔断」会自相矛盾，
    // 所以探活失败单独给「离线」这个词。
    const statusWord = c.tripped
      ? (c.manual ? '手动熔断' : '已熔断')
      : (d.ok ? '未熔断' : '离线');
    const statusBad = c.tripped || !d.ok;
    const detailText = c.tripped
      ? [c.reason || '', c.expiresAt ? `${fmtTime(c.expiresAt)} 恢复` : ''].filter(Boolean).join(' · ')
      : (d.detail || '');
    const state = `${creditUnknown ? '<span class="cwarn" title="探活只证明页面连得上；积分余额只在头像菜单里，只读探测拿不到。余额为 0 时会先派单失败一次才熔断。">额度未核</span>' : ''}
      <span class="fp"><b class="sw ${statusBad ? 'sw-bad' : 'sw-ok'}">${statusWord}</b>${detailText ? ` · ${esc(detailText)}` : ''}</span>`;
    return `<div class="mcard" data-driver="${esc(d.id)}">
      <div class="m1">
        <span class="dot ${dotCls}"></span>
        <b class="mono">${esc(driverName(d))}</b>
        <span class="pill">${esc(d.kind)}</span>
        <span class="fp">cost ${esc(d.cost ?? '—')}</span>
        ${c.tripped
          ? '<button class="ghost danger mact" data-mact="reset" title="解除熔断，恢复派单">解除</button>'
          : '<button class="danger mact" data-mact="trip" title="熔断这个成员，暂时不派单给它">熔断</button>'}
      </div>
      <div class="m2" title="${esc(tip)}">${state}</div>
    </div>`;
  }).join('');
  markMemberDots(el);
}

/** 操作人署名：门槛确认和手动熔断都记这个名字。只存在本机浏览器里。 */
function operatorName() {
  try { return localStorage.getItem('collab-operator') || ''; } catch { return ''; }
}

$('members-sec')?.addEventListener('click', async (ev) => {
  const btn = ev.target.closest('button[data-mact]');
  if (!btn) return;
  const driverId = btn.closest('[data-driver]')?.dataset.driver;
  const act = btn.dataset.mact;
  let reason = null;
  if (act === 'trip') {
    reason = window.prompt(`熔断 ${driverId} 的原因（会显示在成员状态里，别人能看到为什么）`, '');
    if (reason === null) return;
  }
  btn.disabled = true;
  try {
    await api('/api/drivers/circuit', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ driverId, action: act, reason, by: operatorName() }),
    });
    toast(act === 'trip' ? `已熔断 ${driverId}：冷却期内不会派单给它` : `已解除 ${driverId} 的熔断`);
  } catch (e) {
    toast(e.message, true);
    btn.disabled = false;
    return;
  }
  await loadDrivers();
});

async function refreshAll(opts = {}) {
  const probe = Boolean(opts && opts.probe);
  boot.step(1, '正在连接工作台…');
  try {
    // 成员绑定与核心只读请求并行发起，避免串行阻塞首屏
    const bindingsPromise = loadMemberBindings();
    await Promise.all([
      loadApprovals(),
      loadSessions(),
      bindingsPromise.then(() => loadDrivers({ probe })),
      loadLock(),
      loadAgentTasks(),
    ]);
    if (current) await loadDetail();
    else detailData = null;
    renderBoard();
    // 编队视图开着时跟着刷新：在跑色带靠 end ?? Date.now() 变长，刷新才有新宽度
    if (fleetView) await loadFleet();
    renderBanner();
    renderConn();
    $('job-count').textContent = (detailData?.tasks ?? []).length;
    $('root-label').textContent = '已连接';
    motionPrimed = true;
    if (connMode === 'offline') { connMode = es ? 'sse' : 'poll'; renderConn(); }
  } catch (e) {
    connMode = 'offline';
    renderConn();
    $('root-label').textContent = '连接失败：' + e.message;
    toast(e.message, true);
  }
}

$('refresh').addEventListener('click', () => refreshAll({ probe: true }));

// 通知里的深链形如 /#session=<id>：进来直接定位到该会话，省一次点击
function applyHash() {
  const m = location.hash.match(/session=([0-9A-Za-z_-]+)/);
  if (!m) return false;
  current = m[1];
  // 深链进来时这个会话的所有任务都是「第一次见」，按历史播种，不播满屏入场动画
  motionPrimed = false;
  refreshAll().finally(() => { motionPrimed = true; });
  return true;
}
window.addEventListener('hashchange', applyHash);

refreshAll()
  // step(2) 内部按 BOOT_STEP_AT 配速；finish() 内部保证最短停留 1.6s，这里不再叠加固定等待
  .then(() => { boot.dataReady = true; boot.dataAt = performance.now(); boot.step(2, '已连接，整理看板…'); })
  // SSE 必须等遮罩彻底清场后再建连：onopen 后服务端 250ms 防抖会推一次全量刷新，
  // 那一次渲染（148 行 + 详情）正好压在 Act3 的 460ms 退场窗口里 —— 这排是「整段不流畅」的主因。
  .finally(() => { boot.finish(); applyHash(); motion.whenReady(connectSSE); loadPresets(); });
// 5s 轮询兜底：SSE 在线且近 4.5s 内刚有推送时跳过重复轮询；切回可见页时防抖补刷一次。
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    if (!busy) scheduleRefresh();
    // 隐藏期间被拉长到 60s 的 SSE 退避，切回前台时立即尝试重连
    if (!es && boot.done) {
      clearTimeout(esRetry);
      esFailures = 0;
      connectSSE();
    }
  }
});
timer = setInterval(() => {
  if (busy || document.visibilityState !== 'visible') return;
  if (connMode === 'sse') {
    if (Date.now() - lastSseActivityAt < 4500) return;
    loadDrivers({ probe: false }).catch(() => {});
    loadLock().then(renderBanner).catch(() => {});
    loadAgentTasks().catch(() => {});
  } else {
    refreshAll({ probe: false });
  }
}, 5000);
