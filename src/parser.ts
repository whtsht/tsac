import {
  Access,
  ArrowParam,
  AssignOp,
  BinaryOp,
  CatchClause,
  CHAIN_BASE,
  ClassDecl,
  ClassField,
  Constructor,
  ExportName,
  Expr,
  ForOfBinding,
  FuncDecl,
  ImportDecl,
  ImportName,
  Method,
  Param,
  Program,
  PropInit,
  PropSig,
  Signature,
  StaticProp,
  Stmt,
  SwitchClause,
  TypeDecl,
  TypeNode,
  TypeParam,
  VarDecl,
  VarList,
} from "./ast.ts";
import { Diag } from "./diag.ts";
import { INTRINSIC_MARK, opensSubstitution, Token, tokenize, tokenKey } from "./lexer.ts";

interface ParseState {
  toks: Token[];
  i: number;
  diags: Diag[];
  failed: boolean;
  loopDepth: number;
  switchDepth: number;
  inFunction: boolean;
  inClass: boolean;
  usedMarks: Map<number, boolean>;
  temps: number;
  // The names bound by parameters and in function bodies since the start of the current top-level
  // statement (nest counts the parameter lists and function bodies being parsed), and the classes that
  // the statement lifts out of function bodies.
  bound: string[];
  nest: number;
  lifted: ClassDecl[];
  // The lifted classes of the statement, checked when it ends: a name bound after the class counts too.
  liftChecks: LiftCheck[];
  // The tokens that expectTypeArgsEnd has split, as they were: a rewind restores them.
  splits: { tok: Token; text: string; pos: number; nlBefore: boolean; marked: boolean }[];
}

interface LiftCheck {
  name: string;
  from: number;
  to: number;
  boundFrom: number;
  boundTo: number;
}

const RESERVED: string[] = [
  "break",
  "case",
  "catch",
  "class",
  "const",
  "continue",
  "debugger",
  "default",
  "delete",
  "do",
  "else",
  "enum",
  "export",
  "extends",
  "false",
  "finally",
  "for",
  "function",
  "if",
  "import",
  "in",
  "instanceof",
  "new",
  "null",
  "return",
  "super",
  "switch",
  "this",
  "throw",
  "true",
  "try",
  "typeof",
  "var",
  "void",
  "while",
  "with",
  "yield",
  "let",
  "static",
  "implements",
  "interface",
  "package",
  "private",
  "protected",
  "public",
  "await",
  "arguments",
  "eval",
  "undefined",
  "NaN",
  "Infinity",
];

const UNSUPPORTED_EXPR_KEYWORDS: string[] = [
  "function",
  "void",
  "delete",
  "await",
  "yield",
  "import",
];

function cur(st: ParseState): Token {
  const t = st.toks[st.i];
  if (t !== undefined) return t;
  return { kind: "eof", text: "", value: "", num: 0, pos: 0, nlBefore: false, marked: false };
}

function next(st: ParseState): Token {
  const t = st.toks[st.i + 1];
  if (t !== undefined) return t;
  return cur(st);
}

function err(st: ParseState, pos: number, message: string): void {
  if (st.failed) return;
  st.failed = true;
  st.diags.push({ pos: pos, message: message });
}

function rejectStmt(st: ParseState, pos: number, message: string): Stmt {
  err(st, pos, message);
  return { kind: "Empty", pos: pos };
}

function rejectExpr(st: ParseState, pos: number, message: string): Expr {
  err(st, pos, message);
  return { kind: "Num", value: 0, pos: pos };
}

function isPunct(st: ParseState, p: string): boolean {
  const t = cur(st);
  return t.kind === "punct" && t.text === p;
}

function isKeyword(st: ParseState, k: string): boolean {
  const t = cur(st);
  return t.kind === "ident" && t.text === k;
}

function describe(t: Token): string {
  if (t.kind === "eof") return "end of file";
  return "'" + t.text + "'";
}

function expectPunct(st: ParseState, p: string): void {
  if (isPunct(st, p)) {
    st.i += 1;
  } else {
    err(st, cur(st).pos, "expected '" + p + "' but found " + describe(cur(st)));
  }
}

function atStatementEnd(st: ParseState): boolean {
  const t = cur(st);
  return isPunct(st, ";") || isPunct(st, "}") || t.kind === "eof" || t.nlBefore;
}

function expectSemicolon(st: ParseState): void {
  if (isPunct(st, ";")) st.i += 1;
  else if (!atStatementEnd(st)) err(st, cur(st).pos, "expected ';' but found " + describe(cur(st)));
}

function bindingName(st: ParseState): string {
  const t = cur(st);
  if (t.kind !== "ident") {
    err(st, t.pos, "expected an identifier but found " + describe(t));
    return "";
  }
  if (RESERVED.includes(t.text)) {
    err(st, t.pos, "'" + t.text + "' cannot be used as a binding name");
    return "";
  }
  st.i += 1;
  if (st.nest > 0) st.bound.push(t.text);
  return t.text;
}

function parseType(st: ParseState): TypeNode {
  const pos = cur(st).pos;
  if (isPunct(st, "|")) st.i += 1;
  const types: TypeNode[] = [parseIntersectionType(st)];
  while (!st.failed && isPunct(st, "|")) {
    st.i += 1;
    types.push(parseIntersectionType(st));
  }
  if (types.length === 1) {
    const only = types[0];
    if (only !== undefined) return only;
  }
  return { kind: "TUnion", types: types, pos: pos };
}

function parseIntersectionType(st: ParseState): TypeNode {
  let t = parseArrayType(st);
  while (!st.failed && isPunct(st, "&")) {
    const pos = cur(st).pos;
    st.i += 1;
    t = { kind: "TIntersect", left: t, right: parseArrayType(st), pos: pos };
  }
  return t;
}

function parseArrayType(st: ParseState): TypeNode {
  let t = parsePrimaryType(st);
  while (!st.failed && isPunct(st, "[") && !cur(st).nlBefore) {
    const pos = cur(st).pos;
    st.i += 1;
    expectPunct(st, "]");
    t = { kind: "TArray", elem: t, pos: pos };
  }
  return t;
}

function parsePrimaryType(st: ParseState): TypeNode {
  const t = cur(st);
  if (t.kind === "punct" && t.text === "(" && isArrowAhead(st)) {
    const params = parseParams(st, undefined);
    rejectInitializers(st, params);
    expectPunct(st, "=>");
    return { kind: "TFunc", params: params, ret: parseType(st), pos: t.pos };
  }
  if (t.kind === "punct" && t.text === "(") {
    st.i += 1;
    const inner = parseType(st);
    expectPunct(st, ")");
    return inner;
  }
  if (t.kind === "punct" && t.text === "{") return parseObjectType(st);
  if (t.kind === "punct" && t.text === "[") return parseTupleType(st);
  if (t.kind === "str") {
    st.i += 1;
    return { kind: "TStr", value: t.value, pos: t.pos };
  }
  if (t.kind === "num") {
    st.i += 1;
    return { kind: "TNum", value: t.num, pos: t.pos };
  }
  if (t.kind === "punct" && t.text === "-" && next(st).kind === "num") {
    const n = next(st);
    st.i += 2;
    return { kind: "TNum", value: -n.num, pos: t.pos };
  }
  if (t.kind === "ident" && (t.text === "true" || t.text === "false")) {
    st.i += 1;
    return { kind: "TBool", value: t.text === "true", pos: t.pos };
  }
  if (t.kind === "ident") {
    const n = t.text;
    if (
      n === "number" || n === "string" || n === "boolean" || n === "undefined" || n === "null" ||
      n === "void" || n === "unknown" || n === "any" || n === "symbol"
    ) {
      st.i += 1;
      return { kind: "TPrim", name: n, pos: t.pos };
    }
    if (n === "unique" && next(st).kind === "ident" && next(st).text === "symbol") {
      err(st, t.pos, "'unique symbol' types are only allowed on const declarations.");
      return { kind: "TPrim", name: "unknown", pos: t.pos };
    }
    if (n === "Map") {
      st.i += 1;
      const args: TypeNode[] = isPunct(st, "<") ? parseTypeArgs(st) : [];
      const key = args[0];
      const value = args[1];
      if (args.length !== 2 || key === undefined || value === undefined) {
        err(st, t.pos, "Generic type 'Map<K, V>' requires 2 type argument(s).");
        return { kind: "TPrim", name: "unknown", pos: t.pos };
      }
      return { kind: "TMap", key: key, value: value, pos: t.pos };
    }
    if (!RESERVED.includes(n) && !UNSUPPORTED_TYPE_NAMES.includes(n)) {
      st.i += 1;
      let qualifier: string | undefined = undefined;
      let name = n;
      if (isPunct(st, ".")) {
        st.i += 1;
        qualifier = n;
        name = bindingName(st);
      }
      const args = !st.failed && isPunct(st, "<") ? parseTypeArgs(st) : undefined;
      return { kind: "TRef", name: name, qualifier: qualifier, args: args, pos: t.pos };
    }
  }
  err(st, t.pos, "unsupported type: " + describe(t));
  return { kind: "TPrim", name: "unknown", pos: t.pos };
}

function parseTupleType(st: ParseState): TypeNode {
  const pos = cur(st).pos;
  st.i += 1;
  const elems: TypeNode[] = [];
  while (!st.failed && !isPunct(st, "]")) {
    elems.push(parseType(st));
    if (!isPunct(st, "]")) expectPunct(st, ",");
  }
  expectPunct(st, "]");
  return { kind: "TTuple", elems: elems, pos: pos };
}

function parseTypeArgs(st: ParseState): TypeNode[] {
  st.i += 1;
  const args: TypeNode[] = [parseType(st)];
  while (!st.failed && isPunct(st, ",")) {
    st.i += 1;
    args.push(parseType(st));
  }
  expectTypeArgsEnd(st);
  return args;
}

function parseTypeParams(st: ParseState): TypeParam[] {
  const out: TypeParam[] = [];
  if (st.failed || !isPunct(st, "<")) return out;
  st.i += 1;
  while (!st.failed) {
    const pos = cur(st).pos;
    const name = bindingName(st);
    let constraint: TypeNode | undefined = undefined;
    if (!st.failed && isKeyword(st, "extends")) {
      st.i += 1;
      constraint = parseType(st);
    }
    let dflt: TypeNode | undefined = undefined;
    if (!st.failed && isPunct(st, "=")) {
      st.i += 1;
      dflt = parseType(st);
    }
    out.push({ name: name, constraint: constraint, default: dflt, pos: pos });
    if (st.failed || !isPunct(st, ",")) break;
    st.i += 1;
  }
  expectTypeArgsEnd(st);
  return out;
}

function expectTypeArgsEnd(st: ParseState): void {
  const t = cur(st);
  if (t.kind === "punct" && t.text.length > 1 && t.text.charAt(0) === ">") {
    const rest = t.text.slice(1);
    st.splits.push({ tok: t, text: t.text, pos: t.pos, nlBefore: t.nlBefore, marked: t.marked });
    t.text = rest;
    t.value = rest;
    t.pos = t.pos + 1;
    t.nlBefore = false;
    t.marked = false;
    return;
  }
  expectPunct(st, ">");
}

// TypeScript's parseTypeArgumentsInExpression: the type arguments of a call, kept only when the token after
// them can follow them (canFollowTypeArgumentsInExpression); otherwise the parser rewinds and the '<' is a
// comparison.
function tryCallTypeArgs(st: ParseState): TypeNode[] | undefined {
  const start = st.i;
  const diags = st.diags.length;
  const splits = st.splits.length;
  const args = parseTypeArgs(st);
  // reScanGreaterToken: the list ends at a whole '>' token, not at the first character of '>=' or '>>'.
  const last = st.splits.length > splits ? st.splits[st.splits.length - 1] : undefined;
  const split = last !== undefined && last.tok === cur(st);
  if (!st.failed && !split && canFollowTypeArgs(st)) return args;
  st.failed = false;
  while (st.diags.length > diags) st.diags.pop();
  while (st.splits.length > splits) {
    const s = st.splits.pop();
    if (s === undefined) continue;
    s.tok.text = s.text;
    s.tok.value = s.text;
    s.tok.pos = s.pos;
    s.tok.nlBefore = s.nlBefore;
    s.tok.marked = s.marked;
  }
  st.i = start;
  return undefined;
}

