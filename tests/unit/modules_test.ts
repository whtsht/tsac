import { assertEquals } from "@std/assert";
import { resolveModulePath } from "../../src/modules.ts";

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
