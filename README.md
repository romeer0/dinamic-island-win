# Dynamic Island para Windows

Notch interactivo estilo iPhone fijo en la parte superior central de Windows, construido con **Electron** y **JavaScript vanilla** (sin frameworks ni bundlers).

> Añade aquí una captura o GIF de la isla en acción (`docs/preview.png`) para darle más visibilidad al repositorio.

## Funcionalidades

- **Píldora colapsada y modo rayita**:
  - En el escritorio muestra el anillo de batería (porcentaje real o rayo animado solo mientras carga) y la hora, más un punto rojo si hay tareas vencidas, ecualizador si suena música o cuenta atrás si hay un temporizador activo.
  - Al trabajar dentro de cualquier aplicación, puede reducirse automáticamente a una barra mínima (`112×6 px`) para no molestar sobre las pestañas.
- **Modo «No molestar» (DND)** en la cabecera: silencia las notificaciones y evita aperturas automáticas mientras presentas pantalla o estudias.
- **Click-through inteligente**: ventana transparente `alwaysOnTop` (`screen-saver`) que ignora el ratón fuera de la isla y detecta el hover mediante sondeo del cursor en el proceso principal (`40 ms`).
- **Music (Windows SMTC)**: integración directa con el control multimedia del sistema mediante un puente nativo compilado en C# (`smtc-bridge.exe`, 10 KB) sin dependencias C++ pesadas ni scripts PowerShell en ejecución — carátula, progreso interactivo, play/pausa, anterior/siguiente, silencio y búsqueda de letras.
- **Shelf (estante de archivos)**: arrastra archivos dentro para guardar sus rutas y arrástralos fuera hacia cualquier app o carpeta usando `webContents.startDrag`.
- **TodoList + Moodle & Classroom**:
  - Contador de tareas pendientes (*Tasks To Do*), fecha/hora, notificaciones nativas de Windows al vencer y recordatorio automático al encender o desbloquear el portátil si alguna venció mientras estaba cerrado.
  - Sincronización con calendarios **Moodle (`.ics`)** (con filtro de tareas, síntesis de asignatura y enlace directo) y **Google Classroom** (OAuth 2.0 PKCE).
- **Weather**: previsión actual y por horas vía **Open-Meteo** con detección automática de ciudad por IP y buscador manual.
- **AI Chat**: mini chat de IA para preguntas rápidas compatible con **Gemini API** (clave gratuita o proxy) y **Ollama** en local (autodetección sin configuración si está activo en `127.0.0.1:11434`).
- **Focus (Pomodoro / Temporizador)**: presets rápidos (`5m`, `15m`, `25m`, `Break`), sonido al terminar y temporizador visible en la píldora colapsada.
- **Clipboard**: historial automático de los últimos 15 textos copiados con copiado en un clic.
- **Notes**: bloc de notas rápido con autoguardado.
- **Schedule**: horario semanal de clases (`L–V`) con detección automática de festivos nacionales y regionales según tu ubicación, mostrando la asignatura actual y la siguiente.
- **Launcher**: accesos directos editables a tus webs y aplicaciones diarias (VS Code, Terminal, Moodle, GitHub…).
- **Stats**: monitor ligero en tiempo real de CPU, RAM y tiempo encendido, con botón integrado para cerrar procesos secundarios inactivos y liberar memoria RAM.
- **Colors**: cuentagotas de pantalla (`EyeDropper`) con copia instantánea en `#HEX`, `RGB` y `HSL` e historial de colores.
- **Asistente de bienvenida (Onboarding)**: guía en 3 pasos en el primer arranque (ciudad/clima, Moodle/Classroom opcional y preferencias básicas), accesible de nuevo desde *Settings → Wizard*.
- **Settings y bandeja del sistema**: tarjetas translúcidas, cuadrícula de gadgets (*Core* + *Extras*), selector de idioma (**Español, English, Français, Deutsch, Português**), soporte multimonitor, selector de perfil Chrome/Edge, copia de seguridad `.json`, estilo de navegación y autoarranque con Windows.

## Arquitectura y decisiones técnicas

- **Sin bundler ni módulos nativos**: Electron puro (`contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`) y CSP estricta en `index.html`.
- **Módulos desacoplados**: cada vista se registra mediante `Island.register({ id, order, label, icon, accent, height, ... })`.
- **Proxy OAuth / Gemini opcional (`cloud/oauth-worker/`)**: Cloudflare Worker gratuito listo para desplegar (`worker.js` + `wrangler.toml`) si deseas ofrecer conexión 1-click a Google Classroom (PKCE) o Gemini sin que cada usuario cree su propio proyecto de Google Cloud.
- **Configuración privada fuera del repo**: los tokens de sincronización se guardan en `%APPDATA%/dynamic-island-win/sync-config.json` (cifrando tokens OAuth con `safeStorage` de Electron cuando está disponible).

## Estructura del proyecto

```text
dynamic-island/
├─ package.json
├─ assets/               icon.png, tray.png
├─ cloud/oauth-worker/   worker.js · wrangler.toml · README.md
└─ src/
   ├─ main/              main.js · preload.js · sync.js · smtc-bridge.cs · smtc-bridge.exe
   └─ renderer/          index.html · styles.css · icons.js · i18n.js · core.js · boot.js
      └─ modules/        music.js · shelf.js · todo.js · weather.js · ai.js · focus.js
                         clipboard.js · notes.js · schedule.js · launcher.js
                         stats.js · picker.js · settings.js
```

## Desarrollo y empaquetado

Requisitos: Windows 10 (1809+) o Windows 11 y Node.js LTS.

```bash
# Instalar dependencias
npm install

# Ejecutar en desarrollo
npm start

# Generar instalador de Windows (.exe NSIS en dist/)
npm run dist

# Empaquetado para Microsoft Store (.appx / MSIX)
npm run dist:store
```

## Licencia

[MIT](LICENSE)
