// Expressions: dispatch on the syntax, identifiers, operators and `as`.

import { AssignOp, Expr } from "../ast.ts";
import { ArithOp, ClassDesc, repOfType, TExpr } from "../tir.ts";
import {
  assignable,
  assignmentReduced,
  BOOLEAN,
  boolLit,
  derivesFrom,
  hasMember,
  isNumberType,
  Member,
  NULL,
  NUMBER,
  numLit,
  ObjType,
  STRING,
  strLit,
  Type,
  typeEquals,
  TYPEOF_RESULT,
  typeToString,
  UNDEFINED,
  widen,
} from "../types.ts";
import { afterAssign, checkIndex, checkMember, checkTarget } from "./access.ts";
import { checkCall, notEvaluatedMessage, recordCall, recordRead, rejectUnknown } from "./call.ts";
import { checkThis, checkThisReady, toStringsOf } from "./class.ts";
import { checkCoalesce, checkConditional, condAsValue } from "./cond.ts";
import {
  Binding,
  Checked,
  coerce,
  coerceTo,
  Cx,
  Env,
  errorResult,
  failed,
  neverMessage,
  report,
  requireNumber,
  unparen,
} from "./context.ts";
import { invalidateCall, isDefinitelyAssigned, varType } from "./env.ts";
import { checkArrayLit, checkObjectLit } from "./literal.ts";
import { checkNew } from "./map.ts";
import { closuresCrossed, isImported, lookup } from "./names.ts";
import { checkArrow, uncapturedMessage } from "./closure.ts";
import { invarianceNote, layoutOf, resolveType } from "./resolve.ts";
import { narrowableParams } from "./variance.ts";

function checkIdent(cx: Cx, name: string, pos: number, env: Env): Checked {
  const b = lookup(cx, name);
  if (b === undefined) {
    if (name === "undefined") return { e: { k: "undef" }, ty: UNDEFINED, rep: "val" };
    if (name === "Infinity") return { e: { k: "num", v: Infinity }, ty: NUMBER, rep: "f64" };
    if (name === "NaN") {
      report(cx, pos, "'" + name + "' is not supported yet");
    } else if (name === "console" || name === "Math" || name === "String") {
      report(cx, pos, "'" + name + "' can only be used to call its supported methods");
    } else if (name === "Map") {
      report(cx, pos, "'Map' can only be used in 'new Map(...)'");
    } else if (name === "this") {
      // The parser accepts `this` only in a class, where only a static method has no binding of it
      report(
        cx,
        pos,
        "'this' in a static method is not supported (it refers to the class, and classes cannot be used " +
          "as values)",
      );
    } else {
      report(cx, pos, "Cannot find name '" + name + "'.");
    }
    return errorResult();
  }
  if (name === "this") checkThis(cx, env, pos);
  return checkBinding(cx, b, name, isImported(cx, name), pos, env);
}

// The object of a property access. Reading or writing a property of `this` is not a use of `this`
// that checkThis restricts.
export function checkObjectOf(cx: Cx, e: Expr, env: Env): Checked {
  const u = unparen(e);
  if (u.kind === "Ident" && u.name === "this") {
    if (!checkThisReady(cx, env, u.pos)) return errorResult();
    const b = lookup(cx, "this");
    if (b !== undefined) return checkBinding(cx, b, "this", false, u.pos, env);
  }
  return checkExpr(cx, e, env, false);
}

