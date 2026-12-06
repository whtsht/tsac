// Adapted based on SOM and Java benchmark.
//  Copyright 2011 Google Inc.
//
//      Licensed under the Apache License, Version 2.0 (the "License");
//  you may not use this file except in compliance with the License.
//      You may obtain a copy of the License at
//
//  http://www.apache.org/licenses/LICENSE-2.0
//
//  Unless required by applicable law or agreed to in writing, software
//  distributed under the License is distributed on an "AS IS" BASIS,
//      WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
//      See the License for the specific language governing permissions and
//          limitations under the License.
//
// Ported to TypeScript for tsac from the JavaScript version in
// https://github.com/smarr/are-we-fast-yet (benchmarks/JavaScript/havlak.js, commit 44ee62e2).

import { Benchmark } from "./benchmark.ts";
import { write } from "./host.ts";
import { IdentityDictionary, IdentitySet, Set, Vector } from "./som.ts";

class BasicBlock {
  declare name: number;
  declare inEdges: Vector<BasicBlock>;
  declare outEdges: Vector<BasicBlock>;

  constructor(name: number) {
    this.name = name;
    this.inEdges = new Vector<BasicBlock>(2);
    this.outEdges = new Vector<BasicBlock>(2);
  }

  getInEdges(): Vector<BasicBlock> {
    return this.inEdges;
  }

  getOutEdges(): Vector<BasicBlock> {
    return this.outEdges;
  }

  getNumPred(): number {
    return this.inEdges.size();
  }

  addOutEdge(to: BasicBlock): void {
    return this.outEdges.append(to);
  }

  addInEdge(from: BasicBlock): void {
    return this.inEdges.append(from);
  }

  customHash(): number {
    return this.name;
  }
}

// The JavaScript version defines BasicBlockEdge as a constructor function that is called with new.
class BasicBlockEdge {
  declare from: BasicBlock;
  declare to: BasicBlock;

  constructor(cfg: ControlFlowGraph, fromName: number, toName: number) {
    this.from = cfg.createNode(fromName);
    this.to = cfg.createNode(toName);

    this.from.addOutEdge(this.to);
    this.to.addInEdge(this.from);

    cfg.addEdge(this);
  }
}

class ControlFlowGraph {
  declare startNode: BasicBlock | null;
  declare basicBlockMap: Vector<BasicBlock>;
  declare edgeList: Vector<BasicBlockEdge>;

  constructor() {
    this.startNode = null;
    this.basicBlockMap = new Vector<BasicBlock>();
    this.edgeList = new Vector<BasicBlockEdge>();
  }

  createNode(name: number): BasicBlock {
    let node: BasicBlock;
    if (this.basicBlockMap.at(name)) {
      node = this.basicBlockMap.at(name) as BasicBlock;
    } else {
      node = new BasicBlock(name);
      this.basicBlockMap.atPut(name, node);
    }

    if (this.getNumNodes() === 1) {
      this.startNode = node;
    }
    return node;
  }

  addEdge(edge: BasicBlockEdge): void {
    this.edgeList.append(edge);
  }

  getNumNodes(): number {
    return this.basicBlockMap.size();
  }

  getStartBasicBlock(): BasicBlock | null {
    return this.startNode;
  }

  getBasicBlocks(): Vector<BasicBlock> {
    return this.basicBlockMap;
  }
}

class SimpleLoop {
  declare isReducible: boolean;
  declare parent: SimpleLoop | null;
  declare isRoot_: boolean;
  declare nestingLevel: number;
  declare depthLevel: number;
  declare basicBlocks: IdentitySet<BasicBlock>;
  declare children: IdentitySet<SimpleLoop>;
  declare header: BasicBlock | null;
  // The JavaScript version assigns counter only in setCounter, so it is undefined until then.
  declare counter: number | undefined;

