// Syntax tree definitions. Every node is a member of a discriminated union keyed by `kind`.

export type TypeNode =
  | {
    kind: "TPrim";
    name: "number" | "string" | "boolean" | "undefined" | "null" | "void" | "unknown" | "any";
    pos: number;
  }
  | { kind: "TArray"; elem: TypeNode; pos: number }
  | { kind: "TMap"; key: TypeNode; value: TypeNode; pos: number }
  | { kind: "TUnion"; types: TypeNode[]; pos: number }
  // `left & right`; resolveTypeNode accepts only the form that selects members of a union
  | { kind: "TIntersect"; left: TypeNode; right: TypeNode; pos: number }
  // A reference to an interface or a type alias
  // qualifier is the namespace import of `ns.T`, undefined for a plain name
  // args are the type arguments of `T<A, B>`, undefined without them
  | { kind: "TRef"; name: string; qualifier: string | undefined; args: TypeNode[] | undefined; pos: number }
  | { kind: "TObject"; props: PropSig[]; pos: number }
  // A function type `(x: T) => R`
  | { kind: "TFunc"; params: Param[]; ret: TypeNode; pos: number }
  // Literal types: `"a"`, `1`, `-1`, `true`
  | { kind: "TStr"; value: string; pos: number }
  | { kind: "TNum"; value: number; pos: number }
  | { kind: "TBool"; value: boolean; pos: number };

// A type parameter `T` or `T extends C` of a generic declaration
export interface TypeParam {
  name: string;
  constraint: TypeNode | undefined;
  pos: number;
}

// A property of an object type literal or an interface. A method signature `m(x: T): R` is a property
// whose type is the function type `(x: T) => R`; method records that form for diagnostics.
export interface PropSig {
  name: string;
  type: TypeNode;
  method: boolean;
  pos: number;
}

// A property of an object literal; `{ x }` is parsed as `{ x: x }`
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
export type AssignOp = "=" | "+=" | "-=" | "*=" | "/=" | "%=" | "&=" | "|=" | "^=" | "<<=" | ">>=" | ">>>=";
type UnaryOp = "-" | "+" | "!" | "~" | "typeof";

export type Expr =
  | { kind: "Num"; value: number; pos: number }
  | { kind: "Null"; pos: number }
  | { kind: "Str"; value: string; pos: number }
  | { kind: "Bool"; value: boolean; pos: number }
  // `this` and `super` are identifiers named this and super. The parser produces `super` only as the
  // callee of a call.
  | { kind: "Ident"; name: string; pos: number }
  | { kind: "Paren"; expr: Expr; pos: number }
  | { kind: "ArrayLit"; elems: Expr[]; pos: number }
  | { kind: "ObjectLit"; props: PropInit[]; pos: number }
  | { kind: "Unary"; op: UnaryOp; operand: Expr; pos: number }
  | { kind: "Update"; op: "++" | "--"; prefix: boolean; target: Expr; pos: number }
  | { kind: "Binary"; op: BinaryOp; left: Expr; right: Expr; pos: number }
  | { kind: "Assign"; op: AssignOp; target: Expr; value: Expr; pos: number }
  | { kind: "Call"; callee: Expr; args: Expr[]; pos: number }
  // `new Name(args)` or `new Name<typeArgs>(args)`; typeArgs is undefined without type arguments
  | { kind: "New"; callee: string; typeArgs: TypeNode[] | undefined; args: Expr[]; pos: number }
  | { kind: "Member"; object: Expr; name: string; pos: number }
  | { kind: "Index"; object: Expr; index: Expr; pos: number }
  | { kind: "As"; expr: Expr; type: TypeNode; pos: number }
  // `cond ? then : else`; pos is that of `?`
  | { kind: "Cond"; cond: Expr; then: Expr; else: Expr; pos: number }
  // An arrow function: body is the block of `(params) => { ... }`, and expr the expression of
  // `(params) => expr`; exactly one of them is defined. ret is the return type annotation, if any.
  | {
    kind: "Arrow";
    params: ArrowParam[];
    ret: TypeNode | undefined;
    body: Stmt[] | undefined;
    expr: Expr | undefined;
    pos: number;
  };

