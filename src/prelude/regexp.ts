// RegExp and the string methods replace, match and split. src/modules.ts adds this module to a program that
// uses one of them. The matching is done by libregexp of QuickJS (runtime/quickjs); the rest follows
// ECMA-262 22.2 (RegExp objects) and 22.1.3 (the methods of String.prototype).
//
// It also holds Error (ECMA-262 20.5), which a module uses with the name Error or with an abstract method.
//
// Unlike the types of lib.d.ts, an array that holds the groups of a match has the element type
// 'string | undefined', because a group that took no part in the match is undefined.

export type RegExpExecArray = (string | undefined)[];
export type RegExpMatchArray = (string | undefined)[];

// Compiles the pattern to the bytecode of libregexp, which the result holds. It throws a SyntaxError if the
// pattern or the flags are invalid.
// @zelk-intrinsic
function regexpCompile(source: string, flags: string): string {
  new RegExp(source, flags);
  return flags + "/" + source;
}

// Finds the first match that starts at or after index, at index if the pattern is sticky. The result is
// empty without a match. Otherwise it holds the start and the end of each group, the whole match first,
// and -1 for the two ends of a group that took no part in the match.
// @zelk-intrinsic
function regexpExec(code: string, input: string, index: number): number[] {
  const slash = code.indexOf("/");
  const flags = code.slice(0, slash);
  const extra = (flags.includes("d") ? "" : "d") + (flags.includes("g") || flags.includes("y") ? "" : "g");
  const re = new RegExp(code.slice(slash + 1), flags + extra);
  re.lastIndex = index;
  const m = re.exec(input);
  const out: number[] = [];
  if (m === null || m.indices === undefined) return out;
  for (const group of m.indices) {
    out.push(group === undefined ? -1 : group[0], group === undefined ? -1 : group[1]);
  }
  return out;
}

// The text of the pattern as the property 'source' shows it (ECMA-262 22.2.6.13.1, EscapeRegExpPattern).
function escapePattern(pattern: string): string {
  if (pattern === "") return "(?:)";
  let out = "";
  let inClass = false;
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern.charAt(i);
    if (c === "\\") {
      out += c + pattern.charAt(i + 1);
      i += 1;
    } else if (c === "/" && !inClass) {
      out += "\\/";
    } else if (c === "\n") {
      out += "\\n";
    } else if (c === "\r") {
      out += "\\r";
    } else {
      if (c === "[") inClass = true;
      else if (c === "]") inClass = false;
      out += c;
    }
  }
  return out;
}

export class Error {
  name: string;
  message: string;
  cause: unknown;

  constructor(message?: string, options?: { cause: unknown }) {
    this.name = "Error";
    this.message = message === undefined ? "" : message;
    this.cause = options === undefined ? undefined : options.cause;
  }

  // ECMA-262 20.5.3.4: the name, then the message after ": " unless one of them is empty.
  toString(): string {
    if (this.name === "") return this.message;
    return this.message === "" ? this.name : this.name + ": " + this.message;
  }
}

// The NativeError constructors of ECMA-262 20.5.6 that the runtime throws or a program uses.
export class TypeError extends Error {
  constructor(message?: string, options?: { cause: unknown }) {
    super(message, options);
    this.name = "TypeError";
  }
}

export class RangeError extends Error {
  constructor(message?: string, options?: { cause: unknown }) {
    super(message, options);
    this.name = "RangeError";
  }
}

export class SyntaxError extends Error {
  constructor(message?: string, options?: { cause: unknown }) {
    super(message, options);
    this.name = "SyntaxError";
  }
}

export class URIError extends Error {
  constructor(message?: string, options?: { cause: unknown }) {
    super(message, options);
    this.name = "URIError";
  }
}

// Makes the errors that the runtime throws, such as a RangeError, instances of the NativeError constructor of
// their kind, as QuickJS's JS_ThrowError does. An error of another kind, such as the NotFound of a failed
// spawn, is an Error whose name is its kind, as Deno.errors.NotFound is.
// @zelk-intrinsic
function registerNativeError(_make: (name: string, message: string) => Error): void {}

registerNativeError((name: string, message: string): Error => {
  switch (name) {
    case "TypeError":
      return new TypeError(message);
    case "RangeError":
      return new RangeError(message);
    case "SyntaxError":
      return new SyntaxError(message);
    case "URIError":
      return new URIError(message);
  }
  const e = new Error(message);
  e.name = name;
  return e;
});

export class RegExp {
  readonly source: string;
  readonly flags: string;
  lastIndex: number = 0;
  readonly global: boolean;
  readonly sticky: boolean;
  readonly #unicode: boolean;
  readonly #code: string;

