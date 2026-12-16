// error: Type 'readonly ["get", "get"]' is not assignable to type '"get"[]'.
const METHODS = ["get", "get"] as const;
const alias: "get"[] = METHODS;
alias.pop();
