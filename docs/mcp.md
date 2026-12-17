# Servidor MCP para agentes

Un agente de IA (Claude, ChatGPT, Cursor, Claude Code) puede conectarse a la app y hacer lo mismo que el entrenador: atletas, rutinas, revisión de registros y biblioteca. Usa el protocolo MCP sobre HTTP y se autoriza con OAuth: el entrenador inicia sesión en la app y aprueba el acceso. No hay claves que copiar.

## Conectar un agente

Dirección: `https://TU-DOMINIO/api/mcp`. La muestra también Configuración, en la tarjeta "Agentes (MCP)".

- **Claude (web o app):** Configuración, Conectores, Agregar conector personalizado, y pegar la dirección.
- **Claude Code:** `claude mcp add --transport http entrenamiento https://TU-DOMINIO/api/mcp`, y luego `/mcp` para autorizar.
- **Otros agentes:** agregar un servidor MCP remoto (HTTP) con esa dirección.

El agente abre la página `/oauth/authorize`. Ahí se inicia sesión con una cuenta de entrenador y se presiona **Autorizar**. Las cuentas de atleta no pueden autorizar agentes.

Para quitarle el acceso: Configuración, "Agentes (MCP)", **Desconectar**.

## Conexión automática desde Claude (organizaciones)

Con la conexión automática de Claude para organizaciones (Enterprise Managed Auth), los entrenadores quedan conectados sin iniciar sesión en la app: Claude firma su identidad y la app los reconoce por su email.

1. En Claude, al agregar el conector con conexión automática, copia la **Issuer URL** (`https://identity.anthropic.com/issuers/...`).
2. En la app, con la cuenta dueña: Configuración, "Conexión automática desde Claude", pega la URL y guarda. El **Tenant ID** que aparece ahí es opcional en Claude.
3. En Claude, **Test connection**.

Entra cualquier miembro de la organización de Claude cuyo email coincida con una cuenta de entrenador activa de este centro, sin pedir la contraseña de la app. Las cuentas de atleta no entran. Para cortarla, borra la URL y guarda; los tokens ya entregados duran hasta 1 hora.

## Herramientas

El agente puede hacer lo mismo que el entrenador en la app.

**Atletas**

| Herramienta | Qué hace |
|---|---|
| `listar_atletas` | Atletas del centro y el propio entrenador, con sus programas activos |
| `ver_atleta` | Ficha: datos, acceso, programas, última regeneración, último entrenamiento y próxima sesión |
| `crear_atleta` | Agrega un atleta y devuelve su link (con email, para crear su contraseña; sin email, acceso directo) |
| `editar_atleta` | Nombre, email, peso y notas |
| `registrar_peso` | Peso corporal en una fecha (por defecto hoy), o lo borra. En ejercicios con peso corporal el 1RM estimado es peso corporal + lastre, y `ver_progreso` muestra la fuerza relativa |
| `acceso_atleta` | Ver el link, cambiar a link abierto o con contraseña, generar un link nuevo o una invitación |
| `activar_atleta` | Desactiva o reactiva el acceso, sin borrar datos |
| `eliminar_atleta` | Borra al atleta y todos sus datos; pide su nombre como confirmación |

**Revisión**

| Herramienta | Qué hace |
|---|---|
| `resumen_atletas` | Tablero: sesiones de la semana, regeneración, próxima sesión y alertas |
| `ver_registros` | Series, RPE, duración y comentarios registrados por el atleta |
| `ver_regeneracion` | Check-ins de regeneración con el detalle de cada ítem y su nivel |
| `ver_progreso` | 1RM estimado y kilos por ejercicio; tonelaje, reps y carga interna por semana |
| `ver_fisico` | Comida (con id de cada registro), pasos y balance energético por día (estimado) y tendencia de 4 semanas: kg/semana, si el peso baja, se mantiene o sube, y gasto real implícito |
| `buscar_alimentos` | Alimentos básicos (USDA, en español, con porciones) y de marca (Open Food Facts, texto o código de barras), con valores por 100 g y un `ref` |
| `registrar_comida` | Anota alimentos en una comida del día (desayuno, almuerzo, once, cena, colación): `ref` de `buscar_alimentos` o nombre y valores por 100 g, más los gramos. Avisa si un dato de la fuente parece mal cargado |
| `definir_metas` | Metas diarias de kcal y macros por día de la semana, desde una fecha (`todos` para los 7 días, `dias` para días puntuales); `borrar` quita las que empiezan en esa fecha |
| `eliminar_comida` | Borra registros de comida por id (de `registrar_comida` o `ver_fisico`) |
| `registrar_deporte` | Deporte fuera del programa (fútbol recreativo o competitivo) con minutos jugados. `conReloj` es obligatorio: si el reloj contó pasos, se descuentan de los del día (`pasosDelReloj` o 80 por minuto) |
| `eliminar_deporte` | Borra un deporte por id (de `registrar_deporte` o `ver_fisico`) |
| `cargas_sugeridas` | Próximas sesiones con la carga que calcula la app por RPE |

