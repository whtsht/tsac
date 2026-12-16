// error: type arguments are only supported on calls of declared functions and methods
console.log([1, 2].map<string>((v) => "v" + v));
