// A template literal converts each substitution with ToString and concatenates the parts.
class Point {
  declare x: number;
  declare y: number;
  constructor(x: number, y: number) {
    this.x = x;
    this.y = y;
  }
  toString(): string {
    return `(${this.x}, ${this.y})`;
  }
}

function describe(name: string | undefined, n: number, ok: boolean): string {
  return `${name}: ${n} ${ok}`;
}

const n = 3;
console.log(`plain`);
console.log(``);
console.log(`a${n}b${"x"}c`);
console.log(`${n}${n * 2}`);
console.log(`${-0} ${1 / 3} ${null} ${undefined} ${true}`);
console.log(`${new Point(1, 2)}`);
console.log(describe("a", 1.5, true));
console.log(describe(undefined, 0 / 0, false));

// Substitutions nest templates and braces.
console.log(`x${`in${n + 1}ner`}y`);
console.log(`{${{ v: 2 }.v}}`);
const f = (s: string): string => `<${s}>`;
console.log(`${f(`${n}`)}${[1, 2].length}`);

// Escapes and line terminators.
console.log(`a\`b\${c}\\d\t\x41B\u{1F600}`);
console.log(`line1
line2`);
console.log(`$ {} $${n} {${n}}`);
