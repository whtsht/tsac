// error: 'size', which lacks return-type annotation, implicitly has an 'any' return type.
interface Sized {
  size();
}
const s: Sized = { size: () => 1 };
console.log(s.size());
