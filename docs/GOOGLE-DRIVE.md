# Conectar AeroTeX con Google Drive

AeroTeX guarda cada proyecto en tu Google Drive como un archivo **`Nombre.zip`** dentro de la carpeta que elijas
(por ejemplo **Mi unidad › UTN**). Para que una página web pueda escribir en tu Drive, Google exige que el sitio
tenga sus propios datos de acceso en **Google Cloud**:

| Dato | Para qué |
|---|---|
| **ID de cliente OAuth** (`…apps.googleusercontent.com`) | Iniciar sesión con tu cuenta de Google |
| **Clave de API** (`AIza…`) | Abrir el selector de archivos de Google (elegir la carpeta UTN o un .zip) |
| **Número de proyecto** (solo dígitos) | Que el selector le dé acceso a AeroTeX a lo que elegís |

## AeroTeX ya trae estos datos: entrar es un clic

Los tres datos están fijos en `assets/js/drive-config.js`, así que **nadie tiene que cargar nada**:

1. Abrí **<https://lag-fc.github.io/Herramienta_Elo/>**.
2. Tocá **Iniciar sesión con Google**.
3. **Solo la primera vez**, en la ventana de Google:
   * elegí tu cuenta;
   * si aparece *«Google no verificó esta app»* → **Continuar** (es la app propia de AeroTeX, en modo prueba);
   * aceptá los dos permisos: *ver, editar, crear y borrar solo los archivos específicos de Google Drive que uses
     con esta app* y *ver, crear y borrar su propia configuración en tu Google Drive* (la carpeta oculta).

Listo. **Las próximas veces, y en cualquier otra computadora, es el mismo botón**: no hay registro, ni
formularios, ni enlaces que guardar. Tus preferencias (tema, tamaño de letra, carpeta de Drive, último proyecto)
viajan en una carpeta oculta de tu Drive y aparecen solas al iniciar sesión. Si querés trabajar sin Drive, tocá
**Entrar sin iniciar sesión**.

> **¿Es seguro?** AeroTeX pide el permiso más limitado de Drive (`drive.file`): solo puede ver y modificar
> los archivos que **él mismo creó** o que **vos elegiste** en el selector de Google. No puede leer el resto de
> tu Drive. Además pide `drive.appdata`: una **carpeta oculta, exclusiva de AeroTeX**, donde guarda tus
> preferencias. Esa carpeta no aparece entre tus archivos y ninguna otra app puede leerla. El inicio de sesión
> dura una hora, vive solo en la pestaña y no se guarda en ningún lado. Los tres datos de Google Cloud no son
> secretos: funcionan únicamente desde `https://lag-fc.github.io`.

### Quién puede entrar: «Usuarios de prueba»

La app de Google Cloud de AeroTeX está en estado **Prueba**, así que **solo entran las cuentas agregadas como
usuarios de prueba** (hasta 100). Para habilitar una cuenta (la tuya de la facultad, una personal o la de un
compañero), con la cuenta dueña del proyecto de Google Cloud:

1. **<https://console.cloud.google.com/>** → proyecto **AeroTeX** → menú ☰ → **Google Auth Platform** → **Público**.
2. Sección **Usuarios de prueba** → **Agregar usuarios** → escribí la cuenta → **Guardar**.

Si una cuenta no está en la lista, Google muestra *«Acceso bloqueado… no completó el proceso de verificación»*
(error 403: access_denied) y AeroTeX lo explica debajo del botón.

### Revisión de seguridad de la clave de API (hacela una vez)

Como la clave de API ahora está en el repositorio público, confirmá que esté **restringida** (como en el Paso 5, más abajo):
Google Cloud → **APIs y servicios → Credenciales** → tu clave de API:

* **Restricciones de aplicaciones** → **Sitios web** → `https://lag-fc.github.io/*`
* **Restricciones de API** → **Restringir clave** → solo **Google Picker API**

Con eso, aunque alguien copie la clave, no le sirve desde otro sitio ni para otra API. Si GitHub te manda un
aviso de *secret scanning* por esa clave, alcanza con verificar estas restricciones y cerrar el aviso como
«se usa en pruebas / falso positivo».

### Mi cuenta, cambiar de cuenta, cerrar sesión

* Botón de tu cuenta (arriba a la derecha, con tu inicial) → **Mi cuenta…**: ves con qué cuenta entraste, si la
  sincronización está activa, y podés **Usar otra cuenta de Google** o **Cerrar sesión**.
* **Cerrar sesión** vuelve a la pantalla de entrada; para volver a entrar alcanza con el mismo botón (Google no
  vuelve a pedir el permiso).
* **Olvidar esta computadora…** además borra tu cuenta y tus preferencias de este navegador y retira el permiso
  (la próxima vez Google te lo vuelve a pedir). Conviene en computadoras compartidas, como las de un
  laboratorio; ahí cerrá también tu sesión de Google en el navegador.
* **Opciones avanzadas** (dentro de *Mi cuenta*): solo para conectar **otro** proyecto de Google Cloud en esta
  computadora. Normalmente no hace falta tocarlas; el botón **Volver a los datos de AeroTeX** deshace el cambio.

---

## Crear los datos de Google Cloud (solo si hace falta)

Los pasos 1 a 6 ya están hechos para AeroTeX. Sirven si alguna vez tenés que **crear credenciales nuevas**
(por ejemplo, si se borró el proyecto) o para **una copia propia** del repositorio en otra dirección.
Llevan unos 10 minutos y son gratis.

### Paso 1 — Crear el proyecto en Google Cloud

1. Entrá a **<https://console.cloud.google.com/>**.
   * Podés usar cualquier cuenta de Google. Si la cuenta de la facultad no te deja crear proyectos,
     usá una cuenta personal (Gmail): **la cuenta donde se guardan los archivos se elige después** y puede ser otra.
