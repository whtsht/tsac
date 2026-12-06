// error: 'new Array(length)' is only supported for element types that include undefined
const a = new Array<number>(3);
console.log(a.length);
