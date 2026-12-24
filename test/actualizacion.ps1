# Con una versión vieja instalada y un GitHub de mentira en este mismo equipo: huella mala, trabajo a medias, actualización de verdad y una versión que falla
param([string]$Nueva)
$ErrorActionPreference = 'Stop'
$datos = Join-Path $env:APPDATA 'Atomic Convert'; $log = Join-Path $datos 'actualizar.log'
$cache = Join-Path $env:LOCALAPPDATA 'atomic-convert-updater'
$env:ATOMIC_CONVERT_VERSIONES = 'http://127.0.0.1:8099'
Start-Sleep 3
Start-Process (Get-ChildItem vieja/*.exe).FullName -ArgumentList '/S' -Wait
$app = (Get-ChildItem "$env:LOCALAPPDATA/Programs" -Recurse -Filter 'Atomic Convert.exe' | Select-Object -First 1).FullName
$env:APP = $app

function Version { (Get-Item $app -ErrorAction SilentlyContinue).VersionInfo.ProductVersion }
function Exigir($bien, $que) { if (-not $bien) { throw "MAL: $que" }; "bien: $que" }
function Veces($texto) { if (Test-Path $log) { @(Select-String -Path $log -SimpleMatch $texto).Count } else { 0 } }
function Servidor { Set-Content (Join-Path (Split-Path $app) 'resources/app-update.yml') "provider: generic`nurl: http://127.0.0.1:8099`nupdaterCacheDirName: atomic-convert-updater" }
function Publicar($version, $exe, $sha256) {
  $nombre = "Atomic-Convert-Instalador-$version.exe"
  Copy-Item $exe "web/$nombre" -Force
  $b = [IO.File]::ReadAllBytes((Resolve-Path "web/$nombre"))
  $sha512 = [Convert]::ToBase64String([Security.Cryptography.SHA512]::HashData($b))
  Set-Content web/latest.yml "version: $version`nfiles:`n  - url: $nombre`n    sha512: $sha512`n    size: $($b.Length)`npath: $nombre`nsha512: $sha512`nreleaseDate: '2026-01-01T00:00:00.000Z'"
  if (-not $sha256) { $sha256 = (Get-FileHash "web/$nombre" -Algorithm SHA256).Hash.ToLower() }
  @{ assets = @(@{ name = 'Atomic-Convert-arm64-v8a.apk'; digest = 'sha256:00' }, @{ name = $nombre; digest = "sha256:$sha256" }) } | ConvertTo-Json -Depth 4 | Set-Content "web/releases/tags/v$version"
}
# Abre la app, espera a que el registro diga algo nuevo y la cierra como lo harías tú
function Usar($texto) {
  $antes = Veces $texto
  $p = Start-Process $app -PassThru
  foreach ($i in 1..90) { Start-Sleep 1; if ((Veces $texto) -gt $antes) { break } }
  if ((Veces $texto) -le $antes) { throw "El registro no dice: $texto" }
  Start-Sleep 3
  $p.Refresh(); [void]$p.CloseMainWindow()
  if (-not $p.WaitForExit(20000)) { Stop-Process $p -Force; throw 'No se ha cerrado' }
}
function Abiertas { @(Get-Process | Where-Object Path -eq $app).Count }

Exigir ((Get-Content salida/latest.yml -Raw) -match 'releaseNotes:[\s\S]*"n"') 'latest.yml lleva las novedades'
Exigir ((Version) -like '0.0.1*') 'está la vieja'
Exigir (-not (Test-Path (Join-Path (Split-Path $app) 'resources/elevate.exe'))) 'no lleva con qué pedir administrador'
Servidor
New-Item web/releases/tags -ItemType Directory -Force | Out-Null
$web = Start-Process python -ArgumentList '-m', 'http.server', '8099', '--bind', '127.0.0.1', '--directory', 'web' -PassThru -RedirectStandardError web.log
try {
  $exe = (Get-ChildItem salida/*.exe).FullName
  Publicar $Nueva $exe ('0' * 64)
  foreach ($i in 1..30) { try { [void](Invoke-WebRequest http://127.0.0.1:8099/latest.yml); break } catch { Start-Sleep 1 } }

  '--- huella que no coincide'
  Usar 'no coincide con el publicado'
  Start-Sleep 5
  Exigir ((Version) -like '0.0.1*' -and (Veces 'Instalando la') -eq 0) 'no la instala'
  Exigir (-not (Get-ChildItem "$cache/pending" -Filter *.exe -ErrorAction SilentlyContinue)) 'la borra'

  '--- cerrar con una conversión a medias'
  Publicar $Nueva $exe
  node test/a-medias.mjs
  if ($LASTEXITCODE) { throw 'a-medias.mjs' }
  Start-Sleep 5
  Exigir ((Version) -like '0.0.1*' -and (Veces "No instalo la ${Nueva}: había una conversión a medias") -eq 1) 'no la instala'

  '--- actualización normal'
  $ajustes = Join-Path $datos 'ajustes.json'
  Set-Content $ajustes (@{ carpeta = $env:TEMP } | ConvertTo-Json)
  $antes = (Get-FileHash $ajustes).Hash
  $icono = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Atomic Convert.lnk'
  Exigir (Test-Path $icono) 'el instalador pone el icono'
  Remove-Item $icono
  Usar "La $Nueva está bajada y comprobada"
  foreach ($i in 1..60) { Start-Sleep 1; if ((Version) -like "$Nueva*") { break } }
  Exigir ((Version) -like "$Nueva*") "se instala sola al cerrar: $(Version)"
  Start-Sleep 8
  Exigir ((Abiertas) -eq 0) 'no vuelve a abrirse'
  Exigir ((Get-FileHash $ajustes).Hash -eq $antes) 'conserva los ajustes'
  Exigir (-not (Test-Path $icono)) 'no repone el icono quitado'

  '--- una versión que nunca llega a instalarse'
  Servidor
  Publicar '99.0.0' "$env:SystemRoot\System32\whoami.exe"
  foreach ($n in 1..2) {
    Usar 'La 99.0.0 está bajada y comprobada'
    Start-Sleep 3
    Exigir ((Veces 'Instalando la 99.0.0') -eq $n) "intento $n"
  }
  Exigir ((Veces "La $Nueva ha quedado instalada") -eq 1) 'apunta que la buena quedó puesta'
  Usar 'La 99.0.0 ya ha fallado 2 veces: no insisto'
  Start-Sleep 3
  Exigir ((Veces 'Instalando la 99.0.0') -eq 2) 'no hay tercer intento'
  Exigir ((Version) -like "$Nueva*") 'sigue la que estaba'
  Exigir ((Get-FileHash $ajustes).Hash -eq $antes) 'y los ajustes'
  "Actualizada sola a la $(Version)"
} catch {
  $_ | Out-String
  '--- registro'; if (Test-Path $log) { Get-Content $log -Tail 120 } else { Get-ChildItem $env:APPDATA -Recurse -Filter actualizar.log | ForEach-Object FullName }
  '--- servidor'; Get-Content web.log -Tail 40
  '--- caché'; Get-ChildItem $cache -Recurse | ForEach-Object { "$($_.FullName) $($_.Length)" }
  throw
} finally { Stop-Process $web -ErrorAction SilentlyContinue }
