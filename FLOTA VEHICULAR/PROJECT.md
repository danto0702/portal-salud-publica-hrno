# PROJECT.md — Flota Vehicular HRNO

> Borrador v1.1 · 16 sep 2026 · PascalIA para la ESE Hospital Regional Noroccidental
> Responsable: Danilo Torrado Blanco — Coordinador de Salud Pública
> Estado: **arquitectura, roles y modelo de datos definidos.** Pendientes las preguntas de §11

---

## 1. Qué es

Aplicación **independiente** del Portal de Salud Pública para administrar la operación de los
vehículos del HRNO que trabajan bajo la figura de **Misión Médica** (protegidos por el DIH y la
Resolución 4481 de 2012).

Sustituye la matriz de Excel que hoy se usa para programar conductores (`CONDUCTORES_EBS.xlsx`)
por un **itinerario digital** con historial de cambios, y le agrega la capa que el Excel no puede
dar: la **ejecución real marcada por el conductor desde el celular con GPS**.

Cubre inventario de vehículos y conductores, itinerario semanal, trayectos con hora y coordenadas
de salida y llegada, **contabilizador de días de operación para liquidar el pago por día**,
bitácora de eventos, **checklist de distintivos y elementos**, generación e impresión de la
**planilla de tiempos para firma**, validación del soporte firmado y un **dashboard interactivo**
para comparar el desempeño entre vehículos.

El eje conceptual de toda la aplicación es la relación entre dos capas:

| Capa | Quién la produce | Para qué sirve |
|------|------------------|----------------|
| **Programado** — el itinerario | Coordinación | Planear el territorio y saber quién debía ir a dónde |
| **Ejecutado** — los trayectos | El conductor, en vivo, con GPS | Probar qué pasó realmente |

El contador de días, la planilla firmada y la liquidación salen de **contrastar ambas capas**.
Sin esa comparación la herramienta sería un Excel más bonito.

### Ubicación en el repositorio

```
portal-salud-publica-hrno/
└── FLOTA VEHICULAR/
    ├── index.html          ← aplicación (SPA, HTML/JS vanilla, PWA)
    ├── sw.js               ← service worker (offline)
    ├── manifest.json
    ├── worker/             ← backend Cloudflare (Worker + esquema D1)
    ├── PROJECT.md          ← este documento
    ├── AI.md               ← detalle técnico
    └── DESIGN.md           ← sistema visual
```

Se registra como un módulo más en `index.html` y en `index_Principal_Salud_Publica.html`.

---

## 2. Decisiones tomadas

| # | Decisión | Valor |
|---|----------|-------|
| D1 | Backend | **Cloudflare Workers + D1** (SQL en el borde, gratis, sin tarjeta) |
| D2 | Relación con el módulo de Misión Médica | **Ninguna.** Aplicación autónoma, sin leer ni escribir tablas `mm_*`, sin Supabase |
| D3 | Catálogos (municipios, IPS, personas) | **Propios y duplicados** dentro de esta aplicación |
| D4 | Checklist | **5 distintivos por posición del vehículo + 4 elementos adicionales** (ver §5.4) |
| D5 | Captura de tiempos | **El conductor marca en vivo desde el celular**, con hora del servidor y GPS |
| D6 | Escala | **Sin límites fijos** de conductores, vehículos ni traslados por día |
| D7 | Pago | **Por día de operación**, con campo `propiedad` = propio / contratista / comodato y tarifa por día |
| D8 | Planilla de tiempos | **No existe formato oficial**: la aplicación lo genera, imprimible y con espacio de firma |
| D9 | Roles | Tres: **principal**, **coordinación** y **conductor** (matriz en §5.12) |
| D10 | Itinerario | Módulo de primer nivel, reemplaza `CONDUCTORES_EBS.xlsx`, con historial visible de cambios |
| D11 | Día disponible | **Se paga igual** que un día con desplazamiento (`dia_disponible_es_pagable = 1`) |
| D12 | Destinos | **Catálogo vivo**: el municipio se registra al adjudicar el desplazamiento y el destino queda guardado para autocompletar |
| D13 | Territorio del conductor | Su municipio es **base por defecto, nunca restricción**: puede desplazarse a cualquier municipio |
| D14 | San Pablo | Se muestra con **su propio nombre**, con `municipio_padre_id` → Teorama. Catálogo editable |
| D15 | Borrar programaciones | Coordinación **cancela**; solo el administrador **borra**. Ninguno puede tocar un día con viajes registrados |
| D16 | Arrastrar | Mover con arrastre, duplicar con Ctrl. Soltar sobre una celda ocupada **intercambia** las dos |
| D17 | Predeterminados | Banco de combinaciones con nombre propio, que además son los valores válidos de la plantilla de Excel |
| D18 | Plantilla de Excel | Matriz como el archivo original, con fechas ISO, lista desplegable y **vista previa antes de aplicar** |
| D19 | Móvil | Página adaptable e **instalable** en Android e iPhone. No hay apps de tienda. El itinerario se **programa igual desde el celular**: la misma matriz, desplazable de lado, y un botón que cambia a una vista de un día con todos los vehículos |
| D20 | Banner | Imagen 2000 × 289 configurable en Ajustes, presente en el ingreso, el encabezado y el PDF. Se guarda en la base, redimensionada en el navegador |
| D21 | PDF | Todo el período en **una sola hoja**, con el tamaño de papel elegido según cuántos días haya |
| D22 | Cuentas de conductor | **Obligatorio** vincularlas a una persona: es lo que las conecta con el itinerario |
| D23 | Sincronización | Botón *Actualizar* y revisión automática cada 45 s mediante un sello del estado de los datos |
| D24 | Datos de la marca | Kilometraje, número **y nombres** de tripulantes y **fotografía** son obligatorios |
| D25 | Día operativo | Se calcula en **hora de Colombia**, no en UTC |
| D26 | Fotografía | Se toma con **Timemark** (app externa que estampa fecha, hora y GPS). La app, su identificador y si se usa son configurables en Ajustes |
| D27 | Instalación | **PWA instalable desde el navegador**, sin Play Store ni App Store. Iconos PNG propios, arranque sin señal y aviso cuando hay versión nueva |
| D28 | Permiso de ubicación | Si el conductor lo bloquea por error, la aplicación lo detecta, ofrece un botón y explica los pasos de su teléfono. **La marca se guarda igual, señalada sin GPS** |
| D29 | Sin señal | La aplicación **abre y es usable sin ninguna señal**. Copia local en IndexedDB de catálogos, parámetros, vehículos y el día; la cola guarda las marcas **con su fotografía** |
| D30 | Itinerario del conductor | Pantalla propia, **solo de consulta**, con su programación de los próximos días. El filtro por conductor lo hace el **servidor**, no la pantalla |
| D31 | Contador de días | Cuenta los días programados de **toda la operación**, no los del período visible. Se calcula en el servidor (`/api/itinerario/resumen`) |
| D47 | Expediente del período | Un mes entero en un ZIP: datos, informe firmado y **todas las fotografías**, en carpetas por placa. Es el soporte de la cuenta de cobro **y** lo que permite borrar las fotos de la base: sin expediente descargado y completo, el servidor no deja borrar nada |
| D46 | La base llena se dice, no se esconde | D1 tiene **500 MB** en el plan gratuito y las fotografías de los viajes se los comieron. Un tope alcanzado contesta **507 con qué hacer**, no «error interno», y la revisión del esquema no puede tumbar lo que sí funciona |
| D45 | La base se migra sola, y los fallos se explican | El esquema se revisa **al entrar**, no de rebote: antes dependía de por dónde entrara la petición. Un 500 enseña la causa real, que el servidor ya mandaba y la pantalla tiraba |
| D44 | Manuales | Tres, uno por rol: nadie lee el manual de otro. El **Markdown es la fuente** y el PDF se genera; las **capturas se toman solas** contra el servidor de ejemplo, nunca contra producción |
| D43 | Reemitir un informe | El **mismo radicado**, vuelto a calcular con los datos de hoy, **con versión**. La anterior se archiva entera y el papel dice a cuál sustituye y por qué. El período no cambia: con otro período sería otro informe |
| D42 | Informe estadístico firmado | Se **emite**, no se descarga: consecutivo propio, firmantes escogidos entre los administradores y **cifras congeladas**. Volver a bajarlo imprime el mismo papel que se firmó. Las cifras salen del **mismo sitio** que el Dashboard |
| D41 | La coordinación propone, el administrador dispone | Lo que pide coordinación **no se aplica**: se guarda entera y espera. Al aprobar se vuelve a ejecutar la misma ruta con la sesión de **quien la pidió**. Lo que no se contesta a tiempo **se vence solo** |
| D40 | La auditoría dice **qué** pasó | El registro guardaba el detalle y la pantalla solo mostraba «crear itinerarios». Ahora hay columna **Detalle**, y una línea **sin número de ficha** se señala como operación **en bloque** |
| D39 | Creación en bloque | **Copiar período se retiró.** El pincel se anuncia con una barra fija mientras está encendido, y lo creado hace poco se puede **revisar y deshacer** de un golpe |
| D38 | Corregir un viaje | **Solo el administrador**, con motivo obligatorio e **historial visible en el propio viaje**. Las coordenadas y las fotografías NO se pueden corregir |
| D37 | Dashboard por persona y por vehículo | Secciones comparativas de las dos cosas **y** dos selectores que enfocan **todo** el tablero en un conductor o un vehículo. El recorte lo hace el servidor, no la pantalla |
| D36 | Consecutivos | Salen del **máximo**, no de `COUNT(*)`: un número borrado deja hueco y la serie sigue. Con reintento, para cuando dos conductores marcan en el mismo segundo |
| D35 | Quitar un viaje | **Solo el administrador**, y con motivo obligatorio. **Anular** deja el registro y se deshace; **borrar** elimina de verdad. En los dos casos se recalcula el día |
| D34 | Revisión de viajes | La pantalla de Viajes tiene **período libre** —hasta toda la operación—, filtros en memoria, ficha con todos los campos y descarga a CSV. La consulta lleva tope |
| D33 | Días fuera de servicio | Se registra el **rango de días** en que un vehículo no pudo operar, con su causa. Un día parado **no es pagable**. El conductor puede declararlo desde el celular, acotado a su vehículo y desde hoy |
| D32 | Mover sin arrastrar | Además del arrastre, la ventana de la programación lleva **día y vehículo de destino**. Con el dedo el arrastre exige sostener 350 ms y soltar sobre una celda que suele estar fuera de pantalla |

Consecuencia de D5: la aplicación nace como **PWA con cola offline** desde la primera fase.
No es un añadido posterior — en zona rural del Catatumbo, sin ella el registro en vivo no funciona.

Consecuencia de D2 y D3: lo único que se reutiliza del resto del repositorio es **código y
patrones**, nunca datos: `libs/chart.umd.min.js`, `libs/jspdf.umd.min.js`, `libs/xlsx.full.min.js`,
el patrón de service worker del Buscador CUPS y el estilo institucional del portal.

Consecuencia de D6: ninguna pantalla asume un número fijo de filas. El itinerario es una tabla
que crece, no una cuadrícula de 13 × 13 como el Excel actual; un vehículo puede registrar los
trayectos que necesite en un mismo día.

---

## 3. Arquitectura

```
Navegador / celular (PWA, HTML + JS vanilla, GitHub Pages)
   │
   ├── IndexedDB  ──► cola offline de marcas de tiempo y checklists
   │                   (se sincroniza automáticamente al recuperar señal)
   │
   ├── fetch JSON ──► Cloudflare Worker ──► D1 (SQLite)
   │                        │                  datos operativos
   │                        ├── autenticación por token + rol
   │                        ├── hora del servidor para cada marca
   │                        └── escritura en tabla de auditoría
   │
   └── subida de archivos ──► Apps Script "Flota HRNO" ──► Google Drive + Gmail
                                (proyecto nuevo, independiente del MM V13)
```

