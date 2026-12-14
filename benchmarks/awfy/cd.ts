// Copyright (c) 2001-2010, Purdue University. All rights reserved.
// Copyright (C) 2015 Apple Inc. All rights reserved.
//
// Redistribution and use in source and binary forms, with or without
// modification, are permitted provided that the following conditions are met:
//  * Redistributions of source code must retain the above copyright
//    notice, this list of conditions and the following disclaimer.
//  * Redistributions in binary form must reproduce the above copyright
//    notice, this list of conditions and the following disclaimer in the
//    documentation and/or other materials provided with the distribution.
//  * Neither the name of the Purdue University nor the
//    names of its contributors may be used to endorse or promote products
//    derived from this software without specific prior written permission.
//
// THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
// ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
// WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
// DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER BE LIABLE FOR ANY
// DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
// (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
// LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
// ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
// (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
// SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
//
// Ported to TypeScript for zelk from the JavaScript version in
// https://github.com/smarr/are-we-fast-yet (benchmarks/JavaScript/cd.js, commit 44ee62e2).

import { Benchmark } from "./benchmark.ts";
import { Vector } from "./som.ts";
import { write } from "./host.ts";

interface Comparable<T> {
  compareTo(other: T): number;
}

class Vector2D {
  declare x: number;
  declare y: number;

  constructor(x: number, y: number) {
    this.x = x;
    this.y = y;
  }

  plus(other: Vector2D): Vector2D {
    return new Vector2D(this.x + other.x, this.y + other.y);
  }

  minus(other: Vector2D): Vector2D {
    return new Vector2D(this.x - other.x, this.y - other.y);
  }

  compareNumbers(a: number, b: number): number {
    if (a === b) {
      return 0;
    }
    if (a < b) {
      return -1;
    }
    if (a > b) {
      return 1;
    }

    // We say that NaN is smaller than non-NaN.
    if (a === a) { // eslint-disable-line no-self-compare
      return 1;
    }
    return -1;
  }

  compareTo(other: Vector2D): number {
    const result = this.compareNumbers(this.x, other.x);
    if (result) {
      return result;
    }
    return this.compareNumbers(this.y, other.y);
  }
}

class Vector3D {
  declare x: number;
  declare y: number;
  declare z: number;

  constructor(x: number, y: number, z: number) {
    this.x = x;
    this.y = y;
    this.z = z;
  }

  plus(other: Vector3D): Vector3D {
    return new Vector3D(this.x + other.x, this.y + other.y, this.z + other.z);
  }

  minus(other: Vector3D): Vector3D {
    return new Vector3D(this.x - other.x, this.y - other.y, this.z - other.z);
  }

  dot(other: Vector3D): number {
    return this.x * other.x + this.y * other.y + this.z * other.z;
  }

  squaredMagnitude(): number {
    return this.dot(this);
  }

  magnitude(): number {
    return Math.sqrt(this.squaredMagnitude());
  }

  times(amount: number): Vector3D {
    return new Vector3D(this.x * amount, this.y * amount, this.z * amount);
  }
}

class Entry<K, V> {
  declare key: K;
  declare value: V;

  constructor(key: K, value: V) {
    this.key = key;
    this.value = value;
  }
}

class InsertResult<K, V> {
  declare isNewEntry: boolean;
  declare newNode: Node<K, V> | null;
  declare oldValue: V | null;

  constructor(isNewEntry: boolean, newNode: Node<K, V> | null, oldValue: V | null) {
    this.isNewEntry = isNewEntry;
    this.newNode = newNode;
    this.oldValue = oldValue;
  }
}

function treeMinimum<K, V>(x: Node<K, V>): Node<K, V> {
  let current = x;
  while (current.left) {
    current = current.left;
  }
  return current;
}

class Node<K, V> {
  declare key: K;
  declare value: V;
  declare left: Node<K, V> | null;
  declare right: Node<K, V> | null;
  declare parent: Node<K, V> | null;
  declare color: string;

