// error: only 'throw new Error(message)' and throwing an instance of a class are supported
class Failure {}
function find(b: boolean): Failure | null {
  return b ? new Failure() : null;
}
throw find(true);
