import { assertEquals } from "@std/assert";
import { resolveModulePath, urlPath } from "../../src/modules.ts";

Deno.test("module specifiers resolve against the directory of the importing file", () => {
  assertEquals(resolveModulePath("", "tests/run/a.ts"), "tests/run/a.ts");
  assertEquals(resolveModulePath("", "./a.ts"), "a.ts");
  assertEquals(resolveModulePath("src/main.ts", "./checker.ts"), "src/checker.ts");
  assertEquals(resolveModulePath("src/checker/expr.ts", "../ast.ts"), "src/ast.ts");
  assertEquals(resolveModulePath("src/checker/expr.ts", "./../checker/./env.ts"), "src/checker/env.ts");
  assertEquals(resolveModulePath("a.ts", "../../b.ts"), "../../b.ts");
  assertEquals(resolveModulePath("../x/a.ts", "../b.ts"), "../b.ts");
  assertEquals(resolveModulePath("/home/u/a.ts", "../../../b.ts"), "/b.ts");
  assertEquals(resolveModulePath("src//main.ts", "./c.ts"), "src/c.ts");
});

Deno.test("file paths are percent-encoded as the paths of Deno's module URLs", () => {
  // Expected values measured with Deno 2.9.8 (new URL(".", import.meta.url).pathname)
  assertEquals(
    urlPath("/m/x !\"#$%&'()*+,-.:;<=>?@[\\]^_`{|}~\u0001\u007fé/"),
    "/m/x%20!%22%23$%25&'()*+,-.:;%3C=%3E%3F@[%5C]^_%60%7B|%7D~%01%7F%C3%A9/",
  );
  assertEquals(urlPath("/a/€😀\ud800/"), "/a/%E2%82%AC%F0%9F%98%80%EF%BF%BD/");
});
