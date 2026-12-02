/* adam-posix: the process guard and the pseudoterminal for Linux and macOS, in one program.
 * It does what guard.py and terminal.py do (which remain as the fallback where this is not built),
 * without Python. The law it keeps is at the top of desktop/host/processes.cjs; the reasons for
 * each choice are in desktop/runtime/PLATFORMS.md.
 *
 *   adam-posix guard COMMAND [ARG...]
 *       Starts COMMAND as its child and stays its parent. The whole tree ends, and this exits with
 *       COMMAND's exit code, when COMMAND exits, when this is asked to stop (SIGTERM, SIGINT,
 *       SIGHUP), or when Adam is gone (its pid is in ADAM_GUARD_PARENT).
 *
 *   adam-posix pty ROWS COLUMNS SHELL [COMMAND]
 *       Runs SHELL interactively (or COMMAND through /bin/sh) on a new pseudoterminal, as a tree
 *       guarded the same way. Prints "ready" on stderr, relays the terminal on stdout, and reads
 *       frames on stdin, the same ones adam-win.exe reads on Windows:
 *           'i' u32 length, bytes    input for the terminal
 *           'r' u16 rows, u16 columns
 *           's'                      stop
 *       (integers little-endian). Stdin closing is a stop too.
 *
 * What holds the tree:
 *   Linux   this is a child subreaper, so an orphan at any depth becomes its child, and it gets
 *           SIGTERM when its parent dies (PR_SET_PDEATHSIG). The tree is its descendants.
 *   macOS   has neither. The tree is its descendants, its own process group when it leads one
 *           (Adam starts it so), and every group a descendant has been seen in: an orphan is
 *           reparented to launchd but keeps its group. It looks ten times a second. A process
 *           that leaves for a new session and loses its parent between two looks escapes.
 *   ADAM_GUARD_PORTABLE=1 makes Linux behave as macOS (no subreaper, no parent-death signal), so
 *   the tests check that half where there is no Mac. Only the reading of the process table
 *   differs then: /proc on Linux, sysctl on macOS.
 */
#define _GNU_SOURCE
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/select.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <termios.h>
#include <time.h>
#include <unistd.h>
#ifdef __linux__
#include <sys/prctl.h>
#endif
#ifdef __APPLE__
#include <sys/sysctl.h>
#ifndef SZOMB
#define SZOMB 5
#endif
#endif

#define QUEUE_MAX (128 * 1024)
#define GROUPS_MAX 256

typedef struct { pid_t pid, ppid, pgid; char in; } Proc;

static Proc *procs;
static size_t nprocs, capprocs;
static int portable;                 /* no subreaper and no parent-death signal: keep the tree by group */
static pid_t groups[GROUPS_MAX];     /* portable: the groups the tree has been seen in */
static int ngroups;
static int wake[2];                  /* a byte arrives here with each signal */
static volatile sig_atomic_t stopped;

static double now(void) {
  struct timespec t;
  clock_gettime(CLOCK_MONOTONIC, &t);
  return (double)t.tv_sec + (double)t.tv_nsec / 1e9;
}
static void nap(double seconds) {
  struct timespec t = { (time_t)seconds, (long)((seconds - (double)(time_t)seconds) * 1e9) };
  nanosleep(&t, NULL);
}

/* ---- the process table: every live process but this one, zombies left out ------------------- */
static void add_proc(pid_t pid, pid_t ppid, pid_t pgid) {
  if (pid == getpid()) return;
  if (nprocs == capprocs) {
    size_t cap = capprocs ? capprocs * 2 : 512;
    Proc *grown = realloc(procs, cap * sizeof(Proc));
    if (!grown) return;
    procs = grown;
    capprocs = cap;
  }
  procs[nprocs++] = (Proc){ pid, ppid, pgid, 0 };
}

