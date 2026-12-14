// deno-fmt-ignore-file
interface Point {
  x: number
  y: number
}

type Pair = {
  first: string
  second: number
}

class Counter {
  count: number
  label: string
  static zero = 0
  constructor(label: string) {
    this.count = Counter.zero
    this.label = label
  }
  inc(): void {
    this.count += 1
  }
}

function early(c: Counter): void {
  return
  c.inc()
}

function sum(xs: number[]): number {
  let s = 0
  for (const x of xs) {
    if (x < 0) continue
    if (x > 100) break
    s += x
  }
  return s
}

const p: Point = { x: 1, y: 2 }
const q: Pair = { first: "a", second: 3 }
const c = new Counter("c")
c.inc()
c.inc()
console.log(p.x + p.y, q.first, q.second, c.label, c.count)
early(c)
console.log(c.count)
console.log(sum([1, -2, 3, 200, 4]))

let a = 1
let b = 2
a
++b
console.log(a, b)

const total = a +
  b
console.log(total)
const twice = (n: number): number => n * 2
const r = twice
(5)
console.log(r)
if (a === 1) { console.log("one") }
console.log("end")