**Por qué Cloudflare Workers + D1**

1. SQL real: el ranking de vehículos, los promedios por etapa de tiempo y el contador de días
   se calculan en el servidor con `GROUP BY`, no trayendo todo al navegador.
2. Latencia de decenas de milisegundos (hay punto de presencia en Bogotá) — el conductor pulsa
   "salí de base" y la marca queda registrada al instante.
3. Capa gratuita sin tarjeta de crédito: ~100.000 peticiones/día en Workers, 5 GB en D1.
   El volumen esperado está órdenes de magnitud por debajo.
4. No hay proyecto que se pause por inactividad.

**Por qué los archivos van a Drive y no a R2**: Cloudflare R2 exige registrar un medio de pago
aunque la capa sea gratuita. Drive no, y además deja los soportes firmados donde el equipo
administrativo ya sabe buscarlos para auditoría y para el trámite de pago.

> Los límites de capa gratuita cambian con el tiempo. Verificar las cifras al crear la cuenta.

---

## 4. Modelo de datos

El esquema completo y ejecutable está en **[`worker/schema.sql`](worker/schema.sql)** (440 líneas,
SQLite/D1). Los catálogos no personales ya extraídos del archivo de conductores están en
**[`worker/seed_catalogos.sql`](worker/seed_catalogos.sql)**. Resumen de los diez grupos:

| Grupo | Tablas | Qué resuelve |
|-------|--------|--------------|
| Catálogos | `cat_municipios`, `cat_destinos`, `cat_ips` | Propios de esta app (D3) |
| Personas | `personas`, `documentos_persona` | Conductores y tripulación, con vigencias |
| Vehículos | `vehiculos`, `documentos_vehiculo`, `asignaciones` | Ficha, propiedad, tarifa por día, SOAT/RTM |
| **Itinerario** | `itinerarios`, `itinerario_cambios` | La matriz del Excel + historial visible de quién cambió qué |
| **Trayectos** | `trayectos` | Salida y llegada marcadas en vivo, con GPS |
| Checklist | `checklists`, `checklist_items` | 5 distintivos + 4 elementos |
| Planilla | `planillas` | Generación, impresión, firma, carga y validación |
| Días y pago | `dias_operacion`, `liquidaciones` | Contador de días y liquidación mensual |
| Eventos | `eventos` | Bitácora de novedades |
| Logística | `mantenimientos`, `tanqueos` | Costos y disponibilidad |
| Gobierno | `usuarios`, `sesiones`, `auditoria`, `parametros` | Tres roles, trazabilidad, configuración |

### 4.1 Por qué `trayectos` tiene solo dos marcas

El conductor marca **salida** y **llegada** (D5), no seis hitos. Un día puede tener varios
trayectos: la ida a la vereda y el regreso a la base son dos registros, no uno con seis marcas.
Es más simple de operar en un celular y refleja cómo funciona realmente la ruta.

Cada marca guarda seis datos, no uno:

```
ts_salida          hora del SERVIDOR          ← la que vale
ts_salida_disp     hora del celular           ← referencia forense
origen_salida      en_linea | offline_sincronizado | digitado
lat_salida         latitud
lon_salida         longitud
precision_salida   metros reportados por el GPS
```

La hora del servidor es lo que hace defendible el registro: si valiera la del teléfono, bastaría
con cambiar la hora del dispositivo para alterar un soporte de pago. `precision_salida` importa
porque en zona montañosa el GPS puede reportar 500 m de error; por encima del umbral configurado
(`gps_precision_maxima_m`, por defecto 100 m) la marca se señala como dudosa en lugar de darla
por buena en silencio.

### 4.2 Por qué el itinerario tiene su propia tabla de cambios

`auditoria` registra todo técnicamente, pero coordinación necesita ver el historial **en la
pantalla del itinerario**, no en un log de sistema. `itinerario_cambios` guarda por cada celda
modificada el campo, el valor anterior, el nuevo, quién lo hizo, cuándo y el motivo — y se muestra
como un historial desplegable en la propia celda.

### 4.3 Catálogos vivos, no listas cerradas (D12, D13, D14)

Tres reglas que salieron de cómo opera realmente el territorio:

**El destino se crea al adjudicar, no antes.** Coordinación escribe el destino al asignar el
desplazamiento y elige su municipio en ese momento. Si ya se usó antes, aparece por autocompletado
ordenado por frecuencia (`veces_usado`, `ultimo_uso`); si es nuevo, se crea sobre la marcha. Los
17 destinos del archivo actual entran solo como semilla de ese autocompletado, con el municipio
sin asignar.

**Un destino usado nunca se borra.** Solo se desactiva (`activo = 0`). Si se eliminara, los
itinerarios y trayectos históricos que lo referencian quedarían apuntando al vacío y la
liquidación de meses anteriores dejaría de cuadrar.

**El municipio del conductor no restringe nada.** `personas.municipio_id` es únicamente el valor
que se propone por defecto al programar. Un conductor de Ábrego puede ir a El Carmen sin que el
sistema se lo impida ni lo marque como anomalía. Por eso `LA SIERRA` es un solo lugar aunque lo
atiendan conductores de tres bases distintas.

**San Pablo** se muestra con su propio nombre, como se usa en la práctica, y queda trazada su
pertenencia real a Teorama en `municipio_padre_id`. Municipios y destinos se editan desde la
pantalla de administración sin tocar código.

### 4.4 Datos personales fuera del repositorio

El archivo `CONDUCTORES_EBS.xlsx` trae nombres, cédulas, teléfonos y placas. **Nada de eso se
versiona en git.** Son datos personales bajo la Ley 1581 de 2012 y, en el contexto de Misión
Médica, identifican a personas expuestas en zona de conflicto junto con el vehículo y la vereda a
la que se dirigen. El repositorio es público y su propio README ya excluye los datos operativos
por esta razón.

Lo que sí quedó versionado es el catálogo no personal: 6 municipios y 17 destinos.
Los 13 conductores y sus 13 vehículos se cargan desde la pantalla de administración, en la fase 1,
con una plantilla de importación de estas columnas:

```
MUNICIPIO · TERRITORIO · NOMBRE · TIPO DOC · CÉDULA · TELÉFONO · PLACA ·
PROPIEDAD (propio/contratista) · CONTRATISTA · VALOR DÍA · TIPO VEHÍCULO
```

> En el archivo actual **5 de los 13 conductores no tienen cédula ni teléfono registrados**.
> Sin cédula no se puede crear su usuario ni firmar la planilla; conviene completarlos antes de
> la carga inicial.

---

## 5. Módulos funcionales

### 5.1 Itinerario (reemplaza `CONDUCTORES_EBS.xlsx`)

La misma vista de matriz que ya se usa —vehículo/conductor en las filas, días en las columnas—
pero con lo que el Excel no da:

- **Adjudicación del desplazamiento**: al asignar un día, coordinación elige vehículo,
  conductor, tipo de jornada, **municipio y destino**. El destino se busca por autocompletado
  entre los ya usados, o se crea en el momento indicando su municipio (D12). No hay que
  preconfigurar un catálogo completo antes de empezar a usar la herramienta.
- **Sin restricción por territorio**: cualquier conductor puede adjudicarse a cualquier
  municipio (D13). El municipio de su ficha solo precarga el formulario.
- **Celda enriquecida**: cada día no es texto libre sino `tipo_jornada` + `destino`.
  Del archivo actual se deducen seis tipos:

  | Tipo | Ejemplo en el Excel | Significado |
  |------|---------------------|-------------|
  | `ebs` | `SANTA INÉS` | Salida rutinaria del Equipo Básico de Salud |
  | `jornada` | `JORNADA ASERRÍO` | Jornada extramural programada |
  | `vacunacion` | `VACUNACIÓN HONDURAS` | Jornada de vacunación (PAI) |
  | `disponible` | `DISPONIBLE ABREGO` | En base, sin destino asignado |
  | `traslado_ciudad` | `CÚCUTA` | Salida fuera del territorio |
  | `administrativo` | `IPS SAN PABLO`, `PARQUE PRINCIPAL` | Apoyo o trámite |

  Separar el tipo del lugar es lo que permite contar: hoy `DISPONIBLE ABREGO` y `SANTA INÉS` son
  dos textos indistinguibles para una fórmula.

- **Historial por celda** (§4.2): al abrir una celda modificada se ve quién la cambió, cuándo,
  qué decía antes y por qué. Es el requisito explícito del rol de coordinación.
- **Semáforo programado vs ejecutado**: la celda cambia de color cuando el conductor cerró el
  trayecto de ese día. Un vistazo muestra qué se cumplió y qué no.
- **Detección de choques**: un vehículo con dos destinos el mismo día, o un conductor asignado a
  dos vehículos, se marca en rojo al guardar.
- **Importar y exportar Excel**, para la transición desde el archivo actual y para quien prefiera
  seguir trabajando en hoja de cálculo.

### 5.1.0 El contador de días junto a cada placa (D31)

Al lado de cada vehículo va «N día(s) · M con salida». **Contaba los días del período visible**, y
por eso cambiaba al mover la ventana: con dos semanas a la vista un vehículo «tenía» 10 días y con
una semana, 5. Para lo único que sirve ese contador —comparar qué vehículos están trabajando más
que otros, que fue el objetivo original de la herramienta— un número que depende de cuánto se esté
mirando no vale nada.

Ahora el total lo calcula el servidor sobre **todos** los itinerarios, en `/api/itinerario/resumen`,
y el período visible pasa al texto emergente. La media que decide el color del contador se calcula
sobre esos mismos totales: mezclar el total de un vehículo con la media del período haría que el
desvío no significara nada.

El endpoint acepta `desde` y `hasta`, sin usar por ahora: **la cuenta es de toda la operación**. Si
algún día hay que acotarla a un año o a un contrato, es un parámetro.

### 5.1.1 Edición rápida del itinerario (D15 a D18)

**Arrastrar.** Una celda se mueve arrastrándola; con **Ctrl** se duplica. Si se suelta sobre
una celda ocupada, las dos se intercambian — reorganizar dos conductores es un solo gesto.
Los días ya ejecutados aparecen rayados y no se pueden arrastrar.

**Banco de predeterminados.** Las combinaciones que se repiten se guardan con un nombre
("Vacunación Honduras") y se aplican con un clic. El mismo nombre es lo que se escribe en la
plantilla de Excel, de modo que una celda del archivo significa exactamente una cosa.

**Plantilla de Excel.** Se descarga la matriz del período, se llena en Excel y se vuelve a
cargar. Tres cosas la hacen reversible sin pérdida:

| | |
|---|---|
| Fecha en formato ISO (`2026-09-14`) en la fila de encabezado | No depende del idioma ni del formato de fecha de Excel |
| Prefijo de jornada cuando no es ruta EBS (`VACUNACIÓN: HONDURAS`) | Sin él, descargar y volver a cargar convertía en ruta EBS decenas de días de vacunación |
| Hoja OPCIONES + lista desplegable en cada celda | El valor de una celda siempre se puede resolver a una programación concreta |

Descargar la plantilla y volver a cargarla sin tocarla produce **cero cambios**; es la prueba
que se ejecuta en cada revisión.

Al cargar, la aplicación muestra **qué va a crear, cambiar y borrar** y no aplica nada hasta que
se confirma. Los días en los que el conductor ya marcó salida aparecen listados como intocables.