function canFollowTypeArgs(st: ParseState): boolean {
  const t = cur(st);
  if (t.kind === "template") return t.text.startsWith("`");
  if (t.kind === "punct" && t.text === "(") return true;
  // A '>' that continues '>>', '>>>', '>=' or '>>=' is a '>' token for TypeScript's scanner.
  if (t.kind === "punct" && (t.text.startsWith(">") || ["<", "+", "-"].includes(t.text))) return false;
  if (t.nlBefore || t.kind === "eof") return true;
  if (t.kind === "punct") return !["[", "{", "!", "~", "++", "--"].includes(t.text);
  if (t.kind === "ident") return ["in", "instanceof", "as", "satisfies"].includes(t.text);
  return false;
}

const UNSUPPORTED_TYPE_NAMES: string[] = ["never", "object", "bigint"];

function parseObjectType(st: ParseState): TypeNode {
  const pos = cur(st).pos;
  st.i += 1;
  const props: PropSig[] = [];
  while (!st.failed && !isPunct(st, "}")) {
    const t = cur(st);
    if (t.kind !== "ident") {
      if (t.kind === "punct" && t.text === "[") err(st, t.pos, "index signatures are not supported");
      else if (t.kind === "punct" && t.text === "(") err(st, t.pos, "call signatures are not supported");
      else err(st, t.pos, "property names other than identifiers are not supported");
      break;
    }
    if (t.text === "readonly" && next(st).kind === "ident") {
      err(st, t.pos, "readonly properties are not supported yet");
      break;
    }
    st.i += 1;
    if (isPunct(st, "?")) {
      err(st, cur(st).pos, "optional properties are not supported yet");
      break;
    }
    if (isPunct(st, "<")) {
      err(st, cur(st).pos, "generic method signatures are not supported yet");
      break;
    }
    if (isPunct(st, "(")) {
      if (t.text === "new") {
        err(st, t.pos, "construct signatures are not supported");
        break;
      }
      for (const p of props) {
        if (p.name === t.text && p.method) {
          err(st, t.pos, "overloaded method signatures are not supported");
          break;
        }
      }
      if (st.failed) break;
      const params = parseParams(st, undefined);
      rejectInitializers(st, params);
      if (!st.failed && !isPunct(st, ":")) {
        err(
          st,
          t.pos,
          "'" + t.text + "', which lacks return-type annotation, implicitly has an 'any' return type.",
        );
        break;
      }
      expectPunct(st, ":");
      const ret = parseType(st);
      props.push({
        name: t.text,
        type: { kind: "TFunc", params: params, ret: ret, pos: t.pos },
        method: true,
        pos: t.pos,
      });
    } else {
      expectPunct(st, ":");
      const type = parseType(st);
      props.push({ name: t.text, type: type, method: false, pos: t.pos });
    }
    if (isPunct(st, ",")) st.i += 1;
    else expectSemicolon(st);
  }
  expectPunct(st, "}");
  return { kind: "TObject", props: props, pos: pos };
}

interface BinInfo {
  prec: number;
  op: BinaryOp | "as" | "instanceof" | undefined;
}

function binaryInfo(t: Token): BinInfo | undefined {
  if (t.kind === "ident") {
    if (t.text === "as") return { prec: 8, op: "as" };
    if (t.text === "instanceof") return { prec: 8, op: "instanceof" };
    if (t.text === "in") return { prec: 8, op: undefined };
    return undefined;
  }
  if (t.kind !== "punct") return undefined;
  const p = t.text;
  if (p === "||") return { prec: 2, op: "||" };
  if (p === "&&") return { prec: 3, op: "&&" };
  if (p === "|") return { prec: 4, op: "|" };
  if (p === "^") return { prec: 5, op: "^" };
  if (p === "&") return { prec: 6, op: "&" };
  if (p === "===") return { prec: 7, op: "===" };
  if (p === "!==") return { prec: 7, op: "!==" };
  if (p === "==" || p === "!=") return { prec: 7, op: undefined };
  if (p === "<") return { prec: 8, op: "<" };
  if (p === ">") return { prec: 8, op: ">" };
  if (p === "<=") return { prec: 8, op: "<=" };
  if (p === ">=") return { prec: 8, op: ">=" };
  if (p === "<<") return { prec: 9, op: "<<" };
  if (p === ">>") return { prec: 9, op: ">>" };
  if (p === ">>>") return { prec: 9, op: ">>>" };
  if (p === "+") return { prec: 10, op: "+" };
  if (p === "-") return { prec: 10, op: "-" };
  if (p === "*") return { prec: 11, op: "*" };
  if (p === "/") return { prec: 11, op: "/" };
  if (p === "%") return { prec: 11, op: "%" };
  if (p === "**") return { prec: 12, op: undefined };
  return undefined;
}

const ASSIGN_OPS: AssignOp[] = [
  "=",
  "+=",
  "-=",
  "*=",
  "/=",
  "%=",
  "&=",
  "|=",
  "^=",
  "<<=",
  ">>=",
  ">>>=",
  "&&=",
  "||=",
  "??=",
];

function toAssignOp(p: string): AssignOp | undefined {
  for (const op of ASSIGN_OPS) {
    if (op === p) return op;
  }
  return undefined;
}

const UNSUPPORTED_ASSIGN: string[] = ["**="];

function parseExpr(st: ParseState): Expr {
  if (isPunct(st, ",")) {
    err(st, cur(st).pos, "expected an expression");
  }
  const e = parseAssign(st);
  if (!st.failed && isPunct(st, ",")) {
    err(st, cur(st).pos, "the comma operator is not supported");
  }
  return e;
}

function isAssignTarget(e: Expr): boolean {
  return e.kind === "Ident" || e.kind === "Member" || e.kind === "Index";
}

function parseAssign(st: ParseState): Expr {
  const t = cur(st);
  if (t.kind === "punct" && t.text === "(" && (isArrowAhead(st) || isAnnotatedArrowAhead(st))) {
    return parseArrow(st);
  }
  const n = next(st);
  if (t.kind === "ident" && n.kind === "punct" && n.text === "=>" && !RESERVED.includes(t.text)) {
    return parseArrow(st);
  }
  const left = parseCoalesce(st);
  if (st.failed) return left;
  const op = cur(st);
  if (op.kind === "punct") {
    if (UNSUPPORTED_ASSIGN.includes(op.text)) {
      err(st, op.pos, "unsupported assignment operator: " + op.text);
      return left;
    }
    const aop = toAssignOp(op.text);
    if (aop !== undefined) {
      if (!isAssignTarget(left)) {
        const pattern = aop === "=" && (left.kind === "ArrayLit" || left.kind === "ObjectLit");
        err(st, op.pos, pattern ? "destructuring assignment is not supported" : "invalid assignment target");
        return left;
      }
      st.i += 1;
      const value = parseAssign(st);
      return { kind: "Assign", op: aop, target: left, value: value, pos: op.pos };
    }
    if (op.text === "?") {
      st.i += 1;
      const then = parseAssign(st);
      if (st.failed) return then;
      expectPunct(st, ":");
      const els = parseAssign(st);
      return { kind: "Cond", cond: left, then: then, else: els, pos: op.pos };
    } else if (op.text === "=>") {
      err(st, op.pos, "only a parameter list or a single parameter name can precede '=>'");
    }
  }
  return left;
}

function parseArrow(st: ParseState): Expr {
  const pos = cur(st).pos;
  const params: ArrowParam[] = [];
  const prologue: Stmt[] = [];
  if (!isPunct(st, "(")) {
    st.nest += 1;
    const name = bindingName(st);
    st.nest -= 1;
    params.push({
      name: name,
      type: undefined,
      optional: false,
      rest: false,
      init: undefined,
      pos: pos,
    });
  } else {
    st.i += 1;
    let sawOptional = false;
    while (!st.failed && !isPunct(st, ")")) {
      const ppos = cur(st).pos;
      const rest = parseRestMark(st);
      const name = parseParamName(st, prologue);
      const optional = parseOptionalMark(st, rest);
      let type: TypeNode | undefined = undefined;
      if (!st.failed && isPunct(st, ":")) {
        st.i += 1;
        type = parseType(st);
      }
      const init = parseDefault(st, optional, rest);
      sawOptional = checkParamOrder(st, sawOptional, optional, rest || init !== undefined, ppos);
      params.push({ name: name, type: type, optional: optional, rest: rest, init: init, pos: ppos });
      if (rest && !st.failed && !isPunct(st, ")")) {
        err(st, ppos, "A rest parameter must be last in a parameter list.");
      }
      if (!isPunct(st, ")")) expectPunct(st, ",");
    }
    expectPunct(st, ")");
  }
  let ret: TypeNode | undefined = undefined;
  if (!st.failed && isPunct(st, ":")) {
    st.i += 1;
    ret = parseType(st);
  }
  const arrowPos = cur(st).pos;
  expectPunct(st, "=>");
  if (st.failed) return { kind: "Num", value: 0, pos: pos };
  if (!isPunct(st, "{")) {
    const e = parseAssign(st);
    const body = prologue.length === 0 ? undefined : prologue;
    return { kind: "Arrow", params: params, ret: ret, body: body, expr: e, pos: arrowPos };
  }
  const body = parseFunctionBody(st, prologue);
  return { kind: "Arrow", params: params, ret: ret, body: body, expr: undefined, pos: arrowPos };
}

function isAnnotatedArrowAhead(st: ParseState): boolean {
  let depth = 0;
  let j = st.i;
  let afterParams = false;
  while (j < st.toks.length) {
    const t = st.toks[j];
    if (t === undefined || t.kind === "eof") return false;
    if (t.kind === "punct") {
      const angle = afterParams && (t.text === "<" || t.text === ">");
      if (t.text === "(" || t.text === "[" || t.text === "{" || (angle && t.text === "<")) depth += 1;
      else if (t.text === ")" || t.text === "]" || t.text === "}" || (angle && t.text === ">")) {
        depth -= 1;
        if (depth < 0) return false;
        if (depth === 0 && !afterParams) {
          const n = st.toks[j + 1];
          if (n === undefined || n.kind !== "punct" || n.text !== ":") return false;
          afterParams = true;
          j += 1;
        }
      } else if (afterParams && depth === 0) {
        if (t.text === "=>") return true;
        if (t.text !== "|" && t.text !== "&" && t.text !== "." && t.text !== "-") return false;
      }
    }
    j += 1;
  }
  return false;
}

function isArrowAhead(st: ParseState): boolean {
  let depth = 0;
  let j = st.i;
  while (j < st.toks.length) {
    const t = st.toks[j];
    if (t === undefined || t.kind === "eof") return false;
    if (t.kind === "punct" && (t.text === "(" || t.text === "[" || t.text === "{")) depth += 1;
    if (t.kind === "punct" && (t.text === ")" || t.text === "]" || t.text === "}")) {
      depth -= 1;
      if (depth === 0) {
        const n = st.toks[j + 1];
        return n !== undefined && n.kind === "punct" && n.text === "=>";
      }
    }
    j += 1;
  }
  return false;
}

function isLogical(e: Expr): boolean {
  return e.kind === "Binary" && (e.op === "&&" || e.op === "||");
}

function parseCoalesce(st: ParseState): Expr {
  let left = parseBinary(st, 2);
  if (st.failed || !isPunct(st, "??")) return left;
  if (isLogical(left)) {
    err(st, cur(st).pos, "'??' cannot be mixed with '&&' or '||' without parentheses");
    return left;
  }
  while (!st.failed && isPunct(st, "??")) {
    const pos = cur(st).pos;
    st.i += 1;
    const right = parseBinary(st, 4);
    left = { kind: "Binary", op: "??", left: left, right: right, pos: pos };
  }
  if (!st.failed && (isPunct(st, "&&") || isPunct(st, "||"))) {
    err(st, cur(st).pos, "'??' cannot be mixed with '&&' or '||' without parentheses");
  }
  return left;
}

