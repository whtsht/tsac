// error: Import declaration conflicts with local declaration of 'value'.
import { value } from "./lib.ts";

const value = 2;
console.log(value);
