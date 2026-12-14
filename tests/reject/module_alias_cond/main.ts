// error: property 'length' is not supported
import { value } from "./lib.ts";

const isString = typeof value === "string";
if (isString) console.log(value.length);
