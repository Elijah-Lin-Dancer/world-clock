/**
 * 地球标签布局器（纯函数，无 DOM）。
 *
 * 地球上同时有 16 个城市点，欧洲四个首都彼此只隔几十像素。标签全常显会叠成
 * 一团，全不显示又违背 M5-1「悬停/轻触显示当地时间」。这里采用地图软件的
 * 通用做法：**按优先级贪心占位，放得下就常显，放不下退回悬停显示**。
 *
 * 约束有三类，每条都对应一个看得见的毛病：
 * 1. 出界：标签被 stage 裁掉半截
 * 2. 重叠：两个标签盖在一起，谁的时间都读不出来
 * 3. 遮挡点：标签盖住了旁边城市点，用户找不到那个城市在哪
 *
 * `ACCEPTANCE.md` M5-5 要求「信息不丢」，所以已选城市是 mandatory：
 * 四个位置全都冲突时仍然显示，取代价最小的那个，宁可挤一下也不消失。
 */

export interface LabelItem {
  readonly id: string;
  /** 城市点的屏幕坐标（CSS px，相对 stage 左上角） */
  readonly x: number;
  readonly y: number;
  /** 标签盒子的尺寸（CSS px） */
  readonly w: number;
  readonly h: number;
  /** 城市点是否朝向相机。球背面的城市不占位、不显示 */
  readonly visible: boolean;
  /** 越大越先占位。已选城市应远高于普通城市 */
  readonly priority: number;
  /** true = 四个位置都冲突时仍强制显示（代价最小者） */
  readonly mandatory: boolean;
  /**
   * 这个点自己的偏移（px），覆盖 `LayoutOptions.offset`。
   *
   * 为什么要 per-item：标签紧贴城市点时（18px），连线只有十几个像素，
   * 用户根本看不出「这是连到那个点上的」——被连续三轮反馈成「连线没实现」。
   * 已选城市的标签拉远到 44px，连线就有明显一段；普通城市留 24px，
   * 不至于全球 16 个标签各自甩出长线糊成一团。
   */
  readonly offset?: number;
}

/** 0 右上 / 1 右下 / 2 左上 / 3 左下 / -1 不显示（城市在球背面） */
export type LabelPlace = -1 | 0 | 1 | 2 | 3;

export interface LabelPlacement {
  /**
   * 盒子相对点的位置。未常显的可见城市也会拿到一个「代价最低」的位置，
   * 悬停展开时就落在那里，而不是固定右上。
   */
  readonly place: LabelPlace;
  /** 是否常显。false = 只留点，悬停/聚焦时才展开标签 */
  readonly shown: boolean;
}

export interface LayoutOptions {
  /** 盒子之间的最小间距（px） */
  readonly gap?: number;
  /** 盒子不得盖住其它城市点的半径（px） */
  readonly keepOut?: number;
  /** 盒子与 stage 边缘的最小距离（px） */
  readonly margin?: number;
  /** 点到盒子的偏移（px） */
  readonly offset?: number;
  /**
   * 必须避开的屏幕矩形（相对 stage 左上角）。
   *
   * 首页的标题与副标题压在球面上，标签如果落在文字区，会出现
   * 「时间标签贴着标题、引线穿过字」的读法。这里把 hero 文案区
   * 当作硬避让区：普通城市放不下就退回悬停，已选城市才允许挤。
   */
  readonly avoid?: readonly {
    readonly left: number;
    readonly top: number;
    readonly right: number;
    readonly bottom: number;
  }[];
  /**
   * 最多同时常显几个标签。
   *
   * 为什么需要它：避让只能防住「标签互相压」，防不住「标签把球压住」。
   * 球缩到 330px 时，6 个标签（每个约 110×26）铺在球面上，用户看到的
   * 是一堆悬浮的卡片而不是一颗球——和地图软件的做法正好相反：
   * **缩小看全局时不标城市，放大才逐步加细节。**
   *
   * 优先级高的先占（`priority` 降序），所以已选城市天然留在预算里。
   * 超出预算的标签仍然会算出一个位置（悬停展开时落在那里），只是不常显。
   */
  readonly maxShown?: number;
}

/**
 * 盒子近点距离的基准（px）。
 *
 * 桌面按钮 18×18（`left:-9px`），盒子相对按钮边缘偏移 `d`，所以近点距离是 d−9。
 * 触屏把命中区扩到 44×44 时，CSS 用 `--label-box-shift: 13px` 把盒子同步外移，
 * 近点距离仍是 d−9；布局器只需要这套逻辑几何，不必跟着命中区尺寸分叉。
 */
