// error: Property 'size' is not public in type 'A'.
interface Sized {
  size: number;
}
class A implements Sized {
  private size: number = 0;
}
new A();
