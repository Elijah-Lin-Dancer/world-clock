/**
 * 时间区间与重叠的**可读文本**核心。
 *
 * 为什么单独成文件：这些函数只依赖 `clock.ts` 与 `range-text.ts`，
 * **完全不依赖城市表**。于是轻量入口 `./time` 也能导出它们 ——
 * 场景指南页要在客户端算出「北京 16:00–17:00 对应伦敦 09:00–10:00」，
 * 如果这条路径必须经过 `cities.ts`（309 城、gzip 17.3 KB），
 * 内容页就会平白多背 17 KB（#035 刚把这部分体积消掉，不能反弹）。
 *
 * **取名靠注入，不靠城市表**：`formatSlot` / `formatGap` 需要把 zone 显示成城市名，
 * 而城市名在 `cities.ts` 里（重入口才有）。所以核心只接受一个 `nameOf` 函数，
 * 由调用方决定怎么取名：
 * - 主入口 `index.ts` 注入「查城市表」的实现（首页、历史行为不变）
 * - 轻量入口的调用方注入「用页面已有的名字」的实现（指南页，零额外体积）
 *
 * 一条纪律（沿用 ADR 0003 决策 5 规则 4）：**给人看的时刻文本只在 tz-core 生成**。
 * 页面与组件不许自己拼时间字符串，否则「首页写 17:00、指南写 16:00」这类漂移
 * 在架构上就会变得可能。
 */
import { firstInstantOf, resolveLocal, zonedAt } from './clock';
import { dateText, durationText, hhmm, offsetText, timeRangeOnAxis, weekdayText } from './range-text';
import type { OverlapSlot, WorkSpan } from './types';

/**
 * zone → 展示名的取名函数。
 *
 * `index` 是该 zone 在本次渲染顺序里的位置（`slot.locals` / `spans` 的下标）。
 * 只给 zone 不够：同 zone 不同城（上海 vs 北京）时，调用方手里的名字是按槽位排的，
 * 必须靠下标区分；不需要下标的调用方写 `(zone) => ...` 仍然兼容。
 */
export type ZoneNamer = (zone: string, index: number) => string;

export interface SlotTextOptions {
  readonly locale: 'zh' | 'en';
  readonly style: 'paste' | 'short' | 'full';
}

/**
 * 把重叠区间渲染成可直接粘贴的文本（ADR 0003 决策 6，**格式已冻结**）。
 *
 * 三条不可动的规则：
 * 1. 必须含完整日期 + 星期 + 每地起止时间 + 城市名 + 重叠时长
 * 2. **禁止输出裸时间**——那是 M1 的反例，接口层直接堵死
 * 3. 日期取 `slot.locals[0]` 所在时区的当地日期，调用方应把 anchorZone 放在第一位
 *
 * 各时区的结束时刻由 `zonedAt(zone, slot.end)` 重新计算，而不是「开始 + 时长」：
 * 跨越夏令时跳变时后者会差一小时。
 */
export function formatSlotCore(
  slot: OverlapSlot,
  options: SlotTextOptions,
  nameOf: ZoneNamer,
): string {
  const anchor = slot.locals[0];
  if (!anchor) {
    throw new RangeError('slot has no locals');
  }

  const { locale, style } = options;

  if (style === 'short') {
    return hhmm(anchor.local);
  }

  // 中文用全角括号，末尾不留空格；英文括号后需要空格再接时间。
  const head =
    locale === 'zh'
      ? `${dateText(anchor.local)}（${weekdayText(anchor.local, locale)}）`
      : `${dateText(anchor.local)} (${weekdayText(anchor.local, locale)}) `;

  const segments = slot.locals.map((item, index) => {
    const endLocal = zonedAt(item.zone, slot.end).local;
    return `${timeRangeOnAxis(item.local, endLocal, anchor.local, locale)} ${nameOf(item.zone, index)}`;
  });

  if (style === 'full') {
    const detailed = slot.locals.map((item, index) => {
      const at = zonedAt(item.zone, slot.start);
      const offset = offsetText(at.utcOffsetMinutes);
      const dst = at.isDST ? (locale === 'zh' ? '，夏令时' : ', DST') : '';
      return locale === 'zh'
        ? `${segments[index]}（${offset}${dst}）`
        : `${segments[index]} (${offset}${dst})`;
    });
    // 中文段落以全角「）」结尾，再接「 / 」会多出半个空格，所以只用「/ 」
    const separator = locale === 'zh' ? '/ ' : ' / ';
    const tail =
      locale === 'zh'
        ? `（重叠 ${durationText(slot.minutes, locale)}）`
        : ` (${durationText(slot.minutes, locale)} overlap)`;
    return `${head}${detailed.join(separator)}${tail}`;
  }

  const tail =
    locale === 'zh'
      ? `（重叠 ${durationText(slot.minutes, locale)}）`
      : ` (${durationText(slot.minutes, locale)} overlap)`;

  return `${head}${segments.join(' / ')}${tail}`;
}

