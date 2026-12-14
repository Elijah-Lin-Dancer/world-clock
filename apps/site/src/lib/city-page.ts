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
  citySlugOf,
  listCities,
  nextTransition,
  nowInstant,
  sunTimes,
  zonedAt,
  type CityMeta,
  type LocalTime,
  type SunDayKind,
} from '@world-clock/tz-core';
// 全量城市入口（ADR 0017）：城市页是构建期消费，静态 import 没有首屏代价
import { allCities, cityMetaBySlug } from '@world-clock/tz-core/all-cities';
import { zoneById } from '@world-clock/tz-core/time';
import { t, tf } from '../i18n/ui';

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
  /** ISO 3166-1 alpha-2，给结构化数据用（`addressCountry` 只认代码，不认译名） */
  readonly countryCode: string;
  readonly lat: number;
  readonly lng: number;
  readonly now: LocalTime;
  readonly offsetMinutes: number;
  readonly isDST: boolean;
  readonly abbreviation: string;
  readonly transition: DstShift | null;
  readonly sun: CitySun;
  readonly neighbours: readonly CityNeighbour[];
  /**
   * 同名时用来区分的国家名，不重名时为 null。
   *
   * 为什么需要：309 座城市里有 5 组重名（牙买加/圣文森特/诺福克岛都有「金斯敦」），
   * 页面标题与 h1 若只写城市名，中英各有 2–3 条完全相同的 title —— 既是 SEO 事故，
   * 也是用户事故（搜索结果里三条一模一样的链接，点哪个？）。
   */
  readonly disambiguator: string | null;
}

export function cityPageModel(slug: string, lang: Lang): CityPageModel | null {
  // ADR 0017：slug 以城市为键。扩展城与 featured 城都走 cityMetaBySlug；
  // 只认 zone 会把深圳装配成北京（同 zone 代表城）。
  const meta = cityMetaBySlug(slug, { locale: lang });
  if (!meta) return null;
  return buildModel(meta, lang);
}

/**
 * 城市页的 h1（也是 title 的主干）。
 *
 * 抽出来的理由不是复用，是**一致性**：h1 与 title 各写一遍的话，某天只改了一处，
 * 页面就会出现「标题说牙买加、正文说圣文森特」这种自相矛盾。
 */
export function cityPageHeading(
  model: Pick<CityPageModel, 'city' | 'disambiguator'>,
  lang: Lang,
): string {
  return model.disambiguator
    ? tf(lang, 'citypage.h1Dup', { city: model.city, country: shortPlaceName(model.disambiguator) })
    : tf(lang, 'citypage.h1', { city: model.city });
}

/**
 * 属地短名：`United Kingdom (Cayman Islands)` → `Cayman Islands`。
 *
 * 标题里写「英国（开曼群岛）」既长又把属地放在括号里，用户扫搜索结果时
 * 先看到的是宗主国；城市页的消歧信息应该先是用户要找的那块地方。
 * 正文与结构化数据仍保留完整的 `country`，这里只改标题/h1 的消歧词。
 */
function shortPlaceName(country: string): string {
  const territory = country.match(/\(([^)]+)\)\s*$/)?.[1]?.trim();
  return territory || country;
}

/** 城市页的 `<title>`：`{h1} — {站点名}`。 */
export function cityPageTitle(model: Pick<CityPageModel, 'city' | 'disambiguator'>, lang: Lang): string {
  const heading = cityPageHeading(model, lang);
  const suffix = ` — ${t(lang, 'site.title')}`;
  // 消歧城市偶尔会顶到 65 字符：改用「城市, 属地」的短标题，保住城市与属地两个检索词。
  if (heading.length + suffix.length > 65 && model.disambiguator) {
    return `${model.city}, ${shortPlaceName(model.disambiguator)}${suffix}`;
  }
  return `${heading}${suffix}`;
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
      allCities().map((c) => [c.zone, zonedAt(c.zone, BUILD_INSTANT).utcOffsetMinutes]),
    );
  }
  return offsetCache;
}

/**
 * 同一语言下重名的城市（按城市名分组，只留 >1 个的）。
 *
 * 一次构建内算一次：309 个页面各扫一遍城市表就是 9 万次比较，
 * 而这答案整站只有一个。
 *
 * 导出是为了测试：`city-page.test.ts` 用它断言「所有标题唯一」，
 * 将来往城市表里加一座同名城市，测试会先红，而不是等人从搜索结果里发现。
 */
let collisionCache: Map<Lang, Set<string>> | null = null;
export function cityNameCollisions(lang: Lang): ReadonlySet<string> {
  collisionCache ??= new Map();
  const hit = collisionCache.get(lang);
  if (hit) return hit;

  // 全量表（923 城）：扩展城与 featured 城同名时（如两个 Hyderabad）标题必须带国家
  const seen = new Map<string, number>();
  for (const c of allCities({ locale: lang })) seen.set(c.city, (seen.get(c.city) ?? 0) + 1);
  const set = new Set([...seen].filter(([, n]) => n > 1).map(([name]) => name));
  collisionCache.set(lang, set);
  return set;
}

function buildModel(meta: CityMeta, lang: Lang): CityPageModel | null {
  if (!meta) return null;
  const zone = meta.zone as string;

  const now = zonedAt(zone, BUILD_INSTANT);
  const sun = sunTimes(meta.lat, meta.lng, BUILD_INSTANT);
  const shift = nextTransition(zone, BUILD_INSTANT);
  const slug = meta.slug;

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
    countryCode: meta.countryCode,
    lat: meta.lat,
    lng: meta.lng,
    now,
    offsetMinutes: now.utcOffsetMinutes,
    isDST: now.isDST,
    abbreviation: now.abbreviation,
    disambiguator: cityNameCollisions(lang).has(meta.city) ? meta.country : null,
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
  /**
   * `continent` 写在每颗 chip 上，是为了让索引页的护照进度**不必再拉全量城市库**：
   * 921 条 chip 各带一个两字母大洲码，客户端读 DOM 就能算出「五大洲」那一枚，
   * 少一次 10 KB 的懒加载，进度条也不会先空着再跳出来。
   */
  readonly cities: readonly { readonly slug: string; readonly city: string; readonly continent: string }[];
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
  const groups = new Map<number, { slug: string; city: string; population: number; continent: string }[]>();

  // 索引页既然叫「全部城市」，就必须覆盖 921 城；扩展城也要用自己的 slug，
  // 不能再用 citySlugOf(zone) 映射回代表城。
  for (const meta of allCities({ locale: lang })) {
    const slug = meta.slug;
    if (!slug) continue;
    const offset = offsets.get(meta.zone);
    if (offset === undefined) continue;
    const list = groups.get(offset);
    const entry = { slug, city: meta.city, population: meta.population, continent: zoneById(meta.zone)?.continentCode ?? '' };
    if (list) list.push(entry);
    else groups.set(offset, [entry]);
  }

  return [...groups]
    .sort((a, b) => b[0] - a[0])
    .map(([offsetMinutes, cities]) => ({
      offsetMinutes,
      cities: cities
        .sort((a, b) => b.population - a.population || (a.city < b.city ? -1 : 1))
        .map(({ slug, city, continent }) => ({ slug, city, continent })),
    }));
}
