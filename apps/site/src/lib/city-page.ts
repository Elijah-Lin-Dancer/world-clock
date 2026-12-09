/**
 * 城市页的**构建期**数据装配。
 *
 * 页面在构建时就把「偏移、夏令时状态、下次切换、日出日落、邻居城市」算好写进 HTML，
 * 理由是这些值一天之内不会变：用户看到的是可被搜索引擎读到的确定内容，
 * 而不是等 JS 跑完才出现的空壳。只有「现在几点」必须客户端算（见 CityPage.astro 的脚本）。
 *
 * 为什么要单独一层 `lib`：`zonedAt` / `sunTimes` 的参数顺序、`Instant` 的 brand 类型
 * 如果在 618 个页面（309 城 × 2 语）的模板里各写一遍，改一个约定就是 618 处。这里收口，页面只消费结果。
 */
import {
  cityByZone,
  citySlugOf,
  listCities,
  nextTransition,
  nowInstant,
  sunTimes,
  zoneBySlug,
  zonedAt,
  type LocalTime,
  type SunDayKind,
} from '@world-clock/tz-core';

type Lang = 'zh' | 'en';

/** 一次构建内所有页面共用的「现在」。逐个页面取 now 会让同一份站点里出现不同的时刻。 */
export const BUILD_INSTANT = nowInstant();

export interface CityNeighbour {
  readonly slug: string;
  readonly city: string;
  readonly zone: string;
  /** 与当前城市的偏移差（分钟），正数表示更早 */
  readonly deltaMinutes: number;
}

export interface DstShift {
  readonly at: number;
  readonly offsetBefore: number;
  readonly offsetAfter: number;
}

export interface CitySun {
  readonly sunrise: number | null;
  readonly sunset: number | null;
  readonly solarNoon: number;
  readonly noonAltitude: number;
  readonly dayLengthMinutes: number;
  readonly kind: SunDayKind;
}

export interface CityPageModel {
  readonly slug: string;
  readonly zone: string;
  readonly city: string;
  readonly cityEn: string;
  readonly country: string;
  readonly lat: number;
  readonly lng: number;
  readonly now: LocalTime;
  readonly offsetMinutes: number;
  readonly isDST: boolean;
  readonly abbreviation: string;
  readonly transition: DstShift | null;
  readonly sun: CitySun;
  readonly neighbours: readonly CityNeighbour[];
}

export function cityPageModel(slug: string, lang: Lang): CityPageModel | null {
  const zone = zoneBySlug(slug);
  if (!zone) return null;
  return buildModel(zone, lang);
}

/**
 * 构建时刻每个时区的偏移，全站只算一次。
 *
 * 309 个页面 × 309 个城市 = 9 万次 `Intl` 调用，不缓存的话光这一步就要几秒；
 * 而所有页面问的都是同一个时刻，答案本来就只有一个。
 */
let offsetCache: Map<string, number> | null = null;
function offsetsAtBuild(): Map<string, number> {
  if (!offsetCache) {
    offsetCache = new Map(
      listCities().map((c) => [c.zone, zonedAt(c.zone, BUILD_INSTANT).utcOffsetMinutes]),
    );
  }
  return offsetCache;
}

function buildModel(zone: string, lang: Lang): CityPageModel | null {
  const meta = cityByZone(zone, { locale: lang });
  if (!meta) return null;

  const now = zonedAt(zone, BUILD_INSTANT);
  const sun = sunTimes(meta.lat, meta.lng, BUILD_INSTANT);
  const shift = nextTransition(zone, BUILD_INSTANT);
  const slug = citySlugOf(zone);
  if (!slug) return null;

  // 邻居：偏移差 ≤3 小时，差的少的优先；同样接近时推荐城市与人口优先。
  // 一个「时区相近但离得远」的城市（比如同偏移的另一个洲）对排会的人最有用，
  // 所以先按偏移差排序，再按人口——而不是按地理距离。
  const all = listCities({ locale: lang });
  const offsets = offsetsAtBuild();
  const neighbours = all
    .filter((c) => c.zone !== zone)
    .map((c) => ({
      meta: c,
      delta: (offsets.get(c.zone) ?? now.utcOffsetMinutes) - now.utcOffsetMinutes,
    }))
    .filter((x) => Math.abs(x.delta) <= 180)
    .sort((a, b) => {
      // 排序目标：**用户真的可能一起开会的地方**，不是「时差最小的五个小镇」。
      // 纯按时差排会得出「首尔、平壤、赤塔、帝力」——同偏移但几乎没人会约。
      // 所以人口取对数（避免东京一城压死所有人），时差按小时扣分：
      // 1 小时 ≈ 3 倍人口，3 小时 ≈ 30 倍。推荐城市再给一点加成。
      const score = (x: { delta: number; meta: { population: number; featured: boolean } }): number =>
        Math.log10(Math.max(x.meta.population, 1)) -
        (Math.abs(x.delta) / 60) * 0.5 +
        (x.meta.featured ? 0.35 : 0);
      return score(b) - score(a);
    })
    .slice(0, 8)
    .flatMap((x): CityNeighbour[] => {
      const s = citySlugOf(x.meta.zone);
      return s ? [{ slug: s, city: x.meta.city, zone: x.meta.zone, deltaMinutes: x.delta }] : [];
    });

  return {
    slug,
    zone,
    city: meta.city,
    cityEn: meta.cityEn,
    country: meta.country,
    lat: meta.lat,
    lng: meta.lng,
    now,
    offsetMinutes: now.utcOffsetMinutes,
    isDST: now.isDST,
    abbreviation: now.abbreviation,
    transition: shift
      ? { at: shift.at, offsetBefore: shift.offsetBefore, offsetAfter: shift.offsetAfter }
      : null,
    sun: {
      sunrise: sun.sunrise,
      sunset: sun.sunset,
      solarNoon: sun.solarNoon,
      noonAltitude: sun.noonAltitude,
      dayLengthMinutes: sun.dayLengthMinutes,
      kind: sun.kind,
    },
    neighbours,
  };
}

export interface CityIndexGroup {
  readonly offsetMinutes: number;
  readonly cities: readonly { readonly slug: string; readonly city: string }[];
}

/**
 * 全部城市按时区偏移分组 —— `/cities` 索引页的数据源。
 *
 * 为什么按偏移分组而不是按首字母：这是跨时区工具，用户脑子里想的是
 * 「UTC+8 有哪些城市」而不是「S 开头的城市」。偏移从最东（UTC+14）排到最西，
 * 和地图上的排列一致，读起来就是一条时间轴。
 */
export function cityIndex(lang: Lang): readonly CityIndexGroup[] {
  const offsets = offsetsAtBuild();
  const groups = new Map<number, { slug: string; city: string; population: number }[]>();

  for (const meta of listCities({ locale: lang })) {
    const slug = citySlugOf(meta.zone);
    if (!slug) continue;
    const offset = offsets.get(meta.zone);
    if (offset === undefined) continue;
    const list = groups.get(offset);
    const entry = { slug, city: meta.city, population: meta.population };
    if (list) list.push(entry);
    else groups.set(offset, [entry]);
  }

  return [...groups]
    .sort((a, b) => b[0] - a[0])
    .map(([offsetMinutes, cities]) => ({
      offsetMinutes,
      cities: cities
        .sort((a, b) => b.population - a.population || (a.city < b.city ? -1 : 1))
        .map(({ slug, city }) => ({ slug, city })),
    }));
}
