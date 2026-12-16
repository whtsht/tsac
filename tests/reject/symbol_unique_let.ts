// error: 'unique symbol' types are only allowed on const declarations.
let s: unique symbol = Symbol();
console.log(typeof s);
