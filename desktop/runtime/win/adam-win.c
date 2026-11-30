/* adam-win.exe: the Windows half of the process law (desktop/host/processes.cjs), and the
 * Windows pseudoterminal. It is what guard.py and terminal.py are on Linux; see
 * desktop/runtime/PLATFORMS.md for why it exists and what it can and cannot guarantee.
 *
 * Adam starts it with everything in environment variables, so no command line is parsed here:
 *   ADAM_GUARD_MODE     "guard" or "pty"
 *   ADAM_GUARD_PARENT   Adam's process id; the helper ends its tree when that process ends
 *   ADAM_GUARD_COMMAND  the complete Windows command line of the command (quoted by Adam)
 *   ADAM_PTY_ROWS, ADAM_PTY_COLUMNS   the terminal's size (pty mode)
 * The helper removes them from its environment before the command starts, so the command does not
 * inherit them.
 *
 * The command runs in a Job Object of the helper's own with JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE and
 * no breakaway. Every process the command starts, at any depth, is in the job (Windows puts a
 * child in its parent's jobs), so nothing below it can leave. The command is created suspended
 * and put in the job before it runs its first instruction. The whole job is ended, and the helper
 * exits with the command's exit code, when
 *   - the command exits (whatever it left running dies with it),
 *   - Adam asks it to stop (guard mode: a byte on stdio 3, or that pipe closing; pty mode: a stop
 *     frame on stdin, or stdin closing), after a grace period: guard mode sends CTRL_BREAK to its
 *     console, pty mode closes the pseudoconsole (its processes get CTRL_CLOSE_EVENT),
 *   - Adam's process ends, however it ends (the helper waits on a handle to it), or
 *   - the helper itself is killed: the kernel closes its handle to the job, and closing the last
 *     handle of a kill-on-close job kills every process in it.
 *
 * pty mode: stdin carries frames from Adam: 'i' u32 length bytes (input), 'r' u16 rows u16
 * columns (resize), 's' (stop); all integers little-endian. stdout carries the terminal's output
 * as it comes, stderr one line: "ready" once the command runs, else the reason it could not start.
 *
 * Build: node desktop/runtime/win/build.cjs (clang and lld; see that file).
 */
#define WIN32_LEAN_AND_MEAN
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0A00
#endif
#include <windows.h>

#ifndef PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE
#define PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE 0x00020016
#endif
#ifndef PROC_THREAD_ATTRIBUTE_HANDLE_LIST
#define PROC_THREAD_ATTRIBUTE_HANDLE_LIST 0x00020002
#endif

typedef HRESULT (WINAPI *CreatePseudoConsoleFn)(COORD, HANDLE, HANDLE, DWORD, HPCON *);
typedef HRESULT (WINAPI *ResizePseudoConsoleFn)(HPCON, COORD);
typedef void (WINAPI *ClosePseudoConsoleFn)(HPCON);

#define GRACE_MS 500
#define EXIT_STOPPED 1

/* No C runtime, so no memset and memcpy (-fno-builtin keeps the compiler from asking for them). */
static void zero(void *target, SIZE_T size) {
  volatile unsigned char *p = target;
  while (size--) *p++ = 0;
}
static void copy(void *target, const void *source, SIZE_T size) {
  volatile unsigned char *p = target;
  const unsigned char *q = source;
  while (size--) *p++ = *q++;
}

static HANDLE heap;
static HANDLE job;
static HANDLE parent;

static void say(const char *text) {
  DWORD written, length = 0;
  while (text[length]) length++;
  WriteFile(GetStdHandle(STD_ERROR_HANDLE), text, length, &written, NULL);
}
static void say_code(const char *text, DWORD code) {
  char digits[16];
  int at = 15;
  digits[at] = 0;
  do { digits[--at] = (char)('0' + code % 10); code /= 10; } while (code && at > 0);
  say(text);
  say(digits + at);
  say("\n");
}

