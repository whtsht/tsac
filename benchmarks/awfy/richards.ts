// The benchmark in its current state is a derivation from the SOM version,
// which is derived from Mario Wolczko's Smalltalk version of DeltaBlue.
//
// The original license details are availble here:
// http://web.archive.org/web/20050825101121/http://www.sunlabs.com/people/mario/java_benchmarking/index.html
//
// Ported to TypeScript for tsac from the JavaScript version in
// https://github.com/smarr/are-we-fast-yet (benchmarks/JavaScript/richards.js, commit 44ee62e2).

import { Benchmark } from "./benchmark.ts";
import { write } from "./host.ts";

const NO_TASK = null;
const NO_WORK = null;
const IDLER = 0;
const WORKER = 1;
const HANDLER_A = 2;
const HANDLER_B = 3;
const DEVICE_A = 4;
const DEVICE_B = 5;
const NUM_TYPES = 6;

const DEVICE_PACKET_KIND = 0;
const WORK_PACKET_KIND = 1;

const DATA_SIZE = 4;

const TRACING = false;

// The data record is one of the four *TaskDataRecord classes, and each function converts it to the
// class of the record that createTask received together with the function.
type TaskFunction = (work: Packet | null, word: RBObject) => TaskControlBlock | null;

class RBObject {
  append(packet: Packet, queueHead: Packet | null): Packet {
    packet.link = NO_WORK;
    if (NO_WORK === queueHead) {
      return packet;
    }

    let mouse = queueHead;
    let link: Packet | null;

    while (NO_WORK !== (link = mouse.link)) {
      mouse = link;
    }
    mouse.link = packet;
    return queueHead;
  }
}

class TaskState extends RBObject {
  declare packetPending_: boolean;
  declare taskWaiting_: boolean;
  declare taskHolding_: boolean;

  constructor() {
    super();
    this.packetPending_ = false;
    this.taskWaiting_ = false;
    this.taskHolding_ = false;
  }

  isPacketPending(): boolean {
    return this.packetPending_;
  }

  isTaskHolding(): boolean {
    return this.taskHolding_;
  }

  isTaskWaiting(): boolean {
    return this.taskWaiting_;
  }

  setTaskHolding(b: boolean): void {
    this.taskHolding_ = b;
  }

  setTaskWaiting(b: boolean): void {
    this.taskWaiting_ = b;
  }

  setPacketPending(b: boolean): void {
    this.packetPending_ = b;
  }

  packetPending(): void {
    this.packetPending_ = true;
    this.taskWaiting_ = false;
    this.taskHolding_ = false;
  }

  running(): void {
    this.packetPending_ = false;
    this.taskWaiting_ = false;
    this.taskHolding_ = false;
  }

  waiting(): void {
    this.packetPending_ = false;
    this.taskHolding_ = false;
    this.taskWaiting_ = true;
  }

  waitingWithPacket(): void {
    this.taskHolding_ = false;
    this.taskWaiting_ = true;
    this.packetPending_ = true;
  }

  isTaskHoldingOrWaiting(): boolean {
    return this.taskHolding_ || (!this.packetPending_ && this.taskWaiting_);
  }

  isWaitingWithPacket(): boolean {
    return this.packetPending_ && this.taskWaiting_ && !this.taskHolding_;
  }

  static createRunning(): TaskState {
    const t = new TaskState();
    t.running();
    return t;
  }

  static createWaiting(): TaskState {
    const t = new TaskState();
    t.waiting();
    return t;
  }

  static createWaitingWithPacket(): TaskState {
    const t = new TaskState();
    t.waitingWithPacket();
    return t;
  }
}

class DeviceTaskDataRecord extends RBObject {
  declare pending: Packet | null;

  constructor() {
    super();
    this.pending = NO_WORK;
  }
}

class HandlerTaskDataRecord extends RBObject {
  declare workIn: Packet | null;
  declare deviceIn: Packet | null;

  constructor() {
    super();
    this.workIn = NO_WORK;
    this.deviceIn = NO_WORK;
  }

  deviceInAdd(packet: Packet): void {
    this.deviceIn = this.append(packet, this.deviceIn);
  }

  workInAdd(packet: Packet): void {
    this.workIn = this.append(packet, this.workIn);
  }
}

class IdleTaskDataRecord extends RBObject {
  declare control: number;
  declare count: number;

  constructor() {
    super();
    this.control = 1;
    this.count = 10000;
  }
}

class Packet extends RBObject {
  declare link: Packet | null;
  declare identity: number;
  declare kind: number;
  declare datum: number;
  declare data: (number | undefined)[];

  constructor(link: Packet | null, identity: number, kind: number) {
    super();
    this.link = link;
    this.identity = identity;
    this.kind = kind;
    this.datum = 0;
    this.data = new Array<number | undefined>(DATA_SIZE).fill(0);
  }
}

class TaskControlBlock extends TaskState {
  declare link: TaskControlBlock | null;
  declare identity: number;
  declare priority: number;
  declare input: Packet | null;
  declare handle: RBObject;
  declare function: TaskFunction;

