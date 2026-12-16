import { assertEquals } from "@std/assert";
import { parse } from "../../src/parser.ts";
import { Expr, Param, Stmt, TypeNode, TypeParam } from "../../src/ast.ts";
import { Diag } from "../../src/diag.ts";

function tyArgs(args: TypeNode[] | undefined): string {
  return args === undefined ? "" : "<" + args.map(ty).join(",") + ">";
}

function tyParams(ps: TypeParam[]): string {
  if (ps.length === 0) return "";
  return "<" +
    ps.map((p) =>
      p.name + (p.constraint ? " extends " + ty(p.constraint) : "") + (p.default ? " = " + ty(p.default) : "")
    ).join(",") + ">";
}

function ty(t: TypeNode): string {
  if (t.kind === "TPrim") return t.name;
  if (t.kind === "TArray") return ty(t.elem) + "[]";
  if (t.kind === "TTuple") return "[" + t.elems.map(ty).join(",") + "]";
  if (t.kind === "TRef") return (t.qualifier ? t.qualifier + "." : "") + t.name + tyArgs(t.args);
  if (t.kind === "TObject") return "{" + t.props.map((p) => p.name + ":" + ty(p.type)).join(" ") + "}";
  if (t.kind === "TStr") return JSON.stringify(t.value);
  if (t.kind === "TNum" || t.kind === "TBool") return String(t.value);
  if (t.kind === "TMap") return "Map<" + ty(t.key) + "," + ty(t.value) + ">";
  if (t.kind === "TIntersect") return "(" + ty(t.left) + "&" + ty(t.right) + ")";
  if (t.kind === "TFunc") {
    return "(fn (" + t.params.map((p) => p.name + ":" + ty(p.type)).join(" ") + ") " + ty(t.ret) + ")";
  }
  return "(" + t.types.map(ty).join("|") + ")";
}

function ex(e: Expr): string {
  switch (e.kind) {
    case "Num":
      return String(e.value);
    case "Null":
      return "null";
    case "Str":
      return JSON.stringify(e.value);
    case "Regex":
      return "/" + e.pattern + "/" + e.flags;
    case "Bool":
      return String(e.value);
    case "Ident":
      return e.name;
    case "Paren":
      return "(paren " + ex(e.expr) + ")";
    case "ArrayLit":
      return "[" + e.elems.map(ex).join(" ") + "]";
    case "ObjectLit":
      return "{" + e.props.map((p) => p.name + ":" + ex(p.value)).join(" ") + "}";
    case "Unary":
      return "(" + e.op + " " + ex(e.operand) + ")";
    case "Update":
      return "(" + (e.prefix ? e.op + "pre" : e.op + "post") + " " + ex(e.target) + ")";
    case "Binary":
      return "(" + e.op + " " + ex(e.left) + " " + ex(e.right) + ")";
    case "Assign":
      return "(" + e.op + " " + ex(e.target) + " " + ex(e.value) + ")";
    case "Call":
      return "(call " + [ex(e.callee), ...e.args.map(ex)].join(" ") + ")";
    case "Member":
      return "(. " + ex(e.object) + " " + e.name + ")";
    case "Index":
      return "(idx " + ex(e.object) + " " + ex(e.index) + ")";
    case "As":
      return "(as " + ex(e.expr) + " " + ty(e.type) + ")";
    case "NonNull":
      return "(! " + ex(e.expr) + ")";
    case "AsConst":
      return "(as-const " + ex(e.expr) + ")";
    case "InstanceOf":
      return "(instanceof " + ex(e.expr) + " " + e.cls + ")";
    case "Spread":
      return "(... " + ex(e.expr) + ")";
    case "ArrayRest":
      return "(rest " + ex(e.expr) + ")";
    case "OptChain":
      return "(?. " + ex(e.object) + " " + ex(e.rest) + ")";
    case "Checked":
      return "(checked)";
    case "Cond":
      return "(? " + ex(e.cond) + " " + ex(e.then) + " " + ex(e.else) + ")";
    case "New":
      return "(new " + e.callee + (e.typeArgs ? "<" + e.typeArgs.map(ty).join(",") + ">" : "") +
        e.args.map((a) => " " + ex(a)).join("") + ")";
    case "Arrow":
      return "(=> (" + e.params.map((p) => p.name + (p.type ? ":" + ty(p.type) : "")).join(" ") + ")" +
        (e.ret ? ":" + ty(e.ret) : "") + " " +
        (e.body !== undefined ? "{" + e.body.map(st).join(" ") + "}" : ex(e.expr as Expr)) + ")";
  }
}

