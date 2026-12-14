// error: tagged templates are not supported
function tag(s: string): string {
  return s;
}
const t = tag`x`;
console.log(t);
