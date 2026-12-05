import { assertEquals } from "@std/assert";
import { tokenize } from "../../src/lexer.ts";
import { Diag } from "../../src/diag.ts";

function lex(src: string): { toks: string[]; diags: Diag[] } {
  const diags: Diag[] = [];
  const toks = tokenize(src, diags).map((t) => t.kind + ":" + (t.kind === "num" ? String(t.num) : t.value));
  return { toks, diags };
}

Deno.test("記号は最長一致で区切る", () => {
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

Deno.test("?. の直後が数字なら ? として扱う", () => {
  assertEquals(lex("a?.5:1").toks, ["ident:a", "punct:?", "num:0.5", "punct::", "num:1", "eof:"]);
});

Deno.test("数値リテラル", () => {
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

Deno.test("不正な数値リテラルは診断を出す", () => {
  for (const src of ["017", "1n", "1_", "1__0", "3in", "0x", "1e"]) {
    assertEquals(lex(src).diags.length, 1, src);
  }
});

Deno.test("文字列リテラルのエスケープを UTF-16 に復号する", () => {
  const diags: Diag[] = [];
  const t = tokenize('\'a\\n\\t\\x41\\u3042\\u{1F600}\\0\\q\' "\\\\\\""', diags);
  assertEquals(diags, []);
  assertEquals(t[0]?.value, "a\n\tAあ\u{1F600}\0q");
  assertEquals(t[0]?.value.length, 9);
  assertEquals(t[1]?.value, '\\"');
});

Deno.test("行継続は文字列値に含めない", () => {
  const diags: Diag[] = [];
  const t = tokenize("'a\\\nb\\\r\nc'", diags);
  assertEquals(t[0]?.value, "abc");
});

Deno.test("不正な文字列リテラルは診断を出す", () => {
  for (const src of ["'abc", "'a\nb'", "'\\1'", "'\\08'", "'\\xZZ'", "'\\u12'", "'\\u{110000}'", "`t`"]) {
    assertEquals(lex(src).diags.length, 1, src);
  }
});

Deno.test("コメントを読み飛ばし、改行の有無を記録する", () => {
  const diags: Diag[] = [];
  const t = tokenize("a // c\nb /* x\n */ c /* y */ d", diags);
  assertEquals(t.map((x) => x.value + (x.nlBefore ? "^" : "")), ["a", "b^", "c^", "d", ""]);
});

Deno.test("ASCII 以外の識別子は拒否する", () => {
  assertEquals(lex("let あ = 1;").diags.length, 1);
  assertEquals(lex("'あ' // あ").diags.length, 0);
});
