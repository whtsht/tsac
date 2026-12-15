import { Diag } from "./diag.ts";
import { numberFromString, stringFromCharCodes } from "./sys.ts";

// A template literal is lexed as TypeScript's scanner does: a "template" token is a whole template without
// substitutions, or the part that starts at '`' or at the '}' of a substitution and ends at '`' or '${'. Its
// text is the source of the part and its value the string it denotes.
// A "regex" token is a regular expression literal: its text is the whole literal, '/body/flags', and its value
// is the body.
type TokenKind = "num" | "str" | "template" | "regex" | "ident" | "punct" | "eof";

export interface Token {
  kind: TokenKind;
  text: string;
  value: string;
  num: number;
  pos: number;
  nlBefore: boolean;
  marked: boolean;
}

export const INTRINSIC_MARK = "// @zelk-intrinsic";

// Whether a template token ends with '${' rather than '`'.
export function opensSubstitution(t: Token): boolean {
  return t.text.charAt(t.text.length - 1) === "{";
}

export function tokenKey(t: Token): string {
  return t.kind + " " + (t.kind === "str" ? t.value : t.text);
}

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

// The keywords after which a '/' starts a regular expression, because an expression follows them.
const BEFORE_EXPRESSION: string[] = [
  "return",
  "typeof",
  "instanceof",
  "in",
  "of",
  "new",
  "delete",
  "void",
  "throw",
  "case",
  "do",
  "else",
  "yield",
  "await",
];

// The keywords whose parenthesized head is followed by a statement.
const STATEMENT_HEAD: string[] = ["if", "while", "for", "with"];

// The keywords after which a '{' opens a block, not an object literal.
const BEFORE_BLOCK: string[] = ["else", "try", "finally", "do"];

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
  marked: boolean;
}

function fail(st: LexState, pos: number, message: string): void {
  st.diags.push({ pos: pos, message: message });
}

function peek(st: LexState, offset: number): number {
  const i = st.pos + offset;
  if (i >= st.src.length) return -1;
  return st.src.charCodeAt(i);
}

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
      const start = st.pos;
      while (st.pos < st.src.length && !isLineTerminator(peek(st, 0))) {
        st.pos += 1;
      }
      if (st.src.slice(start, st.pos) === INTRINSIC_MARK) st.marked = true;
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
        fail(st, start, "unterminated comment");
        return nl;
      }
    } else {
      break;
    }
  }
  return nl;
}

function isDigitOf(c: number, base: number): boolean {
  if (base === 16) return isHexDigit(c);
  return c >= 48 && c < 48 + base;
}

function readDigits(st: LexState, base: number): string {
  let out = "";
  let prevSep = true;
  while (st.pos < st.src.length) {
    const c = peek(st, 0);
    if (c === 95) {
      if (prevSep || !isDigitOf(peek(st, 1), base)) {
        fail(st, st.pos, "invalid position of numeric separator '_'");
        return out;
      }
      prevSep = true;
      st.pos += 1;
    } else if (isDigitOf(c, base)) {
      out += st.src.charAt(st.pos);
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
    const base = c1 === 120 || c1 === 88 ? 16 : c1 === 111 || c1 === 79 ? 8 : 2;
    st.pos += 2;
    const digits = readDigits(st, base);
    text = (base === 16 ? "0x" : base === 8 ? "0o" : "0b") + digits;
    if (digits.length === 0 && st.diags.length === errorsBefore) {
      fail(st, start, "numeric literal has no digits");
      return 0;
    }
  } else {
    if (c0 === 48 && isDigit(c1)) {
      fail(st, start, "numeric literals with a leading zero (legacy octal) are not allowed in strict mode");
      return 0;
    }
    if (c0 === 48 && c1 === 95) {
      fail(st, start + 1, "numeric separators are not allowed after a leading zero");
      return 0;
    }
    text = readDigits(st, 10);
    if (peek(st, 0) === 46) {
      st.pos += 1;
      text += ".";
      if (isDigit(peek(st, 0))) {
        text += readDigits(st, 10);
      }
    }
    const e = peek(st, 0);
    if (e === 101 || e === 69) {
      st.pos += 1;
      text += "e";
      const s = peek(st, 0);
      if (s === 43 || s === 45) {
        text += st.src.charAt(st.pos);
        st.pos += 1;
      }
      if (!isDigit(peek(st, 0))) {
        fail(st, start, "exponent has no digits");
        return 0;
      }
      text += readDigits(st, 10);
    }
  }
  if (st.diags.length !== errorsBefore) return 0;
  const next = peek(st, 0);
  if (next === 110) {
    fail(st, start, "BigInt literals are not supported");
    return 0;
  }
  if (isIdentPart(next)) {
    fail(st, start, "an identifier cannot immediately follow a numeric literal");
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
      fail(st, start, "unterminated string literal");
      return "";
    }
    const c = peek(st, 0);
    if (c === quote) {
      st.pos += 1;
      break;
    }
    if (c === 10 || c === 13) {
      fail(st, start, "line terminator in string literal");
      return "";
    }
    if (c !== 92) {
      out.push(c);
      st.pos += 1;
      continue;
    }
    if (!readEscape(st, out, start, "string")) return "";
  }
  return stringFromCharCodes(out);
}