// A parameter of an arrow function; type is undefined without a type annotation
export interface ArrowParam {
  name: string;
  type: TypeNode | undefined;
  pos: number;
}

export interface VarDecl {
  kind: "VarDecl";
  decl: "let" | "const";
  name: string;
  type: TypeNode | undefined;
  // undefined for a `let` declaration with a type annotation and without an initializer
  init: Expr | undefined;
  // Whether the declaration has the `export` modifier (only at the top level of a module)
  exported: boolean;
  pos: number;
}

export interface Param {
  name: string;
  type: TypeNode;
  optional: boolean;
  pos: number;
}

export interface FuncDecl {
  kind: "FuncDecl";
  name: string;
  typeParams: TypeParam[];
  params: Param[];
  ret: TypeNode;
  body: Stmt[];
  // For a declaration marked `// @tsac-intrinsic`: the keys (tokenKey) of its tokens from `function` to
  // the closing brace. The body of such a declaration is not parsed and body is empty.
  intrinsic: string[] | undefined;
  exported: boolean;
  pos: number;
}

// `interface Name { ... }` (type is a TObject) or `type Name = ...`
export interface TypeDecl {
  kind: "TypeDecl";
  isInterface: boolean;
  name: string;
  typeParams: TypeParam[];
  type: TypeNode;
  exported: boolean;
  pos: number;
}

// A property declared in a class body: `declare name: T;` or `name: T;`. Neither form has an
// initializer, so the constructor assigns the property. Without `declare`, JavaScript defines the
// property with the value undefined when the constructor starts, or in a derived class when the call
// of super returns.
export interface ClassField {
  name: string;
  type: TypeNode;
  declare: boolean;
  pos: number;
}

export interface Method {
  name: string;
  typeParams: TypeParam[];
  params: Param[];
  ret: TypeNode;
  body: Stmt[];
  override: boolean;
  pos: number;
}

export interface Constructor {
  params: Param[];
  body: Stmt[];
  pos: number;
}

// `class Name extends Base { ... }`; base is undefined without `extends`, and ctor is undefined when the
// class declares no constructor. methods are the instance methods and statics the static methods.
export interface ClassDecl {
  kind: "ClassDecl";
  name: string;
  typeParams: TypeParam[];
  base: { name: string; args: TypeNode[] | undefined; pos: number } | undefined;
  fields: ClassField[];
  ctor: Constructor | undefined;
  methods: Method[];
  statics: Method[];
  staticProps: StaticProp[];
  exported: boolean;
  pos: number;
}

// `static name: type = init;`, where the type annotation may be omitted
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
  | { kind: "ExprStmt"; expr: Expr; pos: number }
  | { kind: "If"; cond: Expr; then: Stmt; else: Stmt | undefined; pos: number }
  | { kind: "While"; cond: Expr; body: Stmt; pos: number }
  | { kind: "DoWhile"; body: Stmt; cond: Expr; pos: number }
  | {
    kind: "For";
    init: VarDecl | Expr | undefined;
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
  | { kind: "Empty"; pos: number };

// The variables of a for-of loop: one name, or `[key, value]`, the destructuring of a Map entry
export type ForOfBinding =
  | { kind: "Name"; name: string; pos: number }
  | { kind: "Pair"; key: string; keyPos: number; value: string; valuePos: number };

// `case test:` or, when test is undefined, `default:`
export interface SwitchClause {
  test: Expr | undefined;
  body: Stmt[];
  pos: number;
}

// `import { a, b } from "./m.ts";` (from is the module specifier as written)
export interface ImportDecl {
  names: ImportName[];
  // The local name of `import * as name`; names is then empty
  namespace: ImportName | undefined;
  from: string;
  fromPos: number;
  pos: number;
}

export interface ImportName {
  name: string;
  pos: number;
}

export interface Program {
  imports: ImportDecl[];
  body: Stmt[];
}