function parseBinary(st: ParseState, minPrec: number): Expr {
  let left = parseUnary(st);
  while (!st.failed) {
    const t = cur(st);
    const info = binaryInfo(t);
    if (info === undefined || info.prec < minPrec) break;
    const op = info.op;
    if (op === undefined) {
      err(st, t.pos, "unsupported operator: " + t.text);
      break;
    }
    if (op === "as") {
      st.i += 1;
      if (isKeyword(st, "const")) {
        st.i += 1;
        left = { kind: "AsConst", expr: left, pos: t.pos };
        continue;
      }
      const type = parseType(st);
      left = { kind: "As", expr: left, type: type, pos: t.pos };
      continue;
    }
    if (op === "instanceof") {
      st.i += 1;
      const c = cur(st);
      if (c.kind !== "ident" || RESERVED.includes(c.text)) {
        err(st, c.pos, "the right side of 'instanceof' must be the name of a class");
        break;
      }
      st.i += 1;
      left = { kind: "InstanceOf", expr: left, cls: c.text, pos: t.pos };
      continue;
    }
    st.i += 1;
    const right = parseBinary(st, info.prec + 1);
    left = { kind: "Binary", op: op, left: left, right: right, pos: t.pos };
  }
  return left;
}

function parseUnary(st: ParseState): Expr {
  const t = cur(st);
  if (t.kind === "punct") {
    if (t.text === "!" || t.text === "-" || t.text === "+" || t.text === "~") {
      st.i += 1;
      const operand = parseUnary(st);
      if (!st.failed && isPunct(st, "**")) err(st, cur(st).pos, "unsupported operator: **");
      const op = t.text === "!" ? "!" : t.text === "-" ? "-" : t.text === "~" ? "~" : "+";
      return { kind: "Unary", op: op, operand: operand, pos: t.pos };
    }
    if (t.text === "++" || t.text === "--") {
      st.i += 1;
      const target = parseUnary(st);
      if (!st.failed && !isAssignTarget(target)) err(st, t.pos, t.text + " has an invalid operand");
      return { kind: "Update", op: t.text === "++" ? "++" : "--", prefix: true, target: target, pos: t.pos };
    }
  }
  if (t.kind === "ident" && t.text === "typeof") {
    st.i += 1;
    const operand = parseUnary(st);
    return { kind: "Unary", op: "typeof", operand: operand, pos: t.pos };
  }
  return parsePostfix(st);
}

function parsePostfix(st: ParseState): Expr {
  const e = parseCallMember(st);
  const t = cur(st);
  if (!st.failed && t.kind === "punct" && (t.text === "++" || t.text === "--") && !t.nlBefore) {
    if (!isAssignTarget(e)) {
      err(st, t.pos, t.text + " has an invalid operand");
      return e;
    }
    st.i += 1;
    return { kind: "Update", op: t.text === "++" ? "++" : "--", prefix: false, target: e, pos: t.pos };
  }
  return e;
}

function parseCallMember(st: ParseState): Expr {
  return parseAccesses(st, parsePrimary(st));
}

// Parses the member accesses, element accesses, calls and non-null assertions that follow e.
function parseAccesses(st: ParseState, object: Expr): Expr {
  let e = object;
  while (!st.failed) {
    const t = cur(st);
    if (t.kind === "template" && t.text.startsWith("`")) {
      err(st, t.pos, "tagged templates are not supported");
      break;
    }
    if (t.kind !== "punct") break;
    if (t.text === ".") {
      st.i += 1;
      const n = cur(st);
      if (n.kind === "punct" && n.text === "#" && next(st).kind === "ident" && next(st).pos === n.pos + 1) {
        if (!st.inClass) {
          err(st, n.pos, "Private field '#" + next(st).text + "' must be declared in an enclosing class.");
          break;
        }
        e = { kind: "Member", object: e, name: "#" + next(st).text, pos: n.pos };
        st.i += 2;
        continue;
      }
      if (n.kind !== "ident") {
        err(st, n.pos, "expected a property name");
        break;
      }
      st.i += 1;
      e = { kind: "Member", object: e, name: n.text, pos: n.pos };
    } else if (t.text === "[") {
      st.i += 1;
      const index = parseExpr(st);
      expectPunct(st, "]");
      e = { kind: "Index", object: e, index: index, pos: t.pos };
    } else if (t.text === "(" || t.text === "<") {
      const typeArgs = t.text === "<" ? tryCallTypeArgs(st) : undefined;
      if (t.text === "<" && typeArgs === undefined) break;
      if (!isPunct(st, "(")) {
        err(
          st,
          cur(st).pos,
          "instantiation expressions and tagged templates with type arguments are not supported",
        );
        break;
      }
      e = { kind: "Call", callee: e, typeArgs: typeArgs, args: parseArgs(st), pos: t.pos };
    } else if (t.text === "?.") {
      st.i += 1;
      const base: Expr = { kind: "Ident", name: CHAIN_BASE, pos: t.pos };
      const n = cur(st);
      let first: Expr;
      if (n.kind === "ident") {
        st.i += 1;
        first = { kind: "Member", object: base, name: n.text, pos: n.pos };
      } else if (isPunct(st, "[")) {
        st.i += 1;
        const index = parseExpr(st);
        expectPunct(st, "]");
        first = { kind: "Index", object: base, index: index, pos: n.pos };
      } else if (isPunct(st, "(")) {
        err(st, n.pos, "optional calls ('?.()') are not supported");
        break;
      } else {
        err(st, n.pos, "expected a property name");
        break;
      }
      return { kind: "OptChain", object: e, rest: parseAccesses(st, first), pos: t.pos };
    } else if (t.text === "!" && !t.nlBefore) {
      st.i += 1;
      e = { kind: "NonNull", expr: e, pos: t.pos };
    } else {
      break;
    }
  }
  return e;
}

// An argument of a call or an element of an array literal: an expression, or `...` and an expression.
function parseSpreadOr(st: ParseState): Expr {
  const pos = cur(st).pos;
  if (!isPunct(st, "...")) return parseAssign(st);
  st.i += 1;
  return { kind: "Spread", expr: parseAssign(st), pos: pos };
}

function parseArgs(st: ParseState): Expr[] {
  st.i += 1;
  const args: Expr[] = [];
  while (!st.failed && !isPunct(st, ")")) {
    args.push(parseSpreadOr(st));
    if (!isPunct(st, ")")) expectPunct(st, ",");
  }
  expectPunct(st, ")");
  return args;
}

function parseNew(st: ParseState): Expr {
  const pos = cur(st).pos;
  st.i += 1;
  const c = cur(st);
  const unsupported = "'new' is only supported in the forms 'new Name(...)' and 'new Name<...>(...)'";
  if (c.kind !== "ident" || RESERVED.includes(c.text)) return rejectExpr(st, c.pos, unsupported);
  st.i += 1;
  const typeArgs = isPunct(st, "<") ? parseTypeArgs(st) : undefined;
  if (!st.failed && !isPunct(st, "(")) return rejectExpr(st, cur(st).pos, unsupported);
  if (st.failed) return { kind: "Num", value: 0, pos: pos };
  return { kind: "New", callee: c.text, typeArgs: typeArgs, args: parseArgs(st), pos: pos };
}

function parsePrimary(st: ParseState): Expr {
  const t = cur(st);
  if (t.kind === "num") {
    st.i += 1;
    return { kind: "Num", value: t.num, pos: t.pos };
  }
  if (t.kind === "str") {
    st.i += 1;
    return { kind: "Str", value: t.value, pos: t.pos };
  }
  if (t.kind === "regex") {
    st.i += 1;
    return { kind: "Regex", pattern: t.value, flags: t.text.slice(t.value.length + 2), pos: t.pos };
  }
  if (t.kind === "template" && t.text.startsWith("`")) return parseTemplate(st);
  if (t.kind === "ident") {
    if (t.text === "true" || t.text === "false") {
      st.i += 1;
      return { kind: "Bool", value: t.text === "true", pos: t.pos };
    }
    if (t.text === "null") {
      st.i += 1;
      return { kind: "Null", pos: t.pos };
    }
    if (t.text === "new") return parseNew(st);
    if (t.text === "this") {
      if (!st.inClass) {
        err(st, t.pos, "'this' is only supported in the methods and the constructor of a class");
        return { kind: "Num", value: 0, pos: t.pos };
      }
      st.i += 1;
      return { kind: "Ident", name: "this", pos: t.pos };
    }
    if (t.text === "super") {
      const n = next(st);
      if (n.kind !== "punct" || n.text !== "(") {
        return rejectExpr(st, t.pos, "'super' is only supported in a call 'super(...)' in a constructor");
      }
      if (!st.inClass) {
        return rejectExpr(
          st,
          t.pos,
          "Super calls are not permitted outside constructors or in nested functions inside constructors.",
        );
      }
      st.i += 1;
      return { kind: "Ident", name: "super", pos: t.pos };
    }
    if (t.text === "class") {
      return rejectExpr(
        st,
        t.pos,
        "class expressions are only supported as the initializer of a 'const' declaration",
      );
    }
    if (UNSUPPORTED_EXPR_KEYWORDS.includes(t.text)) {
      return rejectExpr(st, t.pos, "unsupported syntax: " + t.text);
    }
    if (RESERVED.includes(t.text) && t.text !== "undefined" && t.text !== "NaN" && t.text !== "Infinity") {
      return rejectExpr(st, t.pos, "expected an expression but found " + describe(t));
    }
    st.i += 1;
    return { kind: "Ident", name: t.text, pos: t.pos };
  }
  if (t.kind === "punct") {
    if (t.text === "(") {
      st.i += 1;
      const inner = parseExpr(st);
      expectPunct(st, ")");
      return { kind: "Paren", expr: inner, pos: t.pos };
    }
    if (t.text === "[") {
      st.i += 1;
      const elems: Expr[] = [];
      while (!st.failed && !isPunct(st, "]")) {
        if (isPunct(st, ",")) {
          err(st, cur(st).pos, "array literals with elisions are rejected because they create holes");
          break;
        }
        elems.push(parseSpreadOr(st));
        if (!isPunct(st, "]")) expectPunct(st, ",");
      }
      expectPunct(st, "]");
      return { kind: "ArrayLit", elems: elems, pos: t.pos };
    }
    if (t.text === "{") return parseObjectLit(st);
  }
  return rejectExpr(st, t.pos, "expected an expression but found " + describe(t));
}

// A template literal is the concatenation of its strings and substitutions, as TypeScript's ES2015 transform
// lowers it: `a${x}b` is "a" + x + "b". The first operand is a string, so each '+' converts the substitution
// with ToString, as the template does.
function parseTemplate(st: ParseState): Expr {
  let part = cur(st);
  st.i += 1;
  let e: Expr = { kind: "Str", value: part.value, pos: part.pos };
  while (!st.failed && opensSubstitution(part)) {
    const sub = parseExpr(st);
    e = { kind: "Binary", op: "+", left: e, right: sub, pos: sub.pos };
    part = cur(st);
    if (part.kind !== "template" || !part.text.startsWith("}")) {
      err(st, part.pos, "expected '}' but found " + describe(part));
      break;
    }
    st.i += 1;
    if (part.value !== "") {
      e = {
        kind: "Binary",
        op: "+",
        left: e,
        right: { kind: "Str", value: part.value, pos: part.pos },
        pos: part.pos,
      };
    }
  }
  return e;
}

