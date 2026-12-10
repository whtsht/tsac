// `as` from a string type or undefined to the string type when the value is undefined
function name(on: boolean): string | undefined {
  return on ? "set" : undefined;
}
console.log(name(true) as string);
const missing = name(false) as string;
