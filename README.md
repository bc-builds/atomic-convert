<img src="ui/logo.svg" width="120" alt="Logo de Atomic Convert">

# Atomic Convert

Convierte archivos de un formato a otro, uno o muchos a la vez, en tu propio aparato: no se sube nada a ningún sitio.
Solo ofrece conversiones con sentido. La misma interfaz sirve para el **ordenador** (Windows y Mac, con Electron) y para **Android** (APK en `android/`).

| Tipo | Entra | Sale |
|---|---|---|
| Imágenes | png jpg webp avif heic gif tiff bmp ico svg psd jxl jp2 tga dds exr hdr xcf y fotos RAW | jpg png webp avif gif tiff bmp ico jxl pdf (y vídeo, desde gif) |
| Vídeo | mp4 mkv webm mov avi wmv flv mpg ts 3gp… | mp4 mkv webm mov avi gif, o solo el audio |
| Audio | mp3 m4a wav flac ogg opus aac wma aiff… | mp3 m4a wav flac ogg opus aiff |
| Documentos | pdf docx odt md html txt epub | pdf docx html md txt epub (un pdf, también en jpg o png) |
| Hojas y datos | xlsx xls ods csv tsv json yaml xml | xlsx ods csv tsv json yaml xml pdf html |
| Otros | subtítulos, comprimidos (rar incluido), fuentes | srt vtt ass txt / zip 7z tar tar.gz / ttf woff woff2 |

Lo convertido va a `Descargas/Atomic Convert`. Nunca pisa un archivo que ya exista.

**Tamaño máximo:** en imágenes, vídeo y audio puedes pedir que no pase de tantos MB, también sin cambiar de formato («MP4 más ligero o recortado»).
La app reparte la calidad y, si hace falta, encoge la imagen.

**Tamaño de las fotos:** puedes encogerlas por ancho, por lado largo o por porcentaje, una o muchas a la vez y también sin cambiar de formato. Nunca las agranda: la que ya es más pequeña se queda con su tamaño.

**PDF:** varios se juntan en uno, en el orden que elijas. De uno puedes sacar o quitar páginas (`1-3, 5, 8-`) o partirlo en un PDF por página, y a todos comprimirlos y ponerles o quitarles la contraseña
(AES-256; para quitarla hay que saberla). Al sacar páginas no queda dentro nada de las otras. Comprimir solo toca las fotos: el texto sigue siendo texto.

**Recortar:** en un vídeo o audio puedes quedarte solo con un trozo, también sin cambiar de formato. El corte es exacto, así que el vídeo se rehace.

**Cuánto queda:** los vídeos y audios largos dicen el tiempo que falta, según lo rápido que va el último medio minuto. En Windows, el icono de la barra de tareas enseña el progreso de todo lo que hay en cola.

**Tarjeta gráfica (ordenador):** si hay una NVIDIA, Intel o AMD que funcione, sale una casilla para hacer con ella los MP4, MKV y MOV. Va más rápido y,
a igual tamaño, se ve algo peor. Si no puede con un vídeo, se repite con el procesador.

**Clic derecho en Windows:** elige uno o varios archivos en el Explorador y pulsa «Convertir con Atomic Convert». En Windows 11 está en «Mostrar más opciones».

**En Mac** (macOS 12 o más nuevo): descarga el `.dmg` de Releases, `Apple-Silicon` si tiene chip M1 o más nuevo e `Intel` si es de los de antes. Ábrelo y arrastra la app a Aplicaciones.
No está firmada con una cuenta de Apple, así que la primera vez macOS la frena: Ajustes del Sistema, Privacidad y seguridad, **Abrir igualmente** (en macOS 12: Preferencias del Sistema, Seguridad y privacidad, General). Los archivos también entran con «Abrir con» o soltándolos sobre el icono.

**Con LibreOffice instalado** (solo ordenador) se abren también doc, rtf, ppt, pptx y odp, y los documentos de oficina salen a PDF calcados al original.

## Límites

