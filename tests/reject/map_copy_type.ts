// error: the Map to copy must have the type 'Map<string, number | undefined>' (got 'Map<string, number>')
// tsc: accept
const m = new Map<string, number>();
const c = new Map<string, number | undefined>(m);
console.log(c.size);