#ifdef __APPLE__
static void read_table(void) {
  int mib[3] = { CTL_KERN, KERN_PROC, KERN_PROC_ALL };
  size_t size = 0;
  nprocs = 0;
  if (sysctl(mib, 3, NULL, &size, NULL, 0) != 0) return;
  size += size / 4 + 16 * sizeof(struct kinfo_proc); /* processes started since the size was asked */
  struct kinfo_proc *list = malloc(size);
  if (!list) return;
  if (sysctl(mib, 3, list, &size, NULL, 0) == 0)
    for (size_t i = 0; i < size / sizeof(struct kinfo_proc); i++)
      if (list[i].kp_proc.p_stat != SZOMB && list[i].kp_proc.p_pid > 0)
        add_proc(list[i].kp_proc.p_pid, list[i].kp_eproc.e_ppid, list[i].kp_eproc.e_pgid);
  free(list);
}
#else
static void read_table(void) {
  nprocs = 0;
  DIR *dir = opendir("/proc");
  if (!dir) return;
  for (struct dirent *entry; (entry = readdir(dir));) {
    char *end;
    long pid = strtol(entry->d_name, &end, 10);
    if (*end || pid <= 0) continue;
    char file[64], text[1024];
    snprintf(file, sizeof file, "/proc/%ld/stat", pid);
    int fd = open(file, O_RDONLY | O_CLOEXEC);
    if (fd < 0) continue;
    ssize_t got = read(fd, text, sizeof text - 1);
    close(fd);
    if (got <= 0) continue;
    text[got] = 0;
    /* "pid (name) state ppid pgrp ...": the name may hold anything, so read from the last ')'. */
    char *after = strrchr(text, ')');
    char state;
    int ppid, pgid;
    if (!after || sscanf(after + 1, " %c %d %d", &state, &ppid, &pgid) != 3 || state == 'Z') continue;
    add_proc((pid_t)pid, ppid, pgid);
  }
  closedir(dir);
}
#endif

static int in_groups(pid_t pgid) {
  for (int i = 0; i < ngroups; i++) if (groups[i] == pgid) return 1;
  return 0;
}
static void note_group(pid_t *list, int *count, pid_t pgid) {
  for (int i = 0; i < *count; i++) if (list[i] == pgid) return;
  if (*count < GROUPS_MAX) list[(*count)++] = pgid;
}

/* Marks the tree in the table (Proc.in) and answers how many processes it has. */
static size_t tree(void) {
  pid_t me = getpid();
  size_t count = 0;
  read_table();
  /* Descendants: whoever has this process, or a marked one, as its parent. */
  for (int changed = 1; changed;) {
    changed = 0;
    for (size_t i = 0; i < nprocs; i++) {
      if (procs[i].in) continue;
      int below = procs[i].ppid == me;
      for (size_t j = 0; !below && j < nprocs; j++) below = procs[j].in && procs[j].pid == procs[i].ppid;
      if (below) { procs[i].in = 1; changed = 1; count++; }
    }
  }
  if (!portable) return count;
  /* Without a subreaper: also whoever is in a group the tree is in, or was seen in. A group this
   * process is in without leading it is its parent's, and never part of the tree. */
  pid_t mine = getpgrp();
  int leader = mine == me;
  if (leader) note_group(groups, &ngroups, mine);
  for (size_t i = 0; i < nprocs; i++)
    if (procs[i].in && (leader || procs[i].pgid != mine)) note_group(groups, &ngroups, procs[i].pgid);
  pid_t kept[GROUPS_MAX];
  int nkept = 0;
  if (leader) note_group(kept, &nkept, mine);
  for (size_t i = 0; i < nprocs; i++) {
    if (!procs[i].in && in_groups(procs[i].pgid)) { procs[i].in = 1; count++; }
    /* A group with nobody left is forgotten: its number may be given to someone else. */
    if (procs[i].in && (leader || procs[i].pgid != mine)) note_group(kept, &nkept, procs[i].pgid);
  }
  memcpy(groups, kept, sizeof kept);
  ngroups = nkept;
  return count;
}
static void signal_tree(int number) {
  for (size_t i = 0; i < nprocs; i++) if (procs[i].in) kill(procs[i].pid, number);
}

/* Collects every exited child; notes the wait status of `keep` if it was among them. */
static void reap(pid_t keep, int *status, int *have) {
  for (;;) {
    int value;
    pid_t pid = waitpid(-1, &value, WNOHANG);
    if (pid <= 0) return;
    if (pid == keep) { *status = value; *have = 1; }
  }
}

