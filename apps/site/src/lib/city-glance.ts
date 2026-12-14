/**
 * 城市页顶部那行「一眼」小结里唯一会算错的东西：接下来是日出还是日落。
 *
 * 单独抽出来是因为它有三个边界：日出前、白天、日落后。
 * 日落后不能再拿「今天的日出」去减——那已经过去了，得用**明天**的日出；
 * 极昼极夜则根本没有事件可倒计时。这几条只靠肉眼在页面上试很难覆盖，
 * 所以做成纯函数钉住。
 */
export interface SunDay {
  readonly kind: 'normal' | 'polar-day' | 'polar-night';
  readonly sunrise: number | null;
  readonly sunset: number | null;
}

export interface SunEvent {
  readonly kind: 'sunrise' | 'sunset';
  readonly at: number;
}

/**
 * 下一个太阳事件。`tomorrow` 只需要日出，用来兜住「日落后」那段。
 * 极昼极夜返回 `null`，调用方改用「太阳不落 / 不升」的说法。
 */
export function nextSunEvent(
  today: SunDay,
  tomorrow: { readonly sunrise: number | null } | null,
  now: number,
): SunEvent | null {
  if (today.kind !== 'normal' || today.sunrise === null || today.sunset === null) return null;
  if (now < today.sunrise) return { kind: 'sunrise', at: today.sunrise };
  if (now < today.sunset) return { kind: 'sunset', at: today.sunset };
  // 已经入夜：本地时区的一天可能不足 24 小时，所以由调用方传「明天」的那份解
  return tomorrow?.sunrise != null ? { kind: 'sunrise', at: tomorrow.sunrise } : null;
}