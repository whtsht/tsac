// error: Property 'x' is used before being assigned.
class P {
  declare x: number;
  constructor() {
    this.x += 1;
  }
}
console.log(new P().x);
