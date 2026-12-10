// String.prototype.substring clamps its positions to the string and swaps them when start > end
const s = "abcdef";
console.log("r", s.substring(2), s.substring(1, 3), s.substring(3, 1));
console.log("r", s.substring(-2, 2), s.substring(4, 100), s.substring(0 / 0, 2));
console.log("r", s.substring(2.7, 4.2), s.substring(6).length, s.substring(1 / 0, -1));
