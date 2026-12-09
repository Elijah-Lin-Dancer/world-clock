/**
 * 地球自转角的纯计算。
 *
 * 单独成文件只为一件事：`globe.ts` 依赖 canvas 与 WebGL 上下文，
 * 在 Node 里 import 就会炸，于是里面所有数学都没法测。把这段挪出来，
 * 「对跖两城不许乱转」这种判据才钉得住。
 */

const DEG = Math.PI / 180;

/**
 * 一组经度的「共同可见」自转角（屏幕正中该放哪条经线）。
 *
 * 用环形平均而不是算术平均，是为了跨日界线也对：北京 116° 与洛杉矶 −118°
 * 的短弧走太平洋，算术平均会得到 −1°（大西洋，两城都在背面）。
 *
 * **近似对跖时返回 null**：两城差 180° 时合成向量长度趋近 0，
 * `atan2` 的结果完全由浮点噪声决定——同样的输入在两次调用里能给出相反的转向，
 * 表现是地球「随机」甩一下。这时没有正确答案（对跖点不可能同屏），
 * 交回调用方退化为「对齐第一座城」：至少用户刚点的那座在正面，
 * 而背面那座本来就不会画标签。
 *
 * 阈值 0.15 对应夹角约 162.6°：再近就还能看见两座的边缘，再远就该放弃。
 */
export function circularMeanLng(lngs: readonly number[]): number | null {
  if (lngs.length === 0) return null;

  let x = 0;
  let y = 0;
  for (const lng of lngs) {
    x += Math.cos(lng * DEG);
    y += Math.sin(lng * DEG);
  }

  // |Σ| / n 就是平均向量的长度，单点时恒为 1
  if (Math.hypot(x, y) / lngs.length < 0.15) return null;

  return (Math.atan2(y, x) * 180) / Math.PI;
}

/** 一组城市的自转目标角：能同屏就取共同中点，否则对齐第一座。 */
export function focusSpinLng(points: readonly { readonly lng: number }[]): number | null {
  const first = points[0];
  if (!first) return null;
  return circularMeanLng(points.map((p) => p.lng)) ?? first.lng;
}
