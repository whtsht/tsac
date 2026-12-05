// error: the result of a void call cannot be used as a value
// tsc: accept
function f(): void {}
const r = f();
