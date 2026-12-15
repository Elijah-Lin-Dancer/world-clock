/**
 * 城市指南 Top 30（Phase 3 D）。
 *
 * 这里只放**人工编辑内容**：每城一句时间角度、一句协作提示、一个本地坑。
 * 其余字段（偏移、DST、枢纽窗口、固定假期、时区沿革）全部由 tz-core 与 tzdb
 * 在构建时计算，不手写数字，避免「指南写 17:00、页面算 16:00」的漂移。
 *
 * 照片来自 `city-photos.ts` 的 Commons 索引，页面逐张署名。
 */
import { asInstant, findOverlap, nextTransition, zonedAt } from '@world-clock/tz-core';
import { cityMetaBySlug } from '@world-clock/tz-core/all-cities';
import { publicHoliday } from './holidays';
import type { Lang } from '../i18n/ui';

export interface CityGuide {
  readonly slug: string;
  readonly zone: string;
  readonly nameEn: string;
  readonly nameZh: string;
  readonly hubs: readonly string[];
  readonly angleEn: string;
  readonly angleZh: string;
  readonly noteEn: string;
  readonly noteZh: string;
  readonly pitfallEn: string;
  readonly pitfallZh: string;
}

const G = (
  slug: string,
  zone: string,
  nameEn: string,
  nameZh: string,
  hubs: readonly string[],
  angleEn: string,
  angleZh: string,
  noteEn: string,
  noteZh: string,
  pitfallEn: string,
  pitfallZh: string,
): CityGuide => ({ slug, zone, nameEn, nameZh, hubs, angleEn, angleZh, noteEn, noteZh, pitfallEn, pitfallZh });

