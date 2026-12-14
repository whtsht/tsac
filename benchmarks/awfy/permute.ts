// This code is derived from the SOM benchmarks, see AUTHORS.md file.
//
// Copyright (c) 2015-2016 Stefan Marr <git@stefan-marr.de>
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the 'Software'), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in
// all copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED 'AS IS', WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
// THE SOFTWARE.
//
// Ported to TypeScript for zelk from the JavaScript version in
// https://github.com/smarr/are-we-fast-yet (benchmarks/JavaScript/permute.js, commit 44ee62e2).

import { Benchmark } from "./benchmark.ts";

class Permute extends Benchmark {
  declare count: number;
  declare v: (number | undefined)[] | null;

  constructor() {
    super();
    this.count = 0;
    this.v = null;
  }

  override benchmark(): unknown {
    this.count = 0;
    this.v = new Array<number | undefined>(6).fill(0);
    this.permute(6);
    return this.count;
  }

  override verifyResult(result: unknown): boolean {
    return (result as number) === 8660;
  }

  permute(n: number): void {
    this.count += 1;
    if (n !== 0) {
      const n1 = n - 1;
      this.permute(n1);
      for (let i = n1; i >= 0; i -= 1) {
        this.swap(n1, i);
        this.permute(n1);
        this.swap(n1, i);
      }
    }
  }

  swap(i: number, j: number): void {
    const tmp = (this.v as (number | undefined)[])[i];
    (this.v as (number | undefined)[])[i] = (this.v as (number | undefined)[])[j];
    (this.v as (number | undefined)[])[j] = tmp;
  }
}

export function newInstance(): Benchmark {
  return new Permute();
}
