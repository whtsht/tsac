// tsac runtime interface used by generated C code.
#ifndef TSAC_H
#define TSAC_H

#include <math.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>

// An object (defined below); the string conversion and TsClass refer to it
typedef struct TsObject TsObject;

// Immutable string of UTF-16 code units. Literals are static objects; other strings are allocated
// with the garbage collector.
typedef struct TsString {
  uint32_t len;
  uint16_t data[];
} TsString;

TsString *tsac_str_concat(TsString *a, TsString *b);
// ToString of a number (Number::toString; -0 gives "0") and of a boolean
TsString *tsac_str_from_num(double v);
TsString *tsac_str_from_bool(bool v);
// Converts an instance of a class to a string by calling the toString method of its class
TsString *tsac_str_from_obj(TsObject *o);
bool tsac_str_eq(TsString *a, TsString *b);
// Compares by UTF-16 code units (IsLessThan for strings). Returns -1, 0 or 1.
int tsac_str_compare(TsString *a, TsString *b);
// String.prototype.charCodeAt: NaN when the truncated position is out of range
double tsac_str_char_code_at(TsString *s, double pos);
// String.prototype.charAt: the empty string when the truncated position is out of range
TsString *tsac_str_char_at(TsString *s, double pos);
// String.prototype.substring; an omitted end is passed as +Infinity
TsString *tsac_str_substring(TsString *s, double start, double end);
// String.prototype.slice; an omitted end is passed as +Infinity
TsString *tsac_str_slice(TsString *s, double start, double end);
// String.prototype.startsWith, includes and indexOf; an omitted position is passed as 0
bool tsac_str_starts_with(TsString *s, TsString *search, double pos);
bool tsac_str_includes(TsString *s, TsString *search, double pos);
double tsac_str_index_of(TsString *s, TsString *search, double pos);
// String.prototype.repeat: throws a RangeError for a negative or infinite count and when the result
// exceeds the maximum length
TsString *tsac_str_repeat(TsString *s, double count);
// String.fromCharCode with one argument
TsString *tsac_str_from_char_code(double code);

// Mutable array. Elements are stored in the representation of the element type. It is double, bool,
// a pointer for strings, arrays, objects and maps, or TsValue when the element type is a union of
// members with different representations (such as number | undefined). The generated code knows the
// element type statically.
// len <= cap; data has room for cap elements.
typedef struct TsArray {
  uint32_t len;
  uint32_t cap;
  uint32_t elem_size;
  // Whether elements are pointers that the garbage collector must scan
  bool has_pointers;
  void *data;
  // Element type as text (a static string, e.g. "number" or "string | undefined"); arrays have
  // invariant element types, so `as` compares it for equality
  const char *elem_type;
  // Properties whose names are not array indices (such as a[-1] or a[0.5]), keyed by number, or NULL
  // when there are none. Only arrays whose element type includes undefined are assigned to by index,
  // so only they have such properties.
  struct TsMap *props;
} TsArray;

#define TSAC_ARR_DATA(a, T) ((T *)(a)->data)

// A class at run time: its name, its base class (NULL for a class without one) and its vtable, which
// holds for each method slot the function that the instances of the class run. The generated code casts
// an entry to the type of the method's C function before calling it. vtable is NULL for a class
// without methods. Classes are static.
typedef struct TsClass {
  const char *name;
  const struct TsClass *base;
  void (*const *vtable)(void);
  // The toString method of the class; NULL for Object.prototype.toString
  TsString *(*to_string)(TsObject *);
} TsClass;

// Shape of an object layout: for each property, a number naming it (assigned by the compiler), its
// byte offset in the object and, for a property of a nullable pointer representation, the tag of its
// values other than undefined and null (0 for a property of another representation). Shapes are
// static. The instances of a class have a shape of their own, whose cls is the class; it is NULL for
// other shapes.
typedef struct TsShapeField {
  uint32_t name;
  uint32_t offset;
  uint32_t nptr_tag;
} TsShapeField;

