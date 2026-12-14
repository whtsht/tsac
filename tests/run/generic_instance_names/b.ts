import { Box, show } from "./box.ts";
class Dog {
  name(): string {
    return "b";
  }
}
export function run_b(): string {
  return new Box<Dog>().name() + " " + show(new Dog()) + " " + new Dog().name();
}
