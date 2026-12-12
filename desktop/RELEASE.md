# Releasing Adam

One command per target builds a package from a clean checkout:

```sh
npm ci --prefix desktop
npm run build:linux     # work/dist/adam-<version>-linux-x64.tar.gz
npm run build:win       # work/dist/adam-<version>-win32-x64.zip
npm run build:mac       # work/dist/adam-<version>-darwin-arm64.zip (a preview: see macOS below)
```

Each build writes three things into `work/dist/`. The first is the archive. The second is `<archive>.files.sha256`, with the SHA-256 of every file in the package. The third is `SHA256SUMS`, which holds one line per archive and is updated in place. The unpacked folder stays in `work/dist/<name>/` so it can be run or inspected. Inside the package, `resources/app/build-info.json` records:

- the commit, and whether the app folder had uncommitted changes (`dirty`)
- the Electron version and the SHA-256 of its zip
- the native modules
- for Windows, whether the executable was stamped and signed
- for macOS, the bundle's identifier and how it was signed

The script is [packaging/build.cjs](packaging/build.cjs). It needs Node 24 or later (the repository's `engines.node`); it uses `zlib.crc32` and `fetch`, plus npm and Git. The other options are:

- `--out=DIR`, or the `ADAM_BUILD_DIR` environment variable, sets the output folder.
- `ADAM_ELECTRON_CACHE` sets where the Electron zips are kept. The default is `work/electron-cache`.
- `SOURCE_DATE_EPOCH` sets the archive timestamp. The default is the time of the last commit.
- `npm run build:linux-system`, or `--electron-dir=DIR`, builds the Linux package around an Electron folder already installed on the machine, such as `/usr/lib/electron43`, instead of downloading one. That folder's version must match the pin. The package name then ends in `-system-electron`, and the package runs only where that Electron's shared libraries are present.

## What is pinned

- **Electron 43.8.9**, the version the app is developed against. [packaging/release.json](packaging/release.json) pins the version and the SHA-256 of `electron-v43.8.9-{linux,win32}-x64.zip` and `electron-v43.8.9-darwin-{arm64,x64}.zip` (the darwin files were checked the same way on 2026-12-02). The build downloads each zip once from the Electron project's GitHub release and refuses any zip whose checksum differs. When the checksums were pinned on 2026-11-30, two independent sources agreed on them: the release's `SHASUMS256.txt` and `checksums.json` in the npm package `electron@43.8.9`. To move to another Electron, repeat that comparison and update `release.json`. The unit test requires major version 43 until the app moves.
- **The app version** comes from `desktop/package.json`.
- **Dependencies** come from `desktop/package-lock.json`. The build installs the production dependencies again inside the package with `npm ci --omit=dev --os=<target> --cpu=<arch>`, so a cross build gets the target's optional packages.

## Reproducibility

The archives are written by [packaging/archive.cjs](packaging/archive.cjs), which uses only Node's own zlib. Entries are sorted, every file gets the same timestamp, owners are fixed, and there are no extra fields. Building the same commit twice on the same machine produces byte-identical archives. Deflate output can differ between zlib builds, and Node's zlib picks CPU-specific code paths, so two machines can produce different archive bytes from identical files. To compare builds across machines, compare `<archive>.files.sha256`, which lists the contents.

## Native modules

Today the app has none: `nativeModules` in `build-info.json` is `[]`. If one is added (for example `node-pty` for the terminal on Windows), the build handles it in one of two ways:

- **Building for this platform.** Install scripts are held back during `npm ci`. The build then runs `npm rebuild <module>` with `npm_config_runtime=electron`, `npm_config_target=<pinned Electron>` and `npm_config_disturl=https://electronjs.org/headers`, so node-gyp compiles against Electron's ABI. This is the method in Electron's own guide, *Using native Node modules*, and it needs no extra package. It does need a C++ toolchain and Python on the build machine. GitHub's `windows-latest` and `ubuntu-latest` images have both.
- **Building for another platform.** The build stops with the module's name unless the module ships a prebuilt binary for the target in `prebuilds/<platform>-x64/` (the prebuildify layout). `node-pty` 1.1.0 ships `prebuilds/win32-x64` but nothing for Linux. A Linux host can therefore package it for Windows, but Linux packages must compile it. CI builds each package on its own platform, so both cases are covered there.

## The call module

`native/adam-realtime` is Adam's own native code: a Rust crate that puts Codex's realtime call and sign-in behind N-API, so the Codex call can be made without the Codex program (`docs/plan-embed-codex-realtime.md`). It is not an npm dependency, so `nativeModules` does not list it; `build-info.json` records it as `callModule`, with its file and SHA-256, or says it was skipped.

- **Built apart from the package.** `node desktop/native/adam-realtime/build.cjs` runs `cargo build --release` for this system and writes `native/adam-realtime/prebuilt/<target>-<arch>/adam-realtime.node`. It needs Rust (the crate's `rust-toolchain.toml` pins 1.95.0), a C compiler and, on Linux, perl and make, since OpenSSL is compiled in. A first build compiles about 720 crates. It is built only on its own system: there is no cross build.
- **Taken prebuilt by the package build.** `packaging/build.cjs` copies that file to `resources/app/native/adam-realtime/` when it is there, or the file `ADAM_CALL_MODULE` names. Without one the package has no module: the setting for it is not offered, and the Codex call needs the Codex program as before. `ADAM_REQUIRE_CALL_MODULE=1` makes a missing module an error.
- **N-API, so one file per system.** It does not depend on the Electron version and needs no rebuild when Electron moves.
- **In CI** the `addon` job builds it for each package on that package's system and keeps the result until the crate's sources change. Linux is built on Ubuntu 22.04, so it loads with glibc 2.35 or later, and the Linux package must carry it. Windows and macOS are built too, but have not been built anywhere before: a failure there does not fail the run, and that package goes without the module.

## How Adam is packaged: the choice

Four approaches were compared. The facts below come from each tool's own documentation and npm metadata, checked on 2026-11-30. Install counts were measured with `npm install --ignore-scripts` in an empty folder.

| | Own script (chosen) | `@electron/packager` 20.3 | Electron Forge 8.0 | `electron-builder` 26.18 |
|---|---|---|---|---|
| What it is | Official Electron zip, app in `resources/app`, archived | The same layout, as a library | Packager plus "makers" (installers) plus publishers | Packaging, installers, signing, auto-update in one |
| npm packages added | 2 (`resedit` and `pe-library`, for the exe icon and version) | 49, about 29 MB | 225, about 114 MB (with zip, squirrel, wix, msix, deb, rpm makers) | 276, about 89 MB |
| Windows package from Linux | Yes, zip; exe metadata in pure JS, no Wine | Yes; uses `resedit`, no Wine | zip maker yes. Squirrel needs Mono and Wine. WiX needs WiX v3 (Windows). AppX/MSIX need Windows 10/11 and the Windows SDK | Needs Wine 2.0 or later (or its Docker image). NSIS needs no Mono; Squirrel needs Mono. AppX/MSIX only on Windows |
| Windows package on Windows | Yes | Yes | Yes, all makers | Yes, all targets |
| Native modules | node-gyp against Electron headers on the target; prebuilds for cross builds | `@electron/rebuild` | `@electron/rebuild` | Its own rebuild. "Can only be compiled on the target platform unless prebuild is used" |
| Installers | Portable zip / tar.gz | None (folder) | zip, Squirrel, MSI (WiX), AppX, MSIX, deb, rpm | NSIS, portable, MSI, MSIX (beta), AppX, Squirrel (deprecated), AppImage, deb, rpm, snap, flatpak |
| `.librorum` association | Registered by the app itself, per user, on request (below) | None | deb/rpm write `MimeType=` in the .desktop file; Squirrel/WiX have no option | `fileAssociations`: "macOS, NSIS and MSI only"; on NSIS only with a per-machine install |
| Code signing | A command the publisher supplies (below) | `windowsSign` via `@electron/windows-sign` (runs signtool, on Windows) | Same, plus certificate options on the Squirrel and WiX makers | `WIN_CSC_LINK`/`CSC_LINK` and password, or signtool/HSM/PKCS#11/Azure. On Linux via osslsigncode |
| Auto-update | Not provided | Not provided | Squirrel.Windows with `update-electron-app` and update.electronjs.org (needs a public GitHub repo) | `electron-updater`: NSIS on Windows; AppImage, deb, rpm, pacman on Linux |

**Choice: our own script.** It does what Electron's *Application packaging* tutorial documents as the manual method, and adds the official distribution per target, pinned checksums, Windows exe metadata, archives and checksum files. The reasons:

- **Dependencies.** Two small pure-JavaScript development packages, against 49 to 276. The project prefers what ships with Node and Electron, and archives, hashing and download all use Node built-ins here. `resedit` is the one exception (next point).
- **Everything an Adam release needs today works from Linux and from Windows, with no Wine, Mono or Windows SDK.** That covers a runnable folder for each platform, a checksum, the icon and version information, and a file association. The installers the other tools add (NSIS, MSI, MSIX, Squirrel) bring installation, uninstallation and Start-menu entries. They do not change whether Adam runs, and each needs a Windows-only toolchain or Wine to build. Of the tools that can register `.librorum` on Windows, electron-builder does it only through a per-machine (administrator) NSIS install. Our per-user registration needs neither.
- **Nothing hidden.** The package is exactly Electron plus `resources/app`, which is the layout the real-app check has always run against.

What we give up: auto-update. A Windows installer is made separately, with NSIS (see *Installer* below).

**Why `resedit`, and not rcedit or no metadata.** Without stamping, `Adam.exe` shows Electron's icon and says "Electron, GitHub, Inc." in Explorer and in Windows' properties dialog. That is wrong, and it is what SmartScreen and antivirus prompts show. Electron's docs name `rcedit`, which is a Windows executable and therefore needs Wine on Linux. `resedit` (MIT, version 3.1.1 pinned, one dependency, `pe-library`) is a pure-JavaScript PE resource editor, and `@electron/packager` uses it for the same job. It is a development dependency only and is not shipped. The build replaces the icon group and the version strings: ProductName and FileDescription "Adam", FileVersion and ProductVersion from `package.json`, OriginalFilename `Adam.exe`. It removes Electron's CompanyName and LegalCopyright, and writes them back only if `release.json` names a company (`"company": null` today). As the Electron docs require, `electron_wer.dll` would be renamed to `Adam_wer.dll`. Electron 43's zip has no such file, so nothing is renamed today.

## Metadata

- **Name:** Adam. **Executables:** `adam` (Linux), `Adam.exe` (Windows) and `Adam.app` (macOS, bundle identifier `Adam.Workspace`). **Windows AppUserModelID:** `Adam.Workspace`. **Version:** from `desktop/package.json`. **Company:** not set; fill `company` in `release.json`.
- **Icon:** [packaging/icons/](packaging/icons/). The drawing (an eye over an hourglass) is kept in [dev/icon/](dev/icon/): `source.png` as it was given, and `make-icon.py` (Python with Pillow and NumPy), which cuts it from its background, crops it to the drawing, rebuilds the lower half of the glass from the upper, and writes the mark alone (`adam-mark.png`, transparent) and on its dark tile (`adam-app.png`), then the PNG files here (16 to 1024) and the multi-size `adam.ico` (16 to 256), which are that tile scaled down. They are committed, so the build needs no image tools. The window uses the icon on both platforms. The Windows exe and the registered file type use the ICO. The macOS bundle's `adam.icns` is made from the PNG files by the build.

## `.librorum` files

A book file opens in Adam when it is passed on the command line (`adam "My book.librorum"`, `Adam.exe "C:\...\My book.librorum"`) or double-clicked once the type is registered. If Adam is already running, the new instance hands the path to it and exits. The running Adam then opens the book, which closes the current one, as **Open book file…** does. The code is in [packaging/file-type.cjs](packaging/file-type.cjs) and `main.cjs`.

Registration is per user and needs no administrator. The Windows installer does it. On Linux Adam does it itself the first time it starts, and again when what it would write has changed (the folder was moved, a new version has another icon); this is also what gives Adam its entry in the application menu and its icon, since a Wayland desktop takes a window's icon from the launcher entry named after the app. From the Windows zip it happens only when the user runs it:

```sh
./adam --register-file-type          # Linux
Adam.exe --register-file-type        # Windows
```

Running the same command with `--unregister-file-type` removes the registration; on Linux Adam then leaves it removed (it notes that in its settings folder) until `--register-file-type` is run. A check (`--verify-…`) or a run with `ADAM_STATE_DIR` never registers. What each platform gets:

- **Windows:** `HKCU\Software\Classes\.librorum`, which points to the ProgID `Adam.Book`. The ProgID has a description, the ICO as `DefaultIcon`, and `shell\open\command` = `"<Adam.exe>" "%1"`. These are written with `reg.exe`, as Microsoft's *How to register a file type for a new application* describes. Run the command again after moving the folder.
- **Linux:** a shared-mime-info type `application/x-adam-librorum` for `*.librorum` and an `adam.desktop` entry (name, command, icon, the file type), both under `$XDG_DATA_HOME` (default `~/.local/share`). Then `update-mime-database`, `update-desktop-database` and `xdg-mime default` run, each only where installed. Unregistering also removes the default line that `xdg-mime` wrote to `mimeapps.list`.

## Installer (Windows)

`npm run build:win` also makes `adam-<version>-win32-x64-setup.exe` when NSIS (`makensis`) is on the build machine; without it the zip is built alone and the build says so. `ADAM_REQUIRE_INSTALLER=1` makes a missing NSIS an error, which the CI build sets. `ADAM_MAKENSIS` names the program when it is not on `PATH`.

**Why NSIS.** It is one small, long-established program under the zlib licence. It runs on Windows and on Linux, so the installer can be built on either. It needs no Wine, Mono or Windows SDK. It is a tool on the build machine, not a dependency of the app: nothing of it is added to `package.json`, and the installed program is byte for byte the zip's contents. The alternatives in the table above (Squirrel, WiX, MSIX) need Windows-only toolchains or bring in a large packaging framework.

**What the installer does** (`packaging/installer.nsi`):

- Installs **for the current user**, with no administrator rights: `%LOCALAPPDATA%\Programs\Adam` by default. It installs only into a folder that is empty, new, or already holds Adam, because uninstalling removes the folder.
- Adds a Start menu shortcut and an entry under Settings › Apps (`HKCU\…\Uninstall\Adam`).
- Registers the `.librorum` file type by running the app's own `--register-file-type`.
- **Uninstalling** unregisters the file type and removes the program, the shortcut and the entry. It never touches `%APPDATA%\Adam`, where the user's books and settings are, and says so.
- Silent use: `adam-…-setup.exe /S` (add `/D=C:\folder` last to choose the folder); `"<folder>\Uninstall Adam.exe" /S`.

The CI workflow installs with it silently on a Windows runner, checks the files, the shortcut, the Apps entry and the file type, uninstalls, and checks that they are gone. The installer is signed with the same `ADAM_SIGN_COMMAND` as the program when one is set.

## macOS

**A preview.** The package is built and its contents are checked, and Adam starts on a Mac, but its self-check does not pass there and nobody has used it on one. On 2026-12-02 the workflow ran it on a Mac for the first time (a hosted Apple Silicon runner, two runs): the bundle's ad hoc signature verifies; the process guard's four tests pass in both; the terminal test passed in one run and failed in the other; and the self-check starts Adam, passes its first two steps (editing and reload, the voice log) and stops at the third, the page text around the voice card, so the rest of it has not run on a Mac. The process guard and the terminal run on macOS in a reduced form (`runtime/PLATFORMS.md`, macOS), and they need Python 3, through the same native helper as on Linux when the package is built on a Mac. A package built on Linux has that helper only if `zig` is installed there; without it the package uses Python 3, which a Mac has once Xcode's Command Line Tools are installed. CI builds the package on a Mac, checks its signature, and runs the self-check without failing the run on its result. No release carries the package yet.

`npm run build:mac` makes `adam-<version>-darwin-arm64.zip` for Apple Silicon. `node desktop/packaging/build.cjs darwin --arch=x64` makes the Intel one. It builds on Linux, Windows or macOS. What the build does, in [packaging/mac.cjs](packaging/mac.cjs):

- **The bundle.** `Electron.app` becomes `Adam.app`, with the program at `Adam.app/Contents/MacOS/Adam` and the app in `Adam.app/Contents/Resources/app`. The four helper apps are renamed to `Adam Helper….app`, so Activity Monitor shows Adam's processes under Adam's name. Electron finds them by the bundle's name.
- **`Info.plist`.** Name, executable, version and icon are Adam's. The identifier is `bundleId` in `release.json`, **`Adam.Workspace` for now: decide it before the first real release**, because the Keychain, the privacy permissions and the preferences are all kept under it, and changing it later loses them. The microphone's permission prompt says what Adam uses it for. Electron's entry for `default_app.asar` is removed with that file. The file is read and written by [packaging/plist.cjs](packaging/plist.cjs), which handles the XML property lists Electron ships and nothing else.
- **`.librorum` files.** The bundle declares the type (`adam.workspace.book`) and claims it, so macOS registers it when it first sees `Adam.app`; `--register-file-type` has nothing to do there and says so. A double-clicked book arrives as an `open-file` event, which `main.cjs` handles.
- **Icon.** `adam.icns` is written at build time from the committed PNG files (16 to 1024), with no image tool. The icon is the same full-square drawing as on the other systems; Apple's icon shape has not been applied.
- **Archive.** A zip with Unix modes, so the programs stay executable and the frameworks' symbolic links and the empty `.lproj` folders are kept. Finder unpacks it.

**Signing.** Apple Silicon runs only signed programs. Electron's programs each carry an ad hoc signature from the linker, and Electron's bundle has no seal over its other files, so changing the bundle breaks nothing that was there. What the build then does depends on where it runs:

- **On a Mac** it signs the bundle ad hoc (`codesign --force --deep --sign -`). That gives a valid seal and no identity.
- **Elsewhere** there is no `codesign`, and the bundle is left as it is. `build-info.json` says so. Whether such a bundle starts on Apple Silicon is unverified; if it does not, `codesign --force --deep --sign - Adam.app` on the Mac signs it. Build the Mac package on a Mac for anything beyond inspection.
- **`ADAM_MAC_SIGN_COMMAND`**, a JSON array, is run with the bundle's path appended instead, on any system. This is where a Developer ID would go: `codesign` with `--options runtime` and an entitlements file on a Mac, or `rcodesign` (the apple-codesign project) on Linux.

**What a user sees without a Developer ID.** Gatekeeper blocks a downloaded app that is not notarized. The user must open System Settings → Privacy & Security and choose *Open Anyway*, or run `xattr -dr com.apple.quarantine Adam.app`. The Keychain, which holds the wallet's key through `safeStorage`, asks again after each update, because an ad hoc signature is a different one each build. This is how Adam is released on macOS, by decision: it stays ad hoc signed, there is no Apple Developer Program membership, and notarization is not planned, so users choose *Open Anyway*. (Avoiding that would take the Apple Developer Program, a Developer ID Application certificate, the hardened runtime with entitlements for JIT and audio input, and notarization with `notarytool` or `rcodesign notary-submit`; none of it is set up.)

**Done for macOS in the app:** the process guard and terminal without a subreaper or `/proc` (the guard's tests pass on a Mac; the terminal's test does not pass every time). **Unverified on a Mac:** the login shell's `PATH` when Adam is started from Finder, so `codex`, `claude`, `git` and a Homebrew `python3` are found (`platform.loginPath`); and a short socket path where the book's runtime folder is too long for a socket address (`platform.ipcEndpoint`). The window keeps Adam's own bar and has no traffic lights, as on the other systems.

**Still to do before a Mac release:** the self-check passing on a Mac, starting with the page text around the voice card (every line it reports is clear of the card but not shortened for it, in columns away from the card, so either the layout or the check's measuring differs with macOS's fonts); the terminal test passing every time; and then use by a person.

## Code signing (Windows)

**Releases are unsigned for now.** The signing hook below stays in the build for when that changes.

The packages are **unsigned**. On first run, Windows SmartScreen will say "Windows protected your PC", and the user must choose *More info → Run anyway*. Signing needs:

- **A code-signing certificate whose private key is on hardware.** Since 1 June 2023 the CA/Browser Forum requires FIPS 140-2 Level 2 tokens or HSMs, so a downloadable `.pfx` alone no longer qualifies for new certificates. The options are an OV or EV certificate from a CA, delivered on a token or in a cloud HSM, or Microsoft's **Azure Artifact Signing** (formerly Trusted Signing). Artifact Signing needs a paid Azure subscription and identity validation, which is limited to some countries. The sources disagree on whether EV still buys immediate SmartScreen reputation: Electron's docs say EV is required, while electron-builder's docs say Microsoft has treated OV and EV alike since 2024. Either way, reputation builds as the signed builds are downloaded.
- **A signing tool:** `signtool.exe` from the Windows SDK (for Artifact Signing, with its `/dlib`). On Linux, `osslsigncode` or `jsign` work with token, PKCS#11 and Azure backends.

**Where the certificate goes.** Set `ADAM_SIGN_COMMAND` to a JSON array. The build appends the path of each executable and runs it after stamping. For example, on Windows with a token:

```sh
ADAM_SIGN_COMMAND='["signtool","sign","/fd","SHA256","/tr","<the CA timestamp URL>","/td","SHA256","/sha1","<certificate thumbprint>"]'
```

In CI this becomes a repository secret plus a signing step. The [workflow](../.github/workflows/build.yml) marks the place. No certificate is invented here. `build-info.json` records whether a package was signed.

## Auto-update

Out of scope, and not nearly free. On Windows it would mean either Squirrel.Windows through Forge plus update.electronjs.org, which needs a public GitHub repository with releases, or electron-builder's NSIS target plus `electron-updater` and a publish location. In both cases a signed build is effectively required for a smooth update. Electron's `autoUpdater` has no Linux support. There, `electron-updater` updates AppImage, deb, rpm and pacman packages, not a tar.gz.

## Proving a build

The packaged app's `--verify-workspace` check is the release self-check. [packaging/self-check.cjs](packaging/self-check.cjs) runs it on throwaway state in the system temporary folder and prints `SELF-CHECK PASSED` or `FAILED`. On Linux the app runs `--verify-workspace` on a display of its own that is on no screen (`kwin_wayland`, [app/electron/check-display.cjs](app/electron/check-display.cjs)) and exits 1 where that is missing, unless `ADAM_CHECK_INSIDE=1` says it is in a virtual display already (CI's `xvfb-run`); from a checkout, `npm run check` runs the same check. Either Node or the package's own executable can run it:

```sh
ELECTRON_RUN_AS_NODE=1 work/dist/adam-<version>-linux-x64/adam \
  work/dist/adam-<version>-linux-x64/resources/app/packaging/self-check.cjs
```

On Windows, `check-adam.ps1` in the package root does the same. For a tester, see [WINDOWS-CHECK.md](WINDOWS-CHECK.md). CI runs it on both platforms ([.github/workflows/build.yml](../.github/workflows/build.yml)).

To replay the connected structure migration workflow against a package, use the same runner with a focused check group:

```sh
ADAM_CHECK_ONLY=structure-migration node desktop/packaging/self-check.cjs --exe=/absolute/path/to/adam
```

This runs entirely on temporary book state with fake media and a loopback speech and model fixture. It reads all shipped guide topics and checks voice, canvas editing, widget interaction, shell approval, chapter navigation and lock/unlock.

Run `ADAM_CHECK_ONLY=action-routing` through the same runner to check canvas menu targets,
keyboard bindings and modal ownership. `ADAM_CHECK_ONLY=browser` checks the native browser
attachment and the temporary recording overlay against a loopback site. The packaged application's
entry point is named in [desktop/package.json](package.json). Its main and preload live under
[app/electron](app/electron), and the shipped window loads [app/window/index.html](app/window/index.html)
directly. The [build script](packaging/build.cjs) copies the source tree and installs its runtime
dependencies.

The runner uses fake media and an isolated voice profile. A release field check for a target
machine uses its selected microphone, speaker, OS shortcut permissions and the intended
authenticated provider. The hardware probe and real call checks are described in the
[desktop README](README.md) and [live checks](test/LIVE-CHECKS.md).

## What has been verified

- **Linux package:** the workflow builds it from the pinned official Electron and runs the self-check with the package's own executable when someone manually starts the build workflow. Its process guard and terminal helper, `resources/app/runtime/posix/adam-posix`, is compiled during the build with the system's C compiler (`cc`) and needs no Python (see `runtime/PLATFORMS.md`). Where the build machine has no compiler the package uses Python 3 instead and `build-info.json` says so; `ADAM_REQUIRE_HELPER=1`, which CI sets, makes that an error. At run time it needs Git for the Git source, and the `codex` and `claude` command-line tools for model features.
- **Windows package:** the workflow builds it on Windows and runs the same self-check there. A package can also be cross-built on Linux; the process guard and terminal helper `resources/app/runtime/win/adam-win.exe` is compiled during the build (clang, lld and llvm-dlltool; on Linux also Windows headers from Wine or mingw-w64) and needs no Python on Windows. Beyond the automated check the Windows package has had little use on real machines; [WINDOWS-CHECK.md](WINDOWS-CHECK.md) is the check for a tester to run, and the two PLATFORMS files list what is still unverified on Windows item by item.
- **macOS package:** built on Linux and unpacked with the system's `unzip`: the result is the build folder file for file, links, modes and empty folders included, and Python's `plistlib` reads the `Info.plist`. The workflow builds it again on a Mac, verifies the signature and starts it there: what that showed is under macOS above.
