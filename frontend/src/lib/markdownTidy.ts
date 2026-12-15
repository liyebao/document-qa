/**
 * 中文 Markdown 的常见"伪语法"修正。
 *
 * CommonMark 对强调符有边界要求：闭合标记左右两侧的字符类型决定它能不能闭合。
 * 中文习惯写成 `**结论：**后面直接接正文`，闭合符前面是标点、后面是汉字，
 * 解析器不认，结果就是页面上真的显示两个星号。这里把这类不成立的标记直接去掉，
 * 保留文字；同时给缺空格的标题和列表补一个空格，让它们恢复成结构。
 */

const EMPHASIS = /\*\*([^*\n]+?)\*\*/g;

const WHITESPACE = /\s/;
// CommonMark 说的「标点」是 Unicode P 类字符，中文的：。，、；！？（）都算。
const PUNCTUATION = /\p{P}/u;

function isSpace(char: string): boolean {
  return char === "" || WHITESPACE.test(char);
}

function isPunctuation(char: string): boolean {
  return char !== "" && PUNCTUATION.test(char);
}

/**
 * 判断一对 `**` 能否真的渲染成加粗。
 *
 * 实测 CommonMark（micromark）的行为：
 * - `**第一条**规定了` 能渲染 —— 闭合符紧邻汉字是允许的；
 * - `**在干什么：**给后面` 不能渲染 —— 闭合符前面是标点、后面是汉字；
 * - `中文**重点**内容` 能渲染 —— `**` 允许词内强调。
 *
 * 所以只需要检查紧贴标记的那两个字符：一侧是标点时才要求另一侧是空白或标点。
 */
function canEmphasize(openPrev: string, inner: string, closeNext: string): boolean {
  const openNext = inner[0] ?? "";
  const closePrev = inner[inner.length - 1] ?? "";
  const openOk =
    !isSpace(openNext) &&
    (!isPunctuation(openNext) || isSpace(openPrev) || isPunctuation(openPrev));
  const closeOk =
    !isSpace(closePrev) &&
    (!isPunctuation(closePrev) || isSpace(closeNext) || isPunctuation(closeNext));
  return openOk && closeOk;
}

function tidyEmphasis(text: string): string {
  return text.replace(EMPHASIS, (match, inner: string, offset: number, whole: string) => {
    const before = offset === 0 ? "" : whole[offset - 1];
    const afterIndex = offset + match.length;
    const after = afterIndex >= whole.length ? "" : whole[afterIndex];
    // 渲染不出来的标记只是噪音，去掉它反而更接近作者想表达的排版。
    return canEmphasize(before, inner, after) ? match : inner;
  });
}

// 代码中的下标、缩进、选项和注释必须保留原样，包括尚未闭合的流式代码块。
const CODE =
  /^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[ \t]*$|(?![\s\S]))|(?<!`)(`+)(?!`)[^\n]*?(?<!`)\2(?!`)/gm;

export function transformProse(
  text: string,
  transform: (value: string) => string,
): string {
  const blocks: string[] = [];
  const prose = text
    .split("\0")
    .join("")
    .replace(CODE, (code) => {
      blocks.push(code);
      return "\0" + (blocks.length - 1) + "\0";
    });
  return transform(prose)
    .split("\0")
    .map((part, i) => (i % 2 ? blocks[Number(part)] : part))
    .join("");
}

export function tidyMarkdown(text: string): string {
  return transformProse(text, tidyProse);
}

function tidyProse(text: string): string {
  let output = tidyEmphasis(text);
  // `#标题` / `-列表` 缺空格时不会被识别成标题和列表。
  output = output.replace(/^(#{1,6})(?=[^\s#])/gm, "$1 ");
  output = output.replace(/^( *)([-+])(?=[^\s\d+-])/gm, "$1$2 ");
  output = output.replace(/^( *)\*(?=[^*\s])(?![^*\n]+\*)/gm, "$1* ");
  return output;
}
