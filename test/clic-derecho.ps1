# Elige varios archivos y pulsa «Convertir con Atomic Convert» en el menú del Explorador
param([string]$Carpeta)
$ErrorActionPreference = 'Stop'
$c = (New-Object -ComObject Shell.Application).Namespace($Carpeta)
$verbos = $c.ParseName('foto.png').Verbs() | ForEach-Object Name
if ($verbos -notcontains 'Convertir con Atomic Convert') { throw "No sale en el menú: $($verbos -join ', ')" }
if (($c.ParseName('raro.xyz').Verbs() | ForEach-Object Name) -contains 'Convertir con Atomic Convert') { throw 'Sale en archivos que no sabe abrir' }
$varios = $c.Items()
$varios.Filter(0x40, '*.png')
if ($varios.Count -ne 2) { throw "Hay $($varios.Count) imágenes" }
$varios.InvokeVerbEx('AtomicConvert')
Start-Sleep 5