  constructor(pattern: string, flags: string = "") {
    this.#code = regexpCompile(pattern, flags);
    this.source = escapePattern(pattern);
    let ordered = "";
    for (const f of ["d", "g", "i", "m", "s", "u", "v", "y"]) {
      if (flags.includes(f)) ordered += f;
    }
    this.flags = ordered;
    this.global = ordered.includes("g");
    this.sticky = ordered.includes("y");
    this.#unicode = ordered.includes("u") || ordered.includes("v");
  }

  get ignoreCase(): boolean {
    return this.flags.includes("i");
  }

  get multiline(): boolean {
    return this.flags.includes("m");
  }

  get dotAll(): boolean {
    return this.flags.includes("s");
  }

  get unicode(): boolean {
    return this.flags.includes("u");
  }

  get unicodeSets(): boolean {
    return this.flags.includes("v");
  }

  get hasIndices(): boolean {
    return this.flags.includes("d");
  }

  // The first match at or after index, whatever the flags and lastIndex are. The result is as for regexpExec,
  // but it ignores the sticky flag.
  search(input: string, index: number): number[] {
    return regexpExec(this.#code, input, index);
  }

  // RegExpBuiltinExec (ECMA-262 22.2.7.2), with the result as for regexpExec.
  execIndices(input: string): number[] {
    const useLast = this.global || this.sticky;
    let last = 0;
    if (useLast) {
      const n = this.lastIndex;
      last = n !== n || n < 0 ? 0 : Math.floor(n);
    }
    if (last > input.length) {
      if (useLast) this.lastIndex = 0;
      return [];
    }
    const r = regexpExec(this.#code, input, last);
    if (useLast) this.lastIndex = r.length === 0 ? 0 : (r[1] ?? 0);
    return r;
  }

  exec(input: string): RegExpExecArray | null {
    const r = this.execIndices(input);
    if (r.length === 0) return null;
    return groupsOf(input, r);
  }

  test(input: string): boolean {
    return this.execIndices(input).length !== 0;
  }

  toString(): string {
    return "/" + this.source + "/" + this.flags;
  }

  // AdvanceStringIndex (ECMA-262 22.2.7.3)
  advance(input: string, index: number): number {
    if (!this.#unicode || index + 1 >= input.length) return index + 1;
    const c = input.charCodeAt(index);
    const d = input.charCodeAt(index + 1);
    return c >= 0xd800 && c <= 0xdbff && d >= 0xdc00 && d <= 0xdfff ? index + 2 : index + 1;
  }
}

// The substrings of input that the groups of a match, as regexpExec returns them, delimit.
function groupsOf(input: string, r: number[]): RegExpExecArray {
  const out: RegExpExecArray = [];
  for (let i = 0; i < r.length; i += 2) {
    const start = r[i] ?? -1;
    out.push(start < 0 ? undefined : input.slice(start, r[i + 1] ?? start));
  }
  return out;
}

// GetSubstitution (ECMA-262 22.1.3.19.1) for the match whose groups are all[k], all[k + 1], ... without named
// groups, in which '$<' stands for itself.
function substitute(template: string, input: string, all: number[], k: number, stride: number): string {
  const start = all[k] ?? 0;
  const end = all[k + 1] ?? start;
  const groups = stride / 2 - 1;
  let out = "";
  let i = 0;
  while (i < template.length) {
    const c = template.charAt(i);
    const d = template.charAt(i + 1);
    if (c !== "$" || d === "") {
      out += c;
      i += 1;
    } else if (d === "$") {
      out += "$";
      i += 2;
    } else if (d === "&") {
      out += input.slice(start, end);
      i += 2;
    } else if (d === "`") {
      out += input.slice(0, start);
      i += 2;
    } else if (d === "'") {
      out += input.slice(end);
      i += 2;
    } else if (d >= "0" && d <= "9") {
      const e = template.charAt(i + 2);
      let digits = e >= "0" && e <= "9" ? 2 : 1;
      let n = d.charCodeAt(0) - 48;
      if (digits === 2) n = n * 10 + e.charCodeAt(0) - 48;
      if (digits === 2 && n > groups) {
        digits = 1;
        n = d.charCodeAt(0) - 48;
      }
      if (n >= 1 && n <= groups) {
        const a = all[k + 2 * n] ?? -1;
        if (a >= 0) out += input.slice(a, all[k + 2 * n + 1] ?? a);
        i += 1 + digits;
      } else {
        out += c;
        i += 1;
      }
    } else {
      out += c;
      i += 1;
    }
  }
  return out;
}

type Replacer = (match: string, offset: number) => string;

// The string that replaces the matches in input; all holds the groups of each match as regexpExec returns
// them, stride numbers for each match. The groups of a match must not be passed to a function: its parameters
// are typed as for a pattern without groups, which is the only one that it can take.
function replaceMatches(
  input: string,
  all: number[],
  stride: number,
  replacement: string | Replacer,
): string {
  let out = "";
  let next = 0;
  for (let k = 0; k < all.length; k += stride) {
    const start = all[k] ?? 0;
    const end = all[k + 1] ?? start;
    let text: string;
    if (typeof replacement === "string") {
      text = substitute(replacement, input, all, k, stride);
    } else {
      if (stride > 2) {
        throw new Error("replace with a function does not support a pattern that has groups");
      }
      text = replacement(input.slice(start, end), start);
    }
    if (start >= next) {
      out += input.slice(next, start) + text;
      next = end;
    }
  }
  return out + input.slice(next);
}

// A regular expression that matches as re does and ignores the sticky flag.
function unsticky(re: RegExp): RegExp {
  if (!re.sticky) return re;
  let flags = "";
  for (let i = 0; i < re.flags.length; i++) {
    const f = re.flags.charAt(i);
    if (f !== "y") flags += f;
  }
  return new RegExp(re.source, flags);
}

// The code of the methods of strings that take a pattern, which the checker calls for them.
export class ZelkString {
  // String.prototype.replace (ECMA-262 22.1.3.19) and RegExp.prototype[@@replace] (22.2.6.11)
  static replace(input: string, pattern: string | RegExp, replacement: string | Replacer): string {
    const all: number[] = [];
    if (typeof pattern === "string") {
      const at = input.indexOf(pattern);
      if (at < 0) return input;
      all.push(at);
      all.push(at + pattern.length);
      return replaceMatches(input, all, 2, replacement);
    }
    if (!pattern.global) {
      const r = pattern.execIndices(input);
      return r.length === 0 ? input : replaceMatches(input, r, r.length, replacement);
    }
    pattern.lastIndex = 0;
    let stride = 2;
    while (true) {
      const r = pattern.execIndices(input);
      if (r.length === 0) break;
      stride = r.length;
      for (const x of r) all.push(x);
      if (r[0] === r[1]) pattern.lastIndex = pattern.advance(input, pattern.lastIndex);
    }
    return replaceMatches(input, all, stride, replacement);
  }

  // String.prototype.match (ECMA-262 22.1.3.13) and RegExp.prototype[@@match] (22.2.6.8)
  static match(input: string, pattern: string | RegExp): RegExpMatchArray | null {
    const re = typeof pattern === "string" ? new RegExp(pattern) : pattern;
    if (!re.global) return re.exec(input);
    re.lastIndex = 0;
    const out: RegExpMatchArray = [];
    while (true) {
      const r = re.execIndices(input);
      if (r.length === 0) break;
      out.push(input.slice(r[0] ?? 0, r[1] ?? 0));
      if (r[0] === r[1]) re.lastIndex = re.advance(input, re.lastIndex);
    }
    return out.length === 0 ? null : out;
  }

  // String.prototype.split with a string (ECMA-262 22.1.3.23)
  static split(input: string, separator: string, limit?: number): string[] {
    const max = limit === undefined ? 4294967295 : limit >>> 0;
    const out: string[] = [];
    if (max === 0) return out;
    if (separator === "") {
      for (let i = 0; i < input.length && out.length < max; i++) out.push(input.charAt(i));
      return out;
    }
    let from = 0;
    while (out.length < max) {
      const at = input.indexOf(separator, from);
      if (at < 0) break;
      out.push(input.slice(from, at));
      from = at + separator.length;
    }
    if (out.length < max) out.push(input.slice(from));
    return out;
  }

  // RegExp.prototype[@@split] (ECMA-262 22.2.6.14)
  static splitRegExp(input: string, pattern: RegExp, limit?: number): RegExpMatchArray {
    const max = limit === undefined ? 4294967295 : limit >>> 0;
    const out: RegExpMatchArray = [];
    if (max === 0) return out;
    const re = unsticky(pattern);
    if (input.length === 0) {
      if (re.search(input, 0).length === 0) out.push(input);
      return out;
    }
    let p = 0;
    let q = 0;
    while (q < input.length) {
      const r = re.search(input, q);
      const at = r[0] ?? input.length;
      const e = r[1] ?? at;
      if (r.length === 0 || at >= input.length) break;
      if (e === p) {
        q = re.advance(input, at);
        continue;
      }
      out.push(input.slice(p, at));
      if (out.length === max) return out;
      p = e;
      for (let i = 2; i < r.length; i += 2) {
        const a = r[i] ?? -1;
        out.push(a < 0 ? undefined : input.slice(a, r[i + 1] ?? a));
        if (out.length === max) return out;
      }
      q = p;
    }
    out.push(input.slice(p));
    return out;
  }
}
