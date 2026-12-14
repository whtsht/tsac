// error: Class 'A' incorrectly implements interface 'Sized'. Property 'size' is missing in type 'A'
interface Sized {
  size: number;
}
class A implements Sized {
  length: number = 0;
}
new A();
