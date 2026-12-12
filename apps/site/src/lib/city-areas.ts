/**
 * 球面「城市区域」数据：Natural Earth 建成区多边形，二进制打包。
 *
 * 为什么是矢量而不是贴图：4096 宽的等距圆柱纹理里，1 度经度只有 11 像素，
 * 一座 1000 km² 的城市只有 3×3 像素，经 GPU 采样后必然糊成一团光斑——
 * 用户三次反馈「只有黄雾、没有城市的区域划分」，根因就在这里。
 * 要让边界清晰，纹理得 32768 宽（128 MB），超出 WebGL 上限。
 *
 * 所以改成 canvas 2D 逐帧投影多边形：屏幕像素级清晰、缩放不糊，
 * 整份数据 2140 个多边形也只有 1.8 万个点（76 KB，gzip 62 KB）。
 *
 * 二进制格式见 `scripts/gen-city-areas.py`：
 *
 *     uint32  count
 *     uint16  nLevels
 *     uint16  levelStart[nLevels + 1]
 *     每个多边形：uint16 n, int16 x[n], int16 y[n]   （x=lng×100, y=lat×100）
 */
export interface CityAreaSet {
  /** 多边形总数 */
  readonly count: number;
  /** 每级（按 Natural Earth scalerank 分级）的起止索引，长度 = 级数 + 1 */
  readonly levelStart: Uint16Array;
  /** 每个多边形的点数 */
  readonly counts: Uint16Array;
  /** 扁平坐标：x0,y0,x1,y1…（已乘 100 的整数度） */
  readonly coords: Int16Array;
  /** 每个多边形在 coords 中的起始下标（单位：坐标个数，不是点） */
  readonly starts: Uint32Array;
}

export function parseCityAreas(buffer: ArrayBuffer): CityAreaSet {
  const dv = new DataView(buffer);
  let p = 0;
  const count = dv.getUint32(p, true);
  p += 4;
  const levels = dv.getUint16(p, true);
  p += 2;

  const levelStart = new Uint16Array(levels + 1);
  for (let i = 0; i <= levels; i += 1) {
    levelStart[i] = dv.getUint16(p, true);
    p += 2;
  }

  const counts = new Uint16Array(count);
  const starts = new Uint32Array(count);
  let read = p;
  let total = 0;
  for (let i = 0; i < count; i += 1) {
    const n = dv.getUint16(read, true);
    counts[i] = n;
    starts[i] = total;
    total += n * 2;
    read += 2 + n * 4;
  }

  const coords = new Int16Array(total);
  read = p;
  let w = 0;
  for (let i = 0; i < count; i += 1) {
    const n = counts[i]!;
    read += 2;
    for (let k = 0; k < n; k += 1) {
      coords[w] = dv.getInt16(read, true);
      coords[w + 1] = dv.getInt16(read + 2, true);
      w += 2;
      read += 4;
    }
  }

  return { count, levelStart, counts, coords, starts };
}

/**
 * 懒加载城市区域数据。失败返回 null —— 城市区域只是「更清楚的一层」，
 * 拿不到就不画，绝不能因此让整颗球起不来。
 */
export async function loadCityAreas(url: string): Promise<CityAreaSet | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return parseCityAreas(await res.arrayBuffer());
  } catch {
    return null;
  }
}
