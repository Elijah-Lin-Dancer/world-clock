/**
 * 护照进度轨的挂载逻辑 —— 城市页页脚与 `/cities` 索引页顶部共用一份。
 *
 * 为什么不写在各自的 `<script>` 里：两处的「读存档 → 算徽章 → 点亮圆章 → 填数字」
 * 完全一样，复制一遍就是两份将来会漂移的实现。这里只做编排，
 * 真正重的依赖（全量城市库、成就计算）都在**确认有印章之后**才懒加载：
 *
 *   1. 没印章 → 立刻返回，一条字节都不多下；
 *   2. 有印章 → 再拉计算层；失败就保持隐藏，绝不显示半截数字。
 *
 * 这个文件必须保持「薄」：它会被打进入口 chunk，静态依赖只有类型。
 */
import type { CityPassportStrip } from './city-passport';

export interface PassportRailOptions {
  /** 进度轨根节点（`[data-role="passport-rail"]`） */
  readonly root: HTMLElement;
  /** 全站城市总数，用于算「全部城市」那枚与进度条比例 */
  readonly total: number;
  /** 只带进度轨要用的几条文案（`{n}` / `{earned}` / `{total}` 占位） */
  readonly messages: Readonly<Record<string, string>>;
  /**
   * 可选的「城市 → 大洲」查表。
   *
   * 索引页把它交给 DOM（每颗 chip 自带 `data-continent`），这样进度条
   * 不必等 10 KB 的全量城市库；没给的时候才自己去拉库。
   */
  readonly continentOf?: (slug: string) => string | undefined;
}

/** `{name}` 占位替换；缺变量时原样保留，便于肉眼发现漏配的键。 */
function fill(template: string, vars: Readonly<Record<string, string | number>>): string {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in vars ? String(vars[name]) : whole,
  );
}

function paint(
  root: HTMLElement,
  strip: CityPassportStrip,
  messages: Readonly<Record<string, string>>,
  total: number,
): void {
  for (const mark of root.querySelectorAll<HTMLElement>('[data-role="passport-badges"] .passport-rail-badge')) {
    const kind = mark.dataset.kind;
    const target = Number(mark.dataset.target ?? '0');
    if (strip.badges.some((badge) => badge.kind === kind && badge.target === target && badge.earned)) {
      mark.dataset.earned = '1';
    }
  }

  const cities =
    strip.cities === 1
      ? fill(messages['citypage.passportCity'] ?? '', { n: 1 })
      : fill(messages['citypage.passportCities'] ?? '', { n: strip.cities });
  const milestones = fill(messages['citypage.passportMilestones'] ?? '', {
    earned: strip.earned,
    total: strip.badgeCount,
  });

  // 页脚变体：一行说完「几座城 · 几枚徽章」
  const count = root.querySelector<HTMLElement>('[data-role="passport-count"]');
  if (count) count.textContent = `${cities} · ${milestones}`;

  // 卡片变体：大数字 + 分母 + 徽章数，分开摆放
  const stamped = root.querySelector<HTMLElement>('[data-role="passport-stamped"]');
  if (stamped) stamped.textContent = String(strip.cities);
  const milestoneSlot = root.querySelector<HTMLElement>('[data-role="passport-milestones"]');
  if (milestoneSlot) milestoneSlot.textContent = milestones;

  const meter = root.querySelector<HTMLElement>('[data-role="passport-fill"]');
  if (meter && total > 0) {
    const pct = (strip.cities / total) * 100;
    meter.style.width = `${Math.min(100, Math.max(0, pct)).toFixed(2)}%`;
  }

  root.hidden = false;
}

export async function mountPassportRail(options: PassportRailOptions): Promise<void> {
  const { root, total, messages } = options;
  if (total <= 0) return;

  try {
    const { readInStorage } = await import('./game-storage');
    const slugs = readInStorage()?.unlocked ?? [];
    // 零印章：整条不出现。空进度对第一次来的人只是噪音。
    if (slugs.length === 0) return;

    const { cityPassportStrip } = await import('./city-passport');

    let continentOf = options.continentOf;
    if (!continentOf) {
      const [{ cityMetaBySlug }, { zoneById }] = await Promise.all([
        import('@world-clock/tz-core/all-cities'),
        import('@world-clock/tz-core/time'),
      ]);
      continentOf = (slug) => {
        const meta = cityMetaBySlug(slug);
        return meta ? zoneById(meta.zone)?.continentCode : undefined;
      };
    }

    const strip = cityPassportStrip(total, slugs, continentOf);
    if (!strip) return;
    paint(root, strip, messages, total);
  } catch {
    // 隐私模式、旧存档、懒加载失败：保持隐藏。缺一条进度，好过报一个错数字。
  }
}