**Borrar.** Coordinación cancela una programación (queda registrada); el administrador puede
además borrarla del todo. Ninguno de los dos puede tocar un día con viajes registrados: el
contador de días y la liquidación quedarían descuadrados sin que nadie se entere.

### 5.1.2 Programar más rápido

**Pincel.** Se escoge un predeterminado de la barra y se arrastra sobre los días: en un trazo
se programa una semana entera. Sustituye trece aperturas de formulario por un gesto.

**Deshacer** devuelve el último arrastre a su sitio, o borra el duplicado que acaba de crearse.

**Resumen por fila.** Cada vehículo muestra cuántos días lleva programados en el período y
cuántos con desplazamiento, en color cuando se aparta del promedio de la flota. Sirve para
repartir la carga mientras se programa, en vez de descubrir el desbalance después en el dashboard.

**Aviso de vencimientos.** Al adjudicar, si el vehículo tiene el SOAT vencido, está en
mantenimiento, o el conductor no tiene vigente el curso de Misión Médica, sale la advertencia
en ese momento. No bloquea: queda a criterio de quien programa.

**Período** de una semana, dos o un mes, y el PDF y el Excel siguen el período elegido.

### 5.1.3 En el celular (D19)

El arrastre usa Pointer Events, no la API de arrastre de HTML5: así el mismo código funciona
con el ratón y con el dedo. En táctil, mover exige **sostener el dedo 350 ms**, porque de lo
contrario el gesto sería indistinguible de desplazar la tabla.

Los campos usan letra de 16 px para que iOS no haga zoom al enfocar, y los márgenes respetan
el *notch*.

**El itinerario se programa desde el celular igual que desde el computador.** Por debajo de
700 px hay dos presentaciones del mismo itinerario, y se alterna entre ellas con un botón de la
cabecera; la elección se recuerda en el aparato:

- **Matriz** — la misma tabla del escritorio, con la columna de placas fija y desplazamiento
  lateral *dentro de su marco*, no de la página. Trae las casillas libres con su `+`, que es lo
  que permite adjudicar. Arranca en **una semana** en vez de dos: con 13 vehículos y 14 días la
  tabla mide unos 1 700 px y en un teléfono de 412 px se verían dos días y medio a la vez.
- **Por día** — se escoge el día en una tira deslizante, que además dice cuántos vehículos
  tiene cada uno, y debajo salen **todos** los vehículos: los programados con su destino y los
  libres como una ranura *+ Asignar*. No hay desplazamiento lateral, y es la forma rápida de
  llenar un día con una sola mano.

> **El defecto que esto corrige.** Antes, por debajo de 700 px la matriz se reemplazaba por una
> lista de solo lectura que únicamente listaba los días **ya programados**. Los vehículos libres
> no aparecían por ninguna parte, así que desde el celular no había dónde tocar para adjudicar un
> traslado: solo se podía modificar lo que ya existía. Se reportó como «la visual del teléfono no
> permite modificar itinerarios».

**El pincel también funciona en el celular**, por toques: se escoge el predeterminado y cada
toque programa un día. Con el dedo **no** se pinta arrastrando — sería el mismo gesto que
desplazar la pantalla, y `preventDefault` dejaría la tabla pegada mientras el pincel estuviera
encendido. Con el ratón se sigue pintando de las dos formas.

**Mover sin arrastrar (D32).** La ventana de la programación lleva un bloque *Mover a otro día o
a otro vehículo* con los dos campos. No es un capricho del móvil: el arrastre es el único camino
que había, y con el dedo exige sostener 350 ms y soltar sobre una celda que casi siempre está
fuera de pantalla. Por debajo usa el mismo `POST /api/itinerario/mover` que el arrastre, así que
queda en el historial exactamente igual, y el movimiento se puede deshacer con el mismo botón.
Como ese endpoint **intercambia** las dos programaciones cuando el destino está ocupado —cosa que
arrastrando se ve venir, porque la celda se pinta de ámbar—, el bloque avisa antes de guardar:
libre, ocupado (se intercambian) o con viajes registrados (no se puede).

Se prueba con `node worker/pruebas/prueba_movil.mjs`, en un navegador de verdad a 412 px: adjudica
un traslado, lo mueve sin arrastrarlo, pinta con un predeterminado y comprueba que el arrastre con
el ratón del escritorio siga funcionando — la matriz es la misma en los dos sitios.

### 5.1.4 Instalación en el teléfono del conductor (D27)

La aplicación se instala **desde el propio navegador**: no pasa por Play Store ni por App Store,
no hay que publicar nada en ninguna tienda, no hay revisiones ni cuotas anuales de desarrollador,
y cada cambio publicado llega solo. Para el conductor la diferencia es que la abre desde un icono,
a pantalla completa, y —lo que de verdad importa en el Catatumbo— **abre aunque no haya señal**.

Lo que lo hace posible:

| Pieza | Para qué |
|---|---|
| `manifest.json` | Nombre, icono, color y modo `standalone`. Sin él el navegador no ofrece instalar |
| `iconos/logo-original.png` | El logotipo tal como lo entregó diseño. Todos los iconos son este dibujo, entero |
| `iconos/*.png` | Iconos **PNG reales** de 192 y 512 px, más `apple-touch-icon.png` de 180 px para iPhone |
| `sw.js` | Guarda el armazón en el teléfono; es lo que permite abrir sin cobertura |
| Franja y botón *Instalar* | El ofrecimiento propio de la aplicación, en el ingreso y dentro |
| Instructivo por sistema | iPhone no permite instalar por código: allí solo cabe explicar los pasos |

Tres cosas que un navegador **no puede** hacer, y que condicionan el diseño:

1. **iPhone no tiene evento de instalación.** Safari no ofrece nada y no existe forma de
   instalar por código: hay que explicarle al conductor los tres toques del menú *Compartir*.
   Además solo funciona desde Safari, no desde el navegador incrustado de WhatsApp.
2. **El aviso de Android es de un solo uso.** Chrome entrega el evento `beforeinstallprompt`
   una vez; si el usuario dice que no, no lo vuelve a ofrecer en unos días. Por eso el evento se
   intercepta y se guarda, en lugar de dejar el globo del navegador, y por eso hay instructivo
   de respaldo.
3. **Una aplicación instalada no se recarga con F5.** Si sale una versión nueva hay que
   avisarlo dentro de la aplicación, o el conductor se queda meses con la vieja. De ahí la
   franja verde *Actualizar*, que pide el relevo al service worker y recarga sola.

Los datos **nunca** se guardan en el teléfono: un itinerario viejo sería peor que ninguno. Lo que
sí se guarda son las marcas tomadas sin cobertura, que la aplicación envía sola al volver la señal.

> **No cambiar `id` ni `scope` del manifiesto.** El `id` (`flota-hrno`) es lo que identifica la
> aplicación instalada. Si cambia, cada teléfono ya instalado se queda con una aplicación
> huérfana que no vuelve a recibir actualizaciones, y hay que desinstalar e instalar a mano
> celular por celular. Lo mismo si se mueve la carpeta `FLOTA VEHICULAR/`.

**El logotipo no se toca.** `iconos/logo-original.png` es el que entregó diseño —cuadro azul, la
muesca de *By PascalIA* arriba a la derecha, el emblema en el centro y la palabra FLOTA abajo— y
**todos los iconos son ese mismo dibujo, entero**. Lo único que cambia entre uno y otro es el
tamaño. `iconos/generar.mjs` solo hace una cosa más: **redondea las esquinas** al mismo radio que
ya tiene el cuadro azul, para quitar el blanco que el archivo lleva por fuera de la curva. Sin eso,
en el escritorio del teléfono se verían cuatro esquinas blancas alrededor del icono.

> **No se declara icono con máscara (`purpose: "maskable"`), a propósito.** Android recorta esos
> iconos en un círculo. Para que el círculo no se comiera la muesca de PascalIA ni la palabra
> FLOTA había que encoger el logotipo y dejarlo pequeño en mitad de un cuadro azul — y así se vio
> en un teléfono de verdad: reducido al centro, con las esquinas del logotipo marcadas por dentro.
> Sin icono con máscara, Android usa el normal y el logotipo sale entero y a su tamaño, que es lo
> correcto aquí porque **el archivo ya viene con forma de icono**: su cuadro azul y sus esquinas
> redondeadas. Volver a añadir uno con máscara reintroduce el defecto.

La firma *By PascalIA* del pie de cada pantalla (`iconos/pascalia.png`) es lo único que no sale de
ese archivo: viene de `iconos/pascalia-fuente.png`, la marca de PascalIA en horizontal, que es
como se lee bien en una línea de texto.

Si cambia el logotipo se reemplaza `logo-original.png`, se comprueba que el radio de sus esquinas
siga siendo el de `RADIO` y se vuelve a ejecutar `node iconos/generar.mjs iconos`. Ojo: como los
archivos conservan el nombre, un teléfono que ya tuviera la aplicación instalada puede tardar en
cambiar el icono del escritorio; lo seguro es desinstalar e instalar de nuevo.

El instructivo para repartir a los conductores está en `INSTALAR_EN_EL_CELULAR.md`. Los iconos se
regeneran con `node iconos/generar.mjs iconos` y todo lo anterior se comprueba con
`node worker/pruebas/prueba_pwa.mjs`, que incluye cortar la red y recargar.

### 5.2 Maestro de vehículos
Ficha y hoja de vida, con **`propiedad` = propio / contratista / comodato** y `valor_dia` (D7),
que es lo que alimenta la liquidación. Foto y **QR pegado en el parabrisas** que abre el checklist
móvil de ese vehículo. Semáforo de vencimientos: verde (> 30 días), amarillo (≤ 30 días), rojo
(vencido), configurable en `parametros`.

### 5.2.1 Días fuera de servicio (D33)

Un vehículo parado no es lo mismo que un vehículo sin programar, y hasta ahora no había dónde
anotar la diferencia. `vehiculos.estado` dice cómo está **hoy** y no desde cuándo; la tabla
`mantenimientos` es el libro de taller de la fase de logística —repuestos, costo, factura— y no
la disponibilidad. La tabla `fuera_servicio` responde a una sola pregunta, que es la que sostiene
la liquidación: **qué días estuvo parado cada vehículo y por qué**.

**No son solo averías.** Un vehículo parado por SOAT vencido, retenido en un retén o sin conductor
cuesta los mismos días de operación que uno en el taller. Las causas son *avería o varada,
mantenimiento programado, accidente, documentos vencidos, retenido, sin conductor* y *otro*. Todas
se cuentan igual; la causa sirve para separarlas en el informe y para que un mantenimiento
programado se distinga de un daño (`dias_operacion.estado_dia` queda en `mantenimiento` en vez de
`fuera_servicio`).

**Un día fuera de servicio no es pagable.** Pesa sobre todo en los días **DISPONIBLE**, que por
D11 se pagan sin que el conductor marque nada: sin esto, un vehículo en el taller seguiría
cobrando por estar «en base».

> **Excepción deliberada.** Si ese día hay viajes **cerrados**, el vehículo demostrablemente
> operó. Entonces manda el hecho, no el registro: el día sigue pagable y no se marca parado. Una
> contradicción así es un error de fechas, y al guardar el período se avisa cuántos días la
> tienen — pero nunca se descuenta en silencio un día que el vehículo trabajó.

**`fecha_fin` NULL significa que sigue parado.** Es el caso normal cuando lo reporta el conductor
desde la vía: sabe que se varó, no sabe cuándo vuelve. Quien cierra el período es Coordinación, con
un motivo que queda registrado.

**Dos períodos del mismo vehículo no pueden solaparse.** Si se permitiera, un mismo día se contaría
dos veces y el descuento al contratista quedaría mal. SQLite no tiene restricciones de rango: lo
comprueba el Worker y explica con cuál choca.

