#include "internal.h"

TsObject *zelk_obj_new(size_t size, const TsShape *shape, bool has_pointers) {
  TsObject *o = zelk_gc_alloc(size, has_pointers);
  o->shape = shape;
  return o;
}

static const TsShapeField *shape_field(const TsShape *shape, uint32_t name) {
  for (uint32_t i = 0; i < shape->count; i++) {
    if (shape->fields[i].name == name) return &shape->fields[i];
  }
  zelk_internal_error("an object does not have a property of its static type");
}

uint32_t zelk_shape_offset(const TsShape *shape, uint32_t name) { return shape_field(shape, name)->offset; }

TsValue zelk_shape_read_val(TsObject *o, uint32_t name) {
  const TsShapeField *f = shape_field(o->shape, name);
  char *p = (char *)o + f->offset;
  if (f->nptr_tag == 0) return *(TsValue *)p;
  return zelk_box_nptr(*(void **)p, f->nptr_tag);
}

TsFunc *zelk_func_new(size_t size, void (*fn)(void), bool has_pointers) {
  TsFunc *f = zelk_gc_alloc(size, has_pointers);
  f->fn = fn;
  return f;
}

void *zelk_cell_new(size_t size, bool has_pointers) { return zelk_gc_alloc(size, has_pointers); }
