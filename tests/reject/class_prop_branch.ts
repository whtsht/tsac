// error: Property 'x' has no initializer and is not definitely assigned in the constructor.
class P {
  declare x: number;
  constructor(b: boolean) {
    if (b) {
      this.x = 1;
    }
  }
}
console.log(new P(true).x);
