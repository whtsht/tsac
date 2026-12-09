// A void function may return the result of a void call
const log: string[] = [];

function add(s: string): void {
  log.push(s);
}

function addTwice(s: string): void {
  add(s);
  return add(s);
}

class Recorder {
  record(s: string): void {
    return addTwice(s);
  }
}

new Recorder().record("a");
console.log(log.length);