  constructor(
    link: TaskControlBlock | null,
    identity: number,
    priority: number,
    initialWorkQueue: Packet | null,
    initialState: TaskState,
    privateData: RBObject,
    fn: TaskFunction,
  ) {
    super();
    this.link = link;
    this.identity = identity;
    this.priority = priority;
    this.input = initialWorkQueue;
    this.setPacketPending(initialState.isPacketPending());
    this.setTaskWaiting(initialState.isTaskWaiting());
    this.setTaskHolding(initialState.isTaskHolding());
    this.handle = privateData;
    this.function = fn;
  }

  addInputAndCheckPriority(packet: Packet, oldTask: TaskControlBlock): TaskControlBlock {
    if (NO_WORK === this.input) {
      this.input = packet;
      this.setPacketPending(true);
      if (this.priority > oldTask.priority) return this;
    } else {
      this.input = this.append(packet, this.input);
    }
    return oldTask;
  }

  // A task waiting with a packet has a non-empty input queue.
  runTask(): TaskControlBlock | null {
    let message: Packet | null;
    if (this.isWaitingWithPacket()) {
      message = this.input as Packet;
      this.input = message.link;
      if (NO_WORK === this.input) {
        this.running();
      } else {
        this.packetPending();
      }
    } else {
      message = NO_WORK;
    }
    return this.function(message, this.handle);
  }
}

class WorkerTaskDataRecord extends RBObject {
  declare destination: number;
  declare count: number;

  constructor() {
    super();
    this.destination = HANDLER_A;
    this.count = 0;
  }
}

// currentTask is non-null while schedule() runs a task, which is when the task functions call
// holdSelf, queuePacket, release and markWaiting.
class Scheduler extends RBObject {
  declare layout: number;
  declare queuePacketCount: number;
  declare holdCount: number;
  declare taskTable: (TaskControlBlock | null | undefined)[];
  declare taskList: TaskControlBlock | null;
  declare currentTask: TaskControlBlock | null;
  declare currentTaskIdentity: number;

  constructor() {
    super();

    // init tracing
    this.layout = 0;

    // init scheduler
    this.queuePacketCount = 0;
    this.holdCount = 0;
    this.taskTable = new Array<TaskControlBlock | null | undefined>(NUM_TYPES).fill(NO_TASK);
    this.taskList = NO_TASK;

    this.currentTask = null;
    this.currentTaskIdentity = 0;
  }

  createDevice(identity: number, priority: number, workPacket: Packet | null, state: TaskState): void {
    const data = new DeviceTaskDataRecord();

    this.createTask(identity, priority, workPacket, state, data, (workArg, wordArg) => {
      const dataRecord = wordArg as DeviceTaskDataRecord;
      let functionWork = workArg;
      if (NO_WORK === functionWork) {
        if (NO_WORK === (functionWork = dataRecord.pending)) {
          return this.markWaiting();
        }
        dataRecord.pending = NO_WORK;
        return this.queuePacket(functionWork);
      }
      dataRecord.pending = functionWork;
      if (TRACING) {
        this.trace(functionWork.datum);
      }
      return this.holdSelf();
    });
  }

  createHandler(identity: number, priority: number, workPacket: Packet | null, state: TaskState): void {
    const data = new HandlerTaskDataRecord();
    this.createTask(identity, priority, workPacket, state, data, (work, word) => {
      const dataRecord = word as HandlerTaskDataRecord;
      if (NO_WORK !== work) {
        if (WORK_PACKET_KIND === work.kind) {
          dataRecord.workInAdd(work);
        } else {
          dataRecord.deviceInAdd(work);
        }
      }

      let workPacket_: Packet | null;
      if (NO_WORK === (workPacket_ = dataRecord.workIn)) {
        return this.markWaiting();
      }
      const count = workPacket_.datum;
      if (count >= DATA_SIZE) {
        dataRecord.workIn = workPacket_.link;
        return this.queuePacket(workPacket_);
      }
      let devicePacket: Packet | null;
      if (NO_WORK === (devicePacket = dataRecord.deviceIn)) {
        return this.markWaiting();
      }
      dataRecord.deviceIn = devicePacket.link;
      devicePacket.datum = workPacket_.data[count] as number;
      workPacket_.datum = count + 1;
      return this.queuePacket(devicePacket);
    });
  }

  createIdler(identity: number, priority: number, work: Packet | null, state: TaskState): void {
    const data = new IdleTaskDataRecord();
    this.createTask(identity, priority, work, state, data, (_workArg, wordArg) => {
      const dataRecord = wordArg as IdleTaskDataRecord;
      dataRecord.count -= 1;
      if (0 === dataRecord.count) {
        return this.holdSelf();
      }
      if (0 === (dataRecord.control & 1)) {
        dataRecord.control /= 2;
        return this.release(DEVICE_A);
      }
      dataRecord.control = (dataRecord.control / 2) ^ 53256;
      return this.release(DEVICE_B);
    });
  }

  createPacket(link: Packet | null, identity: number, kind: number): Packet {
    return new Packet(link, identity, kind);
  }

