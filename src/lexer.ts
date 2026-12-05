// 字句解析器。ソース文字列をトークン列に変換する。
// PoC のサブセットで使わない記号も字句としては認識し、構文解析器で「未対応」として拒否する。

import { Diag } from "./diag.ts";
import { numberFromString, stringFromCharCodes } from "./sys.ts";

export type TokenKind = "num" | "str" | "ident" | "punct" | "eof";

export interface Token {
  kind: TokenKind;
  // ソース上の文字列(str の場合は引用符を含む)
  text: string;
  // str: 復号した文字列値、ident/punct: text と同じ
  value: string;
  // num: 数値
  num: number;
  pos: number;
  end: number;
  // 直前に改行があるかどうか(return などの直後の改行を検出するために使う)
  nlBefore: boolean;
}

// 長いものから順に照合する
const PUNCTS: string[] = [
  ">>>=",
  "...",
  "===",
  "!==",
  "**=",
  "<<=",
  ">>=",
  ">>>",
  "&&=",
  "||=",
  "??=",
  "=>",
  "==",
  "!=",
  "<=",
  ">=",
  "&&",
  "||",
  "??",
  "?.",
  "++",
  "--",
  "+=",
  "-=",
  "*=",
  "/=",
  "%=",
  "&=",
  "|=",
  "^=",
  "**",
  "<<",
  ">>",
  "{",
  "}",
  "(",
  ")",
  "[",
  "]",
  ";",
  ",",
  "<",
  ">",
  "+",
  "-",
  "*",
  "/",
  "%",
  "&",
  "|",
  "^",
  "!",
  "~",
  "?",
  ":",
  "=",
  ".",
  "@",
  "#",
];

function isDigit(c: number): boolean {
  return c >= 48 && c <= 57;
}

function isHexDigit(c: number): boolean {
  return isDigit(c) || (c >= 97 && c <= 102) || (c >= 65 && c <= 70);
}

function hexValue(c: number): number {
  if (isDigit(c)) return c - 48;
  if (c >= 97 && c <= 102) return c - 87;
  return c - 55;
}

