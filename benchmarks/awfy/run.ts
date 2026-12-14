// This code is derived from the SOM benchmarks, see AUTHORS.md file.
//
// Copyright (c) 2015-2022 Stefan Marr <git@stefan-marr.de>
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
// https://github.com/smarr/are-we-fast-yet (benchmarks/JavaScript/run.js, commit 44ee62e2).

import { Benchmark } from "./benchmark.ts";
import { nowMicros, write } from "./host.ts";
import * as bounce from "./bounce.ts";
import * as cd from "./cd.ts";
import * as deltablue from "./deltablue.ts";
import * as havlak from "./havlak.ts";
import * as json from "./json.ts";
import * as list from "./list.ts";
import * as mandelbrot from "./mandelbrot.ts";
import * as nbody from "./nbody.ts";
import * as permute from "./permute.ts";
import * as queens from "./queens.ts";
import * as richards from "./richards.ts";
import * as sieve from "./sieve.ts";
import * as storage from "./storage.ts";
import * as towers from "./towers.ts";

// The JavaScript version looks the benchmark up in an object of modules
function newBenchmark(name: string): Benchmark {
  if (name === "Bounce") return bounce.newInstance();
  if (name === "CD") return cd.newInstance();
  if (name === "DeltaBlue") return deltablue.newInstance();
  if (name === "Havlak") return havlak.newInstance();
  if (name === "Json") return json.newInstance();
  if (name === "List") return list.newInstance();
  if (name === "Mandelbrot") return mandelbrot.newInstance();
  if (name === "NBody") return nbody.newInstance();
  if (name === "Permute") return permute.newInstance();
  if (name === "Queens") return queens.newInstance();
  if (name === "Richards") return richards.newInstance();
  if (name === "Sieve") return sieve.newInstance();
  if (name === "Storage") return storage.newInstance();
  if (name === "Towers") return towers.newInstance();
  throw new Error("Unknown benchmark: " + name);
}

export class Run {
  declare name: string;
  declare numIterations: number;
  declare innerIterations: number;
  declare total: number;

  constructor(name: string) {
    this.name = name;
    this.numIterations = 1;
    this.innerIterations = 1;
    this.total = 0;
  }

  reportBenchmark(): void {
    write(
      this.name + ": iterations=" + this.numIterations + " average: " +
        Math.round(this.total / this.numIterations) + "us total: " + Math.round(this.total) + "us\n\n",
    );
  }

  printResult(runTime: number): void {
    write(this.name + ": iterations=1 runtime: " + Math.round(runTime) + "us\n");
  }

  measure(bench: Benchmark): void {
    const startTime = nowMicros();
    if (!bench.innerBenchmarkLoop(this.innerIterations)) {
      throw new Error("Benchmark failed with incorrect result");
    }
    const runTime = (nowMicros() - startTime) | 0; // truncate to integer

    this.printResult(runTime);
    this.total += runTime;
  }

  doRuns(bench: Benchmark): void {
    for (let i = 0; i < this.numIterations; i += 1) {
      this.measure(bench);
    }
  }

  printTotal(): void {
    write("Total Runtime: " + this.total + "us\n");
  }

  runBenchmark(): void {
    write("Starting " + this.name + " benchmark ...\n");

    this.doRuns(newBenchmark(this.name));

    this.reportBenchmark();
    write("\n");
  }
}
