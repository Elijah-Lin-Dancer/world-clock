/**
 * 时区页的**构建期**数据装配。
 *
 * 与 `city-page.ts` 是同一套思路的两个实现，各有各的页面骨架。
 *
 * 两条约束贯穿全文件：
 *
 * 1. **构建期算满，客户端只算时间。** 偏移、夏令时、时差都是「这个时刻的偏移」，
 *    一年里会变，但**两次构建之间不变**。写进 HTML 让搜索引擎和首屏拿到确定内容；
 *    只有「现在几点」必须由浏览器算。
 * 2. **不许自己拼时间文本。** 全部走 `Intl`（`time-format.ts`）或 `tz-core`。
 *    页面显示 10:00、地球显示 11:00 这种漂移，在架构上就不该可能发生
 *    （ADR 0003 决策 5 规则 4）。
 *
 * 为什么时区页与城市页分成两个模块（ADR 0012 决策 3.3）：
 * 两者覆盖同一批时区，但**主语不同**——
 * 城市页讲「这个地方现在怎么样」，时区页讲「这个时区是什么规则」。
 * 共用一个模型会让两个页面的内容趋同，等于自己跟自己抢搜索结果。
 */
import {
  FEATURED_ZONE_ORDER,
  listCities,
  listZones,
  nextTransition,
  nowInstant,
  zoneCountryName,
  zoneSlugOf,
  zonedAt,
  type LocalTime,
  type SunDayKind,
  type ZoneId,
  type ZoneMeta,
  cityByZone,
  sunTimes,
} from '@world-clock/tz-core';
import { t, tf } from '../i18n/ui';

type Lang = 'zh' | 'en';

/** 一次构建内所有页面共用的「现在」。逐个页面取 now 会让同一份站点里出现不同的时刻。 */
export const BUILD_INSTANT = nowInstant();

export interface ZoneDstShift {
  readonly at: number;
  readonly offsetBefore: number;
  readonly offsetAfter: number;
}

/**
 * 时差表里的一行：这个时区相对某个锚点城市的偏移差。
 *
 * `deltaMinutes` 是**锚点相对本时区**的差：
 * 正数 = 锚点比本时区**早**（例如伦敦比北京晚 7 小时 → +7）。
 * 用绝对时刻算，不靠墙钟相减——夏令时会让同一对城市的差值随日期变，
 * 而时区页要讲的就是「这个时区现在跟谁差几小时」。
 */
export interface ZoneDiffRow {
  readonly slug: string;
  readonly city: string;
  readonly cityEn: string;
  readonly zone: string;
  /** 锚点城市当前时间（构建时刻） */
  readonly time: string;
  /** 相对本时区的偏移差（分钟），正数 = 锚点更早 */
  readonly deltaMinutes: number;
}

/** 代表城市今天的日出日落（分钟数自当地午夜起） */
export interface ZoneSun {
  readonly sunrise: number | null;
  readonly sunset: number | null;
  readonly dayLengthMinutes: number;
  readonly kind: SunDayKind;
  /** 代表城市名（已按 locale 解析） */
  readonly city: string;
}

export interface ZonePageModel {
  readonly slug: string;
  readonly zone: string;
  /** 该时区的元数据（缩写、大陆、国家、主要城市、别名） */
  readonly meta: ZoneMeta;
  readonly country: string;
  readonly now: LocalTime;
  readonly offsetMinutes: number;
  readonly isDST: boolean;
  readonly abbreviation: string;
  readonly transition: ZoneDstShift | null;
  /** 与主要城市的时差表 */
  readonly diffs: readonly ZoneDiffRow[];
  /** 代表城市今天的日出日落（正文加深：偏移讲规则，日出日落讲体感） */
  readonly sun: ZoneSun | null;
  /** 该时区内的代表城市（tzdb 的 mainCities），空数组表示 tzdb 没给出任何城市 */
  readonly mainCities: readonly string[];
  /** 指向本时区的其他 IANA 标识 */
  readonly aliases: readonly string[];
}

