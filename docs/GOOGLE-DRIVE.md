# Conectar AeroTeX con Google Drive

AeroTeX guarda cada proyecto en tu Google Drive como un archivo **`Nombre.zip`** dentro de la carpeta que elijas
(por ejemplo **Mi unidad › UTN**). Para que una página web pueda escribir en tu Drive, Google exige que el sitio
tenga sus propios datos de acceso en **Google Cloud**. Se crean gratis y **una sola vez** (unos 10 minutos).

Vas a obtener tres datos:

| Dato | Ejemplo | Para qué |
|---|---|---|
| **ID de cliente OAuth** | `1234567890-abc123.apps.googleusercontent.com` | Iniciar sesión con tu cuenta de Google |
| **Clave de API** | `AIzaSy…` (39 caracteres) | Abrir el selector de archivos de Google (elegir la carpeta UTN o un .zip) |
| **Número de proyecto** | `123456789012` | Que el selector le dé acceso a AeroTeX a lo que elegís |

> **¿Es seguro?** AeroTeX pide el permiso más limitado de Drive (`drive.file`): solo puede ver y modificar
> los archivos que **él mismo creó** o que **vos elegiste** en el selector de Google. No puede leer el resto de
> tu Drive. El inicio de sesión dura una hora, vive solo en la pestaña y no se guarda en ningún lado.
> Estos tres datos no son secretos: funcionan únicamente desde la dirección de tu página.

---

## Paso 1 — Crear el proyecto en Google Cloud

1. Entrá a **<https://console.cloud.google.com/>**.
   * Podés usar cualquier cuenta de Google. Si la cuenta de la facultad no te deja crear proyectos,
     usá una cuenta personal (Gmail): **la cuenta donde se guardan los archivos se elige después** y puede ser otra.
2. Arriba a la izquierda, en el selector de proyectos → **Proyecto nuevo**.
3. Nombre: `AeroTeX` → **Crear**. Esperá unos segundos y asegurate de que quede seleccionado arriba.

## Paso 2 — Habilitar las dos API

1. Menú ☰ → **APIs y servicios** → **Biblioteca**.
2. Buscá **Google Drive API** → entrá → **Habilitar**.
3. Volvé a la Biblioteca, buscá **Google Picker API** → **Habilitar**.

## Paso 3 — Pantalla de consentimiento (Google Auth Platform)

1. Menú ☰ → **Google Auth Platform** (en algunas versiones: *APIs y servicios → Pantalla de consentimiento de OAuth*)
   → **Comenzar**.
2. **Información de la app**: nombre `AeroTeX`, correo de asistencia: el tuyo → **Siguiente**.
3. **Público**: **Externo** → **Siguiente**.
4. **Información de contacto**: tu correo → **Siguiente** → aceptá la política → **Crear**.
5. En el menú de la izquierda → **Público** → sección **Usuarios de prueba** → **Agregar usuarios** →
   escribí **la cuenta donde querés guardar los proyectos** (tu cuenta `@alumnos.frh.utn.edu.ar`) → **Guardar**.

> La app queda en estado **Prueba**: alcanza para uso personal y no hace falta publicarla ni verificarla.
> Solo pueden entrar las cuentas que agregues como usuarios de prueba.

## Paso 4 — ID de cliente OAuth

1. **Google Auth Platform** → **Clientes** → **Crear cliente**
   (o *APIs y servicios → Credenciales → Crear credenciales → ID de cliente de OAuth*).
2. Tipo de aplicación: **Aplicación web**. Nombre: `AeroTeX web`.
3. **Orígenes autorizados de JavaScript** → **Agregar URI** →

   ```
   https://lag-fc.github.io
   ```

   (exactamente así: sin `/` al final y sin `/Herramienta_Elo`). *URI de redireccionamiento*: dejalo vacío.
4. **Crear** y copiá el **ID de cliente** (termina en `.apps.googleusercontent.com`). El *secreto del cliente* no se usa.

## Paso 5 — Clave de API (para el selector de Google)

1. **APIs y servicios** → **Credenciales** → **Crear credenciales** → **Clave de API**. Copiala.
2. Abrí la clave (**Editar clave de API**) y restringila:
   * **Restricciones de aplicaciones** → **Sitios web** → agregá `https://lag-fc.github.io/*`
   * **Restricciones de API** → **Restringir clave** → marcá **Google Picker API**
3. **Guardar**.

## Paso 6 — Número de proyecto

En la página principal del proyecto (**Panel** / *Dashboard*, tarjeta *Información del proyecto*) o en
**IAM y administración → Configuración**, copiá el **Número del proyecto** (solo dígitos; no es el *ID del proyecto*).

## Paso 7 — Cargar los datos en AeroTeX

