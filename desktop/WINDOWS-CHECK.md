# Checking an Adam build on Windows

This page is for someone with a Windows machine. It proves that a Windows package of Adam works. The check takes about 2 to 10 minutes. It opens an Adam window and drives it by itself, so leave the mouse and keyboard alone until it ends.

## You need

- Windows 10 (version 1809 or later) or Windows 11, 64-bit (x64), with a desktop session. Remote Desktop works; a service or SSH session without a desktop does not.
- The package `adam-<version>-win32-x64.zip` and the `SHA256SUMS` file that came with it.
- Nothing else for the check. The package contains everything it needs, including its own copy of Node. The check does not use a microphone, speakers, the network or your accounts.
- Only for using Adam afterwards, not for the check: the Codex CLI signed in to ChatGPT (voice and the default model) and/or the Claude Code CLI signed in (as a helper provider), on `PATH`.

## Steps

Open **PowerShell** in the folder holding the zip and run the commands below in order.

1. Compute the zip's checksum. Compare it with the line for the zip in `SHA256SUMS`; the two must match.

   ```powershell
   Get-FileHash .\adam-*-win32-x64.zip -Algorithm SHA256
   ```

2. Unpack the zip and go into the package folder.

   ```powershell
   Expand-Archive .\adam-*-win32-x64.zip -DestinationPath .
   cd .\adam-*-win32-x64
   ```

3. Run the check.

   ```powershell
   powershell -ExecutionPolicy Bypass -File .\check-adam.ps1
   ```

The package is not code-signed (see RELEASE.md, Code signing). Windows may block a file from the internet or show "Windows protected your PC". If that happens, run `Unblock-File .\Adam.exe` (or open the zip's Properties and tick *Unblock* before unpacking), or choose *More info → Run anyway*.

The check needs no administrator rights. It writes only to a new folder `%TEMP%\adam-check-XXXXXX`, which holds its own app state, an empty workspace folder and an empty voice profile. It never touches an Adam you already use, and on a pass it deletes the folder.

## A pass looks like

An Adam window opens, edits a test page, opens panels and a browser, switches books and closes by itself. The console shows a series of `PASS …` lines (several dozen), then:

```
PASS packaged workspace checks
SELF-CHECK PASSED: <n> PASS lines in <t>s
```

The exit code is 0 (`$LASTEXITCODE`).

## If it fails

The last line says `SELF-CHECK FAILED` and names a report file, `%TEMP%\adam-check-XXXXXX-report.txt`. Send back:

1. **That report file.** It has the full output, the package's `build-info.json` (version, commit, Electron) and your Windows version.
2. **What you saw**, in a sentence: a window that stayed blank, an error dialog, nothing at all. A screenshot of the console helps.
3. **If nothing ran at all,** the output of:

   ```powershell
   $env:ELECTRON_RUN_AS_NODE='1'; .\Adam.exe -e "console.log(process.versions.electron)"; Remove-Item Env:ELECTRON_RUN_AS_NODE
   ```

The failed run's state folder is kept, and its path is in the report. Do not send that folder unless asked: it contains only test data, but it is large.

## Optional: opening book files

Run `.\Adam.exe --register-file-type` to make Adam open `.librorum` files on double-click for your user. Then double-click a book file. To undo, run `.\Adam.exe --unregister-file-type`.

## What the check covers on Windows

The check is the same `--verify-workspace` run as on Linux; nothing is skipped on Windows. The parts that differ most from Linux, and so are the most useful to hear about if they fail, are:

- the terminal and shell widgets: on Windows a small helper in the package (`resources\app\runtime\win\adam-win.exe`) runs each process tree in a Job Object and provides the terminal through ConPTY, where Linux uses a helper of its own (`adam-posix`, with Python as the fallback where it is not built)
- the local API endpoint (a named pipe instead of a socket) and file paths
- protected books, which on Windows are held in the app's memory while open
