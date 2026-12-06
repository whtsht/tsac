// error: Property 'x' has no initializer and is not definitely assigned in the constructor.
class P {
  declare x: number;
  constructor(n: number) {
    for (let i = 0; i < n; i += 1) {
      this.x = i;
    }
  }
}
console.log(new P(1).x);
