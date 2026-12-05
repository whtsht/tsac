// Syntax tree definitions. Every node is a member of a discriminated union keyed by `kind`.

export type TypeNode =
  | {
    kind: "TPrim";
    name: "number" | "string" | "boolean" | "undefined" | "void" | "unknown" | "any";
    pos: number;
  }
  | { kind: "TArray"; elem: TypeNode; pos: number }
  | { kind: "TUnion"; types: TypeNode[]; pos: number };

export type BinaryOp =
  | "+"
  | "-"
  | "*"
  | "/"
  | "%"
  | "<"
  | "<="
  | ">"
  | ">="
  | "==="
  | "!=="
  | "&&"
  | "||"
  | "??";
export type AssignOp = "=" | "+=" | "-=" | "*=" | "/=" | "%=";
export type UnaryOp = "-" | "+" | "!" | "typeof";

export type Expr =
  | { kind: "Num"; value: number; pos: number }
  | { kind: "Str"; value: string; pos: number }
  | { kind: "Bool"; value: boolean; pos: number }
  | { kind: "Ident"; name: string; pos: number }
  | { kind: "Paren"; expr: Expr; pos: number }
  | { kind: "ArrayLit"; elems: Expr[]; pos: number }
  | { kind: "Unary"; op: UnaryOp; operand: Expr; pos: number }
  | { kind: "Update"; op: "++" | "--"; prefix: boolean; target: Expr; pos: number }
  | { kind: "Binary"; op: BinaryOp; left: Expr; right: Expr; pos: number }
  | { kind: "Assign"; op: AssignOp; target: Expr; value: Expr; pos: number }
  | { kind: "Call"; callee: Expr; args: Expr[]; pos: number }
  | { kind: "Member"; object: Expr; name: string; pos: number }
  | { kind: "Index"; object: Expr; index: Expr; pos: number }
  | { kind: "As"; expr: Expr; type: TypeNode; pos: number };

export interface VarDecl {
  kind: "VarDecl";
  decl: "let" | "const";
  name: string;
  type: TypeNode | undefined;
  init: Expr;
  pos: number;
  // End offset of the declaration including its initializer (used to detect use before declaration)
  end: number;
}

export interface Param {
  name: string;
  type: TypeNode;
  pos: number;
}

export interface FuncDecl {
  kind: "FuncDecl";
  name: string;
  params: Param[];
  ret: TypeNode;
  body: Stmt[];
  pos: number;
}

export type Stmt =
  | VarDecl
  | FuncDecl
  | { kind: "ExprStmt"; expr: Expr; pos: number }
  | { kind: "If"; cond: Expr; then: Stmt; else: Stmt | undefined; pos: number }
  | { kind: "While"; cond: Expr; body: Stmt; pos: number }
  | {
    kind: "For";
    init: VarDecl | Expr | undefined;
    cond: Expr | undefined;
    update: Expr | undefined;
    body: Stmt;
    pos: number;
  }
  | {
    kind: "ForOf";
    decl: "let" | "const";
    name: string;
    namePos: number;
    iter: Expr;
    body: Stmt;
    pos: number;
  }
  | { kind: "Return"; value: Expr | undefined; pos: number }
  | { kind: "Break"; pos: number }
  | { kind: "Continue"; pos: number }
  | { kind: "Block"; body: Stmt[]; pos: number }
  | { kind: "Empty"; pos: number };

export interface Program {
  body: Stmt[];
}
