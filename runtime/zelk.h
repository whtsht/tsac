#ifndef ZELK_H
#define ZELK_H

#include <math.h>
#include <setjmp.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>

typedef struct TsObject TsObject;

typedef struct TsString {
  uint32_t len;
  uint16_t data[];
} TsString;

TsString *zelk_str_concat(TsString *a, TsString *b);
TsString *zelk_str_from_num(double v);
TsString *zelk_str_from_bool(bool v);
TsString *zelk_str_from_obj(TsObject *o);
static inline bool zelk_str_eq(TsString *a, TsString *b) {
  if (a == b) return true;
  if (a->len != b->len) return false;
  return memcmp(a->data, b->data, a->len * sizeof(uint16_t)) == 0;
}
int zelk_str_compare(TsString *a, TsString *b);
double zelk_str_char_code_at(TsString *s, double pos);
TsString *zelk_str_char_at(TsString *s, double pos);
TsString *zelk_str_element(TsString *s, double pos);
TsString *zelk_str_substring(TsString *s, double start, double end);
TsString *zelk_str_slice(TsString *s, double start, double end);
bool zelk_str_starts_with(TsString *s, TsString *search, double pos);
bool zelk_str_includes(TsString *s, TsString *search, double pos);
double zelk_str_index_of(TsString *s, TsString *search, double pos);
TsString *zelk_str_repeat(TsString *s, double count);
TsString *zelk_str_from_char_code(double code);

// A symbol is identified by its address. description is NULL for a symbol made without one.
typedef struct TsSymbol {
  TsString *description;
} TsSymbol;

TsSymbol *zelk_sym_anon(void);
TsSymbol *zelk_sym_new(TsString *description);
TsSymbol *zelk_sym_for(TsString *key);
TsString *zelk_sym_description(TsSymbol *s);
TsString *zelk_str_from_sym(TsSymbol *s);

typedef struct TsArray {
  uint32_t len;
  uint32_t cap;
  uint32_t elem_size;
  bool has_pointers;
  // Whether the array is a tuple whose elements have different types or that is readonly, which no array type
  // accepts in an 'as' check (a write through the array could break the type of a position or change a
  // readonly tuple). A copy of a tuple is an array.
  bool tuple;
  void *data;
  const char *elem_type;
  struct TsMap *props;
} TsArray;

#define ZELK_ARR_DATA(a, T) ((T *)(a)->data)

typedef struct TsClass {
  const char *name;
  const struct TsClass *base;
  void (*const *vtable)(void);
  TsString *(*to_string)(TsObject *);
} TsClass;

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

typedef struct TsObject {
  const TsShape *shape;
} TsObject;

TsObject *zelk_obj_new(size_t size, const TsShape *shape, bool has_pointers);
uint32_t zelk_shape_offset(const TsShape *shape, uint32_t name);

typedef struct TsMap TsMap;

typedef struct TsFunc {
  void (*fn)(void);
} TsFunc;

TsFunc *zelk_func_new(size_t size, void (*fn)(void), bool has_pointers);

void *zelk_cell_new(size_t size, bool has_pointers);

typedef struct TsValue {
  uint32_t tag;
  union {
    double num;
    bool boolean;
    TsString *str;
    TsSymbol *sym;
    TsArray *arr;
    TsObject *obj;
    TsMap *map;
    TsFunc *fn;
    void *ptr;
  } u;
} TsValue;

#define ZELK_TAG_UNDEFINED 0u
#define ZELK_TAG_NUMBER 1u
#define ZELK_TAG_BOOLEAN 2u
#define ZELK_TAG_STRING 3u
#define ZELK_TAG_ARRAY 4u
#define ZELK_TAG_OBJECT 5u
#define ZELK_TAG_MAP 6u
#define ZELK_TAG_NULL 7u
#define ZELK_TAG_HOLE 8u
#define ZELK_TAG_FUNCTION 9u
#define ZELK_TAG_SYMBOL 10u

#define ZELK_UNDEFINED ((TsValue){ZELK_TAG_UNDEFINED, {.num = 0}})
#define ZELK_NULL ((TsValue){ZELK_TAG_NULL, {.num = 0}})

#define ZELK_NULL_PTR ((void *)1)
#define ZELK_IS_PTR(p) ((uintptr_t)(p) > (uintptr_t)ZELK_NULL_PTR)
#define ZELK_HOLE_PTR ((void *)2)

static inline TsValue zelk_box_nptr(void *p, uint32_t tag) {
  if (p == NULL) return ZELK_UNDEFINED;
  if (p == ZELK_NULL_PTR) return ZELK_NULL;
  return (TsValue){tag, {.ptr = p}};
}