export const CITY_GUIDES: readonly CityGuide[] = [
  G('beijing', 'Asia/Shanghai', 'Beijing', '北京', ['london', 'new-york', 'singapore'],
    'Beijing never changes its clocks; every shift in the meeting window comes from the other city.',
    '北京全年不换表，会议窗口的每一次移动都来自对面城市。',
    'The London window lands in Beijing’s late afternoon; with New York there is almost no shared workday, so one side has to move to an early or late slot.',
    '与伦敦的窗口落在北京傍晚；与纽约几乎没有共同工作时段，通常要把一侧推到早上或晚上。',
    'The whole country uses UTC+8, but parts of Xinjiang keep later informal hours; do not apply that local habit to a Beijing meeting.',
    '全国统一使用 UTC+8，但新疆部分地区民间作息偏晚；不要把乌鲁木齐的本地习惯直接套到北京会议。'),
  G('shanghai', 'Asia/Shanghai', 'Shanghai', '上海', ['london', 'new-york', 'san-francisco'],
    'Shanghai shares Beijing’s clock, but its European window is more stable than its American one.',
    '上海与北京同表，但面向欧洲的窗口比面向美国更稳定。',
    'London and Frankfurt calls land in Shanghai’s late afternoon; San Francisco and New York usually require an early Shanghai start.',
    '伦敦/法兰克福的会议落在上海傍晚，旧金山/纽约则要上海早起。',
    'Shanghai and Beijing are the same time zone; a “two-city” meeting between them needs no timezone conversion.',
    '上海与北京同表，两城会议不需要时区换算。'),
  G('hong-kong', 'Asia/Hong_Kong', 'Hong Kong', '香港', ['london', 'new-york', 'san-francisco'],
    'Hong Kong stays on UTC+8 all year and faces both Europe’s morning and America’s evening.',
    '香港全年 UTC+8，不换表；它同时面向欧洲的上午和美洲的晚上。',
    'The London overlap sits in Hong Kong’s late afternoon, New York in the evening, and the US west coast almost requires a Hong Kong sunrise call.',
    '与伦敦的重叠在香港傍晚，与纽约的重叠在香港晚上；美国西海岸几乎要香港清晨。',
    'Hong Kong and mainland China share UTC+8; cross-border calls do not need a timezone conversion.',
    '香港与内地同表，跨境会议不需要换算时区。'),
  G('tokyo', 'Asia/Tokyo', 'Tokyo', '东京', ['london', 'los-angeles', 'singapore'],
    'Tokyo stays on UTC+9 and Japan does not observe daylight saving time.',
    '东京全年 UTC+9，日本不实行夏令时。',
    'The London window is short and late in Tokyo; the Los Angeles window actually falls inside both workdays.',
    '东京与伦敦的窗口短且靠晚，和洛杉矶的窗口反而落在双方工作时间内。',
    'Japan does not change clocks, but the relative gap still moves when the other country switches.',
    '日本不换表，但对手换表时相对时差仍会变。'),
  G('seoul', 'Asia/Seoul', 'Seoul', '首尔', ['london', 'los-angeles', 'singapore'],
    'Seoul stays on UTC+9; it shares Tokyo’s clock but is a separate business calendar.',
    '首尔全年 UTC+9，不换表；它和东京同表，却是另一套商务日历。',
    'The European window is in Seoul’s late afternoon, while the US west coast window is in Seoul’s morning.',
    '与欧洲的窗口在首尔傍晚，与美西的窗口在首尔上午。',
    'Seoul and Tokyo are the same offset; a Korea–Japan call needs no timezone conversion.',
    '首尔与东京同表，日韩会议不需要时区换算。'),
  G('singapore', 'Asia/Singapore', 'Singapore', '新加坡', ['london', 'new-york', 'sydney'],
    'Singapore stays on UTC+8 all year and is Southeast Asia’s stable anchor.',
    '新加坡全年 UTC+8，不换表；它是东南亚少有的全年稳定锚点。',
    'London lands in Singapore’s late afternoon, Sydney around midday, and New York in the Singapore evening.',
    '与伦敦的窗口在新加坡傍晚，与悉尼在上午/中午，与纽约则要新加坡晚上。',
    'Singapore is UTC+8, not UTC+7; do not copy Bangkok or Jakarta’s offset.',
    '新加坡是 UTC+8，不是 UTC+7；不要套用曼谷或雅加达的偏移。'),
  G('mumbai', 'Asia/Kolkata', 'Mumbai', '孟买', ['london', 'new-york', 'singapore'],
    'Mumbai runs on UTC+5:30; the half-hour offset puts whole-hour calls on the half hour elsewhere.',
    '孟买使用 UTC+5:30，半小时偏移会让整点会议在对方日历上落在半点。',
    'The London window is in Mumbai’s afternoon, Singapore in the morning, and New York almost requires a Mumbai evening call.',
    '与伦敦的窗口在孟买下午，与新加坡在上午，与纽约几乎要孟买晚上。',
    'A 09:00 Mumbai call is 03:30 in London in winter; write both local times in the invite.',
    '孟买 09:00 的会在冬季伦敦是 03:30；邀请里要写两边当地时间。'),
  G('new-delhi', 'Asia/Kolkata', 'New Delhi', '新德里', ['london', 'new-york', 'singapore'],
    'New Delhi shares Mumbai’s UTC+5:30, and the whole Indian business day carries that half-hour offset.',
    '新德里与孟买同用 UTC+5:30，印度全国的商务时间都以这个半点偏移为基准。',
    'London lands in Delhi’s afternoon, Singapore in the morning, and San Francisco almost requires a Delhi late-night call.',
    '与伦敦的窗口在新德里下午，与新加坡在上午，与旧金山几乎要新德里深夜。',
    'India is one time zone; Mumbai and New Delhi do not need a conversion between them.',
    '印度全国统一时区；孟买与新德里之间不需要换算。'),
  G('dubai', 'Asia/Dubai', 'Dubai', '迪拜', ['london', 'new-york', 'singapore'],
    'Dubai stays on UTC+4 and covers Europe’s morning, India’s afternoon, and East Asia’s evening.',
    '迪拜全年 UTC+4，不换表；它同时覆盖欧洲上午、印度下午和东亚傍晚。',
    'London lands in Dubai’s afternoon, Singapore in the afternoon, and New York in the Dubai evening.',
    '与伦敦的窗口在迪拜下午，与新加坡在下午，与纽约在迪拜晚上。',
    'Dubai does not change clocks; the relative gap moves when Europe or America switches.',
    '迪拜不换表；欧美换表时，相对时差会变。'),
  G('istanbul', 'Europe/Istanbul', 'Istanbul', '伊斯坦布尔', ['london', 'new-york', 'dubai'],
    'Istanbul has stayed on UTC+3 since 2016, making it a fixed bridge between Europe and the Middle East.',
    '伊斯坦布尔全年 UTC+3，2016 年起不再换表，是欧洲与中东之间的固定桥。',
    'London lands in Istanbul’s afternoon, Dubai in the morning, and Singapore in the afternoon.',
    '与伦敦的窗口在伊斯坦布尔下午，与迪拜在上午，与新加坡在下午。',
    'Turkey has used UTC+3 year-round since 2016; old calendars that still add a summer hour are wrong.',
    '土耳其自 2016 年起全年 UTC+3，仍按旧资料加夏令时的日历是错的。'),
  G('moscow', 'Europe/Moscow', 'Moscow', '莫斯科', ['london', 'beijing', 'new-york'],
    'Moscow has stayed on UTC+3 since 2014; its gap to Europe changes when Europe switches.',
    '莫斯科全年 UTC+3，2014 年起不再换表；与欧洲的时差会随欧洲换表而变。',
    'London lands in Moscow’s afternoon, Beijing in the afternoon, and New York in the Moscow evening.',
    '与伦敦的窗口在莫斯科下午，与北京在下午，与纽约则要莫斯科晚上。',
    'Russia has used UTC+3 year-round since 2014; do not apply the old summer-time rule.',
    '俄罗斯自 2014 年起全年 UTC+3，不要套用旧的夏令时规则。'),
  G('cairo', 'Africa/Cairo', 'Cairo', '开罗', ['london', 'dubai', 'new-york'],
    'Cairo reintroduced daylight saving time in 2023: UTC+2 in winter, UTC+3 in summer.',
    '开罗在 2023 年恢复夏令时，冬季 UTC+2、夏季 UTC+3。',
    'London lands in Cairo’s afternoon, Dubai in the morning, and New York in Cairo’s late afternoon.',
    '与伦敦的窗口在开罗下午，与迪拜在上午，与纽约在开罗下午晚些时候。',
    'Egypt’s old calendars often show UTC+2 all year; since 2023 the summer offset is UTC+3.',
    '埃及旧日历常写全年 UTC+2；2023 年起夏季是 UTC+3。'),
  G('nairobi', 'Africa/Nairobi', 'Nairobi', '内罗毕', ['london', 'dubai', 'singapore'],
    'Nairobi stays on UTC+3; there is no daylight saving this close to the equator.',
    '内罗毕全年 UTC+3，不换表；赤道附近没有夏令时。',
    'London lands in Nairobi’s afternoon, Dubai in the morning, and Singapore in the afternoon.',
    '与伦敦的窗口在内罗毕下午，与迪拜在上午，与新加坡在下午。',
    'Nairobi and Johannesburg are not the same offset: Nairobi is UTC+3, Johannesburg UTC+2.',
    '内罗毕与约翰内斯堡不是同一偏移：内罗毕 UTC+3，约翰内斯堡 UTC+2。'),
  G('johannesburg', 'Africa/Johannesburg', 'Johannesburg', '约翰内斯堡', ['london', 'dubai', 'singapore'],
    'Johannesburg stays on UTC+2 and does not observe daylight saving time.',
    '约翰内斯堡全年 UTC+2，不换表。',
    'London lands in Johannesburg’s afternoon, Singapore in the late afternoon, and New York in the Johannesburg late afternoon.',
    '与伦敦的窗口在约翰内斯堡下午，与新加坡在傍晚，与纽约在约翰内斯堡下午晚些时候。',
    'South Africa does not change clocks; the gap to Europe still moves when Europe switches.',
    '南非不换表，但欧洲换表时相对时差仍会变。'),
  G('london', 'Europe/London', 'London', '伦敦', ['new-york', 'singapore', 'dubai'],
    'London runs on GMT in winter and BST in summer, switching in March and October.',
    '伦敦冬季 UTC+0、夏季 UTC+1，每年 3 月与 10 月换表，是本站最忙的枢纽。',
    'Asia sits in London’s morning, the Americas in London’s afternoon; recurring invites need a re-check around the switch weeks.',
    '与亚洲的窗口在伦敦早上，与美洲的窗口在伦敦下午；换表周要重新核对周期性会议。',
    'On the spring switch, 01:00–02:00 local time does not exist; on the autumn switch it repeats.',
    '春季换表日 01:00–02:00 的墙钟时间不存在；秋季换表日会重复一次。'),
  G('paris', 'Europe/Paris', 'Paris', '巴黎', ['new-york', 'shanghai', 'dubai'],
    'Paris is UTC+1 in winter and UTC+2 in summer, always one hour ahead of London.',
    '巴黎冬季 UTC+1、夏季 UTC+2，和伦敦永远差 1 小时。',
    'New York lands in Paris’s afternoon, Singapore in the Paris morning, and Shanghai in the late Paris morning.',
    '与纽约的窗口在巴黎下午，与新加坡在巴黎上午，与上海在巴黎上午晚些时候。',
    'Paris and London are not the same time zone; the one-hour gap survives both switches.',
    '巴黎与伦敦不是同一时区；1 小时时差在两次换表后都保留。'),
  G('berlin', 'Europe/Berlin', 'Berlin', '柏林', ['new-york', 'shanghai', 'dubai'],
    'Berlin follows the same CET/CEST rules as Paris and is a hub for Central and Eastern Europe.',
    '柏林与巴黎同表，冬季 UTC+1、夏季 UTC+2，是欧洲大陆与中东欧的会议枢纽。',
    'New York lands in Berlin’s afternoon, Singapore in the Berlin morning, and Beijing in the late Berlin morning.',
    '与纽约的窗口在柏林下午，与新加坡在柏林上午，与北京在柏林上午晚些时候。',
    'Berlin, Paris, and Frankfurt share a clock; do not add an hour between them.',
    '柏林、巴黎、法兰克福同表；它们之间不要多加一小时。'),
  G('frankfurt', 'Europe/Berlin', 'Frankfurt', '法兰克福', ['new-york', 'shanghai', 'dubai'],
    'Frankfurt keeps Central European Time and is the continent’s financial and air hub.',
    '法兰克福与柏林同表，是欧洲金融与航空枢纽。',
    'New York lands in Frankfurt’s afternoon, Singapore in the Frankfurt morning, and Shanghai in the late Frankfurt morning.',
    '与纽约的窗口在法兰克福下午，与新加坡在法兰克福上午，与上海在法兰克福上午晚些时候。',
    'Frankfurt and Berlin are the same time zone; a German internal meeting needs no conversion.',
    '法兰克福与柏林同表；德国境内会议不需要换算。'),
  G('amsterdam', 'Europe/Amsterdam', 'Amsterdam', '阿姆斯特丹', ['new-york', 'shanghai', 'dubai'],
    'Amsterdam is UTC+1 in winter and UTC+2 in summer, one hour ahead of London.',
    '阿姆斯特丹冬季 UTC+1、夏季 UTC+2，和伦敦差 1 小时。',
    'New York lands in Amsterdam’s afternoon, Singapore in the Amsterdam morning, and Tokyo in the early Amsterdam morning.',
    '与纽约的窗口在阿姆斯特丹下午，与新加坡在阿姆斯特丹上午，与东京在阿姆斯特丹清晨。',
    'Amsterdam shares the Central European clock; it is not on London time.',
    '阿姆斯特丹使用中欧时间，不是伦敦时间。'),
  G('madrid', 'Europe/Madrid', 'Madrid', '马德里', ['new-york', 'mexico-city', 'buenos-aires'],
    'Madrid is UTC+1 in winter and UTC+2 in summer, but sits far west for its zone.',
    '马德里冬季 UTC+1、夏季 UTC+2，但经度比中欧更西。',
    'New York lands in Madrid’s afternoon, Mexico City in the Madrid afternoon, and Buenos Aires in the late Madrid afternoon.',
    '与纽约的窗口在马德里下午，与墨西哥城在马德里下午，与布宜诺斯艾利斯在马德里下午晚些时候。',
    'Madrid shares Paris’s clock but has later solar time; a 09:00 Madrid meeting is still dark for much of winter.',
    '马德里与巴黎同表，但太阳时间更晚；冬季 09:00 天还没亮。'),
  G('zurich', 'Europe/Zurich', 'Zurich', '苏黎世', ['new-york', 'shanghai', 'dubai'],
    'Zurich follows the Central European clock and switches with the rest of the EU.',
    '苏黎世冬季 UTC+1、夏季 UTC+2，与中欧同步换表。',
    'New York lands in Zurich’s afternoon, Singapore in the Zurich morning, and Shanghai in the late Zurich morning.',
    '与纽约的窗口在苏黎世下午，与新加坡在苏黎世上午，与上海在苏黎世上午晚些时候。',
    'Swiss cantons differ on public holidays, but the time zone is uniform.',
    '瑞士各州假期不同，但全国时区统一。'),
  G('new-york', 'America/New_York', 'New York', '纽约', ['london', 'san-francisco', 'sao-paulo'],
    'New York is UTC-5 in winter and UTC-4 in summer, switching in March and November.',
    '纽约冬季 UTC-5、夏季 UTC-4，3 月与 11 月换表。',
    'London lands in New York’s morning, continental Europe slightly later, and the US west coast in New York’s morning.',
    '与伦敦的窗口在纽约早上，与欧洲大陆在纽约早上稍晚，与西海岸在纽约上午。',
    'On the spring switch, 02:00–03:00 local time does not exist; Toronto follows the same rule, Mexico City does not.',
    '春季换表日 02:00–03:00 不存在；多伦多同步，墨西哥城不同步。'),
  G('toronto', 'America/Toronto', 'Toronto', '多伦多', ['london', 'new-york', 'sao-paulo'],
    'Toronto keeps the same clock as New York: UTC-5 in winter, UTC-4 in summer.',
    '多伦多与纽约同表，冬季 UTC-5、夏季 UTC-4。',
    'London lands in Toronto’s morning, continental Europe slightly later, and Vancouver in Toronto’s morning.',
    '与伦敦的窗口在多伦多早上，与欧洲大陆在多伦多早上稍晚，与温哥华在多伦多上午。',
    'Toronto switches with New York, but Mexico City no longer follows the US DST calendar.',
    '多伦多与纽约同步换表，但墨西哥城已不跟随美国夏令时。'),
  G('chicago', 'America/Chicago', 'Chicago', '芝加哥', ['london', 'new-york', 'san-francisco'],
    'Chicago is UTC-6 in winter and UTC-5 in summer, one hour behind New York.',
    '芝加哥冬季 UTC-6、夏季 UTC-5，比纽约晚 1 小时。',
    'London lands in Chicago’s morning, continental Europe slightly later, and the US west coast in Chicago’s morning.',
    '与伦敦的窗口在芝加哥上午，与欧洲大陆在芝加哥上午稍晚，与西海岸在芝加哥上午。',
    'Chicago is Central Time; do not use New York’s Eastern Time for a Chicago meeting.',
    '芝加哥是中部时间；不要把纽约的东部时间套到芝加哥会议。'),
  G('san-francisco', 'America/Los_Angeles', 'San Francisco', '旧金山', ['new-york', 'tokyo', 'london'],
    'San Francisco is UTC-8 in winter and UTC-7 in summer, three hours behind New York.',
    '旧金山冬季 UTC-8、夏季 UTC-7，比纽约晚 3 小时。',
    'Tokyo lands in San Francisco’s morning while it is late night in Tokyo; London lands in San Francisco’s early morning.',
    '与东京的窗口落在旧金山上午/东京深夜，与伦敦的窗口落在旧金山清晨。',
    'San Francisco and Los Angeles share a clock; Denver and Chicago do not.',
    '旧金山与洛杉矶同表；丹佛与芝加哥不同表。'),
  G('los-angeles', 'America/Los_Angeles', 'Los Angeles', '洛杉矶', ['new-york', 'sydney', 'london'],
    'Los Angeles shares California’s clock and its transpacific window crosses the date line.',
    '洛杉矶与旧金山同表，冬季 UTC-8、夏季 UTC-7；与悉尼的窗口跨日界线。',
    'Sydney lands in Los Angeles’s afternoon while it is the next day in Sydney; London lands in Los Angeles’s early morning.',
    '与悉尼的窗口跨日界线，与伦敦的窗口落在洛杉矶清晨。',
    'A transpacific meeting may be on different calendar dates; always write both dates.',
    '跨太平洋会议可能落在不同日期；邀请里要同时写两边日期。'),
  G('mexico-city', 'America/Mexico_City', 'Mexico City', '墨西哥城', ['new-york', 'madrid', 'sao-paulo'],
    'Mexico City dropped daylight saving time in 2022 and stays on UTC-6.',
    '墨西哥城 2022 年起取消夏令时，全年 UTC-6。',
    'New York lands in Mexico City’s morning, Madrid in the Mexico City morning, and Los Angeles in Mexico City’s morning.',
    '与纽约的窗口在墨西哥城上午，与马德里在墨西哥城上午，与洛杉矶在墨西哥城上午。',
    'Mexico City no longer switches with the US; in summer the gap to Los Angeles becomes two hours.',
    '墨西哥城不再跟随美国换表；夏季与洛杉矶的时差会变成 2 小时。'),
  G('sao-paulo', 'America/Sao_Paulo', 'São Paulo', '圣保罗', ['new-york', 'london', 'tokyo'],
    'São Paulo dropped daylight saving time in 2019 and stays on UTC-3.',
    '圣保罗 2019 年起取消夏令时，全年 UTC-3。',
    'New York lands in São Paulo’s morning, London in the São Paulo morning, and Tokyo in the São Paulo evening.',
    '与纽约的窗口在圣保罗上午，与伦敦在圣保罗上午，与东京在圣保罗晚上。',
    'Brazil no longer observes summer time; old calendars that add an hour are wrong.',
    '巴西不再实行夏令时；仍按旧资料加一小时的日历是错的。'),
  G('buenos-aires', 'America/Argentina/Buenos_Aires', 'Buenos Aires', '布宜诺斯艾利斯', ['new-york', 'madrid', 'london'],
    'Buenos Aires stays on UTC-3 and does not observe daylight saving time.',
    '布宜诺斯艾利斯全年 UTC-3，不换表。',
    'New York lands in Buenos Aires’s morning, Madrid in the Buenos Aires morning, and Tokyo in the Buenos Aires evening.',
    '与纽约的窗口在布宜诺斯艾利斯上午，与马德里在布宜诺斯艾利斯上午，与东京在布宜诺斯艾利斯晚上。',
    'Argentina is UTC-3 year-round; do not apply a southern-hemisphere summer shift.',
    '阿根廷全年 UTC-3；不要套用南半球夏令时。'),
  G('sydney', 'Australia/Sydney', 'Sydney', '悉尼', ['singapore', 'los-angeles', 'london'],
    'Sydney is UTC+10 in winter and UTC+11 in summer, switching in April and October.',
    '悉尼冬季 UTC+10、夏季 UTC+11，4 月与 10 月换表。',
    'Singapore lands around Sydney’s midday, Los Angeles in the Sydney afternoon (next date), and London in the late Sydney afternoon.',
    '与新加坡的窗口在悉尼中午前后，与洛杉矶在悉尼下午（日期加一天），与伦敦在悉尼下午晚些时候。',
    'Sydney and Melbourne share a clock, but Brisbane and Perth do not; write the city, not just “Australia”.',
    '悉尼与墨尔本同表，但布里斯班与珀斯不同；跨澳会议要写城市。'),
];

