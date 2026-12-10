/**
 * 国家页 URL 的 slug 规则 —— 一个国家在互联网上的稳定地址。
 *
 * 这是**第三条 slug 空间**，与前两条刻意分开：
 *
 * | | 城市页 | 时区页 | 国家页 |
 * |---|---|---|---|
 * | 标识来源 | 城市英文名（`Tokyo`） | IANA 标识（`Asia/Tokyo`） | 国家英文名（`China`） |
 * | 推导 | `citySlug()`：去重音 + 折叠标点 | `zoneSlug()`：标识非字母数字全折成连字符 | `countrySlug()`：去重音 + 折叠标点 |
 * | 冲突消解 | 人口 → 国家码 → zone 尾段 | 不需要（317 个零碰撞） | 不需要（本批 12 个零碰撞） |
 *
 * **为什么不能复用 `citySlug()`**：三者的边界条件不同。
 * `citySlug` 有「撇号直接删、不留连字符」这类针对城市名的规则，
 * 而国家名里 `Côte d'Ivoire`、`Curaçao` 这类形式需要的是另一套处理。
 * 共用一套实现会让三者的边界条件互相污染。
 *
 * **本文件只放规则，不 import 产物** —— 这是刻意的：
 * `scripts/gen-countries.mjs` 要用同一条规则算出产物里的 slug，
 * 若本文件 import 了 `generated/countries`，生成时就会自指（产物还不存在）。
 * 所以生成脚本 import 这里的 `countrySlug()`，而 slug **索引**放在 `countries.ts`。
 * 规则只有一份，不会漂移。
 *
 * **两条硬规矩**（与城市页、时区页同源）：
 * 1. 必须 ASCII —— 中文名做 slug 会被百分号编码成一串乱码
 * 2. 必须稳定 —— URL 一变，外链、收藏、搜索结果全断
 */

/**
 * 分解不出来的字母。`NFD` 只把「带重音的拉丁字母」拆成基字母 + 组合符，
 * 而 `ø` `æ` `ß` `ð` `ł` `ș` 这些**本身就是一个字母**，拆不出来。
 */
const TRANSLIT: Readonly<Record<string, string>> = {
  ø: 'o', æ: 'ae', œ: 'oe', ß: 'ss', đ: 'd', ð: 'd', þ: 'th',
  ł: 'l', ș: 's', ț: 't', ı: 'i', ŋ: 'n',
};

/**
 * 国家英文名 → URL slug。
 *
 * `United States` → `united-states`、`Côte d'Ivoire` → `cote-divoire`。
 *
 * 撇号**直接删**（不折成连字符）：`Côte d'Ivoire` → `cote-divoire`
 * 比 `cote-d-ivoire` 更像人写的。
 */
export function countrySlug(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[øæœßđðþłșțıŋ]/g, (ch) => TRANSLIT[ch] ?? ch)
    .replace(/['’.]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * 人工钉死的 slug，优先于自动推导（键是国家码）。
 *
 * 只在两种情况下用：①自动结果会随数据漂移，而这个 URL 已经有外链；
 * ②自动结果不体面（`democratic-republic-of-the-congo` 能用，但不便于口语称呼）。
 *
 * **这张表住在 slug 模块里，而不是生成脚本旁边**——
 * 生成脚本与运行时校验都要读它，两处各放一份必然漂移。
 */
export const COUNTRY_SLUG_OVERRIDES: Readonly<Record<string, string>> = {
  // 刚果（金）：tzdb 英文名是 "Democratic Republic of the Congo"，
  // 自动 slug 太长且不便于口语称呼。改成通行简称。
  CD: 'dr-congo',
};

/**
 * 国家英文名 → URL slug，**含人工覆盖**。
 *
 * 生成脚本与运行时都用这一个函数，所以「产物里的 slug」与「现算的 slug」
 * 永远一致——校验也就有意义了。
 */
export function resolveCountrySlug(countryCode: string, name: string): string {
  return COUNTRY_SLUG_OVERRIDES[countryCode] ?? countrySlug(name);
}