typedef struct TsShape {
  uint32_t count;
  const TsShapeField *fields;
  const TsClass *cls;
} TsShape;

// Header of every object. The generated code defines one struct per layout, starting with this
// member, followed by the properties stored unboxed in the representations of their types.
typedef struct TsObject {
  const TsShape *shape;
} TsObject;

// Allocates an object of size bytes with the given shape; the caller stores the properties.
// has_pointers tells whether a property holds a pointer that the garbage collector must scan.
TsObject *tsac_obj_new(size_t size, const TsShape *shape, bool has_pointers);
// Offset of a property in an object of this shape; the checker guarantees that the shape has it.
uint32_t tsac_shape_offset(const TsShape *shape, uint32_t name);

typedef struct TsMap TsMap;

// A function value. The generated code defines, for each arrow function that captures values, a struct
// that starts with this member and holds the captured values. fn points to the C function, which takes the
// function value as its first parameter; the generated code casts fn to the type of that function before
// calling it.
typedef struct TsFunc {
  void (*fn)(void);
} TsFunc;

// Allocates a function value of size bytes calling fn; the caller stores the captured values.
// has_pointers tells whether a captured value is a pointer that the garbage collector must scan.
TsFunc *tsac_func_new(size_t size, void (*fn)(void), bool has_pointers);

// Allocates the cell of a variable that function values share with the function that declares it.
// has_pointers tells whether the variable holds a pointer that the garbage collector must scan.
void *tsac_cell_new(size_t size, bool has_pointers);

// Value of a type whose members have different representations (a union such as
// `number | undefined`). The tag tells which payload member is valid; for TSAC_TAG_UNDEFINED none is.
typedef struct TsValue {
  uint32_t tag;
  union {
    double num;
    bool boolean;
    TsString *str;
    TsArray *arr;
    TsObject *obj;
    TsMap *map;
    TsFunc *fn;
    void *ptr;
  } u;
} TsValue;

#define TSAC_TAG_UNDEFINED 0u
#define TSAC_TAG_NUMBER 1u
#define TSAC_TAG_BOOLEAN 2u
#define TSAC_TAG_STRING 3u
#define TSAC_TAG_ARRAY 4u
#define TSAC_TAG_OBJECT 5u
#define TSAC_TAG_MAP 6u
#define TSAC_TAG_NULL 7u
// A hole: an index below the length of an array that has no element. Holes are stored only in arrays
// whose element types include undefined; reading one gives undefined. Arrays of TsValue store this tag,
// and the other arrays store TSAC_HOLE_PTR, TSAC_NBOOL_HOLE or TSAC_NF64_HOLE_BITS.
#define TSAC_TAG_HOLE 8u
#define TSAC_TAG_FUNCTION 9u

#define TSAC_UNDEFINED ((TsValue){TSAC_TAG_UNDEFINED, {.num = 0}})
#define TSAC_NULL ((TsValue){TSAC_TAG_NULL, {.num = 0}})

// null in a variable of a nullable pointer representation (such as `Foo | null`), whose undefined is
// NULL. No object is at address 1, and the garbage collector does not take it for a pointer.
#define TSAC_NULL_PTR ((void *)1)
// Whether a value of a nullable pointer representation is neither undefined nor null
#define TSAC_IS_PTR(p) ((uintptr_t)(p) > (uintptr_t)TSAC_NULL_PTR)
// A hole in an array of a nullable pointer representation. Reads of elements turn it into undefined, so
// no other value of the representation is TSAC_HOLE_PTR and TSAC_IS_PTR need not exclude it.
#define TSAC_HOLE_PTR ((void *)2)

// A value of a nullable pointer representation as a tagged value; tag is the tag of its other values
static inline TsValue tsac_box_nptr(void *p, uint32_t tag) {
  if (p == NULL) return TSAC_UNDEFINED;
  if (p == TSAC_NULL_PTR) return TSAC_NULL;
  return (TsValue){tag, {.ptr = p}};
}

