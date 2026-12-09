// error: construct signatures are not supported
interface Factory {
  new (): Factory;
}
function make(f: Factory): Factory {
  return new f();
}
console.log(make);
