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
// https://github.com/smarr/are-we-fast-yet (benchmarks/JavaScript/towers.js, commit 44ee62e2).

import { Benchmark } from "./benchmark.ts";

class TowersDisk {
  declare size: number;
  declare next: TowersDisk | null | undefined;

  constructor(size: number) {
    this.size = size;
    this.next = null;
  }
}

// A pile that has never been pushed to is a hole of piles, which reads as undefined
type Piles = (TowersDisk | null | undefined)[];

class Towers extends Benchmark {
  declare piles: Piles | null;
  declare movesDone: number;

  constructor() {
    super();
    this.piles = null;
    this.movesDone = 0;
  }

  override benchmark(): unknown {
    this.piles = new Array<TowersDisk | null | undefined>(3);
    this.buildTowerAt(0, 13);
    this.movesDone = 0;
    this.moveDisks(13, 0, 1);
    return this.movesDone;
  }

  override verifyResult(result: unknown): boolean {
    return 8191 === (result as number);
  }

  pushDisk(disk: TowersDisk, pile: number): void {
    const top = (this.piles as Piles)[pile];
    if (top && disk.size >= top.size) {
      throw new Error("Cannot put a big disk on a smaller one");
    }

    disk.next = top;
    (this.piles as Piles)[pile] = disk;
  }

  popDiskFrom(pile: number): TowersDisk {
    const top = (this.piles as Piles)[pile];
    if (top === null) {
      throw new Error("Attempting to remove a disk from an empty pile");
    }

    (this.piles as Piles)[pile] = (top as TowersDisk).next;
    (top as TowersDisk).next = null;
    return top as TowersDisk;
  }

  moveTopDisk(fromPile: number, toPile: number): void {
    this.pushDisk(this.popDiskFrom(fromPile), toPile);
    this.movesDone += 1;
  }

  buildTowerAt(pile: number, disks: number): void {
    for (let i = disks; i >= 0; i -= 1) {
      this.pushDisk(new TowersDisk(i), pile);
    }
  }

  moveDisks(disks: number, fromPile: number, toPile: number): void {
    if (disks === 1) {
      this.moveTopDisk(fromPile, toPile);
    } else {
      const otherPile = (3 - fromPile) - toPile;
      this.moveDisks(disks - 1, fromPile, otherPile);
      this.moveTopDisk(fromPile, toPile);
      this.moveDisks(disks - 1, otherPile, toPile);
    }
  }
}

export function newInstance(): Benchmark {
  return new Towers();
}
