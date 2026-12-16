// error: Argument of type 'string' is not assignable to parameter of type 'number'.
const ns: number[] = [];
const ss: string[] = ["a"];
ns.push(...ss);