**En la matriz se ve, pero no bloquea.** Los días cubiertos salen rayados en rojo, también los que
están vacíos —que es justo donde se adjudicaría un traslado imposible—, y la ventana de
programación muestra el reparo con la causa. Programar igual se permite: la decisión es de quien
programa, como con los documentos vencidos (§5.1.2). Al registrar un período, si ya había días
programados dentro del rango se dice cuántos son y **se ofrece** cancelarlos con motivo; no se
cancela nada por cuenta propia, y un día con viajes ya registrados no se toca.

**Quién lo registra.** Coordinación y el administrador, desde el botón de la columna de placas de
la matriz —la pantalla de Vehículos es solo del administrador, así que el acceso no podía vivir
solo allí—. **El conductor también**, desde *Mi día*, acotado por el servidor: solo el vehículo que
tiene asignado hoy, solo desde hoy, sin fecha de fin y sin taller. Desde la vía no se sabe nada
más. Queda registrado el rol de quien lo reportó, y Coordinación lo ve como *«Reportado por el
conductor»*. No entra en la cola sin señal: esto cambia la liquidación de un tercero y no debe
quedar dependiendo de que un teléfono sincronice días después; si no hay señal se dice y el
conductor reporta por radio.

**La tabla se crea sola.** La base de producción se creó antes que esta tabla, y quien despliega no
tiene terminal: pega el Worker en el editor web de Cloudflare y ya. `asegurarEsquema()` la crea en
el primer uso con `CREATE TABLE IF NOT EXISTS`. La suite `prueba_api.mjs` siembra su base **sin**
esa tabla, a propósito, para que ese camino se pruebe aquí y no en Ocaña.

Se prueba con `node worker/pruebas/prueba_averias.mjs`, en un navegador de verdad: registrar el
rango, el ofrecimiento sobre los días programados, las celdas marcadas, el reporte del conductor
desde un teléfono y el cierre por Coordinación.

### 5.3 Personas
Conductores y tripulación en una sola tabla con banderas de rol. Vigencia de licencia por
categoría, **curso de Misión Médica** (exigido por la Res. 4481), APH, exámenes ocupacionales y
ARL, con el mismo semáforo.

### 5.3.1 Mi itinerario: lo que el conductor consulta (D30)

El conductor necesitaba ver más allá de hoy: con qué vehículo sale mañana, si el domingo le toca,
cuándo tiene una jornada de vacunación. Es una pantalla **aparte**, no la matriz de §5.1:

- **Solo de consulta.** La matriz de Coordinación trae todos los vehículos y sirve para editar
  arrastrando; en un teléfono no se usa, y un conductor no debe cambiar su propia programación.
- **Una tarjeta por día, en una columna**, incluidos los días **sin programación** — que un día
  salga en blanco es información («ese día no me toca»). Si solo se pintaran los días programados,
  el conductor no sabría si es que descansa o si falta cargarlo.
- **El filtro lo hace el servidor.** `/api/mi-itinerario` consulta por `sesion.persona_id`; filtrar
  en la pantalla no serviría de nada, porque basta con pedir la dirección a mano para ver la
  programación de los compañeros. La prueba comprueba que solo aparezca su propio vehículo.
- **Funciona sin señal**, con la copia local, avisando que puede estar desactualizada.

### 5.4 Trayectos: marcación en vivo con GPS (D5)

La pantalla del conductor tiene dos botones grandes y nada más:

```
┌───────────────────────────────┐   ┌───────────────────────────────┐
│      REGISTRAR SALIDA         │   │     REGISTRAR LLEGADA         │
│  municipio · lugar · GPS      │   │  municipio · lugar · GPS      │
└───────────────────────────────┘   └───────────────────────────────┘
```

Al pulsar: el municipio y el lugar vienen precargados desde el itinerario del día (editables si
cambió el destino), el teléfono pide la ubicación, y el Worker sella la hora. Si no hay señal, la
marca se guarda en IndexedDB y se sincroniza sola al recuperar cobertura, quedando etiquetada como
`offline_sincronizado` para que el dashboard no la confunda con una marca en tiempo real.

Si el conductor niega el permiso de ubicación, la marca se registra igual pero **sin coordenadas y
señalada como tal** — es preferible a perder el registro, y queda visible en la validación.

### 5.4.1 Lo que exige cada marca (D24)

| Al salir | Al llegar |
|---|---|
| Municipio y lugar | Municipio y lugar |
| **Kilometraje inicial** | **Kilometraje final**, que no puede ser menor que el inicial |
| **Cuántas personas van a bordo** | |
| **Nombres de los tripulantes** | |
| **Fotografía** | **Fotografía** |

Las fotografías se reducen a 1280 px y se comprimen en el propio teléfono antes de subirlas:
una foto de varios megabytes queda en unos 100 KB. Se hace ahí porque en el Catatumbo la
subida es el cuello de botella, y porque la base de datos las guarda y crecería sin control.
Sin señal, la marca se encola pero la fotografía no —unas pocas llenarían el almacenamiento
del navegador— y se agrega al recuperar la cobertura.

#### La fotografía se toma en Timemark (D26)