  constructor(bb: BasicBlock | null, isReducible: boolean) {
    this.isReducible = isReducible;
    this.parent = null;
    this.isRoot_ = false;
    this.nestingLevel = 0;
    this.depthLevel = 0;
    this.basicBlocks = new IdentitySet<BasicBlock>();
    this.children = new IdentitySet<SimpleLoop>();

    if (bb) {
      this.basicBlocks.add(bb);
    }
    this.header = bb;
  }

  addNode(bb: BasicBlock): void {
    this.basicBlocks.add(bb);
  }

  addChildLoop(loop: SimpleLoop): void {
    this.children.add(loop);
  }

  // Getters/Setters
  getChildren(): IdentitySet<SimpleLoop> {
    return this.children;
  }

  getParent(): SimpleLoop | null {
    return this.parent;
  }

  getNestingLevel(): number {
    return this.nestingLevel;
  }

  isRoot(): boolean {
    return this.isRoot_;
  }

  setParent(parent: SimpleLoop): void {
    this.parent = parent;
    this.parent.addChildLoop(this);
  }

  setIsRoot(): void {
    this.isRoot_ = true;
  }

  setCounter(value: number): void {
    this.counter = value;
  }

  setNestingLevel(level: number): void {
    this.nestingLevel = level;
    if (level === 0) {
      this.setIsRoot();
    }
  }

  setDepthLevel(level: number): void {
    this.depthLevel = level;
  }
}

class LoopStructureGraph {
  declare loopCounter: number;
  declare loops: Vector<SimpleLoop>;
  declare root: SimpleLoop;

  constructor() {
    this.loopCounter = 0;
    this.loops = new Vector<SimpleLoop>();
    this.root = new SimpleLoop(null, true);
    this.root.setNestingLevel(0);
    this.root.setCounter(this.loopCounter);
    this.loopCounter += 1;
    this.loops.append(this.root);
  }

  createNewLoop(bb: BasicBlock, isReducible: boolean): SimpleLoop {
    const loop = new SimpleLoop(bb, isReducible);
    loop.setCounter(this.loopCounter);
    this.loopCounter += 1;
    this.loops.append(loop);
    return loop;
  }

  calculateNestingLevel(): void {
    // link up all 1st level loops to artificial root node.
    this.loops.forEach((liter) => {
      if (!liter.isRoot()) {
        if (!liter.getParent()) {
          liter.setParent(this.root);
        }
      }
    });

    // recursively traverse the tree and assign levels.
    this.calculateNestingLevelRec(this.root, 0);
  }

  calculateNestingLevelRec(loop: SimpleLoop, depth: number): void {
    loop.setDepthLevel(depth);
    loop.getChildren().forEach((liter) => {
      this.calculateNestingLevelRec(liter, depth + 1);

      loop.setNestingLevel(
        Math.max(
          loop.getNestingLevel(),
          1 + liter.getNestingLevel(),
        ),
      );
    });
  }

  getNumLoops(): number {
    return this.loops.size();
  }
}

// The JavaScript version assigns the fields only in initNode, so they are undefined until then.
class UnionFindNode {
  declare parent: UnionFindNode | undefined;
  declare bb: BasicBlock | undefined;
  declare dfsNumber: number | undefined;
  declare loop: SimpleLoop | null | undefined;

  // Initialize this node.
  initNode(bb: BasicBlock, dfsNumber: number): void {
    this.parent = this;
    this.bb = bb;
    this.dfsNumber = dfsNumber;
    this.loop = null;
  }

  // Union/Find Algorithm - The find routine.
  //
  // Implemented with Path Compression (inner loops are only
  // visited and collapsed once, however, deep nests would still
  // result in significant traversals).
  //
  findSet(): UnionFindNode {
    const nodeList = new Vector<UnionFindNode>();
    // deno-lint-ignore no-this-alias -- The JavaScript version assigns this to a local variable.
    let node: UnionFindNode = this;

    while (node !== node.parent) {
      if (node.parent !== (node.parent as UnionFindNode).parent) {
        nodeList.append(node);
      }
      node = node.parent as UnionFindNode;
    }

    // Path Compression, all nodes' parents point to the 1st level parent.
    nodeList.forEach((iter) => iter.union(this.parent as UnionFindNode));
    return node;
  }

