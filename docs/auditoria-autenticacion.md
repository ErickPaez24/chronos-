# Auditoría de autenticación — Chronos ABC (diciembre 2026)

Alcance: login web, sesiones Firebase Auth, PIN universal, kiosco, reglas de Firestore,
API Express (`server.ts`), credenciales del Admin SDK y variables de entorno.

## Hallazgos y estado

| # | Severidad | Hallazgo | Estado |
|---|-----------|----------|--------|
| C1 | Crítica | La contraseña del admin (`admin@chronosabc.com` / `121517`) estaba escrita en `AuthProvider.tsx`, que se envía al navegador. Además, si no existía, el navegador creaba esa cuenta admin. Cualquiera podía entrar como administrador. | Corregido: se eliminó el bootstrap; las cuentas ADMIN/KIOSK se crean con `npm run create-account`. **Hay que cambiar el PIN del admin.** |
| C2 | Crítica | Reglas de Firestore: `users` y `ponches` se podían leer **sin iniciar sesión**, incluidas las plantillas de huella (`usbFingerprint`). | Corregido: lectura solo para ADMIN, KIOSK o el propio usuario. |
| C3 | Crítica | Cualquiera sin sesión podía crear ponches para cualquier empleado (falsificar asistencia). | Corregido: solo ADMIN, KIOSK o el propio empleado, y el `userId` debe existir. |
| C4 | Crítica | Un empleado podía cambiar su propio `role` a `ADMIN` (y reactivarse). | Corregido: el usuario solo puede cambiar `hasBiometric`. |
| C5 | Crítica | Las reglas daban permisos de admin a cualquier cuenta con correo `admin@chronosabc.com`, sin mirar el rol. | Corregido: admin solo por rol activo en `users/{uid}`. |
| H1 | Alta | PIN universal `000000` con valores por defecto en el código: el servidor emitía tokens para **cualquier** cuenta (incluida ADMIN), el PIN se mostraba en la pantalla de login, el kiosco lo validaba solo en el navegador y no había límite de intentos. | Corregido: desactivado salvo que se configure en el servidor, solo cuentas EMPLOYEE, validado en servidor, 10 intentos/15 min por IP, no se muestra. |
| H2 | Alta | `POST /api/send-attendance-report` sin autenticación: cualquiera podía disparar correos. | Corregido: requiere ID token de un ADMIN activo. |
| H3 | Alta | `/dashboard` no comprobaba el rol: cualquier empleado veía el panel de administración. | Corregido: `RequireAdmin`; KIOSK va a `/kiosco`. |
| M1 | Media | `GET /api/download` (código de la app Android) sin autenticación. | Corregido: solo ADMIN. |
| M2 | Media | Si fallaba la carga del perfil, `AuthProvider` lanzaba un error y la app se quedaba en blanco; usuarios inactivos mantenían la sesión. | Corregido. |
| M3 | Media | "Cambiar contraseña" aceptaba cualquier texto de 6+ caracteres, pero el login solo acepta 6 dígitos: el admin podía quedarse fuera. | Corregido: exige PIN de 6 dígitos. |
| M4 | Media | `CLOCK_API_KEY` aceptaba el valor de ejemplo `cambia-esta-clave-larga`. | Corregido: mínimo 24 caracteres y se rechaza el valor de ejemplo. |
| M5 | Media | `/api/auth/custom-token` devolvía mensajes internos y permitía saber qué usuarios existen (404/403). | Corregido: respuesta genérica. |
| L1 | Baja | La sesión secundaria quedaba abierta como el empleado recién creado. | Corregido. |
| L2 | Baja | Errores poco claros si la cuenta de servicio falta o es inválida. | Corregido. |

## Pendiente (documentado, no corregido en este cambio)

- **Biometría validada en el navegador** (Media): WebAuthn en `Kiosco.tsx`/`Dashboard.tsx` usa un challenge generado por el cliente, y la identificación 1:N de `LectorAutomatico.tsx` ocurre en el navegador. Quien controle el equipo del kiosco puede ponchar por otros. Solución completa: verificación WebAuthn en servidor o mover la identificación al agente + `/api/clock/punches`.
- **PIN de 6 dígitos como contraseña** (Media): Firebase limita intentos, pero conviene activar *Email enumeration protection* y App Check en la consola de Firebase.
- La `apiKey` web de `firebase-applet-config.json` es pública por diseño; restringirla por dominio en Google Cloud Console.
- El límite de intentos es en memoria (por instancia).

## Pasos para desplegar (en este orden)

1. Desplegar el servidor. Quitar `VITE_TEMP_MASTER_PIN*` del entorno. Poner un `CLOCK_API_KEY` aleatorio de 24+ caracteres (y el mismo en el agente 2Connect). Si corre detrás de un proxy, `TRUST_PROXY=true`.
2. Cambiar el PIN del admin (el anterior es público):
   `npm run create-account -- --username admin --role ADMIN --name "Administrador Principal" --pin <nuevo>`
3. Crear la cuenta del kiosco:
   `npm run create-account -- --username kiosco --role KIOSK --name "Kiosco" --pin <pin>`
4. En cada equipo kiosco abrir `/kiosco` e iniciar sesión una vez con esa cuenta.
5. Publicar las reglas: `npm run deploy:rules` (si se publican antes del paso 4, los kioscos dejan de ponchar).
6. En Firebase Console revisar `users` por cuentas con `role: "ADMIN"` que no deberían tenerlo (C4 lo permitía) y la lista de Authentication por cuentas desconocidas.

## Verificación

- `npm run lint` (tsc) y `npm run build` pasan.
- `npm run test:rules`: 26/26 pruebas de reglas en el emulador.
- Prueba del servidor con emuladores de Auth y Firestore: sin sesión 401, EMPLOYEE/KIOSK 403, ADMIN pasa; PIN universal rechazado para ADMIN/KIOSK, aceptado para EMPLOYEE, 429 tras 10 intentos; clave de ejemplo del reloj 503.
