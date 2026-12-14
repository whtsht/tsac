// error: Property 'tag' is protected and only accessible within class 'A' and its subclasses.
class A {
  protected tag: string = "a";
}
console.log(new A().tag);
