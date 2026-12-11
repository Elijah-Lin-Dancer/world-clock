/**
 * **非主权地区的归属表** —— 人工资产，需 review。
 *
 * 为什么必须有这张表：`Intl.DisplayNames` 是「地区码 → 当地叫法」的字典，
 * 它不判断主权。直接拿它上屏，页面就会写出「格陵兰」「香港」「台湾」，
 * 把属地和中国的特别行政区当成国家列出来——这不是措辞问题，是政治错误。
 *
 * 两条规则：
 * 1. 中国的港/澳/台一律冠「中国」，且不套括号（`中国香港`，不是 `中国（香港）`）；
 * 2. 其余属地显示成「主权国（地区）」，例如 `丹麦（格陵兰）`。
 *
 * 只列数据里**真实出现**的代码（`city-timezones` 全覆盖清单实测 200+ 个码），
 * 漏掉的码会退回 `Intl` 原名，不会崩，但会在页面上留一个待补的坑。
 */

/** 中国特别行政区与台湾地区：显示名固定，不参与「主权国（地区）」拼接。 */
export const CHINA_REGIONS: Readonly<Record<string, { zh: string; en: string }>> = {
  HK: { zh: '中国香港', en: 'Hong Kong, China' },
  MO: { zh: '中国澳门', en: 'Macao, China' },
  TW: { zh: '中国台湾', en: 'Taiwan, China' },
};

/**
 * 属地 / 自治领 / 海外领地 → 主权国代码。
 *
 * 英国一栏包含王室属地（GG/JE/IM）与海外领地；新西兰一栏是联系邦
 * （CK/NU/TK 是自治国家，国防与外交由新西兰负责，联合国未列为独立国家）。
 */
export const SOVEREIGN_OF: Readonly<Record<string, string>> = {
  // 丹麦王国
  GL: 'DK', FO: 'DK',
  // 美国
  PR: 'US', GU: 'US', VI: 'US', AS: 'US', MP: 'US', UM: 'US',
  // 法国
  NC: 'FR', PF: 'FR', GF: 'FR', RE: 'FR', GP: 'FR', MQ: 'FR', YT: 'FR',
  BL: 'FR', MF: 'FR', PM: 'FR', WF: 'FR', TF: 'FR',
  // 荷兰王国
  AW: 'NL', CW: 'NL', SX: 'NL', BQ: 'NL',
  // 英国（含王室属地与海外领地）
  BM: 'GB', KY: 'GB', VG: 'GB', AI: 'GB', MS: 'GB', TC: 'GB', GI: 'GB',
  FK: 'GB', SH: 'GB', PN: 'GB', IO: 'GB', GS: 'GB', GG: 'GB', JE: 'GB', IM: 'GB',
  // 新西兰（联系邦）
  CK: 'NZ', NU: 'NZ', TK: 'NZ',
  // 芬兰 / 挪威 / 澳大利亚
  AX: 'FI', SJ: 'NO', CC: 'AU', CX: 'AU', NF: 'AU',
};

/**
 * 这块地**由谁代表**（ISO 代码层面）：港/澳/台 → `CN`，属地 → 主权国，其余原样。
 *
 * 与显示名分开是有原因的：结构化数据（JSON-LD 的 `addressCountry`）要的是代码，
 * 而「格陵兰」的代码 GL 在国际标准里确实存在——但它不是国家。页面上写
 * 丹麦（格陵兰）、结构化数据里也对齐成 DK，两处不一致才是真的错。
 */
export function sovereignCodeOf(code: string): string {
  if (code === '') return '';
  if (code in CHINA_REGIONS) return 'CN';
  return SOVEREIGN_OF[code] ?? code;
}
