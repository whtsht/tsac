// error: Property 'x' has no initializer and is not definitely assigned in the constructor.
class P {
  x: number;
}
console.log(new P().x);