// A tagged value whose type has a nullable pointer representation, in that representation
static inline void *tsac_unbox_nptr(TsValue v) {
  if (v.tag == TSAC_TAG_UNDEFINED) return NULL;
  if (v.tag == TSAC_TAG_NULL) return TSAC_NULL_PTR;
  return v.u.ptr;
}

// Property `name` of o, stored as a tagged value or a nullable pointer, as a tagged value
TsValue tsac_shape_read_val(TsObject *o, uint32_t name);

static inline TsValue tsac_unhole(TsValue v) { return v.tag == TSAC_TAG_HOLE ? TSAC_UNDEFINED : v; }
static inline void *tsac_unhole_ptr(void *p) { return p == TSAC_HOLE_PTR ? NULL : p; }

static inline TsValue tsac_box_num(double v) { return (TsValue){TSAC_TAG_NUMBER, {.num = v}}; }
static inline TsValue tsac_box_bool(bool v) { return (TsValue){TSAC_TAG_BOOLEAN, {.boolean = v}}; }
static inline TsValue tsac_box_str(TsString *v) { return (TsValue){TSAC_TAG_STRING, {.str = v}}; }
static inline TsValue tsac_box_arr(TsArray *v) { return (TsValue){TSAC_TAG_ARRAY, {.arr = v}}; }
static inline TsValue tsac_box_obj(TsObject *v) { return (TsValue){TSAC_TAG_OBJECT, {.obj = v}}; }
static inline TsValue tsac_box_map(TsMap *v) { return (TsValue){TSAC_TAG_MAP, {.map = v}}; }
static inline TsValue tsac_box_fn(TsFunc *v) { return (TsValue){TSAC_TAG_FUNCTION, {.fn = v}}; }

// Elements of arrays whose element type is `boolean | undefined` are bytes: false 0, true 1,
// undefined 2 and a hole 3.
#define TSAC_NBOOL_UNDEFINED 2u
#define TSAC_NBOOL_HOLE 3u
static inline uint8_t tsac_nbool_from_val(TsValue v) {
  return v.tag == TSAC_TAG_BOOLEAN ? (uint8_t)v.u.boolean : TSAC_NBOOL_UNDEFINED;
}
static inline TsValue tsac_nbool_to_val(uint8_t b) { return b < 2 ? tsac_box_bool(b) : TSAC_UNDEFINED; }
// Elements of arrays whose element type is `number | undefined` are doubles, with undefined and a hole
// as two signaling NaNs. IEEE 754 operations return quiet NaNs, so no number has these bits.
#define TSAC_NF64_UNDEFINED_BITS UINT64_C(0x7ff0000000000001)
#define TSAC_NF64_HOLE_BITS UINT64_C(0x7ff0000000000002)
static inline uint64_t tsac_f64_bits(double d) {
  uint64_t u;
  memcpy(&u, &d, sizeof u);
  return u;
}
static inline double tsac_nf64_from_val(TsValue v) {
  if (v.tag == TSAC_TAG_NUMBER) return v.u.num;
  uint64_t u = TSAC_NF64_UNDEFINED_BITS;
  double d;
  memcpy(&d, &u, sizeof d);
  return d;
}
static inline bool tsac_nf64_is_hole(double d) { return tsac_f64_bits(d) == TSAC_NF64_HOLE_BITS; }
static inline TsValue tsac_nf64_to_val(double d) {
  uint64_t u = tsac_f64_bits(d);
  return u == TSAC_NF64_UNDEFINED_BITS || u == TSAC_NF64_HOLE_BITS ? TSAC_UNDEFINED : tsac_box_num(d);
}

// parseInt(s, radix); radix is 0 when omitted
double tsac_parse_int(TsString *s, double radix);