  constructor(key: K, value: V) {
    this.key = key;
    this.value = value;
    this.left = null;
    this.right = null;
    this.parent = null;
    this.color = "red";
  }

  successor(): Node<K, V> | null {
    // The JavaScript version walks up the tree from this through a local variable, which deno lint
    // reports as no-this-alias.
    // deno-lint-ignore no-this-alias
    let x: Node<K, V> = this;
    if (x.right) {
      return treeMinimum(x.right);
    }

    let y = x.parent;
    while (y && x === y.right) {
      x = y;
      y = y.parent;
    }
    return y;
  }
}

// The red-black tree properties guarantee that the nodes the JavaScript version dereferences
// without checks are non-null, and the port converts them from Node | null to Node with `as`.
class RedBlackTree<K extends Comparable<K>, V> {
  declare root: Node<K, V> | null;

  constructor() {
    this.root = null;
  }

  put(key: K, value: V): V | null {
    const insertionResult = this.treeInsert(key, value);
    if (!insertionResult.isNewEntry) {
      return insertionResult.oldValue;
    }

    let x = insertionResult.newNode as Node<K, V>;
    let y: Node<K, V> | null = null;

    while (x !== this.root && (x.parent as Node<K, V>).color === "red") {
      if (x.parent === ((x.parent as Node<K, V>).parent as Node<K, V>).left) {
        y = ((x.parent as Node<K, V>).parent as Node<K, V>).right;
        if (y && y.color === "red") {
          // Case 1
          (x.parent as Node<K, V>).color = "black";
          y.color = "black";
          ((x.parent as Node<K, V>).parent as Node<K, V>).color = "red";
          x = (x.parent as Node<K, V>).parent as Node<K, V>;
        } else {
          if (x === (x.parent as Node<K, V>).right) {
            // Case 2
            x = x.parent as Node<K, V>;
            this.leftRotate(x);
          }
          // Case 3
          (x.parent as Node<K, V>).color = "black";
          ((x.parent as Node<K, V>).parent as Node<K, V>).color = "red";
          this.rightRotate((x.parent as Node<K, V>).parent as Node<K, V>);
        }
      } else {
        // Same as "then" clause with "right" and "left" exchanged.
        y = ((x.parent as Node<K, V>).parent as Node<K, V>).left;
        if (y && y.color === "red") {
          // Case 1
          (x.parent as Node<K, V>).color = "black";
          y.color = "black";
          ((x.parent as Node<K, V>).parent as Node<K, V>).color = "red";
          x = (x.parent as Node<K, V>).parent as Node<K, V>;
        } else {
          if (x === (x.parent as Node<K, V>).left) {
            // Case 2
            x = x.parent as Node<K, V>;
            this.rightRotate(x);
          }
          // Case 3
          (x.parent as Node<K, V>).color = "black";
          ((x.parent as Node<K, V>).parent as Node<K, V>).color = "red";
          this.leftRotate((x.parent as Node<K, V>).parent as Node<K, V>);
        }
      }
    }

    (this.root as Node<K, V>).color = "black";
    return null;
  }

  remove(key: K): V | null {
    const z = this.findNode(key);
    if (!z) {
      return null;
    }

    // Y is the node to be unlinked from the tree.
    let y: Node<K, V>;
    if (!z.left || !z.right) {
      y = z;
    } else {
      y = z.successor() as Node<K, V>;
    }

    // Y is guaranteed to be non-null at this point.
    let x: Node<K, V> | null;
    if (y.left) {
      x = y.left;
    } else {
      x = y.right;
    }

    // X is the child of y which might potentially replace y in the tree. X might be null at
    // this point.
    let xParent: Node<K, V> | null;
    if (x) {
      x.parent = y.parent;
      xParent = x.parent;
    } else {
      xParent = y.parent;
    }
    if (!y.parent) {
      this.root = x;
    } else if (y === y.parent.left) {
      y.parent.left = x;
    } else {
      y.parent.right = x;
    }

    if (y !== z) {
      if (y.color === "black") {
        this.removeFixup(x, xParent);
      }

      y.parent = z.parent;
      y.color = z.color;
      y.left = z.left;
      y.right = z.right;

      if (z.left) {
        z.left.parent = y;
      }
      if (z.right) {
        z.right.parent = y;
      }
      if (z.parent) {
        if (z.parent.left === z) {
          z.parent.left = y;
        } else {
          z.parent.right = y;
        }
      } else {
        this.root = y;
      }
    } else if (y.color === "black") {
      this.removeFixup(x, xParent);
    }

    return z.value;
  }

