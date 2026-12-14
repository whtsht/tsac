import { Box, show } from "./box.ts";
class Dog {
  name(): string {
    return "a";
  }
}
export function run_a(): string {
  return new Box<Dog>().name() + " " + show(new Dog()) + " " + new Dog().name();
}
