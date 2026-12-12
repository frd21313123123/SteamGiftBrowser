# Windows PowerShell 5.1 or PowerShell 7. A clean archive is assembled from an allowlist.
param([switch]$RequireExe)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$root = Split-Path -Parent $PSScriptRoot
$meta = Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw | ConvertFrom-Json
$v = $meta.devDependencies.electron
if ($v -notmatch '^\d+\.\d+\.\d+$') { throw 'Expected an exact Electron version' }
$name = "electron-v$v-win32-x64.zip"
$uri = "https://github.com/electron/electron/releases/download/v$v"
$out = Join-Path $root 'dist'
$work = Join-Path ([System.IO.Path]::GetTempPath()) ("sgb-" + [guid]::NewGuid().ToString('N'))
$folder = Join-Path $work 'SteamGiftBrowser'
$download = Join-Path $work $name

function Find-NSISCompiler {
  $cmd = Get-Command makensis.exe -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  foreach ($base in @([Environment]::GetFolderPath('ProgramFilesX86'), [Environment]::GetFolderPath('ProgramFiles'))) {
    if (!$base) { continue }
    $compiler = Join-Path $base 'NSIS\makensis.exe'
    if (Test-Path -LiteralPath $compiler -PathType Leaf) { return $compiler }
  }
}

function Test-BrowserLaunch([string]$binary, [string]$label) {
  # Verify that the actual Electron process completes its tests. A successful
  # exit code from an outer launcher alone is insufficient.
  $previousNonce = $env:SGB_TEST_NONCE
  $nonce = [guid]::NewGuid().ToString('N')
  $receipt = Join-Path ([IO.Path]::GetTempPath()) "sgb-test-$nonce.ok"
  $logPath = Join-Path $work "$label.log"
  $errorsPath = Join-Path $work "$label-errors.log"
  Write-Host "Testing $label from $([IO.Path]::GetFileName($binary))"
  try {
    $env:SGB_TEST_NONCE = $nonce
    $process = Start-Process -FilePath $binary -ArgumentList '--self-test' -WorkingDirectory (Split-Path -Parent $binary) -RedirectStandardOutput $logPath -RedirectStandardError $errorsPath -PassThru
    if (-not $process.WaitForExit(120000)) {
      $process.Kill()
      throw "$label smoke test timed out"
    }
    $process.WaitForExit()
    if (Test-Path $logPath) { Get-Content -LiteralPath $logPath | Write-Host }
    if ($process.ExitCode -ne 0 -or !(Test-Path -LiteralPath $receipt) -or (Get-Content -LiteralPath $receipt -Raw) -ne $nonce) {
      if (Test-Path $errorsPath) { Get-Content -LiteralPath $errorsPath | Write-Host }
      throw "$label did not confirm the browser and authenticated proxy test (exit $($process.ExitCode))"
    }
    Write-Host "PASS: $label started Electron and passed the UI and authenticated proxy checks."
  } finally {
    $env:SGB_TEST_NONCE = $previousNonce
    Remove-Item -LiteralPath $receipt -Force -ErrorAction SilentlyContinue
  }
}

function Publish-LocalBinary([string]$binary) {
  $name = [IO.Path]::GetFileName($binary)
  $target = Join-Path $out $name
  $hash = (Get-FileHash -LiteralPath $binary -Algorithm SHA256).Hash.ToLowerInvariant()
  Move-Item -LiteralPath $binary -Destination $target -Force
  Set-Content -LiteralPath "$target.sha256" -Encoding ASCII -Value "$hash  $name"
  Write-Host "Built $name ($((Get-Item -LiteralPath $target).Length) bytes) SHA256 $hash"
}

$compiler = Find-NSISCompiler
if (!$compiler -and $RequireExe) { throw 'NSIS 3 is required to build the standalone EXE.' }
if (!$compiler) { Write-Warning 'NSIS 3 missing. This local build produces ZIP only.' }
New-Item -ItemType Directory -Force -Path $work,$out | Out-Null
try {
  Write-Host "Downloading Electron $v for Windows x64"
  Invoke-WebRequest -UseBasicParsing -Uri "$uri/SHASUMS256.txt" -OutFile (Join-Path $work 'hash.txt')
  $pattern = '^([0-9a-fA-F]{64})\s+\*?' + [regex]::Escape($name) + '$'
  $match = @(Get-Content (Join-Path $work 'hash.txt') | Where-Object { $_ -match $pattern })
  if ($match.Count -ne 1 -or $match[0] -notmatch $pattern) { throw 'Missing SHA256 entry' }
  $expected = $match[0].Substring(0,64)
  Invoke-WebRequest -UseBasicParsing -Uri "$uri/$name" -OutFile $download
  if ((Get-FileHash $download -Algorithm SHA256).Hash -ne $expected) { throw 'Electron checksum mismatch' }
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [IO.Compression.ZipFile]::ExtractToDirectory($download,$folder)
  Rename-Item -LiteralPath (Join-Path $folder 'electron.exe') -NewName 'SteamGiftBrowser.exe'
  $appPath = Join-Path $folder 'resources/app'
  $codePath = Join-Path $appPath 'app'
  New-Item -ItemType Directory -Path $codePath -Force | Out-Null
  $files = @('adapter.mjs','core.mjs','main.mjs','panel.css','panel.html','panel.mjs','preload.cjs','review.mjs','rules.mjs','shell.css','shell.mjs','steam.mjs')
  foreach ($file in $files) { Copy-Item -LiteralPath (Join-Path $root "app/$file") -Destination $codePath }
  Copy-Item -LiteralPath (Join-Path $root 'package.json') -Destination $appPath
  Copy-Item -LiteralPath (Join-Path $root 'README.md') -Destination $folder
  Test-BrowserLaunch (Join-Path $folder 'SteamGiftBrowser.exe') 'unpacked'
  $zip = Join-Path $work 'SteamGiftBrowser-Windows-x64.zip'
  [IO.Compression.ZipFile]::CreateFromDirectory($folder,$zip,[IO.Compression.CompressionLevel]::Fastest,$true)
  if ($compiler) {
    $exe = Join-Path $work 'SteamGiftBrowser-Windows-x64.exe'
    $version = $meta.version
    if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Expected a numeric application version' }
    Write-Host 'Packaging single-file Windows EXE'
    & $compiler /V2 /INPUTCHARSET UTF8 "/DVERSION=$version" "/DSTAGE=$folder" "/DARTIFACT=$exe" (Join-Path $PSScriptRoot 'portable.nsi')
    if ($LASTEXITCODE -ne 0 -or !(Test-Path -LiteralPath $exe)) { throw 'NSIS failed to build the executable.' }
    # The test must not be able to load any files from the original staged tree.
    Remove-Item -LiteralPath $folder -Recurse -Force
    Test-BrowserLaunch $exe 'standalone'
    Publish-LocalBinary $exe
  }
  Publish-LocalBinary $zip
} finally {
  Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
}
