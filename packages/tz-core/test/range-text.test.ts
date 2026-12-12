import { describe, expect, it } from 'vitest';
import { timeRangeOnAxis } from '../src/time';

describe('timeRangeOnAxis · 跨日文案', () => {
  it('起点在前一天、终点在当天时，终点仍标「次日」', () => {
    expect(
      timeRangeOnAxis(
        { year: 2026, month: 12, day: 14, hour: 20, minute: 0 },
        { year: 2026, month: 12, day: 15, hour: 5, minute: 0 },
        { year: 2026, month: 12, day: 15 },
        'zh',
      ),
    ).toBe('前一天 20:00–次日 05:00');
  });

  it('起点在当天、终点在次日时保持原写法', () => {
    expect(
      timeRangeOnAxis(
        { year: 2026, month: 12, day: 15, hour: 20, minute: 0 },
        { year: 2026, month: 12, day: 16, hour: 5, minute: 0 },
        { year: 2026, month: 12, day: 15 },
        'zh',
      ),
    ).toBe('20:00–次日 05:00');
  });
});