function st(s: Stmt): string {
  switch (s.kind) {
    case "VarDecl":
      return "(" + (s.exported ? "export " : "") + s.decl + " " + s.name + (s.type ? ":" + ty(s.type) : "") +
        " " + (s.init === undefined ? "_" : ex(s.init)) + ")";
    case "FuncDecl":
      return "(" + (s.exported ? "export " : "") + "function " + s.name + tyParams(s.typeParams) + " (" +
        s.params.map((p) => p.name + (p.optional ? "?" : "") + ":" + ty(p.type)).join(" ") + "):" +
        ty(s.ret) + " " + s.body.map(st).join(" ") + ")";
    case "ExprStmt":
      return ex(s.expr);
    case "If":
      return "(if " + ex(s.cond) + " " + st(s.then) + (s.else ? " " + st(s.else) : "") + ")";
    case "While":
      return "(while " + ex(s.cond) + " " + st(s.body) + ")";
    case "DoWhile":
      return "(do " + st(s.body) + " " + ex(s.cond) + ")";
    case "For":
      return "(for " +
        (s.init === undefined
          ? "_"
          : s.init.kind === "VarList"
          ? s.init.decls.map(st).join(" ")
          : ex(s.init)) +
        " " +
        (s.cond ? ex(s.cond) : "_") + " " + (s.update ? ex(s.update) : "_") + " " + st(s.body) + ")";
    case "ForOf":
      return "(for-of " + s.decl + " " +
        (s.binding.kind === "Name" ? s.binding.name : "[" + s.binding.key + " " + s.binding.value + "]") +
        " " +
        ex(s.iter) + " " + st(s.body) + ")";
    case "Return":
      return s.value ? "(return " + ex(s.value) + ")" : "(return)";
    case "Throw":
      return "(throw " + ex(s.value) + ")";
    case "Break":
      return "(break)";
    case "Continue":
      return "(continue)";
    case "Block":
      return "{" + s.body.map(st).join(" ") + "}";
    case "ClassAlias":
      return "(alias " + s.name + " " + s.target + ")";
    case "TypeDecl":
      return "(" + (s.exported ? "export " : "") + (s.isInterface ? "interface" : "type") + " " + s.name +
        tyParams(s.typeParams) + (s.extends.length > 0 ? " extends " + s.extends.map(ty).join(",") : "") +
        " " + ty(s.type) + ")";
    case "ClassDecl": {
      const fn = (name: string, params: Param[], ret: string, body: Stmt[]) =>
        "(" + name + " (" + params.map((p) => p.name + (p.optional ? "?" : "") + ":" + ty(p.type)).join(" ") +
        ")" + ret + " " + body.map(st).join(" ") + ")";
      const access = (a: string) => a === "public" ? "" : a + " ";
      const members = s.fields.map((f) =>
        "(" + access(f.access) + (f.declare ? "declare " : "") + (f.readonly ? "readonly " : "") + f.name +
        ":" + ty(f.type) + (f.init === undefined ? "" : " = " + ex(f.init)) + ")"
      )
        .concat(
          s.ctor === undefined ? [] : [
            fn((s.ctor.synthesized ? "synthesized " : "") + "constructor", s.ctor.params, "", s.ctor.body),
          ],
        )
        .concat(
          s.methods.map((m) =>
            fn(
              access(m.access) + (m.override ? "override " : "") + (m.kind === "method" ? "" : m.kind + " ") +
                m.name + tyParams(m.typeParams),
              m.params,
              ":" + ty(m.ret),
              m.body,
            )
          ),
        )
        .concat(
          s.statics.map((m) =>
            fn(
              "static " + (m.override ? "override " : "") + m.name + tyParams(m.typeParams),
              m.params,
              ":" + ty(m.ret),
              m.body,
            )
          ),
        )
        .concat(
          s.staticProps.map((sp) =>
            "(static " + sp.name + (sp.type === undefined ? "" : ":" + ty(sp.type)) + " = " + ex(sp.init) +
            ")"
          ),
        );
      const base = (s.base === undefined ? "" : " extends " + s.base.name + tyArgs(s.base.args)) +
        (s.implements.length === 0 ? "" : " implements " + s.implements.map(ty).join(","));
      return "(" + (s.exported ? "export " : "") + "class " + s.name + tyParams(s.typeParams) + base +
        members.map((m) => " " + m).join("") +
        ")";
    }
    case "Empty":
      return "(empty)";
    case "Switch":
      return "(switch " + ex(s.disc) +
        s.clauses.map((c) =>
          " (" + (c.test ? "case " + ex(c.test) : "default") + c.body.map((b) => " " + st(b)).join("") + ")"
        )
          .join("") +
        ")";
    case "Try": {
      const h = s.handler;
      const handler = h === undefined
        ? ""
        : " (catch" + (h.param === undefined ? "" : " " + h.param.name) + " {" + h.body.map(st).join(" ") +
          "})";
      const fin = s.finalizer === undefined ? "" : " (finally {" + s.finalizer.map(st).join(" ") + "})";
      return "(try {" + s.body.map(st).join(" ") + "}" + handler + fin + ")";
    }
  }
}

