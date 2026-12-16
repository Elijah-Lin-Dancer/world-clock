/**
 * Phase 2 的三个轻量实验：晨昏追逐 / 时区裂缝 / 双人航次。
 *
 * 全部用真实数据现算：太阳高度角来自 `subsolarPoint`，DST 空洞/重复来自
 * `resolveLocal` 的 `gap` / `ambiguous` 分支，航次题复用每日挑战的种子题库。
 * 不引入后端，也不保存分数——分享链接里只带 seed。
 */
import {
  cityByZone,
  resolveLocal,
  subsolarPoint,
  zonedAt,
  type Instant,
} from '@world-clock/tz-core';
import { dailyChallenges, explain } from './game';

type Lang = 'zh' | 'en';

export type LabMode = 'twilight' | 'rift' | 'voyage';

export interface LabQuestion {
  readonly prompt: string;
  readonly options: readonly string[];
  readonly answer: number;
  readonly explain: string;
}

const DEG = Math.PI / 180;

function solarAltitude(lat: number, lng: number, at: number): number {
  const sun = subsolarPoint(at as Instant);
  const sin =
    Math.sin(lat * DEG) * Math.sin(sun.lat * DEG) +
    Math.cos(lat * DEG) * Math.cos(sun.lat * DEG) * Math.cos((lng - sun.lng) * DEG);
  return Math.asin(Math.max(-1, Math.min(1, sin))) / DEG;
}

function localHM(zone: string, at: number): string {
  const t = zonedAt(zone, at as Instant).local;
  return `${String(t.hour).padStart(2, '0')}:${String(t.minute).padStart(2, '0')}`;
}

function localDate(zone: string, at: number): string {
  const t = zonedAt(zone, at as Instant).local;
  return `${t.year}-${String(t.month).padStart(2, '0')}-${String(t.day).padStart(2, '0')}`;
}

const TWILIGHT_CASES: readonly { zone: string; at: number }[] = [
  { zone: 'Europe/London', at: Date.UTC(2026, 5, 21, 12, 0) },
  { zone: 'America/New_York', at: Date.UTC(2026, 5, 21, 0, 0) },
  { zone: 'Asia/Tokyo', at: Date.UTC(2026, 5, 21, 21, 0) },
  { zone: 'Australia/Sydney', at: Date.UTC(2026, 5, 21, 9, 0) },
  { zone: 'Asia/Singapore', at: Date.UTC(2026, 11, 21, 14, 0) },
];

function twilightQuestions(lang: Lang): LabQuestion[] {
  return TWILIGHT_CASES.map(({ zone, at }) => {
    const meta = cityByZone(zone, { locale: lang });
    const city = meta?.city ?? zone;
    const lat = meta?.lat ?? 0;
    const lng = meta?.lng ?? 0;
    const altitude = solarAltitude(lat, lng, at);
    const bucket = altitude > 0 ? 0 : altitude > -6 ? 1 : 2;
    const labels =
      lang === 'zh' ? ['白天', '晨昏（太阳在地平线下 6° 内）', '夜晚'] : ['Daylight', 'Twilight (within 6° below horizon)', 'Night'];
    return {
      prompt:
        lang === 'zh'
          ? `${city}，当地 ${localDate(zone, at)} ${localHM(zone, at)}（UTC ${new Date(at).toISOString().slice(11, 16)}）。此刻是？`
          : `${city}, ${localDate(zone, at)} ${localHM(zone, at)} local (${new Date(at).toISOString().slice(11, 16)} UTC). What is it?`,
      options: labels,
      answer: bucket,
      explain:
        lang === 'zh'
          ? `太阳高度角约 ${altitude.toFixed(1)}°。0° 以上是白天，0° 到 −6° 是晨昏，−6° 以下才是真正的夜。`
          : `Solar altitude is about ${altitude.toFixed(1)}°. Above 0° is day, 0° to −6° is twilight, below −6° is night.`,
    };
  });
}

const RIFT_CASES: readonly { zone: string; date: string; hour: number; minute: number }[] = [
  { zone: 'America/New_York', date: '2026-03-08', hour: 2, minute: 30 },
  { zone: 'America/New_York', date: '2026-11-01', hour: 1, minute: 30 },
  { zone: 'Europe/London', date: '2026-03-29', hour: 1, minute: 30 },
  { zone: 'Europe/London', date: '2026-10-25', hour: 1, minute: 30 },
  { zone: 'Australia/Sydney', date: '2026-10-04', hour: 2, minute: 30 },
];

function riftQuestions(lang: Lang): LabQuestion[] {
  return RIFT_CASES.map(({ zone, date, hour, minute }) => {
    const [year, month, day] = date.split('-').map(Number);
    const res = resolveLocal(zone, {
      year: year!,
      month: month!,
      day: day!,
      hour,
      minute,
    });
    const meta = cityByZone(zone, { locale: lang });
    const city = meta?.city ?? zone;
    const options =
      lang === 'zh'
        ? ['这个时间不存在（春季前跳）', '只出现一次（普通时间）', '出现两次（秋季回拨）']
        : ['Does not exist (spring forward)', 'Occurs once (normal)', 'Occurs twice (fall back)'];
    const answer = res.kind === 'gap' ? 0 : res.kind === 'ambiguous' ? 2 : 1;
    const hhmm = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    return {
      prompt:
        lang === 'zh'
          ? `${city}，${date} ${hhmm}。这个当地时间在 tzdb 里是什么状态？`
          : `${city}, ${date} ${hhmm}. What does tzdb say about this local time?`,
      options,
      answer,
      explain:
        lang === 'zh'
          ? res.kind === 'gap'
            ? `${hhmm} 落在春季前跳的空洞里：墙上时间被直接跳过，真实时钟不会经过它。`
            : res.kind === 'ambiguous'
              ? `${hhmm} 落在秋季回拨的重复小时里：同样的钟面会出现两次，必须指定是第一次还是第二次。`
              : `${hhmm} 是普通时间，只出现一次。`
          : res.kind === 'gap'
            ? `${hhmm} falls in the spring-forward gap: the wall clock skips it entirely.`
            : res.kind === 'ambiguous'
              ? `${hhmm} falls in the fall-back repeated hour: the same wall clock happens twice.`
              : `${hhmm} is a normal local time and occurs once.`,
    };
  });
}

function voyageQuestions(lang: Lang, seed: string): LabQuestion[] {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(seed) ? seed : new Date().toISOString().slice(0, 10);
  return dailyChallenges(day, lang, 3).map((q) => {
    const e = explain(q);
    const diff = e.diffMinutes;
    const hours = Math.abs(diff) / 60;
    return {
      prompt:
        lang === 'zh'
          ? `${q.askCity}当地 09:00，${q.answerCity}现在是几点？`
          : `It is 09:00 in ${q.askCity}. What time is it in ${q.answerCity}?`,
      options: q.options,
      answer: q.answerIndex,
      explain:
        lang === 'zh'
          ? `${q.answerCity}是 ${e.answerTime}，与${q.askCity}相差 ${diff >= 0 ? '+' : ''}${hours} 小时。`
          : `${q.answerCity} is ${e.answerTime}, ${diff >= 0 ? '+' : ''}${hours} hours from ${q.askCity}.`,
    };
  });
}

export function labQuestions(mode: LabMode, lang: Lang, seed: string): LabQuestion[] {
  if (mode === 'twilight') return twilightQuestions(lang);
  if (mode === 'rift') return riftQuestions(lang);
  return voyageQuestions(lang, seed);
}