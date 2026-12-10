// An uncaught instance of a class ends the program; the message names the class of the instance
class Failure {
  declare message: string;
  constructor(message: string) {
    this.message = message;
  }
}

class ParseFailure extends Failure {}

function failure(at: number): Failure {
  return new ParseFailure("bad input at " + at);
}

function parse(s: string): number {
  if (s === "") throw failure(0);
  return s.length;
}

console.log(parse("abc"));
parse("");
console.log("not reached");
