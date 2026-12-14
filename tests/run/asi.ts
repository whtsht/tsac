// deno-fmt-ignore-file
// Automatic semicolon insertion (ECMA-262 §12.10).
type Pair = { a: number
  b: string }

interface Point {
  x: number
  y: number
  norm(): number
}

class Counter {
  static start = 10
  count: number
  constructor() {
    this.count = Counter.start
  }
  add(n: number): void {
    this.count += n
  }
}

function sign(x: number): string | undefined {
  if (x < 0) return "negative"
  if (x === 0) {
    return
      "unreachable"
  }
  return "positive"
}

function show(x: number): void {
  if (x > 1) return
  console.log("show", x)
}

const pair: Pair = { a: 1, b: "one" }
const p: Point = { x: 3, y: 4, norm: (): number => 5 }
console.log(pair.a, pair.b, p.x, p.y, p.norm())
const c = new Counter()
c.add(2)
console.log(c.count)
console.log(sign(-1))
console.log(sign(0))
console.log(sign(1))
show(1)
show(2)
for (const x of [1, 2, 3, 4, 5]) {
  if (x === 2) continue
  if (x === 4) break
  console.log("loop", x)
}
let i = 1
let j = 1
i
++j
i++
console.log(i, j)
let k = 2
const m = k
-1
console.log(k, m)
{ console.log("block") }
console.log("end")