export function zonePageModel(slug: string, lang: Lang): ZonePageModel | null {
  const meta = listZones().find((z) => zoneSlugOf(z.zone as string) === slug);
  if (!meta) return null;
  return buildModel(meta, lang);
}

/**
 * 时区页的 h1（也是 title 的主干）。
 *
 * 用 **IANA 标识**做主语，这是时区页与城市页最直观的区分：
 * 城市页 h1 是「东京现在几点」，时区页 h1 是「Asia/Tokyo 时区」。
 * 标识本身是技术事实，两种语言都原样显示，不翻译。
 */
export function zonePageHeading(model: Pick<ZonePageModel, 'zone'>, lang: Lang): string {
  return tf(lang, 'zonepage.h1', { zone: model.zone });
}

/** 时区页的 `<title>`：`{h1} — {站点名}`。 */
export function zonePageTitle(model: Pick<ZonePageModel, 'zone'>, lang: Lang): string {
  return `${zonePageHeading(model, lang)} — ${t(lang, 'site.title')}`;
}

/**
 * 构建时刻每个时区的偏移，全站只算一次。
 *
 * 317 个时区 × 锚点城市数 = 数千次 `Intl` 调用，不缓存的话光这一步就要几秒；
 * 而所有页面问的都是同一个时刻，答案本来就只有一个。
 */
let offsetCache: Map<string, number> | null = null;
function offsetsAtBuild(): Map<string, number> {
  if (!offsetCache) {
    offsetCache = new Map(
      listZones().map((z) => [z.zone as string, zonedAt(z.zone as string, BUILD_INSTANT).utcOffsetMinutes]),
    );
  }
  return offsetCache;
}

/**
 * 「主要城市」= 首页精选的 16 个锚点城市。
 *
 * 为什么不用「按人口取前 N」：人口榜会把前几名都塞进东亚与北美，
 * 时差表就变成「东京 / 上海 / 首尔 / 德里 / 纽约 / 洛杉矶……」——
 * 读者想参照的是**自己那一侧的世界**（欧洲、非洲、南美都没有代表）。
 * `FEATURED_ZONE_ORDER` 是人工精选的，覆盖各大洲与主要时差区间。
 */
function anchorCities(lang: Lang): readonly {
  readonly slug: string;
  readonly city: string;
  readonly cityEn: string;
  readonly zone: string;
}[] {
  const all = listCities({ locale: lang });
  const byZone = new Map(all.map((c) => [c.zone as string, c]));
  const out: { slug: string; city: string; cityEn: string; zone: string }[] = [];
  for (const zone of FEATURED_ZONE_ORDER) {
    const c = byZone.get(zone);
    if (!c) continue;
    // ADR 0017：链接键是城市 slug，不是时区 slug。zone-slug 只用于 /zone/ 页。
    if (!c.slug) continue;
    out.push({ slug: c.slug, city: c.city, cityEn: c.cityEn, zone });
  }
  return out;
}

