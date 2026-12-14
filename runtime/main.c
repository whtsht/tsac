#include "internal.h"

int main(int argc, char **argv) {
  zelk_host_init(argc, argv);
  GC_INIT();
  GC_set_warn_proc(GC_ignore_warn_proc);
  zelk_install_stack_overflow_handler();
  zelk_main();
  zelk_out_flush();
  return 0;
}