// A reference to the binding b, written as text (a name, or `ns.name` for a member of a namespace
// import). imported tells whether the binding comes from another module.
export function checkBinding(
  cx: Cx,
  b: Binding,
  text: string,
  imported: boolean,
  pos: number,
  env: Env,
): Checked {
  if (b.k === "func") {
    report(cx, pos, "functions cannot be used as values (not supported)");
    return errorResult();
  }
  if (b.k === "ns") {
    report(cx, pos, "a namespace import can only be used to read its members ('" + text + ".name')");
    return errorResult();
  }
  if (b.k === "class") {
    report(
      cx,
      pos,
      "classes cannot be used as values (only 'new " + text + "(...)' and calls of static methods such as '" +
        text + ".m(...)' are supported)",
    );
    return errorResult();
  }
  const sym = b.sym;
  if (cx.closures.length > 0) {
    const message = uncapturedMessage(cx, sym, closuresCrossed(cx, text), text);
    if (message !== undefined) {
      report(cx, pos, message);
      return errorResult();
    }
  }
  if (!sym.ready && imported) {
    report(cx, pos, notEvaluatedMessage(text));
    return errorResult();
  }
  if (!sym.ready) {
    report(cx, pos, "Block-scoped variable '" + text + "' used before its declaration.");
    return errorResult();
  }
  // The C function of an arrow function in the top-level code reads top-level variables as globals
  if (sym.isTopLevel && (cx.func !== undefined || cx.closures.length > 0)) {
    // A const cannot be assigned, so calls cannot change its value. A let would need the narrowing of
    // the top-level code to be discarded at the calls that can run the function, which tsc does not do.
    if (!sym.isConst && cx.func !== undefined) {
      report(cx, pos, "referencing top-level 'let' variables from functions is not supported yet");
      return errorResult();
    }
    sym.global = true;
    recordRead(cx, sym);
  }
  if (!isDefinitelyAssigned(env, sym)) {
    report(cx, pos, usedBeforeAssigned(text));
    return errorResult();
  }
  const ty = varType(env, sym);
  if (ty.length === 0 && sym.declared.length > 0) {
    report(cx, pos, neverMessage("'" + text + "'"));
    return errorResult();
  }
  const declRep = repOfType(sym.declared);
  const rep = repOfType(ty);
  if (declRep === "val" && rep !== "val") {
    return { e: { k: "unbox", rep: rep, e: { k: "var", sym: sym } }, ty: ty, rep: rep };
  }
  return { e: { k: "var", sym: sym }, ty: ty, rep: declRep };
}

function onlyClasses(t: Type): boolean {
  for (const m of t) {
    if (m.k !== "obj" || !m.obj.nominal) return false;
  }
  return true;
}

export function usedBeforeAssigned(name: string): string {
  return "Variable '" + name + "' is used before being assigned.";
}

function toStr(cx: Cx, r: Checked, pos: number, env: Env): TExpr {
  if (r.rep === "str") return r.e;
  rejectUnknown(cx, r.ty, pos, "converting");
  if (hasMember(r.ty, "arr")) report(cx, pos, "converting an array to a string is not supported");
  // An instance of a class is converted by its toString method, which can run any of the toString
  // methods of the classes derived from its class
  if (hasMember(r.ty, "obj") && !onlyClasses(r.ty)) {
    report(cx, pos, "converting an object to a string is only supported for instances of classes");
  } else if (r.rep === "obj") {
    for (const f of toStringsOf(cx, r.ty)) {
      recordCall(cx, f, pos);
      invalidateCall(cx, env, f);
    }
  }
  if (hasMember(r.ty, "map")) report(cx, pos, "converting a Map to a string is not supported");
  if (hasMember(r.ty, "fn")) report(cx, pos, "converting a function to a string is not supported");
  return { k: "tostr", e: r.e };
}

// Checks an expression whose value goes to a location of type `expected` (a declaration with a type
// annotation, an assignment, an argument or a return value). As in tsc's contextual typing, the
// expected type applies to array and object literals, `new Map()`, `new Array()`, arrow functions, the
// right operand of `??` and the branches of `?:`.
export function checkValue(cx: Cx, e: Expr, env: Env, expected: Type | undefined): Checked {
  const u = unparen(e);
  if (u.kind === "ArrayLit") return checkArrayLit(cx, u, env, expected);
  if (u.kind === "ObjectLit") return checkObjectLit(cx, u, env, expected);
  if (u.kind === "Binary" && u.op === "??") return checkCoalesce(cx, u, env, expected);
  if (u.kind === "Cond") return checkConditional(cx, u, env, expected);
  if (u.kind === "New") return checkNew(cx, u, env, expected);
  if (u.kind === "Arrow") return checkArrow(cx, u, env, expected);
  return checkExpr(cx, e, env, false);
}

function compoundOp(op: AssignOp): ArithOp {
  if (op === "+=") return "+";
  if (op === "-=") return "-";
  if (op === "*=") return "*";
  if (op === "/=") return "/";
  if (op === "%=") return "%";
  if (op === "&=") return "&";
  if (op === "|=") return "|";
  if (op === "^=") return "^";
  if (op === "<<=") return "<<";
  if (op === ">>=") return ">>";
  return ">>>";
}

