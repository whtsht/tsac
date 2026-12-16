#include "internal.h"

TsArray *zelk_arr_new(uint32_t len, size_t elem_size, bool has_pointers, const char *elem_type) {
  TsArray *a = gc_alloc(sizeof(TsArray), true);
  a->len = len;
  a->cap = len;
  a->elem_size = (uint32_t)elem_size;
  a->has_pointers = has_pointers;
  a->tuple = false;
  a->elem_type = elem_type;
  a->props = NULL;
  a->data = len == 0 ? NULL : gc_alloc((size_t)len * elem_size, has_pointers);
  return a;
}

static void *arr_slot_for_push(TsArray *a) {
  if (a->len >= ZELK_ARR_MAX_LEN) throw("RangeError", "Invalid array length");
  if (a->len == a->cap) {
    uint64_t cap = (uint64_t)a->cap + a->cap / 2 + 16;
    if (cap > ZELK_ARR_MAX_LEN) cap = ZELK_ARR_MAX_LEN;
    void *data = gc_alloc((size_t)cap * a->elem_size, a->has_pointers);
    if (a->len > 0) memcpy(data, a->data, (size_t)a->len * a->elem_size);
    a->data = data;
    a->cap = (uint32_t)cap;
  }
  return (char *)a->data + (size_t)a->len * a->elem_size;
}

#define DEFINE_PUSH(NAME, T)                                                                                 \
  double zelk_arr_push_##NAME(TsArray *a, T v) {                                                             \
    *(T *)arr_slot_for_push(a) = v;                                                                          \
    return (double)++a->len;                                                                                 \
  }

DEFINE_PUSH(f64, double)
DEFINE_PUSH(bool, bool)
DEFINE_PUSH(ptr, void *)
DEFINE_PUSH(val, TsValue)

double zelk_arr_push_nbool(TsArray *a, TsValue v) {
  *(uint8_t *)arr_slot_for_push(a) = zelk_nbool_from_val(v);
  return (double)++a->len;
}

double zelk_arr_push_nf64(TsArray *a, TsValue v) {
  *(double *)arr_slot_for_push(a) = zelk_nf64_from_val(v);
  return (double)++a->len;
}

double zelk_arr_push_all(TsArray *a, TsArray *b) {
  uint32_t n = b->len;
  if ((uint64_t)a->len + n > ZELK_ARR_MAX_LEN) throw("RangeError", "Invalid array length");
  if (n == 0) return (double)a->len;
  if (a->len + n > a->cap) {
    void *data = gc_alloc((size_t)(a->len + n) * a->elem_size, a->has_pointers);
    if (a->len > 0) memcpy(data, a->data, (size_t)a->len * a->elem_size);
    a->data = data;
    a->cap = a->len + n;
  }
  memcpy((char *)a->data + (size_t)a->len * a->elem_size, b->data, (size_t)n * a->elem_size);
  a->len += n;
  return (double)a->len;
}

bool zelk_arr_includes_f64(TsArray *a, double v) {
  double *d = ZELK_ARR_DATA(a, double);
  for (uint32_t i = 0; i < a->len; i++) {
    if (d[i] == v || (isnan(d[i]) && isnan(v))) return true;
  }
  return false;
}

bool zelk_arr_includes_str(TsArray *a, TsString *v) {
  TsString **d = ZELK_ARR_DATA(a, TsString *);
  for (uint32_t i = 0; i < a->len; i++) {
    if (zelk_str_eq(d[i], v)) return true;
  }
  return false;
}

int64_t zelk_arr_pop(TsArray *a) {
  if (a->len == 0) return -1;
  a->len--;
  return (int64_t)a->len;
}

static TsArray *arr_copy(TsArray *a, uint32_t from, uint32_t len, uint32_t n, const char *elem_type) {
  TsArray *r = zelk_arr_new(n, a->elem_size, a->has_pointers, elem_type);
  if (len > 0) memcpy(r->data, (char *)a->data + (size_t)from * a->elem_size, (size_t)len * a->elem_size);
  return r;
}

TsArray *zelk_arr_concat(TsArray *a, TsArray *b, const char *elem_type) {
  if ((uint64_t)a->len + b->len > ZELK_ARR_MAX_LEN) throw("RangeError", "Invalid array length");
  TsArray *r = arr_copy(a, 0, a->len, a->len + b->len, elem_type);
  if (b->len > 0) {
    memcpy((char *)r->data + (size_t)a->len * a->elem_size, b->data, (size_t)b->len * a->elem_size);
  }
  return r;
}

TsArray *zelk_arr_slice(TsArray *a, double start, double end, const char *elem_type) {
  uint32_t from = relative_pos(start, a->len);
  uint32_t to = relative_pos(end, a->len);
  uint32_t len = from < to ? to - from : 0;
  return arr_copy(a, from, len, len, elem_type);
}

