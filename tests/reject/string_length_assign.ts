// error: Cannot assign to 'length' because it is a read-only property.
const s = "abc";
s.length = 1;
console.log(s);