2. Arriba a la izquierda, en el selector de proyectos → **Proyecto nuevo**.
3. Nombre: `AeroTeX` → **Crear**. Esperá unos segundos y asegurate de que quede seleccionado arriba.

### Paso 2 — Habilitar las dos API

1. Menú ☰ → **APIs y servicios** → **Biblioteca**.
2. Buscá **Google Drive API** → entrá → **Habilitar**.
3. Volvé a la Biblioteca, buscá **Google Picker API** → **Habilitar**.

### Paso 3 — Pantalla de consentimiento (Google Auth Platform)

1. Menú ☰ → **Google Auth Platform** (en algunas versiones: *APIs y servicios → Pantalla de consentimiento de OAuth*)
   → **Comenzar**.
2. **Información de la app**: nombre `AeroTeX`, correo de asistencia: el tuyo → **Siguiente**.
3. **Público**: **Externo** → **Siguiente**.
4. **Información de contacto**: tu correo → **Siguiente** → aceptá la política → **Crear**.
5. En el menú de la izquierda → **Público** → sección **Usuarios de prueba** → **Agregar usuarios** →
   escribí **cada cuenta que va a usar AeroTeX** (por ejemplo tu cuenta de la facultad) → **Guardar**.

> La app queda en estado **Prueba**: alcanza para uso personal y no hace falta publicarla ni verificarla.
> Solo pueden entrar las cuentas que agregues como usuarios de prueba.

### Paso 4 — ID de cliente OAuth

1. **Google Auth Platform** → **Clientes** → **Crear cliente**
   (o *APIs y servicios → Credenciales → Crear credenciales → ID de cliente de OAuth*).
2. Tipo de aplicación: **Aplicación web**. Nombre: `AeroTeX web`.
3. **Orígenes autorizados de JavaScript** → **Agregar URI** →

   ```
   https://lag-fc.github.io
   ```

   (exactamente así: sin `/` al final y sin `/Herramienta_Elo`). *URI de redireccionamiento*: dejalo vacío.
4. **Crear** y copiá el **ID de cliente** (termina en `.apps.googleusercontent.com`). El *secreto del cliente* no se usa.

### Paso 5 — Clave de API (para el selector de Google)

1. **APIs y servicios** → **Credenciales** → **Crear credenciales** → **Clave de API**. Copiala.
2. Abrí la clave (**Editar clave de API**) y restringila:
   * **Restricciones de aplicaciones** → **Sitios web** → agregá `https://lag-fc.github.io/*`
   * **Restricciones de API** → **Restringir clave** → marcá **Google Picker API**
3. **Guardar**.

### Paso 6 — Número de proyecto

En la página principal del proyecto (**Panel** / *Dashboard*, tarjeta *Información del proyecto*) o en
**IAM y administración → Configuración**, copiá el **Número del proyecto** (solo dígitos; no es el *ID del proyecto*).

### Paso 7 — Cargar los datos en AeroTeX

* **En este repositorio:** escribí los tres datos en `assets/js/drive-config.js` y publicá el cambio en `main`.
  Desde ese momento todos entran con **Iniciar sesión con Google**, sin cargar nada. **No escribas ningún correo
  en ese archivo**: el repositorio es público.
* **Si `drive-config.js` queda vacío** (por ejemplo, en una copia propia del repositorio), AeroTeX muestra el
  registro: **Registrarme (primera vez)** → completá ID de cliente, clave de API y número de proyecto (la cuenta
  es opcional) → **Registrarme y conectar con Google**. Los datos quedan en ese navegador y en tu Drive; en otra
  computadora se entra con **Ya me registré** + el ID de cliente, o con el **enlace de acceso rápido** que aparece
  en *Mi cuenta*.

---

## Elegir la carpeta y guardar por primera vez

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
| *Acceso bloqueado: AeroTeX no completó el proceso de verificación* (403 access_denied) | La cuenta no está en **Usuarios de prueba**: agregala en Google Auth Platform → Público (ver «Quién puede entrar», más arriba). |
| *Acceso bloqueado* por la **institución** / *admin_policy_enforced* | La UTN no permite apps externas en las cuentas de alumnos. Opciones: pedir al área de sistemas que habilite el ID de cliente, o guardar en una cuenta personal de Google. |
| El selector de carpetas no abre o dice que la clave no es válida | Revisá que **Google Picker API** esté habilitada y que la clave de API tenga el sitio `https://lag-fc.github.io/*`. |
| *El navegador bloqueó la ventana de Google* | Permití las ventanas emergentes para `lag-fc.github.io` (ícono a la derecha de la barra de direcciones). |
| *La sesión de Google venció* | Pasa después de una hora: tocá **Reconectar** en el aviso; el guardado se reintenta solo. |
| *Se cerró la ventana de Google antes de terminar* (y Google mostró *invalid_client*) | El ID de cliente de `drive-config.js` no existe o está mal copiado (o, si usás credenciales propias, el de **Mi cuenta → Opciones avanzadas**). |
| *No se otorgó el permiso para guardar tus preferencias en Drive* | En la ventana de Google quedó sin marcar el permiso de configuración. Todo funciona igual; solo que en otra computadora empezás con las preferencias de fábrica. Para activarlo: **Mi cuenta → Activarla**. |
| *Este enlace ya no hace falta* | Abriste un enlace de acceso rápido de la versión anterior. Se ignora: alcanza con **Iniciar sesión con Google**. |
| Quiero probar AeroTeX en mi PC (`http://localhost:8000`) | Agregá también `http://localhost:8000` en los orígenes del Paso 4 y en la clave de API. |