// Math.round, Math.max and Math.min of two numbers
double tsac_math_round(double x);
double tsac_math_max(double a, double b);
double tsac_math_min(double a, double b);

// ToUint32 for a value outside the int32_t range, NaN or an infinity
uint32_t tsac_to_uint32_slow(double v);

// ToInt32 and ToUint32 convert the operands of the bitwise operators. The cast truncates a value in
// the int32_t range toward zero. NaN fails both comparisons and takes the slow path.
static inline int32_t tsac_to_int32(double v) {
  if (v > -2147483649.0 && v < 2147483648.0) return (int32_t)v;
  return (int32_t)tsac_to_uint32_slow(v);
}
static inline uint32_t tsac_to_uint32(double v) {
  if (v > -2147483649.0 && v < 2147483648.0) return (uint32_t)(int32_t)v;
  return tsac_to_uint32_slow(v);
}

// ToBoolean
static inline bool tsac_truthy(TsValue v) {
  switch (v.tag) {
  case TSAC_TAG_UNDEFINED:
  case TSAC_TAG_NULL:
    return false;
  case TSAC_TAG_NUMBER:
    return v.u.num == v.u.num && v.u.num != 0;
  case TSAC_TAG_BOOLEAN:
    return v.u.boolean;
  case TSAC_TAG_STRING:
    return v.u.str->len != 0;
  default:
    return true;
  }
}

// Strict equality (IsStrictlyEqual): numbers by value, strings by contents, arrays, objects, maps
// and functions by identity
bool tsac_val_eq(TsValue a, TsValue b);
// ToString of a value that is not an array, an object, a map or a function
TsString *tsac_str_from_val(TsValue v);
// The typeof operator
TsString *tsac_typeof(TsValue v);
// Checks of `as` (whose behavior differs from JavaScript), also used for the arguments of methods of
// instances of generic classes (see src/checker/variance.ts): the value must have
// a tag whose bit (1 << tag) is set in tags and, if arr_type is not NULL and the value is an array,
// that element type. Otherwise a TypeError naming the target type is thrown. Returns the value.
// The generated code is a separate translation unit, so the check that needs no comparison of element
// types is inline and tsac_check_val_slow does the rest.
TsValue tsac_check_val_slow(TsValue v, uint32_t tags, const char *arr_type, const char *target);
static inline TsValue tsac_check_val(TsValue v, uint32_t tags, const char *arr_type, const char *target) {
  if (((tags >> v.tag) & 1u) && (v.tag != TSAC_TAG_ARRAY || arr_type == NULL)) return v;
  return tsac_check_val_slow(v, tags, arr_type, target);
}
TsArray *tsac_check_arr(TsArray *a, const char *arr_type, const char *target);
// tsac_check_val for a value p of a nullable pointer representation whose other values have tag `tag`
void *tsac_check_nptr_slow(void *p, uint32_t tag, uint32_t tags, const char *arr_type, const char *target);
static inline void *tsac_check_nptr(void *p, uint32_t tag, uint32_t tags, const char *arr_type,
                                    const char *target) {
  if (TSAC_IS_PTR(p) && ((tags >> tag) & 1u) && (tag != TSAC_TAG_ARRAY || arr_type == NULL)) return p;
  return tsac_check_nptr_slow(p, tag, tags, arr_type, target);
}
// `as` to a type whose only object member is the instance type of class cls: the value must pass
// tsac_check_val and, when it is an object, be an instance of cls or of a class derived from it
TsValue tsac_check_instance(TsValue v, uint32_t tags, const char *arr_type, const TsClass *cls,
                            const char *target);
TsObject *tsac_check_obj(TsObject *o, const TsClass *cls, const char *target);

