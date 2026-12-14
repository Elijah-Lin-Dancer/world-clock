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
import type { BadgeProgressView } from './achievement-progress';
import type { CityPassportStrip } from './city-passport';
import type { AchievementView } from './achievements';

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

type LabelKey = (badge: AchievementView, total: number) => string;
type ProgressOf = (badge: AchievementView, progress: { cities: number; continents: number }) => BadgeProgressView;

function paint(
  root: HTMLElement,
  strip: CityPassportStrip,
  messages: Readonly<Record<string, string>>,
  total: number,
  labelKey: LabelKey,
  progressOf: ProgressOf,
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

  const detail = root.querySelector<HTMLElement>('[data-role="passport-detail"]');
  if (detail) wireBadgeDetail(root, detail, strip, messages, total, labelKey, progressOf);

  root.hidden = false;
}

/** 徽章名称：与护照页共用 `achievementLabelKey`，叫法不会两处不一致。 */
function badgeLabel(
  badge: AchievementView,
  messages: Readonly<Record<string, string>>,
  total: number,
  labelKey: LabelKey,
): string {
  return fill(messages[labelKey(badge, total)] ?? String(badge.target), { n: total });
}

/** 去掉大小写与标点，只留下可比对的词。 */
function words(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^\p{L}\p{N} ]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 徽章说明行的一句话：名称 · 描述 · 进度。
 *
 * 描述里会重复名称（「五大洲 / 横跨五大洲。」），同一行说两遍只是噪音，
 * 所以描述已经包含名称时直接省掉；英文、中文都按同一规则处理。
 */
export function composeBadgeDetail(label: string, desc: string, state: string): string {
  const whole = words(label);
  const kindOfRepeats = !desc || (whole.length > 0 && words(desc).includes(whole));
  return [label, kindOfRepeats ? '' : desc, state].filter(Boolean).join(' · ');
}

/** 徽章进度：城市数或大洲数，写成「12 / 50」。 */
function progressText(badge: AchievementView, strip: CityPassportStrip, progressOf: ProgressOf): string {
  const { current, target } = progressOf(badge, strip);
  return `${current} / ${target}`;
}

/**
 * 徽章说明行：默认是「下一枚追什么」，指到哪枚就说哪枚。
 *
 * 为什么不是浮层 tooltip：8 枚圆章在 320px 上排满一行，浮层一定会被屏幕边缘裁掉；
 * 而触屏根本没有 hover。做成同一行文字，位置固定、不遮任何东西，
 * 桌面 hover / 键盘 focus / 手机点按三种操作都能用，代码也少一半。
 */
function wireBadgeDetail(
  root: HTMLElement,
  detail: HTMLElement,
  strip: CityPassportStrip,
  messages: Readonly<Record<string, string>>,
  total: number,
  labelKey: LabelKey,
  progressOf: ProgressOf,
): void {
  const buttons = root.querySelectorAll<HTMLElement>('[data-role="passport-badges"] .passport-rail-badge');
  const detailKey = detail.id;

  const nextText = (): string => {
    if (!strip.next) return messages['passport.railDone'] ?? '';
    return fill(messages['passport.railNext'] ?? '{label}', {
      label: badgeLabel(strip.next.badge, messages, total, labelKey),
      gap: strip.next.gap,
    });
  };

  const show = (badge: AchievementView, button: HTMLElement): void => {
    const desc = messages[`${labelKey(badge, total)}Desc`] ?? '';
    const state = badge.earned
      ? `${progressText(badge, strip, progressOf)} · ${messages['passport.railEarned'] ?? ''}`.trim()
      : progressText(badge, strip, progressOf);
    detail.textContent = composeBadgeDetail(badgeLabel(badge, messages, total, labelKey), desc, state);
    for (const other of buttons) other.removeAttribute('data-active');
    button.dataset.active = '1';
  };

  /** 把「下一枚」那圈淡淡的薄荷环挪到对应徽章上，说明行和圆章才对得上 */
  const markNext = (): void => {
    const next = strip.next?.badge;
    for (const button of buttons) {
      const isNext =
        Boolean(next) &&
        button.dataset.kind === next!.kind &&
        Number(button.dataset.target ?? '0') === next!.target;
      if (isNext) button.dataset.next = '1';
      else button.removeAttribute('data-next');
    }
  };

  const reset = (): void => {
    detail.textContent = nextText();
    for (const other of buttons) other.removeAttribute('data-active');
    markNext();
  };

  let pinned: HTMLElement | null = null;

  for (const button of buttons) {
    const badge = strip.badges.find(
      (entry) => entry.kind === button.dataset.kind && entry.target === Number(button.dataset.target ?? '0'),
    );
    if (!badge) continue;
    button.setAttribute('aria-describedby', detailKey);

    button.addEventListener('pointerenter', () => {
      // 触摸屏也会派发 pointerenter：这里不拦，点按会立刻被 click 的钉住逻辑接管
      show(badge, button);
    });
    button.addEventListener('pointerleave', () => {
      if (pinned !== button) reset();
    });
    button.addEventListener('focus', () => show(badge, button));
    button.addEventListener('blur', () => {
      if (pinned !== button) reset();
    });
    button.addEventListener('click', () => {
      // 再点同一枚 = 收起，回到「下一枚」
      if (pinned === button) {
        pinned = null;
        reset();
        return;
      }
      pinned = button;
      show(badge, button);
    });
  }

  // 点空白处 / Esc：把钉住的说明放回去，避免它一直停在某枚徽章上
  document.addEventListener('click', (event) => {
    if (pinned && !root.contains(event.target as Node)) {
      pinned = null;
      reset();
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && pinned) {
      pinned = null;
      reset();
    }
  });

  reset();
}

export async function mountPassportRail(options: PassportRailOptions): Promise<void> {
  const { root, total, messages } = options;
  if (total <= 0) return;

  try {
    const { readInStorage } = await import('./game-storage');
    const slugs = readInStorage()?.unlocked ?? [];
    // 零印章：整条不出现。空进度对第一次来的人只是噪音。
    if (slugs.length === 0) return;

    const { achievementLabelKey, badgeProgress, cityPassportStrip } = await import('./city-passport');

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
    paint(root, strip, messages, total, achievementLabelKey, badgeProgress);
  } catch {
    // 隐私模式、旧存档、懒加载失败：保持隐藏。缺一条进度，好过报一个错数字。
  }
}
