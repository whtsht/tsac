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
// Ported to TypeScript for tsac from the JavaScript version in
// https://github.com/smarr/are-we-fast-yet (benchmarks/JavaScript/queens.js, commit 44ee62e2).

import { Benchmark } from "./benchmark.ts";

type Flags = (boolean | undefined)[];

class Queens extends Benchmark {
  declare freeMaxs: Flags | null;
  declare freeRows: Flags | null;
  declare freeMins: Flags | null;
  declare queenRows: (number | undefined)[] | null;

  constructor() {
    super();
    this.freeMaxs = null;
    this.freeRows = null;
    this.freeMins = null;
    this.queenRows = null;
  }

  override benchmark(): unknown {
    let result = true;
    for (let i = 0; i < 10; i += 1) {
      result = result && this.queens();
    }
    return result;
  }

  override verifyResult(result: unknown): boolean {
    return result as boolean;
  }

  queens(): boolean {
    this.freeRows = new Array<boolean | undefined>(8).fill(true);
    this.freeMaxs = new Array<boolean | undefined>(16).fill(true);
    this.freeMins = new Array<boolean | undefined>(16).fill(true);
    this.queenRows = new Array<number | undefined>(8).fill(-1);

    return this.placeQueen(0);
  }

  placeQueen(c: number): boolean {
    for (let r = 0; r < 8; r += 1) {
      if (this.getRowColumn(r, c)) {
        (this.queenRows as (number | undefined)[])[r] = c;
        this.setRowColumn(r, c, false);

        if (c === 7) {
          return true;
        }

        if (this.placeQueen(c + 1)) {
          return true;
        }
        this.setRowColumn(r, c, true);
      }
    }
    return false;
  }

  getRowColumn(r: number, c: number): boolean | undefined {
    return (this.freeRows as Flags)[r] && (this.freeMaxs as Flags)[c + r] &&
      (this.freeMins as Flags)[c - r + 7];
  }

  setRowColumn(r: number, c: number, v: boolean): void {
    (this.freeRows as Flags)[r] = v;
    (this.freeMaxs as Flags)[c + r] = v;
    (this.freeMins as Flags)[c - r + 7] = v;
  }
}

export function newInstance(): Benchmark {
  return new Queens();
}
