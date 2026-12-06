// tsac runtime: host operations, the intrinsic functions (src/checker/intrinsics.ts)
// Declares pipe2, which creates pipes that are closed on exec
#define _GNU_SOURCE
#include "internal.h"

#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

static int saved_argc;
static char **saved_argv;

// The time origin of performance.now(): the start of the process
static struct timespec time_origin;

void tsac_host_init(int argc, char **argv) {
  saved_argc = argc;
  saved_argv = argv;
  clock_gettime(CLOCK_MONOTONIC, &time_origin);
}

double tsac_sys_now_micros(void) {
  struct timespec now;
  clock_gettime(CLOCK_MONOTONIC, &now);
  return (double)(now.tv_sec - time_origin.tv_sec) * 1e6 + (double)(now.tv_nsec - time_origin.tv_nsec) / 1e3;
}

void tsac_sys_write(TsString *text) {
  size_t len;
  char *data = tsac_utf8_encode(text, &len);
  tsac_out_bytes(data, len);
}

// The UTF-8 encoding of a path; NULL when it contains a NUL character, which no file name can contain
// (Deno then throws an exception)
static char *encode_path(TsString *s) {
  size_t len;
  char *p = tsac_utf8_encode(s, &len);
  return strlen(p) == len ? p : NULL;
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
  TsString *s = tsac_utf8_decode(buf, len, false);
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
  char *data = tsac_utf8_encode(text, &len);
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
    TsString *s = tsac_utf8_decode((const unsigned char *)arg, strlen(arg), false);
    if (s == NULL) tsac_throw("RangeError", "Invalid string length");
    TSAC_ARR_DATA(a, TsString *)[i] = s;
  }
  return a;
}

void tsac_sys_print_err(TsString *text) {
  // Deno writes stdout and stderr without buffering, so earlier output to stdout comes first
  tsac_out_flush();
  size_t len;
  char *data = tsac_utf8_encode(text, &len);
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
  tsac_out_flush();
  exit(narrow);
}

TsString *tsac_sys_current_directory(void) {
  size_t cap = 256;
  for (;;) {
    char *buf = tsac_gc_alloc(cap, false);
    if (getcwd(buf, cap) != NULL) {
      TsString *s = tsac_utf8_decode((const unsigned char *)buf, strlen(buf), false);
      if (s == NULL) tsac_throw("RangeError", "Invalid string length");
      return s;
    }
    if (errno != ERANGE) {
      // Deno does not start when the current directory cannot be read
      int e = errno;
      tsac_out_flush();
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
  char *message = tsac_gc_alloc(n, false);
  snprintf(message, n, "Failed to spawn '%s': %s", program, detail);
  tsac_throw(kind, message);
}

// Removes the "." and ".." segments and repeated slashes of the absolute path p, as Deno does with the
// path of a program before it spawns it
static char *normalize_path(const char *p) {
  size_t n = strlen(p);
  char *out = tsac_gc_alloc(n + 2, false);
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
  char *c = tsac_utf8_encode(cmd, &len);
  if (strchr(c, '/') != NULL) {
    if (strlen(c) != len) spawn_error("TypeError", "<string-with-nul>", "nul byte found in provided data");
    if (c[0] == '/') return normalize_path(c);
    TsString *cwd = tsac_sys_current_directory();
    size_t cwd_len;
    char *dir = tsac_utf8_encode(cwd, &cwd_len);
    char *joined = tsac_gc_alloc(cwd_len + len + 2, false);
    snprintf(joined, cwd_len + len + 2, "%s/%s", dir, c);
    return normalize_path(joined);
  }
  const char *path = getenv("PATH");
  if (strlen(c) == len && len > 0 && path != NULL) {
    const char *p = path;
    for (;;) {
      const char *end = strchr(p, ':');
      size_t dir_len = end == NULL ? strlen(p) : (size_t)(end - p);
      char *candidate = tsac_gc_alloc(dir_len + len + 3, false);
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
      tsac_internal_error("poll failed while reading the output of a command");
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
  char **argv = tsac_gc_alloc(((size_t)args->len + 2) * sizeof(char *), true);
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
  r.out = tsac_utf8_decode(bufs[0], lens[0], true);
  r.err = tsac_utf8_decode(bufs[1], lens[1], true);
  free(bufs[0]);
  free(bufs[1]);
  if (r.out == NULL || r.err == NULL) tsac_throw("RangeError", "Invalid string length");
  return r;
}
