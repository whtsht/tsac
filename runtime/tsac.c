// tsac runtime.
// Declares pipe2, which creates pipes that are closed on exec
#define _GNU_SOURCE
#include "tsac.h"

#include <errno.h>
#include <fcntl.h>
#include <gc.h>
#include <poll.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/resource.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>

// ---- Output buffer for stdout ----

static char *out_buf;
static size_t out_len;
static size_t out_cap;

static void out_flush(void) {
  size_t off = 0;
  while (off < out_len) {
    ssize_t n = write(1, out_buf + off, out_len - off);
    if (n <= 0) break;
    off += (size_t)n;
  }
  out_len = 0;
}

static void out_bytes(const char *s, size_t n) {
  if (out_len + n > out_cap) {
    size_t cap = out_cap == 0 ? 65536 : out_cap;
    while (out_len + n > cap) cap *= 2;
    out_buf = realloc(out_buf, cap);
    if (out_buf == NULL) abort();
    out_cap = cap;
  }
  memcpy(out_buf + out_len, s, n);
  out_len += n;
  if (out_len >= 65536) out_flush();
}

// ---- Number formatting ----

// Number::toString for finite, positive, non-zero v. Finds the shortest decimal digit string
// that converts back to v, then lays it out according to the specification.
static int format_positive(double v, char *buf) {
  char tmp[40];
  char digits[24];
  int k = 0;
  int exp10 = 0;
  for (int prec = 1; prec <= 17; prec++) {
    snprintf(tmp, sizeof tmp, "%.*e", prec - 1, v);
    if (strtod(tmp, NULL) == v || prec == 17) {
      // tmp has the form d[.ddd]e[+-]xx
      char *e = strchr(tmp, 'e');
      k = 0;
      for (char *p = tmp; p < e; p++) {
        if (*p != '.') digits[k++] = *p;
      }
      exp10 = atoi(e + 1);
      break;
    }
  }
  while (k > 1 && digits[k - 1] == '0') k--;
  digits[k] = '\0';
  int n = exp10 + 1; // position of the decimal point relative to the digits
  int len = 0;
  if (k <= n && n <= 21) {
    memcpy(buf, digits, (size_t)k);
    len = k;
    for (int i = 0; i < n - k; i++) buf[len++] = '0';
  } else if (0 < n && n <= 21) {
    memcpy(buf, digits, (size_t)n);
    len = n;
    buf[len++] = '.';
    memcpy(buf + len, digits + n, (size_t)(k - n));
    len += k - n;
  } else if (-6 < n && n <= 0) {
    buf[len++] = '0';
    buf[len++] = '.';
    for (int i = 0; i < -n; i++) buf[len++] = '0';
    memcpy(buf + len, digits, (size_t)k);
    len += k;
  } else {
    int e = n - 1;
    buf[len++] = digits[0];
    if (k > 1) {
      buf[len++] = '.';
      memcpy(buf + len, digits + 1, (size_t)(k - 1));
      len += k - 1;
    }
    len += snprintf(buf + len, 16, "e%c%d", e < 0 ? '-' : '+', e < 0 ? -e : e);
  }
  buf[len] = '\0';
  return len;
}

int tsac_format_number(double v, char *buf) {
  if (isnan(v)) return (int)(strcpy(buf, "NaN"), 3);
  if (v == 0) return (int)(strcpy(buf, "0"), 1);
  if (isinf(v)) {
    if (v > 0) return (int)(strcpy(buf, "Infinity"), 8);
    return (int)(strcpy(buf, "-Infinity"), 9);
  }
  if (v < 0) {
    buf[0] = '-';
    return 1 + format_positive(-v, buf + 1);
  }
  return format_positive(v, buf);
}

// ---- Strings ----

static TsString *str_alloc(uint64_t len) {
  if (len > TSAC_STR_MAX_LEN) tsac_throw("RangeError", "Invalid string length");
  // The data contains no pointers, so the collector does not scan it
  TsString *s = GC_MALLOC_ATOMIC(sizeof(TsString) + (size_t)len * sizeof(uint16_t));
  if (s == NULL) {
    fputs("tsac: out of memory\n", stderr);
    abort();
  }
  s->len = (uint32_t)len;
  return s;
}

TsString *tsac_str_concat(TsString *a, TsString *b) {
  // Strings are immutable and have no identity, so an operand can be returned as is
  if (a->len == 0) return b;
  if (b->len == 0) return a;
  TsString *s = str_alloc((uint64_t)a->len + b->len);
  memcpy(s->data, a->data, a->len * sizeof(uint16_t));
  memcpy(s->data + a->len, b->data, b->len * sizeof(uint16_t));
  return s;
}

TsString *tsac_str_from_num(double v) {
  char buf[32];
  int n = tsac_format_number(v, buf);
  TsString *s = str_alloc((uint64_t)n);
  for (int i = 0; i < n; i++) s->data[i] = (uint16_t)(unsigned char)buf[i];
  return s;
}

static TsString str_true = {4, {'t', 'r', 'u', 'e'}};
static TsString str_false = {5, {'f', 'a', 'l', 's', 'e'}};

TsString *tsac_str_from_bool(bool v) { return v ? &str_true : &str_false; }

bool tsac_str_eq(TsString *a, TsString *b) {
  if (a == b) return true;
  if (a->len != b->len) return false;
  return memcmp(a->data, b->data, a->len * sizeof(uint16_t)) == 0;
}

int tsac_str_compare(TsString *a, TsString *b) {
  uint32_t n = a->len < b->len ? a->len : b->len;
  for (uint32_t i = 0; i < n; i++) {
    if (a->data[i] != b->data[i]) return a->data[i] < b->data[i] ? -1 : 1;
  }
  if (a->len == b->len) return 0;
  return a->len < b->len ? -1 : 1;
}

double tsac_str_char_code_at(TsString *s, double pos) {
  // ToIntegerOrInfinity: NaN becomes 0, other values are truncated toward zero
  double p = isnan(pos) ? 0 : trunc(pos);
  if (p < 0 || p >= (double)s->len) return NAN;
  return (double)s->data[(size_t)p];
}

// ---- Arrays ----

// Reached only if the checker let an operation on an unsupported value through
static TsString str_empty = {0, {0}};

