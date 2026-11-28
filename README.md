# AeroTeX — Editor LaTeX para informes técnicos

Editor de LaTeX en el navegador, al estilo de Overleaf: **código a la izquierda, PDF a la derecha**.
No tiene límites de cuenta, de palabras ni de tiempo de compilación. Incluye plantillas para informes de la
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

## 2. Uso diario

| Acción | Cómo |
|---|---|
| Compilar | Botón **Compilar** o <kbd>Ctrl</kbd>+<kbd>S</kbd> |
| Recompilar solo al dejar de escribir | Interruptor **AUTO** |
| Ver errores | Panel **PROBLEMAS** (abajo): clic en un error → salta a la línea, con explicación en castellano |
| Ir del PDF al código | **Doble clic** sobre el texto del PDF |
| Insertar figura / tabla / ecuación | Barra de herramientas del editor, o escribí `fig`, `tab`, `eq` y presioná <kbd>Tab</kbd> |
| Autocompletar | Escribí `\` para comandos; dentro de `\cref{`, `\cite{` o `\begin{` aparecen tus etiquetas, referencias y entornos |
| Pegar una captura de pantalla | <kbd>Ctrl</kbd>+<kbd>V</kbd> dentro del editor: se guarda en el proyecto y se inserta la figura |
| Subir imágenes | Botón ⬆ del panel ARCHIVOS o arrastrar los archivos al panel |
| Conteo de palabras | Barra de estado (abajo) → «N palabras» |
| Descargar el PDF | Botón ⤓ de la barra superior |

### Plantillas incluidas

* **Informe técnico — UTN FRH** (multiarchivo): carátula institucional con tabla de docentes e integrantes y
  recuadro de calificación, resumen, registro de revisiones, índices, nomenclatura, secciones separadas,
  figuras, tablas con `siunitx` (coma decimal), gráficos `pgfplots`, código y bibliografía IEEE (`biblatex`).
  Para completar tus datos editá **solo** `config/datos.tex`. El logo va en `figuras/logo-utn.png`.
* **Trabajo práctico — ejercicios** (un archivo): encabezado, enunciados en recuadro y resultado destacado.
* **Documento en blanco**.

---

## 3. Dónde se guardan tus proyectos (importante)

* Los proyectos se guardan **en el navegador** de tu computadora (no en GitHub ni en un servidor).
* Si borrás los datos de navegación o cambiás de computadora, no los vas a ver.
* **Respaldo:** menú del proyecto (arriba a la izquierda) → **Exportar proyecto (.zip)**. Ese .zip se puede
  volver a **Importar**, subir a Overleaf o compilar con TeX Live en tu PC.

---

## 4. Cómo compila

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

## 5. Estructura del repositorio

```
index.html               ← la aplicación
assets/css/app.css       ← estilos (tema oscuro/claro)
assets/js/               ← código: app.js (principal), editor.js, pdfview.js, compiler.js,
                           logparser.js (errores), latex-tools.js (esquema, conteo), db.js (guardado)
templates/               ← plantillas (también se pueden usar fuera de AeroTeX)
  templates.json         ← catálogo de plantillas
vendor/                  ← librerías incluidas: Ace (editor), PDF.js (visor), JSZip, fuentes
```

### Agregar una plantilla propia

1. Creá una carpeta en `templates/` (por ejemplo `templates/mi-plantilla/`) con sus archivos.
2. Agregá una entrada en `templates/templates.json` con `id`, `name`, `description`, `main` y la lista `files`.

---

## Créditos y licencias

* [Ace](https://ace.c9.io/) (BSD), [PDF.js](https://mozilla.github.io/pdf.js/) (Apache 2.0),
  [JSZip](https://stuk.github.io/jszip/) (MIT), fuentes JetBrains Mono e IBM Plex Sans (OFL).
  Sus licencias están en `vendor/`.
* Compilación: [latex-on-http / YtoTech](https://github.com/YtoTech/latex-on-http) y [TeXLive.net](https://texlive.net).