/* An environment variable, read and then removed from this process's environment. */
static WCHAR *take(const WCHAR *name) {
  DWORD size = GetEnvironmentVariableW(name, NULL, 0);
  if (!size) return NULL;
  WCHAR *value = HeapAlloc(heap, 0, size * sizeof(WCHAR));
  if (!value || GetEnvironmentVariableW(name, value, size) >= size) return NULL;
  SetEnvironmentVariableW(name, NULL);
  return value;
}
static DWORD number(const WCHAR *text) {
  DWORD value = 0;
  if (!text) return 0;
  for (; *text >= L'0' && *text <= L'9'; text++) value = value * 10 + (DWORD)(*text - L'0');
  return value;
}
static BOOL same(const WCHAR *a, const WCHAR *b) {
  while (*a && *a == *b) a++, b++;
  return *a == *b;
}

/* The job every process of the tree goes in: killed whole when its last handle closes. */
static BOOL make_job(void) {
  JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits;
  zero(&limits, sizeof limits);
  limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_DIE_ON_UNHANDLED_EXCEPTION;
  job = CreateJobObjectW(NULL, NULL);
  return job && SetInformationJobObject(job, JobObjectExtendedLimitInformation, &limits, sizeof limits);
}
static DWORD running_in_job(void) {
  JOBOBJECT_BASIC_ACCOUNTING_INFORMATION accounting;
  if (!QueryInformationJobObject(job, JobObjectBasicAccountingInformation, &accounting, sizeof accounting, NULL)) return 0;
  return accounting.ActiveProcesses;
}
/* Wait up to ms for the job to empty on its own; then end what is left. No grace once Adam is gone. */
static void end_job(DWORD ms, UINT code) {
  for (DWORD waited = 0; waited < ms && running_in_job() && WaitForSingleObject(parent, 0) == WAIT_TIMEOUT; waited += 20) Sleep(20);
  TerminateJobObject(job, code);
}

/* Start the command suspended, put it in the job, then let it run. */
static BOOL start(WCHAR *command, STARTUPINFOEXW *info, BOOL inherit, DWORD flags, PROCESS_INFORMATION *process) {
  if (!CreateProcessW(NULL, command, NULL, NULL, inherit, flags | CREATE_SUSPENDED | CREATE_UNICODE_ENVIRONMENT | EXTENDED_STARTUPINFO_PRESENT,
                      NULL, NULL, &info->StartupInfo, process)) {
    say_code("adam-win: the command could not be started, Windows error ", GetLastError());
    return FALSE;
  }
  if (!AssignProcessToJobObject(job, process->hProcess)) {
    say_code("adam-win: the command could not be put in its job, Windows error ", GetLastError());
    TerminateProcess(process->hProcess, 126);
    return FALSE;
  }
  ResumeThread(process->hThread);
  CloseHandle(process->hThread);
  return TRUE;
}
static LPPROC_THREAD_ATTRIBUTE_LIST attributes(DWORD count) {
  SIZE_T size = 0;
  InitializeProcThreadAttributeList(NULL, count, 0, &size);
  LPPROC_THREAD_ATTRIBUTE_LIST list = HeapAlloc(heap, 0, size);
  if (!list || !InitializeProcThreadAttributeList(list, count, 0, &size)) return NULL;
  return list;
}

/* The helper ignores console control events (its handler, unlike SetConsoleCtrlHandler(NULL),
 * is not inherited by the command): a CTRL_BREAK it sends its tree must not end it first. */
static BOOL WINAPI ignore_control(DWORD event) { (void)event; return TRUE; }

/* guard mode: Adam's stop channel is stdio 3, a pipe libuv passes in the C runtime's slot of
 * STARTUPINFO (lpReserved2: int count, count flag bytes, count handles). */
