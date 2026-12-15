class NotFound extends Error {
  constructor(path: string) {
    super("no route for " + path);
  }
}

function route(path: string): number {
  if (path !== "/") throw new NotFound(path);
  return 1;
}
console.log(route("/"));
route("/x");
console.log("not reached");