  get(key: K): V | null {
    const node = this.findNode(key);
    if (!node) {
      return null;
    }
    return node.value;
  }

  forEach(callback: (e: Entry<K, V>) => void): void {
    if (!this.root) {
      return;
    }
    let current: Node<K, V> | null = treeMinimum(this.root);
    while (current) {
      callback(new Entry(current.key, current.value));
      current = current.successor();
    }
  }

  findNode(key: K): Node<K, V> | null {
    for (let current = this.root; current;) {
      const comparisonResult = key.compareTo(current.key);
      if (!comparisonResult) {
        return current;
      }
      if (comparisonResult < 0) {
        current = current.left;
      } else {
        current = current.right;
      }
    }
    return null;
  }

  treeInsert(key: K, value: V): InsertResult<K, V> {
    let y: Node<K, V> | null = null;
    let x = this.root;
    while (x) {
      y = x;
      const comparisonResult = key.compareTo(x.key);
      if (comparisonResult < 0) {
        x = x.left;
      } else if (comparisonResult > 0) {
        x = x.right;
      } else {
        const oldValue = x.value;
        x.value = value;
        return new InsertResult<K, V>(false, null, oldValue);
      }
    }

    const z = new Node(key, value);
    z.parent = y;
    if (!y) {
      this.root = z;
    } else if (key.compareTo(y.key) < 0) {
      y.left = z;
    } else {
      y.right = z;
    }
    return new InsertResult<K, V>(true, z, null);
  }

  leftRotate(x: Node<K, V>): Node<K, V> {
    const y = x.right as Node<K, V>;

    // Turn y's left subtree into x's right subtree.
    x.right = y.left;
    if (y.left) {
      y.left.parent = x;
    }

    // Link x's parent to y.
    y.parent = x.parent;
    if (!x.parent) {
      this.root = y;
    } else if (x === x.parent.left) {
      x.parent.left = y;
    } else {
      x.parent.right = y;
    }

    // Put x on y's left.
    y.left = x;
    x.parent = y;

    return y;
  }

  rightRotate(y: Node<K, V>): Node<K, V> {
    const x = y.left as Node<K, V>;

    // Turn x's right subtree into y's left subtree.
    y.left = x.right;
    if (x.right) {
      x.right.parent = y;
    }

    // Link y's parent to x;
    x.parent = y.parent;
    if (!y.parent) {
      this.root = x;
    } else if (y === y.parent.left) {
      y.parent.left = x;
    } else {
      y.parent.right = x;
    }

    x.right = y;
    y.parent = x;

    return x;
  }

