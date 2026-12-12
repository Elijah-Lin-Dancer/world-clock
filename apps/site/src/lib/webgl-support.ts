/**
 * WebGL 可用性探测。
 *
 * 「有 WebGL」不等于「能跑 3D」：SwiftShader / llvmpipe 这类软件光栅器会
 * 正常返回上下文，但每帧要几十到上百毫秒。真机落到软件渲染时，地球只会
 * 拖垮首屏，因此把这两件事分开报告，让调用方保留静态球降级。
 */
export interface WebGLSupport {
  readonly available: boolean;
  readonly software: boolean;
}

export function webGLSupport(): WebGLSupport {
  try {
    const canvas = document.createElement('canvas');
    const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as
      | WebGLRenderingContext
      | WebGL2RenderingContext
      | null;
    if (!gl) return { available: false, software: false };

    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return {
      available: true,
      software: /swiftshader|llvmpipe|software|basic render/i.test(renderer),
    };
  } catch {
    return { available: false, software: false };
  }
}
