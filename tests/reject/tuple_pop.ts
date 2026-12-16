// error: 'pop' is not supported on a tuple
const t: [number, number] = [1, 2];
t.pop();
console.log(t[1] + 1);
