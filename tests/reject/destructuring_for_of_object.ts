// error: destructuring in for-of is only supported for the entries of a Map
for (const { a } of [{ a: 1 }]) console.log(a);