function buildModel(meta: ZoneMeta, lang: Lang): ZonePageModel | null {
  const zone = meta.zone as string;
  const slug = zoneSlugOf(zone);
  if (!slug) return null;

  const now = zonedAt(zone as ZoneId, BUILD_INSTANT);
  const shift = nextTransition(zone as ZoneId, BUILD_INSTANT);
  const offsets = offsetsAtBuild();
  const selfOffset = offsets.get(zone) ?? now.utcOffsetMinutes;

  // 时差表：锚点城市相对本时区的偏移差。
  // 本时区自己也在锚点表里时排除掉（自己跟自己差 0 小时没有信息量）。
  const diffs: ZoneDiffRow[] = [];
  for (const anchor of anchorCities(lang)) {
    if (anchor.zone === zone) continue;
    const anchorOffset = offsets.get(anchor.zone);
    if (anchorOffset === undefined) continue;
    diffs.push({
      slug: anchor.slug,
      city: anchor.city,
      cityEn: anchor.cityEn,
      zone: anchor.zone,
      time: formatClock(lang, anchor.zone),
      deltaMinutes: anchorOffset - selfOffset,
    });
  }

  // 代表城市日出日落（正文加深）：复用城市页同款 sun.ts 计算。
  // 代表城取城市表的 zone 代表（坐标齐全）；无代表城坐标时该块整体不渲染。
  const rep = cityByZone(zone, { locale: lang });
  let sun: ZoneSun | null = null;
  if (rep) {
    const s = sunTimes(rep.lat, rep.lng, BUILD_INSTANT);
    const toMinutes = (instant: number | null): number | null => {
      if (instant === null) return null;
      // sunTimes 返回毫秒时间戳（number），zonedAt 要 branded Instant——
      // 同文件其它调用都从 nowInstant() 拿 branded 值，只有这里需要手工转换
      const local = zonedAt(zone as ZoneId, instant as never).local;
      return local.hour * 60 + local.minute;
    };
    sun = {
      sunrise: toMinutes(s.sunrise),
      sunset: toMinutes(s.sunset),
      dayLengthMinutes: s.dayLengthMinutes,
      kind: s.kind,
      city: rep.city,
    };
  }

  return {
    slug,
    zone,
    meta,
    country: zoneCountryName(zone, lang),
    now,
    offsetMinutes: now.utcOffsetMinutes,
    isDST: now.isDST,
    abbreviation: now.abbreviation,
    transition: shift
      ? { at: shift.at, offsetBefore: shift.offsetBefore, offsetAfter: shift.offsetAfter }
      : null,
    sun,
    diffs,
    mainCities: meta.mainCities,
    aliases: meta.aliases,
  };
}

/**
 * 构建时刻某个时区的 `HH:MM`。
 *
 * 走 `Intl` 而不是手拼 `pad2(hour) + ':' + pad2(minute)`：
 * 12/24 小时制与本地化细节交给运行时，和客户端刷新时用的是同一条路径
 * （`time-format.ts` 的 `timeHM`），切换那一秒数字不会跳。
 */
function formatClock(lang: Lang, zone: string): string {
  return new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-US', {
    timeZone: zone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(BUILD_INSTANT);
}

export interface ZoneIndexGroup {
  readonly offsetMinutes: number;
  readonly zones: readonly { readonly slug: string; readonly zone: string; readonly country: string }[];
}

/**
 * 全部时区按时区偏移分组 —— `/zones` 索引页的数据源。
 *
 * 为什么按偏移分组而不是按字母：这是跨时区工具，用户脑子里想的是
 * 「UTC+8 有哪些时区」而不是「S 开头的时区」。偏移从最东（UTC+14）排到最西，
 * 和地图上的排列一致，读起来就是一条时间轴。
 *
 * 与城市索引页（`cityIndex`）同一套逻辑，只是分组对象从城市换成时区。
 */
export function zoneIndex(lang: Lang): readonly ZoneIndexGroup[] {
  const offsets = offsetsAtBuild();
  const groups = new Map<number, { slug: string; zone: string; country: string }[]>();

  for (const meta of listZones()) {
    const slug = zoneSlugOf(meta.zone as string);
    if (!slug) continue;
    const offset = offsets.get(meta.zone as string);
    if (offset === undefined) continue;
    const list = groups.get(offset);
    const entry = { slug, zone: meta.zone as string, country: zoneCountryName(meta.zone as string, lang) };
    if (list) list.push(entry);
    else groups.set(offset, [entry]);
  }

  return [...groups]
    .sort((a, b) => b[0] - a[0])
    .map(([offsetMinutes, zones]) => ({
      offsetMinutes,
      zones: zones.sort((a, b) => (a.zone < b.zone ? -1 : a.zone > b.zone ? 1 : 0)),
    }));
}
