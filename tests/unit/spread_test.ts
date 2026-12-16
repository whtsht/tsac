import { assertEquals } from "@std/assert";
import { check } from "../../src/checker.ts";
import { SPREAD_ARGUMENT } from "../../src/checker/context.ts";
import { Diag } from "../../src/diag.ts";
import { loadModules } from "../../src/modules.ts";

Deno.test("the operand of a spread argument is checked once", () => {
  const diags: Diag[] = [];
  check(loadModules("tests/reject/spread_operand_error.ts", diags), diags);
  const missing = "Cannot find name 'missing'.";
  assertEquals(diags.map((d) => d.message), [missing, missing, SPREAD_ARGUMENT]);
});
