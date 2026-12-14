/**
 * 从任何页面分享「此刻的护照卡」。
 *
 * 分享卡是重模块（Canvas 绘制 + 字体排版），只在用户真的点分享时才加载；
 * 首页与城市时钟都通过 `import('../lib/share-passport')` 走这里，避免把
 * 画布代码塞进首屏闭包。
 */
import { achievementSnapshot } from './achievement-progress';
import { readInStorage, todayKey } from './game-storage';
import {
  passportShareFileName,
  renderPassportShareCard,
  saveShareCard,
  type ShareCardLang,
} from './share-card';

export interface ShareCurrentPassportOptions {
  readonly lang: ShareCardLang;
  readonly total: number;
  readonly continentOf: (slug: string) => string | undefined;
  /** 卡片底部署名；传护照页地址，不把当前页的查询串印上去 */
  readonly url: string;
  /** 系统分享面板标题 */
  readonly title: string;
}

/** 本地预览时也用 canonical 的域名，别把 127.0.0.1 印进分享卡。 */
export function passportShareUrl(base: string): string {
  const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href;
  const origin = canonical ? new URL(canonical).origin : window.location.origin;
  return new URL(`${base}/play/passport/`, origin).href;
}

export async function shareCurrentPassport(options: ShareCurrentPassportOptions): Promise<void> {
  const state = readInStorage();
  const slugs = state?.unlocked ?? [];
  const snapshot = achievementSnapshot(options.total, slugs, options.continentOf);
  const date = todayKey();
  const blob = await renderPassportShareCard({
    lang: options.lang,
    date,
    stamped: snapshot.progress.cities,
    total: options.total,
    continents: snapshot.progress.continents,
    badges: snapshot.badges,
    url: options.url,
  });
  await saveShareCard(blob, passportShareFileName(date), options.title);
}