TsString *zelk_arr_join(TsArray *a, TsString *sep) {
  TsString **elems = ZELK_ARR_DATA(a, TsString *);
  if (a->len == 0) return &str_empty;
  if (a->len == 1) return elems[0];
  uint64_t len = (uint64_t)sep->len * (a->len - 1);
  for (uint32_t i = 0; i < a->len; i++) len += elems[i]->len;
  TsString *r = str_alloc(len);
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

uint32_t zelk_arr_checked_index(TsArray *a, double i) {
  int64_t k = zelk_arr_index(a, i);
  if (k < 0) internal_error("read of an element that does not exist");
  return (uint32_t)k;
}

typedef enum { HOLEY_VAL, HOLEY_PTR, HOLEY_NBOOL, HOLEY_NF64 } HoleyKind;

static HoleyKind holey_kind(TsArray *a) {
  if (a->elem_size == sizeof(TsValue)) return HOLEY_VAL;
  if (a->elem_size == 1) return HOLEY_NBOOL;
  return a->has_pointers ? HOLEY_PTR : HOLEY_NF64;
}

static TsValue load_val(TsArray *a, uint32_t k) {
  switch (holey_kind(a)) {
  case HOLEY_NBOOL:
    return zelk_nbool_to_val(ZELK_ARR_DATA(a, uint8_t)[k]);
  case HOLEY_NF64:
    return zelk_nf64_to_val(ZELK_ARR_DATA(a, double)[k]);
  default:
    return zelk_unhole(ZELK_ARR_DATA(a, TsValue)[k]);
  }
}

static void store_val(TsArray *a, uint32_t k, TsValue v) {
  switch (holey_kind(a)) {
  case HOLEY_NBOOL:
    ZELK_ARR_DATA(a, uint8_t)[k] = zelk_nbool_from_val(v);
    break;
  case HOLEY_NF64:
    ZELK_ARR_DATA(a, double)[k] = zelk_nf64_from_val(v);
    break;
  default:
    ZELK_ARR_DATA(a, TsValue)[k] = v;
  }
}

TsValue zelk_arr_get_slow(TsArray *a, double i) {
  int64_t k = zelk_arr_index(a, i);
  if (k >= 0) return load_val(a, (uint32_t)k);
  if (a->props == NULL) return ZELK_UNDEFINED;
  return zelk_map_get(a->props, (TsMapKey){.num = i});
}

void *zelk_arr_get_ptr_slow(TsArray *a, double i) {
  int64_t k = zelk_arr_index(a, i);
  if (k >= 0) return zelk_unhole_ptr(ZELK_ARR_DATA(a, void *)[k]);
  if (a->props == NULL) return NULL;
  return zelk_unbox_nptr(zelk_map_get(a->props, (TsMapKey){.num = i}));
}

static _Noreturn void unsupported_length(void) {
  out_flush();
  fprintf(stderr, "zelk: unsupported: an array length above %u\n", ZELK_ARR_MAX_LEN);
  exit(1);
}

static void store_holes(TsArray *a, uint32_t from, uint32_t to) {
  switch (holey_kind(a)) {
  case HOLEY_VAL:
    for (uint32_t k = from; k < to; k++) ZELK_ARR_DATA(a, TsValue)[k] = ZELK_HOLE;
    break;
  case HOLEY_PTR:
    for (uint32_t k = from; k < to; k++) ZELK_ARR_DATA(a, void *)[k] = ZELK_HOLE_PTR;
    break;
  case HOLEY_NBOOL:
    memset(ZELK_ARR_DATA(a, uint8_t) + from, ZELK_NBOOL_HOLE, to - from);
    break;
  case HOLEY_NF64: {
    uint64_t hole = ZELK_NF64_HOLE_BITS;
    for (uint32_t k = from; k < to; k++) memcpy(ZELK_ARR_DATA(a, double) + k, &hole, sizeof hole);
    break;
  }
  }
}

// Replaces the holes of a, a new array, with undefined. A spread and the rest of an array pattern read the
// elements with the array iterator, which reads a hole as undefined (ECMA-262 %ArrayIteratorPrototype%.next);
// V8 copies a holey array for a spread the same way, with CloneFastJSArrayFillingHoles.
TsArray *zelk_arr_fill_holes(TsArray *a) {
  switch (holey_kind(a)) {
  case HOLEY_VAL: {
    TsValue *d = ZELK_ARR_DATA(a, TsValue);
    for (uint32_t k = 0; k < a->len; k++) d[k] = zelk_unhole(d[k]);
    break;
  }
  case HOLEY_PTR: {
    void **d = ZELK_ARR_DATA(a, void *);
    for (uint32_t k = 0; k < a->len; k++) d[k] = zelk_unhole_ptr(d[k]);
    break;
  }
  case HOLEY_NBOOL: {
    uint8_t *d = ZELK_ARR_DATA(a, uint8_t);
    for (uint32_t k = 0; k < a->len; k++) {
      if (d[k] == ZELK_NBOOL_HOLE) d[k] = ZELK_NBOOL_UNDEFINED;
    }
    break;
  }
  case HOLEY_NF64: {
    double *d = ZELK_ARR_DATA(a, double);
    uint64_t undefined = ZELK_NF64_UNDEFINED_BITS;
    for (uint32_t k = 0; k < a->len; k++) {
      if (zelk_nf64_is_hole(d[k])) memcpy(d + k, &undefined, sizeof undefined);
    }
    break;
  }
  }
  return a;
}

static void grow_with_holes(TsArray *a, uint64_t len) {
  if (len > ZELK_ARR_MAX_LEN) unsupported_length();
  if (len > a->cap) {
    void *data = gc_alloc((size_t)len * a->elem_size, a->has_pointers);
    if (a->len > 0) memcpy(data, a->data, (size_t)a->len * a->elem_size);
    a->data = data;
    a->cap = (uint32_t)len;
  }
  store_holes(a, a->len, (uint32_t)len);
  a->len = (uint32_t)len;
}

void zelk_arr_set_slow(TsArray *a, double i, TsValue v) {
  if (i >= 0 && i < 4294967295.0 && (double)(uint32_t)i == i) {
    uint32_t k = (uint32_t)i;
    if (k >= a->len) grow_with_holes(a, (uint64_t)k + 1);
    store_val(a, k, v);
    return;
  }
  if (a->props == NULL) a->props = zelk_map_new(false);
  a->props = zelk_map_set(a->props, (TsMapKey){.num = i}, v);
}

void zelk_arr_set_ptr_slow(TsArray *a, double i, void *p, uint32_t tag) {
  if (i >= 0 && i < 4294967295.0 && (double)(uint32_t)i == i) {
    uint32_t k = (uint32_t)i;
    if (k >= a->len) grow_with_holes(a, (uint64_t)k + 1);
    ZELK_ARR_DATA(a, void *)[k] = p;
    return;
  }
  if (a->props == NULL) a->props = zelk_map_new(false);
  a->props = zelk_map_set(a->props, (TsMapKey){.num = i}, zelk_box_nptr(p, tag));
}

uint8_t zelk_arr_get_nbool_slow(TsArray *a, double i) { return zelk_nbool_from_val(zelk_arr_get_slow(a, i)); }

void zelk_arr_set_nbool_slow(TsArray *a, double i, uint8_t b) {
  zelk_arr_set_slow(a, i, zelk_nbool_to_val(b));
}

double zelk_arr_get_nf64_slow(TsArray *a, double i) { return zelk_nf64_from_val(zelk_arr_get_slow(a, i)); }

void zelk_arr_set_nf64_slow(TsArray *a, double i, double d) { zelk_arr_set_slow(a, i, zelk_nf64_to_val(d)); }

static uint32_t valid_length(double len) {
  if (!(len >= 0 && len < 4294967296.0 && (double)(uint32_t)len == len)) {
    throw("RangeError", "Invalid array length");
  }
  return (uint32_t)len;
}

TsArray *zelk_arr_new_holes(double len, size_t elem_size, bool has_pointers, const char *elem_type) {
  uint32_t n = valid_length(len);
  TsArray *a = zelk_arr_new(0, elem_size, has_pointers, elem_type);
  grow_with_holes(a, n);
  return a;
}

void zelk_arr_set_length(TsArray *a, double len) {
  uint32_t n = valid_length(len);
  if (n >= a->len) {
    grow_with_holes(a, n);
    return;
  }
  store_holes(a, n, a->len);
  a->len = n;
}

#define DEFINE_FILL(NAME, T)                                                                                 \
  TsArray *zelk_arr_fill_##NAME(TsArray *a, T v, double start, double end) {                                 \
    uint32_t from = relative_pos(start, a->len);                                                             \
    uint32_t to = relative_pos(end, a->len);                                                                 \
    T *d = ZELK_ARR_DATA(a, T);                                                                              \
    for (uint32_t k = from; k < to; k++) d[k] = v;                                                           \
    return a;                                                                                                \
  }

DEFINE_FILL(f64, double)
DEFINE_FILL(bool, bool)
DEFINE_FILL(ptr, void *)
DEFINE_FILL(val, TsValue)

TsArray *zelk_arr_fill_nbool(TsArray *a, TsValue v, double start, double end) {
  uint32_t from = relative_pos(start, a->len);
  uint32_t to = relative_pos(end, a->len);
  if (from < to) memset(ZELK_ARR_DATA(a, uint8_t) + from, zelk_nbool_from_val(v), to - from);
  return a;
}

TsArray *zelk_arr_fill_nf64(TsArray *a, TsValue v, double start, double end) {
  return zelk_arr_fill_f64(a, zelk_nf64_from_val(v), start, end);
}