  // Union/Find Algorithm - The union routine.
  //
  // Trivial. Assigning parent pointer is enough,
  // we rely on path compression.
  //
  union(basicBlock: UnionFindNode): void {
    this.parent = basicBlock;
  }

  // Getters/Setters
  //
  getBb(): BasicBlock | undefined {
    return this.bb;
  }

  getLoop(): SimpleLoop | null | undefined {
    return this.loop;
  }

  getDfsNumber(): number {
    return this.dfsNumber as number;
  }

  setLoop(loop: SimpleLoop): void {
    this.loop = loop;
  }
}

const UNVISITED = 2147483647; // Marker for uninitialized nodes.
const MAXNONBACKPREDS = 32 * 1024; // Safeguard against pathological algorithm behavior.

type BasicBlockClass = "BB_NONHEADER" | "BB_DEAD" | "BB_REDUCIBLE" | "BB_SELF" | "BB_IRREDUCIBLE";

class HavlakLoopFinder {
  declare nonBackPreds: Vector<Set<number>>;
  declare backPreds: Vector<Vector<number>>;
  declare number: IdentityDictionary<BasicBlock, number>;
  declare maxSize: number;
  declare header: (number | undefined)[] | null;
  declare type: (BasicBlockClass | undefined)[] | null;
  declare last: (number | undefined)[] | null;
  declare nodes: (UnionFindNode | undefined)[] | null;
  declare cfg: ControlFlowGraph;
  declare lsg: LoopStructureGraph;

  constructor(cfg: ControlFlowGraph, lsg: LoopStructureGraph) {
    this.nonBackPreds = new Vector<Set<number>>();
    this.backPreds = new Vector<Vector<number>>();
    this.number = new IdentityDictionary<BasicBlock, number>();
    this.maxSize = 0;

    this.header = null;
    this.type = null;
    this.last = null;
    this.nodes = null;

    this.cfg = cfg;
    this.lsg = lsg;
  }

  // As described in the paper, determine whether a node 'w' is a
  // "true" ancestor for node 'v'.
  //
  // Dominance can be tested quickly using a pre-order trick
  // for depth-first spanning trees. This is why DFS is the first
  // thing we run below.
  isAncestor(w: number, v: number): boolean {
    return w <= v && v <= ((this.last as (number | undefined)[])[w] as number);
  }

  // DFS - Depth-First-Search
  //
  // DESCRIPTION:
  // Simple depth first traversal along out edges with node numbering.
  doDFS(currentNode: BasicBlock, current: number): number {
    ((this.nodes as (UnionFindNode | undefined)[])[current] as UnionFindNode).initNode(currentNode, current);
    this.number.atPut(currentNode, current);

    let lastId = current;
    const outerBlocks = currentNode.getOutEdges();

    for (let i = 0; i < outerBlocks.size(); i += 1) {
      const target = outerBlocks.at(i) as BasicBlock;
      if (this.number.at(target) === UNVISITED) {
        lastId = this.doDFS(target, lastId + 1);
      }
    }

    (this.last as (number | undefined)[])[current] = lastId;
    return lastId;
  }

  initAllNodes(): void {
    // Step a:
    //   - initialize all nodes as unvisited.
    //   - depth-first traversal and numbering.
    //   - unreached BB's are marked as dead.
    this.cfg.getBasicBlocks().forEach(
      (bb) => {
        this.number.atPut(bb, UNVISITED);
      },
    );

    this.doDFS(this.cfg.getStartBasicBlock() as BasicBlock, 0);
  }

