#include "internal.h"

#define TAG_DELETED 255u

#define MAP_INITIAL_CAPACITY 4u

struct TsMapTable {
  uint32_t capacity;
  uint32_t used;
  uint32_t deleted;
  int32_t *links;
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
  if (m->string_keys) return zelk_str_eq(a.str, b.str);
  return a.num == b.num || (isnan(a.num) && isnan(b.num));
}

static bool entry_deleted(const TsMapEntry *e) { return e->value.tag == TAG_DELETED; }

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

static void table_append(TsMapTable *t, TsMapKey key, TsValue value, uint32_t hash) {
  uint32_t i = t->used++;
  t->entries[i].key = key;
  t->entries[i].value = value;
  uint32_t buckets = bucket_count(t);
  uint32_t b = hash & (buckets - 1);
  t->links[buckets + i] = t->links[b];
  t->links[b] = (int32_t)i;
}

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

TsMap *zelk_map_new(bool string_keys) {
  TsMap *m = gc_alloc(sizeof(TsMap), true);
  m->string_keys = string_keys;
  m->table = map_table_new(MAP_INITIAL_CAPACITY);
  return m;
}

TsMap *zelk_map_copy(TsMap *src) {
  TsMap *m = zelk_map_new(src->string_keys);
  TsMapIter it = zelk_map_iter(src);
  for (TsMapEntry *e; (e = zelk_map_next(&it)) != NULL;) zelk_map_set(m, e->key, e->value);
  return m;
}

TsValue zelk_map_get(TsMap *m, TsMapKey key) {
  int64_t i = map_find(m, key, key_hash(m, key));
  return i < 0 ? ZELK_UNDEFINED : m->table->entries[i].value;
}

TsMap *zelk_map_set(TsMap *m, TsMapKey key, TsValue value) {
  uint32_t hash = key_hash(m, key);
  int64_t i = map_find(m, key, hash);
  if (i >= 0) {
    m->table->entries[i].value = value;
    return m;
  }
  TsMapTable *t = m->table;
  if (t->used >= t->capacity) {
    uint32_t capacity = t->deleted >= t->capacity / 2 ? t->capacity : t->capacity * 2;
    if (capacity > ZELK_MAP_MAX_CAPACITY) throw("RangeError", "Map maximum size exceeded");
    map_rehash(m, capacity);
  }
  if (!m->string_keys && key.num == 0) key.num = 0.0;
  table_append(m->table, key, value, hash);
  return m;
}

bool zelk_map_has(TsMap *m, TsMapKey key) { return map_find(m, key, key_hash(m, key)) >= 0; }

bool zelk_map_delete(TsMap *m, TsMapKey key) {
  int64_t i = map_find(m, key, key_hash(m, key));
  if (i < 0) return false;
  TsMapTable *t = m->table;
  TsMapEntry *e = &t->entries[i];
  e->key.str = NULL;
  e->value = (TsValue){TAG_DELETED, {.num = 0}};
  t->deleted++;
  if (t->used - t->deleted < t->capacity / 4) map_rehash(m, t->capacity / 2);
  return true;
}

double zelk_map_size(TsMap *m) { return (double)(m->table->used - m->table->deleted); }

TsMapIter zelk_map_iter(TsMap *m) { return (TsMapIter){m->table, 0}; }

TsMapEntry *zelk_map_next(TsMapIter *it) {
  TsMapTable *t = it->table;
  while (t->next != NULL) {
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

// A Set is a Map whose values are undefined (ECMA-262 24.2). Its elements are compared with the same
// SameValueZero as Map keys.
TsMap *zelk_set_from_arr(TsArray *a, bool string_keys) {
  TsMap *m = zelk_map_new(string_keys);
  for (uint32_t i = 0; i < a->len; i++) {
    TsMapKey k = string_keys ? (TsMapKey){.str = ZELK_ARR_DATA(a, TsString *)[i]}
                             : (TsMapKey){.num = ZELK_ARR_DATA(a, double)[i]};
    zelk_map_set(m, k, ZELK_UNDEFINED);
  }
  return m;
}

// The elements of a string are its code points (ECMA-262 22.1.5.1), so a surrogate pair is one element.
TsMap *zelk_set_from_str(TsString *s) {
  TsMap *m = zelk_map_new(true);
  for (uint32_t i = 0; i < s->len; i++) {
    uint32_t n = 1;
    if (s->data[i] >= 0xD800 && s->data[i] < 0xDC00 && i + 1 < s->len && s->data[i + 1] >= 0xDC00 &&
        s->data[i + 1] < 0xE000) {
      n = 2;
    }
    TsString *c = str_alloc(n);
    memcpy(c->data, &s->data[i], n * sizeof(uint16_t));
    zelk_map_set(m, (TsMapKey){.str = c}, ZELK_UNDEFINED);
    i += n - 1;
  }
  return m;
}

TsArray *zelk_set_to_arr(TsMap *m) {
  uint32_t n = (uint32_t)zelk_map_size(m);
  bool s = m->string_keys;
  TsArray *a = zelk_arr_new(n, s ? sizeof(TsString *) : sizeof(double), s, s ? "string" : "number");
  uint32_t i = 0;
  TsMapIter it = zelk_map_iter(m);
  for (TsMapEntry *e; (e = zelk_map_next(&it)) != NULL;) {
    if (s) ZELK_ARR_DATA(a, TsString *)[i++] = e->key.str;
    else ZELK_ARR_DATA(a, double)[i++] = e->key.num;
  }
  return a;
}
