import { Rep, TExpr } from "./tir.ts";
import { Type } from "./types.ts";

export type TypeNode =
  | {
    kind: "TPrim";
    name: "number" | "string" | "boolean" | "undefined" | "null" | "void" | "unknown" | "any" | "symbol";
    pos: number;
  }
  | { kind: "TArray"; elem: TypeNode; pos: number }
  | { kind: "TTuple"; elems: TypeNode[]; pos: number }
  | { kind: "TMap"; key: TypeNode; value: TypeNode; pos: number }
  | { kind: "TUnion"; types: TypeNode[]; pos: number }
  | { kind: "TIntersect"; left: TypeNode; right: TypeNode; pos: number }
  | { kind: "TRef"; name: string; qualifier: string | undefined; args: TypeNode[] | undefined; pos: number }
  | { kind: "TObject"; props: PropSig[]; pos: number }
  | { kind: "TFunc"; params: Param[]; ret: TypeNode; pos: number }
  | { kind: "TStr"; value: string; pos: number }
  | { kind: "TNum"; value: number; pos: number }
  | { kind: "TBool"; value: boolean; pos: number };

export interface TypeParam {
  name: string;
  constraint: TypeNode | undefined;
  default: TypeNode | undefined;
  pos: number;
}

export interface PropSig {
  name: string;
  type: TypeNode;
  method: boolean;
  pos: number;
}

export interface PropInit {
  name: string;
  value: Expr;
  pos: number;
}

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
  | "??"
  | "&"
  | "|"
  | "^"
  | "<<"
  | ">>"
  | ">>>";
export type AssignOp =
  | "="
  | "+="
  | "-="
  | "*="
  | "/="
  | "%="
  | "&="
  | "|="
  | "^="
  | "<<="
  | ">>="
  | ">>>="
  | "&&="
  | "||="
  | "??=";
type UnaryOp = "-" | "+" | "!" | "~" | "typeof";

export type Expr =
  | { kind: "Num"; value: number; pos: number }
  | { kind: "Null"; pos: number }
  | { kind: "Str"; value: string; pos: number }
  | { kind: "Regex"; pattern: string; flags: string; pos: number }
  | { kind: "Bool"; value: boolean; pos: number }
  | { kind: "Ident"; name: string; pos: number }
  | { kind: "Paren"; expr: Expr; pos: number }
  | { kind: "ArrayLit"; elems: Expr[]; pos: number }
  | { kind: "ObjectLit"; props: PropInit[]; pos: number }
  | { kind: "Unary"; op: UnaryOp; operand: Expr; pos: number }
  | { kind: "Update"; op: "++" | "--"; prefix: boolean; target: Expr; pos: number }
  | { kind: "Binary"; op: BinaryOp; left: Expr; right: Expr; pos: number }
  | { kind: "Assign"; op: AssignOp; target: Expr; value: Expr; pos: number }
  | { kind: "Call"; callee: Expr; typeArgs: TypeNode[] | undefined; args: Expr[]; pos: number }
  | { kind: "New"; callee: string; typeArgs: TypeNode[] | undefined; args: Expr[]; pos: number }
  | { kind: "Member"; object: Expr; name: string; pos: number }
  | { kind: "Index"; object: Expr; index: Expr; pos: number }
  | { kind: "As"; expr: Expr; type: TypeNode; pos: number }
  | { kind: "NonNull"; expr: Expr; pos: number }
  | { kind: "AsConst"; expr: Expr; pos: number }
  | { kind: "InstanceOf"; expr: Expr; cls: string; pos: number }
  // `...expr` as an element of an array literal or an argument of a call.
  | { kind: "Spread"; expr: Expr; pos: number }
  // The rest of an array pattern; expr is the slice of the array that holds its elements.
  | { kind: "ArrayRest"; expr: Expr; pos: number }
  | { kind: "OptChain"; object: Expr; rest: Expr; pos: number }
  // An argument that the checker has already checked, as tsc's SyntheticExpression: see spreadTuples in
  // checker/call.ts. The parser does not make it.
  | { kind: "Checked"; e: TExpr; ty: Type; rep: Rep; pos: number }
  | { kind: "Cond"; cond: Expr; then: Expr; else: Expr; pos: number }
  // A block body is body. An expression body is expr; its body holds the declarations that the lowering of
  // destructured parameters adds, which run before expr is evaluated.
  | {
    kind: "Arrow";
    params: ArrowParam[];
    ret: TypeNode | undefined;
    body: Stmt[] | undefined;
    expr: Expr | undefined;
    pos: number;
  };

// An optional chain such as `a?.b.c` is { kind: "OptChain", object: a, rest: CHAIN_BASE.b.c }, where the
// identifier CHAIN_BASE in rest names the value of object; the chain is undefined when that value is null
// or undefined, and the value of rest otherwise. A chain nested in rest binds CHAIN_BASE again.
export const CHAIN_BASE = "?.";

export interface ArrowParam {
  name: string;
  type: TypeNode | undefined;
  optional: boolean;
  rest: boolean;
  init: Expr | undefined;
  pos: number;
}