function p(src: string): string {
  const diags: Diag[] = [];
  const prog = parse(src, 0, diags);
  if (diags.length > 0) return "ERROR: " + diags.map((d) => d.message).join("; ");
  const imports = prog.imports.map((d) =>
    (d.reexport ? "(export " : "(import ") + (d.typeOnly ? "type " : "") +
    (d.namespace ? "* as " + d.namespace.name : d.names.map((n) => n.name).join(" ")) + " " + d.from + ")"
  );
  const exports = prog.exports.map((e) => "(export " + e.name + (e.as === e.name ? "" : " as " + e.as) + ")");
  return imports.concat(exports, prog.body.map(st)).join("\n");
}

function rejects(src: string): boolean {
  const diags: Diag[] = [];
  parse(src, 0, diags);
  return diags.length > 0;
}

Deno.test("operator precedence and associativity", () => {
  assertEquals(p("a + b * c - d;"), "(- (+ a (* b c)) d)");
  assertEquals(p("a = b = c + 1;"), "(= a (= b (+ c 1)))");
  assertEquals(p("a || b && c === d < e;"), "(|| a (&& b (=== c (< d e))))");
  assertEquals(p("-a * !b;"), "(* (- a) (! b))");
  assertEquals(p('typeof x === "number";'), '(=== (typeof x) "number")');
  assertEquals(p("a ?? b ?? c;"), "(?? (?? a b) c)");
  assertEquals(p("(a || b) ?? c;"), "(?? (paren (|| a b)) c)");
  assertEquals(p("a ?? b === c;"), "(?? a (=== b c))");
  assertEquals(p("a | b ^ c & d === e;"), "(| a (^ b (& c (=== d e))))");
  assertEquals(p("a << b + c < d >>> e;"), "(< (<< a (+ b c)) (>>> d e))");
  assertEquals(p("a >> b >> c;"), "(>> (>> a b) c)");
  assertEquals(p("~-a & b;"), "(& (~ (- a)) b)");
  assertEquals(p("a |= b <<= c;"), "(|= a (<<= b c))");
});

Deno.test("as has relational precedence and is left-associative", () => {
  assertEquals(p("a + b as number;"), "(as (+ a b) number)");
  assertEquals(p("a === b as number;"), "(=== a (as b number))");
  assertEquals(p("x as unknown as string[];"), "(as (as x unknown) string[])");
  assertEquals(p("x as number | undefined;"), "(as x (number|undefined))");
});

Deno.test("the conditional operator is right-associative and its branches are assignments", () => {
  assertEquals(p("a ? b : c ? d : e;"), "(? a b (? c d e))");
  assertEquals(p("a ? b ? c : d : e;"), "(? a (? b c d) e)");
  assertEquals(p("x = a || b ? c : d;"), "(= x (? (|| a b) c d))");
  assertEquals(p("a ?? b ? c : d;"), "(? (?? a b) c d)");
  assertEquals(p("a ? x = 1 : y = 2;"), "(? a (= x 1) (= y 2))");
});

