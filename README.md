# Chito Bot

Bot de Discord para gestionar un servidor en piloto automático: modera, verifica a los nuevos miembros, frena raids, registra todo y pone música, sin necesidad de tener a gente vigilando 24/7.

## Qué hace

| Módulo | Funciona solo | Detalles |
|---|---|---|
| 🤖 **AutoMod** | Sí | Spam, mensajes repetidos, invitaciones, enlaces (con dominios permitidos), menciones masivas, mayúsculas y palabras prohibidas (detecta tildes, leetspeak y letras separadas). También revisa los mensajes editados. |
| ⚖️ **Sanciones escalonadas** | Sí | Cada infracción es una advertencia. Por defecto: 3 → aislado 1 h, 5 → aislado 24 h, 7 → expulsión, 9 → baneo. Las advertencias caducan a los 30 días. Todo se puede configurar. |
| 🛡️ **Anti-raid** | Sí | Si entran demasiadas cuentas seguidas (8 en 10 s por defecto) activa el modo raid: expulsa a los nuevos, sube el nivel de verificación del servidor y lo restaura al terminar. |
| 🔐 **Verificación** | Sí | Captcha con botón para nuevos miembros, edad mínima de cuenta y expulsión de quien no se verifique a tiempo. Se configura con un solo comando. |
| 🧱 **AutoMod nativo de Discord** | Sí | `/automod nativo` crea reglas que aplica el propio Discord, así que funcionan **aunque el bot esté caído**. |
| 📋 **Registros** | Sí | Mensajes borrados/editados, entradas/salidas, cambios de roles y apodos, baneos manuales y todas las sanciones. |
| 🎫 **Tickets** | Sí | Panel con botón, canal privado por ticket y transcripción al cerrar. |
| 👋 **Bienvenidas y roles** | Sí | Mensaje de bienvenida/despedida, roles automáticos y panel de roles autoasignables con botones. |
| 🎵 **Música** | — | YouTube, Spotify, SoundCloud, Apple Music, Vimeo y archivos adjuntos. Cola, bucle, aleatorio, autoplay, volumen, saltar a un momento, botones de control y rol DJ. |

## Instalación

Requisitos: **Node.js 22.12 o superior**. No hace falta instalar ffmpeg (viene incluido).

1. **Crea la aplicación** en el [Developer Portal](https://discord.com/developers/applications).
   - En **Bot → Privileged Gateway Intents** activa **Server Members Intent** y **Message Content Intent**.
2. **Configura el bot**:
   ```bash
   npm install
   cp .env.example .env   # y rellena DISCORD_TOKEN y CLIENT_ID
   ```
3. **Invita el bot** (cambia `TU_CLIENT_ID`):
   ```
   https://discord.com/oauth2/authorize?client_id=TU_CLIENT_ID&scope=bot+applications.commands&permissions=1374661504246
   ```
   Después, en **Ajustes del servidor → Roles**, sube el rol del bot **por encima** de los roles que tenga que gestionar.
4. **Registra los comandos** y arranca:
   ```bash
   npm run deploy
   npm start
   ```
   Si pones `GUILD_ID` en el `.env`, los comandos aparecen al instante en ese servidor. Sin él se registran globalmente y pueden tardar hasta una hora.

### Mantenerlo encendido 24/7

En un VPS o en un PC que esté siempre encendido, usa [pm2](https://pm2.keymetrics.io/) para que se reinicie solo si se cae o se reinicia la máquina:

```bash
npm install -g pm2
pm2 start src/index.js --name chito
pm2 save
pm2 startup
```

Los datos (configuración, advertencias, baneos temporales y tickets) se guardan en `data/db.json`. Haz copia de esa carpeta si cambias de máquina.

## Puesta en marcha en el servidor (5 minutos)

1. `/config logs general:#registros moderacion:#mod-logs`
2. `/verificacion configurar` crea el rol "Sin verificar" y el canal #verificación, oculta el resto del servidor a los no verificados y publica el panel. Opciones útiles: `edad_minima:7` y `expulsar_horas:24`.
3. `/automod nativo` crea las reglas de respaldo de Discord.
4. `/config bienvenida activar:true canal:#bienvenidas`
5. Opcional: `/tickets panel` en #soporte, `/config tickets rol_soporte:@Staff`, `/panelroles`, `/config musica rol_dj:@DJ`.
6. Revisa todo con `/config ver` y `/automod estado`.

El staff (miembros con permiso **Gestionar mensajes**) no pasa por el AutoMod. Para que ignore otros roles o canales, usa `/automod exento`.

## Comandos

**Moderación**: `/ban` (admite `duracion` para baneos temporales), `/unban`, `/expulsar`, `/aislar`, `/desaislar`, `/warn`, `/advertencias`, `/quitarwarn`, `/purgar`, `/modolento`, `/bloquear`

**Seguridad**: `/automod` (estado, filtros, límites, palabras, dominios, exentos, reglas nativas), `/antiraid`, `/cierre` (bloquea todos los canales de texto en una emergencia y luego los restaura)

**Configuración**: `/config`, `/verificacion`, `/tickets`, `/panelroles`

**Música**: `/play`, `/skip`, `/stop`, `/pausa`, `/cola`, `/sonando`, `/volumen`, `/bucle`, `/mezclar`, `/quitar`, `/saltara`, `/avanzar`, `/limpiarcola`

**Utilidad**: `/ayuda`, `/ping`, `/servidor`, `/usuario`

## Estructura

```
src/
  index.js            arranque del cliente
  deploy-commands.js  registro de comandos slash
  commands/           comandos (cada archivo exporta uno o varios)
  events/             eventos de Discord
  modules/            automod, antiraid, verificación, tickets, música...
  lib/                base de datos, sanciones, registros y utilidades
```
