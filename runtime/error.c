#include "internal.h"

#include <signal.h>
#include <sys/resource.h>
#include <unistd.h>

TsHandler *zelk_handler;

typedef struct TsError {
  TsObject base;
  TsString *message;
  TsShape shape;
  TsClass cls;
} TsError;

static TsString str_colon_space = {2, {':', ' '}};

static bool has_message(TsError *e) { return e->message != NULL && e->message->len != 0; }

static TsString *error_to_string(TsObject *o) {
  TsError *e = (TsError *)o;
  TsString *name = zelk_utf8_decode((const unsigned char *)e->cls.name, strlen(e->cls.name), false);
  if (!has_message(e)) return name;
  return zelk_str_concat(zelk_str_concat(name, &str_colon_space), e->message);
}

static TsValue error_value(const char *kind, TsString *message) {
  TsError *e = zelk_gc_alloc(sizeof(TsError), true);
  e->cls.name = kind;
  e->cls.base = NULL;
  e->cls.vtable = NULL;
  e->cls.to_string = error_to_string;
  e->shape.count = 0;
  e->shape.fields = NULL;
  e->shape.cls = &e->cls;
  e->base.shape = &e->shape;
  e->message = message;
  return zelk_box_obj(&e->base);
}

static void print_uncaught(TsValue v) {
  if (v.tag == ZELK_TAG_OBJECT && v.u.obj->shape->cls != NULL) {
    const TsClass *cls = v.u.obj->shape->cls;
    if (cls->to_string == error_to_string && has_message((TsError *)v.u.obj)) {
      size_t len;
      char *text = zelk_utf8_encode(((TsError *)v.u.obj)->message, &len);
      fprintf(stderr, "error: Uncaught %s: %s\n", cls->name, text);
    } else {
      fprintf(stderr, "error: Uncaught %s\n", cls->name);
    }
    return;
  }
  size_t len;
  switch (v.tag) {
  case ZELK_TAG_UNDEFINED:
  case ZELK_TAG_NULL:
  case ZELK_TAG_NUMBER:
  case ZELK_TAG_BOOLEAN:
    fprintf(stderr, "error: Uncaught %s\n", zelk_utf8_encode(zelk_str_from_val(v), &len));
    return;
  case ZELK_TAG_STRING:
    fprintf(stderr, "error: Uncaught \"%s\"\n", zelk_utf8_encode(v.u.str, &len));
    return;
  default:
    fprintf(stderr, "error: Uncaught %s\n", zelk_utf8_encode(zelk_typeof(v), &len));
  }
}

_Noreturn void zelk_throw_value(TsValue v) {
  TsHandler *h = zelk_handler;
  if (h == NULL) {
    zelk_out_flush();
    print_uncaught(v);
    exit(1);
  }
  zelk_handler = h->prev;
  h->value = v;
  longjmp(h->buf, 1);
}

_Noreturn void zelk_throw(const char *kind, const char *message) {
  zelk_throw_value(
      error_value(kind, zelk_utf8_decode((const unsigned char *)message, strlen(message), false)));
}

_Noreturn void zelk_throw_error(TsString *message) { zelk_throw_value(error_value("Error", message)); }

_Noreturn void zelk_internal_error(const char *what) {
  zelk_out_flush();
  fprintf(stderr, "zelk: internal error: %s\n", what);
  abort();
}

_Noreturn void zelk_unreachable(void) { zelk_internal_error("no case of an exhaustive switch matched"); }

static uintptr_t stack_top;
static uintptr_t stack_bottom;
static char alt_stack[65536];

static void on_segv(int sig, siginfo_t *info, void *context) {
  (void)sig;
  (void)context;
  uintptr_t addr = (uintptr_t)info->si_addr;
  if (addr < stack_top && (stack_bottom == 0 || addr + (1u << 20) >= stack_bottom)) {
    zelk_out_flush();
    static const char msg[] = "error: Uncaught RangeError: Maximum call stack size exceeded\n";
    ssize_t n = write(2, msg, sizeof msg - 1);
    (void)n;
    _exit(1);
  }
  signal(SIGSEGV, SIG_DFL);
}

void zelk_install_stack_overflow_handler(void) {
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
    fputs("zelk: cannot install the stack overflow handler\n", stderr);
    exit(2);
  }
}
