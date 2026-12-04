/**
 * 工厂 —— 把配置里的 driver 描述实例化成对象。
 *
 * 层与层的解耦点就在这：controller 只拿到符合 MemberDriver 契约的对象，
 * 具体是 mock 还是豆包，由这里按 kind 决定。新增成员只需在此注册一行。
 */
import { MockDriver } from './MockDriver.mjs';
import { DoubaoDriver } from './DoubaoDriver.mjs';
import { WorkBuddyDriver } from './WorkBuddyDriver.mjs';
import { WorkBuddyCliDriver } from './WorkBuddyCliDriver.mjs';
import { assertDriver } from './MemberDriver.mjs';

const REGISTRY = {
  mock: (spec) => new MockDriver(spec),
  doubao: (spec) => new DoubaoDriver(spec),
  // 两条通往同一个应用的路：workbuddy = CDP 驱动界面；workbuddy-cli = 内置 CLI（推荐）
  workbuddy: (spec) => new WorkBuddyDriver(spec),
  'workbuddy-cli': (spec) => new WorkBuddyCliDriver(spec),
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