  identifyEdges(size: number): void {
    // Step b:
    //   - iterate over all nodes.
    //
    //   A backedge comes from a descendant in the DFS tree, and non-backedges
    //   from non-descendants (following Tarjan).
    //
    //   - check incoming edges 'v' and add them to either
    //     - the list of backedges (backPreds) or
    //     - the list of non-backedges (nonBackPreds)
    for (let w = 0; w < size; w += 1) {
      (this.header as (number | undefined)[])[w] = 0;
      (this.type as (BasicBlockClass | undefined)[])[w] = "BB_NONHEADER";

      const nodeW = ((this.nodes as (UnionFindNode | undefined)[])[w] as UnionFindNode).getBb();
      if (!nodeW) {
        (this.type as (BasicBlockClass | undefined)[])[w] = "BB_DEAD";
      } else {
        this.processEdges(nodeW, w);
      }
    }
  }

  processEdges(nodeW: BasicBlock, w: number): void {
    if (nodeW.getNumPred() > 0) {
      nodeW.getInEdges().forEach((nodeV) => {
        const v = this.number.at(nodeV) as number;
        if (v !== UNVISITED) {
          if (this.isAncestor(w, v)) {
            (this.backPreds.at(w) as Vector<number>).append(v);
          } else {
            (this.nonBackPreds.at(w) as Set<number>).add(v);
          }
        }
      });
    }
  }

  // Find loops and build loop forest using Havlak's algorithm, which
  // is derived from Tarjan. Variable names and step numbering has
  // been chosen to be identical to the nomenclature in Havlak's
  // paper (which, in turn, is similar to the one used by Tarjan).
  findLoops(): void {
    if (!this.cfg.getStartBasicBlock()) {
      return;
    }

    const size = this.cfg.getNumNodes();

    this.nonBackPreds.removeAll();
    this.backPreds.removeAll();
    this.number.removeAll();
    if (size > this.maxSize) {
      this.header = new Array<number | undefined>(size);
      this.type = new Array<BasicBlockClass | undefined>(size);
      this.last = new Array<number | undefined>(size);
      this.nodes = new Array<UnionFindNode | undefined>(size);
      this.maxSize = size;
    }

    for (let i = 0; i < size; i += 1) {
      this.nonBackPreds.append(new Set<number>());
      this.backPreds.append(new Vector<number>());
      (this.nodes as (UnionFindNode | undefined)[])[i] = new UnionFindNode();
    }

    this.initAllNodes();
    this.identifyEdges(size);

    // Start node is root of all other loops.
    (this.header as (number | undefined)[])[0] = 0;

    // Step c:
    //
    // The outer loop, unchanged from Tarjan. It does nothing except
    // for those nodes which are the destinations of backedges.
    // For a header node w, we chase backward from the sources of the
    // backedges adding nodes to the set P, representing the body of
    // the loop headed by w.
    //
    // By running through the nodes in reverse of the DFST preorder,
    // we ensure that inner loop headers will be processed before the
    // headers for surrounding loops.
    //
    for (let w = size - 1; w >= 0; w -= 1) {
      // this is 'P' in Havlak's paper
      const nodePool = new Vector<UnionFindNode>();

      const nodeW = ((this.nodes as (UnionFindNode | undefined)[])[w] as UnionFindNode).getBb();
      if (nodeW) {
        this.stepD(w, nodePool);

        // Copy nodePool to workList.
        const workList = new Vector<UnionFindNode>();
        nodePool.forEach((niter) => workList.append(niter));

        if (nodePool.size() !== 0) {
          (this.type as (BasicBlockClass | undefined)[])[w] = "BB_REDUCIBLE";
        }

        // work the list...
        while (!workList.isEmpty()) {
          const x = workList.removeFirst() as UnionFindNode;

          // Step e:
          //
          // Step e represents the main difference from Tarjan's method.
          // Chasing upwards from the sources of a node w's backedges. If
          // there is a node y' that is not a descendant of w, w is marked
          // the header of an irreducible loop, there is another entry
          // into this loop that avoids w.

          // The algorithm has degenerated. Break and
          // return in this case.
          const nonBackSize = (this.nonBackPreds.at(x.getDfsNumber()) as Set<number>).size();
          if (nonBackSize > MAXNONBACKPREDS) {
            return;
          }
          this.stepEProcessNonBackPreds(w, nodePool, workList, x);
        }

        // Collapse/Unionize nodes in a SCC to a single node
        // For every SCC found, create a loop descriptor and link it in.
        //
        if ((nodePool.size() > 0) || ((this.type as (BasicBlockClass | undefined)[])[w] === "BB_SELF")) {
          const loop = this.lsg.createNewLoop(
            nodeW,
            (this.type as (BasicBlockClass | undefined)[])[w] !== "BB_IRREDUCIBLE",
          );
          this.setLoopAttributes(w, nodePool, loop);
        }
      }
    } // Step c
  } // findLoops

