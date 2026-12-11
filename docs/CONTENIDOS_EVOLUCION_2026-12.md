# Contenidos · operación mensual e inteligencia estratégica (diciembre 2026)

Base de trabajo: `feat/client-strategy-ux` (a8fcea7). Rama de trabajo: `claude/laughing-gauss-qc9m2r`.

## 1. Diagnóstico de la versión recibida

| Tema | Estado encontrado |
| --- | --- |
| Arquitectura del módulo | `module-workspace.tsx` arma dos áreas (Lineamientos / Operación mensual). La operación tenía cinco secciones: Plan de contenidos, Calendario, Tareas, Resultados y Validaciones. |
| Lineamientos | Vista de **solo consulta** del Plan de Marketing (`content-guidelines.tsx`): ejes, do's & don'ts y glosario de la Ficha. No se podía configurar el tono, la identidad visual ni el proceso de aprobación del cliente. |
| Plan de contenidos | `content-plan.tsx` mezclaba objetivos del mes, ejes, banco de ideas, canales y un bloque de material del cliente. Esto se superponía con el calendario, con Lineamientos y con «Archivos y documentos». |
| Calendario | `content-calendar.tsx` ya era la vista por defecto, con mes, semana, día, lista y tablero (kanban por etapa). Debajo había banner de demo, métricas de tareas y aviso de Metricool. |
| Alta de contenidos | `ContentEditor` tenía unos 20 campos: plan, bajada, objetivo, mensaje, CTA, pedidos al cliente, referencias, material necesario y cuatro responsables por pieza. El canal era único. |
| Ficha del contenido | Panel lateral con pestañas (Ficha, Preproducción, Revisiones, Historial). Las aprobaciones se mostraban como lista y el historial en otra pestaña. |
| Flujo y permisos | `content-workflow.ts` define una máquina de estados probada: 12 estados, acciones por rol, aprobaciones atadas a la versión y comentarios por instancia. Los responsables se cargaban a mano en cada pieza. |
| Revisión de lineamientos | `content-guideline-check.ts` compara palabras de forma literal (sin IA). El botón «Ajustar con IA» estaba deshabilitado. |
| IA | `app/api/assistant/[action]` y `assistant/providers.ts` implementan un adaptador real para OpenAI y Anthropic con salida estructurada. Se activa solo con `AI_ASSISTANT_ENABLED=true`, `AI_PROVIDER`, `AI_MODEL` y la clave en el servidor. No había acciones de copy, mejora, wireframe ni auditoría. |
| Tareas | `module-task-board.tsx` mostraba un kanban por estado como vista principal. Contenidos sumaba una sección «Validaciones» aparte. |
| Persistencia | Todo el módulo guarda en este navegador (`localStorage`, prefijo `avans-os:preview:v1:`). En Supabase solo los archivos del cliente usan almacenamiento real, y solo con `AVANS_AUTH_REQUIRED=true`. |
| Datos de ejemplo | Piezas, ejes e ideas demo viven dentro del calendario (rótulo «Demo»), más un banner aparte. |

## 2. Qué se conserva, qué se modifica y qué se elimina

### Se conserva

- La máquina de estados de `content-workflow.ts`: estados, versiones, aprobaciones por versión, instantáneas para el cliente y comentarios.
- La cadena de tareas por etapa (`workflow-tasks.ts`), el pedido de diseño derivado y la biblioteca de versiones.
- El adaptador de proveedores de IA, con sus controles de origen, tamaño y tiempo.
- El banco de ideas, que se alimenta desde Benchmark. Pasa a su propia sección.
- Resultados: el reporte de Contenidos y la colección de aprendizajes tienen una función válida.
- Datos guardados: los registros anteriores se leen sin reescribirse. Los campos que ya no se muestran (bajada, CTA, pedidos al cliente, responsables por pieza) se conservan en los datos.

### Se modifica

- **Operación mensual** pasa a tener Calendario (por defecto), Ideas, Tareas y Resultados.
- **Calendario**: vistas mes, semana, día y lista. Filtros por canal y estado. Alta rápida por día. Una pieza puede tener varios canales.
- **Alta de contenido**: título, eje temático, idea o concepto, canales (varios), formato por canal y URL de referencia.
- **Lineamientos**: pasa a ser editable, con Estrategia (incluye los ejes), Identidad verbal, Identidad visual, Operación (etapas, responsables y validadores, incluido el cliente) y Aprendizajes. Si un campo está vacío, se muestra el dato del Plan de Marketing o de la Ficha con su origen.
- **Responsables**: se toman de Lineamientos > Operación al crear la pieza y en cada transición. Ya no se cargan por pieza.
- **Ficha del contenido**: pantalla de dos columnas.
  - Izquierda: vista previa, canal y formato, copy editable, wireframe, «Mejorar con IA», revisión inteligente y edición.
  - Derecha: línea de validación vertical por etapa.
- **Revisión de lineamientos** pasa a ser la «Revisión inteligente».
  - Reglas automáticas, siempre disponibles: glosario, términos prohibidos, compatibilidad de canal y formato, extensión, campos obligatorios y repetición.
  - Auditoría con IA cuando hay proveedor configurado.
  - Severidades: informativa, advertencia y crítica. Lo crítico bloquea el envío hasta que se corrija o se registre una excepción autorizada.
- **Tareas del módulo**: sin kanban. Vista por responsable y lista con tarea, cliente, módulo, responsable, vencimiento, estado y enlace al contenido.

### Se elimina de la interfaz

- La sección «Plan de contenidos»: objetivos del mes, canales previstos y el bloque de material del cliente. Los enlaces anteriores redirigen.
- La sección «Validaciones»: la validación vive en la ficha del contenido.
- La vista «Tablero» del calendario y el kanban de tareas.
- Debajo del calendario: el banner de demo, la franja de métricas y el aviso de Metricool. Las piezas demo conservan su rótulo, y el estado de programación se ve en cada pieza.
- Del alta y de la ficha: CTA, responsables individuales y pedidos de material al cliente.
- El bloque «Alcance, procedimientos y criterios» repetido bajo cada sección de Contenidos.

## 3. Arquitectura nueva

| Pieza | Archivo |
| --- | --- |
| Canales y formatos compatibles | `modules/content-channels.ts` (puro) |
| Lineamientos: modelo, valores efectivos y etapas | `modules/content-guidelines-model.ts` (puro) |
| Lineamientos: pantalla | `modules/content-guidelines.tsx` |
| Revisión inteligente: reglas, severidades, bloqueo, excepciones y aprendizajes | `modules/content-audit.ts` (puro, compartido por cliente y servidor) |
| Wireframe base por formato | `modules/content-wireframe.ts` (puro) |
| IA de Contenidos (servidor) | `app/api/content-ai/[action]/route.ts` + `lib/content-ai/*` |
| IA de Contenidos (cliente) | `modules/use-content-ai.ts` |
| Ficha en dos columnas | `modules/content-piece-view.tsx` |
| Registro en base de datos | `supabase/migrations/20261211130000_content_intelligence.sql` (no aplicada) |