  removeFixup(x: Node<K, V> | null, xParent: Node<K, V> | null): void {
    let w: Node<K, V> | null = null;
    while (x !== this.root && (!x || x.color === "black")) {
      if (x === (xParent as Node<K, V>).left) {
        // Note: the text points out that w cannot be null. The reason is not obvious from
        // simply looking at the code; it comes about from the properties of the red-black
        // tree.
        w = (xParent as Node<K, V>).right as Node<K, V>;
        if (w.color === "red") {
          // Case 1
          w.color = "black";
          (xParent as Node<K, V>).color = "red";
          this.leftRotate(xParent as Node<K, V>);
          w = (xParent as Node<K, V>).right as Node<K, V>;
        }
        if (
          (!w.left || w.left.color === "black") &&
          (!w.right || w.right.color === "black")
        ) {
          // Case 2
          w.color = "red";
          x = xParent;
          xParent = (x as Node<K, V>).parent;
        } else {
          if (!w.right || w.right.color === "black") {
            // Case 3
            (w.left as Node<K, V>).color = "black";
            w.color = "red";
            this.rightRotate(w);
            w = (xParent as Node<K, V>).right as Node<K, V>;
          }
          // Case 4
          w.color = (xParent as Node<K, V>).color;
          (xParent as Node<K, V>).color = "black";
          if (w.right) {
            w.right.color = "black";
          }
          this.leftRotate(xParent as Node<K, V>);
          x = this.root;
          xParent = (x as Node<K, V>).parent;
        }
      } else {
        // Same as "then" clause with "right" and "left" exchanged.
        w = (xParent as Node<K, V>).left as Node<K, V>;
        if (w.color === "red") {
          // Case 1
          w.color = "black";
          (xParent as Node<K, V>).color = "red";
          this.rightRotate(xParent as Node<K, V>);
          w = (xParent as Node<K, V>).left as Node<K, V>;
        }
        if (
          (!w.right || w.right.color === "black") &&
          (!w.left || w.left.color === "black")
        ) {
          // Case 2
          w.color = "red";
          x = xParent;
          xParent = (x as Node<K, V>).parent;
        } else {
          if (!w.left || w.left.color === "black") {
            // Case 3
            (w.right as Node<K, V>).color = "black";
            w.color = "red";
            this.leftRotate(w);
            w = (xParent as Node<K, V>).left as Node<K, V>;
          }
          // Case 4
          w.color = (xParent as Node<K, V>).color;
          (xParent as Node<K, V>).color = "black";
          if (w.left) {
            w.left.color = "black";
          }
          this.rightRotate(xParent as Node<K, V>);
          x = this.root;
          xParent = (x as Node<K, V>).parent;
        }
      }
    }
    if (x) {
      x.color = "black";
    }
  }
}

class CallSign {
  declare value: number;

  constructor(value: number) {
    this.value = value;
  }

  compareTo(other: CallSign): number {
    return this.value === other.value ? 0 : this.value < other.value ? -1 : 1;
  }
}

class Collision {
  declare aircraftA: CallSign;
  declare aircraftB: CallSign;
  declare position: Vector3D;

  constructor(aircraftA: CallSign, aircraftB: CallSign, position: Vector3D) {
    this.aircraftA = aircraftA;
    this.aircraftB = aircraftB;
    this.position = position;
  }
}

const MIN_X = 0;
const MIN_Y = 0;
const MAX_X = 1000;
const MAX_Y = 1000;
const MIN_Z = 0;
const MAX_Z = 10;
const PROXIMITY_RADIUS = 1;
const GOOD_VOXEL_SIZE = PROXIMITY_RADIUS * 2;

function isInVoxel(voxel: Vector2D, motion: Motion): boolean {
  if (
    voxel.x > MAX_X ||
    voxel.x < MIN_X ||
    voxel.y > MAX_Y ||
    voxel.y < MIN_Y
  ) {
    return false;
  }

  const init = motion.posOne;
  const fin = motion.posTwo;

  const vS = GOOD_VOXEL_SIZE;
  const r = PROXIMITY_RADIUS / 2;

  const vX = voxel.x;
  const x0 = init.x;
  const xv = fin.x - init.x;

  const vY = voxel.y;
  const y0 = init.y;
  const yv = fin.y - init.y;

  let lowX = (vX - r - x0) / xv;
  let highX = (vX + vS + r - x0) / xv;

  if (xv < 0) {
    const tmp = lowX;
    lowX = highX;
    highX = tmp;
  }

  let lowY = (vY - r - y0) / yv;
  let highY = (vY + vS + r - y0) / yv;

  if (yv < 0) {
    const tmp = lowY;
    lowY = highY;
    highY = tmp;
  }

  return (((xv === 0 && vX <= x0 + r && x0 - r <= vX + vS) /* no motion in x */ ||
    ((lowX <= 1 && 1 <= highX) || (lowX <= 0 && 0 <= highX) ||
      (0 <= lowX && highX <= 1))) &&
    ((yv === 0 && vY <= y0 + r && y0 - r <= vY + vS) ||
      /* no motion in y */ ((lowY <= 1 && 1 <= highY) || (lowY <= 0 && 0 <= highY) ||
        (0 <= lowY && highY <= 1))) &&
    (xv === 0 || yv === 0 /* no motion in x or y or both */ ||
      (lowY <= highX && highX <= highY) ||
      (lowY <= lowX && lowX <= highY) ||
      (lowX <= lowY && highY <= highX)));
}

