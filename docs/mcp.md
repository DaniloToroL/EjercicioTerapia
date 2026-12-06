# Servidor MCP para agentes

Un agente de IA (Claude, ChatGPT, Cursor, Claude Code) puede conectarse a la app para ver atletas, ejercicios, programas y registros, y para cargar programas. Usa el protocolo MCP sobre HTTP y se autoriza con OAuth: el entrenador inicia sesión en la app y aprueba el acceso. No hay claves que copiar.

## Conectar un agente

Dirección: `https://TU-DOMINIO/api/mcp`. La muestra también Configuración, en la tarjeta "Agentes (MCP)".

- **Claude (web o app):** Configuración, Conectores, Agregar conector personalizado, y pegar la dirección.
- **Claude Code:** `claude mcp add --transport http entrenamiento https://TU-DOMINIO/api/mcp`, y luego `/mcp` para autorizar.
- **Otros agentes:** agregar un servidor MCP remoto (HTTP) con esa dirección.

El agente abre la página `/oauth/authorize`. Ahí se inicia sesión con una cuenta de entrenador y se presiona **Autorizar**. Las cuentas de atleta no pueden autorizar agentes.

Para quitarle el acceso: Configuración, "Agentes (MCP)", **Desconectar**.

## Herramientas

| Herramienta | Qué hace |
|---|---|
| `listar_atletas` | Atletas del centro y el propio entrenador, con sus programas activos |
| `listar_bloques` | Tipos de bloque de sesión (primario, variabilidad...) |
| `buscar_ejercicios` | Busca en la biblioteca por nombre, músculo o equipamiento; traduce términos comunes en español |
| `listar_programas` | Programas del centro, activos o también archivados |
| `ver_programa` | Detalle de un programa con fechas, o de un rango de semanas |
| `crear_programa` | Crea un programa completo (mesociclos, semanas, sesiones, bloques y ejercicios); puede archivar los anteriores del atleta |
| `agregar_semanas` | Agrega mesociclos al final de un programa |
| `archivar_programa` | Archiva o reactiva un programa; no borra nada |
| `ver_registros` | Series, RPE y comentarios registrados por el atleta |
| `cargas_sugeridas` | Próximas sesiones con la carga que calcula la app por RPE |

El agente actúa como el entrenador que lo autorizó y solo ve su centro. Ninguna herramienta borra datos.

## Cómo funciona

- Metadatos para que el agente descubra la autorización: `/.well-known/oauth-protected-resource/api/mcp` (RFC 9728) y `/.well-known/oauth-authorization-server` (RFC 8414).
- Registro dinámico del agente: `POST /api/oauth/register` (RFC 7591), hasta 30 por hora por IP.
- Código de autorización con PKCE S256, de un solo uso y válido 10 minutos.
- Token de acceso de 1 hora y token de refresco de 30 días, que se cambia por uno nuevo en cada uso.
- Códigos, tokens y secretos se guardan solo como hash SHA-256.
- `/api/mcp` no guarda sesión: sin token válido responde 401 con la dirección de los metadatos.

Requiere que `NEXTAUTH_URL` sea la dirección pública con HTTPS: con ella se arman las direcciones que reciben los agentes. El nginx de `deploy/nginx` ya deja pasar `/.well-known` y `/api/mcp`.
