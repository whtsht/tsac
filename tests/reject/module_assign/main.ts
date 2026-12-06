// error: Cannot assign to 'count' because it is an import.
// tsc: reject
import { count } from "./lib.ts";

function reset(): void {
  count = 0;
}
reset();
