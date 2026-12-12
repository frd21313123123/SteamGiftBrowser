# Windows PowerShell 5.1 or PowerShell 7. A clean archive is assembled from an allowlist.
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
$zip = Join-Path $out 'SteamGiftBrowser-Windows-x64.zip'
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
  Write-Host 'Running offline smoke test'
  $logPath = Join-Path $work 'smoke.log'
  $errorsPath = Join-Path $work 'smoke-errors.log'
  $process = Start-Process -FilePath (Join-Path $folder 'SteamGiftBrowser.exe') -ArgumentList '--self-test' -WorkingDirectory $folder -RedirectStandardOutput $logPath -RedirectStandardError $errorsPath -PassThru
  if (-not $process.WaitForExit(60000)) {
    $process.Kill()
    throw 'Smoke test timed out'
  }
  if (Test-Path $logPath) { Get-Content -LiteralPath $logPath | Write-Host }
  if ($process.ExitCode -ne 0) {
    if (Test-Path $errorsPath) { Get-Content -LiteralPath $errorsPath | Write-Host }
    throw "Smoke test failed ($($process.ExitCode))"
  }
  $newZip = Join-Path $work 'built.zip'
  [IO.Compression.ZipFile]::CreateFromDirectory($folder,$newZip,[IO.Compression.CompressionLevel]::Fastest,$true)
  Move-Item -LiteralPath $newZip -Destination $zip -Force
  $hash=(Get-FileHash $zip -Algorithm SHA256).Hash.ToLowerInvariant()
  Set-Content -LiteralPath "$zip.sha256" -Encoding ASCII -Value "$hash  SteamGiftBrowser-Windows-x64.zip"
  Write-Host "Built $zip"
} finally {
  Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction SilentlyContinue
}
