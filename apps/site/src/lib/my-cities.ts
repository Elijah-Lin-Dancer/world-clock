/**
 * 「我的城市」：只存 slug 数组，最多 8 个。
 *
 * 不存时区/名字/坐标：这些都以 tz-core 为准，存副本只会在 tzdb 更新后过期。
 * 读取时只做 slug 形状校验；未知 slug 由渲染层跳过，避免旧存档把整块 UI 弄崩。
 */
export const MY_CITIES_KEY = 'world-clock:my-cities:v1';
export const MY_CITIES_MAX = 8;

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function readMyCities(): string[] {
  try {
    const raw = localStorage.getItem(MY_CITIES_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((v): v is string => typeof v === 'string' && SLUG.test(v)))].slice(
      0,
      MY_CITIES_MAX,
    );
  } catch {
    return [];
  }
}

export function writeMyCities(slugs: readonly string[]): string[] {
  const clean = [...new Set(slugs.filter((s) => SLUG.test(s)))].slice(0, MY_CITIES_MAX);
  try {
    localStorage.setItem(MY_CITIES_KEY, JSON.stringify(clean));
  } catch {
    /* 隐私模式/配额满：内存里仍然可用，只是不持久化 */
  }
  return clean;
}

export function addMyCity(slug: string): string[] {
  const current = readMyCities();
  if (current.includes(slug)) return current;
  return writeMyCities([...current, slug]);
}

export function removeMyCity(slug: string): string[] {
  return writeMyCities(readMyCities().filter((s) => s !== slug));
}

export function moveMyCity(slug: string, delta: -1 | 1): string[] {
  const current = readMyCities();
  const i = current.indexOf(slug);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= current.length) return current;
  const next = [...current];
  [next[i], next[j]] = [next[j]!, next[i]!];
  return writeMyCities(next);
}

export function clearMyCities(): string[] {
  return writeMyCities([]);
}
