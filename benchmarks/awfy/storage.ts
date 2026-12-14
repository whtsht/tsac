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
// https://github.com/smarr/are-we-fast-yet (benchmarks/JavaScript/storage.js, commit 44ee62e2).

import { Benchmark } from "./benchmark.ts";
import { Random } from "./som.ts";

class Storage extends Benchmark {
  declare count: number;

  constructor() {
    super();
    this.count = 0;
  }

  override benchmark(): unknown {
    const random = new Random();
    this.count = 0;
    this.buildTreeDepth(7, random);
    return this.count;
  }

  override verifyResult(result: unknown): boolean {
    return 5461 === (result as number);
  }

  // The leaves are arrays of holes and the inner nodes arrays of subtrees, so the elements are unknown
  buildTreeDepth(depth: number, random: Random): unknown[] {
    this.count += 1;
    if (depth === 1) {
      return new Array<unknown>((random.next() % 10) + 1);
    }
    const arr = new Array<unknown>(4);
    for (let i = 0; i < 4; i += 1) {
      arr[i] = this.buildTreeDepth(depth - 1, random);
    }
    return arr;
  }
}

export function newInstance(): Benchmark {
  return new Storage();
}