function operatorError(cx: Cx, pos: number, op: string, l: Type, r: Type): void {
  report(
    cx,
    pos,
    "Operator '" + op + "' cannot be applied to types '" + typeToString(widen(l)) + "' and '" +
      typeToString(widen(r)) + "'.",
  );
}

export function checkExpr(cx: Cx, e: Expr, env: Env, allowVoid: boolean): Checked {
  const r = checkExprInner(cx, e, env);
  if (r.rep === "void" && !allowVoid) {
    report(cx, e.pos, "the result of a void call cannot be used as a value");
    return errorResult();
  }
  return r;
}

function checkExprInner(cx: Cx, e: Expr, env: Env): Checked {
  switch (e.kind) {
    case "Num":
      return { e: { k: "num", v: e.value }, ty: numLit(e.value), rep: "f64" };
    case "Bool":
      return { e: { k: "bool", v: e.value }, ty: boolLit(e.value), rep: "bool" };
    case "Null":
      return { e: { k: "null" }, ty: NULL, rep: "val" };
    case "Str":
      return { e: { k: "str", v: e.value }, ty: strLit(e.value), rep: "str" };
    case "Ident":
      return checkIdent(cx, e.name, e.pos, env);
    case "Paren":
      return checkExpr(cx, e.expr, env, false);
    case "ArrayLit":
      return checkArrayLit(cx, e, env, undefined);
    case "ObjectLit":
      return checkObjectLit(cx, e, env, undefined);
    case "Unary": {
      if (e.op === "!") return condAsValue(cx, e, env);
      if (e.op === "typeof") {
        const r = checkExpr(cx, e.operand, env, false);
        return { e: { k: "typeof", e: r.e }, ty: TYPEOF_RESULT, rep: "str" };
      }
      const r = checkExpr(cx, e.operand, env, false);
      if (e.op === "~") {
        requireNumber(cx, r, e.pos);
        return { e: { k: "bitnot", e: r.e }, ty: NUMBER, rep: "f64" };
      }
      if (e.op === "+") {
        if (!isNumberType(r.ty)) report(cx, e.pos, "unary '+' is only supported on numbers");
        return { e: r.e, ty: NUMBER, rep: "f64" };
      }
      requireNumber(cx, r, e.pos);
      const operand = unparen(e.operand);
      const ty = operand.kind === "Num" ? numLit(-operand.value) : NUMBER;
      return { e: { k: "neg", e: r.e }, ty: ty, rep: "f64" };
    }
    case "Update": {
      const tgt = checkTarget(cx, e.target, env, true);
      if (tgt === undefined) return errorResult();
      if (tgt.lv.k === "elem" || tgt.lv.k === "arrlen") {
        report(cx, e.pos, e.op + " on an array element or length is not supported yet");
        return errorResult();
      }
      if (!isNumberType(tgt.current)) {
        report(cx, e.pos, "An arithmetic operand must be of type 'number'.");
      } else if (repOfType(tgt.declared) !== "f64" || !assignable(NUMBER, tgt.declared)) {
        // tsc accepts ++ on a literal type such as 0 | 1, whose result need not be one of the literals
        const what = tgt.sym === undefined ? "properties" : "variables";
        report(cx, e.pos, e.op + " is only supported on " + what + " declared as 'number'");
      }
      afterAssign(cx, env, tgt, assignmentReduced(tgt.declared, NUMBER));
      return { e: { k: "update", target: tgt.lv, op: e.op, prefix: e.prefix }, ty: NUMBER, rep: "f64" };
    }
    case "Binary": {
      const op = e.op;
      if (op === "&&" || op === "||" || op === "===" || op === "!==") return condAsValue(cx, e, env);
      if (op === "??") return checkCoalesce(cx, e, env, undefined);
      const l = checkExpr(cx, e.left, env, false);
      const r = checkExpr(cx, e.right, env, false);
      if (op === "<" || op === "<=" || op === ">" || op === ">=") {
        const bothStr = l.rep === "str" && r.rep === "str";
        if (l.rep === "arr" || r.rep === "arr") {
          report(cx, e.pos, "relational comparison of arrays is not supported");
        } else if (!bothStr && (!isNumberType(l.ty) || !isNumberType(r.ty))) {
          operatorError(cx, e.pos, op, l.ty, r.ty);
        }
        const rep = bothStr ? "str" : "f64";
        return { e: { k: "cmp", op: op, l: l.e, r: r.e, rep: rep }, ty: BOOLEAN, rep: "bool" };
      }
      if (op === "+" && (l.rep === "str" || r.rep === "str")) {
        // A string on either side makes `+` a concatenation; the other operand is converted with ToString
        return {
          e: { k: "concat", l: toStr(cx, l, e.left.pos, env), r: toStr(cx, r, e.right.pos, env) },
          ty: STRING,
          rep: "str",
        };
      }
      if (!isNumberType(l.ty) || !isNumberType(r.ty)) operatorError(cx, e.pos, op, l.ty, r.ty);
      return { e: { k: "arith", op: op, l: l.e, r: r.e }, ty: NUMBER, rep: "f64" };
    }
    case "Assign": {
      const tgt = checkTarget(cx, e.target, env, e.op !== "=");
      if (tgt === undefined) {
        checkExpr(cx, e.value, env, false);
        return errorResult();
      }
      if (e.op === "=") {
        const v = checkValue(cx, e.value, env, tgt.declared);
        if (!assignable(v.ty, tgt.declared)) {
          report(
            cx,
            e.value.pos,
            "Type '" + typeToString(v.ty) + "' is not assignable to type '" + typeToString(tgt.declared) +
              "'." + invarianceNote(v.ty, tgt.declared),
          );
        }
        afterAssign(cx, env, tgt, assignmentReduced(tgt.declared, v.ty));
        return {
          e: { k: "assign", target: tgt.lv, value: coerceTo(v, tgt.declared) },
          ty: v.ty,
          rep: repOfType(tgt.declared),
        };
      }
      if (tgt.lv.k === "elem" || tgt.lv.k === "arrlen") {
        report(cx, e.pos, "compound assignment to an array element or length is not supported yet");
        checkExpr(cx, e.value, env, false);
        return errorResult();
      }
      if (repOfType(tgt.declared) === "val") {
        const what = tgt.sym === undefined ? "a property" : "a variable";
        report(cx, e.pos, "compound assignment to " + what + " of a union type is not supported");
        checkExpr(cx, e.value, env, false);
        return errorResult();
      }
      // tsc accepts compound assignments to literal types such as 0 | 1, whose results need not be one
      // of the literals
      const result = e.op === "+=" && repOfType(tgt.declared) === "str" ? STRING : NUMBER;
      if (isNumberType(tgt.current) || result === STRING) {
        if (!assignable(result, tgt.declared)) {
          const what = tgt.sym === undefined ? "a property" : "a variable";
          report(
            cx,
            e.pos,
            "compound assignment to " + what + " of type '" + typeToString(tgt.declared) + "' is not " +
              "supported (the result need not be one of its literal types)",
          );
        }
      }
      if (result === STRING) {
        const v = checkExpr(cx, e.value, env, false);
        afterAssign(cx, env, tgt, assignmentReduced(tgt.declared, STRING));
        return {
          e: { k: "append", target: tgt.lv, value: toStr(cx, v, e.value.pos, env) },
          ty: STRING,
          rep: "str",
        };
      }
      if (!isNumberType(tgt.current)) {
        report(
          cx,
          e.pos,
          "Operator '" + e.op + "' cannot be applied to type '" + typeToString(tgt.declared) + "'.",
        );
      }
      const v = checkExpr(cx, e.value, env, false);
      requireNumber(cx, v, e.value.pos);
      afterAssign(cx, env, tgt, assignmentReduced(tgt.declared, NUMBER));
      return {
        e: { k: "compound", target: tgt.lv, op: compoundOp(e.op), value: v.e },
        ty: NUMBER,
        rep: "f64",
      };
    }
    case "Call":
      return checkCall(cx, e, env);
    case "Member":
      return checkMember(cx, e, env);
    case "Index":
      return checkIndex(cx, e, env);
    case "Cond":
      return checkConditional(cx, e, env, undefined);
    case "New":
      return checkNew(cx, e, env, undefined);
    case "Arrow":
      return checkArrow(cx, e, env, undefined);
    case "As": {
      const target = resolveType(cx, e.type);
      // As in tsc, the operand of a type assertion has the target as its contextual type
      return checkCast(cx, checkValue(cx, e.expr, env, target), target, e.pos);
    }
  }
}

