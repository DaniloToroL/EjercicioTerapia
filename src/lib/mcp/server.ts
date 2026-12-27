import "server-only";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { McpUser } from "@/lib/oauth";
import { prisma } from "@/lib/prisma";
import { type Ctx, makeRun, ToolError } from "@/lib/mcp/shared";
import { registerAthleteTools } from "@/lib/mcp/tools-athletes";
import { registerFoodTools } from "@/lib/mcp/tools-food";
import { registerImportTools } from "@/lib/mcp/tools-import";
import { registerLibraryTools } from "@/lib/mcp/tools-library";
import { registerProgramTools } from "@/lib/mcp/tools-programs";
import { registerReviewTools } from "@/lib/mcp/tools-review";

const INSTRUCTIONS = `Plataforma de entrenamiento de fuerza. Actúas como el entrenador que autorizó la conexión, dentro de su centro, y puedes hacer lo mismo que él en la app.

Estructura: programa > mesociclos (bloques de semanas con un objetivo) > semanas > sesiones (un día de la semana) > bloques (calentamiento, pliometría, primario...) > ejercicios prescritos.
- Días: 0 = lunes ... 6 = domingo. La fecha de cada sesión es el lunes de inicio + semana * 7 + día.
- RPE: 10 = no pudo hacer otra repetición, 9 = quedaba 1, 8 = quedaban 2.
- La app calcula la carga sugerida con el último RPE registrado de cada ejercicio. Lo habitual es poner kilos solo en la primera semana y dejar kg vacío después, con el RPE objetivo.
- Los programas activos de un atleta se muestran todos a la vez: al cargar uno nuevo conviene archivar los anteriores.

Crear: listar_atletas (o crear_atleta si el alumno es nuevo), listar_bloques y buscar_ejercicios para los ids; luego crear_programa. Usa "repetir" en una semana para no repetir el mismo contenido. Para una plantilla existente, asignar_programa.
Editar: ver_programa entrega el id de cada mesociclo, semana, sesión, bloque y ejercicio prescrito; con ellos editar_*, agregar_*, duplicar_* y eliminar_*. Para cambiar un ejercicio en varias semanas, editar_ejercicio_en_semanas.
Revisar: resumen_atletas (tablero con alertas), ver_atleta, ver_registros, ver_regeneracion, ver_progreso y cargas_sugeridas.
Horario: editar_atleta con "horario" fija la hora de entrenamiento de cada día (la agenda del entrenador la usa); ver_atleta la muestra.
Físico: ver_fisico (comida, pasos, balance y tendencia del peso); para anotar lo que comió el atleta, buscar_alimentos y luego registrar_comida (eliminar_comida para corregir); definir_metas para sus metas de kcal y macros (p. ej., la pauta de su nutricionista); registrar_deporte para deportes fuera del programa como el fútbol (pregúntale antes si jugó con reloj; eliminar_deporte para corregir); registrar_peso para el peso corporal.
Historial: importar_historial carga entrenamientos ya hechos (por ejemplo, de una planilla) como registros, en un programa archivado; primero con simular.
Lo que el atleta ya registró no se borra: las herramientas de borrado lo rechazan. Confirma con el entrenador antes de borrar.`;

export function createMcpServer(user: McpUser) {
  const orgId = user.orgId;
  const server = new McpServer({ name: "entrenamiento", version: "1.1.0" }, { instructions: INSTRUCTIONS });

  const ctx: Ctx = {
    server,
    user,
    orgId,
    run: makeRun(user),
    async athlete(id) {
      const a = await prisma.user.findFirst({ where: { id, orgId, OR: [{ role: "ATHLETE" }, { id: user.id }] }, select: { id: true, name: true } });
      if (!a) throw new ToolError(`Atleta no encontrado: ${id}. Usa listar_atletas.`);
      return a;
    },
    async ownProgram(id) {
      const p = await prisma.program.findFirst({ where: { id, orgId }, select: { id: true, name: true, athleteId: true, active: true, isTemplate: true } });
      if (!p) throw new ToolError(`Programa no encontrado: ${id}. Usa listar_programas.`);
      return p;
    },
  };

  registerAthleteTools(ctx);
  registerReviewTools(ctx);
  registerLibraryTools(ctx);
  registerProgramTools(ctx);
  registerImportTools(ctx);
  registerFoodTools(ctx);
  return server;
}