function parseObjectLit(st: ParseState): Expr {
  const pos = cur(st).pos;
  st.i += 1;
  const props: PropInit[] = [];
  while (!st.failed && !isPunct(st, "}")) {
    const t = cur(st);
    if (t.kind === "punct" && t.text === "...") {
      err(st, t.pos, "spread syntax is not supported in an object literal");
      break;
    }
    if (t.kind !== "ident") {
      err(st, t.pos, "property names other than identifiers are not supported");
      break;
    }
    const n = next(st);
    if (n.kind === "ident" || (n.kind === "punct" && (n.text === "(" || n.text === "<" || n.text === "*"))) {
      err(st, t.pos, "methods, getters and setters are not supported");
      break;
    }
    if (n.kind === "punct" && n.text === ":") {
      st.i += 2;
      props.push({ name: t.text, value: parseAssign(st), pos: t.pos });
    } else {
      const name = bindingName(st);
      props.push({ name: name, value: { kind: "Ident", name: name, pos: t.pos }, pos: t.pos });
    }
    if (!isPunct(st, "}")) expectPunct(st, ",");
  }
  expectPunct(st, "}");
  return { kind: "ObjectLit", props: props, pos: pos };
}

// One VarDecl for each variable of the declaration. A variable after the first is at the position of its
// name, which identifies its declaration.
function parseVarDecls(st: ParseState): VarDecl[] {
  const kw = cur(st);
  const decl = kw.text === "const" ? "const" : "let";
  st.i += 1;
  const decls: VarDecl[] = [];
  parseDeclarator(st, decl, kw.pos, decls);
  while (!st.failed && isPunct(st, ",")) {
    st.i += 1;
    parseDeclarator(st, decl, cur(st).pos, decls);
  }
  return decls;
}

// A binding pattern, as ECMA-262 14.3.3 defines it. Each position that declares a variable or holds a
// nested pattern is the position of the variable's name or of the pattern's first token.
type Pattern =
  | { kind: "Name"; name: string; pos: number }
  | { kind: "Array"; elems: (PatternElem | undefined)[]; rest: Pattern | undefined; pos: number }
  | { kind: "Object"; props: PatternProp[]; pos: number };

// init is the default value, which applies when the value is undefined, and eqPos is the position of its '='.
interface PatternElem {
  target: Pattern;
  init: Expr | undefined;
  eqPos: number;
}

interface PatternProp {
  key: string;
  elem: PatternElem;
}

function parsePattern(st: ParseState): Pattern {
  const t = cur(st);
  if (t.kind !== "punct" || (t.text !== "[" && t.text !== "{")) {
    return { kind: "Name", name: bindingName(st), pos: t.pos };
  }
  st.i += 1;
  const isArray = t.text === "[";
  const close = isArray ? "]" : "}";
  const elems: (PatternElem | undefined)[] = [];
  const props: PatternProp[] = [];
  let rest: Pattern | undefined = undefined;
  while (!st.failed && !isPunct(st, close)) {
    if (isArray && isPunct(st, ",")) {
      st.i += 1;
      elems.push(undefined);
      continue;
    }
    if (isPunct(st, "...")) {
      if (!isArray) {
        err(st, cur(st).pos, "a rest element in an object destructuring pattern is not supported");
        break;
      }
      st.i += 1;
      rest = parsePattern(st);
      if (!st.failed && !isPunct(st, close)) {
        err(st, cur(st).pos, "A rest element must be last in a destructuring pattern.");
      }
      break;
    }
    if (isArray) {
      elems.push(parsePatternElem(st, parsePattern(st)));
    } else {
      const key = cur(st);
      if (key.kind !== "ident") {
        err(st, key.pos, "property names other than identifiers are not supported");
        break;
      }
      let target: Pattern;
      if (next(st).kind === "punct" && next(st).text === ":") {
        st.i += 2;
        target = parsePattern(st);
      } else {
        target = { kind: "Name", name: bindingName(st), pos: key.pos };
      }
      props.push({ key: key.text, elem: parsePatternElem(st, target) });
    }
    if (!isPunct(st, close)) expectPunct(st, ",");
  }
  expectPunct(st, close);
  if (isArray) return { kind: "Array", elems: elems, rest: rest, pos: t.pos };
  return { kind: "Object", props: props, pos: t.pos };
}

function parsePatternElem(st: ParseState, target: Pattern): PatternElem {
  const eqPos = cur(st).pos;
  if (st.failed || !isPunct(st, "=")) return { target: target, init: undefined, eqPos: eqPos };
  st.i += 1;
  return { target: target, init: parseAssign(st), eqPos: eqPos };
}

// The name of a variable that the lowering of a pattern introduces. No identifier has this name.
function tempName(st: ParseState): string {
  st.temps += 1;
  return "0" + st.temps;
}

function ident(name: string, pos: number): Expr {
  return { kind: "Ident", name: name, pos: pos };
}

function namedDecl(decl: "let" | "const", name: string, init: Expr, pos: number): VarDecl {
  return { kind: "VarDecl", decl: decl, name: name, type: undefined, init: init, exported: false, pos: pos };
}

function constDecl(name: string, init: Expr, pos: number): VarDecl {
  return namedDecl("const", name, init, pos);
}

// Appends the declarations of the variables of pattern p, which destructures the value of the constant
// named ref. TypeScript's ES5 transform lowers a destructuring declaration the same way:
// `const [a, b = 1] = v` is `const t = v; const a = t[0]; const t2 = t[1]; const b = t2 === void 0 ? 1 : t2`,
// and `const {a: x} = v` is `const t = v; const x = t.a`. Each element is read once, in order, and the rest
// of an array pattern is a slice of the array whose holes the checker replaces with undefined.
function lowerPattern(
  st: ParseState,
  p: Pattern,
  ref: string,
  decl: "let" | "const",
  out: VarDecl[],
): void {
  if (p.kind === "Name") return;
  const value = ident(ref, p.pos);
  if (p.kind === "Object") {
    for (const prop of p.props) {
      const pos = prop.elem.target.pos;
      lowerElem(st, prop.elem, { kind: "Member", object: value, name: prop.key, pos: pos }, decl, out);
    }
    return;
  }
  for (let i = 0; i < p.elems.length; i++) {
    const elem = p.elems[i];
    if (elem === undefined) continue;
    const pos = elem.target.pos;
    const index: Expr = { kind: "Num", value: i, pos: pos };
    lowerElem(st, elem, { kind: "Index", object: value, index: index, pos: pos }, decl, out);
  }
  if (p.rest === undefined) return;
  const pos = p.rest.pos;
  const slice: Expr = { kind: "Member", object: value, name: "slice", pos: pos };
  const call: Expr = {
    kind: "Call",
    callee: slice,
    typeArgs: undefined,
    args: [{ kind: "Num", value: p.elems.length, pos: pos }],
    pos: pos,
  };
  const rest: Expr = { kind: "ArrayRest", expr: call, pos: pos };
  lowerElem(st, { target: p.rest, init: undefined, eqPos: pos }, rest, decl, out);
}

function lowerElem(
  st: ParseState,
  elem: PatternElem,
  value: Expr,
  decl: "let" | "const",
  out: VarDecl[],
): void {
  let v = value;
  const init = elem.init;
  if (init !== undefined) {
    const t = tempName(st);
    out.push(constDecl(t, v, elem.eqPos));
    const test: Expr = {
      kind: "Binary",
      op: "===",
      left: ident(t, elem.eqPos),
      right: ident("undefined", elem.eqPos),
      pos: elem.eqPos,
    };
    v = { kind: "Cond", cond: test, then: init, else: ident(t, elem.eqPos), pos: elem.eqPos };
  }
  const target = elem.target;
  if (target.kind === "Name") {
    out.push(namedDecl(decl, target.name, v, target.pos));
    return;
  }
  const t = tempName(st);
  out.push(constDecl(t, v, target.pos));
  lowerPattern(st, target, t, decl, out);
}

// Appends the declaration of one variable, or of the variables of a pattern: the first one is a constant
// that holds the value, at pos.
function parseDeclarator(st: ParseState, decl: "let" | "const", pos: number, out: VarDecl[]): void {
  const pattern = isPunct(st, "{") || isPunct(st, "[") ? parsePattern(st) : undefined;
  const name = pattern === undefined ? bindingName(st) : tempName(st);
  let type: TypeNode | undefined = undefined;
  if (!st.failed && isPunct(st, ":")) {
    st.i += 1;
    const t = cur(st);
    // `unique symbol` (TypeScript handbook) is a subtype of symbol that only a const declaration may name; zelk
    // gives it the type symbol.
    if (decl === "const" && t.kind === "ident" && t.text === "unique" && next(st).text === "symbol") {
      st.i += 2;
      type = { kind: "TPrim", name: "symbol", pos: t.pos };
    } else {
      type = parseType(st);
    }
  }
  let init: Expr | undefined = undefined;
  if (!st.failed) {
    if (isPunct(st, "=")) {
      st.i += 1;
      init = parseAssign(st);
    } else if (pattern !== undefined) {
      err(
        st,
        cur(st).pos,
        isKeyword(st, "of")
          ? "destructuring in for-of is only supported for the entries of a Map"
          : "A destructuring declaration must have an initializer.",
      );
    } else if (decl === "const") {
      err(st, cur(st).pos, "'const' declarations must be initialized.");
    } else if (type === undefined) {
      err(
        st,
        cur(st).pos,
        "a 'let' variable without an initializer needs a type annotation (tsc gives it an evolving type)",
      );
    }
  }
  out.push({
    kind: "VarDecl",
    decl: pattern === undefined ? decl : "const",
    name: name,
    type: type,
    init: init,
    exported: false,
    pos: pos,
  });
  if (pattern !== undefined && !st.failed) lowerPattern(st, pattern, name, decl, out);
}

function parseSubStatement(st: ParseState): Stmt {
  if (isKeyword(st, "let") || isKeyword(st, "const") || isKeyword(st, "function")) {
    err(st, cur(st).pos, "a declaration cannot be the direct body of if/while/for; wrap it in { }");
  }
  return parseStatement(st, false);
}

function parseBlock(st: ParseState): Stmt[] {
  expectPunct(st, "{");
  const body: Stmt[] = [];
  const starts: number[] = [];
  while (!st.failed && !isPunct(st, "}")) {
    if (cur(st).kind === "eof") {
      err(st, cur(st).pos, "expected '}'");
      break;
    }
    const start = st.i;
    const before = body.length;
    parseStatementInto(st, false, body);
    // A declaration of several variables is several statements; the first one spans its tokens.
    for (let k = before; k < body.length; k++) starts.push(k === before ? start : st.i);
  }
  starts.push(st.i);
  expectPunct(st, "}");
  return hoistFunctions(st, body, starts);
}

// ECMA-262 creates the functions that a block declares when the block is entered
// (BlockDeclarationInstantiation), so a statement can call a function declared after it. zelk creates
// each function right before the first statement of the block that mentions its name, after the
// variables that the statements before declare. A function that another function mentions is created
// no later than that function. The token range of statement i is starts[i] to starts[i + 1].
function hoistFunctions(st: ParseState, body: Stmt[], starts: number[]): Stmt[] {
  const funcs: FuncDecl[] = [];
  const own: number[] = [];
  const at: (number | undefined)[] = [];
  for (let i = 0; i < body.length; i++) {
    const f = body[i];
    if (f === undefined || f.kind !== "FuncDecl") continue;
    if (mentions(st, starts, i, "this")) {
      err(st, f.pos, "'this' implicitly has type 'any' because it does not have a type annotation.");
    }
    let first = i;
    for (let j = 0; j < i && first === i; j++) {
      const s = body[j];
      if (s !== undefined && s.kind !== "FuncDecl" && mentions(st, starts, j, f.name)) first = j;
    }
    funcs.push(f);
    own.push(i);
    at.push(first);
  }
  if (funcs.length === 0) return body;
  let changed = true;
  while (changed) {
    changed = false;
    for (let a = 0; a < funcs.length; a++) {
      for (let b = 0; b < funcs.length; b++) {
        const g = funcs[b];
        const atA = at[a] ?? 0;
        if (g !== undefined && atA < (at[b] ?? 0) && mentions(st, starts, own[a] ?? 0, g.name)) {
          at[b] = atA;
          changed = true;
        }
      }
    }
  }
  const out: Stmt[] = [];
  for (let i = 0; i < body.length; i++) {
    for (let a = 0; a < funcs.length; a++) {
      const f = funcs[a];
      if (f !== undefined && at[a] === i) out.push(f);
    }
    const s = body[i];
    if (s !== undefined && s.kind !== "FuncDecl") out.push(s);
  }
  return out;
}

