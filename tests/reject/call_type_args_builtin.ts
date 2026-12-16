// error: type arguments are only supported on calls of declared functions and methods
const xs = [1, 2].map<string>((v) => "v" + v);
console.log(xs.length);
