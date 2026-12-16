#include "internal.h"

bool zelk_val_eq(TsValue a, TsValue b) {
  if (a.tag != b.tag) return false;
  switch (a.tag) {
  case ZELK_TAG_UNDEFINED:
  case ZELK_TAG_NULL:
    return true;
  case ZELK_TAG_NUMBER:
    return a.u.num == b.u.num;
  case ZELK_TAG_BOOLEAN:
    return a.u.boolean == b.u.boolean;
  case ZELK_TAG_STRING:
    return zelk_str_eq(a.u.str, b.u.str);
  case ZELK_TAG_SYMBOL:
    return a.u.sym == b.u.sym;
  case ZELK_TAG_OBJECT:
    return a.u.obj == b.u.obj;
  case ZELK_TAG_MAP:
    return a.u.map == b.u.map;
  case ZELK_TAG_FUNCTION:
    return a.u.fn == b.u.fn;
  default:
    return a.u.arr == b.u.arr;
  }
}

static TsString str_undefined = {9, {'u', 'n', 'd', 'e', 'f', 'i', 'n', 'e', 'd'}};
static TsString str_null = {4, {'n', 'u', 'l', 'l'}};
static TsString str_number = {6, {'n', 'u', 'm', 'b', 'e', 'r'}};
static TsString str_boolean = {7, {'b', 'o', 'o', 'l', 'e', 'a', 'n'}};
static TsString str_string = {6, {'s', 't', 'r', 'i', 'n', 'g'}};
static TsString str_object = {6, {'o', 'b', 'j', 'e', 'c', 't'}};
static TsString str_symbol = {6, {'s', 'y', 'm', 'b', 'o', 'l'}};
static TsString str_function = {8, {'f', 'u', 'n', 'c', 't', 'i', 'o', 'n'}};

TsString *zelk_typeof(TsValue v) {
  switch (v.tag) {
  case ZELK_TAG_UNDEFINED:
    return &str_undefined;
  case ZELK_TAG_NUMBER:
    return &str_number;
  case ZELK_TAG_BOOLEAN:
    return &str_boolean;
  case ZELK_TAG_STRING:
    return &str_string;
  case ZELK_TAG_FUNCTION:
    return &str_function;
  case ZELK_TAG_SYMBOL:
    return &str_symbol;
  default:
    return &str_object;
  }
}

static _Noreturn void cast_failed(const char *actual, const char *actual_suffix, const char *target) {
  char msg[512];
  snprintf(msg, sizeof msg, "'as' failed: a value of type '%s%s' is not of type '%s'", actual, actual_suffix,
           target);
  throw("TypeError", msg);
}

static _Noreturn void array_cast_failed(TsArray *a, const char *target) {
  if (a->tuple) {
    char msg[512];
    snprintf(msg, sizeof msg, "'as' failed: a tuple with elements of type '%s' is not of type '%s'",
             a->elem_type, target);
    throw("TypeError", msg);
  }
  if (strchr(a->elem_type, '|') != NULL) {
    char actual[256];
    snprintf(actual, sizeof actual, "(%s)", a->elem_type);
    cast_failed(actual, "[]", target);
  }
  cast_failed(a->elem_type, "[]", target);
}

static void check_arr(TsArray *a, const char *arr_type, const char *target) {
  if (arr_type != NULL && (a->tuple || strcmp(a->elem_type, arr_type) != 0)) array_cast_failed(a, target);
}

TsValue zelk_check_val_slow(TsValue v, uint32_t tags, const char *arr_type, const char *target) {
  if ((tags & (1u << v.tag)) == 0) {
    if (v.tag == ZELK_TAG_ARRAY) array_cast_failed(v.u.arr, target);
    if (v.tag == ZELK_TAG_NULL) cast_failed("null", "", target);
    TsString *name = zelk_typeof(v);
    char actual[16];
    for (uint32_t i = 0; i < name->len; i++) actual[i] = (char)name->data[i];
    actual[name->len] = '\0';
    cast_failed(actual, "", target);
  }
  if (v.tag == ZELK_TAG_ARRAY) check_arr(v.u.arr, arr_type, target);
  return v;
}

TsArray *zelk_check_arr(TsArray *a, const char *arr_type, const char *target) {
  check_arr(a, arr_type, target);
  return a;
}

bool zelk_instance_of(const TsObject *o, const TsClass *cls) {
  if (o == NULL) return false;
  for (const TsClass *c = o->shape->cls; c != NULL; c = c->base) {
    if (c == cls) return true;
  }
  return false;
}

bool zelk_val_instance_of(TsValue v, const TsClass *cls) {
  return v.tag == ZELK_TAG_OBJECT && zelk_instance_of(v.u.obj, cls);
}

TsObject *zelk_check_obj(TsObject *o, const TsClass *cls, const char *target) {
  const TsClass *own = o->shape->cls;
  for (const TsClass *c = own; c != NULL; c = c->base) {
    if (c == cls) return o;
  }
  cast_failed(own == NULL ? "object" : own->name, "", target);
}

void *zelk_check_nptr_slow(void *p, uint32_t tag, uint32_t tags, const char *arr_type, const char *target) {
  return zelk_unbox_nptr(zelk_check_val_slow(zelk_box_nptr(p, tag), tags, arr_type, target));
}

TsValue zelk_check_instance(TsValue v, uint32_t tags, const char *arr_type, const TsClass *cls,
                            const char *target) {
  zelk_check_val(v, tags, arr_type, target);
  if (v.tag == ZELK_TAG_OBJECT) zelk_check_obj(v.u.obj, cls, target);
  return v;
}

TsString *zelk_str_from_val(TsValue v) {
  switch (v.tag) {
  case ZELK_TAG_UNDEFINED:
    return &str_undefined;
  case ZELK_TAG_NULL:
    return &str_null;
  case ZELK_TAG_NUMBER:
    return zelk_str_from_num(v.u.num);
  case ZELK_TAG_BOOLEAN:
    return zelk_str_from_bool(v.u.boolean);
  case ZELK_TAG_STRING:
    return v.u.str;
  default:
    internal_error("string conversion of an array, an object, a map or a function");
  }
}
