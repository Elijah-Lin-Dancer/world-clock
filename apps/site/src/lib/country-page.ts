/**
 * 国家页的**构建期**数据装配。
 *
 * 与 `zone-page.ts` / `city-page.ts` 是同一套思路的第三个实现，各有各的页面骨架。
 *
 * 贯穿全文件的三条约束：
 *
 * 1. **构建期算满，客户端只算时间。** 偏移、夏令时、跨区差都是「这个时刻的偏移」，
 *    一年里会变，但**两次构建之间不变**。写进 HTML 让搜索引擎和首屏拿到确定内容；
 *    只有「现在几点」必须由浏览器算。
 * 2. **不许自己拼时间文本。** 全部走 `Intl`（`time-format.ts`）或 `tz-core`。
 *    页面显示 10:00、别处显示 11:00 这种漂移，在架构上就不该可能发生。
 * 3. **主语是国家**（ADR 0013 决策 3.3）。板块必须是「这个国家横跨几个时区、
 *    分别几点、跨区差多久」——时区页给不出的那些。
 */
import {
  citySlugOf,
  listCountries,
  nextTransition,
  nowInstant,
  zonedAt,
  type CountryMeta,
  type ZoneId,
} from '@world-clock/tz-core';
import { zoneSlugOf } from '@world-clock/tz-core/time';
import { BUILD_INSTANT } from './zone-page';
import { deltaLabel, offsetLabel, splitHours, timeHM } from './time-format';
import { t, tf } from '../i18n/ui';

type Lang = 'zh' | 'en';

/** 一个时区在国家页上的一行。 */
export interface CountryZoneRow {
  readonly zone: ZoneId;
  /** 该时区的代表城市（来自 309 城市表，名字与中文名都经过人工核对） */
  readonly city: string;
  readonly cityEn: string;
  /** 该时区的当前时间（构建时刻） */
  readonly time: string;
  /** 该时区此刻的 UTC 偏移（分钟） */
  readonly offsetMinutes: number;
  /** 该时区此刻是否在夏令时 */
  readonly isDST: boolean;
  /** 该时区此刻的缩写（`JST`/`MSK`） */
  readonly abbreviation: string;
  /** 该时区的下次夏令时切换时刻；无夏令时为 null */
  readonly transitionAt: number | null;
  /** 该时区的 slug，用于链到时区页 */
  readonly zoneSlug: string | undefined;
  /** 代表城市的坐标（结构化数据里的 `geo` 用它） */
  readonly lat: number;
  readonly lng: number;
  /** 代表城市的城市页 slug（用于链到城市页） */
  readonly citySlug: string | undefined;
}

/** 「跨区时间差」这一段的落点。 */
export interface CountrySpread {
  /** 最大跨区差（分钟）—— 最晚时区偏移 − 最早时区偏移 */
  readonly minutes: number;
  /** 最早（最靠西）的时区 */
  readonly earliest: CountryZoneRow;
  /** 最晚（最靠东）的时区 */
  readonly latest: CountryZoneRow;
  /** 跨区差的文字（`-3h`/`+5h30m`） */
  readonly label: string;
}

/** 「夏令时概况」这一段的落点。 */
export interface CountryDstSummary {
  /** 该国有几个时区此刻在夏令时 */
  readonly dstZones: number;
  /** 该国几个时区实行夏令时 */
  readonly dstTotal: number;
  /** 最早的一个切换时刻；没有则为 null */
  readonly nextAt: number | null;
}

