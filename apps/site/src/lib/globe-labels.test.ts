import { describe, expect, it } from 'vitest';
import { layoutLabels, placeOrder, type LabelItem } from './globe-labels';

/**
 * 命中区按钮是 18×18、以锚点为中心（left/top 各 −9px），盒子的偏移是相对
 * **按钮边缘**算的，不是相对锚点。差这 9px，「保证不出界」就是空话。
 */
const BUTTON_HALF = 9;

/** 生产口径的普通城市偏移（与 globe.ts 的 LABEL_OFFSET_PLAIN 一致） */
const PLAIN_OFFSET = 32;

const item = (over: Partial<LabelItem> & { id: string }): LabelItem => ({
  x: 100,
  y: 100,
  w: 80,
  h: 24,
  visible: true,
  priority: 0,
  mandatory: false,
  offset: PLAIN_OFFSET,
  ...over,
});

const W = 465;
const H = 465;

/**
 * 把布局结果还原成屏幕矩形，用来验证不变量。
 *
 * 必须与 lib/globe-labels.ts 的 rectFor 严格一致。
 */
function rectOf(i: LabelItem, place: 0 | 1 | 2 | 3, d = PLAIN_OFFSET) {
  const { x, y, w, h } = i;
  const near = d - BUTTON_HALF;
  switch (place) {
    case 0:
      return { left: x + near, right: x + near + w, top: y - near - h, bottom: y - near };
    case 1:
      return { left: x + near, right: x + near + w, top: y + near, bottom: y + near + h };
    case 2:
      return { left: x - near - w, right: x - near, top: y - near - h, bottom: y - near };
    default:
      return { left: x - near - w, right: x - near, top: y + near, bottom: y + near + h };
  }
}

function overlaps(a: { left: number; right: number; top: number; bottom: number }, b: typeof a, gap = 0): boolean {
  return (
    a.left - gap < b.right &&
    b.left - gap < a.right &&
    a.top - gap < b.bottom &&
    b.top - gap < a.bottom
  );
}

/** 可复现的伪随机数（mulberry32），不依赖运行环境 */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('placeOrder：先朝球外，再朝上', () => {
  it('右上区域的点首选右上，左下区域的点首选左下', () => {
    expect(placeOrder(item({ id: 'a', x: 300, y: 100 }), 232, 232)[0]).toBe(0);
    expect(placeOrder(item({ id: 'a', x: 100, y: 300 }), 232, 232)[0]).toBe(3);
    expect(placeOrder(item({ id: 'a', x: 100, y: 100 }), 232, 232)[0]).toBe(2);
    expect(placeOrder(item({ id: 'a', x: 300, y: 300 }), 232, 232)[0]).toBe(1);
  });

  it('每个点都会把四个位置都试一遍，且不重复', () => {
    for (const [x, y] of [[10, 10], [450, 10], [10, 450], [450, 450], [232, 232]]) {
      const order = placeOrder(item({ id: 'a', x, y }), 232, 232);
      expect([...order].sort()).toEqual([0, 1, 2, 3]);
    }
  });
});

