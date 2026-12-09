# Dynamic Island para Windows

Notch interactivo estilo iPhone fijo en la parte superior central de Windows, construido con **Electron** y **JavaScript vanilla** (sin frameworks ni bundlers).

> Añade aquí una captura o GIF de la isla en acción (`docs/preview.png`) para darle más visibilidad al repositorio.

## Funcionalidades

- **Píldora colapsada y modo rayita**:
  - En el escritorio muestra el anillo de batería (porcentaje real o rayo animado solo mientras carga) y la hora, más un punto rojo si hay tareas vencidas o ecualizador si suena música.
  - Al trabajar dentro de cualquier aplicación, puede reducirse automáticamente a una barra mínima (`112×6 px`) para no molestar sobre las pestañas.
- **Click-through inteligente**: ventana transparente `alwaysOnTop` (`screen-saver`) que ignora el ratón fuera de la isla y detecta el hover mediante sondeo del cursor en el proceso principal (`40 ms`).
- **Music (Windows SMTC)**: integración directa con el control multimedia del sistema mediante un puente persistente en **Windows PowerShell 5.1** (`smtc.ps1`) sin dependencias nativas C++ — carátula, progreso interactivo, play/pausa, anterior/siguiente, silencio y búsqueda de letras.
- **Shelf (estante de archivos)**: arrastra archivos dentro para guardar sus rutas y arrástralos fuera hacia cualquier app o carpeta usando `webContents.startDrag`.
- **TodoList + Moodle & Classroom**:
  - Tareas con fecha/hora, notificaciones nativas de Windows al vencer y recordatorio automático al encender o desbloquear el portátil si alguna venció mientras estaba cerrado.
  - Sincronización con calendarios **Moodle (`.ics`)** (con filtro de tareas, síntesis de asignatura y enlace directo) y **Google Classroom** (OAuth 2.0 PKCE).
- **Weather**: previsión actual y por horas vía **Open-Meteo** con tema visual dinámico según el clima y buscador de ciudad.
- **Settings y bandeja del sistema**: tarjetas translúcidas, cuadrícula de gadgets activables/desactivables, estilo de navegación (iconos o puntos) y autoarranque con Windows en la app empaquetada.

## Arquitectura y decisiones técnicas

- **Sin bundler ni módulos nativos**: Electron puro (`contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`) y CSP estricta en `index.html`.
- **Módulos desacoplados**: cada vista se registra mediante `Island.register({ id, order, label, icon, accent, height, ... })`.
- **Configuración privada fuera del repo**: los tokens de sincronización se guardan en `%APPDATA%/dynamic-island-win/sync-config.json` (cifrando tokens OAuth con `safeStorage` de Electron cuando está disponible).

## Estructura del proyecto

```text
dynamic-island/
├─ package.json
├─ assets/               icon.png, tray.png
└─ src/
   ├─ main/              main.js · preload.js · sync.js · smtc.ps1
   └─ renderer/          index.html · styles.css · icons.js · core.js · boot.js
      └─ modules/        music.js · shelf.js · todo.js · weather.js · settings.js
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
```

## Licencia

[MIT](LICENSE)
