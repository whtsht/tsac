// tsac runtime: arrays
#include "internal.h"

TsArray *tsac_arr_new(uint32_t len, size_t elem_size, bool has_pointers, const char *elem_type) {
  TsArray *a = tsac_gc_alloc(sizeof(TsArray), true);
  a->len = len;
  a->cap = len;
  a->elem_size = (uint32_t)elem_size;
  a->has_pointers = has_pointers;
  a->elem_type = elem_type;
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

double tsac_arr_push_f64(TsArray *a, double v) {
  *(double *)arr_slot_for_push(a) = v;
  return (double)++a->len;
}

double tsac_arr_push_bool(TsArray *a, bool v) {
  *(bool *)arr_slot_for_push(a) = v;
  return (double)++a->len;
}

double tsac_arr_push_ptr(TsArray *a, void *v) {
  *(void **)arr_slot_for_push(a) = v;
  return (double)++a->len;
}

double tsac_arr_push_val(TsArray *a, TsValue v) {
  *(TsValue *)arr_slot_for_push(a) = v;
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

int64_t tsac_arr_index(TsArray *a, double i) {
  // The comparisons are false for NaN
  if (!(i >= 0 && i < (double)a->len)) return -1;
  uint32_t k = (uint32_t)i;
  if ((double)k != i) return -1;
  return k;
}

uint32_t tsac_arr_checked_index(TsArray *a, double i) {
  int64_t k = tsac_arr_index(a, i);
  if (k < 0) tsac_internal_error("read of an element that does not exist");
  return (uint32_t)k;
}