// ToIntegerOrInfinity of a position, clamped to [0, len]
static uint32_t clamp_pos(double pos, uint32_t len) {
  double p = isnan(pos) ? 0 : trunc(pos);
  if (p < 0) return 0;
  return p > (double)len ? len : (uint32_t)p;
}

// Position given relative to the end when negative (the start and end of slice), clamped to [0, len]
static uint32_t relative_pos(double pos, uint32_t len) {
  double p = isnan(pos) ? 0 : trunc(pos);
  if (p < 0) p += (double)len;
  if (p < 0) return 0;
  return p > (double)len ? len : (uint32_t)p;
}

static TsString *substring(TsString *s, uint32_t from, uint32_t to) {
  if (from >= to) return &str_empty;
  if (from == 0 && to == s->len) return s;
  TsString *r = str_alloc(to - from);
  memcpy(r->data, s->data + from, (size_t)(to - from) * sizeof(uint16_t));
  return r;
}

TsString *tsac_str_char_at(TsString *s, double pos) {
  double p = isnan(pos) ? 0 : trunc(pos);
  if (p < 0 || p >= (double)s->len) return &str_empty;
  return substring(s, (uint32_t)p, (uint32_t)p + 1);
}

TsString *tsac_str_slice(TsString *s, double start, double end) {
  return substring(s, relative_pos(start, s->len), relative_pos(end, s->len));
}

// StringIndexOf: the first position at or after from where search occurs, or -1
static int64_t index_of(TsString *s, TsString *search, uint32_t from) {
  for (uint64_t i = from; i + search->len <= s->len; i++) {
    if (memcmp(s->data + i, search->data, (size_t)search->len * sizeof(uint16_t)) == 0) return (int64_t)i;
  }
  return -1;
}

bool tsac_str_starts_with(TsString *s, TsString *search, double pos) {
  uint32_t start = clamp_pos(pos, s->len);
  if ((uint64_t)start + search->len > s->len) return false;
  return memcmp(s->data + start, search->data, (size_t)search->len * sizeof(uint16_t)) == 0;
}

bool tsac_str_includes(TsString *s, TsString *search, double pos) {
  return index_of(s, search, clamp_pos(pos, s->len)) >= 0;
}

double tsac_str_index_of(TsString *s, TsString *search, double pos) {
  return (double)index_of(s, search, clamp_pos(pos, s->len));
}

TsString *tsac_str_repeat(TsString *s, double count) {
  double n = isnan(count) ? 0 : trunc(count);
  if (n < 0 || n == INFINITY) {
    // V8's message shows the count as given, before ToIntegerOrInfinity
    char num[32];
    char msg[64];
    num[tsac_format_number(count, num)] = '\0';
    snprintf(msg, sizeof msg, "Invalid count value: %s", num);
    tsac_throw("RangeError", msg);
  }
  if (n == 0 || s->len == 0) return &str_empty;
  if (n * (double)s->len > (double)TSAC_STR_MAX_LEN) tsac_throw("RangeError", "Invalid string length");
  uint32_t times = (uint32_t)n;
  TsString *r = str_alloc((uint64_t)times * s->len);
  for (uint32_t i = 0; i < times; i++) {
    memcpy(r->data + (size_t)i * s->len, s->data, (size_t)s->len * sizeof(uint16_t));
  }
  return r;
}

TsString *tsac_str_from_char_code(double code) {
  // ToUint16: NaN and infinities become 0; other values are truncated and taken modulo 2^16
  double m = isfinite(code) ? fmod(trunc(code), 65536.0) : 0;
  if (m < 0) m += 65536.0;
  TsString *r = str_alloc(1);
  r->data[0] = (uint16_t)m;
  return r;
}

static _Noreturn void internal_error(const char *what) {
  out_flush();
  fprintf(stderr, "tsac: internal error: %s\n", what);
  abort();
}

_Noreturn void tsac_unreachable(void) { internal_error("no case of an exhaustive switch matched"); }

static void *gc_alloc(size_t size, bool has_pointers) {
  void *p = has_pointers ? GC_MALLOC(size) : GC_MALLOC_ATOMIC(size);
  if (p == NULL) {
    fputs("tsac: out of memory\n", stderr);
    abort();
  }
  return p;
}

TsArray *tsac_arr_new(uint32_t len, size_t elem_size, bool has_pointers, const char *elem_type) {
  TsArray *a = gc_alloc(sizeof(TsArray), true);
  a->len = len;
  a->cap = len;
  a->elem_size = (uint32_t)elem_size;
  a->has_pointers = has_pointers;
  a->elem_type = elem_type;
  a->data = len == 0 ? NULL : gc_alloc((size_t)len * elem_size, has_pointers);
  return a;
}

