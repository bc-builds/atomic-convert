#!/bin/bash
# Fabrica un archivo de cada tipo en $1, con herramientas ajenas a la app
export LC_ALL=C.UTF-8
set -e
mkdir -p "$1"; cd "$1"
S="-f lavfi -i testsrc2=s=321x241:r=25:d=2"; A="-f lavfi -i sine=440:d=2"; F="ffmpeg -v error -y"
$F $S $A -c:v libx264 -pix_fmt yuv420p -c:a aac clip.mp4
$F -i clip.mp4 -c copy clip.mkv; $F -i clip.mp4 -c copy clip.mov; $F -i clip.mp4 -c copy clip.ts; $F -i clip.mp4 -c copy clip.flv
$F -i clip.mp4 -c:v libvpx -c:a libvorbis clip.webm; $F -i clip.mp4 -c:v mpeg4 -c:a libmp3lame clip.avi; $F -i clip.mp4 clip.wmv; $F -i clip.mp4 clip.mpg
$F $S mudo.mp4
$F $A -metadata title="Canción" sin.mp3; convert -size 300x300 xc:red portada.jpg
$F -i sin.mp3 -i portada.jpg -map 0 -map 1 -c copy -disposition:v attached_pic -id3v2_version 3 son.mp3; rm sin.mp3 portada.jpg
for e in m4a wav flac ogg opus aac wma aiff; do $F -i son.mp3 -vn son.$e; done
convert -size 640x427 plasma:red-blue foto.jpg
convert -size 200x200 xc:none -fill red -draw 'circle 100,100 100,20' alfa.png
convert foto.jpg foto.webp; convert foto.jpg foto.tiff; convert foto.jpg foto.bmp; convert foto.jpg foto.psd; convert alfa.png foto.tga; convert foto.jpg foto.jp2
convert foto.jpg -colorspace CMYK cmyk.jpg; cp foto.jpg mentira.png
convert -size 60x40 xc:red xc:lime xc:blue -set delay 20 -loop 0 anim.gif
convert foto.jpg alfa.png escaneo.tif
convert alfa.png -define icon:auto-resize=16,64,128 icono.ico
echo '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 12"><rect width="24" height="12" fill="teal"/><text x="2" y="9" font-size="8">Ñu</text></svg>' > dibujo.svg
cat > doc.md <<'M'
# Informe de otoño

Un párrafo con **negrita**, *cursiva*, `código` y [enlace](https://example.com). ¿Qué tal, señor Núñez? 5 € — «vale».

## Listas

- uno
- dos
  - dentro
- tres

1. primero
2. segundo

| Nombre | Precio |
|---|---|
| Café | 1,20 |
| Té | 0,90 |

> Una cita.

```
x = 1
  y = 2
```

![rojo](alfa.png)

# Segundo capítulo

Fin del documento.
M
pandoc doc.md -o doc.docx; pandoc doc.md -o doc.odt; pandoc doc.md -o doc.epub --metadata title=Informe; pandoc doc.md -s --embed-resources --metadata title=Informe -o doc.html; pandoc doc.md -s -o doc.rtf
soffice --headless --convert-to pdf doc.docx >/dev/null 2>&1; soffice --headless --convert-to doc doc.docx >/dev/null 2>&1
pandoc doc.md -o charla.pptx
printf 'Primera línea con ñ\nsegunda\n\nOtro párrafo\n' | iconv -f utf8 -t latin1 > nota.txt
printf 'Código;Nombre;Precio;Fecha\n00123;Peña;1,5;2024-03-01\n7;"López; Ana";20;2024-12-31\n' | iconv -f utf8 -t latin1 > tabla.csv
mkdir u8; iconv -f latin1 -t utf8 tabla.csv > u8/tabla.csv; soffice --headless --convert-to xlsx --infilter='CSV:59,34,76' u8/tabla.csv >/dev/null 2>&1; soffice --headless --convert-to ods tabla.xlsx >/dev/null 2>&1; soffice --headless --convert-to xls tabla.xlsx >/dev/null 2>&1; rm -r u8
echo '{"clientes":[{"id":1,"nombre":"Íñigo","tags":["a","b"]},{"id":2,"nombre":"Zoe & Co","baja":true}]}' > datos.json
printf 'clientes:\n  - id: 1\n    nombre: Íñigo\n  - id: 2\n    nombre: Zoe\n' > datos.yml
echo '<?xml version="1.0"?><tienda abierta="sí"><libro id="1"><t>Uno</t></libro><libro id="2"><t>Dos</t></libro></tienda>' > datos.xml
printf '1\r\n00:00:01,000 --> 00:00:02,500\r\n<i>¡Hola!</i>\r\n\r\n2\r\n00:01:03,040 --> 00:01:04,000\r\nLínea 1\r\nLínea 2\r\n' | iconv -f utf8 -t latin1 > sub.srt
$F -sub_charenc latin1 -i sub.srt sub.vtt; $F -sub_charenc latin1 -i sub.srt sub.ass
mkdir -p cosas/dentro; echo hola > 'cosas/año.txt'; cp foto.jpg cosas/dentro/; zip -qr pack.zip cosas; tar czf pack.tar.gz cosas; tar cf pack.tar cosas; tar cJf pack.tar.xz cosas; zip -qrP clave secreto.zip cosas; rm -r cosas
cp "$(dirname "$2")/JetBrainsMono.ttf" letra.ttf
echo roto > roto.docx; echo roto > roto.png; echo roto > roto.mp4; echo roto > roto.pdf; echo roto > roto.xlsx; echo roto > roto.zip; : > vacio.jpg