// Creates an array of len elements; the caller stores the elements.
TsArray *tsac_arr_new(uint32_t len, size_t elem_size, bool has_pointers, const char *elem_type);
// Array.prototype.join on an array of strings (elements are TsString *); throws a RangeError when the
// result exceeds the maximum string length
TsString *tsac_arr_join(TsArray *a, TsString *sep);
// Array.prototype.push with one argument. Returns the new length.
double tsac_arr_push_f64(TsArray *a, double v);
double tsac_arr_push_bool(TsArray *a, bool v);
double tsac_arr_push_ptr(TsArray *a, void *v);
double tsac_arr_push_val(TsArray *a, TsValue v);
double tsac_arr_push_nbool(TsArray *a, TsValue v);
double tsac_arr_push_nf64(TsArray *a, TsValue v);
// Array.prototype.includes with one argument (SameValueZero: NaN equals NaN, +0 equals -0)
bool tsac_arr_includes_f64(TsArray *a, double v);
bool tsac_arr_includes_str(TsArray *a, TsString *v);
// Array.prototype.pop: removes the last element and returns its position, or returns -1 when the array
// is empty. The removed element stays in data until a push overwrites it.
int64_t tsac_arr_pop(TsArray *a);
// Array.prototype.concat with one array of the same element type; throws a RangeError when the result
// would exceed TSAC_ARR_MAX_LEN elements.
TsArray *tsac_arr_concat(TsArray *a, TsArray *b);
// Array.prototype.slice with start and end given
TsArray *tsac_arr_slice(TsArray *a, double start, double end);
// Position of the element that a[i] reads, or -1 when a has no such element. An array has elements
// only at the property names ToString(i) of integers 0 <= i < len; -0 names element 0.
static inline int64_t tsac_arr_index(TsArray *a, double i) {
  // The comparisons are false for NaN
  if (!(i >= 0 && i < (double)a->len)) return -1;
  uint32_t k = (uint32_t)i;
  if ((double)k != i) return -1;
  return k;
}
// tsac_arr_index for a read that the checker has proven to name an existing element; aborts with an
// internal error when the element does not exist.
uint32_t tsac_arr_checked_index(TsArray *a, double i);
// Array.prototype.fill with value, start and end given. Returns a.
TsArray *tsac_arr_fill_f64(TsArray *a, double v, double start, double end);
TsArray *tsac_arr_fill_bool(TsArray *a, bool v, double start, double end);
TsArray *tsac_arr_fill_ptr(TsArray *a, void *v, double start, double end);
TsArray *tsac_arr_fill_val(TsArray *a, TsValue v, double start, double end);
TsArray *tsac_arr_fill_nbool(TsArray *a, TsValue v, double start, double end);
TsArray *tsac_arr_fill_nf64(TsArray *a, TsValue v, double start, double end);
// The functions below are for arrays whose elements are TsValue. tsac_arr_get and tsac_arr_set handle
// the index of an existing element inline, so that the generated code can inline them, and call the
// _slow functions for other indices.
// a[i]: the element, the property named ToString(i), or undefined (also for a hole)
TsValue tsac_arr_get_slow(TsArray *a, double i);
static inline TsValue tsac_arr_get(TsArray *a, double i) {
  // The comparisons are false for NaN
  if (i >= 0 && i < (double)a->len && (double)(uint32_t)i == i) {
    return tsac_unhole(TSAC_ARR_DATA(a, TsValue)[(uint32_t)i]);
  }
  return tsac_arr_get_slow(a, i);
}
// a[i] = v. When i is an array index (an integer 0 <= i < 2^32 - 1) at or past the end, the length
// becomes i + 1 and the indices between the old length and i become holes. Other numbers name
// properties.
void tsac_arr_set_slow(TsArray *a, double i, TsValue v);
static inline void tsac_arr_set(TsArray *a, double i, TsValue v) {
  // -0 names index 0. The comparisons are false for NaN.
  if (i >= 0 && i < (double)a->len && (double)(uint32_t)i == i) {
    TSAC_ARR_DATA(a, TsValue)[(uint32_t)i] = v;
    return;
  }
  tsac_arr_set_slow(a, i, v);
}
// tsac_arr_get and tsac_arr_set for arrays of `boolean | undefined` and of `number | undefined`, with
// the elements in their stored form. The value of a fast path and of a slow path is then a scalar, which
// the C compiler keeps in a register where the paths join, unlike a TsValue.
uint8_t tsac_arr_get_nbool_slow(TsArray *a, double i);
static inline uint8_t tsac_arr_get_nbool(TsArray *a, double i) {
  if (i >= 0 && i < (double)a->len && (double)(uint32_t)i == i) return TSAC_ARR_DATA(a, uint8_t)[(uint32_t)i];
  return tsac_arr_get_nbool_slow(a, i);
}
void tsac_arr_set_nbool_slow(TsArray *a, double i, uint8_t b);
static inline void tsac_arr_set_nbool(TsArray *a, double i, uint8_t b) {
  if (i >= 0 && i < (double)a->len && (double)(uint32_t)i == i) {
    TSAC_ARR_DATA(a, uint8_t)[(uint32_t)i] = b;
    return;
  }
  tsac_arr_set_nbool_slow(a, i, b);
}
double tsac_arr_get_nf64_slow(TsArray *a, double i);
static inline double tsac_arr_get_nf64(TsArray *a, double i) {
  if (i >= 0 && i < (double)a->len && (double)(uint32_t)i == i) return TSAC_ARR_DATA(a, double)[(uint32_t)i];
  return tsac_arr_get_nf64_slow(a, i);
}
void tsac_arr_set_nf64_slow(TsArray *a, double i, double d);
static inline void tsac_arr_set_nf64(TsArray *a, double i, double d) {
  if (i >= 0 && i < (double)a->len && (double)(uint32_t)i == i) {
    TSAC_ARR_DATA(a, double)[(uint32_t)i] = d;
    return;
  }
  tsac_arr_set_nf64_slow(a, i, d);
}
// tsac_arr_get and tsac_arr_set for arrays of a nullable pointer representation. tag is the tag of the
// values other than undefined and null, which properties that are not elements are stored with.
void *tsac_arr_get_ptr_slow(TsArray *a, double i);
static inline void *tsac_arr_get_ptr(TsArray *a, double i) {
  if (i >= 0 && i < (double)a->len && (double)(uint32_t)i == i) {
    return tsac_unhole_ptr(TSAC_ARR_DATA(a, void *)[(uint32_t)i]);
  }
  return tsac_arr_get_ptr_slow(a, i);
}
void tsac_arr_set_ptr_slow(TsArray *a, double i, void *p, uint32_t tag);
static inline void tsac_arr_set_ptr(TsArray *a, double i, void *p, uint32_t tag) {
  if (i >= 0 && i < (double)a->len && (double)(uint32_t)i == i) {
    TSAC_ARR_DATA(a, void *)[(uint32_t)i] = p;
    return;
  }
  tsac_arr_set_ptr_slow(a, i, p, tag);
}
// new Array(len): len holes in an array whose element type includes undefined; throws a RangeError when
// len is not an integer 0 <= len < 2^32
TsArray *tsac_arr_new_holes(double len, size_t elem_size, bool has_pointers, const char *elem_type);
// a.length = len: removes the elements at len and above or appends holes; throws a RangeError when
// len is not an integer 0 <= len < 2^32
void tsac_arr_set_length(TsArray *a, double len);