export interface VarDecl {
  kind: "VarDecl";
  decl: "let" | "const";
  name: string;
  type: TypeNode | undefined;
  init: Expr | undefined;
  exported: boolean;
  pos: number;
}

// The declarations of a 'for' statement's initializer, such as `let i = 0, n = a.length`.
export interface VarList {
  kind: "VarList";
  decls: VarDecl[];
}

// optional is true for a parameter marked with '?'. A caller can also omit the argument of a parameter
// with a default value (init) that no required parameter follows. rest is true for the last parameter
// when it is marked with '...'.
export interface Param {
  name: string;
  type: TypeNode;
  optional: boolean;
  rest: boolean;
  init: Expr | undefined;
  pos: number;
}

export interface FuncDecl {
  kind: "FuncDecl";
  name: string;
  typeParams: TypeParam[];
  params: Param[];
  ret: TypeNode;
  body: Stmt[];
  intrinsic: string[] | undefined;
  exported: boolean;
  pos: number;
}

export interface TypeDecl {
  kind: "TypeDecl";
  isInterface: boolean;
  name: string;
  typeParams: TypeParam[];
  // The `extends` clause of an interface; empty otherwise.
  extends: TypeNode[];
  type: TypeNode;
  exported: boolean;
  pos: number;
}

export type Access = "public" | "private" | "protected";

export interface ClassField {
  name: string;
  type: TypeNode;
  declare: boolean;
  readonly: boolean;
  abstract: boolean;
  access: Access;
  init: Expr | undefined;
  pos: number;
}

// overloads are the overload signatures that precede the method's implementation.
export interface Method {
  kind: "method" | "get" | "set";
  name: string;
  access: Access;
  typeParams: TypeParam[];
  params: Param[];
  ret: TypeNode;
  body: Stmt[];
  overloads: Signature[];
  override: boolean;
  // A method without a body in an abstract class; body is a statement that throws.
  abstract: boolean;
  pos: number;
}

export interface Signature {
  typeParams: TypeParam[];
  params: Param[];
  ret: TypeNode;
  pos: number;
}

export interface Constructor {
  params: Param[];
  body: Stmt[];
  // Added by the parser to run property initializers; in a derived class it passes its arguments to
  // the base constructor.
  synthesized: boolean;
  pos: number;
}

export interface ClassDecl {
  kind: "ClassDecl";
  name: string;
  typeParams: TypeParam[];
  base: { name: string; args: TypeNode[] | undefined; pos: number } | undefined;
  implements: TypeNode[];
  fields: ClassField[];
  ctor: Constructor | undefined;
  methods: Method[];
  statics: Method[];
  staticProps: StaticProp[];
  abstract: boolean;
  exported: boolean;
  pos: number;
}

export interface StaticProp {
  name: string;
  type: TypeNode | undefined;
  init: Expr;
  pos: number;
}

export type Stmt =
  | VarDecl
  | FuncDecl
  | TypeDecl
  | ClassDecl
  | { kind: "ClassAlias"; name: string; target: string; pos: number }
  | { kind: "ExprStmt"; expr: Expr; pos: number }
  | { kind: "If"; cond: Expr; then: Stmt; else: Stmt | undefined; pos: number }
  | { kind: "While"; cond: Expr; body: Stmt; pos: number }
  | { kind: "DoWhile"; body: Stmt; cond: Expr; pos: number }
  | {
    kind: "For";
    init: VarList | Expr | undefined;
    cond: Expr | undefined;
    update: Expr | undefined;
    body: Stmt;
    pos: number;
  }
  | { kind: "ForOf"; decl: "let" | "const"; binding: ForOfBinding; iter: Expr; body: Stmt; pos: number }
  | { kind: "Return"; value: Expr | undefined; pos: number }
  | { kind: "Throw"; value: Expr; pos: number }
  | { kind: "Break"; pos: number }
  | { kind: "Continue"; pos: number }
  | { kind: "Block"; body: Stmt[]; pos: number }
  | { kind: "Switch"; disc: Expr; clauses: SwitchClause[]; pos: number }
  | {
    kind: "Try";
    body: Stmt[];
    handler: CatchClause | undefined;
    finalizer: Stmt[] | undefined;
    pos: number;
  }
  | { kind: "Empty"; pos: number };

export type ForOfBinding =
  | { kind: "Name"; name: string; pos: number }
  | { kind: "Pair"; key: string; keyPos: number; value: string; valuePos: number };

export interface CatchClause {
  param: { name: string; pos: number } | undefined;
  body: Stmt[];
}

export interface SwitchClause {
  test: Expr | undefined;
  body: Stmt[];
}

export interface ImportDecl {
  names: ImportName[];
  namespace: ImportName | undefined;
  from: string;
  fromPos: number;
  typeOnly: boolean;
  reexport: boolean;
}

export interface ImportName {
  name: string;
  pos: number;
}

export interface ExportName {
  name: string;
  as: string;
  pos: number;
}

export interface Program {
  imports: ImportDecl[];
  exports: ExportName[];
  body: Stmt[];
  // The names of src/prelude/regexp.ts that the module may use and does not declare or import itself.
  prelude: string[];
}
