/**
 * 场景指南里的「可计算场景表」—— 服务端渲染与客户端刷新**共用同一份计算**。
 *
 * 为什么必须共用：指南页要在服务端算一次写进 HTML（搜索引擎能读到答案），
 * 再用客户端脚本按读者打开页面那一刻重算（「今天」会变，构建时的答案会过期）。
 * 两边各写一遍算法，迟早会出现「爬虫看到 17:00，用户看到 16:00」——
 * 这正是 ADR 0003 决策 5 规则 4 要根除的那类漂移。
 *
 * 体积约束（ADR 0011 决策 2.3）：这个文件只从 **`@world-clock/tz-core/time`**（轻量入口）import。
 * 走重入口会把 309 城城市表（gzip 17.3 KB）拖进内容页的客户端脚本，
 * 而 #035 刚把那部分体积消掉，不能反弹。城市名由服务端算好后通过 `names` 传进来。
 */
import {
  findOverlap,
  formatGapCore,
  formatSlotCore,
  hhmm,
  nowInstant,
  offsetText,
  pad2,
  zonedAt,
  type Instant,
  type OverlapSlot,
  type WorkHours,
  type WorkSpan,
} from '@world-clock/tz-core/time';

/** 双方都醒着的时段（工作时段之外的退路）。 */
export const AWAKE_HOURS: WorkHours = { startMinute: 7 * 60, endMinute: 23 * 60 };

export interface OverlapTableQuery {
  /** 两个 IANA 时区。第一个是锚点——它的当日决定「讨论哪一天」。 */
  readonly zones: readonly [string, string];
  /** 与 `zones` 同序的展示名。服务端从城市表取，客户端从 DOM 读。 */
  readonly names: readonly [string, string];
  readonly work: WorkHours;
  readonly locale: 'zh' | 'en';
  readonly now: Instant;
}

export interface OverlapTableModel {
  /** 锚点城市的当地日期（'YYYY-MM-DD'），「今天」= 这一天。 */
  readonly date: string;
  /** 两地当前时间（'HH:MM'）与 UTC 偏移。 */
  readonly clocks: readonly { readonly name: string; readonly time: string; readonly offset: string }[];
  /** 两地时差（分钟，正数表示锚点更早）。 */
  readonly diffMinutes: number;
  /** 当日重叠工作窗口的可读文本，每行一个。没有重叠时为空。 */
  readonly windows: readonly string[];
  /** 无重叠时的说明（多行，已含日期、星期、城市名）。有重叠时为空。 */
  readonly gap: readonly string[];
}

/** 'YYYY-MM-DD'，锚点城市的当地日期。 */
function anchorDate(zone: string, now: Instant): string {
  const local = zonedAt(zone, now).local;
  return `${local.year}-${pad2(local.month)}-${pad2(local.day)}`;
}

/** 某地某天的工作时段（墙钟）。只用来解释「错开了多少」，不参与计算。 */
function workSpans(zone: string, date: string, work: WorkHours): WorkSpan {
  const parts = date.split('-');
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  return {
    zone,
    start: {
      year,
      month,
      day,
      hour: Math.floor(work.startMinute / 60),
      minute: work.startMinute % 60,
    },
    end: {
      year,
      month,
      day,
      hour: Math.floor(work.endMinute / 60),
      minute: work.endMinute % 60,
    },
  };
}

/**
 * 算出场景表的全部内容。
 *
 * 输出的每一行文本都由 `tz-core` 生成（`formatSlotCore` / `formatGapCore`）——
 * 组件不许自己拼时间字符串（ADR 0003 决策 5 规则 4）。
 */
export function overlapTableModel(query: OverlapTableQuery): OverlapTableModel {
  const { zones, names, work, locale, now } = query;
  const [anchorZone, otherZone] = zones;
  const date = anchorDate(anchorZone, now);

  const nameOf = (zone: string): string => {
    const index = zones.indexOf(zone);
    return index >= 0 && names[index] ? names[index]! : zone;
  };

  const clocks = zones.map((zone, index) => {
    const at = zonedAt(zone, now);
    return {
      name: names[index] ?? zone,
      time: hhmm(at.local),
      offset: offsetText(at.utcOffsetMinutes),
    };
  });

  const anchorOffset = zonedAt(anchorZone, now).utcOffsetMinutes;
  const otherOffset = zonedAt(otherZone, now).utcOffsetMinutes;

  const slots = findOverlap({ zones, date, anchorZone, work });

  if (slots.length > 0) {
    return {
      date,
      clocks,
      diffMinutes: otherOffset - anchorOffset,
      windows: slots.map((slot) => formatSlotCore(slot, { locale, style: 'paste' }, nameOf)),
      gap: [],
    };
  }

  /**
   * 没有重叠时给「双方都醒着」的退路，而不是一句否定。
   *
   * 找的是**接下来三天**里的窗口：今天剩下的时间可能已经过去，
   * 而用户要的是「什么时候能约」，不是「今天的日程」。
   */
  const awake: OverlapSlot[] = [];
  for (let offset = 0; offset <= 2; offset += 1) {
    const candidate = shiftDate(date, offset);
    const found = findOverlap({ zones, date: candidate, anchorZone, work: AWAKE_HOURS }).filter(
      (slot) => slot.end > now,
    );
    if (found.length > 0) {
      awake.push(...found);
      break;
    }
  }

  const gapText = formatGapCore(
    {
      spans: zones.map((zone) => workSpans(zone, date, work)),
      awake,
      options: { locale },
    },
    nameOf,
  );

  return {
    date,
    clocks,
    diffMinutes: otherOffset - anchorOffset,
    windows: [],
    gap: gapText.split('\n'),
  };
}

/** 日期加天数。用 UTC 解析纯日期，不引入任何时区。 */
function shiftDate(date: string, days: number): string {
  const parts = date.split('-');
  const ms = Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])) + days * 86_400_000;
  const shifted = new Date(ms);
  return `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`;
}

/** 默认「现在」：唯一允许读当前时间的地方（ADR 0003 决策 4）。 */
export function currentInstant(): Instant {
  return nowInstant();
}
