/**
 * 当地公众假期的轻量查询。
 *
 * 只收录**日期固定**的全国性公众假期（元旦、国庆、圣诞等）。复活节、农历新年、
 * 感恩节这类浮动假期每年日期不同，必须按年查表；没有可靠数据时不猜，
 * 由调用方把「未收录」当成正常状态，不阻断会议规划。
 *
 * 数据口径：各国政府/时间日期站点公布的固定日期公众假期。这里不处理
 * 「调休」「补班」「observed」等本地规则，只用于会前提醒「这天可能是假期」。
 */
import { cityByZone } from '@world-clock/tz-core';

type Lang = 'zh' | 'en';

interface HolidayName {
  readonly zh: string;
  readonly en: string;
}

const HOLIDAYS: Record<string, Record<string, HolidayName>> = {
  CN: {
    '01-01': { zh: '元旦', en: "New Year's Day" },
    '10-01': { zh: '国庆节', en: 'National Day' },
  },
  US: {
    '01-01': { zh: '元旦', en: "New Year's Day" },
    '07-04': { zh: '独立日', en: 'Independence Day' },
    '12-25': { zh: '圣诞节', en: 'Christmas Day' },
  },
  GB: {
    '01-01': { zh: '元旦', en: "New Year's Day" },
    '12-25': { zh: '圣诞节', en: 'Christmas Day' },
    '12-26': { zh: '节礼日', en: 'Boxing Day' },
  },
  DE: {
    '01-01': { zh: '元旦', en: "New Year's Day" },
    '10-03': { zh: '德国统一日', en: 'German Unity Day' },
    '12-25': { zh: '圣诞节', en: 'Christmas Day' },
    '12-26': { zh: '节礼日', en: 'Boxing Day' },
  },
  FR: {
    '01-01': { zh: '元旦', en: "New Year's Day" },
    '07-14': { zh: '法国国庆日', en: 'Bastille Day' },
    '12-25': { zh: '圣诞节', en: 'Christmas Day' },
  },
  JP: {
    '01-01': { zh: '元旦', en: "New Year's Day" },
    '02-11': { zh: '建国纪念日', en: 'National Foundation Day' },
    '04-29': { zh: '昭和日', en: 'Showa Day' },
    '05-03': { zh: '宪法纪念日', en: 'Constitution Memorial Day' },
    '05-04': { zh: '绿之日', en: 'Greenery Day' },
    '05-05': { zh: '儿童节', en: "Children's Day" },
    '11-03': { zh: '文化日', en: 'Culture Day' },
    '11-23': { zh: '勤劳感谢日', en: 'Labor Thanksgiving Day' },
  },
  SG: {
    '01-01': { zh: '元旦', en: "New Year's Day" },
    '08-09': { zh: '新加坡国庆日', en: 'National Day' },
    '12-25': { zh: '圣诞节', en: 'Christmas Day' },
  },
  AU: {
    '01-01': { zh: '元旦', en: "New Year's Day" },
    '01-26': { zh: '澳大利亚日', en: 'Australia Day' },
    '04-25': { zh: '澳新军团日', en: 'Anzac Day' },
    '12-25': { zh: '圣诞节', en: 'Christmas Day' },
    '12-26': { zh: '节礼日', en: 'Boxing Day' },
  },
  CA: {
    '01-01': { zh: '元旦', en: "New Year's Day" },
    '07-01': { zh: '加拿大日', en: 'Canada Day' },
    '12-25': { zh: '圣诞节', en: 'Christmas Day' },
  },
  IN: {
    '01-26': { zh: '共和国日', en: 'Republic Day' },
    '08-15': { zh: '独立日', en: 'Independence Day' },
    '10-02': { zh: '甘地诞辰', en: 'Gandhi Jayanti' },
  },
};

export interface PublicHoliday {
  readonly label: string;
  /** 国家/地区代码，例如 CN、US、GB */
  readonly countryCode: string;
}

/** `ymd` 为某时区的当地日期（YYYY-MM-DD）；未收录返回 null。 */
export function publicHoliday(zone: string, ymd: string, lang: Lang): PublicHoliday | null {
  const meta = cityByZone(zone, { locale: lang });
  const code = meta?.countryCode;
  if (!code) return null;
  const key = ymd.slice(5);
  const name = HOLIDAYS[code]?.[key];
  if (!name) return null;
  return { label: lang === 'zh' ? name.zh : name.en, countryCode: code };
}