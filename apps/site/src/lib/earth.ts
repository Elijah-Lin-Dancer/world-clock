/**
 * 2D 正射地球的数学层（无 WebGL，无 DOM）。
 *
 * 与首页的 WebGL 地球（globe.ts）**同一套坐标约定与太阳真值**，只是渲染器换成
 * Canvas 2D 的点阵：把 earth-mask.png 采成经纬网格点，逐点做正射投影 + 光照，
 * 于是「没有 WebGL 的设备」也能看到一颗会转、有真实晨昏线、城市会脉冲的地球。
 *
 * 坐标（与 globe.ts / solar.ts 一致）：
 *   P(lat,lng) = (cos lat · sin lng, sin lat, cos lat · cos lng)
 *   相机在 +Z 看向 −Z；spin 绕 Y，pitch 绕 X。
 */
const DEG = Math.PI / 180;

export interface Vec3 { readonly x: number; readonly y: number; readonly z: number }

/** 地理点 → 世界向量。 */
export function geoVector(lat: number, lng: number): Vec3 {
  const la = lat * DEG;
  const lo = lng * DEG;
  return { x: Math.cos(la) * Math.sin(lo), y: Math.sin(la), z: Math.cos(la) * Math.cos(lo) };
}

/**
 * 绕 Y 轴旋转（把中心经度转到 +Z）。
 * 约定：spin = 经度角时，该经度的点投到球心正前方（x'=0, z'=1）。
 * 对 P(lon)=(sin lon,0,cos lon)，代入 angle=lon 得 x'=sin·cos−cos·sin=0。
 */
function rotY(v: Vec3, angle: number): Vec3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: v.x * c - v.z * s, y: v.y, z: v.x * s + v.z * c };
}

/** 绕 X 轴旋转（pitch，让北极倾向观察者）。 */
function rotX(v: Vec3, angle: number): Vec3 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return { x: v.x, y: v.y * c - v.z * s, z: v.y * s + v.z * c };
}

/** 视图空间向量（spin → pitch）。 */
export function toView(v: Vec3, spin: number, pitch: number): Vec3 {
  return rotX(rotY(v, spin), pitch);
}

export interface Projected {
  readonly sx: number;
  readonly sy: number;
  /** 该点是否朝向相机（z>0 才可见） */
  readonly visible: boolean;
  /** 视图空间的 z，用于明暗与深度排序 */
  readonly z: number;
}

/**
 * 正射投影到以 (0,0) 为心、半径 R 的圆。屏幕 y 向下，故取负。
 * spin/pitch 用弧度；R 为像素半径。
 */
export function project(v: Vec3, spin: number, pitch: number, R: number): Projected {
  const p = toView(v, spin, pitch);
  return { sx: p.x * R, sy: -p.y * R, visible: p.z > 0, z: p.z };
}

/** 光照强度：法线与太阳向量的点积，clamp 到 [0,1]。太阳向量在世界空间。 */
export function litFactor(normal: Vec3, sun: Vec3): number {
  const dot = normal.x * sun.x + normal.y * sun.y + normal.z * sun.z;
  return Math.max(0, Math.min(1, dot));
}

/**
 * 从 1-bit 等距圆柱掩码判断某经纬点是陆地。
 * mask 的 x 对应经度 [-180,180]，y 对应纬度 [90,-90]（北在上）。
 * alphaData 是 RGBA ImageData 的 alpha 数组（宽×高×4，第 4 位为透明度）。
 */
export function landAt(alphaData: Uint8ClampedArray, width: number, height: number, lat: number, lng: number): boolean {
  const x = Math.min(width - 1, Math.max(0, Math.floor(((lng + 180) / 360) * width)));
  const y = Math.min(height - 1, Math.max(0, Math.floor(((90 - lat) / 180) * height)));
  return alphaData[(y * width + x) * 4 + 3]! > 127;
}

export interface GlobeDot {
  readonly sx: number;
  readonly sy: number;
  /** 0=夜面 1=正午，用于着色 */
  readonly light: number;
  /** 视图深度，越大越靠前 */
  readonly z: number;
}

/**
 * 采样经纬网格 → 可见且为陆地的点，带光照。
 *
 * step 是采样步长（度）：2° 约 8100 个网格点，屏幕可见约一半、其中陆地约三成，
 * 实际绘制 ~1200 点，Canvas 2D 每帧填充毫无压力。
 */
export function sampleLandDots(args: {
  readonly alphaData: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
  readonly spin: number;
  readonly pitch: number;
  readonly sun: Vec3;
  readonly R: number;
  readonly step?: number;
}): GlobeDot[] {
  const { alphaData, width, height, spin, pitch, sun, R } = args;
  const step = args.step ?? 2;
  const dots: GlobeDot[] = [];
  for (let lat = -88; lat <= 88; lat += step) {
    for (let lng = -180; lng < 180; lng += step) {
      if (!landAt(alphaData, width, height, lat, lng)) continue;
      const v = geoVector(lat, lng);
      const pr = project(v, spin, pitch, R);
      if (!pr.visible) continue;
      dots.push({ sx: pr.sx, sy: pr.sy, light: litFactor(v, sun), z: pr.z });
    }
  }
  return dots;
}

/**
 * 城市点在球面上的投影与光照。
 * spin 让「中心经度」对准相机：某经度 lon 的城市要出现在正前方，spin = lon·DEG。
 */
export function cityDot(args: {
  readonly lat: number; readonly lng: number;
  readonly spin: number; readonly pitch: number; readonly sun: Vec3; readonly R: number;
}): Projected & { readonly light: number } {
  const v = geoVector(args.lat, args.lng);
  const pr = project(v, args.spin, args.pitch, args.R);
  return { ...pr, light: litFactor(v, args.sun) };
}

/** 太阳直射点对应的 spin（让太阳位于球心正前方）。 */
export function spinFacingSun(sun: Vec3): number {
  return Math.atan2(sun.x, sun.z);
}