Coordinación pidió que la foto no la tome la cámara del teléfono sino
**[Timemark](https://play.google.com/store/apps/details?id=com.oceangalaxy.camera.new)**
(OCEAN GALAXY PTE. LTD.), que estampa fecha, hora y coordenadas sobre la propia imagen.

Dos límites del navegador determinan el flujo, y conviene tenerlos escritos:

1. **Una página web no puede saber si una aplicación está instalada.** Lo que sí existe en
   Android es la URL `intent:` con dirección de respaldo: Chrome abre la aplicación si está y,
   si no, lleva a la ficha de Play Store. Es exactamente el comportamiento pedido, y lo resuelve
   el navegador, no la aplicación.
2. **Una página web no puede recibir la foto de vuelta de otra aplicación.** Timemark la guarda
   en la galería. Por eso el formulario tiene dos pasos: *Abrir Timemark* y *Adjuntar la foto*.

En iPhone no existe el mecanismo `intent:`, así que el botón abre la ficha de la App Store; si la
aplicación ya está instalada, esa ficha ofrece "Abrir".

Como la foto se adjunta desde la galería, el conductor podría escoger una de otro día. No se
bloquea —puede haber una razón válida— pero si la imagen es más vieja que el umbral configurado
la aplicación lo advierte. Además, el servidor guarda su propia hora y sus propias coordenadas,
que corroboran lo estampado por Timemark.

Todo esto es configurable en Ajustes: qué aplicación, su identificador en cada tienda, y si se
usa o se vuelve a la cámara del teléfono.

Si el conductor sale **sin programación**, el formulario le pide escoger el vehículo en vez de
fallar: el viaje queda registrado y el dashboard lo muestra como ejecutado sin programar, que es
justamente la señal que sirve para detectar inconsistencias.

La exigencia de fotografía se puede apagar desde Ajustes (`foto_obligatoria`).

### 5.4.2 Funcionar sin señal, de verdad (D29)

Los conductores reportaron que «la aplicación no abre sin internet». Abría —el service worker
guardaba la pantalla— pero quedaba **inservible**, por cinco defectos encadenados:

| Defecto | Qué veía el conductor |
|---|---|
| El arranque validaba la sesión contra el servidor y **cualquier** fallo, red incluida, llamaba a `salir()`, que borra la sesión guardada | Lo echaba a la pantalla de ingreso. Y no podía entrar, porque entrar también necesita red. **Esta era la queja** |
| Catálogos, parámetros y vehículos se bajaban del servidor sin respaldo | El formulario de marca salía sin municipios ni vehículo |
| `/api/mi-dia` fallaba y se pintaba el error | Sin programación y **sin el botón de registrar salida** |
| La fotografía se **descartaba** al encolar la marca | El soporte se perdía |
| La cola vivía en `localStorage`, unos 5 MB | Con cuatro o cinco marcas se llenaba y la marca se perdía sin avisar |

Lo que hay ahora:

- **La sesión solo se cierra si el servidor lo dice.** `fetch` únicamente rechaza cuando la
  petición no llegó a ninguna parte; si el servidor respondió —aunque sea 401— no rechaza. Esa
  distinción (`esFalloDeRed`) es la que separa «no hay señal» de «su sesión expiró».
- **Copia local en IndexedDB** (`baul`), con dos almacenes: `cola` —marcas pendientes con su
  fotografía— y `caja` —la última copia buena de catálogos, parámetros, vehículos, banner y el día
  del conductor—. IndexedDB y no `localStorage` porque una fotografía ocupa cerca de 200 KB.
- **Las marcas de la cola se superponen** sobre el día guardado. Sin eso el conductor tocaba
  *Registrar salida*, no pasaba nada visible y volvía a tocarla: dos salidas del mismo viaje.
- **Al volver la señal se envía de a una y en orden.** Importa el orden: una llegada tomada sin
  señal apunta al identificador **local** de su salida, que aún no existía en el servidor. Al
  enviar la salida, el servidor devuelve su id real y la equivalencia se aplica a la llegada. Sin
  eso el `UPDATE` no encontraba el viaje y **la llegada se perdía en silencio** — por eso el
  servidor ahora responde `ok: false` cuando el update no toca ninguna fila.
- **`/api/sync` guarda las fotografías** (antes las ignoraba). Sube `VERSION_API` a **7**.

Lo que no cambió, y no debe cambiar: sin ubicación la marca se registra igual, señalada sin GPS.

### 5.4.3 Cuando el conductor bloquea la ubicación por error (D28)

Pasó en terreno: varios conductores tocaron **Bloquear** en el cuadro del permiso y después no
sabían cómo devolverse. Conviene tener claro el límite, porque manda sobre el diseño:

> Una página web **no puede volver a mostrar el cuadro del permiso** una vez se tocó *Bloquear*.
> El navegador recuerda esa decisión para el sitio y las llamadas siguientes fallan de inmediato,
> sin preguntar nada. Solo se deshace desde los ajustes del teléfono o del navegador.

Lo que sí se hace:

| Estado | Qué ve el conductor |
|---|---|
| **Permitido** | Nada en *Mi día*; en el formulario de marca, una nota verde de confirmación |
| **Sin contestar** | Un botón *Permitir ubicación ahora*. Aquí el permiso sigue en `prompt`, así que **volver a pedirlo sí muestra el cuadro otra vez**: es el caso que se arregla de un toque, y el más común —el conductor deslizó el aviso sin contestar— |
| **Bloqueado** | Franja roja con *Activar la ubicación*, que abre el instructivo con los pasos de **su** teléfono: distingue Android instalada, Android en Chrome e iPhone |

Dos detalles que hacen la diferencia en la vía:

1. **La franja se quita sola.** La aplicación vuelve a mirar el permiso cada vez que pasa al frente
   (`visibilitychange`), que es exactamente lo que ocurre cuando el conductor sale a los ajustes,
   lo permite y regresa. El evento `change` del permiso también se escucha, pero no todos los
   navegadores lo entregan; volver a la aplicación siempre ocurre.
2. **Nunca bloquea la marca.** Sin ubicación, la salida y la llegada se registran igual y quedan
   señaladas sin GPS. Un conductor en la vía no se puede quedar sin registrar por un permiso.

### 5.4.4 Georreferenciación en la pantalla de viajes

Cada marca muestra sus coordenadas con seis decimales, un botón para **copiarlas** y un enlace
al mapa. Al lado va la precisión reportada por el GPS: por encima de 100 m se pinta en ámbar,
porque en zona montañosa una lectura de 500 m no dice gran cosa. Los viajes sin ubicación se
cuentan aparte, arriba de la tabla.

### 5.4.5 Revisar la operación completa, no las dos últimas semanas (D34)

La pantalla de Viajes es donde se **verifica**: se contrasta lo que marcó el conductor con lo que
se va a pagar. Nació con una ventana fija de 14 días, y con eso no se podía revisar un mes
cerrado ni contrastar la operación entera — había que creerle a la pantalla en vez de poder
auditarla.

**El período es libre.** Dos campos de fecha, atajos de *14 días, 30 días, este mes, mes pasado*
y **toda la operación**, y la elección queda recordada en el aparato: al volver a la pantalla
sigue puesta. El atajo de *mes pasado* es el que se usa para liquidar.

«Toda la operación» no pide desde una fecha inventada: `GET /api/trayectos/rango` devuelve la
**primera fecha con viajes**, para no consultar años vacíos.

**La consulta tiene tope.** Con período libre, un año de flota son miles de filas y la pantalla
las pide desde un celular. `GET /api/trayectos` acepta `limite` (2 000 por omisión, 20 000 como
máximo) y devuelve los **más recientes**, que es el recorte útil. La pantalla pide 5 000 y, si
llegan justo 5 000, avisa de que hay más y que conviene acotar.

**Los filtros no vuelven a pedir nada.** Vehículo, conductor, búsqueda libre —consecutivo, lugar,
tripulante, observación— y *solo los que les falta GPS* trabajan sobre lo ya descargado. Solo se
repinta la tabla, no la cabecera: repintarla entera le quitaría el foco al cuadro de búsqueda en
cada letra.

**Cada viaje abre con todos sus campos.** La tabla resume; la ficha trae lo que no cabe en una
columna y es justo lo que se mira cuando un dato no cuadra: los **dos odómetros por separado**
—no solo la resta—, la **hora del servidor frente a la del celular** (con aviso si difieren más
de diez minutos), la precisión del GPS, el tipo de jornada, las observaciones y **quién registró
la marca**.

**Se descarga lo que se está viendo**, filtros incluidos, en CSV con las 32 columnas —incluidas
las que la tabla no muestra—, con BOM para que Excel respete los acentos. Para revisar cientos de
viajes, la herramienta natural de la Coordinación es Excel, no una tabla en el navegador.

El servidor de desarrollo siembra **dos meses** de historia, no dos semanas: sin ella, todo cabría
en la ventana por omisión y las pruebas pasarían sin probar nada.

Se prueba con `node worker/pruebas/prueba_viajes.mjs`.

### 5.4.6 Quitar un viaje (D35)

Un viaje es el **soporte de un día de operación**: quitarlo cambia lo que se le paga a un
contratista. Por eso **solo el administrador** puede hacerlo, el **motivo es obligatorio** (mínimo
cinco caracteres, para que no pase un «ok») y son dos cosas distintas, igual que en el itinerario
(D15):

- **Anular** (lo normal) deja el registro con `estado = 'anulado'`. Deja de contar en todas
  partes —la lista, el día de operación, el dashboard y la liquidación ya filtraban
  `estado != 'anulado'`—, pero el viaje, sus fotografías y el motivo siguen consultables, y se
  puede **deshacer**. El motivo y el autor van en columnas del propio registro
  (`motivo_anulacion`, `anulado_por`, `anulado_en`), no solo en la auditoría: es ahí donde se mira
  al revisar la cuenta.
- **Borrar definitivamente** elimina el viaje, sus fotografías y su checklist. Es para lo que se
  registró por error y no debe dejar rastro.

**Las novedades sobreviven al viaje.** Un borrado definitivo no las elimina: las *desengancha*
(`eventos.trayecto_id = NULL`). Un retén o un derrumbe ocurrió de verdad, aunque el viaje al que
se asoció estuviera mal registrado. `eventos.trayecto_id` no lleva `ON DELETE CASCADE`, así que sin
ese paso el borrado fallaría contra la clave foránea.

**En los dos casos se recalcula el día.** Sin eso, el contador de días y el día pagable se
quedarían diciendo lo de antes, en silencio — que es exactamente el error que esta función existe
para corregir. La respuesta devuelve cómo quedó el día, y la pantalla lo dice: *«El 2026-11-25 ya
no cuenta como pagable»*.

El administrador puede destapar los anulados con una casilla en los filtros; salen **tachados**,
para que no se confundan con los que cuentan. Coordinación no los ve ni aunque pida
`?anulados=1`: el servidor comprueba el rol.

Las columnas de anulación se añaden con `ALTER TABLE` dentro de `asegurarEsquema()`, ignorando el
error de «ya existe»: SQLite no tiene `ADD COLUMN IF NOT EXISTS` y la base de producción es
anterior.

### 5.4.8 El consecutivo del viaje (D36)

`TR-2026-000253`. Sale del **máximo de la serie del año**, no de `COUNT(*)`.

> **Por qué, y lo que costó.** Contar funciona mientras no se borre nada nunca. Eso dejó de ser
> cierto el día que el administrador pudo quitar un viaje (D35): al borrar uno, el conteo baja y
> el siguiente número choca con el último que ya existe. Como `consecutivo` es `UNIQUE`, el choque
> no se queda en un número repetido — **rechaza la marca, y la rechaza siempre**, para todos los
> conductores, hasta que alguien lo arregle.
>
> Pasó en producción. El 7 de octubre de 2026, a las 17:21, se borró el viaje de prueba
> `TR-2026-000001` —exactamente para lo que se hizo esa función—. A las 6:48 de la mañana
> siguiente ningún conductor podía registrar la salida: *«Ya existe un registro con esos datos»*.
> Las marcas que ya estaban en la cola del teléfono no se perdieron (la cola solo borra lo que el
> servidor confirma), pero las que se intentaron con señal se rechazaron y hubo que repetirlas.
>
> La lección no es «cuidado con borrar»: es que un contador derivado de `COUNT(*)` asume que nada
> desaparece, y esa suposición no estaba escrita en ninguna parte. Con el máximo, un número
> borrado deja un hueco y la serie sigue hacia adelante, que es lo que se espera de un
> consecutivo: **no se reutiliza**.

**Y un reintento.** A las seis de la mañana salen todos a la vez: dos marcas en el mismo segundo
leen el mismo máximo y piden el mismo número; una gana y la otra choca. `conConsecutivo()`
vuelve a intentarlo con el número siguiente, hasta cinco veces. Vale igual para una cola que se
vacía de golpe al recuperar la señal.

`prueba_api.mjs` reproduce el caso completo —registrar, borrar el primero, volver a registrar— y
comprueba además que el número no retroceda ni se repita.

### 5.4.10 Corregir un viaje (D38)

La regla 3 de la API dice que **el conductor no puede corregir su propia marca**: si pudiera, el
soporte de pago no probaría nada. La corrección existe para quien no marcó — pero hasta ahora el
endpoint `PUT /api/trayectos/:id` estaba escrito en el Worker **y no tenía pantalla**: ninguna
parte de la aplicación lo llamaba, así que en la práctica un viaje mal registrado solo se podía
anular y rehacer.

**Quién.** Solo el administrador. Corregir un viaje mueve lo que se le paga a un contratista, igual
que borrarlo (D35), así que va con el mismo permiso. Esto **estrechó** el endpoint, que admitía a
Coordinación; como no tenía pantalla, no le quitó una capacidad a nadie.

**Qué se puede corregir:** día de operación, municipios y lugares de salida y llegada, las dos
horas, los dos kilometrajes, personas a bordo y nombres de los tripulantes, tipo de jornada y
observaciones.

**Qué NO, a propósito:** las coordenadas, la precisión del GPS y las fotografías. Son lo único del
soporte que no se puede fabricar desde un escritorio; si se volvieran editables dejarían de probar
dónde estuvo el vehículo. El servidor las ignora aunque lleguen en la petición, y la prueba lo
comprueba mandándolas.

**El estado tampoco.** Anular tiene su propia ruta, con su motivo y sus columnas (D35). Dejar
`estado` en este UPDATE habría permitido anular un viaje sin dejar rastro de anulación.

**Historial visible.** Cada campo que cambia escribe una fila en `trayecto_cambios` —el espejo de
`itinerario_cambios`— con el valor de antes, el de después, el motivo y el autor, y se consulta
desde la ficha del propio viaje. La auditoría técnica no basta cuando lo que se corrige es un
soporte de pago: tiene que verse al lado del dato, no en otra pantalla a la que nadie entra. Solo
se escriben los campos que de verdad cambiaron; abrir el formulario y guardar sin tocar nada no
ensucia el historial.

**Mover el día recalcula los dos.** Cambiar `fecha_operacion` mueve el día pagable de un día a
otro: se recalculan el de antes y el de después. Recalcular solo uno dejaría el día viejo contando
un viaje que ya no está ahí. La pantalla lo advierte antes de guardar y lo confirma después.

**Comprobaciones que impiden dejar el viaje imposible:** kilometraje final menor que el inicial,
llegada anterior a la salida, fecha que no es fecha, tipo de jornada inexistente, viaje sin hora
de salida. Un viaje **anulado** no se corrige: primero hay que restaurarlo.

**Las horas, en hora local.** El campo trabaja en la hora del equipo y la base guarda UTC; la
conversión va por el propio navegador en los dos sentidos, así que cuadra esté donde esté quien
corrige.

Se prueba en `prueba_api.mjs` y en `prueba_viajes.mjs`.

### 5.1.5 Crear programación en bloque: enseñar antes y poder deshacer (D39)

El itinerario se podía crear **en bloque** por tres caminos, y ninguno tenía vuelta atrás:

| Camino | Qué crea de un golpe | Rastro que deja en la auditoría |
|---|---|---|
| ~~**Copiar período**~~ | el período visible entero, desplazado | UNA fila: `crear · itinerarios`, sin identificador, con `{"copiados":N,"omitidos":M}` |
| **Plantilla de Excel** | lo que traiga el archivo | UNA fila con `{"origen":"plantilla de Excel", ...}` |
| **Pincel** | un día por cada toque | UNA fila **por cada** programación, con su identificador |

Deshacer una carga de dos semanas era borrar cien celdas a mano. Eso cambia:

**Copiar período se retiró** — el botón y la ruta `POST /api/itinerario/copiar`. Proponía por
omisión empezar exactamente dos semanas adelante y era el único botón azul sólido de la barra: dos
toques y estaban creadas decenas de programaciones. Se quitó también del servidor y no solo de la
pantalla, por lo que enseñó esta misma aplicación dos veces: una ruta viva que nadie llama sigue
siendo una ruta viva (§5.4.10, y el consecutivo de D36). Si vuelve a hacer falta, está en el
historial de git.

**El pincel lo dice mientras dure.** Con el pincel encendido **cada toque sobre un día lo
programa**, sin ventana de confirmación. El único aviso era un mensaje que se desvanece y un
cambio de cursor, que en un teléfono no existe: se podía quedar encendido sin que nadie lo notara.
Ahora hay una **barra fija abajo** con el nombre del predeterminado, la cuenta de lo que lleva
hecho y un botón **Apagar**.

**Y se puede deshacer.** El botón *«Creado hace poco»* lista lo programado en las últimas 24 h, 48
h, 7 o 30 días, agrupado por momento y autor, diciendo cuántas, entre qué fechas y quién; las de
más de diez llevan la nota *«creadas de un golpe»*. El administrador las quita todas con un motivo
obligatorio.

> **Dos cuidados en el borrado en bloque.** Se piden los **identificadores**, no un rango ni una
> hora: agrupar por el momento de creación haría que dos operaciones distintas y seguidas se
> borraran juntas. Y un día **con viajes registrados no se toca** aunque venga señalado — el
> vehículo salió, y quitarle la programación descuadraría el día pagable; se informa cuáles se
> dejaron y por qué.

### 5.1.7 La coordinación propone, el administrador dispone (D41)

El 21 de octubre una cuenta de coordinación recién creada programó dos semanas de operación en
cuatro toques, **siete minutos después de su primer ingreso**. Nadie lo autorizó y nadie se enteró
hasta que la programación ya estaba puesta. El itinerario es el soporte de lo que se paga: quien
lo escribe decide la plata.

**Lo que pide la coordinación ya no se aplica.** Se guarda entera —método, ruta, parámetros y
cuerpo— en `solicitudes`, y espera. Hasta que el administrador la apruebe, la base no cambia.

| | |
|---|---|
| **Qué pide permiso** | itinerario (crear, cambiar, borrar, mover, cargar en bloque), predeterminados, editar una novedad, fuera de servicio, crear destinos |
| **Qué no** | las marcas de campo —salida, llegada, fotografía, checklist, sincronización, **crear** una novedad—: registran un hecho que ya ocurrió, no una decisión sobre lo que se va a pagar |
| **Quién no pide permiso** | el **administrador** (si tuviera que aprobarse a sí mismo nadie podría desatascar nada) y el **conductor** (lo único que puede hacer de esa lista es reportar su propio vehículo averiado) |

**Se intercepta en un solo sitio.** En `index.js`, antes de llamar al manejador, en el punto por el
que pasan todas las rutas. No dentro de cada una: una ruta nueva que se olvidara de pedir permiso
sería una puerta abierta, y el olvido no se vería hasta que alguien lo usara. Para que no haya
olvido, una prueba recorre el registro de rutas y falla si alguna que **escriba** y que
coordinación pueda llamar no está ni en la lista de aprobación ni en la de exenciones razonadas.

**Al aprobar se vuelve a ejecutar la MISMA ruta, con la sesión de quien la pidió.** No hay un
segundo camino que escriba lo mismo de otra manera: las validaciones, el historial de cambios y la
auditoría salen idénticos a los de un cambio directo. Y la firma queda donde corresponde —el
cambio es de la coordinación, la autorización es del administrador, y las dos cosas constan por
separado—. Que se ejecute con **sus** permisos y no con los del administrador es además lo que
impide que una solicitud sirva para colarse: pedir un borrado definitivo se rechaza al pedirlo,
porque al aprobarse fallaría de todos modos.

**Aprobar puede fallar, y es normal.** Entre la petición y el visto bueno el mundo siguió andando:
el día pudo quedarse con viajes registrados, o la programación pudo desaparecer. En ese caso la
solicitud queda `fallida` con el motivo exacto —no aprobada, no pendiente, no perdida— y nadie
cree que se aplicó algo que no se aplicó.

**Se vence sola.** Una solicitud para el 25 que sigue sin respuesta el 26 ya no se puede aplicar.
Pasa a `vencida` al leer la bandeja —no hay tarea programada en el Worker, y es un `UPDATE` que
casi siempre no toca nada—. **No se borra:** queda el rastro de que se pidió y no se contestó, que
es justo lo que hay que poder demostrar. La que se pide HOY vive al menos hoy, porque si naciera
vencida, pedir que se cancele la programación de ayer sería imposible.

**La pantalla no puede mentir.** Tres cosas lo sostienen:

- El día pedido sale **rayado en ámbar** en la matriz y en la vista por día, con la etiqueta
  *esperando aprobación* y quién lo pidió. Sin esto la coordinación programa, no ve nada aparecer
  y vuelve a programar.
- Un día que ya tiene solicitud **no admite otra**. Dos peticiones que se contradicen sobre la
  misma celda le dejan al administrador una decisión imposible, y la segunda falla al aplicarse
  cuando ya nadie está mirando. Quien se equivocó al pedir puede **retirar** lo suyo.
- El aviso lo pone `api()`, en el único sitio por el que pasan todas las peticiones, para que
  ninguna pantalla pueda decir «guardado» por descuido.

**El pincel pasó a enviar el trazo entero.** Antes salía una petición por celda: arrastrar sobre
veinte días eran veinte peticiones, veinte líneas de auditoría y —con esto— veinte solicitudes de
aprobación para **una sola decisión**. Un trazo es un acto, y así se registra, se aprueba y se
deshace: entero, en un solo `POST /api/itinerario/lote`.

> **Lo que esto cuesta.** Si el administrador no mira la bandeja, no hay programación. El número
> rojo en el menú está para eso, y por eso lo vencido queda registrado en vez de desaparecer: la
> demora también deja rastro.

### 5.1.6 La auditoría dice qué pasó, no solo que pasó (D40)

La tabla de auditoría guardaba `valor_despues` desde el principio y la pantalla **nunca lo
mostraba**. Las tres columnas eran *Cuándo*, *Quién* y *Qué*, y *Qué* decía `crear itinerarios`
tanto para una programación hecha a mano como para ochenta hechas de un golpe. Con eso delante no
se podía contestar la única pregunta que importa cuando aparece programación que nadie pidió:
**¿quién, y de cuántas a la vez?**

Hay una cuarta columna, **Detalle**, que traduce el JSON a lenguaje corriente: *«3 creadas de un
golpe · plantilla de Excel»*, *««odómetro mal leído»»*, *«cambió km_final, lugar_llegada»*.

Y la señal que de verdad distingue los dos casos: **una línea sin número de ficha es una operación
en bloque.** Cada ruta que crea o borra de una en una audita con el identificador de lo que tocó;
las que trabajan en bloque auditan una sola fila sin identificador, porque no hay *una* ficha que
nombrar. Esa diferencia ya estaba en los datos y no se veía. Ahora esas filas van resaltadas en
ámbar, con la etiqueta *en bloque*, y la pantalla lo explica arriba en una línea.

### 5.4.14 Reemitir: el mismo radicado con los datos de hoy (D43)

D42 congela las cifras a propósito: el papel que alguien firmó tiene que poder reimprimirse
idéntico. Pero hace falta lo contrario cuando el informe **ya se radicó** —el número está anotado
en el libro, o ya se mandó al contratista— y después se corrige un viaje. Pedir un número nuevo
obligaría a radicar otra vez y a explicar por qué hay dos informes del mismo período.

**Reemitir conserva el radicado y vuelve a calcular.** Lo que no hace es pisar lo anterior:

| | |
|---|---|
| **Versión** | Cada reemisión sube el número. El radicado es `INF-2026-000012`; las versiones son 1, 2, 3 |
| **Lo sustituido se archiva** | La versión que sale se guarda entera en `informe_versiones` y se puede volver a bajar |
| **El papel lo dice** | La versión vigente trae una franja ámbar: «REEMPLAZA a la versión N — si tiene impresa una copia anterior, deséchela — Motivo: …». La sustituida trae una franja roja: «VERSIÓN SUSTITUIDA el … — YA NO ESTÁ VIGENTE» |
| **El motivo es obligatorio** | Mínimo 10 letras, y va impreso. Es lo único que contesta «¿por qué el 000012 dice hoy otra cosa que en noviembre?» |

Un radicado con dos contenidos distintos **y sin forma de distinguirlos** sería peor que no poder
reemitir: dos papeles iguales por fuera y distintos por dentro, circulando a la vez. Por eso la
versión va en el encabezado, en la franja, en el **pie de todas las hojas** (`INF-2026-000012 v2`)
y en el nombre del archivo (`INF-2026-000012_v2_…pdf`), para que dos descargas no se pisen en la
carpeta.

**El período y el alcance NO se pueden cambiar.** Con otro período sería otro informe, y
reutilizarle el radicado sería esconder uno nuevo dentro de uno viejo. Lo que sí cambia: las
cifras —ese es el punto—, los firmantes y las observaciones.

**Las columnas se agregaron con `ALTER TABLE`,** no recreando `informes`: en producción ya hay
informes emitidos y quien despliega no tiene terminal para una migración a mano. Y el archivado
ocurre **antes** de pisar la fila vigente: si fallara en medio, se habría perdido lo que alguien
ya firmó.

### 5.4.13 El cargo de una persona, y en qué se diferencia de la función

La ficha de Personas preguntaba una sola cosa sobre el papel de alguien: si **conduce** y si **va a
bordo**. La columna `cargo` existía en la base desde el principio, con `'CONDUCTOR'` por omisión, y
el formulario nunca la enviaba — así que todo el mundo quedaba registrado como conductor, incluido
el coordinador. Se vio al estrenar el informe firmado (D42): el bloque de firma salía con el
nombre de usuario y nada debajo.

Son dos cosas distintas y ahora se preguntan por separado:

| | |
|---|---|
| **Cargo** | Lo que la persona **es** en la institución. Uno solo. Es lo que sale impreso bajo la raya de firma del informe |
| **Función en la operación** | Lo que la persona **hace en un viaje**: conducir, ir a bordo. Son casillas porque puede ser las dos. Lo usa el sistema: solo a quien conduce se le puede adjudicar un vehículo |

La lista de cargos trae los que pidió la coordinación —**Administrador** y **Coordinador**— más
conductor, tripulante, supervisor y los del equipo básico de salud que viaja en el vehículo. Queda
**abierta con «Otro»**: un hospital tiene más cargos de los que quepan en una lista, y una lista
cerrada estaría incompleta en un mes.

> Un cargo guardado antes que no esté en la lista **no se pierde ni se cambia por otro parecido**:
> se agrega como una opción más y queda escogido. Editarle el teléfono a alguien no puede
> cambiarle el cargo en silencio.

Donde hace falta, la aplicación lo dice: al crear una cuenta de **administrador** se advierte que
sin persona vinculada esa cuenta **no podrá firmar un informe**, y al escoger los firmantes se
resalta en ámbar a quien le falte el cargo o la cédula. Antes de imprimir, no después.

**No hubo que tocar el Worker:** la API ya aceptaba y guardaba `cargo` en las dos rutas.

### 5.4.12 El informe estadístico firmado (D42)

En Viajes ya se podía **Descargar**: el CSV de lo que se ve, con todas las columnas, para revisarlo
en Excel. Eso sirve para trabajar, no para radicar. Lo que hacía falta es un **documento**: con
número, con período, con las cifras de verdad y con quién responde por ellas.

**Se emite, no se descarga.** `POST /api/informes` calcula, numera (`INF-2026-000001`, por el mismo
camino del consecutivo de los viajes, D36) y **guarda las cifras en JSON**. No guarda la receta
para recalcularlas: un papel que alguien firmó tiene que poder reimprimirse idéntico dentro de dos
años, aunque para entonces un viaje se haya anulado o un kilometraje se haya corregido. Si se
recalculara, el PDF que está en la carpeta y el que sale hoy de la aplicación dirían cosas
distintas —y el que lleva la firma sería el que no cuadra—. Hay una prueba que anula un viaje
después de emitir y comprueba que el informe no se movió.

**Las cifras se calculan en el servidor.** Nunca en el navegador. La pantalla de Viajes solo tiene
los viajes que alcanzó a descargar (hay un tope de 20 000) y los días pagables ni siquiera están
ahí: viven en `dias_operacion`. Un informe armado con lo que hay en pantalla diría menos de lo que
hubo, con una firma debajo.

**Y salen del mismo sitio que el Dashboard.** Los agregados se mudaron a `estadistica.js`, que usan
los dos. Dos consultas distintas para el mismo número serían dos verdades, y el día que se
corrigiera una se corregiría en un solo lado: la diferencia aparecería en una auditoría, encima de
un papel firmado. Una prueba compara las dos salidas y falla si difieren.

**Quién firma.** Se escogen al emitir, entre los usuarios con rol **principal**. El nombre, el
cargo y la cédula **se leen de la base por el id**, nunca de lo que mande el navegador: si no,
cualquiera podría emitir un informe firmado a nombre de quien quisiera y con el cargo que se le
ocurriera. Cada firmante puede llevar su rótulo —*Elaboró*, *Revisó*, *Aprobó*— y el PDF trae la
raya para firmar a mano con esos datos impresos debajo.

> Si al firmante le falta el cargo o la cédula en su ficha de Personas, **la ventana lo dice antes
> de emitir**, con la fila resaltada. Un bloque de firma con el nombre de usuario y nada debajo no
> es una firma, y descubrirlo con el PDF ya impreso cuesta una reimpresión y una explicación.

**Qué trae.** Resumen del período (días programados, con desplazamiento, pagables; viajes, km,
horas) · operación por vehículo · operación por conductor · **calidad del registro** · viajes por
municipio · observaciones · firmas · anexo con el detalle viaje por viaje.

La **calidad del registro** va en el documento y no se omite: cuántas salidas y llegadas quedaron
sin GPS y sin fotografía, cuántos viajes sin cerrar, cuántas marcas se tomaron sin señal, cuántos
checklists se completaron y **cuántos viajes se anularon** en el período. Un período con la mitad
de los viajes sin coordenadas no sostiene una liquidación, y el papel tiene que decirlo en vez de
callarlo. Los anulados se cuentan aparte, a propósito: no entran en ninguna cifra de operación y
aun así tienen que constar.

**El PDF.** A4 vertical —esto se archiva, se fotocopia y se radica, y en la carpeta todo lo demás
es vertical—, paginado, con el encabezado de tabla repetido en cada hoja y el pie con el número de
informe en **todas**: una hoja suelta de un informe firmado tiene que poder identificarse sola. El
anexo se corta en 3 000 filas y, cuando se corta, **lo dice en el propio papel** y remite al Excel;
un soporte al que le faltan filas en silencio es peor que no tener anexo.

**Solo el administrador** emite y consulta informes. Es coherente con el resto de la pantalla de
Viajes —corregir y anular también son suyos— y con D41: la coordinación propone, no firma.

### 5.4.11 Las fechas de las pruebas no se escriben a mano

El suite tenía 21 fechas fijas escritas a mano. Varias comprobaciones dan por hecho que su fecha
**no** es la de hoy —los kilómetros del día de hoy, cuál es el primer viaje de la lista—, así que
el suite se rompía solo cuando el calendario alcanzaba una de ellas, y el fallo parecía un defecto
del código recién escrito. Pasó dos veces en tres semanas: con el `2026-10-07` y con el
`2026-10-20`.

Ahora salen de `fx(n)` = hoy + 100 + n días. Lo que importa de esas fechas es su **orden** y que
sean distintas entre sí, no su valor. Una comprobación al arrancar verifica que ninguna caiga en
el día de hoy.

### 5.4.7 Novedades: el mismo período libre (D34)

Novedades nació con una ventana fija de 60 días, por lo mismo que Viajes con 14. Lleva ahora el
**mismo selector** —los dos campos de fecha, los atajos, la memoria del período y el tope de la
consulta salen de las mismas funciones (`barraPeriodo`, `rangoAtajo`, `leerPeriodo`)— más filtros
de tipo y *solo las abiertas*. `GET /api/eventos` acepta `limite` (500 por omisión, 5 000 máximo)
y `GET /api/eventos/rango` dice desde cuándo hay novedades.

Se prueba con `node worker/pruebas/prueba_novedades.mjs`.

### 5.4.9 Dashboard por conductor y por vehículo (D37)

El dashboard comparaba vehículos y no decía nada de **quién** los conducía, y no había forma de
mirar a uno solo. Ahora hace las dos cosas.

**Comparar.** Junto al ranking de vehículos va uno de conductores, con la misma codificación de
color —programados / con desplazamiento / pagables—, porque cuentan lo mismo y con dos leyendas
distintas habría que releerlas al pasar de una a la otra. Debajo, una tabla de detalle con cuatro
grupos de columnas:

| Grupo | Qué mide | Cómo se lee |
|---|---|---|
| **Operación** | días programados, con desplazamiento, viajes, horas, km | Quién está rodando más |
| **Calidad del registro** | marcas sin GPS, marcas sin señal, viajes abiertos | **No** mide al conductor como trabajador: mide cómo usa la aplicación. Sirve para saber a quién reforzarle la capacitación |
| **Novedades** | cuántas reportó | **Actividad, no problema.** Quien más reporta suele ser el que mejor reporta |
| **Checklist** | diligenciados y completos | Cumplimiento del procedimiento previo a la salida |

Las dos advertencias de lectura van **escritas en la propia pantalla**, no solo aquí: un número
sin su advertencia al lado se usa mal.

**Enfocar.** Dos selectores arriba. Al escoger a alguien, *todo* el tablero pasa a hablar de él:
los contadores grandes, las gráficas, los destinos, las novedades y los vencimientos. El recorte
lo hace el **servidor**, no la pantalla — si los contadores de arriba siguieran siendo los de la
flota con una tabla recortada debajo, el número grande mentiría. Los vehículos siguen listados al
enfocar un conductor (para ver cuáles condujo, los demás en cero) y al revés.

**Días contados una sola vez.** Lo básico de las dos tablas sale de `dias_operacion`, no de
`trayectos`: si cada tabla contara por su lado habría dos verdades sobre el mismo período. La
suite comprueba que las dos sumen lo mismo.

**Un hueco conocido:** un checklist sin trayecto asociado no se puede atribuir a un conductor y no
entra en esa columna; sí sigue contando en la tabla de vehículos.

**La paleta.** El azul pálido de «Programados» (`#c3d2e6`) no pasaba el validador: fuera de la
banda de luminosidad, por debajo del mínimo de croma —se leía como gris— y 1,5:1 de contraste
contra el fondo. Se cambió por `#4e96db`, que pasa las seis comprobaciones, incluida la separación
para daltonismo. No se duplicó el defecto en la gráfica nueva: se corrigió en las dos.

Se prueba con `node worker/pruebas/prueba_dashboard.mjs`.

### 5.5 Checklist de distintivos y elementos (D4)

Antes de salir y al regresar, sobre el trayecto concreto. Dos bloques:

**Bloque A — Distintivos del vehículo (5 posiciones)**

| # | Posición | Estados |
|---|----------|---------|
| 1 | Lateral izquierdo | bueno · deteriorado · ausente · obstruido |
| 2 | Lateral derecho | bueno · deteriorado · ausente · obstruido |
| 3 | Frontal | bueno · deteriorado · ausente · obstruido |
| 4 | Trasero | bueno · deteriorado · ausente · obstruido |
| 5 | Techo | bueno · deteriorado · ausente · obstruido |

El estado **obstruido** es deliberado: un distintivo tapado por barro, equipaje o una lona no
protege, y en términos de DIH equivale a no tenerlo. Cada posición admite foto de evidencia.

**Bloque B — Elementos adicionales (4)**

| # | Elemento | Estados | Cantidad |
|---|----------|---------|----------|
| 6 | Bandera | presente · deteriorado · ausente | 1 por vehículo |
| 7 | Chaleco | presente · deteriorado · ausente | según n° de tripulantes |
| 8 | Carnet | presente · ausente · vencido | 1 por tripulante |
| 9 | Carta de presentación | presente · ausente · vencida | 1 por trayecto |

El parámetro `checklist_bloquea_salida` decide si un faltante **bloquea** la salida o solo
**advierte** y queda registrado (pendiente de definir, ver P8). Si bloquea, la excepción la
autoriza el rol principal o coordinación con justificación escrita, que queda en auditoría.

El checklist de regreso permite comparar antes y después y detectar qué distintivo se perdió o se
dañó en ruta. Tres faltantes de la misma posición en un mes escalan como novedad de mantenimiento.

### 5.6 Planilla de tiempos imprimible y firmable (D8)

Como no existe un formato oficial, la aplicación lo define. Se genera con jsPDF, en tamaño carta y
pensado para imprimirse:

```
┌──────────────────────────────────────────────────────────────────────┐
│  ESE HOSPITAL REGIONAL NOROCCIDENTAL                    PLT-2026-045 │
│  PLANILLA DE TIEMPOS DE OPERACIÓN — MISIÓN MÉDICA                    │
│  Vehículo: ____  Placa: ____  Propiedad: ____  Conductor: __________ │
│  Período: del __ al __ de ____________ de ____                       │
├────┬──────────┬───────────┬────────┬───────────┬────────┬────────────┤
│ Día│ Municipio│ Destino   │ Salida │ Llegada   │ Km     │ Observación│
├────┼──────────┼───────────┼────────┼───────────┼────────┼────────────┤
│ 10 │ ÁBREGO   │CAPITANLARGO│ 06:12 │ 08:40     │  47    │            │
│ …  │          │           │        │           │        │            │
├────┴──────────┴───────────┴────────┴───────────┴────────┴────────────┤
│  TOTAL DÍAS OPERADOS: ____    TOTAL KM: ____                         │
├──────────────────────────────────────────────────────────────────────┤
│  _____________________        _____________________                  │
│  Firma del conductor          Firma del coordinador                  │
│  C.C.                         Cargo                                  │
├──────────────────────────────────────────────────────────────────────┤
│  Verificación: [QR]  ·  Generada el __/__/____ por ________          │
└──────────────────────────────────────────────────────────────────────┘
```

Dos variantes del mismo documento:

1. **Prellenada** con los datos que el sistema ya tiene, para imprimir, firmar y archivar.
2. **En blanco**, con las filas vacías, para los días en que no hubo forma de registrar en el
   celular y hay que llenarla a mano.

Flujo: `generada → impresa → cargada → en revisión → validada / rechazada`. Al cargar el escaneo
firmado, el sistema **compara los días contados por la app contra los días declarados en el papel**
y marca la discrepancia. El QR del pie abre la verificación pública de esa planilla.

### 5.7 Contador de días y liquidación (D7)

Un registro por vehículo y día en `dias_operacion`, con seis estados: `operativo`, `disponible`,
`jornada_especial`, `mantenimiento`, `fuera_servicio`, `no_programado`. El día se marca
**ejecutado** si hubo al menos un trayecto cerrado, y **programado** si había itinerario.

De ahí sale la tabla que interesa para el pago:

| Métrica | Origen |
|---------|--------|
| Días programados | Itinerario |
| Días ejecutados | Trayectos cerrados |
| Días pagables | **Un día `DISPONIBLE` en base se paga igual que uno con desplazamiento** (D11) |
| Valor día | `vehiculos.valor_dia` |
| Total | Días pagables × valor día |

Que el día disponible se pague igual tiene una consecuencia de diseño que conviene tener
presente: el itinerario, no el GPS, es lo que determina si un día cuenta. Un vehículo en base
sin marcar salida igual genera día pagable siempre que estuviera programado como `disponible`.
Por eso el dashboard separa **días pagables** de **días con desplazamiento efectivo**: son dos
números distintos y ambos importan, uno para pagar y otro para saber quién está trabajando más.

Los ajustes manuales quedan marcados (`ajuste_manual`, `motivo_ajuste`, `ajustado_por`): un día
pagado sin respaldo de ejecución tiene que ser una decisión visible y firmada, no un número
editado en silencio. La liquidación mensual se cierra por vehículo y se cruza con la planilla
firmada del período.

### 5.8 Eventos y novedades
El conductor reporta desde el celular: varada, accidente, retén, bloqueo de vía, derrumbe, orden
público, negación de paso, retraso, cancelación, tanqueo o novedad de distintivo. Con gravedad,
ubicación con GPS, descripción, acciones y adjunto. Los de gravedad alta o crítica notifican de
inmediato al rol principal y a coordinación.

### 5.9 Mantenimiento, combustible y costos
Plan preventivo por kilometraje con alerta anticipada; órdenes correctivas cuyos días fuera de
servicio alimentan la disponibilidad y descuentan días pagables; tanqueos con **rendimiento
km/galón por vehículo** para detectar desviaciones; costo por trayecto, por kilómetro y por
municipio.

### 5.10 Dashboard interactivo

Tarjetas: trayectos del período, días operados, kilómetros, % de cumplimiento del itinerario,
% de checklists completos, % de planillas validadas, costo por kilómetro.

Gráficas (Chart.js, ya disponible offline en el repositorio):

- **Ranking de vehículos** por días operados, trayectos y kilómetros → responde directamente a
  *qué vehículos están trabajando más que otros*.
- **Programado vs ejecutado** por vehículo: la brecha entre lo que coordinación planeó y lo que
  el GPS confirma. Es el gráfico más importante de la herramienta.
- Serie de tiempo de trayectos por día y por semana.
- Distribución por municipio, por destino y por tipo de jornada.
- Mapa de calor vehículo × día, réplica visual del Excel actual pero calculada.
- Duración promedio de trayecto por destino, para detectar rutas que se están subestimando.
- Pareto de eventos por tipo.
- Embudo de estados de las planillas.
- Cumplimiento del checklist por vehículo, separando los 5 distintivos de los 4 elementos.
- Semáforo consolidado de vencimientos de vehículos y personas.
- Mapa de puntos de salida y llegada con Leaflet + OpenStreetMap (gratuito), aprovechando el GPS.

Filtros cruzados por fecha, municipio, vehículo, conductor y tipo de jornada; comparador lado a
lado de dos o más vehículos; exportación a Excel y PDF; informe mensual automático.

### 5.11 Portal del conductor
Vista móvil reducida: su itinerario de hoy y de la semana, los dos botones de marcación, el
checklist, el botón de novedad y sus planillas. Nada más — sin menús de administración.

### 5.12 Roles y permisos (D9)

| Acción | Principal | Coordinación | Conductor |
|--------|:---------:|:------------:|:---------:|
| Ver toda la información | ✅ | ✅ | Solo lo suyo |
| Descargar / exportar todo | ✅ | ✅ | No |
| Ver y descargar el dashboard | ✅ | ✅ | No |
| Modificar el itinerario | ✅ | ✅ *(con registro)* | No |
| Crear, editar y desactivar usuarios | ✅ **exclusivo** | No | No |
| Modificar parámetros del sistema | ✅ **exclusivo** | No | No |
| Crear y editar vehículos y personas | ✅ | No | No |
| Validar planillas y soportes | ✅ | ✅ | No |
| Ajustar manualmente días pagables | ✅ | No | No |
| Cerrar liquidaciones | ✅ | No | No |
| Registrar salida y llegada con GPS | ✅ | ✅ *(a nombre de)* | ✅ |
| Reportar novedades | ✅ | ✅ | ✅ |
| Diligenciar el checklist | ✅ | ✅ | ✅ |
| Corregir una marca ya registrada | ✅ | ✅ *(con registro)* | No |
| Ver la auditoría | ✅ | Solo la del itinerario | No |

Tres precisiones de diseño:

1. **El rol principal es el único que crea usuarios.** No hay autorregistro ni recuperación de
   contraseña por correo que pueda crear cuentas: el principal las crea y entrega una clave
   temporal que el usuario cambia al primer ingreso (`debe_cambiar_clave`).
2. **Coordinación puede modificar el itinerario pero no borrar el rastro.** Cada cambio escribe en
   `itinerario_cambios` y ese historial es de solo lectura para todos, incluido el principal.
3. **El conductor no puede corregir su propia marca.** Puede reportar el error como novedad, y la
   corrección la hace coordinación quedando registrada. Si pudiera editarla, el soporte de pago
   no probaría nada.

Sesiones con token opaco en `sesiones`, expiración configurable y registro de último acceso.

---

## 6. Complementos sugeridos

1. **Ficha pública por QR**: al escanear el QR del parabrisas, cualquier autoridad en un retén ve
   una página con el vehículo, su habilitación y el estado de sus distintivos. Es un argumento de
   protección en terreno, no solo un registro administrativo.
2. **Modo retén**: botón que registra evento, hora y ubicación, y notifica al instante.
3. **Cierre de mes asistido**: lista de lo que falta (planillas, firmas, kilometrajes) antes de
   reportar.
4. **Alerta de itinerario incumplido**: si un vehículo lleva N días programados sin marcar salida,
   avisa a coordinación en vez de descubrirlo al liquidar.
5. **Verificación de coherencia GPS**: si la llegada se marca a más de X km del destino
   programado, se señala para revisión. No acusa a nadie, solo lo pone a la vista.
6. **Exportación del consolidado de días** en el formato que exija el área financiera.

---

## 7. Marco normativo

- **Resolución 4481 de 2012** — Misión Médica, uso del emblema y distintivos.
- **Resolución 3100 de 2019** — habilitación de servicios, transporte asistencial TAB/TAM.
- **Ley 1581 de 2012** y **Decreto 1377 de 2013** — datos personales. Aplica a tres conjuntos:
  los datos de los conductores (§4.3), la **geolocalización**, que es dato personal y exige
  informar al trabajador para qué se usa y por cuánto tiempo se conserva, y cualquier dato de
  paciente, que la aplicación **no almacena**.
- **Ley 594 de 2000** — gestión documental y retención de soportes.

> Recomendación: incluir en la primera pantalla del conductor un aviso breve de tratamiento de
> datos explicando que la ubicación se registra solo al marcar salida y llegada, nunca de forma
> continua. Técnicamente la app no rastrea en segundo plano, y conviene que eso sea explícito.

---

## 8. Fases de implementación

| Fase | Alcance | Resultado |
|------|---------|-----------|
| **0** | Cuenta Cloudflare, `schema.sql` en D1, Worker con CORS, sesiones, tres roles y auditoría | Backend vivo |
| **1** | Catálogos, vehículos, personas, importación del Excel, usuarios | Inventario cargado |
| **2** | **Itinerario** con historial de cambios, importar/exportar Excel | El Excel queda reemplazado |
| **3** | **Marcación en vivo con GPS**, PWA offline, checklist de 9 ítems, novedades | Operación en terreno |
| **4** | Contador de días, planilla imprimible, carga y validación del soporte firmado | Trazabilidad para pago |
| **5** | Dashboard interactivo, programado vs ejecutado, exportaciones | Toma de decisiones |
| **6** | Liquidación mensual, mantenimiento, combustible, QR público, notificaciones | Ciclo completo |

Las fases 2 y 3 son las que dan valor visible de inmediato: la 2 le quita a coordinación el Excel
compartido, y la 3 es la que ninguna hoja de cálculo puede hacer.

---

## 9. Riesgos

| Riesgo | Mitigación |
|--------|------------|
| Conectividad intermitente en zona rural | PWA con cola offline desde la fase 3, no al final |
| Conductores con baja alfabetización digital | Dos botones grandes, checklist de toques, sin texto libre obligatorio |
| GPS impreciso en zona montañosa | Se guarda la precisión y se marca la lectura dudosa en vez de darla por buena |
| Marcas de tiempo manipulables | Hora del servidor, campo `origen`, y el conductor no puede corregir su marca |
| Resistencia al registro por percepción de vigilancia | Aviso explícito: la ubicación se toma solo en los dos momentos, nunca en continuo |
| Datos personales en zona de conflicto | Fuera del repositorio, cargados en la app, acceso por rol (§4.3) |
| Que el Excel siga usándose en paralelo | Importar y exportar en la fase 2, para que la migración no sea a ciegas |
| Límites de capa gratuita | 13 vehículos generan del orden de cientos de peticiones diarias frente a un tope de ~100.000 |

---

## 10. Datos ya extraídos del archivo de conductores

De `CONDUCTORES_EBS.xlsx` (programación del 10 al 22 de septiembre):

- **13 conductores**, cada uno con **una placa asignada** — relación 1 a 1 conductor ↔ vehículo.
- **4 municipios base**: Ábrego (4), El Carmen (3), Convención (3), San Pablo (3).
- **17 destinos distintos**, ya cargados en `seed_catalogos.sql`.
- **6 tipos de jornada** deducidos de los textos de las celdas (§5.1).
- **5 de 13 conductores sin cédula ni teléfono** registrados.
- Celdas vacías = días sin programación, que es justamente lo que el contador debe distinguir de
  un día programado y no ejecutado.

Inconsistencias detectadas y ya resueltas:

| Hallazgo | Resolución |
|----------|-----------|
| `SAN PABLO` figura como municipio, pero es corregimiento de Teorama | Se usa con su nombre propio, con pertenencia trazada a Teorama (D14) |
| El municipio de la fila es la base del conductor, no el del destino | El municipio del destino se registra al adjudicar (D12) |
| `LA SIERRA` la atienden conductores de tres municipios distintos | Es un solo lugar; el municipio base no restringe (D13) |
| `CAMPOR ALEGRE` parece error de digitación | Normalizado a `CAMPO ALEGRE`, editable desde administración |

---

## 11. Preguntas abiertas

### Sobre el territorio
1. **¿San Pablo se maneja como municipio propio o como corregimiento de Teorama?** El módulo de
   Misión Médica usa Ábrego, Convención, El Carmen y Teorama; el archivo de conductores usa
   Ábrego, Convención, El Carmen y San Pablo.
2. ¿A qué municipio pertenece cada uno de los 17 destinos? Es necesario para agrupar el dashboard
   por municipio.
3. ¿`LA SIERRA` es un solo lugar compartido o son veredas homónimas en municipios distintos?
4. ¿`CAMPOR ALEGRE` es `CAMPO ALEGRE`?

### Sobre el pago y la planilla
5. ¿La tarifa por día es la misma para todos los vehículos o varía por contrato o municipio?
6. **¿Un día `DISPONIBLE` en base se paga igual que un día con desplazamiento?** Es la regla que
   más afecta la liquidación.
7. ¿La planilla se firma por período mensual, quincenal o semanal?
8. ¿Quién firma además del conductor: coordinación, el supervisor del contrato, ambos?
9. ¿Qué diferencia entre días contados por la app y días del soporte firmado es aceptable?
10. ¿La liquidación debe salir en algún formato específico que exija el área financiera?

### Sobre la operación
11. ¿Se bloquea la salida cuando falta un distintivo, o solo se advierte y se registra?
12. ¿El checklist se hace por cada trayecto, una vez al día, o solo en la primera salida?
13. ¿Se registra kilometraje hoy? ¿Los odómetros son confiables?
14. ¿Hay control de combustible, con vale, tarjeta o factura?
15. ¿Existe plan de mantenimiento preventivo, por kilómetros o por tiempo?
16. ¿Hay GPS instalado en los vehículos? Si lo hay, ¿de qué proveedor y expone alguna API?
17. ¿Los vehículos son ambulancias, camionetas o mixtos? El archivo solo trae placas.

### Sobre los usuarios
18. ¿Los 13 conductores tienen teléfono inteligente con datos? ¿Qué operador y qué cobertura?
19. ¿Cuántas personas habría en el rol de coordinación?
20. ¿Se completan las 5 cédulas y teléfonos faltantes antes de la carga inicial?
21. ¿A qué correos deben llegar las alertas y con qué frecuencia?
22. ¿Hay fecha límite o compromiso institucional asociado a esta herramienta?

---

*Documento de planeación — PascalIA para la ESE Hospital Regional Noroccidental · Coordinación de Salud Pública*
