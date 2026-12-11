# Asistente IA de los módulos de servicio

## Arquitectura (`app/v2/os/assistant/`)

| Archivo | Rol |
| --- | --- |
| `types.ts` | Tipos y schemas zod compartidos: fuentes de contexto, pedido, salida cruda del modelo, sugerencia normalizada, estado del proveedor. JSON Schema equivalente para salida estructurada estricta. |
| `profiles.ts` | Un perfil por módulo y acción: foco del especialista, tipos de sugerencia, campos que puede completar (tomados de la colección), fuentes priorizadas, contexto mínimo, reglas y máximo de ideas. |
| `context.ts` | (cliente) Arma el contexto del cliente abierto: Discovery, ICP, segmentos, Benchmark y conclusiones, Plan y objetivos, campañas, resultados, aprendizajes, recomendaciones, reuniones, decisiones, alcance contratado y trabajo existente. Cada fuente lleva `ref`, estado (`validado`, `pendiente`, `demo`, `manual`) y `clientSlug`. Calcula el contexto faltante. |
| `engine.ts` | (puro) Valida el pedido y el aislamiento por cliente, arma el prompt, normaliza la salida: descarta campos no permitidos, opciones inválidas, referencias inexistentes, ideas sin fuentes y duplicadas; marca similitud con trabajo existente. |
| `providers.ts` | (servidor) Adaptador común: OpenAI (Chat Completions con `json_schema` estricto) y Anthropic (Messages con herramienta forzada). |
| `store.ts` | (cliente) Registro local de sugerencias y estado del proveedor. |
| `assisted-create.tsx` | Formulario asistido usado por `CollectionView` y el calendario de Contenidos. |
| `app/api/assistant/[action]/route.ts` | `GET status` y `POST generate`: control de origen, límite de pedidos por proceso, tamaño máximo, timeout de 45 s, errores tipados. |

## Configuración (variables de servidor, nunca `NEXT_PUBLIC_`)

```
AI_ASSISTANT_ENABLED=true      # activación explícita; sin esto no se llama a ningún proveedor
AI_PROVIDER=anthropic|openai   # opcional: si falta, se usa el que tenga clave
ANTHROPIC_API_KEY=… / OPENAI_API_KEY=…
AI_MODEL=…                     # obligatorio para OpenAI; opcional para Anthropic
```

Cargar `OPENAI_API_KEY` por otra razón no activa el asistente.

## Garantías

- Sin proveedor: «Asistente IA pendiente de conexión»; solo recomendaciones existentes rotuladas por origen.
- Las claves no salen del servidor; el estado expuesto no las incluye.
- Un pedido con fuentes de otro cliente se rechaza (`CLIENT_MISMATCH`). No hay caché de respuestas entre cuentas.
- Las sugerencias completan el formulario; guardar es siempre una acción del usuario. No se crea, activa ni publica nada en Meta, Google u otras plataformas.

## Limitaciones de la preview

- El contexto se arma en el navegador porque los datos viven en `localStorage`; con persistencia real debe armarse en el servidor a partir de datos autorizados por rol.
- El endpoint no tiene autenticación de usuario: el control de origen y el límite por proceso no reemplazan permisos de backend.
- No se probó con un proveedor real en esta sesión (no hay credenciales configuradas). Las pruebas de interfaz con proveedor usan respuestas simuladas del endpoint; las pruebas de dominio cubren el adaptador con `fetch` simulado.

## IA de Contenidos (`app/api/content-ai/[action]`, diciembre 2026)

Reutiliza el mismo adaptador de proveedores (`assistant/providers.ts`, función `generateStructured`) y las mismas variables. No suma dependencias.

| Acción | Qué devuelve |
| --- | --- |
| `GET status` | Si hay proveedor configurado y, si no, el motivo. Nunca expone la clave. |
| `POST copy · improve · variants · tone` | Propuestas de copy. Cada una explica qué cambió y por qué, citando la regla. Nada se guarda sin que una persona elija «Usar esta versión» y guarde. |
| `POST wireframe` | Estructura de cuadros (post, carrusel, historia, reel o video) a partir de los lineamientos visuales. Es editable. |
| `POST audit` | Las reglas automáticas siempre corren en el servidor. Si hay proveedor, se suman los hallazgos de la IA con severidad informativa, advertencia o crítica. |

- **Contexto por cliente**: lineamientos, glosario, términos prohibidos, ejes, identidad visual, contenidos anteriores y aprendizajes aprobados del mismo cliente (`lib/content-ai/request.ts`). Lo que pertenece a otro cliente se descarta.
- **Sin proveedor**: las acciones generativas responden `503 AI_NOT_CONFIGURED`. La interfaz muestra «No disponible: …» con el motivo; no hay respuestas simuladas. La auditoría igual devuelve las reglas automáticas e informa que la IA no participó.
- **Consumo**: hasta 20 pedidos cada 5 minutos por usuario (o por IP en la preview) y un tope diario por cliente, `CONTENT_AI_DAILY_LIMIT` (100 por defecto). En serverless, los contadores en memoria son orientativos. Con la base de datos configurada, el tope diario se cuenta en `content_ai_runs`.
- **Registro**: cada ejecución deja una línea JSON en los logs del servidor, sin textos del cliente. Con autenticación y Supabase configurados, también queda una fila en `content_ai_runs`. La migración `20261211130000_content_intelligence.sql` está preparada y **no aplicada**; aplicarla requiere autorización.
- **Autorización**: con `AVANS_AUTH_REQUIRED=true` se exige sesión y permiso de edición sobre Contenidos del cliente. En la preview pública, los roles son simulados en el navegador y **no** constituyen autorización de servidor.