function mentions(st: ParseState, starts: number[], i: number, name: string): boolean {
  const end = starts[i + 1] ?? 0;
  for (let j = starts[i] ?? 0; j < end; j++) {
    const t = st.toks[j];
    if (t !== undefined && t.kind === "ident" && t.text === name) return true;
  }
  return false;
}

function skipBlock(st: ParseState): number {
  expectPunct(st, "{");
  let depth = 1;
  while (!st.failed) {
    const t = cur(st);
    if (t.kind === "eof") {
      err(st, t.pos, "expected '}' but found end of file");
      break;
    }
    if (t.kind === "punct" && t.text === "{") depth += 1;
    if (t.kind === "punct" && t.text === "}") depth -= 1;
    if (depth === 0) break;
    st.i += 1;
  }
  const end = st.i;
  st.i += 1;
  return end;
}

function parseFunction(st: ParseState): FuncDecl {
  const pos = cur(st).pos;
  const start = st.i;
  let markIndex = -1;
  const prev = st.toks[start - 1];
  if (cur(st).marked) markIndex = start;
  else if (prev !== undefined && prev.marked && prev.kind === "ident" && prev.text === "export") {
    markIndex = start - 1;
  }
  st.i += 1;
  if (isPunct(st, "*")) err(st, cur(st).pos, "generator functions are not supported");
  const name = bindingName(st);
  const typeParams = parseTypeParams(st);
  const prologue: Stmt[] = [];
  const params = parseParams(st, prologue);
  if (!st.failed && !isPunct(st, ":")) {
    err(st, cur(st).pos, "function '" + name + "' needs a return type annotation");
  }
  expectPunct(st, ":");
  const ret = parseType(st);
  let body: Stmt[] = [];
  let intrinsic: string[] | undefined = undefined;
  if (markIndex >= 0) {
    st.usedMarks.set(markIndex, true);
    const end = skipBlock(st);
    const keys: string[] = [];
    for (let i = start; i <= end; i++) {
      const t = st.toks[i];
      if (t !== undefined) keys.push(tokenKey(t));
    }
    intrinsic = keys;
  } else {
    body = parseFunctionBody(st, prologue);
  }
  return {
    kind: "FuncDecl",
    name: name,
    typeParams: typeParams,
    params: params,
    ret: ret,
    body: body,
    intrinsic: intrinsic,
    exported: false,
    pos: pos,
  };
}

// A parameter that is a binding pattern is a parameter with a name that no identifier has, and the
// declarations of the pattern's variables are appended to prologue, which starts the function's body. There
// is no body, and no prologue, in a function type.
function parseParams(st: ParseState, prologue: Stmt[] | undefined): Param[] {
  expectPunct(st, "(");
  const params: Param[] = [];
  let sawOptional = false;
  while (!st.failed && !isPunct(st, ")")) {
    const ppos = cur(st).pos;
    const rest = parseRestMark(st);
    const pname = parseParamName(st, prologue);
    const optional = parseOptionalMark(st, rest);
    if (!st.failed && !isPunct(st, ":")) {
      err(st, cur(st).pos, "parameter '" + pname + "' needs a type annotation");
    }
    expectPunct(st, ":");
    const ptype = parseType(st);
    const init = parseDefault(st, optional, rest);
    sawOptional = checkParamOrder(st, sawOptional, optional, rest || init !== undefined, ppos);
    params.push({ name: pname, type: ptype, optional: optional, rest: rest, init: init, pos: ppos });
    if (rest && !st.failed && !isPunct(st, ")")) {
      err(st, ppos, "A rest parameter must be last in a parameter list.");
    }
    if (!isPunct(st, ")")) expectPunct(st, ",");
  }
  expectPunct(st, ")");
  return params;
}

function parseParamName(st: ParseState, prologue: Stmt[] | undefined): string {
  st.nest += 1;
  const name = parseParamNameIn(st, prologue);
  st.nest -= 1;
  return name;
}

function parseParamNameIn(st: ParseState, prologue: Stmt[] | undefined): string {
  if (!isPunct(st, "[") && !isPunct(st, "{")) return bindingName(st);
  if (prologue === undefined) {
    err(st, cur(st).pos, "destructuring parameters are only supported in a function implementation");
    return "";
  }
  const pattern = parsePattern(st);
  const name = tempName(st);
  const decls: VarDecl[] = [];
  lowerPattern(st, pattern, name, "let", decls);
  for (const d of decls) prologue.push(d);
  return name;
}

function rejectInitializers(st: ParseState, params: Param[]): void {
  for (const p of params) {
    const init = p.init;
    if (init !== undefined) {
      err(
        st,
        init.pos,
        "A parameter initializer is only allowed in a function or constructor implementation.",
      );
    }
  }
}

function parseRestMark(st: ParseState): boolean {
  if (!isPunct(st, "...")) return false;
  st.i += 1;
  return true;
}

function parseOptionalMark(st: ParseState, rest: boolean): boolean {
  if (st.failed || !isPunct(st, "?")) return false;
  if (rest) err(st, cur(st).pos, "A rest parameter cannot be optional.");
  st.i += 1;
  return true;
}

// Returns whether a parameter marked with '?' has been seen, including this one.
function checkParamOrder(
  st: ParseState,
  sawOptional: boolean,
  optional: boolean,
  hasDefault: boolean,
  pos: number,
): boolean {
  if (!st.failed && sawOptional && !optional && !hasDefault) {
    err(st, pos, "A required parameter cannot follow an optional parameter.");
  }
  return sawOptional || optional;
}

function parseDefault(st: ParseState, optional: boolean, rest: boolean): Expr | undefined {
  if (st.failed || !isPunct(st, "=")) return undefined;
  if (optional) err(st, cur(st).pos, "Parameter cannot have question mark and initializer.");
  if (rest) err(st, cur(st).pos, "A rest parameter cannot have an initializer.");
  st.i += 1;
  return parseAssign(st);
}

function parseFunctionBody(st: ParseState, prologue: Stmt[]): Stmt[] {
  const savedLoop = st.loopDepth;
  const savedSwitch = st.switchDepth;
  const savedFunction = st.inFunction;
  st.loopDepth = 0;
  st.switchDepth = 0;
  st.inFunction = true;
  st.nest += 1;
  const body = parseBlock(st);
  st.nest -= 1;
  st.inFunction = savedFunction;
  st.loopDepth = savedLoop;
  st.switchDepth = savedSwitch;
  return prologue.concat(body);
}

const MEMBER_MODIFIERS: string[] = ["async", "accessor"];

function memberNameFollows(st: ParseState): boolean {
  const n = next(st);
  return n.kind === "ident" || n.kind === "str" || n.kind === "num" ||
    (n.kind === "punct" && (n.text === "[" || n.text === "*" || n.text === "#"));
}

interface MemberModifiers {
  access: Access | undefined;
  isStatic: boolean;
  isOverride: boolean;
  isReadonly: boolean;
  isDeclare: boolean;
  isAbstract: boolean;
}

// The modifiers before a class member, in the order that TypeScript requires: an accessibility
// modifier, then 'static', then 'override', then 'readonly'.
function parseMemberModifiers(st: ParseState): MemberModifiers {
  const mods: MemberModifiers = {
    access: undefined,
    isStatic: false,
    isOverride: false,
    isReadonly: false,
    isDeclare: false,
    isAbstract: false,
  };
  while (!st.failed && cur(st).kind === "ident" && memberNameFollows(st)) {
    const t = cur(st);
    const later = mods.isReadonly
      ? "readonly"
      : mods.isOverride
      ? "override"
      : mods.isStatic
      ? "static"
      : mods.isAbstract
      ? "abstract"
      : "";
    if (t.text === "public" || t.text === "private" || t.text === "protected") {
      if (mods.access !== undefined) err(st, t.pos, "Accessibility modifier already seen.");
      else if (later !== "") {
        err(st, t.pos, "'" + t.text + "' modifier must precede '" + later + "' modifier.");
      }
      mods.access = t.text;
    } else if (t.text === "static") {
      if (later !== "" && later !== "abstract") {
        err(st, t.pos, "'static' modifier must precede '" + later + "' modifier.");
      }
      if (mods.isAbstract) err(st, t.pos, "'static' modifier cannot be used with 'abstract' modifier.");
      mods.isStatic = true;
    } else if (t.text === "abstract") {
      if (mods.isStatic) err(st, t.pos, "'static' modifier cannot be used with 'abstract' modifier.");
      else if (mods.access === "private") {
        err(st, t.pos, "'private' modifier cannot be used with 'abstract' modifier.");
      } else if (mods.isOverride) err(st, t.pos, "'abstract' modifier must precede 'override' modifier.");
      mods.isAbstract = true;
    } else if (t.text === "override") {
      if (mods.isReadonly) err(st, t.pos, "'override' modifier must precede 'readonly' modifier.");
      mods.isOverride = true;
    } else if (t.text === "readonly") {
      mods.isReadonly = true;
    } else if (t.text === "declare" && next(st).kind === "ident") {
      mods.isDeclare = true;
    } else {
      break;
    }
    st.i += 1;
  }
  return mods;
}

// A member name: an identifier or a private name ('#' directly followed by an identifier).
function memberName(st: ParseState): Token | undefined {
  const t = cur(st);
  if (t.kind === "ident") {
    st.i += 1;
    return t;
  }
  const n = next(st);
  if (t.kind === "punct" && t.text === "#" && n.kind === "ident" && n.pos === t.pos + 1) {
    st.i += 2;
    return {
      kind: "ident",
      text: "#" + n.text,
      value: "",
      num: 0,
      pos: t.pos,
      nlBefore: t.nlBefore,
      marked: false,
    };
  }
  // A computed name `[X]` is kept as the text "[X]". The checker resolves X to a unique symbol, as tsc
  // requires for a class member (TS1166, TS1168).
  const close = st.toks[st.i + 2];
  if (
    t.kind === "punct" && t.text === "[" && n.kind === "ident" && close !== undefined &&
    close.kind === "punct" && close.text === "]"
  ) {
    st.i += 3;
    return {
      kind: "ident",
      text: "[" + n.text + "]",
      value: "",
      num: 0,
      pos: t.pos,
      nlBefore: t.nlBefore,
      marked: false,
    };
  }
  err(st, t.pos, "unsupported class member: " + describe(t));
  return undefined;
}

function parseClass(st: ParseState): ClassDecl {
  const pos = cur(st).pos;
  const isAbstract = isKeyword(st, "abstract");
  st.i += isAbstract ? 2 : 1;
  return parseClassRest(st, bindingName(st), pos, isAbstract);
}

function isAbstractClass(st: ParseState): boolean {
  const n = next(st);
  return isKeyword(st, "abstract") && n.kind === "ident" && n.text === "class" && !n.nlBefore;
}

// `const X = class ... {}` at the top level declares class X: the anonymous class takes the name of
// the binding (ECMA-262 NamedEvaluation), and both bindings are uninitialized until the declaration
// runs.
function parseClassExpressionDecl(st: ParseState): ClassDecl {
  st.i += 1;
  const name = bindingName(st);
  st.i += 1;
  const pos = cur(st).pos;
  st.i += 1;
  const n = cur(st);
  if (n.kind === "ident" && n.text !== "extends" && n.text !== "implements") {
    err(st, n.pos, "named class expressions are not supported yet");
  }
  const c = parseClassRest(st, name, pos, false);
  expectSemicolon(st);
  return c;
}