static HANDLE stop_pipe(void) {
  STARTUPINFOW own;
  GetStartupInfoW(&own);
  if (!own.lpReserved2 || own.cbReserved2 < sizeof(int)) return NULL;
  const BYTE *blob = own.lpReserved2;
  int count;
  copy(&count, blob, sizeof count);
  if (count < 4 || own.cbReserved2 < sizeof(int) + (SIZE_T)count * (1 + sizeof(HANDLE))) return NULL;
  HANDLE pipe;
  copy(&pipe, blob + sizeof(int) + count + 3 * sizeof(HANDLE), sizeof pipe);
  if (pipe == INVALID_HANDLE_VALUE || !pipe) return NULL;
  SetHandleInformation(pipe, HANDLE_FLAG_INHERIT, 0);
  return pipe;
}
static HANDLE stop_event;
static DWORD WINAPI watch_stop(LPVOID pipe) {
  BYTE byte;
  DWORD read;
  ReadFile(pipe, &byte, 1, &read, NULL);   /* a byte, end of file or a broken pipe: all mean stop */
  SetEvent(stop_event);
  return 0;
}

static int guard(WCHAR *command) {
  HANDLE pipe = stop_pipe();
  SetConsoleCtrlHandler(ignore_control, TRUE);
  /* The command gets the helper's three standard handles and nothing else. */
  HANDLE std[3] = { GetStdHandle(STD_INPUT_HANDLE), GetStdHandle(STD_OUTPUT_HANDLE), GetStdHandle(STD_ERROR_HANDLE) };
  HANDLE passed[3];
  DWORD count = 0;
  for (int i = 0; i < 3; i++) {
    BOOL seen = FALSE;
    if (!std[i] || std[i] == INVALID_HANDLE_VALUE) continue;
    for (DWORD j = 0; j < count; j++) seen |= passed[j] == std[i];
    if (!seen) { SetHandleInformation(std[i], HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT); passed[count++] = std[i]; }
  }
  STARTUPINFOEXW info;
  zero(&info, sizeof info);
  info.StartupInfo.cb = sizeof info;
  info.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
  info.StartupInfo.hStdInput = std[0];
  info.StartupInfo.hStdOutput = std[1];
  info.StartupInfo.hStdError = std[2];
  info.lpAttributeList = count ? attributes(1) : NULL;
  if (count && (!info.lpAttributeList || !UpdateProcThreadAttribute(info.lpAttributeList, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST, passed, count * sizeof(HANDLE), NULL, NULL))) {
    say_code("adam-win: could not prepare the command's handles, Windows error ", GetLastError());
    return 125;
  }
  PROCESS_INFORMATION process;
  /* A process group of its own: the stop below reaches the command and what it starts, and nothing
     else on the console (a console the helper shares with the program that started Adam). */
  if (!start(command, &info, count > 0, CREATE_NEW_PROCESS_GROUP, &process)) return 127;
  /* The helper keeps no end of the command's standard streams: those are the command's alone. */
  for (DWORD j = 0; j < count; j++) CloseHandle(passed[j]);
  SetStdHandle(STD_INPUT_HANDLE, NULL);
  SetStdHandle(STD_OUTPUT_HANDLE, NULL);
  SetStdHandle(STD_ERROR_HANDLE, NULL);

  stop_event = CreateEventW(NULL, TRUE, FALSE, NULL);
  if (pipe) CloseHandle(CreateThread(NULL, 0, watch_stop, pipe, 0, NULL));
  HANDLE waits[3] = { process.hProcess, parent, stop_event };
  DWORD which = WaitForMultipleObjects(3, waits, FALSE, INFINITE);
  DWORD code = EXIT_STOPPED;
  if (which == WAIT_OBJECT_0) {
    GetExitCodeProcess(process.hProcess, &code);
    TerminateJobObject(job, EXIT_STOPPED);
  } else if (which == WAIT_OBJECT_0 + 2) {
    /* Asked to stop: CTRL_BREAK to the command's process group, a moment, then the job. */
    GenerateConsoleCtrlEvent(CTRL_BREAK_EVENT, process.dwProcessId);
    end_job(GRACE_MS, EXIT_STOPPED);
    if (WaitForSingleObject(process.hProcess, 0) == WAIT_OBJECT_0) GetExitCodeProcess(process.hProcess, &code);
  } else {
    TerminateJobObject(job, EXIT_STOPPED);   /* Adam is gone */
  }
  return (int)code;
}