Deno.test("postfix, call, index and member expressions", () => {
  assertEquals(p("a.b(c, d)[e]++;"), "(++post (idx (call (. a b) c d) e))");
  assertEquals(p("--x;"), "(--pre x)");
  assertEquals(p("console.log([1, 2, 3,]);"), "(call (. console log) [1 2 3])");
});

Deno.test("statements", () => {
  assertEquals(
    p("function f(a: number, b: string[]): number | undefined { if (a < 1) { return 1; } else return; }"),
    "(function f (a:number b:string[]):(number|undefined) (if (< a 1) {(return 1)} (return)))",
  );
  assertEquals(p("let x: number = 1; const y = x;"), "(let x:number 1)\n(const y x)");
  assertEquals(
    p("for (let i = 0; i < n; i += 1) { continue; } for (;;) break;"),
    "(for (let i 0) (< i n) (+= i 1) {(continue)})\n(for _ _ _ (break))",
  );
  assertEquals(
    p("let a = 1, b: string = c; for (let i = 0, n = a; i < n; i++) {}"),
    "(let a 1)\n(let b:string c)\n(for (let i 0) (let n a) (< i n) (++post i) {})",
  );
  assertEquals(p("for (const v of xs) { while (v) break; }"), "(for-of const v xs {(while v (break))})");
  assertEquals(
    p("do { continue; } while (x < 1); do x += 1; while (y)"),
    "(do {(continue)} (< x 1))\n(do (+= x 1) y)",
  );
  assertEquals(p('throw new Error("e");'), '(throw (new Error "e"))');
  assertEquals(p("let x: T | null = null;"), "(let x:(T|null) null)");
  assertEquals(p("let t: [number, [string, T][]][] | [];"), "(let t:([number,[string,T][]][]|[]) _)");
  assertEquals(
    p("try { a; } catch (e: unknown) { b; } try {} catch {} finally { c; } try {} finally {}"),
    "(try {a} (catch e {b}))\n(try {} (catch {}) (finally {c}))\n(try {} (finally {}))",
  );
  assertEquals(p("function f(a: number, b?: string): void {}"), "(function f (a:number b?:string):void )");
  assertEquals(
    p("switch (x.k) { case 'a': case -1: f(); break; default: { let y = 1; } } switch (x) {}"),
    '(switch (. x k) (case "a") (case (- 1) (call f) (break)) (default {(let y 1)}))\n(switch x)',
  );
});

Deno.test("automatic semicolon insertion", () => {
  assertEquals(p("let x = 1\nlet y = 2"), "(let x 1)\n(let y 2)");
  assertEquals(p("a\n++b"), "a\n(++pre b)");
  assertEquals(p("function f(): number { return\n1 }"), "(function f ():number (return) 1)");
  assertEquals(p("while (a) { if (b) break\ncontinue }"), "(while a {(if b (break)) (continue)})");
  assertEquals(p("{ a }\nb"), "{a}\nb");
  assertEquals(p("a\n(b)\nc +\nd"), "(call a b)\n(+ c d)");
  assertEquals(p("type T = { a: number\nb: string }"), "(type T {a:number b:string})");
  assertEquals(p("class A { x: number\nstatic y = 1 }"), "(class A (x:number) (static y = 1))");
  assertEquals(
    p("function f(): number { const C = class { x: number = 1 }; return 0 }"),
    "(class C$33 (x:number = 1) (synthesized constructor () ))\n(function f ():number (alias C C$33) (return 0))",
  );
  assertEquals(p('import { a } from "./m.ts"\nexport { a }'), "(import a ./m.ts)\n(export a)");
  assertEquals(rejects("let x = 1 let y = 2"), true);
  assertEquals(rejects("for (let i = 0\ni < 1\ni += 1) {}"), true);
});

