#ifndef TSAC_H
#define TSAC_H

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

TsString *tsac_str_concat(TsString *a, TsString *b);
TsString *tsac_str_from_num(double v);
TsString *tsac_str_from_bool(bool v);
TsString *tsac_str_from_obj(TsObject *o);
static inline bool tsac_str_eq(TsString *a, TsString *b) {
  if (a == b) return true;
  if (a->len != b->len) return false;
  return memcmp(a->data, b->data, a->len * sizeof(uint16_t)) == 0;
}
int tsac_str_compare(TsString *a, TsString *b);
double tsac_str_char_code_at(TsString *s, double pos);
TsString *tsac_str_char_at(TsString *s, double pos);
TsString *tsac_str_substring(TsString *s, double start, double end);
TsString *tsac_str_slice(TsString *s, double start, double end);
bool tsac_str_starts_with(TsString *s, TsString *search, double pos);
bool tsac_str_includes(TsString *s, TsString *search, double pos);
double tsac_str_index_of(TsString *s, TsString *search, double pos);
TsString *tsac_str_repeat(TsString *s, double count);
TsString *tsac_str_from_char_code(double code);

typedef struct TsArray {
  uint32_t len;
  uint32_t cap;
  uint32_t elem_size;
  bool has_pointers;
  void *data;
  const char *elem_type;
  struct TsMap *props;
} TsArray;

#define TSAC_ARR_DATA(a, T) ((T *)(a)->data)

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

TsObject *tsac_obj_new(size_t size, const TsShape *shape, bool has_pointers);
uint32_t tsac_shape_offset(const TsShape *shape, uint32_t name);

typedef struct TsMap TsMap;

typedef struct TsFunc {
  void (*fn)(void);
} TsFunc;

TsFunc *tsac_func_new(size_t size, void (*fn)(void), bool has_pointers);

void *tsac_cell_new(size_t size, bool has_pointers);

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
#define TSAC_TAG_HOLE 8u
#define TSAC_TAG_FUNCTION 9u

#define TSAC_UNDEFINED ((TsValue){TSAC_TAG_UNDEFINED, {.num = 0}})
#define TSAC_NULL ((TsValue){TSAC_TAG_NULL, {.num = 0}})

#define TSAC_NULL_PTR ((void *)1)
#define TSAC_IS_PTR(p) ((uintptr_t)(p) > (uintptr_t)TSAC_NULL_PTR)
#define TSAC_HOLE_PTR ((void *)2)

static inline TsValue tsac_box_nptr(void *p, uint32_t tag) {
  if (p == NULL) return TSAC_UNDEFINED;
  if (p == TSAC_NULL_PTR) return TSAC_NULL;
  return (TsValue){tag, {.ptr = p}};
}

static inline void *tsac_unbox_nptr(TsValue v) {
  if (v.tag == TSAC_TAG_UNDEFINED) return NULL;
  if (v.tag == TSAC_TAG_NULL) return TSAC_NULL_PTR;
  return v.u.ptr;
}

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

#define TSAC_NBOOL_UNDEFINED 2u
#define TSAC_NBOOL_HOLE 3u
static inline uint8_t tsac_nbool_from_val(TsValue v) {
  return v.tag == TSAC_TAG_BOOLEAN ? (uint8_t)v.u.boolean : TSAC_NBOOL_UNDEFINED;
}
static inline TsValue tsac_nbool_to_val(uint8_t b) { return b < 2 ? tsac_box_bool(b) : TSAC_UNDEFINED; }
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

double tsac_parse_int(TsString *s, double radix);

double tsac_math_round(double x);
double tsac_math_max(double a, double b);
double tsac_math_min(double a, double b);

uint32_t tsac_to_uint32_slow(double v);

static inline int32_t tsac_to_int32(double v) {
  if (v > -2147483649.0 && v < 2147483648.0) return (int32_t)v;
  return (int32_t)tsac_to_uint32_slow(v);
}
static inline uint32_t tsac_to_uint32(double v) {
  if (v > -2147483649.0 && v < 2147483648.0) return (uint32_t)(int32_t)v;
  return tsac_to_uint32_slow(v);
}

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

bool tsac_val_eq(TsValue a, TsValue b);
TsString *tsac_str_from_val(TsValue v);
TsString *tsac_typeof(TsValue v);
TsValue tsac_check_val_slow(TsValue v, uint32_t tags, const char *arr_type, const char *target);
static inline TsValue tsac_check_val(TsValue v, uint32_t tags, const char *arr_type, const char *target) {
  if (((tags >> v.tag) & 1u) && (v.tag != TSAC_TAG_ARRAY || arr_type == NULL)) return v;
  return tsac_check_val_slow(v, tags, arr_type, target);
}
TsArray *tsac_check_arr(TsArray *a, const char *arr_type, const char *target);
void *tsac_check_nptr_slow(void *p, uint32_t tag, uint32_t tags, const char *arr_type, const char *target);
static inline void *tsac_check_nptr(void *p, uint32_t tag, uint32_t tags, const char *arr_type,
                                    const char *target) {
  if (TSAC_IS_PTR(p) && ((tags >> tag) & 1u) && (tag != TSAC_TAG_ARRAY || arr_type == NULL)) return p;
  return tsac_check_nptr_slow(p, tag, tags, arr_type, target);
}
TsValue tsac_check_instance(TsValue v, uint32_t tags, const char *arr_type, const TsClass *cls,
                            const char *target);
