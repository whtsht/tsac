import { assertEquals } from "@std/assert";
import { check } from "../../src/checker.ts";
import { Diag } from "../../src/diag.ts";
import { loadModules } from "../../src/modules.ts";
import { devirtualize } from "../../src/opt/devirt.ts";
import { exprsOf } from "../../src/opt/walk.ts";

// For each method call of the program: the method resolved from the static type and the method that
// is called directly, or "vtable"
function methodCalls(entry: string): string[] {
  const diags: Diag[] = [];
  const prog = check(loadModules(entry, diags), diags);
  assertEquals(diags.length, 0);
  devirtualize(prog);
  const out: string[] = [];
  for (const e of exprsOf(prog)) {
    if (e.k === "method") out.push(e.fn.name + " -> " + (e.direct === undefined ? "vtable" : e.direct.name));
  }
  return out;
}

Deno.test("method calls are direct when every possible class of the receiver runs the same method", () => {
  assertEquals(methodCalls("tests/run/devirtualize.ts"), [
    // this.area() in Shape.describe, where this may be a Square, a Circle or a Shape
    "Shape.area -> vtable",
    "Square.area -> Square.area",
    "Shape.area -> vtable",
    "Shape.describe -> Shape.describe",
    // No instance of Animal is created
    "Animal.sound -> Dog.sound",
    "Animal.sum -> Dog.sum",
  ]);
});

Deno.test("a receiver of an instance type of a generic class may have the class of a covariant instance", () => {
  assertEquals(methodCalls("tests/cast/generic_covariance_devirtualized.ts"), [
    // all holds only the Box<Animal> that it is initialized with, and animals only the Box<Dog> of dogs
    "Box.add -> Box.add",
    "Box.add -> Box.add",
    "Box.count -> Box.count",
    "Box.count -> Box.count",
    "Box.add -> Box.add",
  ]);
});

Deno.test("method calls are direct when the classes that flow into the receiver run the same method", () => {
  assertEquals(methodCalls("tests/run/devirtualize_flow.ts"), [
    // The parameter of measure receives both classes, the one of measureSquare only Square instances
    "Shape.area -> vtable",
    "Shape.area -> Square.area",
    // Parameters of arrow functions are not followed
    "Shape.area -> vtable",
    // h.one holds only Square instances, h.two also Circle instances
    "Shape.area -> Square.area",
    "Shape.area -> vtable",
    // Array elements are not followed
    "Shape.area -> vtable",
  ]);
});
