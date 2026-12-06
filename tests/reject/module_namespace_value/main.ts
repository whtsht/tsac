// error: a namespace import can only be used to read its members
import * as m from "./m.ts";

const x = m;
console.log(x);