TsObject *tsac_check_obj(TsObject *o, const TsClass *cls, const char *target);

TsArray *tsac_arr_new(uint32_t len, size_t elem_size, bool has_pointers, const char *elem_type);
TsString *tsac_arr_join(TsArray *a, TsString *sep);
double tsac_arr_push_f64(TsArray *a, double v);
double tsac_arr_push_bool(TsArray *a, bool v);
double tsac_arr_push_ptr(TsArray *a, void *v);
double tsac_arr_push_val(TsArray *a, TsValue v);
double tsac_arr_push_nbool(TsArray *a, TsValue v);
double tsac_arr_push_nf64(TsArray *a, TsValue v);
bool tsac_arr_includes_f64(TsArray *a, double v);
bool tsac_arr_includes_str(TsArray *a, TsString *v);
int64_t tsac_arr_pop(TsArray *a);
TsArray *tsac_arr_concat(TsArray *a, TsArray *b);
TsArray *tsac_arr_slice(TsArray *a, double start, double end);
static inline int64_t tsac_arr_index(TsArray *a, double i) {
  if (!(i >= 0 && i < (double)a->len)) return -1;
  uint32_t k = (uint32_t)i;
  if ((double)k != i) return -1;
  return k;
}
uint32_t tsac_arr_checked_index(TsArray *a, double i);
TsArray *tsac_arr_fill_f64(TsArray *a, double v, double start, double end);
TsArray *tsac_arr_fill_bool(TsArray *a, bool v, double start, double end);
TsArray *tsac_arr_fill_ptr(TsArray *a, void *v, double start, double end);
TsArray *tsac_arr_fill_val(TsArray *a, TsValue v, double start, double end);
TsArray *tsac_arr_fill_nbool(TsArray *a, TsValue v, double start, double end);
TsArray *tsac_arr_fill_nf64(TsArray *a, TsValue v, double start, double end);
TsValue tsac_arr_get_slow(TsArray *a, double i);
static inline TsValue tsac_arr_get(TsArray *a, double i) {
  if (i >= 0 && i < (double)a->len && (double)(uint32_t)i == i) {
    return tsac_unhole(TSAC_ARR_DATA(a, TsValue)[(uint32_t)i]);
  }
  return tsac_arr_get_slow(a, i);
}
void tsac_arr_set_slow(TsArray *a, double i, TsValue v);
static inline void tsac_arr_set(TsArray *a, double i, TsValue v) {
  if (i >= 0 && i < (double)a->len && (double)(uint32_t)i == i) {
    TSAC_ARR_DATA(a, TsValue)[(uint32_t)i] = v;
    return;
  }
  tsac_arr_set_slow(a, i, v);
}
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
TsArray *tsac_arr_new_holes(double len, size_t elem_size, bool has_pointers, const char *elem_type);
void tsac_arr_set_length(TsArray *a, double len);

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

TsMap *tsac_map_new(bool string_keys);
TsMap *tsac_map_copy(TsMap *src);
TsValue tsac_map_get(TsMap *m, TsMapKey key);
TsMap *tsac_map_set(TsMap *m, TsMapKey key, TsValue value);
bool tsac_map_has(TsMap *m, TsMapKey key);
bool tsac_map_delete(TsMap *m, TsMapKey key);
double tsac_map_size(TsMap *m);
TsMapIter tsac_map_iter(TsMap *m);
TsMapEntry *tsac_map_next(TsMapIter *it);

// A handler that a try statement installs; the handlers form a chain from the innermost one. The thrown value
// is volatile because the function that installed the handler reads it after longjmp (C11 7.13.2.1).
typedef struct TsHandler {
  struct TsHandler *prev;
  jmp_buf buf;
  volatile TsValue value;
} TsHandler;

extern TsHandler *tsac_handler;

_Noreturn void tsac_throw_value(TsValue v);
_Noreturn void tsac_throw_error(TsString *message);
_Noreturn void tsac_throw_object(TsObject *o);
_Noreturn void tsac_unreachable(void);

void tsac_log_sep(void);
void tsac_log_num(double v);
void tsac_log_bool(bool v);
void tsac_log_str(TsString *s);
void tsac_log_val(TsValue v);
void tsac_log_end(void);

double tsac_sys_number_from_string(TsString *text);
TsString *tsac_sys_read_text_file(TsString *path);
bool tsac_sys_write_text_file(TsString *path, TsString *text);
TsArray *tsac_sys_args(void);
void tsac_sys_print_err(TsString *text);
void tsac_sys_write(TsString *text);
double tsac_sys_now_micros(void);
_Noreturn void tsac_sys_exit(double code);
TsString *tsac_sys_current_directory(void);

typedef struct TsCommandOutput {
  double code;
  TsString *out;
  TsString *err;
} TsCommandOutput;

TsCommandOutput tsac_sys_run_command(TsString *cmd, TsArray *args);

void tsac_main(void);

#endif
