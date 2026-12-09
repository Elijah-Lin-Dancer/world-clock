/**
 * 某地的日出、日落、昼长、太阳高度 —— 全部从 `solar.ts` 的直射点推出来。
 *
 * 为什么不另找一套「日出日落算法」：
 * 日出日落在数学上就是「太阳高度角等于 -0.833° 的那两个时刻」，而太阳高度角
 * 只需两样东西：太阳直射点、城市的经纬度。直射点已经有了（M5-3 验过赤纬误差
 * 0.005°），再抄一套 NOAA 全量公式只会多一份要维护的错误来源。
 *
 * 关键化简：**时角不需要恒星时**。
 * 直射点经度就是「此刻太阳正当头」的经度，所以某地与直射点的经度差
 * 就是它的时角（相差 1° 经度 = 差 1° 时角），绕过了恒星时/赤经的全部中间量。
 *
 *   sin h = sin φ · sin δ + cos φ · cos δ · cos Δλ
 *
 * 其中 φ 城市纬度、δ 直射点纬度（= 太阳赤纬）、Δλ = 直射点经度 − 城市经度。
 * 太阳正午 Δλ = 0，此时 h = 90° − |φ − δ|，可与正午高度角互相校验。
 *
 * -0.833° 这个阈值不是「地平线」：它是太阳圆面上缘贴住地平线的位置
 * （半径 0.267° + 大气折射 0.567°）。用 0° 会算出比天文台早约 5 分钟的日出。
 */
import { subsolarPoint } from './solar';
import type { Instant } from './types';

const DEG = Math.PI / 180;
const HOUR_MS = 3_600_000;

/** 太阳圆面上缘贴地平线的中心高度角，含大气折射 */
export const SUNRISE_ALTITUDE_DEG = -0.833;

/** 归一化到 [-180, 180) */
function norm180(deg: number): number {
  return ((((deg + 180) % 360) + 360) % 360) - 180;
}

function clamp(value: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, value));
}

/**
 * 太阳正午：该地当天太阳时角为 0（太阳最高）的时刻。
 *
 * 用不动点迭代而不是解方程：直射点每小时西移 15°，所以「把经度差换算成时间差」
 * 迭代三次就收敛到秒级。三次之后残差 < 0.01°（约 2 秒），远超产品需要。
 * 同时这段迭代天然吃掉均时差（equation of time，±16 分钟），不需要单独查表。
 */
export function solarNoon(lng: number, near: Instant | number): Instant {
  let t = typeof near === 'number' ? near : Number(near);
  for (let i = 0; i < 3; i += 1) {
    const sunLng = subsolarPoint(t).lng;
    t += (norm180(sunLng - lng) / 15) * HOUR_MS;
  }
  return t as Instant;
}

/**
 * 某时刻太阳在该地的中心高度角（度）。负值表示在地平线以下。
 *
 * 只做几何计算，不含大气折射——需要「看上去的位置」时再减 0.567°。
 */
export function sunAltitude(lat: number, lng: number, at: Instant | number): number {
  const { lat: decLat, lng: sunLng } = subsolarPoint(at);
  const hourAngle = norm180(sunLng - lng) * DEG;
  const sinH =
    Math.sin(lat * DEG) * Math.sin(decLat * DEG) +
    Math.cos(lat * DEG) * Math.cos(decLat * DEG) * Math.cos(hourAngle);
  return Math.asin(clamp(sinH, -1, 1)) * (180 / Math.PI);
}

export type SunDayKind = 'normal' | 'polar-day' | 'polar-night';

export interface SunTimes {
  /** 日出时刻；极昼/极夜为 `null` */
  readonly sunrise: Instant | null;
  /** 日落时刻；极昼/极夜为 `null` */
  readonly sunset: Instant | null;
  /** 太阳正午（太阳最高）时刻。极地也有，全年都有 */
  readonly solarNoon: Instant;
  /** 正午太阳中心高度角（度） */
  readonly noonAltitude: number;
  /** 昼长（分钟），四舍五入到分钟 */
  readonly dayLengthMinutes: number;
  readonly kind: SunDayKind;
}

/**
 * 以 `near` 所在的那一天（按太阳正午定义，不是按 UTC 日）求日出日落。
 *
 * `near` 传该地当地时间的正午附近最稳妥；传任意时刻也行——内部先求
 * 「离 near 最近的太阳正午」，再以此为中心算日出日落，所以跨日界线不会错位。
 */
export function sunTimes(lat: number, lng: number, near: Instant | number): SunTimes {
  const noon = solarNoon(lng, near);
  const dec = subsolarPoint(noon).lat;
  const phi = lat * DEG;
  const delta = dec * DEG;

  // cos H = (sin h₀ − sin φ sin δ) / (cos φ cos δ)
  const cosH =
    (Math.sin(SUNRISE_ALTITUDE_DEG * DEG) - Math.sin(phi) * Math.sin(delta)) /
    (Math.cos(phi) * Math.cos(delta));

  const noonAltitude = 90 - Math.abs(lat - dec);

  if (cosH > 1) {
    // 太阳最高时也在阈值以下：极夜
    return {
      sunrise: null,
      sunset: null,
      solarNoon: noon,
      noonAltitude,
      dayLengthMinutes: 0,
      kind: 'polar-night',
    };
  }
  if (cosH < -1) {
    // 太阳最低时也在阈值以上：极昼
    return {
      sunrise: null,
      sunset: null,
      solarNoon: noon,
      noonAltitude,
      dayLengthMinutes: 24 * 60,
      kind: 'polar-day',
    };
  }

  const halfDay = (Math.acos(cosH) / DEG / 15) * HOUR_MS;

  // 用日出/日落时刻各自的赤纬再算一遍：赤纬一天最多变 0.4°，
  // 半天里变 0.2°，对日出时刻的影响约 1 分钟。修正一次就够，修正第二次不到 2 秒。
  const refine = (t: number): number => {
    const d = subsolarPoint(t).lat * DEG;
    const ch =
      (Math.sin(SUNRISE_ALTITUDE_DEG * DEG) - Math.sin(phi) * Math.sin(d)) /
      (Math.cos(phi) * Math.cos(d));
    return (Math.acos(clamp(ch, -1, 1)) / DEG / 15) * HOUR_MS;
  };

  const sunrise = noon - refine(noon - halfDay);
  const sunset = noon + refine(noon + halfDay);

  return {
    sunrise: sunrise as Instant,
    sunset: sunset as Instant,
    solarNoon: noon,
    noonAltitude,
    dayLengthMinutes: Math.round((sunset - sunrise) / 60_000),
    kind: 'normal',
  };
}

/**
 * 白天 / 民用晨昏 / 夜 —— 城市页上那一行「现在是白天」用的就是它。
 *
 * 阈值取民用晨昏（-6°）：太阳在地平线下 6° 以内时天还亮着，说「夜里」是骗人的。
 */
export type DaylightPhase = 'day' | 'civil-twilight' | 'night';

export function daylightPhase(altitudeDeg: number): DaylightPhase {
  if (altitudeDeg >= SUNRISE_ALTITUDE_DEG) return 'day';
  if (altitudeDeg >= -6) return 'civil-twilight';
  return 'night';
}
