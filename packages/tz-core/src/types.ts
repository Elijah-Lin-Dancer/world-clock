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

/** 城市元数据。地理与展示用，不含偏移——偏移一律由 Intl 计算。 */
export interface CityMeta {
  readonly zone: ZoneId;
  readonly city: string;
  readonly country: string;
  readonly lat: number;
  readonly lng: number;
  readonly aliases?: readonly string[];
}

export interface FormatOptions {
  readonly locale: 'zh' | 'en';
  readonly style: 'paste' | 'short' | 'full';
  readonly timeZoneLabel?: 'city' | 'country' | 'iana';
}