describe('layoutLabels', () => {
  it('两个相距很远的城市都常显，且位置符合朝外规则', () => {
    const beijing = item({ id: 'bj', x: 300, y: 180, priority: 100, mandatory: true });
    const london = item({ id: 'ldn', x: 120, y: 150, priority: 100, mandatory: true });
    const out = layoutLabels([beijing, london], W, H);
    expect(out.get('bj')).toEqual({ place: 0, shown: true });
    expect(out.get('ldn')).toEqual({ place: 2, shown: true });
  });

  it('两个点重叠时，低优先级的换到另一侧，而不是消失或叠上去', () => {
    const a = item({ id: 'a', x: 232, y: 200, priority: 10, mandatory: true });
    const b = item({ id: 'b', x: 232, y: 200, priority: 1 });
    const out = layoutLabels([a, b], W, H);
    expect(out.get('a')?.shown).toBe(true);
    expect(out.get('b')?.shown).toBe(true);
    expect(out.get('b')?.place).not.toBe(out.get('a')?.place);
  });

  it('球背面的城市不占位：place = -1，且不挡住别人', () => {
    const back = item({ id: 'back', x: 232, y: 232, visible: false, priority: 99, mandatory: true });
    const front = item({ id: 'front', x: 232, y: 232, priority: 1 });
    const out = layoutLabels([back, front], W, H);
    expect(out.get('back')).toEqual({ place: -1, shown: false });
    expect(out.get('front')?.shown).toBe(true);
  });

  it('球缘的城市把标签朝内放，不超出 stage', () => {
    const edge = item({ id: 'edge', x: 440, y: 232, priority: 1 });
    const out = layoutLabels([edge], W, H);
    expect(out.get('edge')?.shown).toBe(true);
    const r = rectOf(edge, out.get('edge')!.place as 0 | 1 | 2 | 3);
    expect(r.right).toBeLessThanOrEqual(W - 2);
    expect(r.left).toBeGreaterThanOrEqual(2);
    // 点在右缘，标签必须放到左边
    expect(out.get('edge')!.place === 2 || out.get('edge')!.place === 3).toBe(true);
  });

  it('已选城市挤不下也要显示（M5-5 信息不丢）；普通城市退回悬停', () => {
    // 8 个点堆在同一个位置：只有 4 个位置
    const items: LabelItem[] = [
      item({ id: 'm0', x: 200, y: 200, priority: 100, mandatory: true }),
      item({ id: 'm1', x: 202, y: 201, priority: 100, mandatory: true }),
      ...Array.from({ length: 6 }, (_, i) => item({ id: `n${i}`, x: 201 + i, y: 200 + i, priority: 1 })),
    ];
    const out = layoutLabels(items, W, H);
    expect(out.get('m0')).toEqual(expect.objectContaining({ shown: true }));
    expect(out.get('m1')).toEqual(expect.objectContaining({ shown: true }));
    // 非强制的里至少有放不下的，但它们并没有被丢弃：仍带回退位置供悬停
    const hidden = [...out.entries()].filter(([, p]) => !p.shown);
    expect(hidden.length).toBeGreaterThan(0);
    for (const [, p] of hidden) expect(p.place).toBeGreaterThanOrEqual(0);
  });

  it('标签不盖住旁边的城市点（keepOut）', () => {
    const a = item({ id: 'a', x: 232, y: 200, priority: 10 });
    const b = item({ id: 'b', x: 250, y: 185, priority: 5 });
    const out = layoutLabels([a, b], W, H);
    const ra = rectOf(a, out.get('a')!.place as 0 | 1 | 2 | 3);
    // a 的标签不能压在 b 的点上
    const dx = Math.max(ra.left - b.x, 0, b.x - ra.right);
    const dy = Math.max(ra.top - b.y, 0, b.y - ra.bottom);
    expect(Math.hypot(dx, dy)).toBeGreaterThanOrEqual(10);
  });

  it('每项自带的 offset 真的进碰撞检测（已选城市拉远标签，连线才有长度）', () => {
    /* 同一个 b 点，a 的偏移不同 → b 拿到的位置不同：
     * a 拉远到 44 时，a 的盒子退到更外侧，b 的右上位置空出来，就地展开；
     * a 贴得近（12）时，a 的盒子正压在 b 的右上位置，b 只能退到左上。 */
    const b = item({ id: 'b', x: 260, y: 180, priority: 1 });
    const far = item({ id: 'a', x: 300, y: 200, priority: 100, mandatory: true, offset: 44 });
    const near = item({ id: 'a', x: 300, y: 200, priority: 100, mandatory: true, offset: 12 });

    expect(layoutLabels([far, b], W, H).get('b')).toEqual({ place: 2, shown: true });
    expect(layoutLabels([near, b], W, H).get('b')).toEqual({ place: 0, shown: true });
  });

  it('同一输入结果稳定；输入顺序打乱，结果（按 id）不变', () => {
    const rand = rng(7);
    const items: LabelItem[] = Array.from({ length: 16 }, (_, i) =>
      item({
        id: `c${i}`,
        x: 60 + rand() * 345,
        y: 60 + rand() * 345,
        priority: i < 2 ? 100 : 16 - i,
        mandatory: i < 2,
      }),
    );
    const first = layoutLabels(items, W, H);
    const again = layoutLabels(items, W, H);
    const shuffled = layoutLabels([...items].reverse(), W, H);
    expect([...again.entries()]).toEqual([...first.entries()]);
    for (const [id, p] of first) expect(shuffled.get(id)).toEqual(p);
  });

  /*
   * 回归：布局器算的矩形必须和 CSS 实际渲染的矩形**逐像素一致**。
   *
   * 命中区按钮是 18×18、以锚点为中心（left/top 各 −9px），而盒子的偏移
   * （`left: var(--label-off)`）是相对**按钮边缘**算的。之前布局器当成
   * 相对锚点算，差了 9px —— 于是「保证不出界」成了空话：移动端 390px
   * 宽的舞台上，屏幕右缘的标签真的被裁掉一截。
   *
   * 这条测试把「屏幕右缘的点」钉死：标签必须整体落在舞台内。
   */
  it('屏幕右缘的城市：标签整体落在舞台内（9px 错位回归）', () => {
    const edge = item({ id: 'edge', x: W - 14, y: 232, priority: 1 });
    const out = layoutLabels([edge], W, H);
    expect(out.get('edge')?.shown).toBe(true);
    const r = rectOf(edge, out.get('edge')!.place as 0 | 1 | 2 | 3);
    expect(r.right).toBeLessThanOrEqual(W - 1.999);
    expect(r.left).toBeGreaterThanOrEqual(1.999);
    // 点在右缘 → 标签只能往左放
    expect(out.get('edge')!.place === 2 || out.get('edge')!.place === 3).toBe(true);
  });

  it('随机 400 组：凡常显的标签互不重叠、不出界；已选城市全部常显', () => {
    const rand = rng(2026);
    for (let round = 0; round < 400; round += 1) {
      const count = 12 + Math.floor(rand() * 5);
      // 聚簇分布：一半点挤在一个随机小区域里，专门制造冲突
      const cx = 80 + rand() * 305;
      const cy = 80 + rand() * 305;
      const items: LabelItem[] = Array.from({ length: count }, (_, i) => {
        const clustered = i >= 2 && rand() < 0.6;
        return item({
          id: `c${i}`,
          x: clustered ? cx + (rand() - 0.5) * 50 : 30 + rand() * 405,
          y: clustered ? cy + (rand() - 0.5) * 50 : 30 + rand() * 405,
          w: 56 + rand() * 50,
          h: 20 + rand() * 8,
          visible: rand() < 0.75,
          priority: i < 2 ? 100 : count - i,
          mandatory: i < 2,
        });
      });
      const out = layoutLabels(items, W, H);

      const shown = items
        .filter((i) => out.get(i.id)?.shown)
        .map((i) => ({ item: i, place: out.get(i.id)!.place as 0 | 1 | 2 | 3, mandatory: i.mandatory }));

      for (const i of items.filter((it) => it.mandatory && it.visible)) {
        expect(out.get(i.id)?.shown, `round ${round}: 已选城市 ${i.id} 丢失`).toBe(true);
      }

      // 非强制标签一旦常显，必须是干净的：不出界、不与任何常显标签重叠
      for (const s of shown.filter((x) => !x.mandatory)) {
        const r = rectOf(s.item, s.place);
        expect(r.left, `round ${round} ${s.item.id} 左出界`).toBeGreaterThanOrEqual(1.999);
        expect(r.right, `round ${round} ${s.item.id} 右出界`).toBeLessThanOrEqual(W - 1.999);
        expect(r.top, `round ${round} ${s.item.id} 上出界`).toBeGreaterThanOrEqual(1.999);
        expect(r.bottom, `round ${round} ${s.item.id} 下出界`).toBeLessThanOrEqual(H - 1.999);
        for (const o of shown) {
          if (o.item.id === s.item.id) continue;
          expect(
            overlaps(r, rectOf(o.item, o.place), 3.999),
            `round ${round}: ${s.item.id} 与 ${o.item.id} 重叠`,
          ).toBe(false);
        }
        for (const p of items) {
          if (p.id === s.item.id || !p.visible) continue;
          const dx = Math.max(r.left - p.x, 0, p.x - r.right);
          const dy = Math.max(r.top - p.y, 0, p.y - r.bottom);
          expect(
            dx * dx + dy * dy >= 99.9,
            `round ${round}: ${s.item.id} 的标签盖住了 ${p.id} 的点`,
          ).toBe(true);
        }
      }
    }
  });
});