function putIntoMap(voxelMap: RedBlackTree<Vector2D, Vector<Motion>>, voxel: Vector2D, motion: Motion): void {
  let vec = voxelMap.get(voxel);
  if (!vec) {
    vec = new Vector<Motion>();
    voxelMap.put(voxel, vec);
  }
  vec.append(motion);
}

const horizontal = new Vector2D(GOOD_VOXEL_SIZE, 0);
const vertical = new Vector2D(0, GOOD_VOXEL_SIZE);

function recurse(
  voxelMap: RedBlackTree<Vector2D, Vector<Motion>>,
  seen: RedBlackTree<Vector2D, boolean>,
  nextVoxel: Vector2D,
  motion: Motion,
): void {
  if (!isInVoxel(nextVoxel, motion)) {
    return;
  }
  if (seen.put(nextVoxel, true)) {
    return;
  }

  putIntoMap(voxelMap, nextVoxel, motion);

  recurse(voxelMap, seen, nextVoxel.minus(horizontal), motion);
  recurse(voxelMap, seen, nextVoxel.plus(horizontal), motion);
  recurse(voxelMap, seen, nextVoxel.minus(vertical), motion);
  recurse(voxelMap, seen, nextVoxel.plus(vertical), motion);
  recurse(voxelMap, seen, nextVoxel.minus(horizontal).minus(vertical), motion);
  recurse(voxelMap, seen, nextVoxel.minus(horizontal).plus(vertical), motion);
  recurse(voxelMap, seen, nextVoxel.plus(horizontal).minus(vertical), motion);
  recurse(voxelMap, seen, nextVoxel.plus(horizontal).plus(vertical), motion);
}

function voxelHash(position: Vector3D): Vector2D {
  // eslint-disable-next-line no-bitwise
  const xDiv = (position.x / GOOD_VOXEL_SIZE) | 0;
  // eslint-disable-next-line no-bitwise
  const yDiv = (position.y / GOOD_VOXEL_SIZE) | 0;

  // The JavaScript version calls the constructor without arguments, which leaves x and y undefined
  // until the next two statements assign them. The port passes 0 so that the fields are numbers.
  const result = new Vector2D(0, 0);
  result.x = GOOD_VOXEL_SIZE * xDiv;
  result.y = GOOD_VOXEL_SIZE * yDiv;

  if (position.x < 0) {
    result.x -= GOOD_VOXEL_SIZE;
  }

  if (position.y < 0) {
    result.y -= GOOD_VOXEL_SIZE;
  }

  return result;
}

function drawMotionOnVoxelMap(voxelMap: RedBlackTree<Vector2D, Vector<Motion>>, motion: Motion): void {
  const seen = new RedBlackTree<Vector2D, boolean>();
  recurse(voxelMap, seen, voxelHash(motion.posOne), motion);
}

function reduceCollisionSet(motions: Vector<Motion>): Vector<Vector<Motion>> {
  const voxelMap = new RedBlackTree<Vector2D, Vector<Motion>>();
  motions.forEach((motion) => drawMotionOnVoxelMap(voxelMap, motion));

  const result = new Vector<Vector<Motion>>();
  voxelMap.forEach((e) => {
    if (e.value.size() > 1) {
      result.append(e.value);
    }
  });
  return result;
}

class Motion {
  declare callsign: CallSign;
  declare posOne: Vector3D;
  declare posTwo: Vector3D;

  constructor(callsign: CallSign, posOne: Vector3D, posTwo: Vector3D) {
    this.callsign = callsign;
    this.posOne = posOne;
    this.posTwo = posTwo;
  }