static void *arr_slot_for_push(TsArray *a) {
  if (a->len >= TSAC_ARR_MAX_LEN) tsac_throw("RangeError", "Invalid array length");
  if (a->len == a->cap) {
    // Same growth policy as V8: new capacity = old + old / 2 + 16
    uint64_t cap = (uint64_t)a->cap + a->cap / 2 + 16;
    if (cap > TSAC_ARR_MAX_LEN) cap = TSAC_ARR_MAX_LEN;
    void *data = gc_alloc((size_t)cap * a->elem_size, a->has_pointers);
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
  uint32_t from = relative_pos(start, a->len);
  uint32_t to = relative_pos(end, a->len);
  uint32_t len = from < to ? to - from : 0;
  return arr_copy(a, from, len, len);
}

TsString *tsac_arr_join(TsArray *a, TsString *sep) {
  TsString **elems = TSAC_ARR_DATA(a, TsString *);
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

int64_t tsac_arr_index(TsArray *a, double i) {
  // The comparisons are false for NaN
  if (!(i >= 0 && i < (double)a->len)) return -1;
  uint32_t k = (uint32_t)i;
  if ((double)k != i) return -1;
  return k;
}

uint32_t tsac_arr_checked_index(TsArray *a, double i) {
  int64_t k = tsac_arr_index(a, i);
  if (k < 0) internal_error("read of an element that does not exist");
  return (uint32_t)k;
}

// ---- Objects ----

TsObject *tsac_obj_new(size_t size, const TsShape *shape, bool has_pointers) {
  TsObject *o = gc_alloc(size, has_pointers);
  o->shape = shape;
  return o;
}

uint32_t tsac_shape_offset(const TsShape *shape, uint32_t name) {
  for (uint32_t i = 0; i < shape->count; i++) {
    if (shape->fields[i].name == name) return shape->fields[i].offset;
  }
  internal_error("an object does not have a property of its static type");
}

// ---- Maps ----

// Value tag of a deleted entry
#define TAG_DELETED 255u

// V8's OrderedHashTable::kInitialCapacity
#define MAP_INITIAL_CAPACITY 4u

struct TsMapTable {
  // A power of two, at least 2
  uint32_t capacity;
  // Number of entries appended (live and deleted), and number of deleted entries
  uint32_t used;
  uint32_t deleted;
  // capacity / 2 buckets (V8's load factor), each holding the first entry of its chain or -1, followed
  // by the next entry in the chain of each entry
  int32_t *links;
  // The table that replaced this one; the entries of a replaced table do not change any more
  TsMapTable *next;
  TsMapEntry entries[];
};

static uint32_t bucket_count(const TsMapTable *t) { return t->capacity / 2; }

static TsMapTable *map_table_new(uint32_t capacity) {
  TsMapTable *t = gc_alloc(sizeof(TsMapTable) + (size_t)capacity * sizeof(TsMapEntry), true);
  t->capacity = capacity;
  t->used = 0;
  t->deleted = 0;
  t->next = NULL;
  uint32_t buckets = bucket_count(t);
  t->links = gc_alloc((size_t)(buckets + capacity) * sizeof(int32_t), false);
  for (uint32_t i = 0; i < buckets; i++) t->links[i] = -1;
  return t;
}

static uint32_t mix64(uint64_t x) {
  x ^= x >> 33;
  x *= 0xff51afd7ed558ccdull;
  x ^= x >> 33;
  x *= 0xc4ceb9fe1a85ec53ull;
  x ^= x >> 33;
  return (uint32_t)x;
}

// Equal keys under SameValueZero have equal hashes
static uint32_t key_hash(const TsMap *m, TsMapKey k) {
  if (m->string_keys) {
    uint32_t h = 2166136261u;
    for (uint32_t i = 0; i < k.str->len; i++) {
      h ^= k.str->data[i];
      h *= 16777619u;
    }
    return h;
  }
  if (isnan(k.num)) return 0;
  double v = k.num == 0 ? 0.0 : k.num;
  uint64_t bits;
  memcpy(&bits, &v, sizeof bits);
  return mix64(bits);
}

static bool key_eq(const TsMap *m, TsMapKey a, TsMapKey b) {
  if (m->string_keys) return tsac_str_eq(a.str, b.str);
  return a.num == b.num || (isnan(a.num) && isnan(b.num));
}

static bool entry_deleted(const TsMapEntry *e) { return e->value.tag == TAG_DELETED; }

// Position of the live entry with the key in the current table, or -1
static int64_t map_find(const TsMap *m, TsMapKey key, uint32_t hash) {
  const TsMapTable *t = m->table;
  uint32_t buckets = bucket_count(t);
  int32_t i = t->links[hash & (buckets - 1)];
  while (i >= 0) {
    const TsMapEntry *e = &t->entries[i];
    if (!entry_deleted(e) && key_eq(m, e->key, key)) return i;
    i = t->links[buckets + (uint32_t)i];
  }
  return -1;
}

// Precondition: t->used < t->capacity
static void table_append(TsMapTable *t, TsMapKey key, TsValue value, uint32_t hash) {
  uint32_t i = t->used++;
  t->entries[i].key = key;
  t->entries[i].value = value;
  uint32_t buckets = bucket_count(t);
  uint32_t b = hash & (buckets - 1);
  t->links[buckets + i] = t->links[b];
  t->links[b] = (int32_t)i;
}

// Moves the live entries, in order, to a new table of the given capacity
static void map_rehash(TsMap *m, uint32_t capacity) {
  TsMapTable *old = m->table;
  TsMapTable *t = map_table_new(capacity);
  for (uint32_t i = 0; i < old->used; i++) {
    TsMapEntry *e = &old->entries[i];
    if (!entry_deleted(e)) table_append(t, e->key, e->value, key_hash(m, e->key));
  }
  old->next = t;
  m->table = t;
}

TsMap *tsac_map_new(bool string_keys) {
  TsMap *m = gc_alloc(sizeof(TsMap), true);
  m->string_keys = string_keys;
  m->table = map_table_new(MAP_INITIAL_CAPACITY);
  return m;
}

TsMap *tsac_map_copy(TsMap *src) {
  TsMap *m = tsac_map_new(src->string_keys);
  TsMapIter it = tsac_map_iter(src);
  for (TsMapEntry *e; (e = tsac_map_next(&it)) != NULL;) tsac_map_set(m, e->key, e->value);
  return m;
}

TsValue tsac_map_get(TsMap *m, TsMapKey key) {
  int64_t i = map_find(m, key, key_hash(m, key));
  return i < 0 ? TSAC_UNDEFINED : m->table->entries[i].value;
}

TsMap *tsac_map_set(TsMap *m, TsMapKey key, TsValue value) {
  uint32_t hash = key_hash(m, key);
  int64_t i = map_find(m, key, hash);
  if (i >= 0) {
    m->table->entries[i].value = value;
    return m;
  }
  TsMapTable *t = m->table;
  // V8's OrderedHashTable::EnsureCapacityForAdding
  if (t->used >= t->capacity) {
    uint32_t capacity = t->deleted >= t->capacity / 2 ? t->capacity : t->capacity * 2;
    if (capacity > TSAC_MAP_MAX_CAPACITY) tsac_throw("RangeError", "Map maximum size exceeded");
    map_rehash(m, capacity);
  }
  // Map.prototype.set stores a key of -0 as +0
  if (!m->string_keys && key.num == 0) key.num = 0.0;
  table_append(m->table, key, value, hash);
  return m;
}

bool tsac_map_has(TsMap *m, TsMapKey key) { return map_find(m, key, key_hash(m, key)) >= 0; }

bool tsac_map_delete(TsMap *m, TsMapKey key) {
  int64_t i = map_find(m, key, key_hash(m, key));
  if (i < 0) return false;
  TsMapTable *t = m->table;
  TsMapEntry *e = &t->entries[i];
  // The cleared entry no longer keeps its key and value alive
  e->key.str = NULL;
  e->value = (TsValue){TAG_DELETED, {.num = 0}};
  t->deleted++;
  // V8's Map.prototype.delete and OrderedHashTable::Shrink
  if (t->used - t->deleted < t->capacity / 4) map_rehash(m, t->capacity / 2);
  return true;
}

double tsac_map_size(TsMap *m) { return (double)(m->table->used - m->table->deleted); }

TsMapIter tsac_map_iter(TsMap *m) { return (TsMapIter){m->table, 0}; }

TsMapEntry *tsac_map_next(TsMapIter *it) {
  TsMapTable *t = it->table;
  while (t->next != NULL) {
    // The entries of t that were live when t was replaced are the first entries of its successor, in
    // the same order, so the entries before pos correspond to the first `live` entries there
    uint32_t live = 0;
    for (uint32_t i = 0; i < it->pos; i++) {
      if (!entry_deleted(&t->entries[i])) live++;
    }
    t = t->next;
    it->pos = live;
  }
  it->table = t;
  while (it->pos < t->used) {
    TsMapEntry *e = &t->entries[it->pos++];
    if (!entry_deleted(e)) return e;
  }
  return NULL;
}

// ---- Tagged values ----


bool tsac_val_eq(TsValue a, TsValue b) {
  if (a.tag != b.tag) return false;
  switch (a.tag) {
  case TSAC_TAG_UNDEFINED:
    return true;
  case TSAC_TAG_NUMBER:
    return a.u.num == b.u.num;
  case TSAC_TAG_BOOLEAN:
    return a.u.boolean == b.u.boolean;
  case TSAC_TAG_STRING:
    return tsac_str_eq(a.u.str, b.u.str);
  case TSAC_TAG_OBJECT:
    return a.u.obj == b.u.obj;
  case TSAC_TAG_MAP:
    return a.u.map == b.u.map;
  default:
    return a.u.arr == b.u.arr;
  }
}

static TsString str_undefined = {9, {'u', 'n', 'd', 'e', 'f', 'i', 'n', 'e', 'd'}};
static TsString str_number = {6, {'n', 'u', 'm', 'b', 'e', 'r'}};
static TsString str_boolean = {7, {'b', 'o', 'o', 'l', 'e', 'a', 'n'}};
static TsString str_string = {6, {'s', 't', 'r', 'i', 'n', 'g'}};
static TsString str_object = {6, {'o', 'b', 'j', 'e', 'c', 't'}};

TsString *tsac_typeof(TsValue v) {
  switch (v.tag) {
  case TSAC_TAG_UNDEFINED:
    return &str_undefined;
  case TSAC_TAG_NUMBER:
    return &str_number;
  case TSAC_TAG_BOOLEAN:
    return &str_boolean;
  case TSAC_TAG_STRING:
    return &str_string;
  default:
    return &str_object;
  }
}

static _Noreturn void cast_failed(const char *actual, const char *actual_suffix, const char *target) {
  char msg[512];
  snprintf(msg, sizeof msg, "'as' failed: a value of type '%s%s' is not of type '%s'", actual, actual_suffix,
           target);
  tsac_throw("TypeError", msg);
}

static _Noreturn void array_cast_failed(TsArray *a, const char *target) {
  // The type text of an array of a union is written with parentheses, as tsc writes it
  if (strchr(a->elem_type, '|') != NULL) {
    char actual[256];
    snprintf(actual, sizeof actual, "(%s)", a->elem_type);
    cast_failed(actual, "[]", target);
  }
  cast_failed(a->elem_type, "[]", target);
}

static void check_arr(TsArray *a, const char *arr_type, const char *target) {
  if (arr_type != NULL && strcmp(a->elem_type, arr_type) != 0) array_cast_failed(a, target);
}

TsValue tsac_check_val(TsValue v, uint32_t tags, const char *arr_type, const char *target) {
  if ((tags & (1u << v.tag)) == 0) {
    if (v.tag == TSAC_TAG_ARRAY) array_cast_failed(v.u.arr, target);
    TsString *name = tsac_typeof(v);
    char actual[16];
    for (uint32_t i = 0; i < name->len; i++) actual[i] = (char)name->data[i];
    actual[name->len] = '\0';
    cast_failed(actual, "", target);
  }
  if (v.tag == TSAC_TAG_ARRAY) check_arr(v.u.arr, arr_type, target);
  return v;
}

TsArray *tsac_check_arr(TsArray *a, const char *arr_type, const char *target) {
  check_arr(a, arr_type, target);
  return a;
}

TsString *tsac_str_from_val(TsValue v) {
  switch (v.tag) {
  case TSAC_TAG_UNDEFINED:
    return &str_undefined;
  case TSAC_TAG_NUMBER:
    return tsac_str_from_num(v.u.num);
  case TSAC_TAG_BOOLEAN:
    return tsac_str_from_bool(v.u.boolean);
  case TSAC_TAG_STRING:
    return v.u.str;
  default:
    internal_error("string conversion of an array, an object or a map");
  }
}

// ---- Uncaught exceptions ----

_Noreturn void tsac_throw(const char *kind, const char *message) {
  out_flush();
  fprintf(stderr, "error: Uncaught %s: %s\n", kind, message);
  exit(1);
}

// ---- Stack overflow ----
// V8 throws "RangeError: Maximum call stack size exceeded" when the stack is exhausted. A stack
// overflow in the native program is a SIGSEGV at an address below the stack; the handler runs on an
// alternate signal stack and reports the same uncaught exception. The handler ends the process
// because nothing can catch the exception (try/catch is not supported). The maximum depth differs
// from V8's, which depends on V8's frame sizes.

// Address near the start of the main thread's stack, and the lowest address the stack may grow to
// (NULL when the stack size is unlimited)
static uintptr_t stack_top;
static uintptr_t stack_bottom;
static char alt_stack[65536];

static void on_segv(int sig, siginfo_t *info, void *context) {
  (void)sig;
  (void)context;
  uintptr_t addr = (uintptr_t)info->si_addr;
  // The guard area below the stack is at most a few pages; 1 MiB of margin covers large frames
  if (addr < stack_top && (stack_bottom == 0 || addr + (1u << 20) >= stack_bottom)) {
    // Only async-signal-safe functions: out_flush and the message use write(2)
    out_flush();
    static const char msg[] = "error: Uncaught RangeError: Maximum call stack size exceeded\n";
    ssize_t n = write(2, msg, sizeof msg - 1);
    (void)n;
    _exit(1);
  }
  // Any other fault is a bug in tsac: the default action reports it when the instruction runs again
  signal(SIGSEGV, SIG_DFL);
}

static void install_stack_overflow_handler(void) {
  char here;
  stack_top = (uintptr_t)&here;
  struct rlimit rl;
  if (getrlimit(RLIMIT_STACK, &rl) == 0 && rl.rlim_cur != RLIM_INFINITY && rl.rlim_cur < stack_top) {
    stack_bottom = stack_top - (uintptr_t)rl.rlim_cur;
  }
  stack_t ss;
  ss.ss_sp = alt_stack;
  ss.ss_size = sizeof alt_stack;
  ss.ss_flags = 0;
  struct sigaction sa;
  memset(&sa, 0, sizeof sa);
  sa.sa_sigaction = on_segv;
  sa.sa_flags = SA_SIGINFO | SA_ONSTACK;
  sigemptyset(&sa.sa_mask);
  if (sigaltstack(&ss, NULL) != 0 || sigaction(SIGSEGV, &sa, NULL) != 0) {
    fputs("tsac: cannot install the stack overflow handler\n", stderr);
    exit(2);
  }
}

// ---- console.log ----

void tsac_log_begin(void) {}

void tsac_log_sep(void) { out_bytes(" ", 1); }

void tsac_log_num(double v) {
  // console.log prints negative zero as "-0", unlike Number::toString
  if (v == 0 && signbit(v)) {
    out_bytes("-0", 2);
    return;
  }
  char buf[32];
  int n = tsac_format_number(v, buf);
  out_bytes(buf, (size_t)n);
}

void tsac_log_bool(bool v) {
  if (v) out_bytes("true", 4);
  else out_bytes("false", 5);
}

// The code point of s at *i, advancing *i past it; a lone surrogate gives U+FFFD, as Deno's
// conversion to UTF-8 does
static uint32_t next_code_point(TsString *s, uint32_t *i) {
  uint32_t c = s->data[*i];
  *i += 1;
  if (c >= 0xD800 && c <= 0xDBFF && *i < s->len && s->data[*i] >= 0xDC00 && s->data[*i] <= 0xDFFF) {
    c = 0x10000 + ((c - 0xD800) << 10) + (s->data[*i] - 0xDC00);
    *i += 1;
  } else if (c >= 0xD800 && c <= 0xDFFF) {
    c = 0xFFFD;
  }
  return c;
}

// Writes the UTF-8 encoding of c to buf, which has room for 4 bytes. Returns the number of bytes.
static size_t put_utf8(uint32_t c, char *buf) {
  if (c < 0x80) {
    buf[0] = (char)c;
    return 1;
  }
  if (c < 0x800) {
    buf[0] = (char)(0xC0 | (c >> 6));
    buf[1] = (char)(0x80 | (c & 0x3F));
    return 2;
  }
  if (c < 0x10000) {
    buf[0] = (char)(0xE0 | (c >> 12));
    buf[1] = (char)(0x80 | ((c >> 6) & 0x3F));
    buf[2] = (char)(0x80 | (c & 0x3F));
    return 3;
  }
  buf[0] = (char)(0xF0 | (c >> 18));
  buf[1] = (char)(0x80 | ((c >> 12) & 0x3F));
  buf[2] = (char)(0x80 | ((c >> 6) & 0x3F));
  buf[3] = (char)(0x80 | (c & 0x3F));
  return 4;
}

void tsac_log_str(TsString *s) {
  char buf[256];
  size_t n = 0;
  uint32_t i = 0;
  while (i < s->len) {
    if (n + 4 > sizeof buf) {
      out_bytes(buf, n);
      n = 0;
    }
    n += put_utf8(next_code_point(s, &i), buf + n);
  }
  out_bytes(buf, n);
}

void tsac_log_val(TsValue v) {
  switch (v.tag) {
  case TSAC_TAG_UNDEFINED:
    out_bytes("undefined", 9);
    return;
  case TSAC_TAG_NUMBER:
    tsac_log_num(v.u.num);
    return;
  case TSAC_TAG_BOOLEAN:
    tsac_log_bool(v.u.boolean);
    return;
  case TSAC_TAG_STRING:
    tsac_log_str(v.u.str);
    return;
  default:
    internal_error("console.log of an array, an object or a map");
  }
}

void tsac_log_end(void) { out_bytes("\n", 1); }

// ---- Host operations ----

static int saved_argc;
static char **saved_argv;

// The UTF-8 encoding of s, followed by a NUL byte; *len receives the length without it
static char *utf8_encode(TsString *s, size_t *len) {
  char *buf = gc_alloc((size_t)s->len * 3 + 1, false);
  size_t n = 0;
  uint32_t i = 0;
  while (i < s->len) n += put_utf8(next_code_point(s, &i), buf + n);
  buf[n] = '\0';
  *len = n;
  return buf;
}

// The UTF-8 encoding of a path; NULL when it contains a NUL character, which no file name can contain
// (Deno then throws an exception)
static char *encode_path(TsString *s) {
  size_t len;
  char *p = utf8_encode(s, &len);
  return strlen(p) == len ? p : NULL;
}

// Decodes bytes with the WHATWG UTF-8 decoder (Encoding Standard, "UTF-8 decoder"): each maximal
// subsequence that does not start a valid sequence becomes U+FFFD. With strip_bom, a leading byte order
// mark is removed, as TextDecoder does by default. Returns NULL when the result exceeds the maximum
// string length.
static TsString *utf8_decode(const unsigned char *b, size_t n, bool strip_bom) {
  uint16_t *out = gc_alloc((n == 0 ? 1 : n) * sizeof(uint16_t), false);
  size_t len = 0;
  uint32_t cp = 0;
  int needed = 0;
  int seen = 0;
  unsigned lower = 0x80;
  unsigned upper = 0xBF;
  for (size_t i = 0; i < n; i++) {
    unsigned c = b[i];
    if (needed == 0) {
      if (c <= 0x7F) {
        out[len++] = (uint16_t)c;
      } else if (c >= 0xC2 && c <= 0xDF) {
        needed = 1;
        cp = c & 0x1F;
      } else if (c >= 0xE0 && c <= 0xEF) {
        if (c == 0xE0) lower = 0xA0;
        if (c == 0xED) upper = 0x9F;
        needed = 2;
        cp = c & 0xF;
      } else if (c >= 0xF0 && c <= 0xF4) {
        if (c == 0xF0) lower = 0x90;
        if (c == 0xF4) upper = 0x8F;
        needed = 3;
        cp = c & 0x7;
      } else {
        out[len++] = 0xFFFD;
      }
      continue;
    }
    if (c < lower || c > upper) {
      // The byte is not part of the sequence; it is processed again as the start of the next one
      cp = 0;
      needed = 0;
      seen = 0;
      lower = 0x80;
      upper = 0xBF;
      out[len++] = 0xFFFD;
      i--;
      continue;
    }
    lower = 0x80;
    upper = 0xBF;
    cp = (cp << 6) | (c & 0x3F);
    seen++;
    if (seen != needed) continue;
    if (cp >= 0x10000) {
      out[len++] = (uint16_t)(0xD800 + ((cp - 0x10000) >> 10));
      out[len++] = (uint16_t)(0xDC00 + ((cp - 0x10000) & 0x3FF));
    } else {
      out[len++] = (uint16_t)cp;
    }
    cp = 0;
    needed = 0;
    seen = 0;
  }
  if (needed != 0) out[len++] = 0xFFFD;
  size_t from = strip_bom && len > 0 && out[0] == 0xFEFF ? 1 : 0;
  if (len - from > TSAC_STR_MAX_LEN) return NULL;
  TsString *s = str_alloc(len - from);
  memcpy(s->data, out + from, (len - from) * sizeof(uint16_t));
  return s;
}

// StrWhiteSpaceChar: WhiteSpace (TAB, VT, FF, ZWNBSP and the Zs category) and LineTerminator
static bool is_str_whitespace(uint32_t c) {
  return c == 9 || c == 10 || c == 11 || c == 12 || c == 13 || c == 32 || c == 0xA0 || c == 0x1680 ||
         (c >= 0x2000 && c <= 0x200A) || c == 0x2028 || c == 0x2029 || c == 0x202F || c == 0x205F ||
         c == 0x3000 || c == 0xFEFF;
}

static bool all_digits(const char *p, int base) {
  if (*p == '\0') return false;
  for (; *p != '\0'; p++) {
    int c = *p;
    bool ok = base == 16 ? ((c >= '0' && c <= '9') || ((c | 0x20) >= 'a' && (c | 0x20) <= 'f'))
                         : (c >= '0' && c < '0' + base);
    if (!ok) return false;
  }
  return true;
}

static const char *skip_decimal_digits(const char *p) {
  while (*p >= '0' && *p <= '9') p++;
  return p;
}

// Whether t matches StrUnsignedDecimalLiteral without Infinity: digits with an optional fraction (at
// least one digit in all) and an optional exponent
static bool is_unsigned_decimal(const char *t) {
  const char *p = skip_decimal_digits(t);
  bool digits = p != t;
  if (*p == '.') {
    const char *q = skip_decimal_digits(p + 1);
    digits = digits || q != p + 1;
    p = q;
  }
  if (!digits) return false;
  if (*p == 'e' || *p == 'E') {
    p++;
    if (*p == '+' || *p == '-') p++;
    const char *q = skip_decimal_digits(p);
    if (q == p) return false;
    p = q;
  }
  return *p == '\0';
}

// The value of the octal (bits = 3) or binary (bits = 1) digits, rounded to the nearest double:
// the digits are rewritten in hexadecimal, which strtod rounds correctly
static double non_decimal_value(const char *digits, int bits) {
  size_t n = strlen(digits);
  size_t total = n * (size_t)bits;
  size_t pad = (4 - total % 4) % 4;
  char *hex = gc_alloc(3 + (total + pad) / 4 + 1, false);
  hex[0] = '0';
  hex[1] = 'x';
  size_t h = 2;
  unsigned acc = 0;
  size_t count = pad;
  for (size_t i = 0; i < n; i++) {
    unsigned v = (unsigned)(digits[i] - '0');
    for (int k = bits - 1; k >= 0; k--) {
      acc = (acc << 1) | ((v >> k) & 1);
      count++;
      if (count == 4) {
        hex[h++] = "0123456789abcdef"[acc];
        acc = 0;
        count = 0;
      }
    }
  }
  hex[h] = '\0';
  return strtod(hex, NULL);
}

double tsac_sys_number_from_string(TsString *text) {
  uint32_t a = 0;
  uint32_t b = text->len;
  while (a < b && is_str_whitespace(text->data[a])) a++;
  while (b > a && is_str_whitespace(text->data[b - 1])) b--;
  if (a == b) return 0;
  char *t = gc_alloc((size_t)(b - a) + 1, false);
  for (uint32_t i = a; i < b; i++) {
    uint16_t c = text->data[i];
    if (c == 0 || c > 127) return NAN;
    t[i - a] = (char)c;
  }
  t[b - a] = '\0';
  // NonDecimalIntegerLiteral (no sign is allowed)
  if (t[0] == '0' && (t[1] | 0x20) == 'x') return all_digits(t + 2, 16) ? strtod(t, NULL) : NAN;
  if (t[0] == '0' && (t[1] | 0x20) == 'o') return all_digits(t + 2, 8) ? non_decimal_value(t + 2, 3) : NAN;
  if (t[0] == '0' && (t[1] | 0x20) == 'b') return all_digits(t + 2, 2) ? non_decimal_value(t + 2, 1) : NAN;
  // StrDecimalLiteral; strtod in the C locale rounds correctly
  const char *u = t[0] == '+' || t[0] == '-' ? t + 1 : t;
  if (strcmp(u, "Infinity") == 0) return t[0] == '-' ? -INFINITY : INFINITY;
  return is_unsigned_decimal(u) ? strtod(t, NULL) : NAN;
}

TsValue tsac_sys_read_text_file(TsString *path) {
  char *p = encode_path(path);
  if (p == NULL) return TSAC_UNDEFINED;
  int fd = open(p, O_RDONLY | O_CLOEXEC);
  if (fd < 0) return TSAC_UNDEFINED;
  size_t cap = 65536;
  size_t len = 0;
  unsigned char *buf = malloc(cap);
  if (buf == NULL) abort();
  for (;;) {
    if (len == cap) {
      cap *= 2;
      buf = realloc(buf, cap);
      if (buf == NULL) abort();
    }
    ssize_t n = read(fd, buf + len, cap - len);
    if (n == 0) break;
    if (n < 0 && errno == EINTR) continue;
    if (n < 0) {
      // For example EISDIR: Deno throws IsADirectory
      free(buf);
      close(fd);
      return TSAC_UNDEFINED;
    }
    len += (size_t)n;
  }
  close(fd);
  // A text longer than the maximum string length cannot be created; the exception is caught as well
  TsString *s = utf8_decode(buf, len, false);
  free(buf);
  return s == NULL ? TSAC_UNDEFINED : tsac_box_str(s);
}

static bool write_all(int fd, const char *p, size_t n) {
  while (n > 0) {
    ssize_t w = write(fd, p, n);
    if (w < 0 && errno == EINTR) continue;
    if (w <= 0) return false;
    p += w;
    n -= (size_t)w;
  }
  return true;
}

bool tsac_sys_write_text_file(TsString *path, TsString *text) {
  char *p = encode_path(path);
  if (p == NULL) return false;
  size_t len;
  char *data = utf8_encode(text, &len);
  int fd = open(p, O_WRONLY | O_CREAT | O_TRUNC | O_CLOEXEC, 0666);
  if (fd < 0) return false;
  bool ok = write_all(fd, data, len);
  return close(fd) == 0 && ok;
}

TsArray *tsac_sys_args(void) {
  uint32_t n = saved_argc > 1 ? (uint32_t)(saved_argc - 1) : 0;
  TsArray *a = tsac_arr_new(n, sizeof(TsString *), true, "string");
  for (uint32_t i = 0; i < n; i++) {
    const char *arg = saved_argv[i + 1];
    TsString *s = utf8_decode((const unsigned char *)arg, strlen(arg), false);
    if (s == NULL) tsac_throw("RangeError", "Invalid string length");
    TSAC_ARR_DATA(a, TsString *)[i] = s;
  }
  return a;
}

void tsac_sys_print_err(TsString *text) {
  // Deno writes stdout and stderr without buffering, so earlier output to stdout comes first
  out_flush();
  size_t len;
  char *data = utf8_encode(text, &len);
  write_all(2, data, len);
  write_all(2, "\n", 1);
}

_Noreturn void tsac_sys_exit(double code) {
  // Deno converts the code like Rust's `code as i64 as i32` (measured with Deno 2.9.8): truncation
  // toward zero saturating at the limits of int64, NaN as 0, then the low 32 bits. The process exit
  // status is the low 8 bits of that.
  int64_t wide = 0;
  if (isnan(code)) wide = 0;
  else if (code >= 9223372036854775808.0) wide = INT64_MAX;
  else if (code <= -9223372036854775808.0) wide = INT64_MIN;
  else wide = (int64_t)code;
  int32_t narrow = (int32_t)(uint32_t)(uint64_t)wide;
  out_flush();
  exit(narrow);
}

TsString *tsac_sys_current_directory(void) {
  size_t cap = 256;
  for (;;) {
    char *buf = gc_alloc(cap, false);
    if (getcwd(buf, cap) != NULL) {
      TsString *s = utf8_decode((const unsigned char *)buf, strlen(buf), false);
      if (s == NULL) tsac_throw("RangeError", "Invalid string length");
      return s;
    }
    if (errno != ERANGE) {
      // Deno does not start when the current directory cannot be read
      int e = errno;
      out_flush();
      fprintf(stderr, "error: could not read current working directory: %s (os error %d)\n", strerror(e), e);
      exit(1);
    }
    cap *= 2;
  }
}

// The class of the exception that Deno throws for an error number of a failed spawn. Measured with
// Deno 2.9.8: ENOENT, EACCES and ENOTDIR; the others follow Deno's mapping of Rust's io::ErrorKind.
static const char *spawn_error_class(int e) {
  if (e == ENOENT) return "NotFound";
  if (e == EACCES || e == EPERM) return "PermissionDenied";
  if (e == ENOTDIR) return "NotADirectory";
  return "Error";
}

static _Noreturn void spawn_error(const char *kind, const char *program, const char *detail) {
  size_t n = strlen(program) + strlen(detail) + 32;
  char *message = gc_alloc(n, false);
  snprintf(message, n, "Failed to spawn '%s': %s", program, detail);
  tsac_throw(kind, message);
}

// Removes the "." and ".." segments and repeated slashes of the absolute path p, as Deno does with the
// path of a program before it spawns it
static char *normalize_path(const char *p) {
  size_t n = strlen(p);
  char *out = gc_alloc(n + 2, false);
  size_t len = 0;
  size_t i = 0;
  while (i < n) {
    while (i < n && p[i] == '/') i++;
    size_t start = i;
    while (i < n && p[i] != '/') i++;
    size_t seg = i - start;
    if (seg == 0 || (seg == 1 && p[start] == '.')) continue;
    if (seg == 2 && p[start] == '.' && p[start + 1] == '.') {
      while (len > 0 && out[len - 1] != '/') len--;
      if (len > 0) len--;
      continue;
    }
    out[len++] = '/';
    memcpy(out + len, p + start, seg);
    len += seg;
  }
  if (len == 0) out[len++] = '/';
  out[len] = '\0';
  return out;
}

static bool is_executable_file(const char *path) {
  struct stat sb;
  return stat(path, &sb) == 0 && S_ISREG(sb.st_mode) && access(path, X_OK) == 0;
}

// The path of the program that Deno spawns for cmd: a command containing '/' is resolved against the
// current directory; otherwise the first executable regular file named cmd in a directory of PATH.
// Throws the exceptions Deno throws when there is none.
static char *resolve_program(TsString *cmd) {
  size_t len;
  char *c = utf8_encode(cmd, &len);
  if (strchr(c, '/') != NULL) {
    if (strlen(c) != len) spawn_error("TypeError", "<string-with-nul>", "nul byte found in provided data");
    if (c[0] == '/') return normalize_path(c);
    TsString *cwd = tsac_sys_current_directory();
    size_t cwd_len;
    char *dir = utf8_encode(cwd, &cwd_len);
    char *joined = gc_alloc(cwd_len + len + 2, false);
    snprintf(joined, cwd_len + len + 2, "%s/%s", dir, c);
    return normalize_path(joined);
  }
  const char *path = getenv("PATH");
  if (strlen(c) == len && len > 0 && path != NULL) {
    const char *p = path;
    for (;;) {
      const char *end = strchr(p, ':');
      size_t dir_len = end == NULL ? strlen(p) : (size_t)(end - p);
      char *candidate = gc_alloc(dir_len + len + 3, false);
      if (dir_len == 0) snprintf(candidate, len + 3, "./%s", c);
      else snprintf(candidate, dir_len + len + 2, "%.*s/%s", (int)dir_len, p, c);
      if (is_executable_file(candidate)) return candidate;
      if (end == NULL) break;
      p = end + 1;
    }
  }
  spawn_error("NotFound", c, "entity not found");
}

// Reads the pipes out and err until both are closed
static void read_pipes(int out, int err, unsigned char **bufs, size_t *lens) {
  size_t caps[2] = {0, 0};
  struct pollfd fds[2] = {{out, POLLIN, 0}, {err, POLLIN, 0}};
  int open_count = 2;
  while (open_count > 0) {
    if (poll(fds, 2, -1) < 0) {
      if (errno == EINTR) continue;
      internal_error("poll failed while reading the output of a command");
    }
    for (int k = 0; k < 2; k++) {
      if (fds[k].fd < 0 || fds[k].revents == 0) continue;
      if (lens[k] == caps[k]) {
        caps[k] = caps[k] == 0 ? 65536 : caps[k] * 2;
        bufs[k] = realloc(bufs[k], caps[k]);
        if (bufs[k] == NULL) abort();
      }
      ssize_t n = read(fds[k].fd, bufs[k] + lens[k], caps[k] - lens[k]);
      if (n < 0 && errno == EINTR) continue;
      if (n <= 0) {
        close(fds[k].fd);
        fds[k].fd = -1;
        open_count--;
        continue;
      }
      lens[k] += (size_t)n;
    }
  }
}

// Spawns the program with stdin connected to /dev/null and stdout and stderr to pipes, as outputSync
// does (measured with Deno 2.9.8). execvp runs a file without a recognized header with /bin/sh, as Deno
// does. A process ended by a signal gives the code 128 + the signal number, as in Deno.
TsCommandOutput tsac_sys_run_command(TsString *cmd, TsArray *args) {
  char *program = resolve_program(cmd);
  char **argv = gc_alloc(((size_t)args->len + 2) * sizeof(char *), true);
  argv[0] = program;
  for (uint32_t i = 0; i < args->len; i++) {
    char *a = encode_path(TSAC_ARR_DATA(args, TsString *)[i]);
    if (a == NULL) spawn_error("TypeError", program, "nul byte found in provided data");
    argv[i + 1] = a;
  }
  argv[args->len + 1] = NULL;
  int out_pipe[2];
  int err_pipe[2];
  int exec_pipe[2];
  if (pipe2(out_pipe, O_CLOEXEC) != 0 || pipe2(err_pipe, O_CLOEXEC) != 0 || pipe2(exec_pipe, O_CLOEXEC) != 0) {
    int e = errno;
    spawn_error(spawn_error_class(e), program, strerror(e));
  }
  pid_t pid = fork();
  if (pid == 0) {
    int null_fd = open("/dev/null", O_RDONLY);
    if (null_fd < 0 || dup2(null_fd, 0) < 0 || dup2(out_pipe[1], 1) < 0 || dup2(err_pipe[1], 2) < 0) {
      int e = errno;
      (void)!write(exec_pipe[1], &e, sizeof e);
      _exit(127);
    }
    execvp(program, argv);
    int e = errno;
    (void)!write(exec_pipe[1], &e, sizeof e);
    _exit(127);
  }
  close(out_pipe[1]);
  close(err_pipe[1]);
  close(exec_pipe[1]);
  if (pid < 0) {
    int e = errno;
    spawn_error(spawn_error_class(e), program, strerror(e));
  }
  int exec_errno = 0;
  ssize_t got;
  do {
    got = read(exec_pipe[0], &exec_errno, sizeof exec_errno);
  } while (got < 0 && errno == EINTR);
  close(exec_pipe[0]);
  unsigned char *bufs[2] = {NULL, NULL};
  size_t lens[2] = {0, 0};
  if (got != sizeof exec_errno) read_pipes(out_pipe[0], err_pipe[0], bufs, lens);
  else {
    close(out_pipe[0]);
    close(err_pipe[0]);
  }
  int status = 0;
  while (waitpid(pid, &status, 0) < 0 && errno == EINTR) {
  }
  if (got == sizeof exec_errno) {
    char detail[160];
    snprintf(detail, sizeof detail, "%s (os error %d)", strerror(exec_errno), exec_errno);
    spawn_error(spawn_error_class(exec_errno), program, detail);
  }
  TsCommandOutput r;
  r.code = WIFSIGNALED(status) ? 128 + WTERMSIG(status) : WEXITSTATUS(status);
  r.out = utf8_decode(bufs[0], lens[0], true);
  r.err = utf8_decode(bufs[1], lens[1], true);
  free(bufs[0]);
  free(bufs[1]);
  if (r.out == NULL || r.err == NULL) tsac_throw("RangeError", "Invalid string length");
  return r;
}

// ---- Entry point ----

int main(int argc, char **argv) {
  saved_argc = argc;
  saved_argv = argv;
  GC_INIT();
  // Collector warnings (e.g. about large allocations) would add output a JavaScript program does not produce
  GC_set_warn_proc(GC_ignore_warn_proc);
  // After GC_INIT, which may install SIGSEGV handlers of its own while it probes memory
  install_stack_overflow_handler();
  tsac_main();
  out_flush();
  return 0;
}
