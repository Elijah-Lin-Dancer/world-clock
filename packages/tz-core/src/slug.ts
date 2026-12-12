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
 * 当前只钉住四组已有干净地址的重名城；新增项必须写清为什么，
 * 不能临时打补丁。
 */
const SLUG_PINNED: Readonly<Record<string, string>> = {
  // 当前人口排序下已经拿到干净地址的四组重名城。钉死它们，避免数据源人口
  // 或条目顺序变化时 /city/santiago、/city/kingston 等外链突然翻转。
  'America/Santiago': 'santiago',
  'America/Jamaica': 'kingston',
  'America/Cayman': 'george-town',
  'Pacific/Galapagos': 'santa-cruz',
};

export interface CitySlugEntry {
  readonly slug: string;
  readonly zone: string;
}

/**
 * 城市级条目（ADR 0017）：slug 以**城市**为键，一个 zone 可以有多个城市条目。
 *
 * `featured` 城是 zone 代表城（core 表），slug 与粒度升级前逐字一致；
 * 非 featured 是扩展城（cities-full），slug 由避让算法认领，永不挤占 featured。
 */
export interface CityEntry {
  readonly slug: string;
  readonly zone: string;
  readonly cityEn: string;
  readonly featured: boolean;
}

let slugToZone: ReadonlyMap<string, string> | null = null;
let zoneToSlug: ReadonlyMap<string, string> | null = null;
let entries: readonly CitySlugEntry[] = [];

/** slug → 城市条目（featured + 已注册的扩展城） */
let slugToCity: ReadonlyMap<string, CityEntry> | null = null;
/** 扩展城注册行（注册时机由 `all-cities` 入口控制，保持 slug.ts 零全量数据依赖） */
let extraRows: readonly { zone: string; cityEn: string; countryCode: string; population: number }[] | null = null;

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
    cityEn: string;
  }
  const rows: Row[] = CITY_ROWS.map((r) => {
    const [zone, cityEn, countryCode, , , population] = r;
    const pinned = SLUG_PINNED[zone];
    // 没有英文名（数据缺）时退回 zone 尾段，总比空 slug 好——空 slug 会变成目录本身
    const base = pinned ?? (citySlug(cityEn) || zoneTail(zone) || citySlug(countryCode));
    return { zone, base, population, countryCode, cityEn };
  });

  const byBase = new Map<string, Row[]>();
  for (const row of rows) {
    const list = byBase.get(row.base);
    if (list) list.push(row);
    else byBase.set(row.base, [row]);
  }

  const toZone = new Map<string, string>();
  const toSlug = new Map<string, string>();
  /** slug → featured 城市条目（featured 阶段先占位，扩展阶段绝不覆盖） */
  const cityMap = new Map<string, CityEntry>();
  const put = (slug: string, row: Row): void => {
    toZone.set(slug, row.zone);
    toSlug.set(row.zone, slug);
    cityMap.set(slug, { slug, zone: row.zone, cityEn: row.cityEn, featured: true });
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

  // ── 扩展阶段（ADR 0017）：featured slug 已冻结，扩展城只能认领空闲 slug ──
  if (extraRows && extraRows.length > 0) {
    const sorted = [...extraRows].sort(
      (a, b) =>
        b.population - a.population ||
        (a.zone < b.zone ? -1 : a.zone > b.zone ? 1 : 0) ||
        (a.cityEn < b.cityEn ? -1 : a.cityEn > b.cityEn ? 1 : 0),
    );
    for (const row of sorted) {
      if (toSlug.has(row.zone) && cityMap.get(toSlug.get(row.zone)!)?.cityEn === row.cityEn) continue;
      const base = citySlug(row.cityEn) || zoneTail(row.zone) || citySlug(row.countryCode);
      if (!base) continue;
      const cc = row.countryCode.toLowerCase();
      const tail = zoneTail(row.zone);
      // 候选序列：base → base-cc → base-cc-zonetail → base-cc-zonetail-N
      const candidates = [base, `${base}-${cc}`, `${base}-${cc}-${tail}`];
      for (let n = 2; n <= 9; n++) candidates.push(`${base}-${cc}-${tail}-${n}`);
      for (const slug of candidates) {
        if (cityMap.has(slug) || toZone.has(slug)) continue;
        toZone.set(slug, row.zone);
        cityMap.set(slug, { slug, zone: row.zone, cityEn: row.cityEn, featured: false });
        break;
      }
    }
  }

  slugToZone = toZone;
  zoneToSlug = toSlug;
  slugToCity = cityMap;
  entries = [...toZone].map(([slug, zone]) => ({ slug, zone }));
}

/** 时区名 → slug（zone 代表城）。未知 zone 返回 `undefined`，调用方自行决定是 404 还是跳过 */
export function citySlugOf(zone: string): string | undefined {
  build();
  return zoneToSlug!.get(zone);
}

/** slug → 时区名。城市页 `getStaticPaths` 与客户端跳转都用它（扩展城 slug 同样命中） */
export function zoneBySlug(slug: string): string | undefined {
  build();
  return slugToZone!.get(slug);
}

/** 全部 slug（含 zone），供 sitemap 与静态路径生成使用 */
export function allCitySlugs(): readonly CitySlugEntry[] {
  build();
  return entries;
}

/**
 * 注册扩展城市行（ADR 0017）。
 *
 * slug.ts 自己**不 import cities-full**——否则 12 KB 扩展表会被拖进所有引用 slug 的闭包
 * （包括首屏）。注册由 `@world-clock/tz-core/all-cities` 入口在做任何查询前调用：
 * 构建期（城市页 / sitemap）与 picker 打开后的懒加载都会经过那个入口。
 *
 * 幂等：传入相同数据重复注册无副作用；首次注册会重建缓存（featured slug 计算结果不变，
 * 由测试钉住）。
 */
export function registerExtraCityRows(
  rows: readonly { zone: string; cityEn: string; countryCode: string; population: number }[],
): void {
  const same =
    extraRows !== null &&
    extraRows.length === rows.length &&
    extraRows.every((r, i) => r.zone === rows[i]!.zone && r.cityEn === rows[i]!.cityEn);
  if (same) return;
  extraRows = rows;
  // 缓存全部作废，下次查询按「featured 冻结 + 扩展避让」重建
  slugToZone = null;
  zoneToSlug = null;
  slugToCity = null;
  entries = [];
  zoneCityIndex = null;
}

/** slug → 城市条目。未注册扩展行时只有 featured 309 条 */
export function cityEntryBySlug(slug: string): CityEntry | undefined {
  build();
  return slugToCity!.get(slug);
}

/** 全部城市条目（featured + 已注册扩展城），供城市页 getStaticPaths 与 sitemap */
export function allCityEntries(): readonly CityEntry[] {
  build();
  return [...slugToCity!.values()];
}

/** 指定 zone 里的指定城市 → slug。featured 城走 zoneToSlug，扩展城走城市条目表 */
export function slugOfCity(zone: string, cityEn: string): string | undefined {
  build();
  const entry = cityMapByZoneCity().get(`${zone}\u0000${cityEn}`);
  return entry?.slug;
}

let zoneCityIndex: ReadonlyMap<string, CityEntry> | null = null;
function cityMapByZoneCity(): ReadonlyMap<string, CityEntry> {
  if (!zoneCityIndex) {
    zoneCityIndex = new Map(allCityEntries().map((e) => [`${e.zone}\u0000${e.cityEn}`, e]));
  }
  return zoneCityIndex;
}