export interface CountryPageModel {
  readonly slug: string;
  readonly countryCode: string;
  /** 国家名（按 locale 本地化） */
  readonly country: string;
  /** 国家英文名 */
  readonly countryEn: string;
  /** 境内时区，按当前偏移从西到东排 */
  readonly zones: readonly CountryZoneRow[];
  /** 跨区时间差（国家页的独占内容） */
  readonly spread: CountrySpread;
  /** 夏令时概况 */
  readonly dst: CountryDstSummary;
  /**
   * 主要城市，**按时区分组**。
   *
   * 为什么要分组：同一时区的城市显示的是**同一个时间值**。
   * 逐行平铺的话，一个国家 12 座城市里若有 11 座在同一个时区，
   * 页面上就是 11 行相同的钟点——那正是 ADR 0013 第 2.2 节批评
   * 竞品「42 行相同时间」的那种噪声。分组之后，一个时区只出现一次时间，
   * 城市挂在这个时区下面，读者一眼看到的是「这个国家的大城市分布在哪些时区」。
   */
  readonly cityGroups: readonly {
    readonly zone: ZoneId;
    readonly zoneSlug: string | undefined;
    readonly time: string;
    readonly offsetMinutes: number;
    readonly cities: readonly { readonly name: string; readonly zh: string }[];
  }[];
  /** 代表时区（页面大时钟用它） */
  readonly primaryZone: ZoneId;
  /** 代表时区此刻的偏移 */
  readonly primaryOffsetMinutes: number;
  /** 代表时区此刻是否在夏令时 */
  readonly primaryIsDST: boolean;
}

/**
 * 构建时刻每个时区的偏移，全站只算一次。
 *
 * 与 `zone-page.ts` 里那份缓存**故意分开**：那份按 `listZones()` 建，
 * 这份只按国家页需要的时区建。理由是「同一份缓存放两个包里」不如
 * 「两份各自最小化的缓存」——后者不会因为一处改动让另一处的失效逻辑失配。
 */
const offsetCache = new Map<string, number>();
function offsetOf(zone: string): number {
  let v = offsetCache.get(zone);
  if (v === undefined) {
    v = zonedAt(zone as ZoneId, BUILD_INSTANT).utcOffsetMinutes;
    offsetCache.set(zone, v);
  }
  return v;
}

/**
 * 国家页的 h1（也是 title 的主干）。
 *
 * 用**国家名**做主语，这是国家页与时区页、城市页最直观的区分：
 * 城市页 h1 是「东京现在几点」，时区页 h1 是「Asia/Tokyo 时区」，
 * 国家页 h1 是「中国时间」。
 */
export function countryPageHeading(model: Pick<CountryPageModel, 'country'>, lang: Lang): string {
  return tf(lang, 'countrypage.h1', { country: model.country });
}

/** 国家页的 `<title>`：`{h1} — {站点名}`。 */
export function countryPageTitle(model: Pick<CountryPageModel, 'country'>, lang: Lang): string {
  return `${countryPageHeading(model, lang)} — ${t(lang, 'site.title')}`;
}

/**
 * 国家页的 `<meta name="description">`。
 *
 * **必须带国家名**：只写「横跨 N 个时区」的话，境内时区数相同的国家
 * （中国与西班牙都是 2 个）会产出**一字不差的 description**，
 * 而 description 必须全站唯一（`check-seo.mjs` 判据 1）。
 * 跨区差也写进去：它让每页的描述都带上这页独有的事实。
 */
export function countryPageDescription(model: CountryPageModel, lang: Lang): string {
  const parts = splitHours(model.spread.minutes);
  const h = `${parts.h}h${parts.m ? ` ${parts.m}m` : ''}`;
  return tf(lang, 'countrypage.desc', {
    country: model.country,
    n: model.zones.length,
    h,
  });
}

/**
 * 装配一个国家的页面模型。
 *
 * 返回 `null` 表示 slug 查不到（调用方据此 404）。
 */