- De un PDF se saca el texto con sus títulos y párrafos, no la maquetación. Si es un escaneo no hay texto que sacar.
- En el móvil, el PDF de documentos solo admite alfabeto latino, griego y cirílico, y no lleva emojis.
- Lo que no es vídeo ni audio se carga entero en memoria: hasta 1,5 GB en el ordenador y 250 MB en el móvil.

## Ordenador

Necesitas Node.js 22 o más nuevo. En Linux, también ffmpeg.

    npm install
    npm start

`npm run dist` hace el instalador de Windows en `salida/`, y `npm run dist:mac`, en un Mac, el `.dmg` para su procesador.

## Android

Android 10 o más nuevo. Desde cualquier app: **Compartir → Atomic Convert**. Solo usa internet para mirar si hay versión nueva; tus archivos no salen del móvil.

    npm install && npm run build
    cd android && ./gradlew assembleRelease

Para firmar siempre con la misma clave, crea `android/firma.properties` con `archivo`, `alias` y `clave`. No subas nunca ese archivo ni el `.jks`.

## Versiones automáticas

Con cada cambio en `main`, GitHub Actions (`.github/workflows/versiones.yml`) compila las apps, las prueba (las de Windows y Mac instaladas
de verdad, la de Android en un emulador) y publica una versión en **Releases**. Si algo falla, no publica.
El APK solo se publica si existe el secreto `FIRMA`: el zip con `firma.properties` y el `.jks`, en base64, igual que en Atomic Download.

La de Windows busca al abrirse y cada 6 horas, baja la versión nueva por detrás, comprueba que su SHA-256 es el de GitHub y la instala al cerrarla,
salvo con una conversión a medias o Windows apagándose. Si una versión falla dos veces, deja de insistir. Lo apunta todo en `%APPDATA%\Atomic Convert\actualizar.log`. La de Android la baja con wifi (con datos pregunta antes) y se instala con un toque;
la primera vez hay que darle permiso para instalar apps. Todas, solo si el repositorio es público.

La de Mac hace lo mismo que la de Windows, pero la cambia `mac/instalar.sh`: lo que trae Electron para eso pide firmar con una cuenta de Apple. Solo se actualiza si está en Aplicaciones. Va con Electron 43 (en `mac/montar.mjs`), el último que funciona en macOS 12. Su registro, en `~/Library/Application Support/Atomic Convert/actualizar.log`.

Para contar lo que trae una versión, añade arriba en `ui/novedades.json` una entrada con el `n` siguiente (`pc`, `movil` o las dos; `mac` solo sale en Releases). Sale en el aviso
de versión nueva, una vez tras actualizar y en Releases. Sin entrada nueva, no sale nada.

## Por dentro

- `ui/formatos.ts`: qué se convierte en qué. Todo lo que se ofrece sale de ahí.
- `ui/motores/`: cómo se convierte. `ui/puente.ts`: lo que la interfaz le pide al aparato (`src/` en el ordenador, Kotlin en Android).
- `npm test` abre la app y convierte una muestra de cada tipo a todo lo que ofrece (en Linux, con ffmpeg, ImageMagick, pandoc, LibreOffice y poppler).

## Créditos

FFmpeg (GPL), ImageMagick, 7-Zip, [qpdf](https://github.com/qpdf/qpdf) (Apache-2.0), PDF.js, Mammoth, SheetJS, docx, pdfmake, [youtubedl-android](https://github.com/yausername/youtubedl-android) (GPL-3.0) por el ffmpeg de Android, [jellyfin-ffmpeg](https://github.com/jellyfin/jellyfin-ffmpeg) (GPL-3.0) por el de Mac, y la fuente JetBrains Mono (OFL).

## Licencia

[GPL-3.0](LICENSE): puedes usarla, cambiarla y compartirla. Si repartes una versión tuya, comparte también su código con esta misma licencia.
Lo hecho por otros conserva la suya. En 7-Zip (LGPL), la parte que abre RAR no se puede usar para hacer un compresor de RAR.