// `const X = class ... {}` in a function body, where the class uses no local of an enclosing function:
// the class is lifted to the top level under a unique name, as closure conversion lifts a function that
// has no free variables (Johnsson, "Lambda lifting", 1985), and X names it in the rest of the block.
// A class is created again each time the function runs; the lifted class is created once, which no
// program can tell apart unless the class has static properties, so those are rejected.
function parseLiftedClass(st: ParseState): Stmt {
  const start = st.i;
  const bound = st.bound.length;
  const savedInClass = st.inClass;
  const c = parseClassExpressionDecl(st);
  st.inClass = savedInClass;
  if (st.failed) return { kind: "Empty", pos: c.pos };
  if (c.staticProps.length > 0) {
    err(st, c.pos, "static properties of a class expression in a function are not supported yet");
  }
  st.liftChecks.push({
    name: c.name,
    from: start + 4,
    to: st.i,
    boundFrom: bound + 1,
    boundTo: st.bound.length,
  });
  const alias: Stmt = { kind: "ClassAlias", name: c.name, target: c.name + "$" + c.pos, pos: c.pos };
  c.name = alias.target;
  st.lifted.push(c);
  return alias;
}

// A lifted class must use no name that an enclosing function binds, wherever in the function the binding is.
function checkLifted(st: ParseState): void {
  for (const lc of st.liftChecks) {
    const outer = st.bound.slice(0, lc.boundFrom - 1);
    outer.push(lc.name);
    for (const n of st.bound.slice(lc.boundTo)) outer.push(n);
    const own = st.bound.slice(lc.boundFrom, lc.boundTo);
    for (let k = lc.from; k < lc.to; k++) {
      const t = st.toks[k];
      if (t === undefined || t.kind !== "ident" || own.includes(t.text) || !outer.includes(t.text)) continue;
      const before = st.toks[k - 1];
      if (before !== undefined && before.kind === "punct" && (before.text === "." || before.text === "?.")) {
        continue;
      }
      err(st, t.pos, "A class expression in a function cannot use '" + t.text + "', a name of the function");
      break;
    }
  }
  st.liftChecks = [];
}

function isClassExpressionDecl(st: ParseState): boolean {
  const eq = st.toks[st.i + 2];
  const t = st.toks[st.i + 3];
  return isKeyword(st, "const") && next(st).kind === "ident" && eq !== undefined && eq.kind === "punct" &&
    eq.text === "=" && t !== undefined && t.kind === "ident" && t.text === "class";
}

function parseClassRest(st: ParseState, name: string, pos: number, isAbstractClass: boolean): ClassDecl {
  const typeParams = parseTypeParams(st);
  let base: { name: string; args: TypeNode[] | undefined; pos: number } | undefined = undefined;
  if (!st.failed && isKeyword(st, "extends")) {
    st.i += 1;
    const b = cur(st);
    if (b.kind !== "ident" || RESERVED.includes(b.text)) {
      err(st, b.pos, "only a class name is supported after 'extends'");
    } else {
      st.i += 1;
      const args = isPunct(st, "<") ? parseTypeArgs(st) : undefined;
      base = { name: b.text, args: args, pos: b.pos };
      if (!st.failed && (isPunct(st, ".") || isPunct(st, "("))) {
        err(st, cur(st).pos, "only a class name is supported after 'extends'");
      }
    }
  }
  const interfaces: TypeNode[] = [];
  if (!st.failed && isKeyword(st, "implements")) {
    st.i += 1;
    interfaces.push(parseType(st));
    while (!st.failed && isPunct(st, ",")) {
      st.i += 1;
      interfaces.push(parseType(st));
    }
  }
  expectPunct(st, "{");
  const fields: ClassField[] = [];
  const methods: Method[] = [];
  const statics: Method[] = [];
  const staticProps: StaticProp[] = [];
  let ctor: Constructor | undefined = undefined;
  let overloads: Signature[] = [];
  let overloadName = "";
  let overloadStatic = false;
  let afterSignature = false;
  st.inClass = true;
  while (!st.failed && !isPunct(st, "}")) {
    missingImplementation(st, overloads, afterSignature);
    afterSignature = false;
    if (isPunct(st, ";")) {
      st.i += 1;
      continue;
    }
    const mods = parseMemberModifiers(st);
    const isStatic = mods.isStatic;
    const isOverride = mods.isOverride;
    const isDeclare = mods.isDeclare;
    const t = cur(st);
    if (st.failed) break;
    if (t.kind === "ident" && MEMBER_MODIFIERS.includes(t.text) && memberNameFollows(st)) {
      err(st, t.pos, "'" + t.text + "' class members are not supported yet");
      break;
    }
    let kind: "method" | "get" | "set" = "method";
    if (t.kind === "ident" && (t.text === "get" || t.text === "set") && memberNameFollows(st)) {
      kind = t.text;
      st.i += 1;
    }
    const m = memberName(st);
    if (m === undefined) break;
    const isPrivateName = m.text.slice(0, 1) === "#";
    if (isStatic && m.text.slice(0, 1) === "[") {
      err(st, t.pos, "static members with computed names are not supported yet");
    }
    if (isPrivateName && mods.access !== undefined) {
      err(st, t.pos, "An accessibility modifier cannot be used with a private identifier.");
    }
    if (isStatic && (mods.access === "private" || mods.access === "protected" || isPrivateName)) {
      err(st, t.pos, "private and protected static members are not supported yet");
    }
    const access: Access = isPrivateName ? "private" : mods.access === undefined ? "public" : mods.access;
    if (!isDeclare && m.text === "constructor" && isPunct(st, "<")) {
      err(st, cur(st).pos, "generic methods are not supported yet");
      break;
    }
    const methodTypeParams: TypeParam[] = isDeclare ? [] : parseTypeParams(st);
    if (!isDeclare && isPunct(st, "(")) {
      if (mods.isReadonly) err(st, t.pos, "'readonly' modifier can only appear on a property declaration.");
      const prologue: Stmt[] = [];
      const params = parseParams(st, prologue);
      if (m.text === "constructor" && !isStatic && kind === "method") {
        if (mods.isAbstract) {
          err(st, t.pos, "'abstract' modifier can only appear on a class, method, or property declaration.");
        }
        if (isOverride) err(st, m.pos, "'override' modifier cannot appear on a constructor declaration.");
        if (mods.access !== undefined) {
          err(st, t.pos, "'" + mods.access + "' constructors are not supported yet");
        }
        if (ctor !== undefined) err(st, m.pos, "Multiple constructor implementations are not allowed.");
        if (!st.failed && isPunct(st, ":")) {
          err(st, cur(st).pos, "Type annotation cannot appear on a constructor declaration.");
        }
        ctor = { params: params, body: parseFunctionBody(st, prologue), synthesized: false, pos: m.pos };
        continue;
      }
      if (kind !== "method" && isStatic) err(st, t.pos, "static accessors are not supported yet");
      if (kind !== "method" && methodTypeParams.length > 0) {
        err(st, m.pos, "An accessor cannot have type parameters.");
      }
      if (kind === "get" && params.length > 0) err(st, m.pos, "A 'get' accessor cannot have parameters.");
      const only = params[0];
      if (kind === "set" && (params.length !== 1 || only === undefined || only.optional)) {
        err(st, m.pos, "A 'set' accessor must have exactly one parameter.");
      }
      let ret: TypeNode = { kind: "TPrim", name: "void", pos: m.pos };
      if (kind === "set") {
        if (!st.failed && isPunct(st, ":")) {
          err(st, cur(st).pos, "A 'set' accessor cannot have a return type annotation.");
        }
      } else {
        if (!st.failed && !isPunct(st, ":")) {
          err(st, cur(st).pos, "method '" + m.text + "' needs a return type annotation");
        }
        expectPunct(st, ":");
        ret = parseType(st);
      }
      const sig: Signature = { typeParams: methodTypeParams, params: params, ret: ret, pos: m.pos };
      missingImplementation(st, overloads, overloadName === m.text && overloadStatic === isStatic);
      if (mods.isAbstract) {
        if (!isAbstractClass) err(st, t.pos, "Abstract methods can only appear within an abstract class.");
        if (kind !== "method") err(st, t.pos, "abstract accessors are not supported yet");
        if (!st.failed && isPunct(st, "{")) {
          err(
            st,
            cur(st).pos,
            "Method '" + m.text + "' cannot have an implementation because it is marked abstract.",
          );
        }
        for (const o of methods) {
          if (o.name === m.text && o.kind === "method") {
            err(st, m.pos, "overload signatures of abstract methods are not supported yet");
          }
        }
        rejectInitializers(st, params);
        expectSemicolon(st);
        const unreachable: Expr = {
          kind: "New",
          callee: "Error",
          typeArgs: undefined,
          args: [{ kind: "Str", value: "abstract method '" + m.text + "' called", pos: m.pos }],
          pos: m.pos,
        };
        methods.push({
          kind: kind,
          name: m.text,
          access: access,
          typeParams: methodTypeParams,
          params: params,
          ret: ret,
          body: [{ kind: "Throw", value: unreachable, pos: m.pos }],
          overloads: [],
          override: isOverride,
          abstract: true,
          pos: m.pos,
        });
        continue;
      }
      if (kind === "method" && !st.failed && !isPunct(st, "{")) {
        rejectInitializers(st, params);
        expectSemicolon(st);
        overloads.push(sig);
        overloadName = m.text;
        overloadStatic = isStatic;
        afterSignature = true;
        continue;
      }
      const method: Method = {
        kind: kind,
        name: m.text,
        access: access,
        typeParams: methodTypeParams,
        params: params,
        ret: ret,
        body: parseFunctionBody(st, prologue),
        overloads: overloads,
        override: isOverride,
        abstract: false,
        pos: m.pos,
      };
      overloads = [];
      if (isStatic) statics.push(method);
      else methods.push(method);
      continue;
    }
    if (kind !== "method") {
      err(st, cur(st).pos, "expected '(' but found " + describe(cur(st)));
      break;
    }
    if (mods.isAbstract && !isAbstractClass) {
      err(st, t.pos, "Abstract properties can only appear within an abstract class.");
    }
    if (isStatic && !isOverride) {
      if (isDeclare) err(st, t.pos, "'declare' static properties are not supported");
      let type: TypeNode | undefined = undefined;
      if (!st.failed && isPunct(st, ":")) {
        st.i += 1;
        type = parseType(st);
      }
      if (!st.failed && !isPunct(st, "=")) {
        err(st, cur(st).pos, "a static property needs an initializer");
      }
      expectPunct(st, "=");
      const init = parseAssign(st);
      expectSemicolon(st);
      staticProps.push({ name: m.text, type: type, init: init, pos: m.pos });
      continue;
    }
    if (isOverride) {
      err(st, m.pos, "'override' is only supported on methods");
      break;
    }
    if (m.text === "constructor") err(st, m.pos, "Classes may not have a field named 'constructor'.");
    let optional = false;
    if (!st.failed && isPunct(st, "?")) {
      optional = true;
      st.i += 1;
    }
    if (!st.failed && isPunct(st, "!")) {
      err(st, cur(st).pos, "definite assignment assertions ('!') are not supported");
    }
    let type: TypeNode | undefined = undefined;
    if (!st.failed && isPunct(st, ":")) {
      st.i += 1;
      type = parseType(st);
    }
    let init: Expr | undefined = undefined;
    if (!st.failed && isPunct(st, "=")) {
      if (isDeclare) err(st, cur(st).pos, "Initializers are not allowed in ambient contexts.");
      if (mods.isAbstract) {
        err(
          st,
          cur(st).pos,
          "Property '" + m.text + "' cannot have an initializer because it is marked abstract.",
        );
      }
      st.i += 1;
      init = parseAssign(st);
    }
    if (type === undefined) type = typeOfInitializer(init);
    if (!st.failed && type === undefined) {
      err(
        st,
        m.pos,
        "property '" + m.text + "' needs a type annotation (zelk infers the type only from a literal or an " +
          "arrow function whose parameter and return types are annotated)",
      );
    }
    expectSemicolon(st);
    if (type === undefined) break;
    if (optional) {
      type = {
        kind: "TUnion",
        types: [type, { kind: "TPrim", name: "undefined", pos: m.pos }],
        pos: type.pos,
      };
    }
    fields.push({
      name: m.text,
      type: type,
      declare: isDeclare,
      readonly: mods.isReadonly,
      abstract: mods.isAbstract,
      access: access,
      init: init,
      pos: m.pos,
    });
  }
  missingImplementation(st, overloads, false);
  st.inClass = false;
  expectPunct(st, "}");
  let initialized = false;
  for (const f of fields) {
    if (f.init !== undefined) initialized = true;
  }
  if (initialized && ctor === undefined) ctor = { params: [], body: [], synthesized: true, pos: pos };
  return {
    kind: "ClassDecl",
    name: name,
    typeParams: typeParams,
    base: base,
    implements: interfaces,
    fields: fields,
    ctor: ctor,
    methods: methods,
    statics: statics,
    staticProps: staticProps,
    abstract: isAbstractClass,
    exported: false,
    pos: pos,
  };
}