export function countryPageModel(slug: string, lang: Lang): CountryPageModel | null {
  const meta: CountryMeta | undefined = listCountries().find((c) => c.slug === slug);
  if (!meta) return null;

  // 境内时区：按当前偏移从西到东排（东边时间更晚）。
  // 同一个偏移的按标识排，保证顺序稳定——两次构建之间顺序不能变，
  // 否则搜索引擎会以为这页天天在更新。
  const rows: CountryZoneRow[] = meta.zones
    .map((zone, index) => {
      const local = zonedAt(zone, BUILD_INSTANT);
      const anchor = meta.anchors[index];
      const transition = nextTransition(zone, BUILD_INSTANT);
      return {
        zone,
        city: lang === 'zh' ? (anchor?.zh ?? zone) : (anchor?.name ?? zone),
        cityEn: anchor?.name ?? zone,
        time: timeHM(lang, zone, BUILD_INSTANT),
        offsetMinutes: local.utcOffsetMinutes,
        isDST: local.isDST,
        abbreviation: local.abbreviation,
        transitionAt: transition ? transition.at : null,
        zoneSlug: zoneSlugOf(zone),
        lat: anchor?.lat ?? 0,
        lng: anchor?.lng ?? 0,
        citySlug: citySlugOf(zone),
      };
    })
    .sort((a, b) => a.offsetMinutes - b.offsetMinutes || (a.zone < b.zone ? -1 : a.zone > b.zone ? 1 : 0));

  // 跨区时间差：最晚 − 最早（ADR 0013 决策 3.3 的独占内容）
  const earliest = rows[0];
  const latest = rows[rows.length - 1];
  const spreadMinutes = latest.offsetMinutes - earliest.offsetMinutes;

  // 夏令时概况：该国有几个时区在实行夏令时（注意：一个国家里可能同时有
  // 「实行夏令时」和「不实行」的时区——例如俄罗斯与美国的部分州）。
  const dstRows = rows.filter((r) => r.transitionAt !== null);
  const nextAt = dstRows
    .map((r) => r.transitionAt)
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b)[0];

  /**
   * 主要城市按时区分组。
   *
   * 分组顺序与「境内时区一览」一致（按当前偏移从西到东），
   * 所以读者从上往下读，两段的时区顺序是对得上的。
   */
  const cityGroups = rows
    .map((row) => {
      const inZone = meta.cities.filter((c) => c.zone === row.zone);
      if (inZone.length === 0) return null;
      return {
        zone: row.zone,
        zoneSlug: row.zoneSlug,
        time: row.time,
        offsetMinutes: row.offsetMinutes,
        cities: inZone.map((c) => ({
          name: lang === 'zh' ? c.zh : c.name,
          zh: c.zh,
        })),
      };
    })
    .filter((g): g is NonNullable<typeof g> => g !== null);

  const primaryLocal = zonedAt(meta.primaryZone, BUILD_INSTANT);

  return {
    slug: meta.slug,
    countryCode: meta.countryCode,
    country: lang === 'zh' ? meta.country : meta.name,
    countryEn: meta.name,
    zones: rows,
    spread: {
      minutes: spreadMinutes,
      earliest,
      latest,
      label: deltaLabel(spreadMinutes),
    },
    dst: {
      dstZones: rows.filter((r) => r.isDST).length,
      dstTotal: dstRows.length,
      nextAt: nextAt ?? null,
    },
    cityGroups,
    primaryZone: meta.primaryZone,
    primaryOffsetMinutes: primaryLocal.utcOffsetMinutes,
    primaryIsDST: primaryLocal.isDST,
  };
}

/**
 * 国家索引页的数据源。
 *
 * 按**时区数降序**排（ADR 0013 决策 3.6）：时区多的国家信息量更大，
 * 排前面让读者先看到「哪些国家最复杂」。
 *
 * 页面上不写人口数字——`city-timezones` 的人口是旧估算，
 * 拿它当事实说会被打脸（ADR 0013 第四节）。
 */
export function countryIndex(lang: Lang): readonly {
  readonly slug: string;
  readonly country: string;
  readonly countryEn: string;
  readonly zoneCount: number;
  readonly spread: string;
}[] {
  return listCountries()
    .map((c) => {
      const offsets = c.zones.map((z) => offsetOf(z));
      const minutes = Math.max(...offsets) - Math.min(...offsets);
      return {
        slug: c.slug,
        country: lang === 'zh' ? c.country : c.name,
        countryEn: c.name,
        zoneCount: c.zones.length,
        spread: deltaLabel(minutes),
      };
    })
    .sort((a, b) => b.zoneCount - a.zoneCount || (a.slug < b.slug ? -1 : 1));
}

/** 国家索引页的标题。 */
export function countryIndexTitle(lang: Lang): string {
  return t(lang, 'countrypage.indexTitle');
}

/** 国家索引页的描述。 */
export function countryIndexDescription(lang: Lang): string {
  return tf(lang, 'countrypage.indexDesc', { n: listCountries().length });
}
