# Builds dist/digest-for-youtube-<version>.zip for the Chrome Web Store: only the files the
# extension needs (no dev/, docs or scripts). Entry names use forward slashes, which the store
# requires (PowerShell 5.1's Compress-Archive writes backslashes).
# Run from anywhere:  powershell -ExecutionPolicy Bypass -File scripts\package.ps1
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$version = (Get-Content (Join-Path $root "manifest.json") -Raw | ConvertFrom-Json).version
$include = @("manifest.json", "background.js", "content.js", "content.css", "shared.js", "youtube.js",
             "popup.html", "popup.js", "icons", "_locales")

$dist = Join-Path $root "dist"
New-Item -ItemType Directory -Force $dist | Out-Null
$zipPath = Join-Path $dist "digest-for-youtube-$version.zip"
if (Test-Path $zipPath) { Remove-Item $zipPath -Confirm:$false }

Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$zip = [System.IO.Compression.ZipFile]::Open($zipPath, "Create")
try {
  foreach ($item in $include) {
    foreach ($file in Get-ChildItem (Join-Path $root $item) -Recurse -File) {
      $entry = $file.FullName.Substring($root.Length + 1).Replace("\", "/")
      [void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $file.FullName, $entry)
    }
  }
} finally {
  $zip.Dispose()
}
Write-Host "Created $zipPath"
