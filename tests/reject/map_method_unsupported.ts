// error: method 'clear' is not supported on type 'Map<string, number>'
// tsc: accept
const m = new Map<string, number>();
m.clear();