1. Abrí AeroTeX → **⚙ Ajustes** → sección **GOOGLE DRIVE** → **Datos de Google Cloud → Editar…**
   (también aparece solo la primera vez que tocás **Abrir** o **Guardar**).
2. Pegá el **ID de cliente**, la **Clave de API** y el **Número de proyecto**.
   En **Cuenta de Google donde guardar** escribí tu cuenta de la facultad: AeroTeX la sugiere al iniciar sesión
   y te avisa si entrás con otra cuenta por error.
3. **Guardar y conectar**. Se abre la ventana de Google:
   * elegí tu cuenta `@alumnos.frh.utn.edu.ar`;
   * si aparece *«Google no verificó esta app»* → **Continuar** (es tu propia app en modo prueba);
   * aceptá el permiso *«Ver, editar, crear y borrar solo los archivos específicos de Google Drive que uses con esta app»*.

Los datos quedan guardados en ese navegador. En otra computadora se cargan una vez más.

## Paso 8 — Elegir la carpeta y guardar por primera vez

1. Con un proyecto abierto, tocá **Guardar** (o <kbd>Ctrl</kbd>+<kbd>S</kbd>).
2. **Elegir carpeta…** → en el selector de Google entrá a **Mi unidad**, marcá la carpeta **UTN** → **Seleccionar**.
3. Revisá el nombre del archivo → **Guardar**. Se crea `Nombre.zip` en Mi unidad › UTN.

Desde ahí, cada <kbd>Ctrl</kbd>+<kbd>S</kbd> reescribe ese mismo `.zip`. El botón **Abrir** lista los proyectos
de la carpeta; **Buscar en Drive…** permite abrir un `.zip` o un `.tex` que hayas subido por tu cuenta.

---

## Qué hay dentro del .zip

```
Nombre.zip
├── aerotex.json        ← índice: archivo principal, motor, comando para compilar,
│                         tamaño y huella SHA-256 de cada archivo
├── main.tex
├── config/datos.tex
├── secciones/…
└── figuras/…
```

* Los archivos están en la raíz del `.zip` (sin carpeta envolvente): se descomprime con el explorador de
  Windows, se sube tal cual a Overleaf o se compila en una PC con el comando que figura en `aerotex.json`
  (por ejemplo `latexmk -pdf -interaction=nonstopmode "main.tex"`).
* Antes de subirlo, AeroTeX vuelve a abrir el `.zip` y comprueba cada archivo contra su huella. Al abrirlo,
  vuelve a verificar las huellas y avisa si algo no coincide.
* **Historial:** Drive conserva las versiones anteriores del `.zip` (clic derecho sobre el archivo →
  *Información del archivo* → *Administrar versiones*). Así podés recuperar una versión de antes de un guardado.
* **Conflictos:** si el `.zip` cambió en Drive después de que lo abriste (por ejemplo, desde otra computadora),
  AeroTeX no lo pisa sin preguntar: ofrece **Sobrescribir** o **Guardar como copia**.

---

## Problemas frecuentes

| Mensaje | Solución |
|---|---|
| *Error 400: origin_mismatch* o *redirect_uri_mismatch* | El origen del Paso 4 no coincide. Debe ser exactamente `https://lag-fc.github.io`. Los cambios pueden tardar unos minutos en aplicarse. |
| *Acceso bloqueado: AeroTeX no completó el proceso de verificación* (403 access_denied) | La cuenta no está en **Usuarios de prueba** (Paso 3.5). |
| *Acceso bloqueado* por la **institución** / *admin_policy_enforced* | La UTN no permite apps externas en las cuentas de alumnos. Opciones: pedir al área de sistemas que habilite el ID de cliente, o guardar en una cuenta personal de Google. |
| El selector de carpetas no abre o dice que la clave no es válida | Revisá que **Google Picker API** esté habilitada y que la clave de API tenga el sitio `https://lag-fc.github.io/*`. |
| *El navegador bloqueó la ventana de Google* | Permití las ventanas emergentes para `lag-fc.github.io` (ícono a la derecha de la barra de direcciones). |
| *La sesión de Google venció* | Pasa después de una hora: tocá **Reconectar** en el aviso; el guardado se reintenta solo. |
| Quiero probar AeroTeX en mi PC (`http://localhost:8000`) | Agregá también `http://localhost:8000` en los orígenes del Paso 4 y en la clave de API. |

## Dejar los datos fijos para todas las computadoras (opcional)

El ID de cliente y el número de proyecto se pueden escribir en `assets/js/drive-config.js` del repositorio.
Así AeroTeX queda configurado en cualquier navegador. La clave de API también se puede poner ahí, pero GitHub
puede marcarla como «secreto expuesto» al subirla, aunque esté restringida a tu sitio. Si no querés ese aviso,
cargala desde Ajustes. **No escribas tu correo en ese archivo**: el repositorio es público.
