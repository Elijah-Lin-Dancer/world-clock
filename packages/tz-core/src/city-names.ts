/**
 * 时区 → 展示城市名的临时字典。
 *
 * 为什么手写：`@vvo/tzdb` 整包解包 335,600 B（ADR 0003 决策 3 实测），
 * M1 只需要十几个城市的双语文案，为它提前引入全量表不划算。
 * **这是过渡方案**：M1.5 接入 tzdb 后本文件退化为覆盖层，只保留「Asia/Shanghai → 北京」
 * 这类刻意的产品选择（zone 名是上海，用户认的是北京）。
 *
 * 城市名不是时区数据，不受硬约束 3 限制——但**不许在这里写任何偏移量**。
 */

export interface CityLabel {
  readonly zh: string;
  readonly en: string;
}

export const CITY_LABELS: Readonly<Record<string, CityLabel>> = {
  'Asia/Shanghai': { zh: '北京', en: 'Beijing' },
  'Asia/Tokyo': { zh: '东京', en: 'Tokyo' },
  'Asia/Seoul': { zh: '首尔', en: 'Seoul' },
  'Asia/Singapore': { zh: '新加坡', en: 'Singapore' },
  'Asia/Hong_Kong': { zh: '香港', en: 'Hong Kong' },
  'Asia/Taipei': { zh: '台北', en: 'Taipei' },
  'Asia/Bangkok': { zh: '曼谷', en: 'Bangkok' },
  'Asia/Kolkata': { zh: '新德里', en: 'New Delhi' },
  'Asia/Kathmandu': { zh: '加德满都', en: 'Kathmandu' },
  'Asia/Dubai': { zh: '迪拜', en: 'Dubai' },
  'Europe/London': { zh: '伦敦', en: 'London' },
  'Europe/Paris': { zh: '巴黎', en: 'Paris' },
  'Europe/Berlin': { zh: '柏林', en: 'Berlin' },
  'Europe/Moscow': { zh: '莫斯科', en: 'Moscow' },
  'Europe/Dublin': { zh: '都柏林', en: 'Dublin' },
  'America/New_York': { zh: '纽约', en: 'New York' },
  'America/Chicago': { zh: '芝加哥', en: 'Chicago' },
  'America/Denver': { zh: '丹佛', en: 'Denver' },
  'America/Los_Angeles': { zh: '洛杉矶', en: 'Los Angeles' },
  'America/Sao_Paulo': { zh: '圣保罗', en: 'São Paulo' },
  'Australia/Sydney': { zh: '悉尼', en: 'Sydney' },
  'Australia/Perth': { zh: '珀斯', en: 'Perth' },
  'Australia/Lord_Howe': { zh: '豪勋爵岛', en: 'Lord Howe Island' },
  'Pacific/Auckland': { zh: '奥克兰', en: 'Auckland' },
  'Pacific/Kiritimati': { zh: '基里蒂马蒂', en: 'Kiritimati' },
  'Pacific/Pago_Pago': { zh: '帕果帕果', en: 'Pago Pago' },
  'Africa/Cairo': { zh: '开罗', en: 'Cairo' },
  'Africa/Casablanca': { zh: '卡萨布兰卡', en: 'Casablanca' },
  'Africa/Johannesburg': { zh: '约翰内斯堡', en: 'Johannesburg' },
};

/** 字典没收录时回退到 IANA 末段（`America/Argentina/Buenos_Aires` → `Buenos Aires`）。 */
export function fallbackCityName(zone: string): string {
  const tail = zone.split('/').pop() ?? zone;
  return tail.replace(/_/g, ' ');
}
