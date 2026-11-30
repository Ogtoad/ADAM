# Runs the Adam release self-check with the package's own executable (no Node needed).
# From the unpacked package folder:  powershell -ExecutionPolicy Bypass -File .\check-adam.ps1
# See WINDOWS-CHECK.md. Extra arguments (--keep, --timeout=SECONDS) are passed on.
# Works in Windows PowerShell 5.1 and PowerShell 7. Exits with the self-check's own exit code.
#
# Adam.exe is a GUI program: PowerShell does not wait for one started with &, and gives it no
# console output handles. So it is started with Start-Process, its output goes to two files in the
# temporary folder that are shown here as they grow, and this script waits for it to end.
$ErrorActionPreference = 'Stop'
$exe = Join-Path $PSScriptRoot 'Adam.exe'
$script = Join-Path $PSScriptRoot 'resources\app\packaging\self-check.cjs'
if (-not (Test-Path -LiteralPath $exe)) { throw "No Adam.exe beside this script ($PSScriptRoot)" }
$temp = [IO.Path]::GetTempPath()
$id = [guid]::NewGuid().ToString('N').Substring(0, 8)
$out = Join-Path $temp "adam-check-$id-output.txt"
$err = Join-Path $temp "adam-check-$id-errors.txt"
$started = Get-Date

$shown = @{ $out = 0; $err = 0 }
function Show-New([string]$file) {
  $lines = @(Get-Content -LiteralPath $file -ErrorAction SilentlyContinue)
  if ($lines.Count -gt $shown[$file]) {
    $lines[$shown[$file]..($lines.Count - 1)] | ForEach-Object { Write-Host $_ }
    $shown[$file] = $lines.Count
  }
}

# Start-Process joins the arguments with spaces and quotes nothing itself.
$arguments = @("`"$script`"", "`"--exe=$exe`"") + @($args | ForEach-Object { "`"$_`"" })
$env:ELECTRON_RUN_AS_NODE = '1'
try {
  $process = Start-Process -FilePath $exe -ArgumentList $arguments -RedirectStandardOutput $out -RedirectStandardError $err -PassThru -NoNewWindow
  $null = $process.Handle  # keeps the exit code readable after exit
} finally {
  Remove-Item Env:ELECTRON_RUN_AS_NODE
}
while (-not $process.WaitForExit(500)) { Show-New $out; Show-New $err }
$process.WaitForExit()
Show-New $out; Show-New $err
$code = $process.ExitCode

if ($code -eq 0) {
  Remove-Item -LiteralPath $out, $err -Force -ErrorAction SilentlyContinue
  exit 0
}
# What to send back: the self-check's own report when it got as far as writing one, and what it printed.
$report = Get-ChildItem -Path (Join-Path $temp 'adam-check-*-report.txt') -ErrorAction SilentlyContinue |
  Where-Object { $_.LastWriteTime -ge $started } | Sort-Object LastWriteTime | Select-Object -Last 1
Write-Host ""
Write-Host "check-adam: the self-check exited with code $code."
if ($report) { Write-Host "Report: $($report.FullName)" }
else { Write-Host "The self-check wrote no report." }
Write-Host "Output: $out"
Write-Host "Errors: $err"
exit $code
