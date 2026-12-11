/**
 * Commons 的 `Artist` 字段常带 `<a href>`、`<ul><li>` 甚至整段 HTML
 * （多作者 + derivative work 会拼成一串列表）。署名行只要纯文本，
 * 标签全部抹掉、空白折叠成单空格。
 *
 * 不引入解析器：这里只处理「浏览器之外也要能算」的构建期字符串，
 * 目的不是安全（不渲染 HTML），而是别把尖括号印到页面上。
 */
export function plainText(s: string): string {
  return s
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
