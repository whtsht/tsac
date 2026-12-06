// error: property 'length' is not supported
// tsc: reject
// tsc applies an aliased condition only to constant references, which an imported const is not.
import { value } from "./lib.ts";

const isString = typeof value === "string";
if (isString) console.log(value.length);