// The implementation of a method must immediately follow its overload signatures.
function missingImplementation(st: ParseState, overloads: Signature[], follows: boolean): void {
  const first = overloads[0];
  if (first !== undefined && !follows) {
    err(st, first.pos, "Function implementation is missing or not immediately following the declaration.");
  }
}

// The type of a property without a type annotation, from its initializer, as TypeScript's
// --isolatedDeclarations infers it: a literal gives its widened primitive type and an arrow function
// with annotated parameters and return type gives its function type.
function typeOfInitializer(init: Expr | undefined): TypeNode | undefined {
  if (init === undefined) return undefined;
  const pos = init.pos;
  if (init.kind === "Num") return { kind: "TPrim", name: "number", pos: pos };
  if (init.kind === "Str") return { kind: "TPrim", name: "string", pos: pos };
  if (init.kind === "Bool") return { kind: "TPrim", name: "boolean", pos: pos };
  if (init.kind !== "Arrow" || init.ret === undefined) return undefined;
  const params: Param[] = [];
  for (const p of init.params) {
    if (p.type === undefined) return undefined;
    params.push({
      name: p.name,
      type: p.type,
      optional: p.optional || p.init !== undefined,
      rest: p.rest,
      init: undefined,
      pos: p.pos,
    });
  }
  return { kind: "TFunc", params: params, ret: init.ret, pos: pos };
}

function parseLoopBody(st: ParseState): Stmt {
  st.loopDepth += 1;
  const body = parseSubStatement(st);
  st.loopDepth -= 1;
  return body;
}

// Whether the head of a for statement is `const [key, value] of`, which iterates the entries of a Map.
function isEntriesHead(st: ParseState): boolean {
  if (!isKeyword(st, "const") && !isKeyword(st, "let")) return false;
  const shape = ["[", "", ",", "", "]", "of"];
  for (let k = 0; k < shape.length; k++) {
    const t = st.toks[st.i + 1 + k];
    if (t === undefined) return false;
    const ok = shape[k] === "" ? t.kind === "ident" : t.text === shape[k];
    if (!ok) return false;
  }
  return true;
}

function parseFor(st: ParseState): Stmt {
  const pos = cur(st).pos;
  st.i += 1;
  if (isKeyword(st, "await")) err(st, cur(st).pos, "for await is not supported");
  expectPunct(st, "(");
  if (st.failed) return { kind: "Empty", pos: pos };
  if ((isKeyword(st, "const") || isKeyword(st, "let")) && next(st).kind === "ident") {
    const after = st.toks[st.i + 2];
    if (after !== undefined && after.kind === "ident" && (after.text === "of" || after.text === "in")) {
      if (after.text === "in") return rejectStmt(st, after.pos, "for-in is not supported");
      const decl = cur(st).text === "const" ? "const" : "let";
      st.i += 1;
      const namePos = cur(st).pos;
      const name = bindingName(st);
      st.i += 1;
      return parseForOfRest(st, decl, { kind: "Name", name: name, pos: namePos }, pos);
    }
  }
  if (isEntriesHead(st)) {
    const decl = cur(st).text === "const" ? "const" : "let";
    st.i += 2;
    const keyPos = cur(st).pos;
    const key = bindingName(st);
    st.i += 1;
    const valuePos = cur(st).pos;
    const value = bindingName(st);
    st.i += 2;
    const binding: ForOfBinding = {
      kind: "Pair",
      key: key,
      keyPos: keyPos,
      value: value,
      valuePos: valuePos,
    };
    return parseForOfRest(st, decl, binding, pos);
  }
  let init: VarList | Expr | undefined = undefined;
  if (isKeyword(st, "const") || isKeyword(st, "let")) {
    init = { kind: "VarList", decls: parseVarDecls(st) };
  } else if (isKeyword(st, "var")) {
    err(st, cur(st).pos, "var is not supported; use let or const");
  } else if (!isPunct(st, ";")) {
    init = parseExpr(st);
    if (!st.failed && isKeyword(st, "of")) {
      err(st, cur(st).pos, "the left side of for-of must be a const or let declaration");
    }
  }
  expectPunct(st, ";");
  let cond: Expr | undefined = undefined;
  if (!st.failed && !isPunct(st, ";")) cond = parseExpr(st);
  expectPunct(st, ";");
  let update: Expr | undefined = undefined;
  if (!st.failed && !isPunct(st, ")")) update = parseExpr(st);
  expectPunct(st, ")");
  const body = parseLoopBody(st);
  return { kind: "For", init: init, cond: cond, update: update, body: body, pos: pos };
}

function parseForOfRest(st: ParseState, decl: "let" | "const", binding: ForOfBinding, pos: number): Stmt {
  const iter = parseAssign(st);
  expectPunct(st, ")");
  const body = parseLoopBody(st);
  return { kind: "ForOf", decl: decl, binding: binding, iter: iter, body: body, pos: pos };
}

function parseSwitch(st: ParseState): Stmt {
  const pos = cur(st).pos;
  st.i += 1;
  expectPunct(st, "(");
  const disc = parseExpr(st);
  expectPunct(st, ")");
  expectPunct(st, "{");
  const clauses: SwitchClause[] = [];
  let hasDefault = false;
  st.switchDepth += 1;
  while (!st.failed && !isPunct(st, "}")) {
    const c = cur(st);
    let test: Expr | undefined = undefined;
    if (isKeyword(st, "case")) {
      st.i += 1;
      test = parseExpr(st);
    } else if (isKeyword(st, "default")) {
      if (hasDefault) {
        err(st, c.pos, "A 'default' clause cannot appear more than once in a 'switch' statement.");
      }
      hasDefault = true;
      st.i += 1;
    } else {
      err(st, c.pos, "expected 'case' or 'default', found " + describe(c));
      break;
    }
    expectPunct(st, ":");
    const body: Stmt[] = [];
    while (!st.failed && !isPunct(st, "}") && !isKeyword(st, "case") && !isKeyword(st, "default")) {
      if (cur(st).kind === "eof") {
        err(st, cur(st).pos, "expected '}'");
        break;
      }
      if (isKeyword(st, "let") || isKeyword(st, "const")) {
        err(
          st,
          cur(st).pos,
          "declarations directly in a case clause are not supported; wrap the clause body in { }",
        );
      }
      body.push(parseStatement(st, false));
    }
    clauses.push({ test: test, body: body });
  }
  st.switchDepth -= 1;
  expectPunct(st, "}");
  return { kind: "Switch", disc: disc, clauses: clauses, pos: pos };
}

function parseTry(st: ParseState): Stmt {
  const pos = cur(st).pos;
  st.i += 1;
  const body = parseBlock(st);
  let handler: CatchClause | undefined = undefined;
  if (!st.failed && isKeyword(st, "catch")) {
    st.i += 1;
    let param: { name: string; pos: number } | undefined = undefined;
    if (isPunct(st, "(")) {
      st.i += 1;
      const namePos = cur(st).pos;
      param = { name: bindingName(st), pos: namePos };
      if (!st.failed && isPunct(st, ":")) {
        st.i += 1;
        const t = parseType(st);
        if (t.kind !== "TPrim" || t.name !== "unknown") {
          err(st, t.pos, "a catch clause variable type annotation must be 'unknown'");
        }
      }
      expectPunct(st, ")");
    }
    handler = { param: param, body: parseBlock(st) };
  }
  let finalizer: Stmt[] | undefined = undefined;
  if (!st.failed && isKeyword(st, "finally")) {
    st.i += 1;
    finalizer = parseBlock(st);
  }
  if (handler === undefined && finalizer === undefined) {
    err(st, cur(st).pos, "'catch' or 'finally' expected.");
  }
  return { kind: "Try", body: body, handler: handler, finalizer: finalizer, pos: pos };
}

const UNSUPPORTED_STMT_KEYWORDS: string[] = [
  "var",
  "import",
  "export",
  "enum",
  "namespace",
  "declare",
  "with",
  "debugger",
  "async",
];

// Appends a statement to body, a declaration of several variables as one VarDecl for each.
function parseStatementInto(st: ParseState, topLevel: boolean, body: Stmt[]): void {
  if (topLevel && isClassExpressionDecl(st)) {
    body.push(parseClassExpressionDecl(st));
    return;
  }
  if (!topLevel && st.inFunction && isClassExpressionDecl(st)) {
    body.push(parseLiftedClass(st));
    return;
  }
  const n = next(st);
  if ((isKeyword(st, "let") || isKeyword(st, "const")) && !(n.kind === "ident" && n.text === "enum")) {
    for (const d of parseVarDecls(st)) body.push(d);
    expectSemicolon(st);
    return;
  }
  body.push(parseStatement(st, topLevel));
}

