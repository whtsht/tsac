// tsac runtime: arrays
#include "internal.h"

TsArray *tsac_arr_new(uint32_t len, size_t elem_size, bool has_pointers, const char *elem_type) {
  TsArray *a = tsac_gc_alloc(sizeof(TsArray), true);
  a->len = len;
  a->cap = len;
  a->elem_size = (uint32_t)elem_size;
  a->has_pointers = has_pointers;
  a->elem_type = elem_type;
  a->props = NULL;
  a->data = len == 0 ? NULL : tsac_gc_alloc((size_t)len * elem_size, has_pointers);
  return a;
}

static void *arr_slot_for_push(TsArray *a) {
  if (a->len >= TSAC_ARR_MAX_LEN) tsac_throw("RangeError", "Invalid array length");
  if (a->len == a->cap) {
    // Same growth policy as V8: new capacity = old + old / 2 + 16
    uint64_t cap = (uint64_t)a->cap + a->cap / 2 + 16;
    if (cap > TSAC_ARR_MAX_LEN) cap = TSAC_ARR_MAX_LEN;
    void *data = tsac_gc_alloc((size_t)cap * a->elem_size, a->has_pointers);
    if (a->len > 0) memcpy(data, a->data, (size_t)a->len * a->elem_size);
    a->data = data;
    a->cap = (uint32_t)cap;
  }
  return (char *)a->data + (size_t)a->len * a->elem_size;
}

#define DEFINE_PUSH(NAME, T)                                                                                 \
  double tsac_arr_push_##NAME(TsArray *a, T v) {                                                             \
    *(T *)arr_slot_for_push(a) = v;                                                                          \
    return (double)++a->len;                                                                                 \
  }

DEFINE_PUSH(f64, double)
DEFINE_PUSH(bool, bool)
DEFINE_PUSH(ptr, void *)
DEFINE_PUSH(val, TsValue)

double tsac_arr_push_nbool(TsArray *a, TsValue v) {
  *(uint8_t *)arr_slot_for_push(a) = tsac_nbool_from_val(v);
  return (double)++a->len;
}

double tsac_arr_push_nf64(TsArray *a, TsValue v) {
  *(double *)arr_slot_for_push(a) = tsac_nf64_from_val(v);
  return (double)++a->len;
}

bool tsac_arr_includes_f64(TsArray *a, double v) {
  double *d = TSAC_ARR_DATA(a, double);
  for (uint32_t i = 0; i < a->len; i++) {
    if (d[i] == v || (isnan(d[i]) && isnan(v))) return true;
  }
  return false;
}

bool tsac_arr_includes_str(TsArray *a, TsString *v) {
  TsString **d = TSAC_ARR_DATA(a, TsString *);
  for (uint32_t i = 0; i < a->len; i++) {
    if (tsac_str_eq(d[i], v)) return true;
  }
  return false;
}

int64_t tsac_arr_pop(TsArray *a) {
  if (a->len == 0) return -1;
  a->len--;
  return (int64_t)a->len;
}

// A new array of n elements with the element type of a. Its first len elements are a[from], ...,
// a[from + len - 1]; the caller stores the others.
static TsArray *arr_copy(TsArray *a, uint32_t from, uint32_t len, uint32_t n) {
  TsArray *r = tsac_arr_new(n, a->elem_size, a->has_pointers, a->elem_type);
  if (len > 0) memcpy(r->data, (char *)a->data + (size_t)from * a->elem_size, (size_t)len * a->elem_size);
  return r;
}

TsArray *tsac_arr_concat(TsArray *a, TsArray *b) {
  if ((uint64_t)a->len + b->len > TSAC_ARR_MAX_LEN) tsac_throw("RangeError", "Invalid array length");
  TsArray *r = arr_copy(a, 0, a->len, a->len + b->len);
  if (b->len > 0) {
    memcpy((char *)r->data + (size_t)a->len * a->elem_size, b->data, (size_t)b->len * a->elem_size);
  }
  return r;
}

TsArray *tsac_arr_slice(TsArray *a, double start, double end) {
  uint32_t from = tsac_relative_pos(start, a->len);
  uint32_t to = tsac_relative_pos(end, a->len);
  uint32_t len = from < to ? to - from : 0;
  return arr_copy(a, from, len, len);
}

