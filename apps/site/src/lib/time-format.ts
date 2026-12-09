/**
 * 把「某个绝对时刻在某个时区」渲染成文字 —— 服务端与客户端**同一个函数**。
 *
 * 为什么不用 `zonedAt` 拿 `LocalDateTime` 再手动拼 `pad2`：
 * 1. 拼字符串会把 12/24 小时制、月份名、星期名的本地化全部丢给手写逻辑；
 * 2. 首屏的 HTML 由构建期生成、之后由浏览器每秒改写，两边若用两套拼法，
 *    切换的那一秒数字会跳一下（实测过：`14:05` 变成 `2:05`）。
 *
 * `Intl` 的格式化器很贵，按「语言 + 时区 + 格式」缓存 —— 城市页每页只有一个时区，
 * 缓存命中率接近 100%。
 */
type Lang = 'zh' | 'en';

const locale = (lang: Lang): string => (lang === 'zh' ? 'zh-CN' : 'en-US');

const cache = new Map<string, Intl.DateTimeFormat>();

function formatter(lang: Lang, zone: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${lang}|${zone}|${JSON.stringify(options)}`;
  let f = cache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(locale(lang), { timeZone: zone, ...options });
    cache.set(key, f);
  }
  return f;
}

/** `14:05:09`。h23 而不是 hour12:false —— 后者在部分实现里半夜会给 `24:00` */
export function timeHMS(lang: Lang, zone: string, at: number): string {
  return formatter(lang, zone, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).format(at);
}

/** `14:05` */
export function timeHM(lang: Lang, zone: string, at: number): string {
  return formatter(lang, zone, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
}

/** `2026年12月9日星期三` / `Wednesday, December 9, 2026` */
export function dateLong(lang: Lang, zone: string, at: number): string {
  return formatter(lang, zone, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    weekday: 'long',
  }).format(at);
}

/** `3月8日 02:00` / `Mar 8, 02:00` —— 夏令时切换那种「日期 + 钟点」的行 */
export function dateTimeShort(lang: Lang, zone: string, at: number): string {
  return formatter(lang, zone, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(at);
}

/** `UTC+9` / `UTC−3:30` / `UTC±0`。用真减号 U+2212，等宽字体下比连字符顺眼 */
export function offsetLabel(minutes: number): string {
  if (minutes === 0) return 'UTC±0';
  const sign = minutes > 0 ? '+' : '−';
  const abs = Math.abs(minutes);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `UTC${sign}${h}${m === 0 ? '' : `:${String(m).padStart(2, '0')}`}`;
}

/**
 * 时差文案的拆解：{h} 小时 {m} 分。整数小时时省略分钟，别让用户读「7 小时 0 分」。
 * 返回的是**未翻译**的结构，交给 `tf()` 拼——中英语序不同，不能在这里拼好。
 */
export function splitHours(minutes: number): { h: number; m: number } {
  const abs = Math.abs(minutes);
  return { h: Math.floor(abs / 60), m: abs % 60 };
}


/**
 * 时差标签：`+1h` / `−2h` / `+5h30m` / `±0`。
 *
 * 为什么不用 `offsetLabel`：那是「时区偏移」（`UTC+5:30`），这是「两个地方差多少」，
 * 带 `UTC` 前缀会让人以为是该地的时区。也不按语言翻译——列表里位置很窄，
 * `h`/`m` 在两种语言下都读得通，留着宽度给城市名。
 */
export function deltaLabel(minutes: number): string {
  if (minutes === 0) return '±0';
  const sign = minutes > 0 ? '+' : '−';
  const { h, m } = splitHours(minutes);
  return m === 0 ? `${sign}${h}h` : `${sign}${h}h${String(m).padStart(2, '0')}m`;
}

/**
 * 用**固定偏移**渲染墙上时间，而不是用某个时区的规则。
 *
 * 只为一件事存在：夏令时切换那一刻，「切换前」的钟面已经不存在于任何时区的规则里了
 * （那一刻的 `Intl` 已经给出新偏移）。要显示「02:00 → 03:00」而不是「01:59 → 03:00」，
 * 就得自己把偏移加到时刻上，再按 UTC 渲染。
 */
function shifted(at: number, offsetMinutes: number): Date {
  return new Date(at + offsetMinutes * 60_000);
}

/** 例：美国切换前 `02:00` */
export function wallHM(lang: Lang, at: number, offsetMinutes: number): string {
  return formatter(lang, 'UTC', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(
    shifted(at, offsetMinutes),
  );
}

/** 例：美国切换前 `2027年3月14日 02:00`（带年份——「下次切换」可能落在明年） */
export function wallDateTimeShort(lang: Lang, at: number, offsetMinutes: number): string {
  return formatter(lang, 'UTC', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(shifted(at, offsetMinutes));
}
