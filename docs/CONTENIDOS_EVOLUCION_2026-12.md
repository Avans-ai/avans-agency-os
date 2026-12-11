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

## 4. Decisiones tomadas durante la implementación

- **Revisión interna = Project Manager.** La etapa ya figuraba como de PM en `CONTENT_STAGES`, pero la máquina de estados también dejaba aprobar al rol de contenidos. Ahora solo PM (o administración) ofrece «Enviar al cliente» o «Solicitar ajustes» en la revisión interna, así que quien redacta no se aprueba a sí mismo. Afecta también a «Ejecutiva de cuentas» (`operativo`), que en el flujo actúa como contenidos.
- **Pedidos de información al cliente.** Dejan de ofrecerse como acción. Los registros que ya están en «Información del cliente» se siguen leyendo y el cliente puede responderlos desde su portal.
- **Materiales vinculados.** Se conservan en la ficha. Son referencias a archivos de «Archivos y documentos», no pedidos de material, y no copian el archivo.
- **Tareas sin kanban solo en Contenidos.** `module-task-board.tsx` es compartido: los demás módulos conservan su kanban. En Contenidos la vista predeterminada es «Por responsable» y la lista muestra tarea, cliente, módulo, responsable, vencimiento, estado y enlace.
- **Métricas.** Se quitó la franja «Resumen operativo» de la operación de Contenidos. El indicador «En revisión o aprobación» se sigue calculando igual y se ve en el Inicio del cliente y en Reportes. «Resultados» conserva el reporte del módulo y los aprendizajes.
- **Código sin uso.** `ContentDetail`, `ContentEditor` y `ContentPlanSection` quedan en el repositorio sin enlaces desde la interfaz. Se pueden borrar en una limpieza posterior, una vez validada la nueva ficha.
- **Diseño de marca como apoyo.** Cuando Diseño trabaja como apoyo de Contenidos, sus Lineamientos muestran los mismos de Contenidos (comportamiento previo).
- **Wireframe.** Hay uno por pieza, para el canal elegido. Al cambiar de canal se regenera; no se guarda uno por canal.

## 5. Persistencia y base de datos

- Piezas, lineamientos, aprendizajes, revisiones, excepciones y wireframes se guardan en este navegador, como el resto del módulo en la preview (`avans-os:preview:v1:`).
- La migración `supabase/migrations/20261211130000_content_intelligence.sql` es aditiva: crea la tabla `content_ai_runs` con RLS por organización y cliente, y no modifica ni borra datos. Tiene su prueba `supabase/tests/content_ai_runs.test.sql`. **No está aplicada**: aplicarla requiere autorización.

## 6. Integraciones de IA

Ver `docs/AI_ASSISTANT.md` § «IA de Contenidos».

- Sin `AI_ASSISTANT_ENABLED=true`, `AI_PROVIDER`, `AI_MODEL` y la clave en el servidor, la interfaz deshabilita los botones de IA y muestra el motivo.
- Aun así, las reglas automáticas de la revisión inteligente siempre funcionan: palabras prohibidas, campos obligatorios, compatibilidad de canal y formato, extensión y repetición.
- No se verificó una ejecución con un proveedor real porque el entorno de pruebas no tiene clave.

## 7. QA y regresión (11/12/2026, local)

Todo corrió sobre un build de producción local (`next start`) con Chromium.

| Suite | Resultado |
| --- | --- |
| Playwright `domain` (modelos y reglas) | 166 / 166 |
| Playwright `browser` (recorridos completos) | 140 / 140 |
| `npm run test:db` (base local temporal: migraciones, reversión, RLS) | OK: `content_ai_runs` 9, `rls_isolation` 100, `client_files` 7 |
| `tsc --noEmit` y `eslint` | Sin errores |

Base de comparación antes de los cambios: 294 pruebas bien y 1 mal. Esa falla (`benchmark-evolution-browser`, sección Ideas) ahora pasa.

Los 14 puntos de QA están cubiertos sobre todo por `tests/content-evolution-browser.spec.ts` y `tests/content-intelligence-model.spec.ts`:

1–4. Alta simplificada, varios canales, formatos según el canal, edición y persistencia tras recargar.
5. Wireframe: generar, editar, guardar y regenerar; video vertical (9:16).
6. Contexto de IA por cliente: el pedido descarta datos de otro cliente (modelo). Sin proveedor, la IA queda deshabilitada y lo dice.
7–9. Revisión inteligente: lo crítico bloquea; la excepción la registra solo PM o administración, con justificación, y queda en el historial; la revisión se puede volver a correr.
10. Flujo por roles en EPSA: Content Manager → PM → Cliente (portal) → Content Manager → Diseño, sin saltear etapas.
11. Comentarios por etapa e historial completo.
12. Tareas: una por etapa, sin duplicados; vista por responsable y lista con enlace.
13. Aislamiento entre clientes: piezas, lineamientos y materiales.
14. Pantalla de 390 px sin desborde horizontal.

Las pruebas anteriores que esperaban la interfaz vieja (formulario largo, ficha en diálogo, kanban de Contenidos, Plan de contenidos, «Validaciones») se adaptaron sin bajar lo que verifican. La única excepción es el indicador «En revisión» dentro del módulo, que se quitó a propósito: ahora la prueba verifica que no aparezca.

**No verificado:** ejecución con un proveedor de IA real (no hay clave en este entorno), comportamiento en el preview de Vercel y en producción, y la migración en Supabase (no aplicada).
