import { Counter } from "./api";
import { count } from "./counter";

console.log("main.ts");
const c = new Counter();
c.add(2);
console.log(count(c));