  delta(): Vector3D {
    return this.posTwo.minus(this.posOne);
  }

  findIntersection(other: Motion): Vector3D | null {
    const init1 = this.posOne;
    const init2 = other.posOne;
    const vec1 = this.delta();
    const vec2 = other.delta();
    const radius = PROXIMITY_RADIUS;

    // this test is not geometrical 3-d intersection test, it takes the fact that the aircraft move
    // into account ; so it is more like a 4d test
    // (it assumes that both of the aircraft have a constant speed over the tested interval)

    // we thus have two points,
    // each of them moving on its line segment at constant speed ; we are looking
    // for times when the distance between these two points is smaller than r

    // vec1 is vector of aircraft 1
    // vec2 is vector of aircraft 2

    // a = (V2 - V1)^T * (V2 - V1)
    const a = vec2.minus(vec1).squaredMagnitude();

    if (a !== 0) {
      // we are first looking for instances of time when the planes are exactly r from each other
      // at least one plane is moving ; if the planes are moving in parallel,
      // they do not have constant speed

      // if the planes are moving in parallel, then
      //   if the faster starts behind the slower, we can have 2, 1, or 0 solutions
      //   if the faster plane starts in front of the slower, we can have 0 or 1 solutions

      // if the planes are not moving in parallel, then

      // point P1 = I1 + vV1
      // point P2 = I2 + vV2
      //   - looking for v, such that dist(P1,P2) = || P1 - P2 || = r

      // it follows that || P1 - P2 || = sqrt( < P1-P2, P1-P2 > )
      //   0 = -r^2 + < P1 - P2, P1 - P2 >
      //  from properties of dot product
      //   0 = -r^2 + <I1-I2,I1-I2> + v * 2<I1-I2, V1-V2> + v^2 *<V1-V2,V1-V2>
      //   so we calculate a, b, c - and solve the quadratic equation
      //   0 = c + bv + av^2

      // b = 2 * <I1-I2, V1-V2>
      const b = 2 * init1.minus(init2).dot(vec1.minus(vec2));

      // c = -r^2 + (I2 - I1)^T * (I2 - I1)
      const c = -radius * radius + init2.minus(init1).squaredMagnitude();

      const discr = b * b - 4 * a * c;
      if (discr < 0) {
        return null;
      }

      const v1 = (-b - Math.sqrt(discr)) / (2 * a);
      const v2 = (-b + Math.sqrt(discr)) / (2 * a);

      if (
        v1 <= v2 && ((v1 <= 1 && 1 <= v2) ||
          (v1 <= 0 && 0 <= v2) ||
          (0 <= v1 && v2 <= 1))
      ) {
        // Pick a good "time" at which to report the collision.
        let v: number;
        if (v1 <= 0) {
          // The collision started before this frame. Report it at the start of the frame.
          v = 0;
        } else {
          // The collision started during this frame. Report it at that moment.
          v = v1;
        }

        const result1 = init1.plus(vec1.times(v));
        const result2 = init2.plus(vec2.times(v));

        const result = result1.plus(result2).times(0.5);
        if (
          result.x >= MIN_X &&
          result.x <= MAX_X &&
          result.y >= MIN_Y &&
          result.y <= MAX_Y &&
          result.z >= MIN_Z &&
          result.z <= MAX_Z
        ) {
          return result;
        }
      }

      return null;
    }

    // the planes have the same speeds and are moving in parallel (or they are not moving at all)
    // they  thus have the same distance all the time ; we calculate it from the initial point

    // dist = || i2 - i1 || = sqrt(  ( i2 - i1 )^T * ( i2 - i1 ) )
    const dist = init2.minus(init1).magnitude();
    if (dist <= radius) {
      return init1.plus(init2).times(0.5);
    }

    return null;
  }
}

class CollisionDetector {
  declare state: RedBlackTree<CallSign, Vector3D>;

  constructor() {
    this.state = new RedBlackTree<CallSign, Vector3D>();
  }

