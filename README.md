# AeroTeX — Editor LaTeX para informes técnicos

Editor de LaTeX en el navegador, al estilo de Overleaf: **código a la izquierda, PDF a la derecha**.
No tiene límites de cuenta, de palabras ni de tiempo de compilación. Los proyectos se guardan en tu
**Google Drive** (por ejemplo en *Mi unidad › UTN*) como archivos `.zip`. Incluye plantillas para informes de la
**UTN — Facultad Regional Haedo** (Ingeniería Aeronáutica).

![Captura de AeroTeX](docs/captura.jpg)

---

## 1. Publicar la página (una sola vez)

La herramienta es una página estática: GitHub la publica gratis con **GitHub Pages**.

1. Entrá al repositorio en GitHub → pestaña **Settings** (Configuración).
2. En el menú de la izquierda, abrí **Pages**.
3. En **Build and deployment → Source** elegí **Deploy from a branch**.
4. En **Branch** elegí la rama donde está el código (`main` una vez que se fusione el cambio) y la carpeta **`/ (root)`**. Tocá **Save**.
5. Esperá 1–2 minutos. La dirección queda en la misma pantalla, normalmente:
   **https://lag-fc.github.io/Herramienta_Elo/**

> Consejo: agregala a favoritos. Funciona en Chrome, Edge y Firefox, en computadora y también en el celular.

---

## 2. Registrarte e iniciar sesión (una sola vez)

AeroTeX no guarda proyectos en el navegador: los guarda en tu Google Drive. Tu **cuenta de AeroTeX es tu cuenta
de Google** (no hay contraseñas nuevas ni servidor propio).

1. Creá, gratis y una sola vez, los datos de acceso de la página en Google Cloud (unos 10 minutos):
   **ID de cliente OAuth**, **clave de API** y **número de proyecto**. Guía paso a paso:
   **[docs/GOOGLE-DRIVE.md](docs/GOOGLE-DRIVE.md)**.
2. Al abrir AeroTeX aparece la **pantalla de entrada** → **Registrarme (primera vez)** → completá el formulario
   → **Registrarme y conectar con Google**.
3. Listo. Los datos quedan guardados en esa computadora y en tu Google Drive (en una carpeta oculta que solo usa
   AeroTeX). Las próximas veces: **Iniciar sesión con Google**.

* **Otra computadora:** **Ya me registré** → pegá tu ID de cliente, o abrí tu **enlace de acceso rápido**. La
  clave de API, el número de proyecto, la carpeta, el último proyecto y tus preferencias se recuperan de Drive.
* **Cambiar los datos:** botón de tu cuenta (arriba a la derecha) → **Mi cuenta**.
* **Cerrar sesión / Olvidar esta computadora:** en el mismo menú.
* Sin cuenta también se puede: **Entrar sin iniciar sesión** (escribir, compilar, importar y descargar .zip).

---

## 3. Uso diario

