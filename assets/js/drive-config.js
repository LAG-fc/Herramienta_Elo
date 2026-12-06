// =========================================================================
//  drive-config.js — datos de la aplicación AeroTeX en Google Cloud.
//
//  Estos valores NO son secretos: Google los muestra en el código de
//  cualquier página que use su inicio de sesión, y solo funcionan desde
//  las direcciones autorizadas (https://lag-fc.github.io).
//  · Si se dejan vacíos (lo normal), cada persona los carga UNA vez al
//    registrarse en la pantalla de entrada. Quedan en su navegador y en su
//    Google Drive (perfil en la carpeta oculta de AeroTeX); en otra
//    computadora basta con el ID de cliente o el enlace de acceso rápido.
//  · Si se completan acá, nadie tiene que cargarlos: en cualquier
//    computadora alcanza con «Iniciar sesión con Google».
//
//  Cómo obtenerlos: docs/GOOGLE-DRIVE.md
//  No pongas acá tu correo: el repositorio es público. La cuenta se carga
//  al registrarse (y se cambia en «Mi cuenta»).
// =========================================================================
export const DRIVE_CONFIG = {
  clientId: '', // ID de cliente OAuth, termina en .apps.googleusercontent.com
  apiKey: '',   // Clave de API (empieza con AIza…), para el selector de archivos
  appId: '',    // Número del proyecto de Google Cloud (solo dígitos)
};