**Programas y rutinas**

| Herramienta | Qué hace |
|---|---|
| `listar_programas` | Programas del centro, activos, archivados o plantillas |
| `ver_programa` | Detalle con fechas y el id de cada mesociclo, semana, sesión, bloque y ejercicio |
| `crear_programa` | Crea un programa completo; puede archivar los anteriores del atleta |
| `agregar_semanas` | Agrega mesociclos al final de un programa |
| `editar_programa` | Nombre, descripción, lunes de inicio o atleta |
| `archivar_programa` | Archiva o reactiva |
| `eliminar_programa` | Borra; si tiene registros del atleta, lo archiva |
| `asignar_programa` | Copia una plantilla (o un programa) a un atleta desde un lunes |
| `guardar_como_plantilla` | Copia un programa como plantilla |
| `editar_mesociclo`, `eliminar_mesociclo` | Nombre, objetivo y notas; borrar |
| `editar_semana`, `duplicar_semana`, `eliminar_semana` | Nombre y objetivo; copiar con progresión (kg, reps, series, RPE); borrar |
| `agregar_sesion`, `editar_sesion`, `duplicar_sesion`, `eliminar_sesion` | Día con su contenido; nombre, día, color, notas o contenido completo; copiar a otra semana; borrar |
| `agregar_bloque`, `editar_bloque`, `eliminar_bloque` | Bloque con ejercicios; título y orden; borrar |
| `agregar_ejercicio`, `editar_ejercicio`, `quitar_ejercicio` | Ejercicio prescrito; series, reps, kg, RPE, descanso, notas, reemplazo y posición; quitar |
| `editar_ejercicio_en_semanas` | Los mismos cambios a un ejercicio en un rango de semanas, día o bloque |
| `importar_historial` | Carga entrenamientos ya hechos (por ejemplo, de una planilla) como registros completados, en un programa archivado que cuenta en el progreso; con `simular` solo revisa |

**Biblioteca y configuración**

| Herramienta | Qué hace |
|---|---|
| `buscar_ejercicios` | Busca por nombre, músculo o equipamiento; traduce términos comunes en español |
| `crear_ejercicio_biblioteca`, `editar_ejercicio_biblioteca` | Ejercicios propios del centro (video, instrucciones, tipo de carga) o archivarlos |
| `agrupar_ejercicios`, `listar_ejercicios_base` | Ejercicio base (ej. "Back squat") que agrupa variantes con distinto nombre; el progreso las muestra juntas, una línea por variante. La biblioteca trae bases por defecto (`prisma/data/ejercicios-base.json`), los ejercicios nuevos del centro se asignan solos si su nombre calza, y cada centro puede cambiarlas o quitarlas |
| `listar_bloques`, `crear_tipo_bloque`, `editar_tipo_bloque` | Tipos de bloque de sesión: crear, renombrar, ordenar, archivar |

El agente actúa como el entrenador que lo autorizó y solo ve su centro. Usa las mismas acciones que la app, con las mismas reglas: lo que el atleta ya registró no se borra (borrar una sesión, bloque o ejercicio con series registradas se rechaza, y un programa con registros se archiva).

## Cómo funciona

- Metadatos para que el agente descubra la autorización: `/.well-known/oauth-protected-resource/api/mcp` (RFC 9728) y `/.well-known/oauth-authorization-server` (RFC 8414).
- Registro dinámico del agente: `POST /api/oauth/register` (RFC 7591), hasta 30 por hora por IP.
- Código de autorización con PKCE S256, de un solo uso y válido 10 minutos.
- Token de acceso de 1 hora y token de refresco de 30 días, que se cambia por uno nuevo en cada uso.
- Códigos, tokens y secretos se guardan solo como hash SHA-256.
- `/api/mcp` no guarda sesión: sin token válido responde 401 con la dirección de los metadatos.
- Conexión automática: grant `urn:ietf:params:oauth:grant-type:jwt-bearer` con una aserción ID-JAG, validada según la [guía de Claude](https://claude.com/docs/connectors/building/enterprise-managed-auth):
  - emisor registrado por exactamente un centro (URL completa), llaves desde su `/.well-known/openid-configuration`;
  - firma ES256 o RS256, `typ` `oauth-id-jag+jwt`, `aud` igual al issuer de la app, `client_id` igual al del pedido;
  - tiempos con 60 s de tolerancia, cada `jti` una sola vez, `resource` igual a `/api/mcp`.
  
  Entrega solo token de acceso, sin refresco.
- Clientes: registro dinámico o documento de metadatos (CIMD) de `claude.ai` (`OAUTH_CIMD_HOSTS` para agregar otros hosts).

Requiere que `NEXTAUTH_URL` sea la dirección pública con HTTPS: con ella se arman las direcciones que reciben los agentes. El nginx de `deploy/nginx` ya deja pasar `/.well-known` y `/api/mcp`.
