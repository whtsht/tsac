// tsac runtime.
#include "tsac.h"

#include <gc.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/resource.h>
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

// Writes the string as UTF-8. A lone surrogate is written as U+FFFD, as Deno does.
void tsac_log_str(TsString *s) {
  char buf[256];
  size_t n = 0;
  for (uint32_t i = 0; i < s->len; i++) {
    uint32_t c = s->data[i];
    if (c >= 0xD800 && c <= 0xDBFF && i + 1 < s->len && s->data[i + 1] >= 0xDC00 && s->data[i + 1] <= 0xDFFF) {
      c = 0x10000 + ((c - 0xD800) << 10) + (s->data[i + 1] - 0xDC00);
      i++;
    } else if (c >= 0xD800 && c <= 0xDFFF) {
      c = 0xFFFD;
    }
    if (n + 4 > sizeof buf) {
      out_bytes(buf, n);
      n = 0;
    }
    if (c < 0x80) {
      buf[n++] = (char)c;
    } else if (c < 0x800) {
      buf[n++] = (char)(0xC0 | (c >> 6));
      buf[n++] = (char)(0x80 | (c & 0x3F));
    } else if (c < 0x10000) {
      buf[n++] = (char)(0xE0 | (c >> 12));
      buf[n++] = (char)(0x80 | ((c >> 6) & 0x3F));
      buf[n++] = (char)(0x80 | (c & 0x3F));
    } else {
      buf[n++] = (char)(0xF0 | (c >> 18));
      buf[n++] = (char)(0x80 | ((c >> 12) & 0x3F));
      buf[n++] = (char)(0x80 | ((c >> 6) & 0x3F));
      buf[n++] = (char)(0x80 | (c & 0x3F));
    }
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

// ---- Entry point ----

int main(void) {
  GC_INIT();
  // Collector warnings (e.g. about large allocations) would add output a JavaScript program does not produce
  GC_set_warn_proc(GC_ignore_warn_proc);
  // After GC_INIT, which may install SIGSEGV handlers of its own while it probes memory
  install_stack_overflow_handler();
  tsac_main();
  out_flush();
  return 0;
}
