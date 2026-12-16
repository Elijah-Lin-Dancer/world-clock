/**
 * `tz-core` 的类型契约（ADR 0003 决策 1）。
 *
 * 两条硬规矩，改之前先读 ADR：
 * 1. 不用 `Date` 在模块间传递时刻；不用字符串表示时刻。
 * 2. `LocalDateTime` 不是时刻，它没有时区，只能和 `ZoneId` 一起构成「某地某时刻」。
 */

/** epoch 毫秒，恒为 UTC。brand 让「把偏移当时间戳」在编译期就报错。 */
export type Instant = number & { readonly __brand: 'Instant' };

/** IANA 时区名，如 `Asia/Shanghai`。禁止用 EST / CST 这类缩写做标识。 */
export type ZoneId = string & { readonly __brand: 'ZoneId' };

/** 某地的墙上时间。无秒——用户不关心秒。 */
export interface LocalDateTime {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
}

/** 一个绝对时刻在某地的完整呈现。 */
export interface LocalTime {
  readonly zone: ZoneId;
  readonly instant: Instant;
  readonly local: LocalDateTime;
  readonly utcOffsetMinutes: number;
  /** 'CST' / 'EDT' / '+0545' */
  readonly abbreviation: string;
  readonly isDST: boolean;
}

/**
 * 把本地时间解析为绝对时刻的三种结果（ADR 0003 决策 2）。
 * `gap` 与 `ambiguous` 必须显式返回，禁止静默取一个值。
 */
export type LocalResolution =
  | { readonly kind: 'exact'; readonly instant: Instant }
  /** 该本地时间不存在（春季前跳），instant 已前推到跳变后的第一个有效时刻 */
  | { readonly kind: 'gap'; readonly instant: Instant; readonly skippedMinutes: number }
  /** 该本地时间出现两次（秋季回拨），禁止替调用方选 */
  | { readonly kind: 'ambiguous'; readonly instants: readonly [Instant, Instant] };

/** 工作时段，单位分钟，0..1439，同日。 */
export interface WorkHours {
  readonly startMinute: number;
  readonly endMinute: number;
  /** 午休开始（当地分钟）；与 lunchEndMinute 同时存在时从工作段里扣掉 */
  readonly lunchStartMinute?: number;
  /** 午休结束（当地分钟）；必须晚于 lunchStartMinute */
  readonly lunchEndMinute?: number;
}

export interface OverlapQuery {
  readonly zones: readonly (ZoneId | string)[];
  /** 'YYYY-MM-DD'，以 anchorZone 的当地日期为准 */
  readonly date: string;
  readonly anchorZone: ZoneId | string;
  /** v1：所有 zone 使用同一时段 */
  readonly work: WorkHours;
  /** 默认 15；仅用于把交集对齐到整刻，不是扫描粒度 */
  readonly granularityMinutes?: 15 | 30 | 60;
}

export interface OverlapLocal {
  readonly zone: ZoneId;
  readonly local: LocalDateTime;
  readonly inWorkHours: boolean;
  /** 该本地时刻落在回拨重复区间 */
  readonly dstAmbiguous: boolean;
}

export interface OverlapSlot {
  readonly start: Instant;
  readonly end: Instant;
  readonly minutes: number;
  readonly locals: readonly OverlapLocal[];
}

/**
 * 某地某天的工作时段（墙钟）。
 *
 * 用于解释「为什么这两座城市碰不上」——它只描述**墙钟**，
 * 不代表绝对时刻；换算到别的时区的时间轴上要靠 `resolveLocal` + `zonedAt`。
 */
export interface WorkSpan {
  readonly zone: ZoneId | string;
  readonly start: LocalDateTime;
  readonly end: LocalDateTime;
}

/**
 * 城市元数据。地理与展示用，**不含偏移**——偏移一律在运行时由 `Intl` 计算。
 *
 * 字段口径（M1 实测后定稿，ADR 0003 留白项）：
 * - `city` 已按调用方 locale 解析好，可直接上屏；`cityEn` 是稳定键，排序、去重、埋点都用它
 * - `country` 同样已本地化（`Intl.DisplayNames` 展开国家码，零字节拿到全语言国家名）
 * - `lat/lng` 恒为数值：坐标缺失的城市在生成阶段就被剔除了，不留 null 进产品
 */
export interface CityMeta {
  readonly zone: ZoneId;
  /** 城市页地址（ADR 0017：slug 以城市为键，一个 zone 可有多城）。展示与 URL 共用这一个键 */
  readonly slug: string;
  readonly city: string;
  readonly cityEn: string;
  readonly country: string;
  readonly countryCode: string;
  readonly lat: number;
  readonly lng: number;
  readonly population: number;
  /** 同城群别名（上海之于北京、大阪之于东京），搜索用，不上屏 */
  readonly aliases: readonly string[];
  /** 是否首页推荐城市（`FEATURED_ZONE_ORDER`） */
  readonly featured: boolean;
}

export interface FormatOptions {
  readonly locale: 'zh' | 'en';
  readonly style: 'paste' | 'short' | 'full';
  readonly timeZoneLabel?: 'city' | 'country' | 'iana';
  /**
   * 调用方已经确定的城市名，按 `slot.locals` 的顺序一一对应。
   *
   * 为什么需要它：同 zone 不同城（上海 / 北京）时，`nameOf(zone)` 只能给出
   * 时区代表城，会把用户选的「上海」写成「北京」。页面既然持有城市身份，
   * 就把名字显式传进来；缺省仍走原来的代表城逻辑，旧调用不受影响。
   */
  readonly names?: readonly string[];
}
