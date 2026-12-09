import { describe, expect, it } from 'vitest';
import { asInstant, daylightPhase, sunAltitude, sunTimes, zonedAt } from '../src/index';

const at = (iso: string) => asInstant(Date.parse(iso));

/** 分钟数，用于比较时间差 */
function minutesOf(zone: string, t: number): number {
  const { hour, minute } = zonedAt(zone, t as never).local;
  return hour * 60 + minute;
}

/**
 * 判据取自公开天文年历（timeanddate / JMA / 美国海军天文台），容差 ±3 分钟。
 *
 * 为什么是 ±3 而不是 ±1：本算法用低精度太阳位置（赤纬误差 0.005°），
 * 加上 -0.833° 阈值里的大气折射是标准值而实际折射随气温气压变化 ±0.1°，
 * 二者合计约 1 分钟；再算上城市坐标取的是市中心而非观测点，±3 分钟是诚实的边界。
 */
describe('日出日落：与天文年历比对', () => {
  const cases: [string, string, number, number, string, string, string][] = [
    // 城市, zone, lat, lng, 日期, 日出, 日落
    ['东京 夏至', 'Asia/Tokyo', 35.6895, 139.6917, '2026-06-21T03:00:00Z', '04:25', '19:00'],
    ['东京 冬至', 'Asia/Tokyo', 35.6895, 139.6917, '2026-12-21T03:00:00Z', '06:47', '16:32'],
    ['伦敦 夏至', 'Europe/London', 51.5072, -0.1276, '2026-06-21T11:00:00Z', '04:43', '21:21'],
    ['纽约 夏至', 'America/New_York', 40.7143, -74.006, '2026-06-21T16:00:00Z', '05:25', '20:31'],
    ['悉尼 夏至', 'Australia/Sydney', -33.8678, 151.2073, '2026-12-21T01:00:00Z', '05:41', '20:05'],
  ];

  for (const [name, zone, lat, lng, day, rise, set] of cases) {
    it(name, () => {
      const s = sunTimes(lat, lng, at(day));
      const expectRise = Number(rise.slice(0, 2)) * 60 + Number(rise.slice(3));
      const expectSet = Number(set.slice(0, 2)) * 60 + Number(set.slice(3));
      expect(Math.abs(minutesOf(zone, s.sunrise!) - expectRise)).toBeLessThanOrEqual(3);
      expect(Math.abs(minutesOf(zone, s.sunset!) - expectSet)).toBeLessThanOrEqual(3);
      expect(s.kind).toBe('normal');
    });
  }
});

describe('日出日落：内部一致性（不依赖年历）', () => {
  const spots: [string, number, number, string][] = [
    ['赤道 基多', -0.1807, -78.4678, '2026-06-21T17:00:00Z'],
    ['东京', 35.6895, 139.6917, '2026-06-21T03:00:00Z'],
    ['开普敦 南半球', -33.9249, 18.4241, '2026-12-21T10:00:00Z'],
    ['雷克雅未克', 64.1466, -21.9426, '2026-03-20T12:00:00Z'],
  ];

  for (const [name, lat, lng, day] of spots) {
    it(`${name}：日出那一刻太阳高度是 -0.833°`, () => {
      const s = sunTimes(lat, lng, at(day));
      expect(sunAltitude(lat, lng, s.sunrise!)).toBeCloseTo(-0.833, 1);
      expect(sunAltitude(lat, lng, s.sunset!)).toBeCloseTo(-0.833, 1);
    });

    it(`${name}：太阳正午的高度角等于 90° − |φ − δ|`, () => {
      const s = sunTimes(lat, lng, at(day));
      expect(sunAltitude(lat, lng, s.solarNoon)).toBeCloseTo(s.noonAltitude, 1);
    });

    it(`${name}：日出与日落关于太阳正午近似对称`, () => {
      const s = sunTimes(lat, lng, at(day));
      // 不要求严格对称：太阳赤纬一天变 0.4°，所以上午与下午的「半天角」本来就不等长，
      // 高纬近春分时差的能有 50 秒（雷克雅未克实测）。2 分钟是这段物理不对称的上界，
      // 再大就说明正午时刻算错了。
      expect(Math.abs((s.sunrise! + s.sunset!) / 2 - s.solarNoon)).toBeLessThanOrEqual(120_000);
      expect(s.dayLengthMinutes).toBe(Math.round((s.sunset! - s.sunrise!) / 60000));
    });
  }

  it('赤道上全年昼长都接近 12 小时（偏离说明时角算错了）', () => {
    for (let month = 1; month <= 12; month += 1) {
      const day = at(`2026-${String(month).padStart(2, '0')}-15T12:00:00Z`);
      const s = sunTimes(0, 0, day);
      expect(Math.abs(s.dayLengthMinutes - 720)).toBeLessThanOrEqual(25);
    }
  });
});

describe('极昼与极夜：显式返回，不给假数字', () => {
  it('特罗姆瑟 夏至是极昼', () => {
    const s = sunTimes(69.6489, 18.9551, at('2026-06-21T10:00:00Z'));
    expect(s.kind).toBe('polar-day');
    expect(s.sunrise).toBeNull();
    expect(s.sunset).toBeNull();
    expect(s.dayLengthMinutes).toBe(1440);
    expect(s.noonAltitude).toBeGreaterThan(40);
  });

  it('特罗姆瑟 冬至是极夜（正午太阳仍在地平线下）', () => {
    const s = sunTimes(69.6489, 18.9551, at('2026-12-21T10:00:00Z'));
    expect(s.kind).toBe('polar-night');
    expect(s.sunrise).toBeNull();
    expect(s.dayLengthMinutes).toBe(0);
    expect(s.noonAltitude).toBeLessThan(0);
  });

  it('极昼极夜仍在正午给出太阳正午时刻（页面要显示「太阳最高时」）', () => {
    const s = sunTimes(78.2232, 15.6469, at('2026-06-21T10:00:00Z')); // 朗伊尔城
    expect(Number.isFinite(Number(s.solarNoon))).toBe(true);
    expect(s.kind).toBe('polar-day');
  });
});

describe('白天 / 晨昏 / 夜', () => {
  it('按 -0.833° 与 -6° 分三段', () => {
    expect(daylightPhase(10)).toBe('day');
    expect(daylightPhase(-0.5)).toBe('day');
    expect(daylightPhase(-3)).toBe('civil-twilight');
    expect(daylightPhase(-6.1)).toBe('night');
  });

  it('东京夏至正午是白天、正子夜是夜', () => {
    expect(daylightPhase(sunAltitude(35.6895, 139.6917, at('2026-06-21T03:00:00Z')))).toBe('day');
    expect(daylightPhase(sunAltitude(35.6895, 139.6917, at('2026-06-21T15:00:00Z')))).toBe('night');
  });
});