describe('hero 文案避让', () => {
  const hero = { left: 150, top: 40, right: 450, bottom: 160 };

  it('普通城市不压标题区；点落在文案里就退回悬停', () => {
    const london = item({ id: 'london', x: 300, y: 100 });
    expect(layoutLabels([london], W, H).get('london')?.shown).toBe(true);

    const out = layoutLabels([london], W, H, { avoid: [hero] });
    expect(out.get('london')?.shown).toBe(false);
    expect(out.get('london')?.place).toBe(-1);
  });

  it('城市点落在标题区时，普通城市不显示，避免引线穿过标题', () => {
    const london = item({ id: 'london', x: 300, y: 100 });
    const out = layoutLabels([london], W, H, {
      avoid: [{ left: 280, top: 80, right: 340, bottom: 120 }],
    });
    expect(out.get('london')?.shown).toBe(false);
  });

  it('已选城市点落在标题区时也不画球面标签，信息由底部城市卡承载', () => {
    const pinned = item({ id: 'pinned', x: 300, y: 100, mandatory: true, priority: 100 });
    const out = layoutLabels([pinned], W, H, { avoid: [hero] });
    expect(out.get('pinned')?.shown).toBe(false);
  });
});

describe('标签预算（远景不把球压住）', () => {
  const many = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      item({
        id: `c${i}`,
        x: 40 + ((i * 37) % 380),
        y: 40 + ((i * 53) % 380),
        priority: 100 - i,
        mandatory: i < 4,
      }),
    );

  it('预算为 3 时，只有 3 个标签常显，其余仍能拿到位置（悬停可展开）', () => {
    const items = many(12);
    const out = layoutLabels(items, W, H, { maxShown: 3 });
    const shown = [...out.values()].filter((r) => r.shown).length;
    expect(shown).toBe(3);
    // 超出预算的不能没有 place —— 悬停展开时要有地方放
    for (const it of items) {
      const r = out.get(it.id)!;
      expect(r.place, `${it.id} 没有位置`).toBeGreaterThanOrEqual(0);
    }
  });

  it('预算优先给高优先级的（已选城市先占）', () => {
    const items = many(12);
    const out = layoutLabels(items, W, H, { maxShown: 3 });
    const shownIds = items.filter((it) => out.get(it.id)?.shown).map((it) => it.id);
    expect(shownIds).toEqual(['c0', 'c1', 'c2']);
  });

  it('不传预算时行为不变（全部能放就都常显）', () => {
    const items = many(12);
    const out = layoutLabels(items, W, H);
    const shown = [...out.values()].filter((r) => r.shown).length;
    expect(shown).toBeGreaterThan(3);
  });
});
