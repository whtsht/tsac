// error: exporting a 'let' variable is not supported
// tsc: accept
export let count = 1;
count += 1;
console.log(count);
