// error: assignment to elements of a tuple is not supported
const METHODS = ["get", "post"] as const;
METHODS[0] = "post";
