#include "internal.h"

#include <signal.h>
#include <sys/resource.h>
#include <unistd.h>

TsHandler *tsac_handler;
TsValue tsac_exception;

// An Error, a RangeError or another error that the runtime throws. It has no properties that a static
// type can name.
typedef struct TsError {
  TsObject base;
  const char *name;
  TsString *message;
} TsError;

static const TsClass error_class = {"Error", NULL, NULL, NULL};
static const TsShape error_shape = {0, NULL, &error_class};

static _Noreturn void uncaught(TsValue v) {
  tsac_out_flush();
  fputs("error: Uncaught ", stderr);
  size_t len;
  switch (v.tag) {
  case TSAC_TAG_OBJECT:
    if (v.u.obj->shape == &error_shape) {
      TsError *e = (TsError *)v.u.obj;
      fputs(e->name, stderr);
      if (e->message->len > 0) fprintf(stderr, ": %s", tsac_utf8_encode(e->message, &len));
    } else {
      const TsClass *cls = v.u.obj->shape->cls;
      fputs(cls == NULL ? "[object Object]" : cls->name, stderr);
    }
    break;
  case TSAC_TAG_STRING:
    fprintf(stderr, "\"%s\"", tsac_utf8_encode(v.u.str, &len));
    break;
  case TSAC_TAG_ARRAY:
    fputs("[Array]", stderr);
    break;
  case TSAC_TAG_MAP:
    fputs("Map", stderr);
    break;
  case TSAC_TAG_FUNCTION:
    fputs("[Function]", stderr);
    break;
  default:
    fputs(tsac_utf8_encode(tsac_str_from_val(v), &len), stderr);
  }
  fputc('\n', stderr);
  exit(1);
}

_Noreturn void tsac_throw_value(TsValue v) {
  TsHandler *h = tsac_handler;
  if (h == NULL) uncaught(v);
  tsac_exception = v;
  _longjmp(h->buf, 1);
}

static _Noreturn void throw_error(const char *name, TsString *message) {
  TsError *e = tsac_gc_alloc(sizeof(TsError), true);
  e->base.shape = &error_shape;
  e->name = name;
  e->message = message;
  tsac_throw_value(tsac_box_obj(&e->base));
}

_Noreturn void tsac_throw(const char *kind, const char *message) {
  TsString *m = tsac_utf8_decode((const unsigned char *)message, strlen(message), false);
  throw_error(kind, m == NULL ? &tsac_str_empty : m);
}

_Noreturn void tsac_throw_error(TsString *message) {
  throw_error("Error", message == NULL ? &tsac_str_empty : message);
}

// A failed check that JavaScript does not make, such as an 'as' check: it ends the process, and a catch
// block cannot handle it.
_Noreturn void tsac_fatal(const char *kind, const char *message) {
  tsac_out_flush();
  fprintf(stderr, "error: Uncaught %s: %s\n", kind, message);
  exit(1);
}

_Noreturn void tsac_internal_error(const char *what) {
  tsac_out_flush();
  fprintf(stderr, "tsac: internal error: %s\n", what);
  abort();
}

_Noreturn void tsac_unreachable(void) { tsac_internal_error("no case of an exhaustive switch matched"); }

static uintptr_t stack_top;
static uintptr_t stack_bottom;
static char alt_stack[65536];

static void on_segv(int sig, siginfo_t *info, void *context) {
  (void)sig;
  (void)context;
  uintptr_t addr = (uintptr_t)info->si_addr;
  if (addr < stack_top && (stack_bottom == 0 || addr + (1u << 20) >= stack_bottom)) {
    tsac_out_flush();
    static const char msg[] = "error: Uncaught RangeError: Maximum call stack size exceeded\n";
    ssize_t n = write(2, msg, sizeof msg - 1);
    (void)n;
    _exit(1);
  }
  signal(SIGSEGV, SIG_DFL);
}

void tsac_install_stack_overflow_handler(void) {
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