// Map whose keys are all numbers or all strings, compared with SameValueZero (+0 and -0 are one key,
// and so are all NaNs). internal.h describes the layout.
typedef union TsMapKey {
  double num;
  TsString *str;
} TsMapKey;

typedef struct TsMapEntry {
  TsMapKey key;
  TsValue value;
} TsMapEntry;

typedef struct TsMapTable TsMapTable;

// Position of a for-of loop over a map: the next entry to visit in table
typedef struct TsMapIter {
  TsMapTable *table;
  uint32_t pos;
} TsMapIter;

TsMap *tsac_map_new(bool string_keys);
// new Map(src): a new map with the entries of src, added in order
TsMap *tsac_map_copy(TsMap *src);
// Map.prototype.get: the value, or undefined when the key is absent
TsValue tsac_map_get(TsMap *m, TsMapKey key);
// Map.prototype.set: returns m
TsMap *tsac_map_set(TsMap *m, TsMapKey key, TsValue value);
bool tsac_map_has(TsMap *m, TsMapKey key);
bool tsac_map_delete(TsMap *m, TsMapKey key);
double tsac_map_size(TsMap *m);
// Iteration in insertion order. Entries added during the iteration are visited; entries deleted
// before they are reached are not. tsac_map_next returns NULL at the end.
TsMapIter tsac_map_iter(TsMap *m);
TsMapEntry *tsac_map_next(TsMapIter *it);