/* Ends the whole tree: SIGTERM, a moment to finish, then SIGKILL until nothing is left. */
static void kill_all(double grace, pid_t keep, int *status, int *have) {
  tree();
  signal_tree(SIGTERM);
  for (double deadline = now() + grace; now() < deadline;) {
    reap(keep, status, have);
    if (!tree()) return;
    nap(0.02);
  }
  for (int i = 0; i < 500; i++) {
    if (!tree()) break;
    signal_tree(SIGKILL);
    reap(keep, status, have);
    nap(0.01);
  }
  reap(keep, status, have);
}

static int exit_code(int have, int status) {
  if (!have) return 1;
  if (WIFEXITED(status)) return WEXITSTATUS(status);
  if (WIFSIGNALED(status)) return 128 + WTERMSIG(status);
  return 1;
}

/* ---- signals: each one wakes the loop through a pipe ----------------------------------------- */
static const int STOP_SIGNALS[] = { SIGTERM, SIGINT, SIGHUP };
static void on_signal(int number) {
  int saved = errno;
  if (number != SIGCHLD) stopped = 1;
  if (write(wake[1], "x", 1) < 0) { /* the pipe is full: the loop is waking anyway */ }
  errno = saved;
}
static void cloexec_nonblock(int fd) {
  fcntl(fd, F_SETFD, FD_CLOEXEC);
  fcntl(fd, F_SETFL, fcntl(fd, F_GETFL) | O_NONBLOCK);
}
static void take_signals(void) {
  if (pipe(wake) != 0) { perror("adam-posix: pipe"); exit(1); }
  cloexec_nonblock(wake[0]);
  cloexec_nonblock(wake[1]);
  struct sigaction action;
  memset(&action, 0, sizeof action);
  action.sa_handler = on_signal;
  sigemptyset(&action.sa_mask);
  sigaction(SIGCHLD, &action, NULL);
  for (size_t i = 0; i < sizeof STOP_SIGNALS / sizeof *STOP_SIGNALS; i++) sigaction(STOP_SIGNALS[i], &action, NULL);
  signal(SIGPIPE, SIG_IGN); /* Adam closing its end is read as an error, not a death */
}
/* In the child, before the command: what was taken or ignored here is the command's own again. */
static void release_signals(void) {
  signal(SIGCHLD, SIG_DFL);
  signal(SIGPIPE, SIG_DFL);
  for (size_t i = 0; i < sizeof STOP_SIGNALS / sizeof *STOP_SIGNALS; i++) signal(STOP_SIGNALS[i], SIG_DFL);
}
static void drain_wake(void) {
  char bytes[64];
  while (read(wake[0], bytes, sizeof bytes) > 0) {}
}

/* Becomes the tree's keeper, and answers the parent to watch: Adam passes its own pid, so a parent
 * that died before this started is noticed too. */
static pid_t protect(void) {
  const char *given = getenv("ADAM_GUARD_PARENT");
  pid_t expected = given ? (pid_t)atol(given) : 0;
  if (expected <= 0) expected = getppid();
  /* What systemd-run needed and the command was not given. */
  const char *unset = getenv("ADAM_GUARD_UNSET");
  if (unset && *unset) {
    char *names = strdup(unset);
    for (char *name = names ? strtok(names, ",") : NULL; name; name = strtok(NULL, ",")) unsetenv(name);
    free(names);
  }
  const char *asked = getenv("ADAM_GUARD_PORTABLE");
  portable = asked && !strcmp(asked, "1");
  unsetenv("ADAM_GUARD_PARENT");
  unsetenv("ADAM_GUARD_UNSET");
  unsetenv("ADAM_GUARD_PORTABLE");
#ifdef __linux__
  if (!portable) {
    prctl(PR_SET_CHILD_SUBREAPER, 1, 0, 0, 0);
    prctl(PR_SET_PDEATHSIG, SIGTERM, 0, 0, 0);
  }
#else
  portable = 1;
#endif
  return expected;
}
/* How long the loop sleeps between looks: the parent check, and without a subreaper the look at
 * the table that keeps the groups known. */
static double tick(void) { return portable ? 0.1 : 0.25; }
static void watch(void) { if (portable) tree(); }

static void wait_for(fd_set *reads, fd_set *writes, int top, double seconds) {
  struct timeval timeout = { (time_t)seconds, (suseconds_t)((seconds - (double)(time_t)seconds) * 1e6) };
  if (select(top + 1, reads, writes, NULL, &timeout) < 0) {
    FD_ZERO(reads);
    if (writes) FD_ZERO(writes);
  }
}

