// error: module specifiers must start with './' or '../' and end with '.ts'
// tsc: reject
import { value } from "./run";

console.log(value);
