// error: 'this' cannot be used here because property 'y' is not definitely assigned
const seen: P[] = [];
class P {
  declare y: number;
  constructor() {
    this.register();
    this.y = 1;
  }
  register(): void {
    seen.push(this);
  }
}
new P();
console.log(seen.length);
