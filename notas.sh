#!/usr/bin/env bash
# El texto de la página de Releases. $1: carpeta con lo que se publica; $2: el texto de la versión anterior.
# Al final lleva la lista entera escondida: es lo que lee la app de Android para contar qué trae la versión nueva.
set -euo pipefail
N="$(dirname "$0")/ui/novedades.json"
antes=$(grep -oP '<!--novedades \K.*(?=-->)' <<< "${2:-}" | jq '.[0].n' || true)
lista() { jq -r --argjson v "${antes:-0}" --arg d "$1" '.[] | select(.n > $v) | .[$d] // [] | .[] | "- " + .' "$N"; }
pc=$(lista pc); movil=$(lista movil)
if [ -n "$pc" ] && [ "$pc" = "$movil" ]; then printf '## Novedades\n%s\n\n' "$pc"; else
  if [ -n "$pc" ]; then printf '## Novedades en Windows\n%s\n\n' "$pc"; fi
  if [ -n "$movil" ]; then printf '## Novedades en Android\n%s\n\n' "$movil"; fi
fi
printf 'Windows: descarga el .exe y ábrelo.'
if compgen -G "$1/*.apk" > /dev/null; then printf ' Android: el APK arm64-v8a es el de casi todos los móviles.'; fi
printf '\n\n<!--novedades %s-->\n' "$(jq -c . "$N")"
