/**
 * 城市页 URL 的 slug —— 一个城市在互联网上的稳定地址。
 *
 * 为什么 slug 不能直接用 `zone`：`America/Argentina/Buenos_Aires` 当路径段要转义，
 * 而 `Asia/Kolkata` 和 `Asia/Calcutta` 是同一个地方的两个名字。用户分享的是
 * 「东京」这个城市，不是 `Asia/Tokyo` 这串时区库内部标识。
 *
 * 三条硬规矩：
 *
 * 1. **必须 ASCII**：中文名做 slug 会被百分号编码成一串乱码，复制粘贴就废了；
 *    搜索引擎也认不出 `%E4%B8%9C%E4%BA%AC`。
 * 2. **必须稳定**：URL 一变，外链、收藏、搜索结果全断。所以冲突消歧**不靠插入顺序**，
 *    靠人口（数据里已有）——同一个名字谁人多谁拿干净地址；平手时才看 zone 名。
 * 3. **冲突必须被测试钉住**：309 个城市里已知 4 组重名（Santiago / Kingston /
 *    Santa Cruz / George Town）。数据升级后若某一组翻转，用例会红，
 *    由人决定是加 `SLUG_PINNED` 还是接受 301 —— 不允许静默改 URL。
 */
import { CITY_ROWS } from './generated/cities';

/**
 * 分解不出来的字母。`NFD` 只把「带重音的拉丁字母」拆成基字母 + 组合符，
 * 而 `ø` `æ` `ß` `ð` `ł` `ș` 这些**本身就是一个字母**，拆不出来，会被当成标点删掉：
 * `København` → `k-benhavn`、`Tromsø` → `troms`。所以补一张小表。
 *
 * 只收真实出现在数据里的字符（309 个城市里影响 4 个），不追求覆盖全世界。
 */
const TRANSLIT: Readonly<Record<string, string>> = {
  ø: 'o',
  æ: 'ae',
  œ: 'oe',
  ß: 'ss',
  đ: 'd',
  ð: 'd',
  þ: 'th',
  ł: 'l',
  ș: 's',
  ț: 't',
  ı: 'i',
  ŋ: 'n',
};

/**
 * 城市英文名 → URL slug。
 *
 * `Zürich` → `zurich`（去重音），`St. John's` → `st-john-s` 会很难看，
 * 所以先按「非字母数字」整段折叠成一个连字符：`st-john-s`。
 * 撇号、句点这类字符直接删（`St. John's` → `st-johns`）比变成连字符更像人写的。
 */
export function citySlug(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[øæœßđðþłșțıŋ]/g, (ch) => TRANSLIT[ch] ?? ch)
    .replace(/['’.]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * 人工钉死的 slug，优先于自动推导。
 *
 * 只在两种情况下用：①自动结果会随数据漂移，而这个 URL 已经有外链；
 * ②自动结果不体面（`santiago-cl` 可以，`santiago-cl-2` 不行）。
 * 目前为空 —— 自动规则对现有 309 城市已经给出体面且唯一的结果，
 * 留这张表是为了将来有据可查地改，而不是临时打补丁。
 */
const SLUG_PINNED: Readonly<Record<string, string>> = {};

export interface CitySlugEntry {
  readonly slug: string;
  readonly zone: string;
}

let slugToZone: ReadonlyMap<string, string> | null = null;
let zoneToSlug: ReadonlyMap<string, string> | null = null;
let entries: readonly CitySlugEntry[] = [];

/** zone 名的最后一段，`America/Argentina/Buenos_Aires` → `buenos-aires` */
function zoneTail(zone: string): string {
  return citySlug(zone.slice(zone.lastIndexOf('/') + 1));
}

function build(): void {
  if (slugToZone && zoneToSlug) return;

  interface Row {
    zone: string;
    base: string;
    population: number;
    countryCode: string;
  }
  const rows: Row[] = CITY_ROWS.map((r) => {
    const [zone, cityEn, countryCode, , , population] = r;
    const pinned = SLUG_PINNED[zone];
    // 没有英文名（数据缺）时退回 zone 尾段，总比空 slug 好——空 slug 会变成目录本身
    const base = pinned ?? (citySlug(cityEn) || zoneTail(zone) || citySlug(countryCode));
    return { zone, base, population, countryCode };
  });

  const byBase = new Map<string, Row[]>();
  for (const row of rows) {
    const list = byBase.get(row.base);
    if (list) list.push(row);
    else byBase.set(row.base, [row]);
  }

  const toZone = new Map<string, string>();
  const toSlug = new Map<string, string>();
  const put = (slug: string, row: Row): void => {
    toZone.set(slug, row.zone);
    toSlug.set(row.zone, slug);
  };

  for (const [base, list] of byBase) {
    if (list.length === 1) {
      put(base, list[0]!);
      continue;
    }
    // 同一个名字：人多的拿干净地址。人口相同（或都是 0）时按 zone 名排，
    // 保证任何机器、任何一次构建都得到同一个结果。
    const sorted = [...list].sort(
      (a, b) => b.population - a.population || (a.zone < b.zone ? -1 : a.zone > b.zone ? 1 : 0),
    );
    const taken = new Set<string>();
    for (const [index, row] of sorted.entries()) {
      let slug = index === 0 ? base : `${base}-${row.countryCode.toLowerCase()}`;
      // 同名同国的极端情况（现在没有，数据里以后也可能有）：再挂 zone 尾段
      if (taken.has(slug)) slug = `${base}-${row.countryCode.toLowerCase()}-${zoneTail(row.zone)}`;
      taken.add(slug);
      put(slug, row);
    }
  }

  slugToZone = toZone;
  zoneToSlug = toSlug;
  entries = [...toZone].map(([slug, zone]) => ({ slug, zone }));
}

/** 时区名 → slug。未知 zone 返回 `undefined`，调用方自行决定是 404 还是跳过 */
export function citySlugOf(zone: string): string | undefined {
  build();
  return zoneToSlug!.get(zone);
}

/** slug → 时区名。城市页 `getStaticPaths` 与客户端跳转都用它 */
export function zoneBySlug(slug: string): string | undefined {
  build();
  return slugToZone!.get(slug);
}

/** 全部 slug（含 zone），供 sitemap 与静态路径生成使用 */
export function allCitySlugs(): readonly CitySlugEntry[] {
  build();
  return entries;
}