export interface GapTextOptions {
  readonly locale: 'zh' | 'en';
}

export interface GapTextArgs {
  readonly spans: readonly WorkSpan[];
  readonly awake: readonly OverlapSlot[];
  readonly options: GapTextOptions;
}

/**
 * 工作时段完全不重叠时的可复制文本。
 *
 * 为什么不能只说「没有重叠」：用户来这里是要**把会定下来**的，一句否定等于把他退回原点。
 * 所以这段文本必须自带三样东西，缺一样他就得自己算：
 *   1. 为什么没有（两地各自的上班时段，让他一眼看出错开多少）
 *   2. 退一步的可行窗口（双方都醒着的时间——这往往真的能开会）
 *   3. 能直接贴进聊天框的完整上下文（日期、星期、城市名；裸时间一律不出现）
 *
 * `awake` 传空数组时不会编一个假时段，只说明这几天没有共同清醒窗口。
 * （数学上任意两个时区差 ≤26h，而 7:00–23:00 两边各有 16h，交集必然非空；
 *  真出现 null 说明调用方给的不是两个时区，宁可如实说也不假装。）
 */
export function formatGapCore(args: GapTextArgs, nameOf: ZoneNamer): string {
  const first = args.spans[0];
  if (!first) throw new RangeError('formatGap requires at least 1 span');

  const { locale } = args.options;
  const anchorZone = first.zone;
  const anchorName = nameOf(anchorZone, 0);

  const head =
    locale === 'zh'
      ? `${dateText(first.start)}（${weekdayText(first.start, locale)}）工作时段不重叠`
      : `${dateText(first.start)} (${weekdayText(first.start, locale)}) no overlapping work hours`;

  /**
   * 全部换到锚点城市的时间轴上。
   *
   * 这一段是整个函数存在的理由：如果照抄各城的本地墙钟，
   * 北京与圣保罗都会写成「09:00–18:00」，看起来毫无差别；
   * 换成「按北京的时间」，圣保罗就是 20:00–次日 03:00——错开多少一眼可见。
   */
  const onAnchorAxis = args.spans.map((span, index) => {
    const start = firstInstantOf(resolveLocal(span.zone, span.start));
    const end = firstInstantOf(resolveLocal(span.zone, span.end));
    return {
      zone: span.zone,
      index,
      start: zonedAt(anchorZone, start).local,
      end: zonedAt(anchorZone, end).local,
    };
  });

  const workLine = onAnchorAxis
    .map(
      (span) =>
        `${timeRangeOnAxis(span.start, span.end, first.start, locale)} ${nameOf(span.zone, span.index)}`,
    )
    .join(' / ');

  const lines = [
    head,
    locale === 'zh' ? `按${anchorName}的时间：${workLine}` : `In ${anchorName} time: ${workLine}`,
  ];

  /**
   * 跨 18 小时的两个地方，清醒窗口常常有**两段**——北京早上对应对方傍晚，
   * 北京晚上对应对方早上。只报一段等于替用户做了选择，而他可能只方便其中一个。
   */
  const awakeLine = (slot: OverlapSlot): string => {
    const parts = slot.locals
      .map((item, index) => {
        const endLocal = zonedAt(item.zone, slot.end).local;
        return `${timeRangeOnAxis(item.local, endLocal, first.start, locale)} ${nameOf(item.zone, index)}`;
      })
      .join(locale === 'zh' ? '，' : ', ');
    const tail =
      locale === 'zh'
        ? `（${durationText(slot.minutes, locale)}）`
        : ` (${durationText(slot.minutes, locale)})`;
    return `${parts}${tail}`;
  };

  const awake = args.awake;
  if (awake.length === 1) {
    lines.push(
      locale === 'zh' ? `两边都醒着：${awakeLine(awake[0]!)}` : `Both awake: ${awakeLine(awake[0]!)}`,
    );
  } else if (awake.length > 1) {
    lines.push(locale === 'zh' ? '两边都醒着（任选其一）：' : 'Both awake (pick one):');
    for (const slot of awake) lines.push(`  ${awakeLine(slot)}`);
  } else {
    lines.push(
      locale === 'zh' ? '三天内没有双方都醒着的时段' : 'No window when both sides are awake in three days',
    );
  }

  return lines.join('\n');
}