static inline void *zelk_unbox_nptr(TsValue v) {
  if (v.tag == ZELK_TAG_UNDEFINED) return NULL;
  if (v.tag == ZELK_TAG_NULL) return ZELK_NULL_PTR;
  return v.u.ptr;
}

TsValue zelk_shape_read_val(TsObject *o, uint32_t name);

static inline TsValue zelk_unhole(TsValue v) { return v.tag == ZELK_TAG_HOLE ? ZELK_UNDEFINED : v; }
static inline void *zelk_unhole_ptr(void *p) { return p == ZELK_HOLE_PTR ? NULL : p; }

static inline TsValue zelk_box_num(double v) { return (TsValue){ZELK_TAG_NUMBER, {.num = v}}; }
static inline TsValue zelk_box_bool(bool v) { return (TsValue){ZELK_TAG_BOOLEAN, {.boolean = v}}; }
static inline TsValue zelk_box_str(TsString *v) { return (TsValue){ZELK_TAG_STRING, {.str = v}}; }
static inline TsValue zelk_box_sym(TsSymbol *v) { return (TsValue){ZELK_TAG_SYMBOL, {.sym = v}}; }
static inline TsValue zelk_box_arr(TsArray *v) { return (TsValue){ZELK_TAG_ARRAY, {.arr = v}}; }
static inline TsValue zelk_box_obj(TsObject *v) { return (TsValue){ZELK_TAG_OBJECT, {.obj = v}}; }
static inline TsValue zelk_box_map(TsMap *v) { return (TsValue){ZELK_TAG_MAP, {.map = v}}; }
static inline TsValue zelk_box_fn(TsFunc *v) { return (TsValue){ZELK_TAG_FUNCTION, {.fn = v}}; }

#define ZELK_NBOOL_UNDEFINED 2u
#define ZELK_NBOOL_HOLE 3u
static inline uint8_t zelk_nbool_from_val(TsValue v) {
  return v.tag == ZELK_TAG_BOOLEAN ? (uint8_t)v.u.boolean : ZELK_NBOOL_UNDEFINED;
}
static inline TsValue zelk_nbool_to_val(uint8_t b) { return b < 2 ? zelk_box_bool(b) : ZELK_UNDEFINED; }
#define ZELK_NF64_UNDEFINED_BITS UINT64_C(0x7ff0000000000001)
#define ZELK_NF64_HOLE_BITS UINT64_C(0x7ff0000000000002)
static inline uint64_t zelk_f64_bits(double d) {
  uint64_t u;
  memcpy(&u, &d, sizeof u);
  return u;
}
static inline double zelk_nf64_from_val(TsValue v) {
  if (v.tag == ZELK_TAG_NUMBER) return v.u.num;
  uint64_t u = ZELK_NF64_UNDEFINED_BITS;
  double d;
  memcpy(&d, &u, sizeof d);
  return d;
}
static inline bool zelk_nf64_is_hole(double d) { return zelk_f64_bits(d) == ZELK_NF64_HOLE_BITS; }
static inline TsValue zelk_nf64_to_val(double d) {
  uint64_t u = zelk_f64_bits(d);
  return u == ZELK_NF64_UNDEFINED_BITS || u == ZELK_NF64_HOLE_BITS ? ZELK_UNDEFINED : zelk_box_num(d);
}

double zelk_parse_int(TsString *s, double radix);
bool zelk_is_nan(double x);
TsString *zelk_encode_uri(TsString *s);
TsString *zelk_encode_uri_component(TsString *s);
TsString *zelk_decode_uri(TsString *s);
TsString *zelk_decode_uri_component(TsString *s);

double zelk_math_round(double x);
double zelk_math_max(double a, double b);
double zelk_math_min(double a, double b);

uint32_t zelk_to_uint32_slow(double v);

static inline int32_t zelk_to_int32(double v) {
  if (v > -2147483649.0 && v < 2147483648.0) return (int32_t)v;
  return (int32_t)zelk_to_uint32_slow(v);
}
static inline uint32_t zelk_to_uint32(double v) {
  if (v > -2147483649.0 && v < 2147483648.0) return (uint32_t)(int32_t)v;
  return zelk_to_uint32_slow(v);
}

static inline bool zelk_truthy(TsValue v) {
  switch (v.tag) {
  case ZELK_TAG_UNDEFINED:
  case ZELK_TAG_NULL:
    return false;
  case ZELK_TAG_NUMBER:
    return v.u.num == v.u.num && v.u.num != 0;
  case ZELK_TAG_BOOLEAN:
    return v.u.boolean;
  case ZELK_TAG_STRING:
    return v.u.str->len != 0;
  default:
    return true;
  }
}