  createTask(
    identity: number,
    priority: number,
    work: Packet | null,
    state: TaskState,
    data: RBObject,
    fn: TaskFunction,
  ): void {
    const t = new TaskControlBlock(
      this.taskList,
      identity,
      priority,
      work,
      state,
      data,
      fn,
    );
    this.taskList = t;
    this.taskTable[identity] = t;
  }

  createWorker(identity: number, priority: number, workPacket: Packet | null, state: TaskState): void {
    const dataRecord = new WorkerTaskDataRecord();

    this.createTask(
      identity,
      priority,
      workPacket,
      state,
      dataRecord,
      (work, word) => {
        const data = word as WorkerTaskDataRecord;
        if (NO_WORK === work) {
          return this.markWaiting();
        }

        data.destination = (HANDLER_A === data.destination) ? HANDLER_B : HANDLER_A;
        work.identity = data.destination;
        work.datum = 0;
        for (let i = 0; i < DATA_SIZE; i += 1) {
          data.count += 1;
          if (data.count > 26) data.count = 1;
          work.data[i] = 65 + data.count - 1;
        }
        return this.queuePacket(work);
      },
    );
  }

  start(): boolean {
    let workQ: Packet;

    this.createIdler(IDLER, 0, NO_WORK, TaskState.createRunning());
    workQ = this.createPacket(NO_WORK, WORKER, WORK_PACKET_KIND);
    workQ = this.createPacket(workQ, WORKER, WORK_PACKET_KIND);

    this.createWorker(WORKER, 1000, workQ, TaskState.createWaitingWithPacket());
    workQ = this.createPacket(NO_WORK, DEVICE_A, DEVICE_PACKET_KIND);
    workQ = this.createPacket(workQ, DEVICE_A, DEVICE_PACKET_KIND);
    workQ = this.createPacket(workQ, DEVICE_A, DEVICE_PACKET_KIND);

    this.createHandler(HANDLER_A, 2000, workQ, TaskState.createWaitingWithPacket());
    workQ = this.createPacket(NO_WORK, DEVICE_B, DEVICE_PACKET_KIND);
    workQ = this.createPacket(workQ, DEVICE_B, DEVICE_PACKET_KIND);
    workQ = this.createPacket(workQ, DEVICE_B, DEVICE_PACKET_KIND);

    this.createHandler(HANDLER_B, 3000, workQ, TaskState.createWaitingWithPacket());
    this.createDevice(DEVICE_A, 4000, NO_WORK, TaskState.createWaiting());
    this.createDevice(DEVICE_B, 5000, NO_WORK, TaskState.createWaiting());

    this.schedule();

    return this.queuePacketCount === 23246 && this.holdCount === 9297;
  }

  // Every identity passed here is below NUM_TYPES, so the element read is not undefined.
  findTask(identity: number): TaskControlBlock | null {
    const t = this.taskTable[identity];
    if (NO_TASK === t) throw new Error("findTask failed");
    return t as TaskControlBlock;
  }

  holdSelf(): TaskControlBlock | null {
    this.holdCount += 1;
    (this.currentTask as TaskControlBlock).setTaskHolding(true);
    return (this.currentTask as TaskControlBlock).link;
  }

  queuePacket(packet: Packet): TaskControlBlock | null {
    const t = this.findTask(packet.identity);
    if (NO_TASK === t) return NO_TASK;

    this.queuePacketCount += 1;

    packet.link = NO_WORK;
    packet.identity = this.currentTaskIdentity;
    return t.addInputAndCheckPriority(packet, this.currentTask as TaskControlBlock);
  }

  release(identity: number): TaskControlBlock | null {
    const t = this.findTask(identity);
    if (NO_TASK === t) return NO_TASK;
    t.setTaskHolding(false);
    if (t.priority > (this.currentTask as TaskControlBlock).priority) {
      return t;
    }
    return this.currentTask;
  }

  // The JavaScript version passes the number to process.stdout.write, which accepts only strings and
  // buffers. The port converts it to a string. TRACING is false, so neither version runs this.
  trace(id: number): void {
    this.layout -= 1;
    if (0 >= this.layout) {
      write("\n");
      this.layout = 50;
    }
    write("" + id);
  }

  markWaiting(): TaskControlBlock | null {
    (this.currentTask as TaskControlBlock).setTaskWaiting(true);
    return this.currentTask;
  }

  schedule(): void {
    this.currentTask = this.taskList;
    while (NO_TASK !== this.currentTask) {
      if (this.currentTask.isTaskHoldingOrWaiting()) {
        this.currentTask = this.currentTask.link;
      } else {
        this.currentTaskIdentity = this.currentTask.identity;
        if (TRACING) this.trace(this.currentTaskIdentity);
        this.currentTask = this.currentTask.runTask();
      }
    }
  }
}

class Richards extends Benchmark {
  override benchmark(): unknown {
    return (new Scheduler()).start();
  }

  override verifyResult(result: unknown): boolean {
    return result as boolean;
  }
}

export function newInstance(): Benchmark {
  return new Richards();
}