TsString *tsac_arr_join(TsArray *a, TsString *sep) {
  TsString **elems = TSAC_ARR_DATA(a, TsString *);
  if (a->len == 0) return &tsac_str_empty;
  if (a->len == 1) return elems[0];
  uint64_t len = (uint64_t)sep->len * (a->len - 1);
  for (uint32_t i = 0; i < a->len; i++) len += elems[i]->len;
  TsString *r = tsac_str_alloc(len);
  uint16_t *p = r->data;
  for (uint32_t i = 0; i < a->len; i++) {
    if (i > 0) {
      memcpy(p, sep->data, (size_t)sep->len * sizeof(uint16_t));
      p += sep->len;
    }
    memcpy(p, elems[i]->data, (size_t)elems[i]->len * sizeof(uint16_t));
    p += elems[i]->len;
  }
  return r;
}

uint32_t tsac_arr_checked_index(TsArray *a, double i) {
  int64_t k = tsac_arr_index(a, i);
  if (k < 0) tsac_internal_error("read of an element that does not exist");
  return (uint32_t)k;
}

// The kinds of elements of arrays that can have holes, which are the arrays whose element types include
// undefined. Both nullable pointers and doubles have 8 bytes, and only pointers are scanned by the
// garbage collector.
typedef enum { HOLEY_VAL, HOLEY_PTR, HOLEY_NBOOL, HOLEY_NF64 } HoleyKind;

static HoleyKind holey_kind(TsArray *a) {
  if (a->elem_size == sizeof(TsValue)) return HOLEY_VAL;
  if (a->elem_size == 1) return HOLEY_NBOOL;
  return a->has_pointers ? HOLEY_PTR : HOLEY_NF64;
}

// The element at k of an array of TsValue, of `boolean | undefined` or of `number | undefined`, with a
// hole as undefined
static TsValue load_val(TsArray *a, uint32_t k) {
  switch (holey_kind(a)) {
  case HOLEY_NBOOL:
    return tsac_nbool_to_val(TSAC_ARR_DATA(a, uint8_t)[k]);
  case HOLEY_NF64:
    return tsac_nf64_to_val(TSAC_ARR_DATA(a, double)[k]);
  default:
    return tsac_unhole(TSAC_ARR_DATA(a, TsValue)[k]);
  }
}

static void store_val(TsArray *a, uint32_t k, TsValue v) {
  switch (holey_kind(a)) {
  case HOLEY_NBOOL:
    TSAC_ARR_DATA(a, uint8_t)[k] = tsac_nbool_from_val(v);
    break;
  case HOLEY_NF64:
    TSAC_ARR_DATA(a, double)[k] = tsac_nf64_from_val(v);
    break;
  default:
    TSAC_ARR_DATA(a, TsValue)[k] = v;
  }
}

TsValue tsac_arr_get_slow(TsArray *a, double i) {
  int64_t k = tsac_arr_index(a, i);
  if (k >= 0) return load_val(a, (uint32_t)k);
  // props holds no array index, so looking up an index past the end gives undefined
  if (a->props == NULL) return TSAC_UNDEFINED;
  return tsac_map_get(a->props, (TsMapKey){.num = i});
}

void *tsac_arr_get_ptr_slow(TsArray *a, double i) {
  int64_t k = tsac_arr_index(a, i);
  if (k >= 0) return tsac_unhole_ptr(TSAC_ARR_DATA(a, void *)[k]);
  if (a->props == NULL) return NULL;
  return tsac_unbox_nptr(tsac_map_get(a->props, (TsMapKey){.num = i}));
}

// Lengths above TSAC_ARR_MAX_LEN are valid in JavaScript (V8 then stores the array as a dictionary);
// tsac does not support them.
static _Noreturn void unsupported_length(void) {
  tsac_out_flush();
  fprintf(stderr, "tsac: unsupported: an array length above %u\n", TSAC_ARR_MAX_LEN);
  exit(1);
}

// Stores holes at the positions from up to to
static void store_holes(TsArray *a, uint32_t from, uint32_t to) {
  switch (holey_kind(a)) {
  case HOLEY_VAL:
    for (uint32_t k = from; k < to; k++) TSAC_ARR_DATA(a, TsValue)[k] = TSAC_HOLE;
    break;
  case HOLEY_PTR:
    for (uint32_t k = from; k < to; k++) TSAC_ARR_DATA(a, void *)[k] = TSAC_HOLE_PTR;
    break;
  case HOLEY_NBOOL:
    memset(TSAC_ARR_DATA(a, uint8_t) + from, TSAC_NBOOL_HOLE, to - from);
    break;
  case HOLEY_NF64: {
    uint64_t hole = TSAC_NF64_HOLE_BITS;
    for (uint32_t k = from; k < to; k++) memcpy(TSAC_ARR_DATA(a, double) + k, &hole, sizeof hole);
    break;
  }
  }
}