// Ends the program with an uncaught Error. message is NULL for new Error().
_Noreturn void tsac_throw_error(TsString *message);
// Ends the program with an uncaught instance of a class. Deno prints the class name and the properties;
// tsac prints the class name.
_Noreturn void tsac_throw_object(TsObject *o);
// Reached when no case of a switch that the checker has proven exhaustive matches; aborts with an
// internal error.
_Noreturn void tsac_unreachable(void);

// console.log: one call per argument separated by tsac_log_sep, then tsac_log_end
void tsac_log_sep(void);
void tsac_log_num(double v);
void tsac_log_bool(bool v);
void tsac_log_str(TsString *s);
// A value that is not an array, an object, a map or a function
void tsac_log_val(TsValue v);
void tsac_log_end(void);

// ---- Host operations ----
// The intrinsic functions (see src/checker/intrinsics.ts). Each behaves as the body of
// the TypeScript function does under `deno run -A`; the conditions that Deno's documentation leaves
// open were measured with Deno 2.9.8. Paths and texts are converted to UTF-8 with U+FFFD in place of
// a lone surrogate, and bytes are decoded as UTF-8 by the WHATWG decoder, which replaces each maximal
// invalid subsequence with U+FFFD, as Deno does.

// Number(text): StringToNumber (ECMAScript 7.1.4.1.1)
double tsac_sys_number_from_string(TsString *text);
// Deno.readTextFileSync: the contents (a byte order mark is kept), or undefined when the file cannot
// be read (NULL, the undefined of the nullable representation of `string | undefined`)
TsString *tsac_sys_read_text_file(TsString *path);
// Deno.writeTextFileSync: creates the file with mode 0666 (minus the umask) or truncates it. Returns
// whether the text was written.
bool tsac_sys_write_text_file(TsString *path, TsString *text);
// Deno.args.slice(): a new array of the command line arguments after the program name
TsArray *tsac_sys_args(void);
// console.error with one string
void tsac_sys_print_err(TsString *text);
// Deno.stdout.writeSync(new TextEncoder().encode(text)): writes text without a newline. The bytes go
// through the buffer of console.log, so the two keep their order.
void tsac_sys_write(TsString *text);
// performance.now() * 1000: microseconds since the start of the process, from the monotonic clock
double tsac_sys_now_micros(void);
// Deno.exit
_Noreturn void tsac_sys_exit(double code);
// Deno.cwd()
TsString *tsac_sys_current_directory(void);

// The properties of the result of runCommand
typedef struct TsCommandOutput {
  double code;
  TsString *out;
  TsString *err;
} TsCommandOutput;

// new Deno.Command(cmd, { args }).outputSync() with the output decoded by a TextDecoder (which removes a
// byte order mark)
TsCommandOutput tsac_sys_run_command(TsString *cmd, TsArray *args);

// Entry point produced by the compiler (top-level statements)
void tsac_main(void);

#endif
