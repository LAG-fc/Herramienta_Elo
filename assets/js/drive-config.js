// =========================================================================
//  drive-config.js — datos de la aplicación AeroTeX en Google Cloud.
//
//  Estos valores NO son secretos: Google los muestra en el código de
//  cualquier página que use su inicio de sesión, y solo funcionan desde
//  las direcciones autorizadas (https://lag-fc.github.io). Si se completan
//  acá, AeroTeX queda configurado en cualquier computadora; si se dejan
//  vacíos, se cargan una vez desde Ajustes → Google Drive (y se guardan en
//  ese navegador).
//
//  Cómo obtenerlos: docs/GOOGLE-DRIVE.md
//  No pongas acá tu correo: el repositorio es público. La cuenta sugerida
//  se configura en Ajustes.
// =========================================================================
export const DRIVE_CONFIG = {
  clientId: '', // ID de cliente OAuth, termina en .apps.googleusercontent.com
  apiKey: '',   // Clave de API (empieza con AIza…), para el selector de archivos
  appId: '',    // Número del proyecto de Google Cloud (solo dígitos)
};