// Reads the part of a template literal after its first character ('`' or the '}' that ends a substitution)
// up to and including '`' or '${'. A line terminator sequence denotes a line feed (ECMA-262 12.9.6).
function readTemplate(st: LexState): string {
  const start = st.pos;
  st.pos += 1;
  const out: number[] = [];
  while (true) {
    if (st.pos >= st.src.length) {
      fail(st, start, "unterminated template literal");
      return "";
    }
    const c = peek(st, 0);
    if (c === 96) {
      st.pos += 1;
      break;
    }
    if (c === 36 && peek(st, 1) === 123) {
      st.pos += 2;
      break;
    }
    if (c === 13) {
      out.push(10);
      st.pos += peek(st, 1) === 10 ? 2 : 1;
    } else if (c !== 92) {
      out.push(c);
      st.pos += 1;
    } else if (!readEscape(st, out, start, "template")) return "";
  }
  return stringFromCharCodes(out);
}

// Reads the escape sequence at st.pos, which is at a backslash, and appends the code units it denotes.
function readEscape(st: LexState, out: number[], start: number, what: string): boolean {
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
    fail(st, escPos, "octal escapes and \\8 \\9 are not allowed in strict mode");
    return false;
  } else if (e === 120) {
    const v = readHex(st, 2);
    if (v < 0) {
      fail(st, escPos, "invalid \\x escape");
      return false;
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
        fail(st, escPos, "invalid \\u{...} escape");
        return false;
      }
      st.pos += 1;
      pushCodePoint(out, v);
    } else {
      const v = readHex(st, 4);
      if (v < 0) {
        fail(st, escPos, "invalid \\u escape");
        return false;
      }
      out.push(v);
    }
  } else if (e === 13) {
    if (peek(st, 0) === 10) st.pos += 1;
    // deno-lint-ignore no-empty
  } else if (e === 10 || e === 0x2028 || e === 0x2029) {
  } else if (e < 0) {
    fail(st, start, "unterminated " + what + " literal");
    return false;
  } else {
    out.push(e);
  }
  return true;
}

// Reads the regular expression literal that starts at st.pos, which is at '/' (ECMA-262 12.9.5): a body in which
// a '/' ends the literal unless a backslash precedes it or it is inside a class, then flags.
function readRegex(st: LexState): string {
  const start = st.pos;
  st.pos += 1;
  let inClass = false;
  while (true) {
    const c = peek(st, 0);
    if (c < 0 || isLineTerminator(c)) {
      fail(st, start, "unterminated regular expression literal");
      return "";
    }
    st.pos += 1;
    if (c === 92) {
      const d = peek(st, 0);
      if (d < 0 || isLineTerminator(d)) {
        fail(st, start, "unterminated regular expression literal");
        return "";
      }
      st.pos += 1;
    } else if (c === 91) {
      inClass = true;
    } else if (c === 93) {
      inClass = false;
    } else if (c === 47 && !inClass) {
      break;
    }
  }
  const body = st.src.slice(start + 1, st.pos - 1);
  while (isIdentPart(peek(st, 0))) st.pos += 1;
  return body;
}

// Whether the token t can end an expression, so that a '/' after it is a division.
function endsOperand(t: Token): boolean {
  switch (t.kind) {
    case "num":
    case "str":
    case "regex":
      return true;
    case "template":
      return !opensSubstitution(t);
    case "ident":
      return !BEFORE_EXPRESSION.includes(t.text);
    default:
      return t.text === ")" || t.text === "]" || t.text === "++" || t.text === "--";
  }
}