// Gives a length len >= a->len, storing holes in the new positions
static void grow_with_holes(TsArray *a, uint64_t len) {
  if (len > TSAC_ARR_MAX_LEN) unsupported_length();
  if (len > a->cap) {
    void *data = tsac_gc_alloc((size_t)len * a->elem_size, a->has_pointers);
    if (a->len > 0) memcpy(data, a->data, (size_t)a->len * a->elem_size);
    a->data = data;
    a->cap = (uint32_t)len;
  }
  store_holes(a, a->len, (uint32_t)len);
  a->len = (uint32_t)len;
}

void tsac_arr_set_slow(TsArray *a, double i, TsValue v) {
  // -0 names index 0. The comparisons are false for NaN.
  if (i >= 0 && i < 4294967295.0 && (double)(uint32_t)i == i) {
    uint32_t k = (uint32_t)i;
    if (k >= a->len) grow_with_holes(a, (uint64_t)k + 1);
    store_val(a, k, v);
    return;
  }
  if (a->props == NULL) a->props = tsac_map_new(false);
  a->props = tsac_map_set(a->props, (TsMapKey){.num = i}, v);
}

void tsac_arr_set_ptr_slow(TsArray *a, double i, void *p, uint32_t tag) {
  if (i >= 0 && i < 4294967295.0 && (double)(uint32_t)i == i) {
    uint32_t k = (uint32_t)i;
    if (k >= a->len) grow_with_holes(a, (uint64_t)k + 1);
    TSAC_ARR_DATA(a, void *)[k] = p;
    return;
  }
  if (a->props == NULL) a->props = tsac_map_new(false);
  a->props = tsac_map_set(a->props, (TsMapKey){.num = i}, tsac_box_nptr(p, tag));
}

uint8_t tsac_arr_get_nbool_slow(TsArray *a, double i) { return tsac_nbool_from_val(tsac_arr_get_slow(a, i)); }

void tsac_arr_set_nbool_slow(TsArray *a, double i, uint8_t b) {
  tsac_arr_set_slow(a, i, tsac_nbool_to_val(b));
}

double tsac_arr_get_nf64_slow(TsArray *a, double i) { return tsac_nf64_from_val(tsac_arr_get_slow(a, i)); }

void tsac_arr_set_nf64_slow(TsArray *a, double i, double d) { tsac_arr_set_slow(a, i, tsac_nf64_to_val(d)); }

static uint32_t valid_length(double len) {
  if (!(len >= 0 && len < 4294967296.0 && (double)(uint32_t)len == len)) {
    tsac_throw("RangeError", "Invalid array length");
  }
  return (uint32_t)len;
}

TsArray *tsac_arr_new_holes(double len, size_t elem_size, bool has_pointers, const char *elem_type) {
  uint32_t n = valid_length(len);
  TsArray *a = tsac_arr_new(0, elem_size, has_pointers, elem_type);
  grow_with_holes(a, n);
  return a;
}

void tsac_arr_set_length(TsArray *a, double len) {
  uint32_t n = valid_length(len);
  if (n >= a->len) {
    grow_with_holes(a, n);
    return;
  }
  // The removed elements are overwritten so that the garbage collector does not keep their values
  store_holes(a, n, a->len);
  a->len = n;
}

#define DEFINE_FILL(NAME, T)                                                                                 \
  TsArray *tsac_arr_fill_##NAME(TsArray *a, T v, double start, double end) {                                 \
    uint32_t from = tsac_relative_pos(start, a->len);                                                        \
    uint32_t to = tsac_relative_pos(end, a->len);                                                            \
    T *d = TSAC_ARR_DATA(a, T);                                                                              \
    for (uint32_t k = from; k < to; k++) d[k] = v;                                                           \
    return a;                                                                                                \
  }

DEFINE_FILL(f64, double)
DEFINE_FILL(bool, bool)
DEFINE_FILL(ptr, void *)
DEFINE_FILL(val, TsValue)

TsArray *tsac_arr_fill_nbool(TsArray *a, TsValue v, double start, double end) {
  uint32_t from = tsac_relative_pos(start, a->len);
  uint32_t to = tsac_relative_pos(end, a->len);
  if (from < to) memset(TSAC_ARR_DATA(a, uint8_t) + from, tsac_nbool_from_val(v), to - from);
  return a;
}

TsArray *tsac_arr_fill_nf64(TsArray *a, TsValue v, double start, double end) {
  return tsac_arr_fill_f64(a, tsac_nf64_from_val(v), start, end);
}