function isIdentStart(c: number): boolean {
  return (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || c === 95 || c === 36;
}

function isIdentPart(c: number): boolean {
  return isIdentStart(c) || isDigit(c);
}

function isLineTerminator(c: number): boolean {
  return c === 10 || c === 13 || c === 0x2028 || c === 0x2029;
}

function isWhitespace(c: number): boolean {
  return c === 32 || c === 9 || c === 11 || c === 12 || c === 0xa0 || c === 0xfeff;
}

interface LexState {
  src: string;
  pos: number;
  diags: Diag[];
}

function fail(st: LexState, pos: number, message: string): void {
  st.diags.push({ pos: pos, message: message });
}

function peek(st: LexState, offset: number): number {
  const i = st.pos + offset;
  if (i >= st.src.length) return -1;
  return st.src.charCodeAt(i);
}

// 空白とコメントを読み飛ばす。改行を含んだ場合に true を返す。
function skipTrivia(st: LexState): boolean {
  let nl = false;
  while (st.pos < st.src.length) {
    const c = peek(st, 0);
    if (isWhitespace(c)) {
      st.pos += 1;
    } else if (isLineTerminator(c)) {
      nl = true;
      st.pos += 1;
    } else if (c === 47 && peek(st, 1) === 47) {
      while (st.pos < st.src.length && !isLineTerminator(peek(st, 0))) {
        st.pos += 1;
      }
    } else if (c === 47 && peek(st, 1) === 42) {
      const start = st.pos;
      st.pos += 2;
      let closed = false;
      while (st.pos < st.src.length) {
        const d = peek(st, 0);
        if (d === 42 && peek(st, 1) === 47) {
          st.pos += 2;
          closed = true;
          break;
        }
        if (isLineTerminator(d)) nl = true;
        st.pos += 1;
      }
      if (!closed) {
        fail(st, start, "閉じられていないコメントです");
        return nl;
      }
    } else {
      break;
    }
  }
  return nl;
}

// 区切り文字 _ を許す数字列を読み、_ を除いた文字列を返す。
function readDigits(st: LexState, pred: (c: number) => boolean): string {
  let out = "";
  let prevSep = true;
  while (st.pos < st.src.length) {
    const c = peek(st, 0);
    if (c === 95) {
      if (prevSep || !pred(peek(st, 1))) {
        fail(st, st.pos, "数値の区切り文字 _ の位置が不正です");
        return out;
      }
      prevSep = true;
      st.pos += 1;
    } else if (pred(c)) {
      out += st.src[st.pos];
      prevSep = false;
      st.pos += 1;
    } else {
      break;
    }
  }
  return out;
}

function readNumber(st: LexState): number {
  const start = st.pos;
  const errorsBefore = st.diags.length;
  const c0 = peek(st, 0);
  const c1 = peek(st, 1);
  let text = "";
  if (c0 === 48 && (c1 === 120 || c1 === 88 || c1 === 111 || c1 === 79 || c1 === 98 || c1 === 66)) {
    st.pos += 2;
    let digits = "";
    if (c1 === 120 || c1 === 88) {
      digits = readDigits(st, isHexDigit);
      text = "0x" + digits;
    } else if (c1 === 111 || c1 === 79) {
      digits = readDigits(st, (c) => c >= 48 && c <= 55);
      text = "0o" + digits;
    } else {
      digits = readDigits(st, (c) => c === 48 || c === 49);
      text = "0b" + digits;
    }
    if (digits.length === 0) {
      fail(st, start, "数値リテラルに数字がありません");
      return 0;
    }
  } else {
    if (c0 === 48 && isDigit(c1)) {
      fail(st, start, "0 で始まる数値リテラル(旧式の8進数)は strict mode では使えません");
      return 0;
    }
    text = readDigits(st, isDigit);
    if (peek(st, 0) === 46) {
      st.pos += 1;
      text += ".";
      if (isDigit(peek(st, 0))) {
        text += readDigits(st, isDigit);
      }
    }
    const e = peek(st, 0);
    if (e === 101 || e === 69) {
      st.pos += 1;
      text += "e";
      const s = peek(st, 0);
      if (s === 43 || s === 45) {
        text += st.src[st.pos];
        st.pos += 1;
      }
      if (!isDigit(peek(st, 0))) {
        fail(st, start, "指数部に数字がありません");
        return 0;
      }
      text += readDigits(st, isDigit);
    }
  }
  if (st.diags.length !== errorsBefore) return 0;
  const next = peek(st, 0);
  if (next === 110) {
    fail(st, start, "BigInt リテラルは未対応です");
    return 0;
  }
  if (isIdentPart(next)) {
    fail(st, start, "数値リテラルの直後に識別子は置けません");
    return 0;
  }
  return numberFromString(text);
}

function pushCodePoint(out: number[], cp: number): void {
  if (cp >= 0x10000) {
    const v = cp - 0x10000;
    out.push(0xd800 + Math.floor(v / 0x400));
    out.push(0xdc00 + (v % 0x400));
  } else {
    out.push(cp);
  }
}

function readHex(st: LexState, count: number): number {
  let v = 0;
  let i = 0;
  while (i < count) {
    const c = peek(st, 0);
    if (!isHexDigit(c)) return -1;
    v = v * 16 + hexValue(c);
    st.pos += 1;
    i += 1;
  }
  return v;
}

function readString(st: LexState): string {
  const start = st.pos;
  const quote = peek(st, 0);
  st.pos += 1;
  const out: number[] = [];
  while (true) {
    if (st.pos >= st.src.length) {
      fail(st, start, "閉じられていない文字列リテラルです");
      return "";
    }
    const c = peek(st, 0);
    if (c === quote) {
      st.pos += 1;
      break;
    }
    if (c === 10 || c === 13) {
      fail(st, start, "文字列リテラルの中に改行があります");
      return "";
    }
    if (c !== 92) {
      out.push(c);
      st.pos += 1;
      continue;
    }
    // エスケープシーケンス
    const escPos = st.pos;
    st.pos += 1;
    const e = peek(st, 0);
    st.pos += 1;
    if (e === 110) out.push(10);
    else if (e === 116) out.push(9);
    else if (e === 114) out.push(13);
    else if (e === 98) out.push(8);
    else if (e === 102) out.push(12);
    else if (e === 118) out.push(11);
    else if (e === 48 && !isDigit(peek(st, 0))) out.push(0);
    else if (e >= 48 && e <= 57) {
      fail(st, escPos, "8進数エスケープと \\8 \\9 は strict mode では使えません");
      return "";
    } else if (e === 120) {
      const v = readHex(st, 2);
      if (v < 0) {
        fail(st, escPos, "\\x エスケープが不正です");
        return "";
      }
      out.push(v);
    } else if (e === 117) {
      if (peek(st, 0) === 123) {
        st.pos += 1;
        let v = 0;
        let n = 0;
        while (isHexDigit(peek(st, 0))) {
          v = v * 16 + hexValue(peek(st, 0));
          st.pos += 1;
          n += 1;
          if (v > 0x10ffff) break;
        }
        if (n === 0 || v > 0x10ffff || peek(st, 0) !== 125) {
          fail(st, escPos, "\\u{...} エスケープが不正です");
          return "";
        }
        st.pos += 1;
        pushCodePoint(out, v);
      } else {
        const v = readHex(st, 4);
        if (v < 0) {
          fail(st, escPos, "\\u エスケープが不正です");
          return "";
        }
        out.push(v);
      }
    } else if (e === 13) {
      // 行継続(CRLF も1つの改行として扱う)
      if (peek(st, 0) === 10) st.pos += 1;
    } else if (e === 10 || e === 0x2028 || e === 0x2029) {
      // 行継続
    } else if (e < 0) {
      fail(st, start, "閉じられていない文字列リテラルです");
      return "";
    } else {
      out.push(e);
    }
  }
  return stringFromCharCodes(out);
}

export function tokenize(src: string, diags: Diag[]): Token[] {
  const st: LexState = { src: src, pos: 0, diags: diags };
  const toks: Token[] = [];
  const errorsBefore = diags.length;
  while (diags.length === errorsBefore) {
    const nl = skipTrivia(st);
    if (diags.length !== errorsBefore) break;
    const start = st.pos;
    if (st.pos >= src.length) {
      toks.push({ kind: "eof", text: "", value: "", num: 0, pos: start, end: start, nlBefore: nl });
      return toks;
    }
    const c = peek(st, 0);
    if (isDigit(c) || (c === 46 && isDigit(peek(st, 1)))) {
      const v = readNumber(st);
      const text = src.slice(start, st.pos);
      toks.push({ kind: "num", text: text, value: text, num: v, pos: start, end: st.pos, nlBefore: nl });
    } else if (c === 34 || c === 39) {
      const v = readString(st);
      const text = src.slice(start, st.pos);
      toks.push({ kind: "str", text: text, value: v, num: 0, pos: start, end: st.pos, nlBefore: nl });
    } else if (isIdentStart(c)) {
      while (isIdentPart(peek(st, 0))) st.pos += 1;
      if (peek(st, 0) === 92 || peek(st, 0) > 127) {
        fail(st, start, "ASCII 以外の文字やエスケープを含む識別子は未対応です");
        break;
      }
      const text = src.slice(start, st.pos);
      toks.push({ kind: "ident", text: text, value: text, num: 0, pos: start, end: st.pos, nlBefore: nl });
    } else if (c === 96) {
      fail(st, start, "テンプレートリテラルは未対応です");
    } else {
      let matched = "";
      for (const p of PUNCTS) {
        if (src.startsWith(p, st.pos)) {
          matched = p;
          break;
        }
      }
      // a?.5:1 の ?. は省略可能な連鎖ではない
      if (matched === "?." && isDigit(peek(st, 2))) matched = "?";
      if (matched.length === 0) {
        if (c > 127) fail(st, start, "ASCII 以外の文字は文字列とコメントの中でのみ使えます");
        else fail(st, start, "不正な文字です: " + src[start]);
        break;
      }
      st.pos += matched.length;
      toks.push({
        kind: "punct",
        text: matched,
        value: matched,
        num: 0,
        pos: start,
        end: st.pos,
        nlBefore: nl,
      });
    }
  }
  toks.push({ kind: "eof", text: "", value: "", num: 0, pos: st.pos, end: st.pos, nlBefore: false });
  return toks;
}