Deno.test("object literals, object types and type declarations", () => {
  assertEquals(p("const o = { a: 1, b, default: [x] };"), "(const o {a:1 b:b default:[x]})");
  assertEquals(p("f({ a: { b: 2 }, },);"), "(call f {a:{b:2}})");
  assertEquals(p("let o: { a: number; b: P[], } = x;"), "(let o:{a:number b:P[]} x)");
  assertEquals(p("interface P { x: number, y: P | undefined }"), "(interface P {x:number y:(P|undefined)})");
  assertEquals(p("type T = { k: string }[];"), "(type T {k:string}[])");
  assertEquals(p("type = 1;"), "(= type 1)");
  assertEquals(p("{ a; }"), "{a}");
  assertEquals(p("o.p.q = o.r;"), "(= (. (. o p) q) (. o r))");
  assertEquals(p("a ??= b ||= c &&= d;"), "(??= a (||= b (&&= c d)))");
  assertEquals(p("`a${x}b${y}`;"), '(+ (+ (+ "a" x) "b") y)');
  assertEquals(p("[1] as const as T;"), "(as (as-const [1]) T)");
  assertEquals(p("a?.b.c(x)?.[0];"), "(?. a (?. (call (. (. ?. b) c) x) (idx ?. 0)))");
  for (const src of ["f?.();", "a?.b = 1;", "a?.b++;", "a?.;"]) assertEquals(rejects(src), true, src);
  assertEquals(rejects("`a${x`;"), true);
  assertEquals(rejects("`a${}`;"), true);
});

Deno.test("syntax creating holes and unsupported syntax are rejected", () => {
  for (
    const src of [
      "[1, , 2];",
      "[, 1];",
      "var x = 1;",
      "let x;",
      "x == y;",
      "x ** 2;",
      "a ? b;",
      "a ? b, c : d;",
      "(a ? b : c) = 1;",
      "a ?? b || c;",
      "a && b ?? c;",
      "class A extends b.B {}",
      "class A { override x: number; }",
      "class A { override static m(): void {} }",
      "class A { m(): void { super.m(); } }",
      "super();",
      "class A { static x: number; }",
      "class A { x; }",
      "class A { x = y; }",
      "class A { declare x: number = 1; }",
      "class A { private #x: number; }",
      "class A { readonly private x: number; }",
      "class A { private private x: number; }",
      "class A { readonly m(): void {} }",
      "class A { get x(y: number): number { return y; } }",
      "class A { set x(): void {} }",
      "class A { set x(y: number): void {} }",
      "class A { get x: number; }",
      "class A { static get x(): number { return 1; } }",
      "class A { private static x = 1; }",
      "class A { private constructor() {} }",
      "class A { # x: number; }",
      "class A { m() {} }",
      "class A { constructor(): void {} }",
      "class A { constructor() {} constructor() {} }",
      "function f(): void { class A {} }",
      "this;",
      "switch (x) { case 1: let y = 1; }",
      "switch (x) { default: break; default: }",
      "switch (x) { x; }",
      "switch (x) { case 1: continue; }",
      "throw\nx;",
      "try {}",
      "try {} catch (e: string) {}",
      "function f(x): void {}",
      "function f(x: number) {}",
      "function f(x?: number, y: number): void {}",
      "if (a) let x = 1;",
      "return 1;",
      "break;",
      "while (a) { l: x; }",
      "f(x) => x;",
      "for (;;) { () => { break; }; }",
      "let undefined = 1;",
      "1 = 2;",
      "let o = { ...a };",
      "let o = { [k]: 1 };",
      "let o = { 'a': 1 };",
      "let o = { f() {} };",
      "let o = { get a() {} };",
      "let o = { default };",
      "type T = { a?: number };",
      "type T = { readonly a: number };",
      "type T = { [k: string]: number };",
      "type T = { f(): void; f(x: number): void };",
      "type T = { f<U>(): void };",
      "type T = { new (): T };",
      "type T = { f() };",
      "type T = { a: number b: number };",
      "interface A extends { a: number }",
      "interface A extends B | C { a: number }",
      "type T = never;",
      "function f(): void { type T = number; }",
    ]
  ) {
    assertEquals(rejects(src), true, src);
  }
});

