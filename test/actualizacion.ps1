# Instala una versión vieja, le sirve la nueva desde este mismo equipo y comprueba que se actualiza sola al cerrarla
param([string]$Nueva)
$ErrorActionPreference = 'Stop'
Start-Sleep 3
Start-Process (Get-ChildItem vieja/*.exe).FullName -ArgumentList '/S' -Wait
$app = (Get-ChildItem "$env:LOCALAPPDATA/Programs" -Recurse -Filter 'Atomic Convert.exe' | Select-Object -First 1).FullName
function Version { (Get-Item $app -ErrorAction SilentlyContinue).VersionInfo.ProductVersion }
if ((Version) -notlike '0.0.1*') { throw "No está la vieja, sino la $(Version)" }
Set-Content (Join-Path (Split-Path $app) 'resources/app-update.yml') "provider: generic`nurl: http://127.0.0.1:8099`nupdaterCacheDirName: atomic-convert-updater"
$web = Start-Process python -ArgumentList '-m', 'http.server', '8099', '--bind', '127.0.0.1', '--directory', 'salida' -PassThru -RedirectStandardError web.log
try {
  foreach ($i in 1..30) { try { [void](Invoke-WebRequest http://127.0.0.1:8099/latest.yml); break } catch { Start-Sleep 1 } }
  if ((Get-Content salida/latest.yml -Raw) -notmatch 'releaseNotes:[\s\S]*"n"') { throw 'latest.yml va sin novedades' }
  $p = Start-Process $app -PassThru
  $bajada = Join-Path $env:LOCALAPPDATA 'atomic-convert-updater/pending/update-info.json'
  foreach ($i in 1..60) { Start-Sleep 1; if (Test-Path $bajada) { break } }
  if (-not (Test-Path $bajada)) { throw 'No ha bajado la versión nueva' }
  Start-Sleep 3
  $p.Refresh(); [void]$p.CloseMainWindow()
  foreach ($i in 1..60) { Start-Sleep 1; if ((Version) -like "$Nueva*") { break } }
  if ((Version) -notlike "$Nueva*") { throw "Sigue en la $(Version)" }
  "Actualizada sola a la $(Version)"
} catch {
  Get-ChildItem $env:APPDATA -Recurse -Filter actualizar.log | ForEach-Object { $_.FullName; Get-Content $_.FullName }
  '--- servidor'; Get-Content web.log
  '--- caché'; Get-ChildItem "$env:LOCALAPPDATA/atomic-convert-updater" -Recurse | ForEach-Object { "$($_.FullName) $($_.Length)" }
  '--- procesos'; Get-Process | Where-Object Path -like '*Atomic Convert*' | ForEach-Object { "$($_.Id) $($_.Path)" }
  throw
} finally { Stop-Process $web -ErrorAction SilentlyContinue }