function parseStatement(st: ParseState, topLevel: boolean): Stmt {
  const t = cur(st);
  if (t.kind === "punct") {
    if (t.text === "{") {
      return { kind: "Block", body: parseBlock(st), pos: t.pos };
    }
    if (t.text === ";") {
      st.i += 1;
      return { kind: "Empty", pos: t.pos };
    }
  }
  if (t.kind === "ident") {
    const k = t.text;
    if (UNSUPPORTED_STMT_KEYWORDS.includes(k)) {
      const n = next(st);
      const contextual = k === "namespace" || k === "declare" || k === "async" || k === "enum";
      if (!contextual || n.kind === "ident") return rejectStmt(st, t.pos, "unsupported syntax: " + k);
    }
    if ((k === "interface" || k === "type") && next(st).kind === "ident") {
      if (!topLevel) return rejectStmt(st, t.pos, "type declarations are only allowed at the top level");
      return parseTypeDecl(st);
    }
    if (k === "class" || isAbstractClass(st)) {
      if (!topLevel) return rejectStmt(st, t.pos, "class declarations are only allowed at the top level");
      return parseClass(st);
    }
    if (k === "function") return parseFunction(st);
    if (k === "const" && next(st).kind === "ident" && next(st).text === "enum") {
      return rejectStmt(st, t.pos, "unsupported syntax: const enum");
    }
    if (k === "if") {
      st.i += 1;
      expectPunct(st, "(");
      const cond = parseExpr(st);
      expectPunct(st, ")");
      const then = parseSubStatement(st);
      let els: Stmt | undefined = undefined;
      if (!st.failed && isKeyword(st, "else")) {
        st.i += 1;
        els = parseSubStatement(st);
      }
      return { kind: "If", cond: cond, then: then, else: els, pos: t.pos };
    }
    if (k === "while") {
      st.i += 1;
      expectPunct(st, "(");
      const cond = parseExpr(st);
      expectPunct(st, ")");
      const body = parseLoopBody(st);
      return { kind: "While", cond: cond, body: body, pos: t.pos };
    }
    if (k === "do") {
      st.i += 1;
      const body = parseLoopBody(st);
      if (!st.failed && !isKeyword(st, "while")) err(st, cur(st).pos, "'while' expected.");
      st.i += 1;
      expectPunct(st, "(");
      const cond = parseExpr(st);
      expectPunct(st, ")");
      if (!st.failed && isPunct(st, ";")) st.i += 1;
      return { kind: "DoWhile", body: body, cond: cond, pos: t.pos };
    }
    if (k === "for") {
      return parseFor(st);
    }
    if (k === "switch") {
      return parseSwitch(st);
    }
    if (k === "try") {
      return parseTry(st);
    }
    if (k === "return") {
      st.i += 1;
      if (!st.inFunction) return rejectStmt(st, t.pos, "return is only allowed inside a function");
      const value = atStatementEnd(st) ? undefined : parseExpr(st);
      expectSemicolon(st);
      return { kind: "Return", value: value, pos: t.pos };
    }
    if (k === "throw") {
      st.i += 1;
      if (cur(st).nlBefore) {
        err(st, cur(st).pos, "a newline after 'throw' is not allowed; put the expression on the same line");
        return { kind: "Empty", pos: t.pos };
      }
      const value = parseExpr(st);
      expectSemicolon(st);
      return { kind: "Throw", value: value, pos: t.pos };
    }
    if (k === "break" || k === "continue") {
      st.i += 1;
      if (k === "break" && st.loopDepth === 0 && st.switchDepth === 0) {
        return rejectStmt(st, t.pos, "break is only allowed inside a loop or a switch");
      }
      if (k === "continue" && st.loopDepth === 0) {
        return rejectStmt(st, t.pos, k + " is only allowed inside a loop");
      }
      if (cur(st).kind === "ident" && !cur(st).nlBefore) {
        return rejectStmt(st, cur(st).pos, "labels are not supported");
      }
      expectSemicolon(st);
      if (k === "break") return { kind: "Break", pos: t.pos };
      return { kind: "Continue", pos: t.pos };
    }
    if (next(st).kind === "punct" && next(st).text === ":" && !RESERVED.includes(k)) {
      return rejectStmt(st, t.pos, "labels are not supported");
    }
  }
  const expr = parseExpr(st);
  expectSemicolon(st);
  return { kind: "ExprStmt", expr: expr, pos: t.pos };
}

function parseTypeDecl(st: ParseState): TypeDecl {
  const kw = cur(st);
  const isInterface = kw.text === "interface";
  st.i += 1;
  const namePos = cur(st).pos;
  const name = bindingName(st);
  const typeParams = parseTypeParams(st);
  let type: TypeNode = { kind: "TPrim", name: "unknown", pos: namePos };
  const bases: TypeNode[] = [];
  if (isInterface) {
    if (!st.failed && isKeyword(st, "extends")) {
      st.i += 1;
      while (!st.failed) {
        const pos = cur(st).pos;
        const b = parseType(st);
        if (b.kind !== "TRef") {
          err(
            st,
            pos,
            "An interface can only extend an identifier/qualified-name with optional type arguments.",
          );
        }
        bases.push(b);
        if (!isPunct(st, ",")) break;
        st.i += 1;
      }
    }
    if (!st.failed && !isPunct(st, "{")) err(st, cur(st).pos, "expected '{' but found " + describe(cur(st)));
    if (!st.failed) type = parseObjectType(st);
  } else {
    expectPunct(st, "=");
    if (!st.failed) type = parseType(st);
    expectSemicolon(st);
  }
  return {
    kind: "TypeDecl",
    isInterface: isInterface,
    name: name,
    typeParams: typeParams,
    extends: bases,
    type: type,
    exported: false,
    pos: namePos,
  };
}

function parseImport(st: ParseState): ImportDecl {
  st.i += 1;
  const typeOnly = isKeyword(st, "type");
  if (typeOnly) {
    st.i += 1;
    if (isPunct(st, "*")) err(st, cur(st).pos, "type-only namespace imports are not supported");
  }
  if (!st.failed && isPunct(st, "*")) {
    st.i += 1;
    if (!st.failed && !isKeyword(st, "as")) {
      err(st, cur(st).pos, "expected 'as' but found " + describe(cur(st)));
    }
    if (!st.failed) st.i += 1;
    const t = cur(st);
    const name = bindingName(st);
    return importFrom(st, [], { name: name, pos: t.pos }, typeOnly, false);
  }
  if (!st.failed && !isPunct(st, "{")) {
    err(st, cur(st).pos, 'only named and namespace imports are supported (import { a } from "./m.ts";)');
  }
  const names = unrenamed(st, parseSpecifiers(st), "renaming imports (as) is not supported");
  return importFrom(st, names, undefined, typeOnly, false);
}

// Parses `{ a, b as c }`.
function parseSpecifiers(st: ParseState): ExportName[] {
  const names: ExportName[] = [];
  expectPunct(st, "{");
  while (!st.failed && !isPunct(st, "}")) {
    const t = cur(st);
    if (t.kind === "ident" && t.text === "type" && next(st).kind === "ident") {
      err(st, t.pos, "'type' modifiers on imported or exported names are not supported");
    }
    const name = bindingName(st);
    let as = name;
    if (!st.failed && isKeyword(st, "as")) {
      st.i += 1;
      as = bindingName(st);
    }
    names.push({ name: name, as: as, pos: t.pos });
    if (!isPunct(st, "}")) expectPunct(st, ",");
  }
  expectPunct(st, "}");
  return names;
}

function unrenamed(st: ParseState, specs: ExportName[], message: string): ImportName[] {
  const names: ImportName[] = [];
  for (const n of specs) {
    if (n.as !== n.name) err(st, n.pos, message);
    names.push({ name: n.name, pos: n.pos });
  }
  return names;
}

function importFrom(
  st: ParseState,
  names: ImportName[],
  namespace: ImportName | undefined,
  typeOnly: boolean,
  reexport: boolean,
): ImportDecl {
  if (!st.failed && !isKeyword(st, "from")) {
    err(st, cur(st).pos, "expected 'from' but found " + describe(cur(st)));
  }
  if (!st.failed) st.i += 1;
  const spec = cur(st);
  if (!st.failed && spec.kind !== "str") {
    err(st, spec.pos, "expected a module specifier string but found " + describe(spec));
  }
  if (!st.failed) st.i += 1;
  expectSemicolon(st);
  return {
    names: names,
    namespace: namespace,
    from: spec.value,
    fromPos: spec.pos,
    typeOnly: typeOnly,
    reexport: reexport,
  };
}

// `export { a, b as c };` adds to exports; `export { a, b } from "./m.ts";` is a re-export, added to imports.
function parseExportList(st: ParseState, imports: ImportDecl[], exports: ExportName[]): void {
  st.i += 1;
  const specs = parseSpecifiers(st);
  if (!isKeyword(st, "from")) {
    expectSemicolon(st);
    for (const n of specs) exports.push(n);
    return;
  }
  const names = unrenamed(st, specs, "renaming re-exports (as) is not supported");
  const d = importFrom(st, names, undefined, false, true);
  if (!st.failed) imports.push(d);
}

function parseExport(st: ParseState, body: Stmt[]): void {
  const pos = cur(st).pos;
  st.i += 1;
  const t = cur(st);
  const isDecl = t.kind === "ident" &&
    (t.text === "function" || t.text === "const" || t.text === "class" || isAbstractClass(st) ||
      ((t.text === "interface" || t.text === "type") && next(st).kind === "ident"));
  if (!isDecl) {
    if (isKeyword(st, "let")) {
      err(st, t.pos, "exporting a 'let' variable is not supported");
    } else {
      err(
        st,
        t.pos,
        "'export' is only supported before a function, const, class, interface or type declaration, " +
          "or an export list ('export { a, b as c };')",
      );
    }
    body.push({ kind: "Empty", pos: pos });
    return;
  }
  const first = body.length;
  parseStatementInto(st, true, body);
  for (let i = first; i < body.length; i++) {
    const s = body[i];
    if (s === undefined) continue;
    if (s.kind === "FuncDecl" || s.kind === "VarDecl" || s.kind === "TypeDecl" || s.kind === "ClassDecl") {
      s.exported = true;
    }
  }
}

export function parse(src: string, base: number, diags: Diag[]): Program {
  const before = diags.length;
  const toks = tokenize(src, diags);
  for (const t of toks) {
    t.pos += base;
  }
  for (let i = before; i < diags.length; i++) {
    const d = diags[i];
    if (d !== undefined) d.pos += base;
  }
  const st: ParseState = {
    toks: toks,
    i: 0,
    diags: diags,
    failed: diags.length > before,
    loopDepth: 0,
    switchDepth: 0,
    inFunction: false,
    inClass: false,
    usedMarks: new Map(),
    temps: 0,
    bound: [],
    nest: 0,
    lifted: [],
    liftChecks: [],
    splits: [],
  };
  const imports: ImportDecl[] = [];
  const exports: ExportName[] = [];
  const body: Stmt[] = [];
  while (!st.failed && cur(st).kind !== "eof") {
    if (isKeyword(st, "import")) {
      const d = parseImport(st);
      if (!st.failed) imports.push(d);
    } else if (isKeyword(st, "export") && next(st).kind === "punct" && next(st).text === "{") {
      parseExportList(st, imports, exports);
    } else {
      const first = body.length;
      st.bound = [];
      if (isKeyword(st, "export")) parseExport(st, body);
      else parseStatementInto(st, true, body);
      // A lifted class goes before the statement that contained it, so that it is declared first.
      const stmts = body.slice(first);
      while (body.length > first) body.pop();
      for (const c of st.lifted) body.push(c);
      for (const s of stmts) body.push(s);
      st.lifted = [];
      checkLifted(st);
    }
  }
  for (let i = 0; i < toks.length && !st.failed; i++) {
    const t = toks[i];
    if (t !== undefined && t.marked && !st.usedMarks.has(i)) {
      err(st, t.pos, "'" + INTRINSIC_MARK + "' must be followed by a function declaration");
    }
  }
  return { imports: imports, exports: exports, body: body, prelude: preludeNames(toks, imports, body) };
}

// The NativeError constructors of src/prelude/regexp.ts (ECMA-262 20.5.6).
export const NATIVE_ERRORS: string[] = ["TypeError", "RangeError", "SyntaxError", "URIError"];

// The names of src/prelude/regexp.ts that the tokens may refer to: RegExp for a regular expression literal,
// ZelkString, which holds the code of the methods replace, match and split of strings, Error, which an
// abstract method throws, and the NativeError constructors.
function preludeNames(toks: Token[], imports: ImportDecl[], body: Stmt[]): string[] {
  const names: string[] = [];
  for (const t of toks) {
    let name = "";
    if (t.kind === "regex") name = "RegExp";
    else if (t.kind === "ident" && (t.text === "RegExp" || t.text === "RegExpExecArray")) name = t.text;
    else if (t.kind === "ident" && (t.text === "Error" || t.text === "abstract")) name = "Error";
    else if (t.kind === "ident" && NATIVE_ERRORS.includes(t.text)) name = t.text;
    else if (t.kind === "ident" && t.text === "RegExpMatchArray") name = t.text;
    else if (t.kind === "ident" && (t.text === "replace" || t.text === "match" || t.text === "split")) {
      name = "ZelkString";
    }
    if (name !== "" && !names.includes(name) && !isDeclared(imports, body, name)) names.push(name);
  }
  return names;
}

function isDeclared(imports: ImportDecl[], body: Stmt[], name: string): boolean {
  for (const d of imports) {
    for (const n of d.names) {
      if (n.name === name) return true;
    }
    if (d.namespace !== undefined && d.namespace.name === name) return true;
  }
  for (const s of body) {
    if (
      (s.kind === "TypeDecl" || s.kind === "FuncDecl" || s.kind === "VarDecl" || s.kind === "ClassDecl") &&
      s.name === name
    ) return true;
  }
  return false;
}