const BOX_NEAR_BASE = 9;

interface Rect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/**
 * 标签盒在屏幕上的矩形，**与 CSS 渲染结果严格一致**。
 *
 * 锚点在 (x, y)，命中区按钮占 [x−9, x+9] × [y−9, y+9]，
 * 盒子相对按钮边缘偏移 d：
 *   place 0 右上：left = d,   bottom = d   → 盒子在按钮的右上方
 *   place 1 右下：left = d,   top = d
 *   place 2 左上：right = d,  bottom = d
 *   place 3 左下：right = d,  top = d
 * 于是四个位置的盒子矩形分别是：
 */
function rectFor(item: LabelItem, place: 0 | 1 | 2 | 3, d: number): Rect {
  const { x, y, w, h } = item;
  const near = d - BOX_NEAR_BASE; // 盒子靠近锚点那一侧的距离（d=9 时正好贴着点）
  switch (place) {
    case 0: // 右上：盒子左下角贴在按钮的右上
      return { left: x + near, right: x + near + w, top: y - near - h, bottom: y - near };
    case 1: // 右下
      return { left: x + near, right: x + near + w, top: y + near, bottom: y + near + h };
    case 2: // 左上
      return { left: x - near - w, right: x - near, top: y - near - h, bottom: y - near };
    default: // 左下
      return { left: x - near - w, right: x - near, top: y + near, bottom: y + near + h };
  }
}

function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}

/** 矩形到点的最短距离的平方 */
function rectPointDist2(r: Rect, px: number, py: number): number {
  const dx = Math.max(r.left - px, 0, px - r.right);
  const dy = Math.max(r.top - py, 0, py - r.bottom);
  return dx * dx + dy * dy;
}

/** 盒子伸出 stage 的面积 */
function outOfBoundsArea(r: Rect, width: number, height: number, margin: number): number {
  const outLeft = Math.max(0, margin - r.left);
  const outRight = Math.max(0, r.right - (width - margin));
  const outTop = Math.max(0, margin - r.top);
  const outBottom = Math.max(0, r.bottom - (height - margin));
  return outLeft * (r.bottom - r.top) + outRight * (r.bottom - r.top) + outTop * (r.right - r.left) + outBottom * (r.right - r.left);
}

/**
 * 位置候选顺序：**先朝球外，再朝上**。
 *
 * 球缘的点把标签朝外放，不会盖住球心的大陆；朝上放在地图上是惯例
 * （读图时视线从上往下扫）。四个位置最多试四次，不会有性能问题。
 */
export function placeOrder(item: LabelItem, cx: number, cy: number): readonly (0 | 1 | 2 | 3)[] {
  const right = item.x >= cx;
  const up = item.y < cy;
  if (right && up) return [0, 2, 1, 3];
  if (right && !up) return [1, 3, 0, 2];
  if (!right && up) return [2, 3, 0, 1];
  return [3, 2, 1, 0];
}