  stepEProcessNonBackPreds(
    w: number,
    nodePool: Vector<UnionFindNode>,
    workList: Vector<UnionFindNode>,
    x: UnionFindNode,
  ): void {
    (this.nonBackPreds.at(x.getDfsNumber()) as Set<number>).forEach((iter) => {
      const y = (this.nodes as (UnionFindNode | undefined)[])[iter] as UnionFindNode;
      const ydash = y.findSet();

      if (!this.isAncestor(w, ydash.getDfsNumber())) {
        (this.type as (BasicBlockClass | undefined)[])[w] = "BB_IRREDUCIBLE";
        (this.nonBackPreds.at(w) as Set<number>).add(ydash.getDfsNumber());
      } else if (ydash.getDfsNumber() !== w) {
        if (!nodePool.hasSome((e) => e === ydash)) {
          workList.append(ydash);
          nodePool.append(ydash);
        }
      }
    });
  }

  setLoopAttributes(w: number, nodePool: Vector<UnionFindNode>, loop: SimpleLoop): void {
    // At this point, one can set attributes to the loop, such as:
    //
    // the bottom node:
    //    iter  = backPreds[w].begin();
    //    loop bottom is: nodes[iter].node);
    //
    // the number of backedges:
    //    backPreds[w].size()
    //
    // whether this loop is reducible:
    //    type[w] != BasicBlockClass.BB_IRREDUCIBLE
    //
    ((this.nodes as (UnionFindNode | undefined)[])[w] as UnionFindNode).setLoop(loop);

    nodePool.forEach((node) => {
      // Add nodes to loop descriptor.
      (this.header as (number | undefined)[])[node.getDfsNumber()] = w;
      node.union((this.nodes as (UnionFindNode | undefined)[])[w] as UnionFindNode);

      // Nested loops are not added, but linked together.
      if (node.getLoop()) {
        (node.getLoop() as SimpleLoop).setParent(loop);
      } else {
        loop.addNode(node.getBb() as BasicBlock);
      }
    });
  }

  stepD(w: number, nodePool: Vector<UnionFindNode>): void {
    (this.backPreds.at(w) as Vector<number>).forEach((v) => {
      if (v !== w) {
        nodePool.append(((this.nodes as (UnionFindNode | undefined)[])[v] as UnionFindNode).findSet());
      } else {
        (this.type as (BasicBlockClass | undefined)[])[w] = "BB_SELF";
      }
    });
  }
}

class LoopTesterApp {
  declare cfg: ControlFlowGraph;
  declare lsg: LoopStructureGraph;

  constructor() {
    this.cfg = new ControlFlowGraph();
    this.lsg = new LoopStructureGraph();
    this.cfg.createNode(0);
  }

  // Create 4 basic blocks, corresponding to and if/then/else clause
  // with a CFG that looks like a diamond
  buildDiamond(start: number): number {
    const bb0 = start;
    new BasicBlockEdge(this.cfg, bb0, bb0 + 1);
    new BasicBlockEdge(this.cfg, bb0, bb0 + 2);
    new BasicBlockEdge(this.cfg, bb0 + 1, bb0 + 3);
    new BasicBlockEdge(this.cfg, bb0 + 2, bb0 + 3);

    return bb0 + 3;
  }

  // Connect two existing nodes
  buildConnect(start: number, end: number): void {
    new BasicBlockEdge(this.cfg, start, end);
  }