// Whether a '/' after the token that ends toks starts a regular expression rather than a division, that is,
// whether ECMA-262 12 uses the InputElementRegExp goal symbol there. afterGroup is true when that token is
// the ')' or '}' that closes a group which a statement follows: the head of 'if', 'while', 'for' or 'with',
// or a block.
function regexAllowed(toks: Token[], afterGroup: boolean): boolean {
  const prev = toks[toks.length - 1];
  if (prev === undefined) return true;
  if (prev.kind === "punct" && prev.text === "!") {
    // A '!' that follows an expression is the non-null assertion.
    const before = toks[toks.length - 2];
    return before === undefined || !endsOperand(before);
  }
  if (prev.kind === "punct" && (prev.text === ")" || prev.text === "}")) return afterGroup;
  return !endsOperand(prev);
}

// Whether a '{' after the token prev opens a block rather than an object literal.
function opensBlock(prev: Token | undefined): boolean {
  if (prev === undefined) return true;
  if (prev.kind === "ident") {
    return BEFORE_BLOCK.includes(prev.text) || !BEFORE_EXPRESSION.includes(prev.text);
  }
  if (prev.kind !== "punct") return false;
  return prev.text === ")" || prev.text === ";" || prev.text === "{" || prev.text === "}" ||
    prev.text === "=>";
}

function token(
  kind: TokenKind,
  text: string,
  value: string,
  num: number,
  pos: number,
  nlBefore: boolean,
  marked: boolean,
): Token {
  return { kind: kind, text: text, value: value, num: num, pos: pos, nlBefore: nlBefore, marked: marked };
}

export function tokenize(src: string, diags: Diag[]): Token[] {
  const st: LexState = { src: src, pos: 0, diags: diags, marked: false };
  const toks: Token[] = [];
  // The brace depth at the '${' of each open substitution, innermost last.
  const substitutions: number[] = [];
  let depth = 0;
  // For each open '(' and '{', whether what follows its closing bracket begins a statement.
  const statementAfter: boolean[] = [];
  // The entry that the latest ')' or '}' removed from statementAfter.
  let closedStatement = false;
  const errorsBefore = diags.length;
  while (diags.length === errorsBefore) {
    st.marked = false;
    const nl = skipTrivia(st);
    const marked = st.marked;
    if (diags.length !== errorsBefore) break;
    const start = st.pos;
    if (st.pos >= src.length) {
      toks.push(token("eof", "", "", 0, start, nl, marked));
      return toks;
    }
    const c = peek(st, 0);
    if (isDigit(c) || (c === 46 && isDigit(peek(st, 1)))) {
      const v = readNumber(st);
      const text = src.slice(start, st.pos);
      toks.push(token("num", text, text, v, start, nl, marked));
    } else if (c === 34 || c === 39) {
      const v = readString(st);
      const text = src.slice(start, st.pos);
      toks.push(token("str", text, v, 0, start, nl, marked));
    } else if (isIdentStart(c)) {
      while (isIdentPart(peek(st, 0))) st.pos += 1;
      if (peek(st, 0) === 92 || peek(st, 0) > 127) {
        fail(st, start, "identifiers containing non-ASCII characters or escapes are not supported");
        break;
      }
      const text = src.slice(start, st.pos);
      toks.push(token("ident", text, text, 0, start, nl, marked));
    } else if (c === 96 || (c === 125 && substitutions[substitutions.length - 1] === depth)) {
      if (c === 125) substitutions.pop();
      const v = readTemplate(st);
      const t = token("template", src.slice(start, st.pos), v, 0, start, nl, marked);
      if (opensSubstitution(t)) substitutions.push(depth);
      toks.push(t);
    } else if (c === 47 && regexAllowed(toks, closedStatement)) {
      const body = readRegex(st);
      toks.push(token("regex", src.slice(start, st.pos), body, 0, start, nl, marked));
    } else {
      let matched = "";
      for (const p of PUNCTS) {
        if (src.startsWith(p, st.pos)) {
          matched = p;
          break;
        }
      }
      if (matched === "?." && isDigit(peek(st, 2))) matched = "?";
      if (matched.length === 0) {
        if (c > 127) fail(st, start, "non-ASCII characters are only allowed in strings and comments");
        else fail(st, start, "invalid character: " + src.charAt(start));
        break;
      }
      st.pos += matched.length;
      const prev = toks[toks.length - 1];
      if (matched === "(") {
        statementAfter.push(
          prev !== undefined && prev.kind === "ident" && STATEMENT_HEAD.includes(prev.text),
        );
      } else if (matched === "{") {
        statementAfter.push(opensBlock(prev));
        depth += 1;
      } else if (matched === ")" || matched === "}") {
        closedStatement = statementAfter.pop() === true;
        if (matched === "}") depth -= 1;
      }
      toks.push(token("punct", matched, matched, 0, start, nl, marked));
    }
  }
  toks.push(token("eof", "", "", 0, st.pos, false, false));
  return toks;
}