  handleNewFrame(frame: Vector<Aircraft>): Vector<Collision> {
    const motions = new Vector<Motion>();
    const seen = new RedBlackTree<CallSign, boolean>();

    frame.forEach((aircraft) => {
      let oldPosition = this.state.put(aircraft.callsign, aircraft.position);
      const newPosition = aircraft.position;
      seen.put(aircraft.callsign, true);

      if (!oldPosition) {
        // Treat newly introduced aircraft as if they were stationary.
        oldPosition = newPosition;
      }
      motions.append(new Motion(aircraft.callsign, oldPosition, newPosition));
    });

    // Remove aircraft that are no longer present.
    const toRemove = new Vector<CallSign>();
    this.state.forEach((e) => {
      if (!seen.get(e.key)) {
        toRemove.append(e.key);
      }
    });

    toRemove.forEach((e) => this.state.remove(e));

    const allReduced = reduceCollisionSet(motions);
    const collisions = new Vector<Collision>();

    allReduced.forEach((reduced) => {
      for (let i = 0; i < reduced.size(); i += 1) {
        // The indices are below size(), so at returns written elements.
        const motion1 = reduced.at(i) as Motion;
        for (let j = i + 1; j < reduced.size(); j += 1) {
          const motion2 = reduced.at(j) as Motion;
          const collision = motion1.findIntersection(motion2);
          if (collision) {
            collisions.append(new Collision(motion1.callsign, motion2.callsign, collision));
          }
        }
      }
    });

    return collisions;
  }
}
class Aircraft {
  declare callsign: CallSign;
  declare position: Vector3D;

  constructor(callsign: CallSign, position: Vector3D) {
    this.callsign = callsign;
    this.position = position;
  }
}

class Simulator {
  declare aircraft: Vector<CallSign>;

  constructor(numAircraft: number) {
    this.aircraft = new Vector<CallSign>();
    for (let i = 0; i < numAircraft; i += 1) {
      this.aircraft.append(new CallSign(i));
    }
  }

  simulate(time: number): Vector<Aircraft> {
    const frame = new Vector<Aircraft>();
    for (let i = 0; i < this.aircraft.size(); i += 2) {
      // The benchmark uses even numbers of aircraft, so i + 1 is below size() and at returns written
      // elements.
      frame.append(
        new Aircraft(
          this.aircraft.at(i) as CallSign,
          new Vector3D(time, Math.cos(time) * 2 + i * 3, 10),
        ),
      );
      frame.append(
        new Aircraft(
          this.aircraft.at(i + 1) as CallSign,
          new Vector3D(time, Math.sin(time) * 2 + i * 3, 10),
        ),
      );
    }
    return frame;
  }
}

class CD extends Benchmark {
  cd(numAircrafts: number): number {
    const numFrames = 200;
    const simulator = new Simulator(numAircrafts);
    const detector = new CollisionDetector();

    let actualCollisions = 0;
    for (let i = 0; i < numFrames; i += 1) {
      const time = i / 10;
      const collisions = detector.handleNewFrame(simulator.simulate(time));
      actualCollisions += collisions.size();
    }
    return actualCollisions;
  }

  override verifyResult(actualCollisions: unknown, numAircrafts: number): boolean {
    if (numAircrafts === 1000) return (actualCollisions as number) === 14484;
    if (numAircrafts === 500) return (actualCollisions as number) === 14484;
    if (numAircrafts === 250) return (actualCollisions as number) === 10830;
    if (numAircrafts === 200) return (actualCollisions as number) === 8655;
    if (numAircrafts === 100) return (actualCollisions as number) === 4305;
    if (numAircrafts === 10) return (actualCollisions as number) === 390;
    if (numAircrafts === 2) return (actualCollisions as number) === 42;

    write("No verification result for " + numAircrafts + " found");
    write("Result is: " + (actualCollisions as number));
    return false;
  }

  override innerBenchmarkLoop(innerIterations: number): boolean {
    return this.verifyResult(this.cd(innerIterations), innerIterations);
  }
}

export function newInstance(): Benchmark {
  return new CD();
}