bool zelk_val_eq(TsValue a, TsValue b);
TsString *zelk_str_from_val(TsValue v);
TsString *zelk_typeof(TsValue v);
TsValue zelk_check_val_slow(TsValue v, uint32_t tags, const char *arr_type, const char *target);
static inline TsValue zelk_check_val(TsValue v, uint32_t tags, const char *arr_type, const char *target) {
  if (((tags >> v.tag) & 1u) && (v.tag != ZELK_TAG_ARRAY || arr_type == NULL)) return v;
  return zelk_check_val_slow(v, tags, arr_type, target);
}
TsArray *zelk_check_arr(TsArray *a, const char *arr_type, const char *target);
void *zelk_check_nptr_slow(void *p, uint32_t tag, uint32_t tags, const char *arr_type, const char *target);
static inline void *zelk_check_nptr(void *p, uint32_t tag, uint32_t tags, const char *arr_type,
                                    const char *target) {
  if (ZELK_IS_PTR(p) && ((tags >> tag) & 1u) && (tag != ZELK_TAG_ARRAY || arr_type == NULL)) return p;
  return zelk_check_nptr_slow(p, tag, tags, arr_type, target);
}
TsValue zelk_check_instance(TsValue v, uint32_t tags, const char *arr_type, const TsClass *cls,
                            const char *target);
TsObject *zelk_check_obj(TsObject *o, const TsClass *cls, const char *target);
bool zelk_instance_of(const TsObject *o, const TsClass *cls);
bool zelk_val_instance_of(TsValue v, const TsClass *cls);

TsArray *zelk_arr_new(uint32_t len, size_t elem_size, bool has_pointers, const char *elem_type);
TsString *zelk_arr_join(TsArray *a, TsString *sep);
double zelk_arr_push_f64(TsArray *a, double v);
double zelk_arr_push_bool(TsArray *a, bool v);
double zelk_arr_push_ptr(TsArray *a, void *v);
double zelk_arr_push_val(TsArray *a, TsValue v);
double zelk_arr_push_nbool(TsArray *a, TsValue v);
double zelk_arr_push_nf64(TsArray *a, TsValue v);
double zelk_arr_push_all(TsArray *a, TsArray *b);
bool zelk_arr_includes_f64(TsArray *a, double v);
bool zelk_arr_includes_str(TsArray *a, TsString *v);
int64_t zelk_arr_pop(TsArray *a);
// The new array's elem_type is the element type of its static type, not the one of a.
TsArray *zelk_arr_concat(TsArray *a, TsArray *b, const char *elem_type);
TsArray *zelk_arr_slice(TsArray *a, double start, double end, const char *elem_type);
static inline int64_t zelk_arr_index(TsArray *a, double i) {
  if (!(i >= 0 && i < (double)a->len)) return -1;
  uint32_t k = (uint32_t)i;
  if ((double)k != i) return -1;
  return k;
}
uint32_t zelk_arr_checked_index(TsArray *a, double i);
TsArray *zelk_arr_fill_f64(TsArray *a, double v, double start, double end);
TsArray *zelk_arr_fill_bool(TsArray *a, bool v, double start, double end);
TsArray *zelk_arr_fill_ptr(TsArray *a, void *v, double start, double end);
TsArray *zelk_arr_fill_val(TsArray *a, TsValue v, double start, double end);
TsArray *zelk_arr_fill_nbool(TsArray *a, TsValue v, double start, double end);
TsArray *zelk_arr_fill_nf64(TsArray *a, TsValue v, double start, double end);
TsValue zelk_arr_get_slow(TsArray *a, double i);
static inline TsValue zelk_arr_get(TsArray *a, double i) {
  if (i >= 0 && i < (double)a->len && (double)(uint32_t)i == i) {
    return zelk_unhole(ZELK_ARR_DATA(a, TsValue)[(uint32_t)i]);
  }
  return zelk_arr_get_slow(a, i);
}
void zelk_arr_set_slow(TsArray *a, double i, TsValue v);
static inline void zelk_arr_set(TsArray *a, double i, TsValue v) {
  if (i >= 0 && i < (double)a->len && (double)(uint32_t)i == i) {
    ZELK_ARR_DATA(a, TsValue)[(uint32_t)i] = v;
    return;
  }
  zelk_arr_set_slow(a, i, v);
}
uint8_t zelk_arr_get_nbool_slow(TsArray *a, double i);
static inline uint8_t zelk_arr_get_nbool(TsArray *a, double i) {
  if (i >= 0 && i < (double)a->len && (double)(uint32_t)i == i) return ZELK_ARR_DATA(a, uint8_t)[(uint32_t)i];
  return zelk_arr_get_nbool_slow(a, i);
}
void zelk_arr_set_nbool_slow(TsArray *a, double i, uint8_t b);
static inline void zelk_arr_set_nbool(TsArray *a, double i, uint8_t b) {
  if (i >= 0 && i < (double)a->len && (double)(uint32_t)i == i) {
    ZELK_ARR_DATA(a, uint8_t)[(uint32_t)i] = b;
    return;
  }
  zelk_arr_set_nbool_slow(a, i, b);
}
double zelk_arr_get_nf64_slow(TsArray *a, double i);
static inline double zelk_arr_get_nf64(TsArray *a, double i) {
  if (i >= 0 && i < (double)a->len && (double)(uint32_t)i == i) return ZELK_ARR_DATA(a, double)[(uint32_t)i];
  return zelk_arr_get_nf64_slow(a, i);
}
void zelk_arr_set_nf64_slow(TsArray *a, double i, double d);
static inline void zelk_arr_set_nf64(TsArray *a, double i, double d) {
  if (i >= 0 && i < (double)a->len && (double)(uint32_t)i == i) {
    ZELK_ARR_DATA(a, double)[(uint32_t)i] = d;
    return;
  }
  zelk_arr_set_nf64_slow(a, i, d);
}
void *zelk_arr_get_ptr_slow(TsArray *a, double i);
static inline void *zelk_arr_get_ptr(TsArray *a, double i) {
  if (i >= 0 && i < (double)a->len && (double)(uint32_t)i == i) {
    return zelk_unhole_ptr(ZELK_ARR_DATA(a, void *)[(uint32_t)i]);
  }
  return zelk_arr_get_ptr_slow(a, i);
}
void zelk_arr_set_ptr_slow(TsArray *a, double i, void *p, uint32_t tag);
static inline void zelk_arr_set_ptr(TsArray *a, double i, void *p, uint32_t tag) {
  if (i >= 0 && i < (double)a->len && (double)(uint32_t)i == i) {
    ZELK_ARR_DATA(a, void *)[(uint32_t)i] = p;
    return;
  }
  zelk_arr_set_ptr_slow(a, i, p, tag);
}
TsArray *zelk_arr_new_holes(double len, size_t elem_size, bool has_pointers, const char *elem_type);
TsArray *zelk_arr_fill_holes(TsArray *a);
void zelk_arr_set_length(TsArray *a, double len);

