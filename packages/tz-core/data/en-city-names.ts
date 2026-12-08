/**
 * 城市英文展示名覆盖表 —— **人工资产，需 review**。
 *
 * 为什么需要：`city-timezones` 的数据源（GeoNames 早期转储）把变音符号全剥了，
 * 于是产物里是 `Sao Paulo` / `Bogota` / `Zurich` / `Reykjavik`。
 * 英文语境下这些写法"能读"，但贴在会议邀请里显得不专业 —— `São Paulo` 才是这座城市的名字。
 *
 * 覆盖原则：**只改展示，不改检索**。检索侧走 `fold()` 去重音，两种写法都能搜到，
 * 所以这里写不写重音都影响不到搜索结果，只影响上屏与粘贴文本。
 *
 * 只收有把握的。拿不准音标的城市宁可留 ASCII —— 写错一个字母比重音缺失更难被发现。
 */
export const EN_CITY_NAMES: Readonly<Record<string, string>> = {
  'America/Sao_Paulo': 'São Paulo',
  'America/Bogota': 'Bogotá',
  'America/Asuncion': 'Asunción',
  'America/Cancun': 'Cancún',
  'America/Mexico_City': 'Mexico City',
  'Europe/Chisinau': 'Chișinău',
  'Europe/Zurich': 'Zürich',
  'Europe/Malmo': 'Malmö',
  'Atlantic/Reykjavik': 'Reykjavík',
  'Africa/Sao_Tome': 'São Tomé',
  'Pacific/Tongatapu': "Nuku'alofa",
  'America/St_Johns': "St. John's",
  'Asia/Yekaterinburg': 'Yekaterinburg',
  'Europe/Kyiv': 'Kyiv',
};
