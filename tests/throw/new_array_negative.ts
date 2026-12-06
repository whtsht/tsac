// new Array(len) throws a RangeError when len is not an integer 0 <= len < 2^32
const n: number[] = [3, -1];
for (const len of n) {
  const a = new Array<number | undefined>(len);
  console.log(a.length);
}