export const CITY_GUIDE_BY_SLUG: ReadonlyMap<string, CityGuide> = new Map(
  CITY_GUIDES.map((guide) => [guide.slug, guide]),
);

export function guideName(guide: CityGuide, lang: Lang): string {
  return lang === 'zh' ? guide.nameZh : guide.nameEn;
}

export function offsetLabel(minutes: number): string {
  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  const hours = Math.floor(abs / 60);
  const rest = abs % 60;
  return `UTC${sign}${hours}${rest === 0 ? '' : `:${String(rest).padStart(2, '0')}`}`;
}

function offsetAt(zone: string, year: number, month: number): number {
  return zonedAt(zone, asInstant(Date.UTC(year, month, 15, 12))).utcOffsetMinutes;
}

export interface OffsetPeriod {
  readonly from: number;
  readonly to: number;
  readonly january: number;
  readonly july: number;
}

/** 从 tzdb 的 1970–2026 偏移记录压缩出「时段」，不手写历史。 */
export function offsetPeriods(zone: string): readonly OffsetPeriod[] {
  const rows: { year: number; january: number; july: number }[] = [];
  for (let year = 1970; year <= 2026; year += 1) {
    rows.push({ year, january: offsetAt(zone, year, 0), july: offsetAt(zone, year, 6) });
  }
  const out: OffsetPeriod[] = [];
  let start = rows[0]!;
  let previous = rows[0]!;
  for (const row of rows.slice(1)) {
    if (row.january === previous.january && row.july === previous.july) {
      previous = row;
      continue;
    }
    out.push({ from: start.year, to: previous.year, january: start.january, july: start.july });
    start = row;
    previous = row;
  }
  out.push({ from: start.year, to: previous.year, january: start.january, july: start.july });
  return out;
}