Deno.test("Map types, new expressions and destructuring of Map entries", () => {
  assertEquals(
    p("let m: Map<string, Map<number, string[]>> = new Map<string, Map<number, string[]>>();"),
    "(let m:Map<string,Map<number,string[]>> (new Map<string,Map<number,string[]>>))",
  );
  assertEquals(p("let m: Map<string, number>= x;"), "(let m:Map<string,number> x)");
  assertEquals(p("let m: Map<string, number>[] = x;"), "(let m:Map<string,number>[] x)");
  assertEquals(p("new Map().get(k);"), "(call (. (new Map) get) k)");
  assertEquals(p("new Map(a);"), "(new Map a)");
  assertEquals(p("for (const [k, v] of m) {}"), "(for-of const [k v] m {})");
  assertEquals(p("for (let [k, v] of m.x) {}"), "(for-of let [k v] (. m x) {})");
  for (
    const src of [
      "new Map;",
      "new a.B();",
      "new (f())();",
      "let m: Map<string> = x;",
      "let m: Map = x;",
      "let m: Map<string, number, boolean> = x;",
      "for (const [k] of m) {}",
      "for (const [k, v, w] of m) {}",
      "for (const [, v] of m) {}",
      "for (const [k, v] in m) {}",
    ]
  ) {
    assertEquals(rejects(src), true, src);
  }
});

Deno.test("type syntax", () => {
  assertEquals(p("let a: (number | undefined)[][] = b;"), "(let a:(number|undefined)[][] b)");
  assertEquals(p("let a: null = b;"), "(let a:null b)");
  assertEquals(p('type K = "a" | 1 | -2 | true;'), '(type K ("a"|1|-2|true))');
  assertEquals(
    p('type K = A | B & { k: "x" } & C[];'),
    '(type K (A|((B&{k:"x"})&C[])))',
  );
});

Deno.test("arrow functions and function types", () => {
  assertEquals(p("f((x) => x + 1);"), "(call f (=> (x) (+ x 1)))");
  assertEquals(p("f(x => x);"), "(call f (=> (x) x))");
  assertEquals(p("let g = (a: number, b): number => a;"), "(let g (=> (a:number b):number a))");
  assertEquals(p("let g = () => { return 1; };"), "(let g (=> () {(return 1)}))");
  assertEquals(
    p("let g = (x: number) => (y: number) => x * y;"),
    "(let g (=> (x:number) (=> (y:number) (* x y))))",
  );
  assertEquals(p("let h = c ? (a) : b;"), "(let h (? c (paren a) b))");
  assertEquals(p("let h = (a): A | B => a;"), "(let h (=> (a):(A|B) a))");
  assertEquals(p("let f: (x: number) => void = g;"), "(let f:(fn (x:number) void) g)");
  assertEquals(p("let f: ((x: E) => boolean) | null = g;"), "(let f:((fn (x:E) boolean)|null) g)");
  assertEquals(p("let f: () => A | B = g;"), "(let f:(fn () (A|B)) g)");
});

Deno.test("named imports and exported declarations", () => {
  assertEquals(
    p('import { a, b, } from "./m.ts";\nimport {} from "../n.ts";\nexport const x = a;'),
    "(import a b ./m.ts)\n(import  ../n.ts)\n(export const x a)",
  );
  assertEquals(p('import * as m from "./m.ts";'), "(import * as m ./m.ts)");
  assertEquals(p('import type { A, B } from "./m";'), "(import type A B ./m)");
  assertEquals(p('export { a, b } from "./m";'), "(export a b ./m)");
  assertEquals(p("export { a, b as c };\nconst a = 1;"), "(export a)\n(export b as c)\n(const a 1)");
  assertEquals(p("let x: m.T = y;"), "(let x:m.T y)");
  assertEquals(p("export function f(): void {}"), "(export function f ():void )");
  assertEquals(
    p("export interface I { n: number }\nexport type T = I;"),
    "(export interface I {n:number})\n(export type T I)",
  );
  for (
    const src of [
      'import x from "./m.ts";',
      'import * from "./m.ts";',
      'import { a as b } from "./m.ts";',
      'import type * as m from "./m.ts";',
      'import { type A } from "./m.ts";',
      'import "./m.ts";',
      "import { a } from m;",
      'import { a } "./m.ts";',
      'function f(): void { import { a } from "./m.ts"; }',
      "export let x = 1;",
      "export { a as b } from './m.ts';",
      "export type { A };",
      "export default 1;",
      "export * from './m.ts';",
      "function f(): void { export const x = 1; }",
    ]
  ) {
    assertEquals(rejects(src), true, src);
  }
});

