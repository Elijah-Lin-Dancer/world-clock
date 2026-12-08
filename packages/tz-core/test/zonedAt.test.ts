import { describe, expect, it } from 'vitest';
import { asInstant, zonedAt } from '../src/index';

/**
 * 第一批的**预期红**测试。
 *
 * 它现在必须失败，且失败原因必须是 `not implemented: zonedAt`。
 * 如果它莫名其妙通过了，说明有人把实现塞进来了而没走第二批的流程。
 * 第二批把它变绿，才算走完一个完整循环（对应 ACCEPTANCE M2 的第一条用例）。
 */
describe('zonedAt', () => {
  it('同一绝对时刻：东京比北京早 1 小时', () => {
    // 2026-12-09T02:00:00Z，两地都在冬季、无夏令时
    const at = asInstant(Date.UTC(2026, 11, 9, 2, 0));

    const tokyo = zonedAt('Asia/Tokyo', at);
    const beijing = zonedAt('Asia/Shanghai', at);

    expect(tokyo.local.hour).toBe(11);
    expect(beijing.local.hour).toBe(10);
    expect(tokyo.utcOffsetMinutes).toBe(540);
    expect(beijing.utcOffsetMinutes).toBe(480);
    expect(tokyo.isDST).toBe(false);
  });
});