// Tags of TsValue (runtime/tsac.h) for the members of a type
function memberTag(m: Member): number {
  if (m.k === "undef") return 0;
  if (m.k === "null") return 7;
  if (m.k === "num") return 1;
  if (m.k === "bool") return 2;
  if (m.k === "str") return 3;
  if (m.k === "arr") return 4;
  if (m.k === "map") return 6;
  if (m.k === "fn") return 9;
  return 5;
}

// Whether a value of member m always belongs to type t
function covered(m: Member, t: Type): boolean {
  for (const x of t) {
    if (x.k === "unknown") return true;
    if (m.k === "param" || x.k === "param") {
      if (m.k === "param" && x.k === "param" && m.param.id === x.param.id) return true;
    } else if (m.k === "obj" || x.k === "obj") {
      if (m.k === "obj" && x.k === "obj" && derivesFrom(m.obj, x.obj)) return true;
    } else if (m.k === "arr" || x.k === "arr") {
      if (m.k === "arr" && x.k === "arr" && typeEquals(m.elem, x.elem)) return true;
    } else if (m.k === "fn" || x.k === "fn") {
      if (m.k === "fn" && x.k === "fn" && typeEquals([m], [x])) return true;
    } else if (m.k === x.k) {
      return true;
    }
  }
  return false;
}

