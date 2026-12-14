#include "internal.h"

int main(int argc, char **argv) {
  host_init(argc, argv);
  GC_INIT();
  GC_set_warn_proc(GC_ignore_warn_proc);
  install_stack_overflow_handler();
  zelk_main();
  out_flush();
  return 0;
}