/* pty mode */
static HPCON console;
static HANDLE terminal_in, terminal_out, output_done;
static ResizePseudoConsoleFn resize_console;

static DWORD WINAPI pump_output(LPVOID unused) {
  (void)unused;
  static BYTE buffer[65536];
  HANDLE out = GetStdHandle(STD_OUTPUT_HANDLE);
  DWORD read, written;
  BOOL writing = TRUE;
  /* The terminal is read to its end even when nobody takes the output any more (Adam gone, its
   * pipe broken): an undrained pseudoconsole blocks, and closing it would then never return. */
  while (ReadFile(terminal_out, buffer, sizeof buffer, &read, NULL) && read)
    if (writing && !WriteFile(out, buffer, read, &written, NULL)) writing = FALSE;
  SetEvent(output_done);
  return 0;
}
/* Closing the pseudoconsole can block (before Windows 11 24H2 it waits for its host to finish), so
 * it runs on a thread of its own: ending the job and exiting never wait for it. */
static ClosePseudoConsoleFn close_console;
static DWORD WINAPI close_terminal(LPVOID unused) {
  (void)unused;
  close_console(console);
  return 0;
}
static BOOL read_exactly(HANDLE from, void *target, DWORD size) {
  BYTE *p = target;
  DWORD read;
  while (size) {
    if (!ReadFile(from, p, size, &read, NULL) || !read) return FALSE;
    p += read;
    size -= read;
  }
  return TRUE;
}
static DWORD WINAPI pump_input(LPVOID unused) {
  (void)unused;
  static BYTE buffer[65536];
  HANDLE in = GetStdHandle(STD_INPUT_HANDLE);
  BYTE kind;
  DWORD written;
  while (read_exactly(in, &kind, 1)) {
    if (kind == 'i') {
      DWORD length;
      if (!read_exactly(in, &length, 4) || length > sizeof buffer || !read_exactly(in, buffer, length)) break;
      if (!WriteFile(terminal_in, buffer, length, &written, NULL)) break;
    } else if (kind == 'r') {
      WORD size[2];
      if (!read_exactly(in, size, sizeof size)) break;
      COORD coord = { (SHORT)size[1], (SHORT)size[0] };
      resize_console(console, coord);
    } else {
      break;   /* 's', or anything unknown: stop */
    }
  }
  SetEvent(stop_event);
  return 0;
}