| Acción | Cómo |
|---|---|
| Mi cuenta, cerrar sesión | Botón con tu inicial (arriba a la derecha) |
| Abrir un proyecto de Drive | Botón **Abrir** (lista los proyectos de tu carpeta; **Buscar en Drive…** abre otro .zip o un .tex) |
| Guardar en Drive | Botón **Guardar** o <kbd>Ctrl</kbd>+<kbd>S</kbd> (que además compila). La primera vez crea `Nombre.zip`; después lo reescribe |
| Compilar | Botón **Compilar** o <kbd>Ctrl</kbd>+<kbd>Enter</kbd> |
| Recompilar solo al dejar de escribir | Interruptor **AUTO** |
| Ver errores | Panel **PROBLEMAS** (abajo): clic en un error → salta a la línea, con explicación en castellano |
| Ir del PDF al código | **Doble clic** sobre el texto del PDF |
| Insertar figura / tabla / ecuación | Barra de herramientas del editor, o escribí `fig`, `tab`, `eq` y presioná <kbd>Tab</kbd> |
| Autocompletar | Escribí `\` para comandos; dentro de `\cref{`, `\cite{` o `\begin{` aparecen tus etiquetas, referencias y entornos |
| Pegar una captura de pantalla | <kbd>Ctrl</kbd>+<kbd>V</kbd> dentro del editor: se guarda en el proyecto y se inserta la figura |
| Subir imágenes | Botón ⬆ del panel ARCHIVOS o arrastrar los archivos al panel |
| Conteo de palabras | Barra de estado (abajo) → «N palabras» |
| Descargar el PDF | Botón ⤓ de la barra superior |
| Pasar texto de Word, Google Docs o Excel a LaTeX | Botón **A LaTeX** (ver abajo) |

### Transformador a LaTeX

Botón **A LaTeX** de la barra superior (o la dirección `…/Herramienta_Elo/#transformador`).

**Pestaña «Texto».** Copiá en Word, Google Docs, Excel, Hojas de cálculo de Google, LibreOffice o una página web y
pegá con <kbd>Ctrl</kbd>+<kbd>V</kbd>. A la derecha aparece el código LaTeX, **con el mismo formato**:

| En el original | En LaTeX |
|---|---|
| Títulos (estilos *Título 1, 2, 3*) | `\section`, `\subsection`, `\subsubsection` (se quita la numeración escrita a mano: LaTeX numera solo) |
| Negrita, cursiva, subrayado, tachado, superíndice, subíndice | `\textbf`, `\emph`, `\underline`, `\sout`, `\textsuperscript`, `\textsubscript` |
| Viñetas y listas numeradas (también anidadas, y con letras a), b)…) | `itemize`, `enumerate` |
| Tablas, con celdas combinadas | `table` + `tabular` (estilo `booktabs` o con bordes), `\multicolumn`, `\multirow`; columnas de texto largo con `tabularx` |
| Ecuaciones del editor de Word y fórmulas de páginas web (MathML) | `equation` / `$…$` |
| Notas al pie, enlaces, imágenes | `\footnote`, `\href`, `figure` |
| Caracteres especiales (% & # _ $ ° ≤ α …) | escapados para que compilen |

También podés **escribir** texto plano o Markdown (`# Título`, `- viñeta`, `1. lista`, `**negrita**`,
`| tabla |`, `$ecuación$`). Debajo de la entrada se elige el nivel del título más alto, el estilo de las tablas
y si las ecuaciones van numeradas.

**Pestaña «Imagen de tabla».** Pegá una captura de pantalla de una tabla (o elegí una imagen o una foto). El
texto se reconoce **en tu navegador** (no se envía a ningún servidor) y se arma la tabla, incluidas las celdas
combinadas cuando la tabla tiene líneas. Las celdas dudosas quedan en ámbar: hacé clic para corregirlas antes de
insertar. Escribí el título en el campo **Título**.

> Consejos para la imagen: usá una captura nítida (no una foto torcida), con la tabla sola y el texto a tamaño
> normal. Los subíndices, las letras griegas y los símbolos como ² o ° suelen necesitar una corrección a mano
> (por ejemplo, escribí `$C_L$` en la celda).

**Qué hacer con el resultado:**

* **Insertar en el documento**: lo pone en el archivo abierto, donde estaba el cursor, y agrega al preámbulo los
  paquetes que falten (se muestran en verde si tu proyecto ya los tiene y en ámbar si faltan).
* **Guardar como archivo…**: crea un `.tex` nuevo (por ejemplo `secciones/transformado.tex`) y, si querés, agrega
  `\input{…}` donde estaba el cursor.
* **Copiar** o **descargar .tex**: para usarlo en otro lado (Overleaf, TeXstudio…). Sin un proyecto abierto solo
  están estas dos opciones.

El código de la derecha se puede editar antes de insertarlo. Lo pegado vive solo mientras la página está abierta:
no se guarda en el navegador.

### Plantillas incluidas

* **Informe técnico — UTN FRH** (multiarchivo): carátula institucional con tabla de docentes e integrantes y
  recuadro de calificación, resumen, registro de revisiones, índices, nomenclatura, secciones separadas,
  figuras, tablas con `siunitx` (coma decimal), gráficos `pgfplots`, código y bibliografía IEEE (`biblatex`).
  Para completar tus datos editá **solo** `config/datos.tex`. El logo va en `figuras/logo-utn.png`.
* **Trabajo práctico — ejercicios** (un archivo): encabezado, enunciados en recuadro y resultado destacado.
* **Documento en blanco**.

---

## 4. Dónde se guardan tus proyectos

* Cada proyecto es **un archivo `.zip` en tu Google Drive**, en la carpeta que elegiste la primera vez
  (por ejemplo *Mi unidad › UTN*). AeroTeX **no guarda proyectos en el navegador**: el proyecto abierto vive
  solo en la pestaña hasta que lo guardás.
* El punto ámbar en **Guardar** (y «cambios sin guardar» abajo) indica que hay cambios que todavía no están
  en Drive. Si intentás cerrar la pestaña o abrir otro proyecto con cambios sin guardar, AeroTeX te avisa.
* El `.zip` trae todos los archivos y carpetas del proyecto y un índice `aerotex.json` (archivo principal,
  motor, comando para compilar y una huella SHA-256 de cada archivo). Se descomprime con el explorador de
  Windows, se sube tal cual a Overleaf o se compila con TeX Live en una PC. Antes de subirlo, AeroTeX lo
  vuelve a abrir y verifica cada archivo.
* **Versiones anteriores:** Drive conserva el historial del `.zip` (clic derecho → *Información del archivo →
  Administrar versiones*).
* **Dos computadoras a la vez:** si el `.zip` cambió en Drive después de que lo abriste, AeroTeX no lo pisa:
  pregunta si **sobrescribir** o **guardar como copia**.
* Permiso mínimo: AeroTeX solo puede ver los archivos que él creó o que elegiste en el selector de Google;
  no tiene acceso al resto de tu Drive.
* Opcional: **⚙ Ajustes → Guardado automático** guarda solo en Drive cada 2, 5 o 10 minutos si hay cambios.
* También podés **Descargar .zip a la PC** desde el menú del proyecto.
* Si usaste la versión anterior (que guardaba en el navegador), la pantalla de inicio muestra esos proyectos para
  abrirlos y guardarlos en Drive.

---

## 5. Cómo compila

Al compilar, los archivos del proyecto se envían a un servidor público y gratuito con **TeX Live 2026 completo**:

| Servidor | Para qué |
|---|---|
| **YtoTech** (recomendado) | Todo: imágenes, bibliografía (biber/bibtex), varias pasadas automáticas y lista de errores con número de línea. |
| **TeXLive.net** (respaldo) | Si YtoTech no responde. Solo envía archivos de texto (las imágenes aparecen como recuadros) y no da lista de errores. |

Se cambia desde el selector `pdfLaTeX ▾` junto al botón Compilar. Motores disponibles: **pdfLaTeX** (recomendado),
XeLaTeX y LuaLaTeX (LuaLaTeX es lento y en informes grandes puede superar el tiempo del servidor).

Notas:

* No compartas en estos servidores documentos confidenciales: el contenido viaja al servicio para compilarse.
* Los servicios tienen un límite de algunas solicitudes por segundo; AeroTeX espacia y reintenta solo.

---

## 6. Estructura del repositorio

```
index.html               ← la aplicación
assets/css/app.css       ← estilos (tema oscuro/claro)
assets/js/               ← código: app.js (principal), editor.js, pdfview.js, compiler.js,
                           logparser.js (errores), latex-tools.js (esquema, conteo),
                           drive.js (Google Drive), project-zip.js (formato del .zip),
                           account.js (pantalla de entrada, registro, Mi cuenta y perfil
                           sincronizado en Drive), flow-art.js (ilustración de la entrada),
                           drive-config.js (datos públicos de Google Cloud, opcional),
                           legacy.js (recupera proyectos de la versión anterior),
                           transformer.js (sección Transformador a LaTeX), to-latex.js y
                           math-convert.js (texto con formato y ecuaciones → LaTeX),
                           table-ocr.js (imagen de tabla → celdas)
docs/GOOGLE-DRIVE.md     ← guía para conectar Google Drive
templates/               ← plantillas (también se pueden usar fuera de AeroTeX)
  templates.json         ← catálogo de plantillas
vendor/                  ← librerías incluidas: Ace (editor), PDF.js (visor), JSZip, Tesseract (OCR), fuentes
```

### Agregar una plantilla propia

1. Creá una carpeta en `templates/` (por ejemplo `templates/mi-plantilla/`) con sus archivos.
2. Agregá una entrada en `templates/templates.json` con `id`, `name`, `description`, `main` y la lista `files`.

---

## Créditos y licencias

* [Ace](https://ace.c9.io/) (BSD), [PDF.js](https://mozilla.github.io/pdf.js/) (Apache 2.0),
  [JSZip](https://stuk.github.io/jszip/) (MIT), [Tesseract.js](https://github.com/naptha/tesseract.js)
  y su modelo en castellano (Apache 2.0), fuentes JetBrains Mono e IBM Plex Sans (OFL).
  Sus licencias están en `vendor/`.
* Compilación: [latex-on-http / YtoTech](https://github.com/YtoTech/latex-on-http) y [TeXLive.net](https://texlive.net).