// Whether t has the instance type of a class derived from the class whose instance type is o
function derivedIn(o: ObjType, t: Type): boolean {
  for (const x of t) {
    if (x.k === "obj" && derivesFrom(x.obj, o)) return true;
  }
  return false;
}

// `e as target`. tsc accepts the assertion when the types overlap (TS2352 otherwise). tsac converts
// the representation, and checks at run time that the value belongs to the target type when the
// source type has members outside of it; a failed check throws a TypeError. This check and the check
// of the arguments of covariant instances of generic classes (see variance.ts) are the places where
// tsac's behavior differs from JavaScript, where `as` has no effect.
function checkCast(cx: Cx, r: Checked, target: Type, pos: number): Checked {
  // As in tsc, the expression has the target type even when the assertion is rejected, so that
  // later uses are checked against it; the placeholder expression is never emitted
  const rejected: Checked = { e: { k: "num", v: 0 }, ty: target, rep: repOfType(target) };
  if (failed(r)) return rejected;
  if (mentionsObject(r.ty) || mentionsObject(target)) {
    report(cx, pos, "'as' with object types other than classes, or with Map types, is not supported yet");
    return rejected;
  }
  if (fnInArrays(r.ty) || fnInArrays(target)) {
    report(cx, pos, "'as' with arrays of function types is not supported yet");
    return rejected;
  }
  const source = widen(r.ty);
  let overlap = hasMember(source, "unknown") || hasMember(target, "unknown");
  let uncovered = false;
  let uncoveredArray = false;
  let uncoveredObject = false;
  let uncoveredFn = false;
  for (const m of source) {
    if (covered(m, target)) overlap = true;
    else {
      // An instance of a base class may be an instance of a class derived from it
      if (m.k === "obj" && derivedIn(m.obj, target)) overlap = true;
      uncovered = true;
      if (m.k === "arr" || m.k === "unknown") uncoveredArray = true;
      if (m.k === "obj" || m.k === "unknown") uncoveredObject = true;
      if (m.k === "fn" || m.k === "unknown" || m.k === "param") uncoveredFn = true;
    }
  }
  if (uncoveredFn && hasMember(target, "fn")) {
    // A function value does not record its parameter types and its return type
    report(
      cx,
      pos,
      "'as' to a function type is only supported from a type that has that function type (the run-time " +
        "check of 'as' cannot test the parameter types and the return type of a function)",
    );
    return rejected;
  }
  if (!overlap) {
    if (hasMember(source, "arr") && hasMember(target, "arr")) {
      report(cx, pos, "conversion between different array types is not supported");
    } else {
      report(
        cx,
        pos,
        "Conversion of type '" + typeToString(source) + "' to type '" + typeToString(target) +
          "' may be a mistake because neither type sufficiently overlaps with the other.",
      );
    }
    return rejected;
  }
  if (needsLiteralCheck(r.ty, target)) {
    report(
      cx,
      pos,
      "'as' from type '" + typeToString(r.ty) + "' to type '" + typeToString(target) + "' is not supported " +
        "(the run-time check of 'as' tests the kind of the value, not whether it is one of the literal types)",
    );
    return rejected;
  }
  let e = r.e;
  if (uncovered) {
    const tags: number[] = [];
    let arrType: string | undefined = undefined;
    let arrays = 0;
    for (const m of target) {
      const tag = memberTag(m);
      if (!tags.includes(tag)) tags.push(tag);
      if (m.k === "arr") {
        arrays += 1;
        arrType = typeToString(m.elem);
      }
    }
    if (!uncoveredArray) arrType = undefined;
    if (uncoveredArray && arrays > 1) {
      report(cx, pos, "'as' to a union of several array types is not supported");
      return rejected;
    }
    if (uncoveredArray && classInArrays(target)) {
      report(
        cx,
        pos,
        "'as' to an array type whose element type includes a class is only supported from a type whose " +
          "arrays have that element type (the run-time check compares element types by name, and two " +
          "classes in different modules can have the same name)",
      );
      return rejected;
    }
    // An object of the source type can be an instance of another class, or not an instance at all
    let cls: ClassDesc | undefined = undefined;
    for (const m of target) {
      if (m.k !== "obj" || !uncoveredObject) continue;
      if (cls !== undefined) {
        report(cx, pos, "'as' to a union of several class types is not supported yet");
        return rejected;
      }
      if (narrowableParams(cx, m.obj).length > 0) {
        report(
          cx,
          pos,
          "'as' to an instance type of a generic class with a class among its type arguments is not " +
            "supported yet (the run-time check tests the class of the object, and an instance for a derived " +
            "type argument has another class)",
        );
        return rejected;
      }
      cls = layoutOf(cx, m.obj).cls;
    }
    e = { k: "cast", e: e, tags: tags, arrType: arrType, cls: cls, target: typeToString(target) };
  }
  return {
    e: coerce({ e: e, ty: target, rep: r.rep }, repOfType(target)),
    ty: target,
    rep: repOfType(target),
  };
}