  // Form a straight connected sequence of n basic blocks
  buildStraight(start: number, n: number): number {
    for (let i = 0; i < n; i += 1) {
      this.buildConnect(start + i, start + i + 1);
    }
    return start + n;
  }

  // Construct a simple loop with two diamonds in it
  buildBaseLoop(from: number): number {
    const header = this.buildStraight(from, 1);
    const diamond1 = this.buildDiamond(header);
    const d11 = this.buildStraight(diamond1, 1);
    const diamond2 = this.buildDiamond(d11);

    let footer = this.buildStraight(diamond2, 1);
    this.buildConnect(diamond2, d11);
    this.buildConnect(diamond1, header);

    this.buildConnect(footer, from);
    footer = this.buildStraight(footer, 1);
    return footer;
  }

  main(
    numDummyLoops: number,
    findLoopIterations: number,
    parLoops: number,
    pparLoops: number,
    ppparLoops: number,
  ): number[] {
    this.constructSimpleCFG();
    this.addDummyLoops(numDummyLoops);
    this.constructCFG(parLoops, pparLoops, ppparLoops);

    // Performing Loop Recognition, 1 Iteration, then findLoopIteration
    this.findLoops(this.lsg);
    for (let i = 0; i < findLoopIterations; i += 1) {
      this.findLoops(new LoopStructureGraph());
    }

    this.lsg.calculateNestingLevel();
    return [this.lsg.getNumLoops(), this.cfg.getNumNodes()];
  }

  constructCFG(parLoops: number, pparLoops: number, ppparLoops: number): void {
    let n = 2;

    for (let parlooptrees = 0; parlooptrees < parLoops; parlooptrees += 1) {
      this.cfg.createNode(n + 1);
      this.buildConnect(2, n + 1);
      n += 1;

      for (let i = 0; i < pparLoops; i += 1) {
        const top = n;
        n = this.buildStraight(n, 1);
        for (let j = 0; j < ppparLoops; j += 1) {
          n = this.buildBaseLoop(n);
        }
        const bottom = this.buildStraight(n, 1);
        this.buildConnect(n, top);
        n = bottom;
      }
      this.buildConnect(n, 1);
    }
  }

  addDummyLoops(numDummyLoops: number): void {
    for (let dummyloop = 0; dummyloop < numDummyLoops; dummyloop += 1) {
      this.findLoops(this.lsg);
    }
  }

  findLoops(loopStructure: LoopStructureGraph): void {
    const finder = new HavlakLoopFinder(this.cfg, loopStructure);
    finder.findLoops();
  }

  constructSimpleCFG(): void {
    this.cfg.createNode(0);
    this.buildBaseLoop(0);
    this.cfg.createNode(1);
    new BasicBlockEdge(this.cfg, 0, 2);
  }
}

class Havlak extends Benchmark {
  override innerBenchmarkLoop(innerIterations: number): boolean {
    return this.verifyResult(
      (new LoopTesterApp()).main(
        innerIterations,
        50,
        10, /* was 100 */
        10,
        5,
      ),
      innerIterations,
    );
  }

  override verifyResult(result: unknown, innerIterations: number): boolean {
    if (innerIterations === 15000) {
      return (result as number[])[0] === 46602 && (result as number[])[1] === 5213;
    }
    if (innerIterations === 1500) {
      return (result as number[])[0] === 6102 && (result as number[])[1] === 5213;
    }
    if (innerIterations === 150) {
      return (result as number[])[0] === 2052 && (result as number[])[1] === 5213;
    }
    if (innerIterations === 15) {
      return (result as number[])[0] === 1647 && (result as number[])[1] === 5213;
    }
    if (innerIterations === 1) {
      return (result as number[])[0] === 1605 && (result as number[])[1] === 5213;
    }

    write("No verification result for " + innerIterations + " found");
    write("Result is: " + (result as number[])[0] + ", " + (result as number[])[1]);
    return false;
  }
}

export function newInstance(): Benchmark {
  return new Havlak();
}
