/**
 * 会议页的城市对落地页。
 *
 * 为什么是人工挑选而不是「按访问量取 Top N」：站上还没有可信的分析数据，
 * 编一个「热门」榜单等于造数。这里按真实协作走廊挑，并且所有组合都满足
 * 「1 月与 7 月都至少有一小时严格重叠」——落地页第一眼不能是「无重叠」。
 *
 * slug 同时用于 URL、OG 文件名和 Python 生成器；城市名以 tz-core 为准，
 * JSON 里的名字只是给生成器用，测试会核对两者一致。
 */
import { asInstant, zonedAt } from '@world-clock/tz-core';
import { cityMetaBySlug } from '@world-clock/tz-core/all-cities';
import raw from '../data/meeting-pairs.json';
import type { Lang } from '../i18n/ui';

export interface MeetingPair {
  readonly slug: string;
  /** 锚点城（第一座） */
  readonly a: string;
  readonly b: string;
  readonly names: { readonly en: readonly [string, string]; readonly zh: readonly [string, string] };
}

export const MEETING_PAIRS: readonly MeetingPair[] = raw.pairs as unknown as readonly MeetingPair[];

/** 冬季/夏季各取一个月中，用真实 tzdb 判断两地时差是否随夏令时变化。 */
const JANUARY = asInstant(Date.UTC(2026, 0, 15, 12));
const JULY = asInstant(Date.UTC(2026, 6, 15, 12));

export function pairMeta(pair: MeetingPair, lang: Lang): readonly [string, string] {
  const meta = (slug: string) => {
    const found = cityMetaBySlug(slug, { locale: lang });
    if (!found) throw new Error(`meeting pair ${pair.slug}: unknown city slug ${slug}`);
    return found;
  };
  return [meta(pair.a).city, meta(pair.b).city];
}

export function pairZones(pair: MeetingPair): readonly [string, string] {
  const zone = (slug: string) => {
    const found = cityMetaBySlug(slug);
    if (!found) throw new Error(`meeting pair ${pair.slug}: unknown city slug ${slug}`);
    return found.zone as string;
  };
  return [zone(pair.a), zone(pair.b)];
}

/** 两地时差（绝对值，小时）：1 月与 7 月各算一次，覆盖夏令时切换。 */
export function pairGaps(pair: MeetingPair): { readonly january: number; readonly july: number } {
  const [a, b] = pairZones(pair);
  const gap = (instant: typeof JANUARY): number =>
    Math.abs(zonedAt(a, instant).utcOffsetMinutes - zonedAt(b, instant).utcOffsetMinutes) / 60;
  return { january: gap(JANUARY), july: gap(JULY) };
}

export function pairHref(pair: MeetingPair, lang: Lang): string {
  return `${lang === 'zh' ? '/zh' : ''}/meeting/${pair.slug}/`;
}

/** 8 / 7.5 / 5.5 —— 不带多余的 .0 */
export function hoursText(hours: number): string {
  return Number.isInteger(hours) ? String(hours) : hours.toFixed(1);
}
