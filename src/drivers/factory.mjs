/**
 * 工厂 —— 把配置里的 driver 描述实例化成对象。
 *
 * 层与层的解耦点就在这：controller 只拿到符合 MemberDriver 契约的对象，
 * 具体是 mock 还是豆包，由这里按 kind 决定。新增成员只需在此注册一行。
 */
import { fileURLToPath } from 'node:url';
import { MockDriver } from './MockDriver.mjs';
import { DoubaoDriver } from './DoubaoDriver.mjs';
import { WorkBuddyDriver } from './WorkBuddyDriver.mjs';
import { WorkBuddyCliDriver } from './WorkBuddyCliDriver.mjs';
import { assertDriver } from './MemberDriver.mjs';

// 选择器按 kind 取同目录下的同名文件。这样配置里可以不写 selectorsPath，
// 整个目录拷到别人机器上就能跑 —— 写死绝对路径是分享时的头号障碍。
const localSelector = (name) => fileURLToPath(new URL(`./${name}`, import.meta.url));

const REGISTRY = {
  mock: (spec) => new MockDriver(spec),
  doubao: (spec) => new DoubaoDriver(spec),
  // 两条通往同一个应用的路：workbuddy = CDP 驱动界面；workbuddy-cli = 内置 CLI（推荐）
  workbuddy: (spec) => new WorkBuddyDriver({
    ...spec,
    selectorsPath: spec.selectorsPath ?? localSelector('workbuddy-selectors.json'),
  }),
  'workbuddy-cli': (spec) => new WorkBuddyCliDriver(spec),
  // DSH 也是 Electron，复用同一套 CDP 驱动，只换选择器文件与端口（9224）。
  // 没有 CLI：app.asar.unpacked 里只有 libreoffice-kit 与日志导出，主程序在 app.asar 内。
  dsh: (spec) => new WorkBuddyDriver({
    ...spec,
    kind: 'dsh',
    selectorsPath: spec.selectorsPath ?? localSelector('dsh-selectors.json'),
  }),
  // 千问办公也是 Electron；复用 CDP 驱动，选择器/端口单独配。
  qwenwork: (spec) => new WorkBuddyDriver({
    ...spec,
    kind: 'qwenwork',
    selectorsPath: spec.selectorsPath ?? localSelector('qwenwork-selectors.json'),
  }),
};

/**
 * @param {Array<object>} specs 配置里的 drivers 数组
 * @returns {{drivers: Array, skipped: Array<{id: string, reason: string}>}}
 */
export function createDrivers(specs = []) {
  const drivers = [];
  const skipped = [];
  for (const spec of specs) {
    if (spec.enabled === false) {
      skipped.push({ id: spec.id ?? '(未命名)', reason: '配置中已禁用' });
      continue;
    }
    const factory = REGISTRY[spec.kind];
    if (!factory) {
      skipped.push({ id: spec.id ?? '(未命名)', reason: `未知 kind：${spec.kind}` });
      continue;
    }
    let driver;
    try {
      driver = factory(spec);
    } catch (error) {
      skipped.push({ id: spec.id ?? '(未命名)', reason: `实例化失败：${error.message}` });
      continue;
    }
    const check = assertDriver(driver);
    if (!check.ok) {
      skipped.push({ id: driver.id, reason: `契约不满足：${check.errors.join('; ')}` });
      continue;
    }
    drivers.push(driver);
  }
  return { drivers, skipped };
}

export { MockDriver, DoubaoDriver, WorkBuddyDriver, WorkBuddyCliDriver };
