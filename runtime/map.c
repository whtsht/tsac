// tsac runtime: maps
#include "internal.h"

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
  TsMapTable *t = tsac_gc_alloc(sizeof(TsMapTable) + (size_t)capacity * sizeof(TsMapEntry), true);
  t->capacity = capacity;
  t->used = 0;
  t->deleted = 0;
  t->next = NULL;
  uint32_t buckets = bucket_count(t);
  t->links = tsac_gc_alloc((size_t)(buckets + capacity) * sizeof(int32_t), false);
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
  TsMap *m = tsac_gc_alloc(sizeof(TsMap), true);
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
