; The Windows installer for Adam, built by NSIS (makensis) from the unpacked Windows package.
; packaging/build.cjs runs it with these defines:
;   /DVERSION=0.1.0  /DSOURCE=<the unpacked package folder>  /DOUTFILE=<the setup .exe to write>
;   /DICON=<adam.ico>  /DPRODUCT=Adam  /DEXE=Adam.exe  /DPUBLISHER=<name, may be empty>
;
; It installs for the current user only and asks for no administrator rights:
;   the program      %LOCALAPPDATA%\Programs\Adam           (the user may choose another folder)
;   a shortcut       Start menu, Adam
;   an entry         Settings > Apps (HKCU ...\Uninstall\Adam), with its uninstaller
;   the file type    .librorum opens in Adam (the app's own --register-file-type)
; Uninstalling removes all of that. It never touches the user's books and settings, which are
; in %APPDATA%\Adam: the uninstaller says so.
; A silent install is  Adam-Setup.exe /S  (and  /D=C:\some\folder  last, to choose the folder);
; a silent uninstall is  "<folder>\Uninstall Adam.exe" /S.

Unicode true
ManifestDPIAware true
RequestExecutionLevel user
SetCompressor /SOLID lzma

!include "MUI2.nsh"
!include "FileFunc.nsh"

Name "${PRODUCT}"
OutFile "${OUTFILE}"
InstallDir "$LOCALAPPDATA\Programs\${PRODUCT}"
InstallDirRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCT}" "InstallLocation"
BrandingText "${PRODUCT} ${VERSION}"

VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${PRODUCT}"
VIAddVersionKey "FileDescription" "${PRODUCT} Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "${PUBLISHER}"

!define MUI_ICON "${ICON}"
!define MUI_UNICON "${ICON}"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Start ${PRODUCT}"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

!define UNINSTALL_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\${PRODUCT}"
!define UNINSTALLER "Uninstall ${PRODUCT}.exe"

; The uninstaller removes the whole install folder, so the installer only ever installs into an
; empty folder, a folder that does not exist yet, or one that already holds Adam.
Function .onVerifyInstDir
  IfFileExists "$INSTDIR\${EXE}" ok
  IfFileExists "$INSTDIR\*.*" 0 ok
  ${DirState} "$INSTDIR" $0
  StrCmp $0 "0" ok
  Abort
  ok:
FunctionEnd

Section "Install"
  SetShellVarContext current
  ; An earlier version in the same folder is replaced whole, so no file of it is left behind.
  RMDir /r "$INSTDIR\resources"
  RMDir /r "$INSTDIR\locales"
  SetOutPath "$INSTDIR"
  File /r "${SOURCE}\*.*"
  WriteUninstaller "$INSTDIR\${UNINSTALLER}"

  CreateShortcut "$SMPROGRAMS\${PRODUCT}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\${EXE}" 0

  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayName" "${PRODUCT}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "Publisher" "${PUBLISHER}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "DisplayIcon" "$INSTDIR\${EXE}"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL_KEY}" "UninstallString" '"$INSTDIR\${UNINSTALLER}"'
  WriteRegStr HKCU "${UNINSTALL_KEY}" "QuietUninstallString" '"$INSTDIR\${UNINSTALLER}" /S'
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKCU "${UNINSTALL_KEY}" "EstimatedSize" "$0"

  ; Book files open in this Adam: the app registers its own file type, per user.
  ExecWait '"$INSTDIR\${EXE}" --register-file-type'
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  ExecWait '"$INSTDIR\${EXE}" --unregister-file-type'
  Delete "$SMPROGRAMS\${PRODUCT}.lnk"
  DeleteRegKey HKCU "${UNINSTALL_KEY}"
  ; The folder holds only what the installer put there (the program keeps nothing of the user's in it).
  RMDir /r "$INSTDIR"
  IfSilent +2
  MessageBox MB_OK|MB_ICONINFORMATION "${PRODUCT} was removed.$\r$\n$\r$\nYour books and settings were left where they are, in $APPDATA\${PRODUCT}. Delete that folder yourself if you no longer want them."
SectionEnd