Deno.test("class declarations", () => {
  assertEquals(
    p(
      "export class A { declare x: number; y: string; constructor(x: number) { this.x = x; } " +
        "get(i?: number): number { return this.x; } static(): void {} }",
    ),
    "(export class A (declare x:number) (y:string) (constructor (x:number) (= (. this x) x)) " +
      "(get (i?:number):number (return (. this x))) (static ():void ))",
  );
  assertEquals(p("class A { declare function: A | null; ; }"), "(class A (declare function:(A|null)))");
  assertEquals(
    p("class B extends A { constructor() { super(1); } override m(): void {} override(): void {} }"),
    "(class B extends A (constructor () (call super 1)) (override m ():void ) (override ():void ))",
  );
  assertEquals(
    p("class A { static m(): number { return 1; } static override n(): void {} static(): void {} }"),
    "(class A (static ():void ) (static m ():number (return 1)) (static override n ():void ))",
  );
  assertEquals(
    p("class A { static x = 1; static y: number | null = A.x; }"),
    "(class A (static x = 1) (static y:(number|null) = (. A x)))",
  );
  assertEquals(
    p(
      "class A extends B implements I, J<number> { public x: number = 1; private readonly y?: string; " +
        "static readonly z = 1; #w = true; f = (a: number): number => a; }",
    ),
    "(class A extends B implements I,J<number> (x:number = 1) (private readonly y:(string|undefined)) " +
      "(private #w:boolean = true) (f:(fn (a:number) number) = (=> (a:number):number a)) (synthesized constructor () ) (static z = 1))",
  );
  assertEquals(
    p(
      "class A { get x(): number { return 1; } set x(v: number) {} protected override get(): void {} " +
        "#m(): void {} get #p(): number { return 1; } }",
    ),
    "(class A (get x ():number (return 1)) (set x (v:number):void ) (protected override get ():void ) " +
      "(private #m ():void ) (private get #p ():number (return 1)))",
  );
});

Deno.test("type parameters and type arguments", () => {
  assertEquals(
    p("class D<K extends C<K>, V> extends B<K, V[]> { m<R>(x: R): D<K, ns.M<R>> {} static w<E>(): void {} }"),
    "(class D<K extends C<K>,V> extends B<K,V[]> (m<R> (x:R):D<K,ns.M<R>> ) (static w<E> ():void ))",
  );
  assertEquals(p("function f<T>(x: T): T | null { return x; }"), "(function f<T> (x:T):(T|null) (return x))");
  assertEquals(p("interface I<T> { a: T }"), "(interface I<T> {a:T})");
  assertEquals(p("type P<A, B> = Map<A, B>;"), "(type P<A,B> Map<A,B>)");
  assertEquals(rejects("class A { constructor<T>() {} }"), true);
  assertEquals(
    p("function f<T extends string = 'a', U = T>(): void {}"),
    '(function f<T extends string = "a",U = T> ():void )',
  );
  assertEquals(p("interface I<T = number> { a: T }"), "(interface I<T = number> {a:T})");
  assertEquals(
    p("interface A<T> extends B<T>, ns.C { a: T }"),
    "(interface A<T> extends B<T>,ns.C {a:T})",
  );
});

Deno.test("positions are offset by the base of the file", () => {
  const diags: Diag[] = [];
  const prog = parse("let x = 1;", 100, diags);
  const s = prog.body[0];
  assertEquals(s !== undefined && s.kind === "VarDecl" ? s.pos : -1, 100);
  parse("let y = #;", 200, diags);
  assertEquals(diags.map((d) => d.pos), [208]);
});