static int pty(WCHAR *command, DWORD rows, DWORD columns) {
  HMODULE kernel = GetModuleHandleW(L"kernel32.dll");
  CreatePseudoConsoleFn create_console = (CreatePseudoConsoleFn)(void *)GetProcAddress(kernel, "CreatePseudoConsole");
  close_console = (ClosePseudoConsoleFn)(void *)GetProcAddress(kernel, "ClosePseudoConsole");
  resize_console = (ResizePseudoConsoleFn)(void *)GetProcAddress(kernel, "ResizePseudoConsole");
  if (!create_console || !close_console || !resize_console) {
    say("adam-win: this Windows has no pseudoconsole (ConPTY needs Windows 10 version 1809 or later)\n");
    return 125;
  }
  HANDLE console_in, console_out;
  if (!CreatePipe(&console_in, &terminal_in, NULL, 0) || !CreatePipe(&terminal_out, &console_out, NULL, 0)) {
    say_code("adam-win: could not create the terminal's pipes, Windows error ", GetLastError());
    return 125;
  }
  COORD size = { (SHORT)columns, (SHORT)rows };
  HRESULT result = create_console(size, console_in, console_out, 0, &console);
  if (FAILED(result)) {
    say_code("adam-win: could not create the pseudoconsole, HRESULT ", (DWORD)result);
    return 125;
  }
  CloseHandle(console_in);    /* the pseudoconsole holds its own */
  CloseHandle(console_out);

  STARTUPINFOEXW info;
  zero(&info, sizeof info);
  info.StartupInfo.cb = sizeof info;
  /* No standard handles of the helper's: the command's are the pseudoconsole's. */
  info.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
  info.lpAttributeList = attributes(1);
  if (!info.lpAttributeList || !UpdateProcThreadAttribute(info.lpAttributeList, 0, PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE, console, sizeof console, NULL, NULL)) {
    say_code("adam-win: could not attach the pseudoconsole, Windows error ", GetLastError());
    return 125;
  }
  PROCESS_INFORMATION process;
  if (!start(command, &info, FALSE, 0, &process)) return 127;

  stop_event = CreateEventW(NULL, TRUE, FALSE, NULL);
  output_done = CreateEventW(NULL, TRUE, FALSE, NULL);
  CloseHandle(CreateThread(NULL, 0, pump_output, NULL, 0, NULL));
  CloseHandle(CreateThread(NULL, 0, pump_input, NULL, 0, NULL));
  say("ready\n");

  HANDLE waits[3] = { process.hProcess, parent, stop_event };
  DWORD which = WaitForMultipleObjects(3, waits, FALSE, INFINITE);
  DWORD code = EXIT_STOPPED;
  if (which == WAIT_OBJECT_0 + 1) {
    TerminateJobObject(job, EXIT_STOPPED);   /* Adam is gone */
    return (int)code;
  }
  if (which == WAIT_OBJECT_0) GetExitCodeProcess(process.hProcess, &code);
  /* The terminal hangs up: its processes get CTRL_CLOSE_EVENT (on the closing thread, which may
   * block). The tree has its grace period, cut short if Adam goes meanwhile, and is then ended
   * whether or not the close has returned. */
  CloseHandle(CreateThread(NULL, 0, close_terminal, NULL, 0, NULL));
  end_job(which == WAIT_OBJECT_0 ? 0 : GRACE_MS, EXIT_STOPPED);
  if (which != WAIT_OBJECT_0 && WaitForSingleObject(process.hProcess, 0) == WAIT_OBJECT_0) GetExitCodeProcess(process.hProcess, &code);
  /* The terminal's last output is read for a bounded moment, and not at all once Adam is gone. */
  HANDLE last[2] = { output_done, parent };
  WaitForMultipleObjects(2, last, FALSE, 2000);
  return (int)code;
}

void start_helper(void) {
  heap = GetProcessHeap();
  WCHAR *mode = take(L"ADAM_GUARD_MODE");
  DWORD parent_pid = number(take(L"ADAM_GUARD_PARENT"));
  WCHAR *command = take(L"ADAM_GUARD_COMMAND");
  DWORD rows = number(take(L"ADAM_PTY_ROWS")), columns = number(take(L"ADAM_PTY_COLUMNS"));
  if (!mode || !command || !parent_pid) {
    say("adam-win: started without ADAM_GUARD_MODE, ADAM_GUARD_PARENT and ADAM_GUARD_COMMAND\n");
    ExitProcess(2);
  }
  parent = OpenProcess(SYNCHRONIZE, FALSE, parent_pid);
  if (!parent) {
    say("adam-win: Adam, its parent, is already gone\n");
    ExitProcess(125);
  }
  if (!make_job()) {
    say_code("adam-win: could not create a job object, Windows error ", GetLastError());
    ExitProcess(125);
  }
  if (same(mode, L"pty")) {
    if (!rows || !columns || rows > 1000 || columns > 1000) {
      say("adam-win: give ADAM_PTY_ROWS and ADAM_PTY_COLUMNS from 1 to 1000\n");
      ExitProcess(2);
    }
    ExitProcess((UINT)pty(command, rows, columns));
  }
  if (same(mode, L"guard")) ExitProcess((UINT)guard(command));
  say("adam-win: ADAM_GUARD_MODE is guard or pty\n");
  ExitProcess(2);
}