/* ---- guard ----------------------------------------------------------------------------------- */
static int guard(char **argv) {
  pid_t expected = protect();
  take_signals();
  pid_t pid = fork();
  if (pid < 0) { perror("guard: fork"); return 1; }
  if (pid == 0) {
    release_signals();
    execvp(argv[0], argv);
    fprintf(stderr, "guard: %s: %s\n", argv[0], strerror(errno));
    _exit(127);
  }
  /* The guard holds no end of the command's stdin or stdout: those belong to it alone. */
  int null = open("/dev/null", O_RDWR);
  if (null >= 0) { dup2(null, 0); dup2(null, 1); if (null > 2) close(null); }
  int status = 0, have = 0;
  for (;;) {
    if (!stopped) {
      fd_set reads;
      FD_ZERO(&reads);
      FD_SET(wake[0], &reads);
      wait_for(&reads, NULL, wake[0], tick());
    }
    drain_wake();
    reap(pid, &status, &have);
    if (have || stopped || getppid() != expected) {
      kill_all(0.5, pid, &status, &have);
      return exit_code(have, status);
    }
    watch();
  }
}

/* ---- pty ------------------------------------------------------------------------------------- */
static void resize(int fd, int rows, int columns) {
  struct winsize size = { (unsigned short)rows, (unsigned short)columns, 0, 0 };
  ioctl(fd, TIOCSWINSZ, &size);
}
static int write_all(int fd, const unsigned char *data, size_t length) {
  while (length) {
    ssize_t wrote = write(fd, data, length);
    if (wrote < 0) { if (errno == EINTR) continue; return -1; }
    data += wrote;
    length -= (size_t)wrote;
  }
  return 0;
}