Deno.test("an intrinsic declaration keeps its tokens and its body is not parsed", () => {
  const diags: Diag[] = [];
  const prog = parse(
    "// @zelk-intrinsic\nexport function f(s: string): number { try { return g('{'); } catch { return 0; } }\n" +
      "// other comment\n// @zelk-intrinsic\n/* block */ function h(): void { console.error(1); }",
    0,
    diags,
  );
  assertEquals(diags, []);
  const f = prog.body[0];
  const h = prog.body[1];
  assertEquals(f !== undefined && f.kind === "FuncDecl" ? [f.exported, f.body.length] : [], [true, 0]);
  const keys = "ident function|ident f|punct (|ident s|punct :|ident string|punct )|punct :|ident number|" +
    "punct {|ident try|punct {|ident return|ident g|punct (|str {|punct )|punct ;|punct }|ident catch|" +
    "punct {|ident return|num 0|punct ;|punct }|punct }";
  assertEquals(f !== undefined && f.kind === "FuncDecl" ? f.intrinsic : [], keys.split("|"));
  assertEquals(
    h !== undefined && h.kind === "FuncDecl" && h.intrinsic !== undefined ? h.intrinsic.length : 0,
    15,
  );
  const plain = parse("function k(): void {}", 0, diags).body[0];
  assertEquals(plain !== undefined && plain.kind === "FuncDecl" ? plain.intrinsic : [], undefined);
});

Deno.test("the intrinsic mark must precede a top-level function declaration", () => {
  for (
    const src of [
      "// @zelk-intrinsic\nconst x = 1;",
      "// @zelk-intrinsic",
      "function f(): void {\n  // @zelk-intrinsic\n  g();\n}",
      "// @zelk-intrinsic\nexport const x = 1;",
      "// @zelk-intrinsic\nfunction f(): void { g();",
    ]
  ) {
    assertEquals(rejects(src), true, src);
  }
  assertEquals(rejects("// @zelk-intrinsic extra\nconst x = 1;"), false);
});

Deno.test("regular expression literals", () => {
  assertEquals(p("a = /x+/gi;"), "(= a /x+/gi)");
  assertEquals(p("a = b / c / d;"), "(= a (/ (/ b c) d))");
  assertEquals(p("f(/=\\//, a /= 2);"), "(call f /=\\// (/= a 2))");
  assertEquals(rejects("a = /x\n/;"), true);
});

Deno.test("a module is given the prelude names that it mentions and does not declare", () => {
  const names = (src: string): string[] => parse(src, 0, []).prelude;
  assertEquals(names("const a = 1;"), []);
  assertEquals(names("const r = /a/; const s: RegExp = r;"), ["RegExp"]);
  assertEquals(names("x.replace(a, b); y.split(c); z.match(d);"), ["ZelkString"]);
  assertEquals(names("let m: RegExpMatchArray | null = null;"), ["RegExpMatchArray"]);
  assertEquals(names("class RegExp {} const r = /a/;"), []);
  assertEquals(names('import { RegExp } from "./r.ts"; const r = /a/;'), []);
});

Deno.test("binding patterns are lowered to declarations of the parts of a constant", () => {
  assertEquals(
    p("const [a, , b = 1, ...c] = d;"),
    [
      "(const 01 d)",
      "(const a (idx 01 0))",
      "(const 02 (idx 01 2))",
      "(const b (? (=== 02 undefined) 1 02))",
      "(const c (rest (call (. 01 slice) 3)))",
    ].join("\n"),
  );
  assertEquals(
    p("let {a: [x], b} = d;"),
    ["(const 01 d)", "(const 02 (. 01 a))", "(let x (idx 02 0))", "(let b (. 01 b))"].join("\n"),
  );
});

Deno.test("instanceof takes a class name and binds like a relational operator", () => {
  assertEquals(p("a instanceof B;"), "(instanceof a B)");
  assertEquals(p("a + b instanceof C === d;"), "(=== (instanceof (+ a b) C) d)");
  assertEquals(p("!(a instanceof B) && c;"), "(&& (! (paren (instanceof a B))) c)");
  for (const src of ["a instanceof;", "a instanceof 1;", "a instanceof b.C;", "a instanceof (B);"]) {
    assertEquals(rejects(src), true, src);
  }
});

Deno.test("spread elements of array literals and arguments", () => {
  assertEquals(p("f(a, ...b);"), "(call f a (... b))");
  assertEquals(p("[...a, 1, ...b.c];"), "[(... a) 1 (... (. b c))]");
  assertEquals(p("new C(...a);"), "(new C (... a))");
  for (const src of ["f(...);", "[...];", "...a;"]) assertEquals(rejects(src), true, src);
});