export function layoutLabels(
  items: readonly LabelItem[],
  width: number,
  height: number,
  options: LayoutOptions = {},
): Map<string, LabelPlacement> {
  const gap = options.gap ?? 4;
  const margin = options.margin ?? 2;
  const offset = options.offset ?? 9;
  const keepOut = options.keepOut ?? 10;
  const maxShown = options.maxShown ?? Number.POSITIVE_INFINITY;
  const avoidRects = options.avoid ?? [];

  const out = new Map<string, LabelPlacement>();
  const placed: Rect[] = [];

  // 稳定排序：优先级降序 → y 升序 → x 升序 → id。同一帧同一输入必然同一输出，
  // 否则标签会在两个位置间来回跳
  const order = [...items].sort(
    (a, b) =>
      b.priority - a.priority ||
      a.y - b.y ||
      a.x - b.x ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );

  const cx = width / 2;
  const cy = height / 2;
  let shownCount = 0;

  for (const item of order) {
    if (!item.visible || item.w <= 0 || item.h <= 0) {
      out.set(item.id, { place: -1, shown: false });
      continue;
    }

    /*
     * 城市点本身落在 hero 文案里时，标签盒即使挪到文字外，引线仍会从标题上
     * 穿过去。这里对普通城市和已选城市一视同仁地不画球面标签：已选城市的
     * 时间信息由底部城市卡承载，不会丢；球面标签让位给标题。
     */
    const pointInAvoid = avoidRects.some(
      (r) => item.x >= r.left && item.x <= r.right && item.y >= r.top && item.y <= r.bottom,
    );
    if (pointInAvoid) {
      out.set(item.id, { place: -1, shown: false });
      continue;
    }

    const candidates = placeOrder(item, cx, cy);
    const d = item.offset ?? offset;
    let bestPlace: 0 | 1 | 2 | 3 = candidates[0];
    let bestCost = Number.POSITIVE_INFINITY;
    let cleanPlace: 0 | 1 | 2 | 3 | null = null;
    /*
     * 「不出界」的候选单独记一份最优。
     *
     * 为什么不能只靠代价函数：出界面积与「盖住城市点」的代价是同一个量级，
     * 而一个 108px 宽的标签出界 40px 的面积（≈1066）比盖住一个点的
     * 代价（108×26 = 2808）**更小** —— 于是代价函数会主动选一个出界的位置。
     * 但这两种坏的严重程度完全不同：
     *   - 盖住城市点：标签和点挤在一起，用户还能看出那是哪个城市；
     *   - 出界：标签被裁掉半截，那几个字用户根本读不出来。
     * 所以「不出界」是硬约束，不参与比价。
     */
    let inBoundsPlace: 0 | 1 | 2 | 3 | null = null;
    let inBoundsCost = Number.POSITIVE_INFINITY;

    for (const place of candidates) {
      const r = rectFor(item, place, d);
      const padded: Rect = {
        left: r.left - gap,
        top: r.top - gap,
        right: r.right + gap,
        bottom: r.bottom + gap,
      };

      const oob = outOfBoundsArea(r, width, height, margin);
      // 冲突代价：与已占标签重叠 + 盖住别的城市点（与出界分开算，见下）
      let clash = 0;
      for (const other of placed) {
        clash += overlapArea(padded, other);
      }
      // hero 文案区是硬避让：标签压到标题上，读起来像标题的一部分
      let blocked = 0;
      for (const avoid of avoidRects) {
        blocked += overlapArea(padded, avoid);
      }
      // 不得盖住其它城市点。只看可见的点：球背面的点本来就画不出来
      for (const other of items) {
        if (other.id === item.id || !other.visible) continue;
        if (rectPointDist2(r, other.x, other.y) < keepOut * keepOut) {
          clash += other.w * other.h; // 用一个标签面积的量级，让它比轻微出界更贵
        }
      }

      const cost = clash + blocked * 10 + oob;
      if (cost < bestCost) {
        bestCost = cost;
        bestPlace = place;
      }
      if (oob === 0 && blocked === 0 && clash < inBoundsCost) {
        inBoundsCost = clash;
        inBoundsPlace = place;
      }
      if (oob === 0 && blocked === 0 && clash === 0 && cleanPlace === null) {
        cleanPlace = place;
      }
    }

    /*
     * 预算用尽：不再抢位置，但仍要给出 place（悬停展开时落在那里）。
     * 已经占好的 `placed` 不动——它记的是「屏幕上真的有字的地方」，
     * 供后续标签避让用。
     */
    if (shownCount >= maxShown) {
      out.set(item.id, { place: bestPlace, shown: false });
      continue;
    }

    if (cleanPlace !== null) {
      placed.push(rectFor(item, cleanPlace, d));
      out.set(item.id, { place: cleanPlace, shown: true });
      shownCount += 1;
      continue;
    }

    /*
     * 没有完全干净的位置，但**有不冲突且不出界的位置**。
     *
     * 已选城市用它：信息不丢（ACCEPTANCE M5-5），而且至少不被裁掉半截。
     * 普通城市不用它——普通城市随时可以悬停展开，硬挤只会让两串字叠在一起。
     */
    if (inBoundsPlace !== null) {
      if (item.mandatory) {
        placed.push(rectFor(item, inBoundsPlace, d));
        out.set(item.id, { place: inBoundsPlace, shown: true });
        shownCount += 1;
      } else {
        out.set(item.id, { place: inBoundsPlace, shown: false });
      }
      continue;
    }

    // 四个位置都出界：已选城市挤着也要显示（信息不丢），普通城市退回悬停
    if (item.mandatory) {
      placed.push(rectFor(item, bestPlace, d));
      out.set(item.id, { place: bestPlace, shown: true });
      shownCount += 1;
    } else {
      out.set(item.id, { place: bestPlace, shown: false });
    }
  }

  return out;
}
