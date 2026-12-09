// error: overloaded method signatures are not supported
interface Parser {
  parse(text: string): number;
  parse(text: string, radix: number): number;
}
const p: Parser = { parse: (text: string): number => Number(text) };
console.log(p.parse("1"));