export interface DstFact {
  readonly at: Date;
  readonly before: number;
  readonly after: number;
}

export function nextDst(zone: string): DstFact | null {
  const transition = nextTransition(zone, Date.UTC(2026, 11, 15));
  if (!transition) return null;
  return {
    at: new Date(Number(transition.at)),
    before: transition.offsetBefore,
    after: transition.offsetAfter,
  };
}

export function dstLabel(lang: Lang, fact: DstFact | null): string {
  if (!fact) return lang === 'zh' ? '未来 400 天无换表' : 'No clock change in the next 400 days';
  return `${offsetLabel(fact.before)} → ${offsetLabel(fact.after)}`;
}

export function transitionDate(zone: string, fact: DstFact, lang: Lang): string {
  return new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-GB', {
    timeZone: zone,
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(fact.at);
}

export interface HubWindow {
  readonly slug: string;
  readonly name: string;
  readonly minutes: number;
  readonly start: string;
  readonly end: string;
  readonly hubStart: string;
  readonly hubEnd: string;
}

function formatInstant(instant: number, zone: string, lang: Lang): string {
  return new Intl.DateTimeFormat(lang === 'zh' ? 'zh-CN' : 'en-GB', {
    timeZone: zone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(instant));
}

export function hubWindows(guide: CityGuide, date: string, lang: Lang): readonly HubWindow[] {
  const work = { startMinute: 9 * 60, endMinute: 18 * 60, lunchStartMinute: 12 * 60, lunchEndMinute: 13 * 60 };
  return guide.hubs.map((hubSlug) => {
    const hub = cityMetaBySlug(hubSlug, { locale: lang });
    if (!hub) throw new Error(`city guide ${guide.slug}: unknown hub ${hubSlug}`);
    const slots = findOverlap({ zones: [guide.zone, hub.zone], date, anchorZone: guide.zone, work });
    const best = slots.reduce<(typeof slots)[number] | null>(
      (acc, slot) => (acc === null || slot.minutes > acc.minutes ? slot : acc),
      null,
    );
    if (!best) {
      return { slug: hubSlug, name: hub.city, minutes: 0, start: '—', end: '—', hubStart: '—', hubEnd: '—' };
    }
    return {
      slug: hubSlug,
      name: hub.city,
      minutes: best.minutes,
      start: formatInstant(Number(best.start), guide.zone, lang),
      end: formatInstant(Number(best.end), guide.zone, lang),
      hubStart: formatInstant(Number(best.start), hub.zone, lang),
      hubEnd: formatInstant(Number(best.end), hub.zone, lang),
    };
  });
}

export interface FixedHoliday {
  readonly date: string;
  readonly label: string;
}

export function fixedHolidays(zone: string, lang: Lang): readonly FixedHoliday[] {
  const out: FixedHoliday[] = [];
  const seen = new Set<string>();
  const start = Date.UTC(2026, 11, 15);
  for (let i = 0; i < 400 && out.length < 6; i += 1) {
    const day = new Date(start + i * 86_400_000);
    const ymd = day.toISOString().slice(0, 10);
    const holiday = publicHoliday(zone, ymd, lang);
    if (!holiday || seen.has(holiday.label)) continue;
    seen.add(holiday.label);
    out.push({ date: ymd, label: holiday.label });
  }
  return out;
}

export function guidePitfalls(guide: CityGuide, lang: Lang): readonly string[] {
  const out: string[] = [];
  const zh = lang === 'zh';
  const dst = nextDst(guide.zone);
  const periods = offsetPeriods(guide.zone);
  const latest = periods.at(-1);
  const january = offsetAt(guide.zone, 2026, 0);
  const july = offsetAt(guide.zone, 2026, 6);

  if (dst) {
    out.push(zh
      ? '换表日凌晨的墙钟时间可能不存在或重复；约 02:30 这类时间要特别核对。'
      : 'On switch days, the early-morning wall clock can be missing or repeated; check times like 02:30 explicitly.');
  } else {
    out.push(zh
      ? '本地全年不换表，但与换表国家的相对时差每年仍会变两次。'
      : 'The local clock does not change, but the gap to DST countries still moves twice a year.');
  }
  if (january % 60 !== 0 || july % 60 !== 0) {
    out.push(zh
      ? `本地偏移含 ${Math.abs((january % 60) || (july % 60))} 分钟零头，对方日历上的整点会议会落在半点。`
      : `The local offset includes a ${Math.abs((january % 60) || (july % 60))}-minute remainder, so whole-hour calls land on the half hour elsewhere.`);
  }
  const countryCode = cityMetaBySlug(guide.slug)?.countryCode;
  if (countryCode && ['US', 'RU', 'AU', 'BR', 'CA', 'MX', 'ID'].includes(countryCode)) {
    out.push(zh
      ? '这个国家横跨多个时区，别用一座城市的时间代表全国。'
      : 'This country spans multiple time zones; do not use one city’s clock for the whole country.');
  }
  if (latest && latest.from > 1970) {
    out.push(zh
      ? `时区规则在 ${latest.from} 年发生过变化；用旧日历排会前先核对当年规则。`
      : `The timezone rules changed in ${latest.from}; check the current rule before reusing an old calendar.`);
  }
  out.push(zh ? guide.pitfallZh : guide.pitfallEn);
  if (out.length < 3) {
    out.push(zh
      ? '周期性会议要绑定一个参考时钟；对手换表后，固定“本地 9 点”会整体漂移一小时。'
      : 'Pin recurring meetings to one reference clock; a fixed “9 a.m. local” drifts by an hour after the other side switches.');
  }
  return [...new Set(out)].slice(0, 5);
}
