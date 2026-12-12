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

interface Rect {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

function rectFor(item: LabelItem, place: 0 | 1 | 2 | 3, d: number): Rect {
  const { x, y, w, h } = item;
  switch (place) {
    case 0: // 右上：盒子左下角贴在点的右上方
      return { left: x + d, right: x + d + w, top: y - d - h, bottom: y - d };
    case 1: // 右下
      return { left: x + d, right: x + d + w, top: y + d, bottom: y + d + h };
    case 2: // 左上
      return { left: x - d - w, right: x - d, top: y - d - h, bottom: y - d };
    default: // 左下
      return { left: x - d - w, right: x - d, top: y + d, bottom: y + d + h };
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

    const candidates = placeOrder(item, cx, cy);
    const d = item.offset ?? offset;
    let bestPlace: 0 | 1 | 2 | 3 = candidates[0];
    let bestCost = Number.POSITIVE_INFINITY;
    let cleanPlace: 0 | 1 | 2 | 3 | null = null;

    for (const place of candidates) {
      const r = rectFor(item, place, d);
      const padded: Rect = {
        left: r.left - gap,
        top: r.top - gap,
        right: r.right + gap,
        bottom: r.bottom + gap,
      };

      let cost = outOfBoundsArea(r, width, height, margin);
      for (const other of placed) {
        cost += overlapArea(padded, other);
      }
      // 不得盖住其它城市点。只看可见的点：球背面的点本来就画不出来
      for (const other of items) {
        if (other.id === item.id || !other.visible) continue;
        if (rectPointDist2(r, other.x, other.y) < keepOut * keepOut) {
          cost += other.w * other.h; // 用一个标签面积的量级，让它比轻微出界更贵
        }
      }

      if (cost < bestCost) {
        bestCost = cost;
        bestPlace = place;
      }
      if (cost === 0 && cleanPlace === null) {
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

    // 没有无冲突的位置：已选城市挤着也要显示，普通城市退回悬停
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