typedef union TsMapKey {
  double num;
  TsString *str;
} TsMapKey;

typedef struct TsMapEntry {
  TsMapKey key;
  TsValue value;
} TsMapEntry;

typedef struct TsMapTable TsMapTable;

typedef struct TsMapIter {
  TsMapTable *table;
  uint32_t pos;
} TsMapIter;

TsMap *zelk_map_new(bool string_keys);
TsMap *zelk_map_copy(TsMap *src);
TsValue zelk_map_get(TsMap *m, TsMapKey key);
TsMap *zelk_map_set(TsMap *m, TsMapKey key, TsValue value);
bool zelk_map_has(TsMap *m, TsMapKey key);
bool zelk_map_delete(TsMap *m, TsMapKey key);
double zelk_map_size(TsMap *m);
TsMap *zelk_set_from_arr(TsArray *a, bool string_keys);
TsMap *zelk_set_from_str(TsString *s);
TsArray *zelk_set_to_arr(TsMap *m);
TsMapIter zelk_map_iter(TsMap *m);
TsMapEntry *zelk_map_next(TsMapIter *it);

// The thrown value is volatile because the function that installed the handler reads it after longjmp
// (C11 7.13.2.1).
typedef struct TsHandler {
  struct TsHandler *prev;
  jmp_buf buf;
  volatile TsValue value;
} TsHandler;

extern TsHandler *zelk_handler;

_Noreturn void zelk_throw_value(TsValue v);
void zelk_register_native_error(TsFunc *make);
_Noreturn void zelk_unreachable(void);

void zelk_log_sep(void);
void zelk_log_num(double v);
void zelk_log_bool(bool v);
void zelk_log_str(TsString *s);
void zelk_log_val(TsValue v);
void zelk_log_end(void);

double zelk_sys_number_from_string(TsString *text);
TsString *zelk_sys_read_text_file(TsString *path);
bool zelk_sys_write_text_file(TsString *path, TsString *text);
TsArray *zelk_sys_args(void);
void zelk_sys_print_err(TsString *text);
void zelk_sys_write(TsString *text);
double zelk_sys_now_micros(void);
_Noreturn void zelk_sys_exit(double code);
TsString *zelk_sys_current_directory(void);

typedef struct TsCommandOutput {
  double code;
  TsString *out;
  TsString *err;
} TsCommandOutput;

TsCommandOutput zelk_sys_run_command(TsString *cmd, TsArray *args);

TsString *zelk_regexp_compile(TsString *source, TsString *flags);
TsArray *zelk_regexp_exec(TsString *code, TsString *input, double index);

void zelk_main(void);

#endif
