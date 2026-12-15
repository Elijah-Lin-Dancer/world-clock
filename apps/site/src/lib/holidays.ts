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
  HK: {
    '01-01': { zh: '元旦', en: "New Year's Day" },
    '05-01': { zh: '劳动节', en: 'Labour Day' },
    '07-01': { zh: '香港特别行政区成立纪念日', en: 'HKSAR Establishment Day' },
    '10-01': { zh: '国庆日', en: 'National Day' },
    '12-25': { zh: '圣诞节', en: 'Christmas Day' },
    '12-26': { zh: '节礼日', en: 'Boxing Day' },
  },
  KR: {
    '01-01': { zh: '元旦', en: "New Year's Day" },
    '03-01': { zh: '三一独立运动纪念日', en: 'Independence Movement Day' },
    '05-05': { zh: '儿童节', en: "Children's Day" },
    '06-06': { zh: '显忠日', en: 'Memorial Day' },
    '08-15': { zh: '光复节', en: 'Liberation Day' },
    '10-03': { zh: '开天节', en: 'National Foundation Day' },
    '10-09': { zh: '韩文节', en: 'Hangul Day' },
    '12-25': { zh: '圣诞节', en: 'Christmas Day' },
  },
  AE: {
    '01-01': { zh: '元旦', en: "New Year's Day" },
    '12-02': { zh: '阿联酋国庆日', en: 'UAE National Day' },
    '12-03': { zh: '阿联酋国庆日第二天', en: 'UAE National Day (day 2)' },
  },
  TR: {
    '01-01': { zh: '元旦', en: "New Year's Day" },
    '04-23': { zh: '国家主权与儿童节', en: 'National Sovereignty and Children’s Day' },
    '05-01': { zh: '劳动节', en: 'Labour Day' },
    '05-19': { zh: '青年与体育节', en: 'Commemoration of Atatürk, Youth and Sports Day' },
    '07-15': { zh: '民主与民族团结日', en: 'Democracy and National Unity Day' },
    '08-30': { zh: '胜利日', en: 'Victory Day' },
    '10-29': { zh: '共和国日', en: 'Republic Day' },
  },
  RU: {
    '01-01': { zh: '元旦', en: "New Year's Day" },
    '02-23': { zh: '祖国保卫者日', en: 'Defender of the Fatherland Day' },
    '03-08': { zh: '国际妇女节', en: "International Women's Day" },
    '05-01': { zh: '春天与劳动节', en: 'Spring and Labour Day' },
    '05-09': { zh: '胜利日', en: 'Victory Day' },
    '06-12': { zh: '俄罗斯日', en: 'Russia Day' },
    '11-04': { zh: '民族团结日', en: 'Unity Day' },
  },
  EG: {
    '01-07': { zh: '科普特圣诞节', en: 'Coptic Christmas' },
    '01-25': { zh: '革命日', en: 'Revolution Day' },
    '04-25': { zh: '西奈解放日', en: 'Sinai Liberation Day' },
    '05-01': { zh: '劳动节', en: 'Labour Day' },
    '06-30': { zh: '六月三十日革命日', en: 'June 30 Revolution Day' },
    '07-23': { zh: '革命日', en: 'Revolution Day' },
    '10-06': { zh: '武装部队日', en: 'Armed Forces Day' },
  },
  KE: {
    '01-01': { zh: '元旦', en: "New Year's Day" },
    '05-01': { zh: '劳动节', en: 'Labour Day' },
    '06-01': { zh: '自治日', en: 'Madaraka Day' },
    '10-10': { zh: '胡杜马日', en: 'Huduma Day' },
    '10-20': { zh: '英雄日', en: 'Mashujaa Day' },
    '12-12': { zh: '独立日', en: 'Jamhuri Day' },
    '12-25': { zh: '圣诞节', en: 'Christmas Day' },
    '12-26': { zh: '节礼日', en: 'Boxing Day' },
  },
  ZA: {
    '01-01': { zh: '元旦', en: "New Year's Day" },
    '03-21': { zh: '人权日', en: 'Human Rights Day' },
    '04-27': { zh: '自由日', en: 'Freedom Day' },
    '05-01': { zh: '劳动节', en: "Workers' Day" },
    '06-16': { zh: '青年日', en: 'Youth Day' },
    '08-09': { zh: '妇女日', en: "National Women's Day" },
    '09-24': { zh: '遗产日', en: 'Heritage Day' },
    '12-16': { zh: '和解日', en: 'Day of Reconciliation' },
    '12-25': { zh: '圣诞节', en: 'Christmas Day' },
    '12-26': { zh: '善意日', en: 'Day of Goodwill' },
  },
  NL: {
    '01-01': { zh: '元旦', en: "New Year's Day" },
    '04-27': { zh: '国王节', en: "King's Day" },
    '05-05': { zh: '解放日', en: 'Liberation Day' },
    '12-25': { zh: '圣诞节', en: 'Christmas Day' },
    '12-26': { zh: '节礼日', en: 'Boxing Day' },
  },
  ES: {
    '01-01': { zh: '元旦', en: "New Year's Day" },
    '01-06': { zh: '三王节', en: 'Epiphany' },
    '05-01': { zh: '劳动节', en: 'Labour Day' },
    '08-15': { zh: '圣母升天节', en: 'Assumption of Mary' },
    '10-12': { zh: '西班牙国庆日', en: 'National Day of Spain' },
    '11-01': { zh: '诸圣节', en: "All Saints' Day" },
    '12-06': { zh: '宪法日', en: 'Constitution Day' },
    '12-08': { zh: '圣母无染原罪节', en: 'Immaculate Conception' },
    '12-25': { zh: '圣诞节', en: 'Christmas Day' },
  },
  CH: {
    '01-01': { zh: '元旦', en: "New Year's Day" },
    '08-01': { zh: '瑞士国庆日', en: 'Swiss National Day' },
    '12-25': { zh: '圣诞节', en: 'Christmas Day' },
  },
  IT: {
    '01-01': { zh: '元旦', en: "New Year's Day" },
    '01-06': { zh: '主显节', en: 'Epiphany' },
    '04-25': { zh: '解放日', en: 'Liberation Day' },
    '05-01': { zh: '劳动节', en: 'Labour Day' },
    '06-02': { zh: '共和国日', en: 'Republic Day' },
    '08-15': { zh: '八月节', en: 'Ferragosto' },
    '11-01': { zh: '诸圣节', en: "All Saints' Day" },
    '12-08': { zh: '圣母无染原罪节', en: 'Immaculate Conception' },
    '12-25': { zh: '圣诞节', en: 'Christmas Day' },
    '12-26': { zh: '圣史蒂芬日', en: "St Stephen's Day" },
  },
  MX: {
    '01-01': { zh: '元旦', en: "New Year's Day" },
    '02-05': { zh: '宪法日', en: 'Constitution Day' },
    '03-21': { zh: '贝尼托·华雷斯诞辰', en: "Benito Juárez's Birthday" },
    '05-01': { zh: '劳动节', en: 'Labour Day' },
    '09-16': { zh: '独立日', en: 'Independence Day' },
    '11-20': { zh: '革命日', en: 'Revolution Day' },
    '12-25': { zh: '圣诞节', en: 'Christmas Day' },
  },
  BR: {
    '01-01': { zh: '元旦', en: "New Year's Day" },
    '04-21': { zh: '蒂拉登特斯日', en: 'Tiradentes' },
    '05-01': { zh: '劳动节', en: 'Labour Day' },
    '09-07': { zh: '独立日', en: 'Independence Day' },
    '10-12': { zh: '圣母日', en: 'Our Lady of Aparecida' },
    '11-02': { zh: '亡人节', en: "All Souls' Day" },
    '11-15': { zh: '共和国日', en: 'Republic Proclamation Day' },
    '11-20': { zh: '黑人意识日', en: 'Black Awareness Day' },
    '12-25': { zh: '圣诞节', en: 'Christmas Day' },
  },
  AR: {
    '01-01': { zh: '元旦', en: "New Year's Day" },
    '03-24': { zh: '记忆日', en: 'Day of Remembrance for Truth and Justice' },
    '04-02': { zh: '马岛日', en: 'Malvinas Day' },
    '05-01': { zh: '劳动节', en: 'Labour Day' },
    '05-25': { zh: '五月革命日', en: 'May Revolution' },
    '06-20': { zh: '国旗日', en: 'Flag Day' },
    '07-09': { zh: '独立日', en: 'Independence Day' },
    '08-17': { zh: '圣马丁日', en: 'San Martín Day' },
    '10-12': { zh: '文化日', en: 'Day of Respect for Cultural Diversity' },
    '11-20': { zh: '国家主权日', en: 'National Sovereignty Day' },
    '12-08': { zh: '圣母无染原罪节', en: 'Immaculate Conception' },
    '12-25': { zh: '圣诞节', en: 'Christmas Day' },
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