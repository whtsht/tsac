import { assertEquals } from "@std/assert";
import { tokenize } from "../../src/lexer.ts";
import { Diag } from "../../src/diag.ts";

function lex(src: string): { toks: string[]; diags: Diag[] } {
  const diags: Diag[] = [];
  const toks = tokenize(src, diags).map((t) => t.kind + ":" + (t.kind === "num" ? String(t.num) : t.value));
  return { toks, diags };
}

Deno.test("punctuators use longest match", () => {
  assertEquals(lex("a===b!==c>>>=d?.e??f").toks, [
    "ident:a",
    "punct:===",
    "ident:b",
    "punct:!==",
    "ident:c",
    "punct:>>>=",
    "ident:d",
    "punct:?.",
    "ident:e",
    "punct:??",
    "ident:f",
    "eof:",
  ]);
});

Deno.test("?. followed by a digit is treated as ?", () => {
  assertEquals(lex("a?.5:1").toks, ["ident:a", "punct:?", "num:0.5", "punct::", "num:1", "eof:"]);
});

Deno.test("numeric literals", () => {
  assertEquals(lex("0 1.5 .5 1e3 1E-2 0x1F 0o17 0b101 1_000 5. 9007199254740993").toks, [
    "num:0",
    "num:1.5",
    "num:0.5",
    "num:1000",
    "num:0.01",
    "num:31",
    "num:15",
    "num:5",
    "num:1000",
    "num:5",
    "num:9007199254740992",
    "eof:",
  ]);
});

Deno.test("separators are allowed after zero in fractions and exponents", () => {
  assertEquals(lex("0.0_1 0e1_0 1_0.0_1").toks, ["num:0.01", "num:0", "num:10.01", "eof:"]);
});

Deno.test("invalid numeric literals produce a diagnostic", () => {
  for (const src of ["017", "1n", "1_", "1__0", "3in", "0x", "1e", "0_1", "0_0", "0_.5"]) {
    assertEquals(lex(src).diags.length, 1, src);
  }
});

Deno.test("string escapes are decoded to UTF-16", () => {
  const diags: Diag[] = [];
  const t = tokenize('\'a\\n\\t\\x41\\u3042\\u{1F600}\\0\\q\' "\\\\\\""', diags);
  assertEquals(diags, []);
  assertEquals(t[0]?.value, "a\n\tA\u3042\u{1F600}\0q");
  assertEquals(t[0]?.value.length, 9);
  assertEquals(t[1]?.value, '\\"');
});

Deno.test("line continuations are not part of the string value", () => {
  const diags: Diag[] = [];
  const t = tokenize("'a\\\nb\\\r\nc'", diags);
  assertEquals(t[0]?.value, "abc");
});

Deno.test("invalid string literals produce a diagnostic", () => {
  for (const src of ["'abc", "'a\nb'", "'\\1'", "'\\08'", "'\\xZZ'", "'\\u12'", "'\\u{110000}'"]) {
    assertEquals(lex(src).diags.length, 1, src);
  }
});

Deno.test("a template literal is split at its substitutions", () => {
  const diags: Diag[] = [];
  const t = tokenize("`a${b + `c${d}`}{${{}}}\\`\r\n\re` `x`", diags);
  assertEquals(diags, []);
  assertEquals(t.map((x) => x.kind + ":" + x.text + ":" + x.value), [
    "template:`a${:a",
    "ident:b:b",
    "punct:+:+",
    "template:`c${:c",
    "ident:d:d",
    "template:}`:",
    "template:}{${:{",
    "punct:{:{",
    "punct:}:}",
    "template:}}\\`\r\n\re`:}`\n\ne",
    "template:`x`:x",
    "eof::",
  ]);
});

Deno.test("invalid template literals produce a diagnostic", () => {
  for (const src of ["`abc", "`a${b}", "`\\1`", "`\\u12`"]) {
    assertEquals(lex(src).diags.length, 1, src);
  }
});

Deno.test("comments are skipped and preceding newlines are recorded", () => {
  const diags: Diag[] = [];
  const t = tokenize("a // c\nb /* x\n */ c /* y */ d", diags);
  assertEquals(t.map((x) => x.value + (x.nlBefore ? "^" : "")), ["a", "b^", "c^", "d", ""]);
});

Deno.test("non-ASCII identifiers are rejected", () => {
  assertEquals(lex("let \u3042 = 1;").diags.length, 1);
  assertEquals(lex("'\u3042' // \u3042").diags.length, 0);
});

// The kinds of the tokens, with a regular expression literal as 're' and a division as '/'.
function slashes(src: string): string {
  const diags: Diag[] = [];
  const toks = tokenize(src, diags);
  return toks.filter((t) => t.kind === "regex" || t.text === "/" || t.text === "/=")
    .map((t) => t.kind === "regex" ? "re" : t.text).join(" ");
}

Deno.test("a regular expression literal is a token with its body and flags", () => {
  const diags: Diag[] = [];
  const [t] = tokenize('/a[/\\]]\\/b/gi + "/"', diags);
  assertEquals(diags, []);
  assertEquals([t?.kind, t?.value, t?.text], ["regex", "a[/\\]]\\/b", "/a[/\\]]\\/b/gi"]);
});

Deno.test("a slash starts a regular expression where an expression may start", () => {
  assertEquals(slashes("/a/"), "re");
  assertEquals(
    slashes("x = /a/; f(/b/, [/c/]); y = !/d/.test(s) && /e/.test(s) ? /f/ : /g/;"),
    "re re re re re re re",
  );
  assertEquals(
    slashes("return /a/; typeof /b/; throw /c/; a in /d/; a instanceof /e/; new /f/;"),
    "re re re re re re",
  );
  assertEquals(slashes("`${/a/}` + `${b}` / 2"), "re /");
  assertEquals(slashes("if (a) /b/.test(c); while (a) /d/.exec(e); for (;;) /f/;"), "re re re");
  assertEquals(slashes("{ a; }\n/b/.test(c);"), "re");
  assertEquals(slashes("function f() {}\n/a/.test(b);"), "re");
  assertEquals(slashes("x = /=/;"), "re");
});

Deno.test("a slash is a division after an expression", () => {
  assertEquals(slashes("a / b / c"), "/ /");
  assertEquals(slashes("a /= 2; b = c /d/ e"), "/= / /");
  assertEquals(
    slashes("f(a) / 2; a[0] / 2; 1 / 2; 'a' / 2; a++ / 2; a-- / 2; this / 2; null / 2"),
    "/ / / / / / / /",
  );
  assertEquals(slashes("a! / b!/c; (a) / 2; `x` / 2; /a/ / 2"), "/ / / / re /");
  assertEquals(slashes("x = { a: 1 } / 2; y = {} / 2"), "/ /");
  assertEquals(slashes("a /* / */ / b // / c"), "/");
});

Deno.test("an unterminated regular expression literal is an error", () => {
  const diags: Diag[] = [];
  tokenize("x = /a\n/;", diags);
  assertEquals(diags.map((d) => d.message), ["unterminated regular expression literal"]);
  const open: Diag[] = [];
  tokenize("x = /[/", open);
  assertEquals(open.map((d) => d.message), ["unterminated regular expression literal"]);
});
