// error: method 'forEach' is not supported on type 'Set<string>'
const s = new Set<string>();
s.forEach((x) => console.log("|", x));
