// =========================================================================
//  drive-config.js — datos de la aplicación AeroTeX en Google Cloud.
//
//  Estos valores NO son secretos: Google los muestra en el código de
//  cualquier página que use su inicio de sesión, y solo funcionan desde
//  las direcciones autorizadas (https://lag-fc.github.io). La clave de API
//  está restringida en Google Cloud a ese sitio y a la API de Google Picker.
//
//  · Completados (como ahora): nadie tiene que cargar datos. En cualquier
//    computadora alcanza con «Iniciar sesión con Google». Las cuentas que
//    pueden entrar se agregan en Google Cloud → Google Auth Platform →
//    Público → Usuarios de prueba (mientras la app esté «En pruebas»).
//  · Vacíos (por ejemplo en una copia propia del repositorio): cada persona
//    los carga UNA vez al registrarse en la pantalla de entrada.
//
//  Cómo obtenerlos: docs/GOOGLE-DRIVE.md
//  No pongas acá ningún correo: el repositorio es público. La cuenta la
//  elige cada persona en la ventana de Google al iniciar sesión.
// =========================================================================
export const DRIVE_CONFIG = {
  clientId: '1072109828751-i1tf8n65aavre7vb0ie80c7h9tjjrvrc.apps.googleusercontent.com', // ID de cliente OAuth
  apiKey: 'AIzaSyADVrLkFyB2ugJ8rn0ZD-hBfa10Jl5tSzU', // Clave de API, para el selector de archivos de Google
  appId: '1072109828751', // Número del proyecto de Google Cloud
};
