// Math.sin and Math.cos, at values whose results every correctly rounded implementation prints the same
console.log(Math.sin(0), Math.cos(0));
console.log(Math.sin(-0), Math.cos(-0));
console.log(Math.sin(0 / 0), Math.cos(1 / 0));
console.log(Math.round(Math.sin(1) * 1000), Math.round(Math.cos(1) * 1000));