static int terminal(int rows, int columns, const char *shell, const char *command) {
  pid_t expected = protect();
  take_signals();
  int master = posix_openpt(O_RDWR | O_NOCTTY);
  const char *name = master >= 0 && grantpt(master) == 0 && unlockpt(master) == 0 ? ptsname(master) : NULL;
  if (!name) { fprintf(stderr, "no pseudoterminal: %s\n", strerror(errno)); return 1; }
  char *slave_name = strdup(name);
  fcntl(master, F_SETFD, FD_CLOEXEC);
  resize(master, rows, columns);
  /* Closed by the shell's exec: "ready" is said only then. Said earlier, a resize Adam sends at
   * once could arrive before the child sets the terminal's first size, and be undone by it. */
  int started[2];
  if (pipe(started) != 0) { fprintf(stderr, "pipe: %s\n", strerror(errno)); return 1; }
  fcntl(started[0], F_SETFD, FD_CLOEXEC);
  fcntl(started[1], F_SETFD, FD_CLOEXEC);
  pid_t pid = fork();
  if (pid < 0) { fprintf(stderr, "fork: %s\n", strerror(errno)); return 1; }
  if (pid == 0) {
    release_signals();
    close(started[0]);
    setsid();
    int slave = open(slave_name, O_RDWR);
    if (slave < 0) _exit(125);
    ioctl(slave, TIOCSCTTY, 0);
    resize(slave, rows, columns);
    dup2(slave, 0); dup2(slave, 1); dup2(slave, 2);
    if (slave > 2) close(slave);
    if (command) execl("/bin/sh", "/bin/sh", "-c", command, (char *)NULL);
#ifdef __APPLE__
    /* A login shell, as in Terminal: an app started from Finder has no PATH to hand down. */
    else execl(shell, shell, "-i", "-l", (char *)NULL);
#else
    else execl(shell, shell, "-i", (char *)NULL);
#endif
    fprintf(stderr, "%s: %s\n", command ? "/bin/sh" : shell, strerror(errno));
    _exit(127);
  }
  free(slave_name);
  close(started[1]);
  for (char byte;;) {   /* until the child has the terminal and runs the shell, or is gone */
    ssize_t got = read(started[0], &byte, 1);
    if (got == 0 || (got < 0 && errno != EINTR)) break;
  }
  close(started[0]);
  if (write_all(2, (const unsigned char *)"ready\n", 6) != 0) { /* Adam is gone: the loop notices */ }
  fcntl(master, F_SETFL, fcntl(master, F_GETFL) | O_NONBLOCK);

  static unsigned char frames[QUEUE_MAX + 5 + 65536], pending[QUEUE_MAX], output[65536];
  size_t nframes = 0, npending = 0;
  int status = 0, have = 0, stopping = 0, got_output = 0;
  double ended_at = -1;
  while (!stopping) {
    /* Orphans of the session are this bridge's children on Linux: collect them as they end. */
    reap(pid, &status, &have);
    if (stopped || getppid() != expected) break;
    watch();
    /* The shell itself has ended: the session is over, whatever it left running. Its hang-up
     * usually closes the terminal too, but a background job that still holds the terminal open
     * must not keep the session alive: read what is left for a moment, then end. */
    if (have) {
      if (ended_at < 0) ended_at = now();
      else if (!got_output || now() - ended_at > 0.5) break;
    }
    got_output = 0;
    fd_set reads, writes;
    FD_ZERO(&reads);
    FD_ZERO(&writes);
    FD_SET(master, &reads);
    FD_SET(0, &reads);
    FD_SET(wake[0], &reads);
    if (npending) FD_SET(master, &writes);
    wait_for(&reads, &writes, master > wake[0] ? master : wake[0], have ? 0.05 : tick());
    drain_wake();
    if (FD_ISSET(master, &reads)) {
      ssize_t got = read(master, output, sizeof output);
      if (got > 0) {
        got_output = 1;
        if (write_all(1, output, (size_t)got) != 0) break;
      } else if (got == 0 || (errno != EAGAIN && errno != EWOULDBLOCK && errno != EINTR)) break; /* EIO: hung up */
    }
    if (npending && FD_ISSET(master, &writes)) {
      ssize_t wrote = write(master, pending, npending);
      if (wrote > 0) { memmove(pending, pending + wrote, npending - (size_t)wrote); npending -= (size_t)wrote; }
    }
    if (FD_ISSET(0, &reads)) {
      ssize_t got = read(0, frames + nframes, 65536);
      if (got < 0 && errno == EINTR) continue;
      if (got <= 0) break; /* Adam closed its end */
      nframes += (size_t)got;
      size_t at = 0;
      while (at < nframes && !stopping) {
        unsigned char kind = frames[at];
        if (kind == 's') { stopping = 1; break; }
        if (kind != 'i' && kind != 'r') { stopping = 1; break; }
        if (nframes - at < 5) break;
        if (kind == 'r') {
          resize(master, frames[at + 1] | frames[at + 2] << 8, frames[at + 3] | frames[at + 4] << 8);
          at += 5;
          continue;
        }
        size_t length = (size_t)frames[at + 1] | (size_t)frames[at + 2] << 8 | (size_t)frames[at + 3] << 16 | (size_t)frames[at + 4] << 24;
        if (length > QUEUE_MAX) { stopping = 1; break; }
        if (nframes - at < 5 + length) break;
        if (npending + length > QUEUE_MAX) { if (write_all(2, (const unsigned char *)"Terminal input queue is full\n", 29) != 0) {} }
        else { memcpy(pending + npending, frames + at + 5, length); npending += length; }
        at += 5 + length;
      }
      memmove(frames, frames + at, nframes - at);
      nframes -= at;
    }
  }
  /* The shell hangs up with its terminal; it has half a second to go, then the whole tree is
   * ended (its background jobs too, and whatever escaped its session). */
  close(master);
  for (int i = 0; i < 20 && !have; i++) {
    reap(pid, &status, &have);
    if (!have) nap(0.025);
  }
  kill_all(0.2, pid, &status, &have);
  if (!have) { have = 1; if (waitpid(pid, &status, 0) != pid) status = 0; }
  return exit_code(have, status);
}

int main(int argc, char **argv) {
  if (argc >= 3 && !strcmp(argv[1], "guard")) return guard(argv + 2);
  if ((argc == 5 || argc == 6) && !strcmp(argv[1], "pty")) {
    int rows = atoi(argv[2]), columns = atoi(argv[3]);
    if (rows > 0 && rows <= 1000 && columns > 0 && columns <= 1000) return terminal(rows, columns, argv[4], argc == 6 ? argv[5] : NULL);
  }
  fprintf(stderr, "usage: adam-posix guard COMMAND [ARG...] | adam-posix pty ROWS COLUMNS SHELL [COMMAND]\n");
  return 2;
}