// Whether a value of type source can be a number, string or boolean that is not in target while target
// has members of the same kind. The run-time check of `as` compares only the kind (the tag of TsValue),
// so the result would have a literal type that does not contain the value.
function needsLiteralCheck(source: Type, target: Type): boolean {
  for (const m of source) {
    if (m.k === "unknown") {
      if (partialKind(target, NUMBER) || partialKind(target, STRING) || partialKind(target, BOOLEAN)) {
        return true;
      }
    } else if (m.k === "num" || m.k === "str" || m.k === "bool") {
      if (hasMember(target, m.k) && !assignable([m], target)) return true;
    }
  }
  return false;
}

// Whether t has members of the kind of `all` but does not contain every value of that kind
function partialKind(t: Type, all: Type): boolean {
  const first = all[0];
  return first !== undefined && hasMember(t, first.k) && !assignable(all, t);
}

// Whether t has a member that `as` does not support: an object type that is not a class or a Map, also
// as an element type of an array
function mentionsObject(t: Type): boolean {
  for (const m of t) {
    if ((m.k === "obj" && !m.obj.nominal) || m.k === "map") return true;
    if (m.k === "arr" && mentionsObject(m.elem)) return true;
  }
  return false;
}

// Whether the element type of an array in t includes a class
function classInArrays(t: Type): boolean {
  for (const m of t) {
    if (m.k === "arr" && (hasMember(m.elem, "obj") || classInArrays(m.elem))) return true;
  }
  return false;
}

// Whether t has an array type whose element type has a function type. The run-time check of an array
// compares the name of its element type, which does not determine a function type.
function fnInArrays(t: Type): boolean {
  for (const m of t) {
    if (m.k === "arr" && (hasMember(m.elem, "fn") || fnInArrays(m.elem))) return true;
  }
  return false;
}
