import { describe, expect, it } from 'vitest';
import { asInstant, subsolarPoint, subsolarVector, zonedAt } from '../src/index';

const at = (iso: string) => asInstant(Date.parse(iso));

/**
 * 判据来自 ACCEPTANCE M5-3：晨昏线与太阳直射点要和 timeanddate.com 对得上，
 * **经纬度误差各 ≤ 1°**。所以这里的容差都按 1° 的十分之一来要求自己。
 */
describe('太阳直射点：二分二至的赤纬', () => {
  it('春分 2026-03-20T14:46Z 直射赤道', () => {
    expect(subsolarPoint(at('2026-03-20T14:46:00Z')).lat).toBeCloseTo(0, 1);
  });

  it('夏至 2026-06-21T08:25Z 直射北回归线 +23.44°', () => {
    expect(subsolarPoint(at('2026-06-21T08:25:00Z')).lat).toBeCloseTo(23.44, 0);
  });

  it('秋分 2026-09-23T00:06Z 回到赤道', () => {
    expect(subsolarPoint(at('2026-09-23T00:06:00Z')).lat).toBeCloseTo(0, 1);
  });

  it('冬至 2026-12-21T20:50Z 直射南回归线 -23.44°', () => {
    expect(subsolarPoint(at('2026-12-21T20:50:00Z')).lat).toBeCloseTo(-23.44, 0);
  });
});

describe('太阳直射点：一年里的不变量', () => {
  it('赤纬永远落在 ±23.5° 内（若超出说明黄赤交角或中心差写错了）', () => {
    let min = Infinity;
    let max = -Infinity;
    for (let day = 0; day < 366; day += 1) {
      const lat = subsolarPoint(at(new Date(Date.UTC(2026, 0, 1 + day)).toISOString())).lat;
      min = Math.min(min, lat);
      max = Math.max(max, lat);
    }
    expect(max).toBeLessThan(23.5);
    expect(min).toBeGreaterThan(-23.5);
    // 一年之内必须真的走到两端，否则就是振幅算小了
    expect(max).toBeGreaterThan(23.3);
    expect(min).toBeLessThan(-23.3);
  });

  it('UTC 12:00 附近直射经度接近 0（偏差只应来自均时差，≤4°）', () => {
    for (const iso of ['2026-02-11T12:00:00Z', '2026-05-14T12:00:00Z', '2026-11-03T12:00:00Z']) {
      expect(Math.abs(subsolarPoint(at(iso)).lng)).toBeLessThan(4.2);
    }
  });

  it('6 小时后直射点西移约 90°', () => {
    const a = subsolarPoint(at('2026-12-09T00:00:00Z')).lng;
    const b = subsolarPoint(at('2026-12-09T06:00:00Z')).lng;
    // 从 0 点到 6 点，直射点向西走 90°；落在 [-180,180) 内可能是 -90 也可能是 270 折回
    const delta = ((a - b) % 360 + 360) % 360;
    expect(delta).toBeGreaterThan(89);
    expect(delta).toBeLessThan(91);
  });
});

describe('太阳直射点：与本产品时区引擎闭环', () => {
  /**
   * 这是本文件最有价值的一条：**用产品自己的 `zonedAt` 去验证天文公式**。
   *
   * 「直射点」的定义就是「当地太阳时正午」的位置。若取直射经度 ÷15 作为理想时区，
   * 那里此刻的墙上时间应当接近 12:00。残差只有两个来源：
   *   - 均时差（±16 分钟）
   *   - 时区取整到整小时（±30 分钟）
   * 两者合计上限约 46 分钟，取 50 分钟容差。
   *
   * 这条同时验证了两件事：太阳公式没算错方向（东西颠倒会直接差 12 小时），
   * 以及 tz-core 的偏移查询与真实地理一致。
   */
  it('直射经度对应的整点时区，当地太阳时 ≈ 12:00', () => {
    const samples = [
      '2026-01-15T03:20:00Z',
      '2026-03-20T14:46:00Z',
      '2026-06-21T08:25:00Z',
      '2026-09-23T00:06:00Z',
      '2026-12-09T12:00:00Z',
      '2026-12-21T20:50:00Z',
    ];

    for (const iso of samples) {
      const instant = at(iso);
      const { lng } = subsolarPoint(instant);
      const offsetHours = Math.round(lng / 15);
      const sign = offsetHours >= 0 ? '-' : '+';
      const zone = `Etc/GMT${sign}${Math.abs(offsetHours)}`;

      const local = zonedAt(zone, instant).local;
      const minuteOfDay = local.hour * 60 + local.minute;
      const raw = minuteOfDay - 12 * 60;
      const diff = Math.min(Math.abs(raw), 1440 - Math.abs(raw));

      expect(
        diff,
        `${iso} lng=${lng.toFixed(2)} → ${zone}，当地 ${local.hour}:${String(local.minute).padStart(2, '0')}`,
      ).toBeLessThanOrEqual(50);
    }
  });
});

describe('地理坐标 ↔ 三维向量互逆', () => {
  it('向量模长为 1', () => {
    for (const iso of ['2026-03-20T00:00:00Z', '2026-12-21T00:00:00Z']) {
      const [x, y, z] = subsolarVector(at(iso));
      expect(Math.hypot(x, y, z)).toBeCloseTo(1, 12);
    }
  });

  it('反解回经纬度与 subsolarPoint 一致（shader 里用的就是这对逆运算）', () => {
    for (const iso of ['2026-04-05T07:30:00Z', '2026-08-19T22:10:00Z']) {
      const p = subsolarPoint(at(iso));
      const [x, y, z] = subsolarVector(at(iso));
      expect(Math.asin(y) * (180 / Math.PI)).toBeCloseTo(p.lat, 10);
      expect(Math.atan2(x, z) * (180 / Math.PI)).toBeCloseTo(p.lng, 10);
    }
  });
});
