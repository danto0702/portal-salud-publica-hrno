/**
 * Prueba de extremo a extremo de la API de Flota HRNO.
 * Ejecuta el Worker real contra una base SQLite en memoria y recorre el flujo
 * completo: instalar, ingresar, crear usuarios de los tres roles, adjudicar un
 * desplazamiento, marcar salida y llegada, checklist y dashboard.
 *
 *   node pruebas/prueba_api.mjs
 */
import fs from 'node:fs';
import { crearD1 } from './d1_local.js';
import worker from '../src/index.js';

const db = crearD1();
const esquema = fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8');
const semilla = fs.readFileSync(new URL('../seed_catalogos.sql', import.meta.url), 'utf8');

// A PROPÓSITO se siembra la base SIN la tabla fuera_servicio, para ejercitar la
// misma situación en que está la base de producción: se creó antes de que esa
// tabla existiera, y quien despliega no tiene terminal para ejecutar un CREATE
// TABLE — pega el Worker en el editor web de Cloudflare y ya. El Worker la crea
// solo en el primer uso (asegurarEsquema en src/lib.js). Si eso se rompiera,
// toda la sección de días fuera de servicio fallaría aquí antes que en Ocaña.
const esquemaViejo = esquema
  .replace(/CREATE TABLE fuera_servicio[\s\S]*?\n\);\n/, '')
  .replace(/CREATE INDEX idx_fs_[^;]*;\n/g, '');
if (esquemaViejo === esquema) throw new Error('no se pudo quitar fuera_servicio del esquema');
db.exec(esquemaViejo);
db.exec(semilla);

const existeTabla = n => !!db.prepare(
  "SELECT name FROM sqlite_master WHERE type='table' AND name = ?").bind(n).first();

const env = {
  DB: db,
  ORIGENES_PERMITIDOS: 'https://danto0702.github.io',
  HORAS_SESION: '12',
  CLAVE_ADMIN_INICIAL: 'InstalacionHRNO2026',
};

let fallos = 0, pruebas = 0;

async function api(metodo, ruta, cuerpo, token) {
  const cabeceras = { 'Content-Type': 'application/json', Origin: 'https://danto0702.github.io' };
  if (token) cabeceras.Authorization = `Bearer ${token}`;
  const req = new Request('https://flota.test' + ruta, {
    method: metodo, headers: cabeceras,
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  });
  const res = await worker.fetch(req, env);
  return { estado: res.status, datos: await res.json() };
}

function verificar(nombre, condicion, detalle) {
  pruebas++;
  if (condicion) { console.log(`  ✓ ${nombre}`); }
  else { fallos++; console.log(`  ✗ ${nombre}`, detalle !== undefined ? JSON.stringify(detalle) : ''); }
}

// El Worker calcula el día operativo en hora de Colombia (UTC-5), no en la del
// equipo que corre la prueba. Si aquí se usara la hora local, entre las 7 de la
// tarde y la medianoche de Colombia la prueba pediría el día siguiente y no
// encontraría nada. Misma cuenta que hoyISO() en src/lib.js.
const hoy = new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10);

/**
 * Fechas de los datos de prueba: SIEMPRE lejos de hoy.
 *
 * Varias comprobaciones dan por hecho que su fecha NO es la de hoy —los
 * kilómetros del día de hoy, por ejemplo, o cuál es el primer viaje de la
 * lista—. Con fechas fijas escritas a mano, el suite se rompía solo cuando el
 * calendario las alcanzaba, y el fallo parecía un defecto del código recién
 * escrito. Ya pasó dos veces: con el 2026-10-07 y con el 2026-10-20.
 *
 * `fx(n)` devuelve hoy + 100 + n días. Lo que importa de estas fechas es su
 * orden y que sean distintas entre sí, no su valor.
 */
const fx = (n) => new Date(Date.parse(hoy + 'T12:00:00Z') + (100 + n) * 86400000)
  .toISOString().slice(0, 10);
// JPEG de 1x1: suficiente para ejercitar la ruta de fotografías
const FOTO = { mime: 'image/jpeg', datos: '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==' };

console.log('\n── Salud e instalación ───────────────────────────────────────');
verificar('ninguna fecha de prueba cae en el día de hoy',
  !Array.from({ length: 60 }, (_, i) => fx(i)).includes(hoy), hoy);
verificar('la base arranca SIN fuera_servicio, como la de producción',
  !existeTabla('fuera_servicio'));
let r = await api('GET', '/api/fuera-servicio');
verificar('una base vieja no revienta al preguntar por los días parados',
  r.estado === 401, r.estado);          // 401: sin sesión, pero llegó a la ruta

r = await api('GET', '/api/salud');
verificar('la sonda de salud responde', r.estado === 200 && r.datos.ok, r.datos);
verificar('hay rutas registradas', r.datos.rutas > 30, r.datos.rutas);

r = await api('POST', '/api/instalar', { clave_instalacion: 'equivocada' });
verificar('instalar rechaza la clave incorrecta', r.estado === 403, r.datos);

r = await api('POST', '/api/instalar', {
  clave_instalacion: 'InstalacionHRNO2026', usuario: 'danilo', clave: 'ClaveInicial2026',
});
verificar('instala el primer usuario principal', r.estado === 200 && r.datos.ok, r.datos);

r = await api('POST', '/api/instalar', { clave_instalacion: 'InstalacionHRNO2026' });
verificar('instalar queda cerrado para siempre', r.estado === 409, r.datos);

console.log('\n── Autenticación ─────────────────────────────────────────────');
r = await api('POST', '/api/auth/login', { usuario: 'danilo', clave: 'incorrecta' });
verificar('rechaza clave incorrecta', r.estado === 401, r.datos);

r = await api('POST', '/api/auth/login', { usuario: 'fantasma', clave: 'loquesea' });
verificar('no revela si el usuario existe', r.estado === 401, r.datos);
verificar('usuario desconocido no provoca un 500', r.estado !== 500, r.datos);

// El señuelo contra el que se compara cuando el usuario no existe se escribió
// una vez con 120000 iteraciones. El runtime de Cloudflare no admite más de
// 100000 y devolvía «Error interno del servidor» en la pantalla de ingreso a
// cualquiera que se equivocara de usuario; en Node no hay tope, así que la
// prueba de arriba pasaba igual. Esta revisa el número en el propio código.
{
  const fuentes = ['../src/rutas_admin.js', '../src/lib.js', '../src/index.js'];
  let maximo = 0;
  for (const f of fuentes) {
    const txt = fs.readFileSync(new URL(f, import.meta.url), 'utf8');
    for (const m of txt.matchAll(/pbkdf2\$(\d+)\$/g)) maximo = Math.max(maximo, Number(m[1]));
  }
  verificar('ningún hash escrito en el código pasa de 100000 iteraciones',
    maximo > 0 && maximo <= 100000, { maximo });
}

r = await api('POST', '/api/auth/login', { usuario: ' Danilo ', clave: 'ClaveInicial2026' });
verificar('el usuario no distingue mayúsculas ni espacios sobrantes',
  r.estado === 200 && !!r.datos.token, r.datos);

r = await api('POST', '/api/auth/login', { usuario: 'danilo', clave: 'ClaveInicial2026' });
verificar('ingresa el usuario principal', r.estado === 200 && !!r.datos.token, r.datos);
verificar('exige cambio de clave inicial', r.datos.usuario.debe_cambiar_clave === true);
const tokenPrincipal = r.datos.token;

r = await api('GET', '/api/vehiculos');
verificar('sin token la API responde 401', r.estado === 401, r.datos);

console.log('\n── Usuarios y roles ──────────────────────────────────────────');
r = await api('POST', '/api/personas', {
  nombres: 'JEISON OMAR', apellidos: 'NAVARRO', numero_doc: '1091665252',
  telefono: '3206167920', municipio_id: 1, es_conductor: true,
}, tokenPrincipal);
verificar('crea una persona conductora', r.estado === 200 && r.datos.id, r.datos);
const personaConductor = r.datos.id;

r = await api('POST', '/api/usuarios', {
  usuario: 'coordina', clave: 'Coordinacion2026', rol: 'coordinacion',
}, tokenPrincipal);
verificar('el principal crea un usuario de coordinación', r.estado === 200, r.datos);
const idCoord = r.datos.id;

r = await api('POST', '/api/usuarios', {
  usuario: 'jnavarro', clave: 'Conductor2026', rol: 'conductor', persona_id: personaConductor,
}, tokenPrincipal);
verificar('el principal crea un usuario conductor', r.estado === 200, r.datos);

r = await api('POST', '/api/usuarios', { usuario: 'x', clave: 'Clave123456', rol: 'inventado' },
              tokenPrincipal);
verificar('rechaza un rol inexistente', r.estado === 400, r.datos);

const tCoord = (await api('POST', '/api/auth/login',
  { usuario: 'coordina', clave: 'Coordinacion2026' })).datos.token;
const tCond = (await api('POST', '/api/auth/login',
  { usuario: 'jnavarro', clave: 'Conductor2026' })).datos.token;
verificar('ingresan coordinación y conductor', !!tCoord && !!tCond);

/**
 * Pide algo como coordinación y lo aprueba en el acto (D41).
 *
 * Desde D41 lo que pide coordinación NO se aplica: queda esperando al
 * administrador y la respuesta es 202. Las verificaciones de aquí abajo
 * comprueban QUÉ hace la operación, no quién la autoriza, así que se aprueba
 * sin más y vuelven a ver el mismo resultado de siempre. El camino de la
 * aprobación —que se intercepte, que no se aplique, que venza, que se
 * rechace— tiene su propia sección al final.
 */
async function coord(metodo, ruta, cuerpo) {
  const r = await api(metodo, ruta, cuerpo, tCoord);
  if (r.estado !== 202 || !r.datos.pendiente) return r;          // 400, 403, 404…
  const a = await api('POST', `/api/solicitudes/${r.datos.solicitud}/aprobar`,
                      {}, tokenPrincipal);
  if (a.estado !== 200) return a;
  return { estado: 200, datos: a.datos.resultado === undefined ? { ok: true }
                                                               : a.datos.resultado };
}

r = await api('POST', '/api/usuarios', { usuario: 'colado', clave: 'Clave123456', rol: 'principal' },
              tCoord);
verificar('coordinación NO puede crear usuarios', r.estado === 403, r.datos);

r = await api('POST', '/api/usuarios', { usuario: 'colado2', clave: 'Clave123456', rol: 'principal' },
              tCond);
verificar('el conductor NO puede crear usuarios', r.estado === 403, r.datos);

r = await api('GET', '/api/auditoria', null, tCoord);
verificar('coordinación NO ve la auditoría completa', r.estado === 403, r.datos);

console.log('\n── Vínculo conductor ↔ persona ───────────────────────────────');
// Este era el fallo real: una cuenta de conductor sin persona entra pero no ve
// nada, porque el itinerario se busca por persona y no por usuario.
r = await api('POST', '/api/usuarios',
  { usuario: 'suelto', clave: 'Conductor2026', rol: 'conductor' }, tokenPrincipal);
verificar('no deja crear un conductor sin persona vinculada', r.estado === 400, r.datos);
verificar('y explica por qué', /itinerario/i.test(r.datos.error || ''), r.datos.error);

r = await api('POST', '/api/usuarios',
  { usuario: 'coord2', clave: 'Coordina2026', rol: 'coordinacion' }, tokenPrincipal);
verificar('coordinación sí puede ir sin persona', r.estado === 200, r.datos);

r = await api('PUT', `/api/usuarios/${r.datos.id}`, { rol: 'conductor' }, tokenPrincipal);
verificar('tampoco deja convertirla en conductor sin persona', r.estado === 400, r.datos);

r = await api('GET', '/api/usuarios', null, tokenPrincipal);
verificar('el listado marca las cuentas sin vínculo',
  r.datos.every(u => u.sin_persona === 0 || u.rol === 'conductor'), r.datos.length);

// Una cuenta sin persona debe decir por qué, no mostrar un día vacío
const tSinP = (await api('POST', '/api/auth/login',
  { usuario: 'coord2', clave: 'Coordina2026' })).datos.token;
r = await api('GET', '/api/mi-dia', null, tSinP);
verificar('mi-día avisa que la cuenta no está vinculada',
  r.estado === 200 && r.datos.sin_persona === true, r.datos);

console.log('\n── Parámetros visibles para el conductor ─────────────────────');
r = await api('GET', '/api/parametros', null, tCond);
verificar('el conductor puede leer los parámetros', r.estado === 200 && r.datos.length > 0,
  r.datos.length);
verificar('incluye la configuración de la app de fotos',
  r.datos.some(p => p.clave === 'app_foto_activa'), r.datos.map(p => p.clave).slice(0, 8));
verificar('pero no los correos de alertas',
  !r.datos.some(p => p.clave === 'correo_alertas'), r.datos.map(p => p.clave));

r = await api('PUT', '/api/parametros/app_foto_nombre', { valor: 'OtraApp' }, tCond);
verificar('y no puede modificarlos', r.estado === 403, r.datos);

console.log('\n── Sello de cambios ──────────────────────────────────────────');
r = await api('GET', '/api/sello', null, tCoord);
verificar('devuelve un sello', r.estado === 200 && !!r.datos.sello, r.datos);
const selloAntes = r.datos.sello;

r = await api('GET', '/api/sello', null, tCoord);
verificar('sin cambios, el sello es el mismo', r.datos.sello === selloAntes, r.datos.sello);

await api('POST', '/api/personas', { nombres: 'PARA SELLO' }, tokenPrincipal);
r = await api('GET', '/api/sello', null, tCoord);
verificar('tras un cambio, el sello cambia', r.datos.sello !== selloAntes,
  { antes: selloAntes, despues: r.datos.sello });

r = await api('GET', '/api/sello', null, tCond);
verificar('el conductor también puede consultarlo', r.estado === 200, r.datos);

console.log('\n── Vehículos ─────────────────────────────────────────────────');
r = await api('POST', '/api/vehiculos', {
  placa: 'GEU-665', tipo: 'camioneta', municipio_base_id: 1,
  propiedad: 'contratista', contratista: 'TRANSPORTES DEL CATATUMBO',
  valor_dia: 180000,
}, tokenPrincipal);
verificar('el principal crea un vehículo', r.estado === 200 && r.datos.id, r.datos);
const vehiculo = r.datos.id;

r = await api('POST', '/api/vehiculos', { placa: 'GEU-665' }, tokenPrincipal);
verificar('rechaza placa duplicada', r.estado === 409, r.datos);

r = await api('POST', '/api/vehiculos', { placa: 'ZZZ-999' }, tCoord);
verificar('coordinación NO crea vehículos', r.estado === 403, r.datos);

console.log('\n── Conductor predeterminado ──────────────────────────────────');
r = await api('GET', '/api/vehiculos', null, tokenPrincipal);
verificar('un vehículo nuevo no trae conductor asignado',
  r.datos[0] && r.datos[0].conductor_id == null, r.datos[0] && r.datos[0].conductor_id);

r = await api('PUT', `/api/vehiculos/${vehiculo}`, { conductor_id: personaConductor }, tokenPrincipal);
verificar('el principal asigna el conductor predeterminado', r.estado === 200, r.datos);

r = await api('GET', '/api/vehiculos', null, tokenPrincipal);
verificar('el vehículo devuelve su conductor', r.datos[0].conductor_id === personaConductor, r.datos[0]);
verificar('y también su nombre para mostrarlo',
  (r.datos[0].conductor_actual || '').includes('JEISON'), r.datos[0].conductor_actual);

// Reasignar a otra persona debe cerrar la anterior, no borrarla
r = await api('POST', '/api/personas', { nombres: 'RELEVO', es_conductor: true }, tokenPrincipal);
const relevo = r.datos.id;
await api('PUT', `/api/vehiculos/${vehiculo}`, { conductor_id: relevo }, tokenPrincipal);
r = await api('GET', '/api/vehiculos', null, tokenPrincipal);
verificar('al reasignar, queda el conductor nuevo', r.datos[0].conductor_id === relevo, r.datos[0]);

r = await api('GET', '/api/auditoria', null, tokenPrincipal);
verificar('el cambio de conductor queda en auditoría',
  r.datos.some(a => a.entidad === 'asignaciones'), r.datos.slice(0, 3));

// Dejar sin conductor
await api('PUT', `/api/vehiculos/${vehiculo}`, { conductor_id: null }, tokenPrincipal);
r = await api('GET', '/api/vehiculos', null, tokenPrincipal);
verificar('se puede dejar el vehículo sin conductor', r.datos[0].conductor_id == null, r.datos[0]);

// Restaurar para las pruebas siguientes
await api('PUT', `/api/vehiculos/${vehiculo}`, { conductor_id: personaConductor }, tokenPrincipal);

r = await api('PUT', `/api/vehiculos/${vehiculo}`, { conductor_id: relevo }, tCoord);
verificar('coordinación NO cambia el conductor del vehículo', r.estado === 403, r.datos);

r = await api('POST', '/api/vehiculos',
  { placa: 'ABC-123', conductor_id: personaConductor }, tokenPrincipal);
const veh2 = r.datos.id;
r = await api('GET', '/api/vehiculos', null, tokenPrincipal);
verificar('también se puede asignar al crear el vehículo',
  r.datos.find(v => v.id === veh2)?.conductor_id === personaConductor,
  r.datos.find(v => v.id === veh2));

console.log('\n── Itinerario y destinos vivos ───────────────────────────────');
r = await coord('POST', '/api/itinerario', {
  fecha: hoy, vehiculo_id: vehiculo, conductor_id: personaConductor,
  municipio_id: 1, destino_nombre: 'hoyo pilón', tipo_jornada: 'ebs',
});
verificar('coordinación adjudica un desplazamiento', r.estado === 200 && r.datos.id, r.datos);
const itinerario = r.datos.id;
verificar('reutiliza el destino ya existente del catálogo', r.datos.destino_id === 8, r.datos);

r = await coord('POST', '/api/itinerario', {
  fecha: hoy, vehiculo_id: vehiculo, municipio_id: 1, destino_nombre: 'OTRA VEREDA',
});
verificar('detecta choque: dos programaciones el mismo día', r.estado === 400, r.datos);

r = await coord('POST', '/api/itinerario', {
  fecha: fx(38), vehiculo_id: vehiculo, municipio_id: 3,
  destino_nombre: 'VEREDA NUEVA SIN CATÁLOGO',
});
verificar('crea un destino nuevo sobre la marcha', r.estado === 200 && r.datos.destino_id > 17, r.datos);

r = await coord('PUT', `/api/itinerario/${itinerario}`, {
  tipo_jornada: 'vacunacion', motivo: 'Se reprogramó por jornada PAI',
});
verificar('coordinación modifica el itinerario', r.estado === 200, r.datos);

r = await api('GET', `/api/itinerario/${itinerario}/cambios`, null, tCoord);
verificar('el cambio queda en el historial visible', r.estado === 200 && r.datos.length === 1, r.datos);
verificar('el historial dice quién y qué cambió',
  r.datos[0] && r.datos[0].campo === 'tipo_jornada' &&
  r.datos[0].valor_antes === 'ebs' && r.datos[0].valor_despues === 'vacunacion' &&
  r.datos[0].usuario === 'coordina', r.datos[0]);

r = await api('PUT', `/api/itinerario/${itinerario}`, { tipo_jornada: 'ebs' }, tCond);
verificar('el conductor NO modifica el itinerario', r.estado === 403, r.datos);

console.log('\n── Predeterminados ───────────────────────────────────────────');
r = await coord('POST', '/api/predeterminados', {
  nombre: 'EBS Santa Inés', tipo_jornada: 'ebs', municipio_id: 3,
  destino_nombre: 'SANTA INÉS', observaciones: 'Ruta habitual',
});
verificar('coordinación crea un predeterminado', r.estado === 200 && r.datos.id, r.datos);
const pred = r.datos.id;

r = await api('GET', '/api/predeterminados', null, tCond);
verificar('el conductor puede leerlos', r.estado === 200 && r.datos.length === 1, r.datos);
verificar('trae el destino resuelto', r.datos[0].destino === 'SANTA INÉS', r.datos[0]);

r = await coord('POST', '/api/itinerario', {
  fecha: fx(10), vehiculo_id: vehiculo, predeterminado_id: pred,
});
verificar('adjudicar con un predeterminado', r.estado === 200, r.datos);
const itPred = r.datos.id;

r = await api('GET', `/api/itinerario?desde=${fx(10)}&hasta=${fx(10)}`, null, tCoord);
verificar('el predeterminado llenó tipo, municipio y destino',
  r.datos[0] && r.datos[0].tipo_jornada === 'ebs' && r.datos[0].destino === 'SANTA INÉS'
  && r.datos[0].municipio_id === 3, r.datos[0]);

r = await api('GET', '/api/predeterminados', null, tCoord);
verificar('cuenta cuántas veces se ha usado', r.datos[0].veces_usado === 1, r.datos[0]);

r = await api('DELETE', `/api/predeterminados/${pred}`, null, tCoord);
verificar('coordinación NO borra predeterminados', r.estado === 403, r.datos);
r = await api('DELETE', `/api/predeterminados/${pred}`, null, tokenPrincipal);
verificar('el administrador sí, y solo lo desactiva', r.estado === 200, r.datos);
r = await api('GET', '/api/predeterminados', null, tCoord);
verificar('desactivado deja de aparecer', r.datos.length === 0, r.datos);

console.log('\n── Mover y duplicar ──────────────────────────────────────────');
r = await coord('POST', '/api/itinerario/mover', {
  id: itPred, fecha: fx(11), vehiculo_id: vehiculo,
});
verificar('mueve a un día libre', r.estado === 200 && !r.datos.intercambio, r.datos);

r = await api('GET', `/api/itinerario?desde=${fx(10)}&hasta=${fx(11)}`, null, tCoord);
verificar('quedó solo en el día nuevo',
  r.datos.length === 1 && r.datos[0].fecha === fx(11), r.datos.map(x => x.fecha));

r = await api('GET', `/api/itinerario/${itPred}/cambios`, null, tCoord);
verificar('el movimiento queda en el historial',
  r.datos.some(c => c.campo === 'fecha' && c.valor_despues === fx(11)), r.datos);

r = await coord('POST', '/api/itinerario/mover', {
  id: itPred, fecha: fx(12), vehiculo_id: vehiculo, duplicar: true,
});
verificar('duplica en otro día', r.estado === 200 && r.datos.duplicado, r.datos);
const itDup = r.datos.id;

r = await api('GET', `/api/itinerario?desde=${fx(11)}&hasta=${fx(12)}`, null, tCoord);
verificar('ahora hay dos, con el mismo destino',
  r.datos.length === 2 && r.datos[0].destino === r.datos[1].destino,
  r.datos.map(x => `${x.fecha}:${x.destino}`));

r = await coord('POST', '/api/itinerario/mover', {
  id: itPred, fecha: fx(12), vehiculo_id: vehiculo, duplicar: true,
});
verificar('no duplica sobre una celda ocupada', r.estado === 400, r.datos);

// Intercambio: las dos existentes cambian de lugar
r = await coord('POST', '/api/itinerario/mover', {
  id: itPred, fecha: fx(12), vehiculo_id: vehiculo,
});
verificar('mover sobre celda ocupada intercambia', r.estado === 200 && r.datos.intercambio, r.datos);

r = await api('GET', `/api/itinerario?desde=${fx(11)}&hasta=${fx(12)}`, null, tCoord);
const porFecha = Object.fromEntries(r.datos.map(x => [x.fecha, x.id]));
verificar('cada una quedó en el lugar de la otra',
  porFecha[fx(12)] === itPred && porFecha[fx(11)] === itDup, porFecha);
verificar('ninguna se perdió en el intercambio', r.datos.length === 2, r.datos.length);

console.log('\n── Borrado definitivo ────────────────────────────────────────');
r = await coord('DELETE', `/api/itinerario/${itDup}?definitivo=1`, null);
verificar('coordinación NO borra definitivamente', r.estado === 403, r.datos);

r = await coord('DELETE', `/api/itinerario/${itDup}`, { motivo: 'prueba' });
verificar('coordinación sí puede cancelar', r.estado === 200 && r.datos.borrado === false, r.datos);

r = await api('DELETE', `/api/itinerario/${itPred}?definitivo=1`, null, tokenPrincipal);
verificar('el administrador borra definitivamente', r.estado === 200 && r.datos.borrado, r.datos);

r = await api('GET', `/api/itinerario?desde=${fx(11)}&hasta=${fx(12)}`, null, tCoord);
verificar('el borrado desaparece de verdad', r.datos.length === 1, r.datos.map(x => x.id));

console.log('\n── Carga por lote (plantilla de Excel) ───────────────────────');
r = await coord('POST', '/api/itinerario/lote', {
  operaciones: [
    { accion: 'crear', fecha: fx(47), vehiculo_id: vehiculo, municipio_id: 1,
      destino_nombre: 'LA LAGUNA', tipo_jornada: 'ebs' },
    { accion: 'crear', fecha: fx(48), vehiculo_id: vehiculo, tipo_jornada: 'disponible' },
    { accion: 'crear', fecha: fx(49), vehiculo_id: 999999, tipo_jornada: 'ebs' },
  ],
});
verificar('el lote crea lo válido', r.estado === 200 && r.datos.creadas === 2, r.datos);
verificar('y reporta la fila mala sin tumbar el resto',
  r.datos.errores.length === 1, r.datos.errores);

r = await api('GET', `/api/itinerario?desde=${fx(47)}&hasta=${fx(49)}`, null, tCoord);
verificar('quedaron las dos en el itinerario', r.datos.length === 2, r.datos.length);
const idLote = r.datos.find(x => x.fecha === fx(47)).id;

r = await coord('POST', '/api/itinerario/lote', {
  operaciones: [{ accion: 'actualizar', id: idLote, tipo_jornada: 'vacunacion',
                  municipio_id: 1, destino_nombre: 'HONDURAS' }],
});
verificar('el lote actualiza', r.estado === 200 && r.datos.actualizadas === 1, r.datos);

r = await api('GET', `/api/itinerario/${idLote}/cambios`, null, tCoord);
verificar('la actualización por lote deja historial',
  r.datos.some(c => c.motivo && c.motivo.includes('Excel')), r.datos);

r = await coord('POST', '/api/itinerario/lote', {
  operaciones: [{ accion: 'borrar', id: idLote }],
});
verificar('el lote borra', r.estado === 200 && r.datos.borradas === 1, r.datos);

r = await coord('POST', '/api/itinerario/lote', { operaciones: [] });
verificar('un lote vacío se rechaza', r.estado === 400, r.datos);

r = await api('POST', '/api/itinerario/lote', {
  operaciones: [{ accion: 'crear', fecha: '2027-01-05', vehiculo_id: vehiculo }],
}, tCond);
verificar('el conductor NO puede cargar lotes', r.estado === 403, r.datos);

console.log('\n── Marcación con GPS ─────────────────────────────────────────');
console.log('\n── Totales de dias programados ───────────────────────────────');
r = await api('GET', '/api/itinerario/resumen', null, tCoord);
verificar('coordinación puede pedir los totales', r.estado === 200, r.datos);
verificar('vienen agrupados por vehículo', Array.isArray(r.datos.vehiculos), r.datos);
{
  // El contador de la matriz contaba los días del período visible, así que
  // cambiaba al mover la ventana. Estos totales son de TODA la operación: pedir
  // un período no debe alterarlos.
  const unDia = await api('GET', `/api/itinerario/resumen?desde=${hoy}&hasta=${hoy}`, null, tCoord);
  const totalGeneral = r.datos.vehiculos.reduce((a, v) => a + v.dias, 0);
  const totalDelDia = unDia.datos.vehiculos.reduce((a, v) => a + v.dias, 0);
  verificar('sin fechas cuenta más que acotado a un solo día',
    totalGeneral > totalDelDia, `${totalGeneral} vs ${totalDelDia}`);
  const uno = r.datos.vehiculos[0];
  verificar('los días con salida nunca superan el total de días',
    r.datos.vehiculos.every(v => v.con_salida <= v.dias), JSON.stringify(uno));
  verificar('trae el primer y el último día programado',
    !!(uno.primera && uno.ultima), JSON.stringify(uno));
}
r = await api('GET', '/api/itinerario/resumen', null, tCond);
verificar('un conductor NO puede pedir los totales de toda la flota',
  r.estado === 403, r.datos);

console.log('\n── Itinerario del conductor ──────────────────────────────────');
r = await api('GET', '/api/mi-itinerario?dias=15', null, tCond);
verificar('el conductor puede consultar su itinerario', r.estado === 200, r.datos);
verificar('viene la lista de días', Array.isArray(r.datos.dias), r.datos);

// Lo esencial: el filtro por conductor lo hace el SERVIDOR. Si un conductor
// pudiera ver la programación de sus compañeros sería una fuga de datos, y
// filtrar en la pantalla no sirve: basta con pedir la dirección a mano.
{
  const placas = [...new Set(r.datos.dias.map(d => d.placa))];
  verificar('solo ve la programación de su propio vehículo',
    placas.length <= 1, placas.join(', '));
  const suyos = r.datos.dias.every(d => d.destino !== undefined);
  verificar('cada día trae su destino', suyos);
}

r = await api('GET', '/api/mi-itinerario?dias=999', null, tCond);
verificar('un número de días disparatado no tumba la consulta', r.estado === 200, r.datos);

r = await api('GET', '/api/mi-dia', null, tCond);
verificar('el conductor ve su programación de hoy',
  r.estado === 200 && r.datos.itinerario && r.datos.itinerario.placa === 'GEU-665', r.datos);

// Campos obligatorios: primero se comprueba que falten los rechaza
r = await api('POST', '/api/trayectos/salida',
  { municipio_id: 1, lugar: 'BASE', num_tripulantes: 4, tripulantes: 'A, B', foto: FOTO }, tCond);
verificar('sin kilometraje inicial no deja salir', r.estado === 400, r.datos);

r = await api('POST', '/api/trayectos/salida',
  { municipio_id: 1, lugar: 'BASE', km_inicial: 1, tripulantes: 'A, B', foto: FOTO }, tCond);
verificar('sin número de tripulantes tampoco', r.estado === 400, r.datos);

r = await api('POST', '/api/trayectos/salida',
  { municipio_id: 1, lugar: 'BASE', km_inicial: 1, num_tripulantes: 4, foto: FOTO }, tCond);
verificar('sin los nombres de la tripulación tampoco', r.estado === 400, r.datos);

r = await api('POST', '/api/trayectos/salida',
  { municipio_id: 1, lugar: 'BASE', km_inicial: 1, num_tripulantes: 4, tripulantes: 'A, B' }, tCond);
verificar('sin fotografía tampoco', r.estado === 400, r.datos);

r = await api('POST', '/api/trayectos/salida', {
  municipio_id: 1, lugar: 'BASE ÁBREGO', lat: 8.0796, lon: -73.2216,
  precision: 12, km_inicial: 145200, num_tripulantes: 4,
  tripulantes: 'JEISON NAVARRO, ANA GÓMEZ, LUIS PÉREZ, SOFÍA RUIZ',
  foto: FOTO, ts_dispositivo: '2026-09-11T06:10:00Z',
}, tCond);
verificar('el conductor marca salida', r.estado === 200 && r.datos.consecutivo, r.datos);
const trayecto = r.datos.id;
verificar('el consecutivo tiene el formato esperado',
  /^TR-\d{4}-\d{6}$/.test(r.datos.consecutivo), r.datos.consecutivo);

const marcaServidor = r.datos.ts_salida;
verificar('la hora la pone el servidor, no el dispositivo',
  marcaServidor !== '2026-09-11T06:10:00Z', { servidor: marcaServidor });

r = await api('POST', '/api/trayectos/salida', { municipio_id: 1 }, tCond);
verificar('no permite dos trayectos abiertos a la vez', r.estado === 400, r.datos);

r = await api('POST', `/api/trayectos/${trayecto}/llegada`,
  { municipio_id: 1, lugar: 'HOYO PILÓN', foto: FOTO }, tCond);
verificar('sin kilometraje final no deja cerrar', r.estado === 400, r.datos);

r = await api('POST', `/api/trayectos/${trayecto}/llegada`,
  { municipio_id: 1, km_final: 100, foto: FOTO }, tCond);
verificar('rechaza un kilometraje final menor que el inicial', r.estado === 400, r.datos);
verificar('y lo explica con los dos números',
  /145200/.test(r.datos.error || ''), r.datos.error);

r = await api('POST', `/api/trayectos/${trayecto}/llegada`, {
  municipio_id: 1, lugar: 'HOYO PILÓN', lat: 8.1512, lon: -73.1904,
  precision: 25, km_final: 145247, foto: FOTO,
}, tCond);
verificar('el conductor marca llegada', r.estado === 200 && r.datos.ts_llegada, r.datos);

r = await api('PUT', `/api/trayectos/${trayecto}`, { km_final: 999999, motivo: 'me equivoqué' }, tCond);
verificar('el conductor NO corrige su propia marca', r.estado === 403, r.datos);

// Corregir un viaje mueve lo que se le paga a un contratista, así que es del
// administrador, igual que borrarlo (D38).
r = await api('PUT', `/api/trayectos/${trayecto}`, {
  km_final: 145250, motivo: 'El conductor reportó error de digitación',
}, tCoord);
verificar('coordinación NO corrige un viaje', r.estado === 403, r.datos);

r = await api('PUT', `/api/trayectos/${trayecto}`, { km_final: 145250 }, tokenPrincipal);
verificar('toda corrección exige motivo', r.estado === 400, r.datos);
r = await api('PUT', `/api/trayectos/${trayecto}`, { km_final: 145250, motivo: 'ups' },
              tokenPrincipal);
verificar('y un motivo de verdad, no dos letras', r.estado === 400, r.datos);

r = await api('PUT', `/api/trayectos/${trayecto}`, {
  km_final: 145250, motivo: 'El conductor reportó error de digitación',
}, tokenPrincipal);
verificar('el administrador sí corrige, con motivo', r.estado === 200, r.datos);
verificar('y dice qué campos cambiaron',
  r.datos.cambiados && r.datos.cambiados.includes('km_final'), r.datos.cambiados);

console.log('\n── Fotografías y tripulación ─────────────────────────────────');
r = await api('GET', `/api/trayectos/${trayecto}/fotos`, null, tCond);
verificar('guarda las dos fotografías', r.estado === 200 && r.datos.length === 2,
  r.datos.map ? r.datos.map(f => f.momento) : r.datos);
verificar('con su momento y sus coordenadas',
  r.datos.some(f => f.momento === 'salida' && f.lat === 8.0796), r.datos[0]);

r = await api('GET', '/api/trayectos?desde=2000-01-01&hasta=2100-01-01', null, tCoord);
const tr = r.datos.find(x => x.id === trayecto);
verificar('el listado guarda los nombres de la tripulación',
  (tr.tripulantes || '').includes('ANA GÓMEZ'), tr.tripulantes);
verificar('y dice qué fotografías tiene', (tr.fotos || '').includes('salida'), tr.fotos);
verificar('conserva las coordenadas de salida y llegada',
  tr.lat_salida === 8.0796 && tr.lat_llegada === 8.1512,
  { s: tr.lat_salida, l: tr.lat_llegada });

r = await api('POST', `/api/trayectos/${trayecto}/foto`,
  { momento: 'salida', foto: { mime: 'image/gif', datos: FOTO.datos } }, tCond);
verificar('rechaza un formato que no es foto', r.estado === 400, r.datos);

r = await api('POST', `/api/trayectos/${trayecto}/foto`,
  { momento: 'salida', foto: { mime: 'image/jpeg', datos: 'A'.repeat(900_000) } }, tCond);
verificar('rechaza una fotografía demasiado pesada', r.estado === 400, r.datos);

r = await api('GET', `/api/trayectos/${trayecto}/fotos`, null, tCond);
verificar('el propio conductor sí puede verlas', r.estado === 200, r.estado);

// Con la exigencia apagada, se puede marcar sin foto
await api('PUT', '/api/parametros/foto_obligatoria', { valor: '0' }, tokenPrincipal);
r = await api('POST', '/api/trayectos/salida',
  { municipio_id: 1, lugar: 'SIN FOTO', km_inicial: 200, num_tripulantes: 2,
    tripulantes: 'X, Y', fecha_operacion: fx(3), vehiculo_id: vehiculo }, tCond);
verificar('si se apaga la exigencia, se puede marcar sin foto', r.estado === 200, r.datos);
await api('POST', `/api/trayectos/${r.datos.id}/llegada`, { km_final: 260 }, tCond);
await api('PUT', '/api/parametros/foto_obligatoria', { valor: '1' }, tokenPrincipal);

console.log('\n── Checklist de 5 distintivos + 4 elementos ──────────────────');
const items = [
  { item: 'lateral_izquierdo', estado: 'bueno' },
  { item: 'lateral_derecho', estado: 'bueno' },
  { item: 'frontal', estado: 'bueno' },
  { item: 'trasero', estado: 'obstruido', observacion: 'Tapado por el equipaje' },
  { item: 'techo', estado: 'bueno' },
  { item: 'bandera', estado: 'presente' },
  { item: 'chaleco', estado: 'presente', cantidad: 4 },
  { item: 'carnet', estado: 'presente' },
  { item: 'carta_presentacion', estado: 'ausente' },
];
r = await api('POST', '/api/checklists', {
  trayecto_id: trayecto, vehiculo_id: vehiculo, momento: 'presalida', items,
}, tCond);
verificar('registra el checklist de 9 ítems', r.estado === 200 && r.datos.completo, r.datos);
verificar('cuenta los faltantes (obstruido + ausente)', r.datos.faltantes === 2, r.datos);

r = await api('GET', '/api/eventos', null, tCond);
verificar('un faltante genera novedad automática',
  r.estado === 200 && r.datos.some(e => e.tipo === 'novedad_distintivo'), r.datos.length);

r = await api('GET', `/api/checklists?trayecto_id=${trayecto}`, null, tCoord);
verificar('el checklist se recupera con sus ítems',
  r.estado === 200 && r.datos[0] && r.datos[0].items.length === 9, r.datos[0] && r.datos[0].items.length);

console.log('\n── Protección de días ya ejecutados ──────────────────────────');
// Aquí el conductor ya marcó salida y llegada del día de hoy.
r = await api('DELETE', `/api/itinerario/${itinerario}?definitivo=1`, null, tokenPrincipal);
verificar('no deja borrar un día con viajes registrados', r.estado === 400, r.datos);
verificar('y lo explica nombrando los viajes', /viaje/i.test(r.datos.error || ''), r.datos.error);

r = await coord('DELETE', `/api/itinerario/${itinerario}`, { motivo: 'x' });
verificar('tampoco deja cancelarlo', r.estado === 400, r.datos);

r = await coord('POST', '/api/itinerario/mover', {
  id: itinerario, fecha: fx(27), vehiculo_id: vehiculo,
});
verificar('tampoco deja moverlo', r.estado === 400, r.datos);

r = await coord('POST', '/api/itinerario/lote', {
  operaciones: [{ accion: 'borrar', id: itinerario }],
});
verificar('ni borrarlo desde la plantilla de Excel',
  r.estado === 200 && r.datos.borradas === 0 && r.datos.errores.length === 1, r.datos);

console.log('\n── Bloqueo configurable de salida ────────────────────────────');
await api('PUT', '/api/parametros/checklist_bloquea_salida', { valor: 'bloquear' }, tokenPrincipal);
r = await api('POST', '/api/checklists', {
  vehiculo_id: vehiculo, momento: 'presalida', items,
}, tCond);
verificar('en modo bloquear, un faltante impide salir', r.estado === 400, r.datos);
r = await api('POST', '/api/checklists', {
  vehiculo_id: vehiculo, momento: 'presalida', items,
  excepcion_autorizada: true, justificacion: 'Se sale con carta en camino',
}, tokenPrincipal);
verificar('la excepción autorizada sí deja salir', r.estado === 200, r.datos);
await api('PUT', '/api/parametros/checklist_bloquea_salida', { valor: 'advertir' }, tokenPrincipal);

r = await api('PUT', '/api/parametros/gps_obligatorio', { valor: '0' }, tCoord);
verificar('coordinación NO cambia parámetros', r.estado === 403, r.datos);

console.log('\n── Días de operación y pago ──────────────────────────────────');
r = await api('GET', `/api/dias?desde=${hoy}&hasta=${hoy}`, null, tCoord);
const dia = r.datos[0];
verificar('el día quedó registrado', r.estado === 200 && !!dia, r.datos);
verificar('el día está programado y ejecutado',
  dia && dia.programado === 1 && dia.ejecutado === 1, dia);
verificar('el día ejecutado es pagable', dia && dia.dia_pagable === 1, dia);
verificar('calcula los kilómetros del día', dia && dia.km_dia === 50, dia && dia.km_dia);

// Día DISPONIBLE: se paga igual aunque no haya desplazamiento (D11)
await coord('POST', '/api/itinerario', {
  fecha: fx(0), vehiculo_id: vehiculo, conductor_id: personaConductor,
  municipio_id: 1, tipo_jornada: 'disponible',
});
r = await api('GET', `/api/dias?desde=${fx(0)}&hasta=${fx(0)}`, null, tCoord);
const diaDisp = r.datos[0];
verificar('un día DISPONIBLE sin desplazamiento es pagable',
  diaDisp && diaDisp.dia_pagable === 1 && diaDisp.ejecutado === 0, diaDisp);
verificar('y queda marcado como disponible, no como operativo',
  diaDisp && diaDisp.estado_dia === 'disponible', diaDisp && diaDisp.estado_dia);

// Día programado con desplazamiento pero NO ejecutado: no se paga solo
await coord('POST', '/api/itinerario', {
  fecha: fx(1), vehiculo_id: vehiculo, municipio_id: 1,
  destino_nombre: 'LA LAGUNA', tipo_jornada: 'ebs',
});
r = await api('GET', `/api/dias?desde=${fx(1)}&hasta=${fx(1)}`, null, tCoord);
verificar('un día programado y NO ejecutado no es pagable',
  r.datos[0] && r.datos[0].dia_pagable === 0, r.datos[0]);

r = await api('PUT', `/api/dias/${r.datos[0].id}`, { dia_pagable: 1 }, tokenPrincipal);
verificar('el ajuste manual exige motivo', r.estado === 400, r.datos);

r = await api('GET', `/api/dias?desde=${fx(1)}&hasta=${fx(1)}`, null, tCoord);
const idAjuste = r.datos[0].id;
r = await api('PUT', `/api/dias/${idAjuste}`, {
  dia_pagable: 1, motivo_ajuste: 'El conductor operó sin señal, soporte en papel',
}, tokenPrincipal);
verificar('el principal ajusta el día con motivo', r.estado === 200, r.datos);

r = await api('GET', `/api/dias?desde=${fx(1)}&hasta=${fx(1)}`, null, tCoord);
verificar('el ajuste queda marcado como manual',
  r.datos[0].ajuste_manual === 1 && r.datos[0].dia_pagable === 1, r.datos[0]);

r = await api('PUT', `/api/dias/${idAjuste}`, { dia_pagable: 0, motivo_ajuste: 'x' }, tCoord);
verificar('coordinación NO ajusta días pagables', r.estado === 403, r.datos);

console.log('\n── Sincronización sin señal ──────────────────────────────────');
r = await api('POST', '/api/sync', {
  marcas: [{
    local_id: 'abc', hito: 'salida', vehiculo_id: vehiculo,
    conductor_id: personaConductor, fecha_operacion: fx(2),
    ts_dispositivo: `${fx(2)}T05:45:00Z`, lat: 8.07, lon: -73.22, precision: 40,
  }],
}, tCond);
verificar('sincroniza una marca capturada sin señal',
  r.estado === 200 && r.datos.resultados[0].ok, r.datos);

// Se busca la marca por lo que es, no por su posición en la lista.
r = await api('GET', `/api/trayectos?desde=${fx(2)}&hasta=${fx(2)}`, null, tCoord);
const offline = r.datos.find(x => x.origen_salida === 'offline_sincronizado');
verificar('la marca offline queda etiquetada como tal', !!offline, r.datos.length);
verificar('y conserva la hora real del dispositivo',
  offline && offline.ts_salida === `${fx(2)}T05:45:00Z`, offline && offline.ts_salida);

// El período es libre, así que la consulta necesita tope: un año de flota son
// miles de filas y la pantalla las pide desde un celular.
r = await api('GET', '/api/trayectos?desde=2000-01-01&hasta=2100-01-01&limite=1', null, tCoord);
verificar('la consulta de viajes respeta el tope que se le pide',
  r.estado === 200 && r.datos.length === 1, r.datos.length);
r = await api('GET', '/api/trayectos?desde=2000-01-01&hasta=2100-01-01&limite=500', null, tCoord);
verificar('y con un tope alto trae todo el histórico', r.datos.length > 1, r.datos.length);
const masReciente = r.datos[0];
verificar('los más recientes van primero: es el recorte útil',
  r.datos.every(x => x.fecha_operacion <= masReciente.fecha_operacion), masReciente.fecha_operacion);

r = await api('GET', '/api/trayectos/rango', null, tCoord);
verificar('se puede preguntar desde cuándo hay viajes',
  r.estado === 200 && !!r.datos.primera && r.datos.total > 0, r.datos);

r = await api('GET', '/api/trayectos/rango', null, tCond);
verificar('al conductor el rango solo le cuenta los suyos',
  r.estado === 200 && r.datos.total < 10, r.datos);

console.log('\n── Dashboard ─────────────────────────────────────────────────');
r = await api('GET', '/api/dashboard?desde=2000-01-01&hasta=2100-01-01', null, tCoord);
verificar('el dashboard responde', r.estado === 200 && r.datos.por_vehiculo, r.datos);
const v = r.datos.por_vehiculo[0];
verificar('separa días pagables de días con desplazamiento',
  v && v.dias_pagables !== undefined && v.dias_con_desplazamiento !== undefined, v);
verificar('los días pagables superan los ejecutados (por el día disponible)',
  v && v.dias_pagables > v.dias_con_desplazamiento,
  { pagables: v && v.dias_pagables, ejecutados: v && v.dias_con_desplazamiento });
verificar('estima el valor con la tarifa por día',
  v && v.valor_estimado === v.dias_pagables * 180000,
  { valor: v && v.valor_estimado, dias: v && v.dias_pagables });
verificar('cuenta el origen de las marcas',
  r.datos.origen_marcas.some(o => o.origen === 'offline_sincronizado'), r.datos.origen_marcas);
// Se busca por contenido, no por posición: el orden cambia al agregar vehículos.
verificar('el checklist reporta faltantes por vehículo',
  r.datos.checklist.some(c => c.faltantes > 0),
  r.datos.checklist.map(c => `${c.placa}:${c.faltantes}`));

r = await api('GET', '/api/dashboard', null, tCond);
verificar('el conductor NO ve el dashboard', r.estado === 403, r.datos);

console.log('\n── Aislamiento del conductor ─────────────────────────────────');
r = await api('POST', '/api/personas', { nombres: 'OTRO', es_conductor: true }, tokenPrincipal);
const otraPersona = r.datos.id;
await api('POST', '/api/usuarios',
  { usuario: 'otro', clave: 'OtroCond2026', rol: 'conductor', persona_id: otraPersona },
  tokenPrincipal);
const tOtro = (await api('POST', '/api/auth/login',
  { usuario: 'otro', clave: 'OtroCond2026' })).datos.token;

r = await api('GET', '/api/trayectos?desde=2000-01-01&hasta=2100-01-01', null, tOtro);
verificar('un conductor no ve los trayectos de otro', r.estado === 200 && r.datos.length === 0,
          r.datos.length);

r = await api('POST', '/api/trayectos/salida',
  { conductor_id: personaConductor, vehiculo_id: vehiculo }, tOtro);
verificar('un conductor no marca a nombre de otro', r.estado === 403, r.datos);

console.log('\n── Cambio de clave y cierre de sesión ────────────────────────');
r = await api('POST', '/api/auth/cambiar-clave',
  { clave_actual: 'equivocada', clave_nueva: 'NuevaClave2026' }, tCond);
verificar('no cambia la clave sin la actual', r.estado === 401, r.datos);

r = await api('POST', '/api/auth/cambiar-clave',
  { clave_actual: 'Conductor2026', clave_nueva: 'corta' }, tCond);
verificar('exige longitud mínima', r.estado === 400, r.datos);

r = await api('POST', '/api/auth/cambiar-clave',
  { clave_actual: 'Conductor2026', clave_nueva: 'NuevaClave2026' }, tCond);
verificar('cambia la clave correctamente', r.estado === 200, r.datos);

r = await api('POST', '/api/auth/logout', null, tCond);
verificar('cierra sesión', r.estado === 200, r.datos);
r = await api('GET', '/api/mi-dia', null, tCond);
verificar('el token queda invalidado tras cerrar sesión', r.estado === 401, r.datos);

console.log('\n── Banner institucional ──────────────────────────────────────');
// PNG de 1x1 en base64, suficiente para ejercitar la ruta
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

r = await api('GET', '/api/banner');
verificar('sin banner responde vacío, y sin exigir sesión',
  r.estado === 200 && r.datos.vacio === true, r.datos);

r = await api('PUT', '/api/banner', { mime: 'image/png', datos: PNG, ancho: 2000, alto: 289 }, tCoord);
verificar('coordinación NO puede cambiar el banner', r.estado === 403, r.datos);

r = await api('PUT', '/api/banner', { mime: 'image/gif', datos: PNG }, tokenPrincipal);
verificar('rechaza un formato que no es imagen web', r.estado === 400, r.datos);

r = await api('PUT', '/api/banner',
  { mime: 'image/png', datos: 'A'.repeat(2_200_000) }, tokenPrincipal);
verificar('rechaza una imagen demasiado pesada', r.estado === 400, r.datos);

r = await api('PUT', '/api/banner',
  { mime: 'image/png', datos: PNG, ancho: 2000, alto: 289 }, tokenPrincipal);
verificar('el administrador sube el banner', r.estado === 200, r.datos);

r = await api('GET', '/api/banner');
verificar('se puede leer sin sesión, para la pantalla de ingreso',
  r.estado === 200 && r.datos.datos === PNG, { mime: r.datos.mime });
verificar('guarda las medidas', r.datos.ancho === 2000 && r.datos.alto === 289, r.datos);

r = await api('PUT', '/api/banner',
  { mime: 'image/webp', datos: PNG, ancho: 2000, alto: 289 }, tokenPrincipal);
verificar('reemplazarlo no crea un segundo registro', r.estado === 200, r.datos);
r = await api('GET', '/api/banner');
verificar('y queda el nuevo', r.datos.mime === 'image/webp', r.datos.mime);

r = await api('DELETE', '/api/banner', null, tCoord);
verificar('coordinación NO puede quitarlo', r.estado === 403, r.datos);
r = await api('DELETE', '/api/banner', null, tokenPrincipal);
verificar('el administrador sí lo quita', r.estado === 200, r.datos);
r = await api('GET', '/api/banner');
verificar('y vuelve a estar vacío', r.datos.vacio === true, r.datos);

console.log('\n── Documentos vencidos ───────────────────────────────────────');
db.prepare(`INSERT INTO documentos_vehiculo (vehiculo_id, tipo, vencimiento)
            VALUES (?, 'soat', date('now','-10 day'))`).bind(vehiculo).run();
db.prepare(`INSERT INTO documentos_persona (persona_id, tipo, vencimiento)
            VALUES (?, 'curso_mision_medica', date('now','-3 day'))`).bind(personaConductor).run();

r = await api('GET', '/api/vehiculos', null, tCoord);
const veh = r.datos.find(v => v.id === vehiculo);
verificar('el vehículo reporta el documento vencido', veh.docs_vencidos === 1, veh.docs_vencidos);
verificar('y dice cuál es', veh.docs_vencidos_tipos === 'soat', veh.docs_vencidos_tipos);

r = await api('GET', '/api/personas', null, tCoord);
const per = r.datos.find(p => p.id === personaConductor);
verificar('la persona reporta el curso vencido',
  per.docs_vencidos_tipos === 'curso_mision_medica', per.docs_vencidos_tipos);


console.log('\n── Días fuera de servicio ────────────────────────────────────');

// Un conductor propio para esta sección: `tCond` ya no sirve porque más arriba
// se le cambió la clave, y cambiar la clave cierra las sesiones abiertas.
await api('POST', '/api/usuarios', {
  usuario: 'condfs', clave: 'Conductor2026', rol: 'conductor',
  persona_id: personaConductor,
}, tokenPrincipal);
const tCondFS = (await api('POST', '/api/auth/login',
  { usuario: 'condfs', clave: 'Conductor2026' })).datos.token;
verificar('ingresa el conductor de esta sección', !!tCondFS);

// Un vehículo aparte, para no enredar los días que ya usaron las pruebas de arriba.
verificar('a estas alturas el Worker ya creó la tabla él solo',
  existeTabla('fuera_servicio'));

r = await api('POST', '/api/vehiculos', {
  placa: 'FSV-001', tipo: 'camioneta', propiedad: 'contratista',
  contratista: 'Transportes Prueba', valor_dia: 300000,
}, tokenPrincipal);
const vehFS = r.datos.id;

// Un día DISPONIBLE se paga sin que el conductor marque nada: es justo el que
// quedaría cobrando aunque el vehículo estuviera en el taller.
await coord('POST', '/api/itinerario', {
  fecha: fx(17), vehiculo_id: vehFS, tipo_jornada: 'disponible', municipio_id: 1,
});
r = await api('GET', `/api/dias?desde=${fx(17)}&hasta=${fx(17)}`, null, tCoord);
verificar('antes de registrar la avería, el día DISPONIBLE se paga',
  r.datos[0] && r.datos[0].dia_pagable === 1, r.datos[0]);

r = await coord('POST', '/api/fuera-servicio', {
  vehiculo_id: vehFS, causa: 'averia',
  fecha_inicio: fx(15), fecha_fin: fx(19),
  descripcion: 'Caja de velocidades', taller: 'Taller Ocaña',
});
verificar('coordinación registra el período fuera de servicio', r.estado === 200, r.datos);
const fsId = r.datos.id;
verificar('y avisa de los días que ya estaban programados',
  r.datos.programados.length === 1 && r.datos.programados[0].fecha === fx(17),
  r.datos.programados);

r = await api('GET', `/api/dias?desde=${fx(17)}&hasta=${fx(17)}`, null, tCoord);
verificar('el día deja de ser pagable', r.datos[0] && r.datos[0].dia_pagable === 0, r.datos[0]);
verificar('y queda marcado como fuera de servicio',
  r.datos[0] && r.datos[0].estado_dia === 'fuera_servicio', r.datos[0]);

r = await api('GET', `/api/dias?desde=${fx(15)}&hasta=${fx(19)}`, null, tCoord);
verificar('los cinco días del rango quedan registrados', r.datos.length === 5, r.datos.length);
verificar('ninguno es pagable', r.datos.every(d => d.dia_pagable === 0), r.datos);

// El mantenimiento preventivo se distingue de la avería en el estado del día.
r = await coord('POST', '/api/fuera-servicio', {
  vehiculo_id: vehFS, causa: 'mantenimiento',
  fecha_inicio: fx(27), fecha_fin: fx(28),
});
verificar('un mantenimiento preventivo también se registra', r.estado === 200, r.datos);
r = await api('GET', `/api/dias?desde=${fx(27)}&hasta=${fx(27)}`, null, tCoord);
verificar('y el día se distingue como mantenimiento',
  r.datos[0] && r.datos[0].estado_dia === 'mantenimiento', r.datos[0]);

// Solapes: dos períodos del mismo vehículo contarían el día dos veces.
r = await coord('POST', '/api/fuera-servicio', {
  vehiculo_id: vehFS, causa: 'accidente',
  fecha_inicio: fx(18), fecha_fin: fx(22),
});
verificar('rechaza un período que se solapa con otro', r.estado === 400, r.datos);
verificar('y dice con cuál choca',
  (r.datos.error || '').includes(fx(15)), r.datos);

r = await coord('POST', '/api/fuera-servicio', {
  vehiculo_id: vehFS, causa: 'averia', fecha_inicio: fx(42), fecha_fin: fx(38),
});
verificar('rechaza un fin anterior al inicio', r.estado === 400, r.datos);

r = await coord('POST', '/api/fuera-servicio', {
  vehiculo_id: vehFS, causa: 'inventada', fecha_inicio: fx(42),
});
verificar('rechaza una causa que no existe', r.estado === 400, r.datos);

// Mover las fechas tiene que liberar los días que dejan de estar cubiertos.
r = await coord('PUT', `/api/fuera-servicio/${fsId}`, {
  fecha_inicio: fx(15), fecha_fin: fx(16),
  motivo_cierre: 'Salió del taller antes de lo previsto',
});
verificar('se acorta el período', r.estado === 200 && r.datos.cerrado === true, r.datos);
r = await api('GET', `/api/dias?desde=${fx(17)}&hasta=${fx(17)}`, null, tCoord);
verificar('el día que se libera vuelve a ser pagable',
  r.datos[0] && r.datos[0].dia_pagable === 1, r.datos[0]);
verificar('y vuelve a contar como disponible',
  r.datos[0] && r.datos[0].estado_dia === 'disponible', r.datos[0]);

// Un día con viajes CERRADOS manda sobre el registro: el vehículo operó.
r = await api('GET', `/api/dias?desde=${hoy}&hasta=${hoy}`, null, tCoord);
const diaTrabajado = r.datos.find(d => d.vehiculo_id === vehiculo && d.ejecutado === 1);
verificar('hay un día realmente ejecutado con el que contrastar', !!diaTrabajado, r.datos);
r = await coord('POST', '/api/fuera-servicio', {
  vehiculo_id: vehiculo, causa: 'averia', fecha_inicio: hoy, fecha_fin: hoy,
});
verificar('deja registrar aunque ese día haya viajes', r.estado === 200, r.datos);
const fsChoque = r.datos.id;
r = await api('GET', `/api/dias?desde=${hoy}&hasta=${hoy}`, null, tCoord);
const tras = r.datos.find(d => d.vehiculo_id === vehiculo);
verificar('pero NO desconoce un día que el vehículo trabajó de verdad',
  tras && tras.dia_pagable === 1 && tras.estado_dia !== 'fuera_servicio', tras);
await api('DELETE', `/api/fuera-servicio/${fsChoque}`, null, tokenPrincipal);

// El conductor: solo su vehículo, solo desde hoy, sin fecha de fin.
r = await api('POST', '/api/fuera-servicio', {
  vehiculo_id: vehFS, causa: 'averia', descripcion: 'Se varó en la vía',
}, tCondFS);
verificar('el conductor NO puede reportar un vehículo que no es el suyo',
  r.estado === 403, r.datos);

r = await api('POST', '/api/fuera-servicio', {
  vehiculo_id: vehiculo, causa: 'averia', descripcion: 'Se varó subiendo',
  fecha_inicio: '2020-01-01', fecha_fin: '2030-01-01', taller: 'El que yo diga',
  foto: FOTO,
}, tCondFS);
verificar('el conductor sí reporta el suyo', r.estado === 200, r.datos);
const fsCond = r.datos.id;

r = await api('GET', `/api/fuera-servicio?vehiculo_id=${vehiculo}`, null, tCoord);
const suyo = r.datos.find(x => x.id === fsCond);
verificar('el reporte del conductor empieza HOY, no en la fecha que mandó',
  suyo && suyo.fecha_inicio === hoy, suyo);
verificar('y queda abierto: él no decide cuándo vuelve',
  suyo && suyo.fecha_fin === null, suyo);
verificar('queda registrado que lo reportó un conductor',
  suyo && suyo.rol_registro === 'conductor', suyo);
verificar('no se le acepta el taller: eso lo pone Coordinación',
  suyo && suyo.taller === null, suyo);
verificar('la lista dice que hay fotografía sin cargarla',
  suyo && suyo.tiene_foto === 1 && suyo.foto_datos === undefined, suyo);

r = await api('GET', `/api/fuera-servicio/${fsCond}/foto`, null, tCoord);
verificar('la fotografía se pide aparte', r.estado === 200 && !!r.datos.datos, r.estado);

r = await api('PUT', `/api/fuera-servicio/${fsCond}`, { fecha_fin: hoy }, tCondFS);
verificar('el conductor NO puede cerrar el período', r.estado === 403, r.datos);
r = await coord('PUT', `/api/fuera-servicio/${fsCond}`, {
  fecha_fin: hoy, motivo_cierre: 'Arreglado en la vía',
});
verificar('coordinación sí lo cierra', r.estado === 200, r.datos);

r = await api('DELETE', `/api/fuera-servicio/${fsCond}`, null, tCoord);
verificar('coordinación NO borra un período', r.estado === 403, r.datos);
r = await api('DELETE', `/api/fuera-servicio/${fsCond}`, null, tokenPrincipal);
verificar('el administrador sí lo borra', r.estado === 200, r.datos);

// El resumen: lo que sostiene el descuento al contratista.
r = await api('GET', '/api/fuera-servicio/resumen', null, tCoord);
const resFS = r.datos.vehiculos.find(v => v.vehiculo_id === vehFS);
verificar('el resumen cuenta los días parados por vehículo',
  resFS && resFS.dias === 4, resFS);
verificar('y separa los de mantenimiento',
  resFS && resFS.dias_mantenimiento === 2, resFS);

r = await coord('POST', '/api/fuera-servicio', {
  vehiculo_id: vehFS, causa: 'documentos', fecha_inicio: fx(38),
});
verificar('un período sin fecha de fin se acepta', r.estado === 200, r.datos);
r = await api('GET', '/api/fuera-servicio', null, tCoord);
verificar('y sale en la lista de los que siguen parados',
  r.datos.some(x => x.vehiculo_id === vehFS && x.fecha_fin === null), r.datos.length);

r = await api('GET', '/api/fuera-servicio/resumen', null, tCondFS);
verificar('el conductor no ve el resumen de toda la flota', r.estado === 403, r.estado);

console.log('\n── Dashboard por conductor y por vehículo ────────────────────');

r = await api('GET', '/api/dashboard?desde=2000-01-01&hasta=2100-01-01', null, tCoord);
const dash = r.datos;
verificar('el dashboard trae el detalle por conductor',
  Array.isArray(dash.por_conductor) && dash.por_conductor.length > 0,
  dash.por_conductor && dash.por_conductor.length);

const unoConViajes = dash.por_conductor.find(c => c.trayectos > 0);
verificar('hay un conductor con viajes con el que contrastar', !!unoConViajes, unoConViajes);
verificar('mide lo básico de operación',
  unoConViajes && unoConViajes.dias_con_desplazamiento !== undefined
  && unoConViajes.horas !== undefined && unoConViajes.km !== undefined, unoConViajes);
verificar('mide la calidad del registro',
  unoConViajes && unoConViajes.sin_gps !== undefined
  && unoConViajes.sin_senal !== undefined && unoConViajes.abiertos !== undefined, unoConViajes);
verificar('cuenta las novedades que reportó', unoConViajes.novedades !== undefined, unoConViajes);
verificar('y los checklist que diligenció',
  unoConViajes.checklists !== undefined && unoConViajes.checklists_completos !== undefined,
  unoConViajes);

// Los días por conductor y por vehículo salen de la misma tabla: no pueden
// contar cosas distintas, o habría dos verdades sobre el mismo período.
const sumaVeh = dash.por_vehiculo.reduce((a, v) => a + (v.dias_con_desplazamiento || 0), 0);
const sumaCond = dash.por_conductor.reduce((a, c) => a + (c.dias_con_desplazamiento || 0), 0);
verificar('las dos tablas suman los mismos días con desplazamiento',
  sumaVeh === sumaCond, `vehículos ${sumaVeh} contra conductores ${sumaCond}`);

// ── Enfocar en un conductor ──
const foco = dash.por_conductor.find(c => c.dias_con_desplazamiento > 0);
r = await api('GET',
  `/api/dashboard?desde=2000-01-01&hasta=2100-01-01&conductor_id=${foco.id}`, null, tCoord);
const soloCond = r.datos;
verificar('al enfocar un conductor, la tabla trae solo a él',
  soloCond.por_conductor.length === 1 && soloCond.por_conductor[0].id === foco.id,
  soloCond.por_conductor.length);
verificar('y responde a quién se está enfocando',
  soloCond.enfoque && soloCond.enfoque.conductor_id === foco.id, soloCond.enfoque);
verificar('los totales de arriba pasan a ser los suyos, no los de la flota',
  soloCond.totales.ejecutados === foco.dias_con_desplazamiento,
  `${soloCond.totales.ejecutados} contra ${foco.dias_con_desplazamiento}`);
verificar('sus totales no superan los de toda la flota',
  soloCond.totales.ejecutados <= dash.totales.ejecutados,
  `${soloCond.totales.ejecutados} de ${dash.totales.ejecutados}`);
verificar('los vehículos siguen listados: los que no condujo salen en cero',
  soloCond.por_vehiculo.length === dash.por_vehiculo.length,
  `${soloCond.por_vehiculo.length} de ${dash.por_vehiculo.length}`);
verificar('y los viajes por día son solo los suyos',
  soloCond.por_dia.reduce((a, x) => a + x.trayectos, 0)
    <= dash.por_dia.reduce((a, x) => a + x.trayectos, 0));
verificar('los vencimientos enfocados son los de esa persona, no los de los vehículos',
  soloCond.vencimientos.every(v => v.ambito === 'persona'), soloCond.vencimientos);

// ── Enfocar en un vehículo ──
const vFoco = dash.por_vehiculo.find(v => v.dias_con_desplazamiento > 0) || dash.por_vehiculo[0];
r = await api('GET',
  `/api/dashboard?desde=2000-01-01&hasta=2100-01-01&vehiculo_id=${vFoco.id}`, null, tCoord);
const soloVeh = r.datos;
verificar('al enfocar un vehículo, la tabla trae solo ese',
  soloVeh.por_vehiculo.length === 1 && soloVeh.por_vehiculo[0].id === vFoco.id,
  soloVeh.por_vehiculo.length);
verificar('sus totales coinciden con los de su fila',
  soloVeh.totales.ejecutados === vFoco.dias_con_desplazamiento,
  `${soloVeh.totales.ejecutados} contra ${vFoco.dias_con_desplazamiento}`);
verificar('los conductores siguen listados: se ve quién lo condujo',
  soloVeh.por_conductor.length === dash.por_conductor.length,
  `${soloVeh.por_conductor.length} de ${dash.por_conductor.length}`);
verificar('los vencimientos enfocados son los de ese vehículo',
  soloVeh.vencimientos.every(v => v.ambito === 'vehiculo'), soloVeh.vencimientos);

// Los dos a la vez: ese conductor con ese vehículo.
r = await api('GET', '/api/dashboard?desde=2000-01-01&hasta=2100-01-01' +
  `&conductor_id=${foco.id}&vehiculo_id=${vFoco.id}`, null, tCoord);
verificar('se pueden combinar los dos filtros',
  r.estado === 200 && r.datos.totales.ejecutados <= soloCond.totales.ejecutados
  && r.datos.totales.ejecutados <= soloVeh.totales.ejecutados,
  `${r.datos.totales.ejecutados} ≤ ${soloCond.totales.ejecutados} y ${soloVeh.totales.ejecutados}`);

r = await api('GET', '/api/dashboard?desde=2000-01-01&hasta=2100-01-01&conductor_id=999999',
              null, tCoord);
verificar('un conductor que no existe devuelve vacío, no todo',
  r.estado === 200 && r.datos.por_conductor.length === 0
  && !r.datos.totales.ejecutados, r.datos.totales);

r = await api('GET', '/api/dashboard', null, tCondFS);
verificar('el conductor no entra al dashboard de la flota', r.estado === 403, r.estado);

console.log('\n── Anular y borrar viajes (solo el administrador) ────────────');

// Un viaje propio para esta sección, con su día programado, para poder ver
// cómo se mueve el día pagable al quitarlo.
await coord('POST', '/api/itinerario', {
  fecha: fx(32), vehiculo_id: vehiculo, conductor_id: personaConductor,
  municipio_id: 1, destino_nombre: 'LA PLAYA', tipo_jornada: 'ebs',
});
r = await api('POST', '/api/sync', {
  marcas: [
    { local_id: 'b1', hito: 'salida', vehiculo_id: vehiculo, conductor_id: personaConductor,
      fecha_operacion: fx(32), ts_dispositivo: `${fx(32)}T06:00:00Z`,
      municipio_id: 1, lugar: 'BASE', km_inicial: 200000, num_tripulantes: 2,
      tripulantes: 'UNO, DOS', lat: 8.07, lon: -73.22 },
  ],
}, tCondFS);
const idSalida = r.datos.resultados[0].id;
await api('POST', '/api/sync', {
  marcas: [
    { local_id: 'b2', hito: 'llegada', trayecto_id: idSalida, vehiculo_id: vehiculo,
      conductor_id: personaConductor, fecha_operacion: fx(32),
      ts_dispositivo: `${fx(32)}T14:00:00Z`, municipio_id: 1, lugar: 'LA PLAYA',
      km_final: 200080, lat: 8.15, lon: -73.19 },
  ],
}, tCondFS);

r = await api('GET', `/api/dias?desde=${fx(32)}&hasta=${fx(32)}`, null, tCoord);
verificar('el día del viaje queda pagable', r.datos[0] && r.datos[0].dia_pagable === 1, r.datos[0]);

r = await api('DELETE', `/api/trayectos/${idSalida}`, { motivo: 'Se registró mal' }, tCoord);
verificar('coordinación NO puede quitar un viaje', r.estado === 403, r.datos);
r = await api('DELETE', `/api/trayectos/${idSalida}`, { motivo: 'Se registró mal' }, tCondFS);
verificar('el conductor tampoco', r.estado === 403, r.datos);

r = await api('DELETE', `/api/trayectos/${idSalida}`, { motivo: 'ups' }, tokenPrincipal);
verificar('exige un motivo de verdad, no dos letras', r.estado === 400, r.datos);

r = await api('DELETE', `/api/trayectos/${idSalida}`,
  { motivo: 'Lo registró el conductor equivocado' }, tokenPrincipal);
verificar('el administrador lo anula', r.estado === 200 && r.datos.definitivo === false, r.datos);
verificar('y responde cómo quedó el día',
  r.datos.dia && r.datos.dia.dia_pagable === 0, r.datos.dia);

r = await api('GET', `/api/dias?desde=${fx(32)}&hasta=${fx(32)}`, null, tCoord);
verificar('el día deja de ser pagable al anular el viaje',
  r.datos[0] && r.datos[0].dia_pagable === 0 && r.datos[0].ejecutado === 0, r.datos[0]);

r = await api('GET', `/api/trayectos?desde=${fx(32)}&hasta=${fx(32)}`, null, tCoord);
verificar('el viaje anulado desaparece de la lista', r.datos.length === 0, r.datos.length);

r = await api('GET', `/api/trayectos?desde=${fx(32)}&hasta=${fx(32)}&anulados=1`, null, tCoord);
verificar('y coordinación no puede destaparlo', r.datos.length === 0, r.datos.length);
r = await api('GET', `/api/trayectos?desde=${fx(32)}&hasta=${fx(32)}&anulados=1`,
              null, tokenPrincipal);
const anulado = r.datos[0];
verificar('pero el administrador sí lo ve', !!anulado && anulado.estado === 'anulado', r.datos.length);
verificar('con el motivo en el propio registro, no solo en la auditoría',
  anulado && anulado.motivo_anulacion === 'Lo registró el conductor equivocado',
  anulado && anulado.motivo_anulacion);
verificar('y quién lo anuló',
  anulado && anulado.anulado_por_usuario === 'danilo', anulado && anulado.anulado_por_usuario);

// Deshacer
r = await api('POST', `/api/trayectos/${idSalida}/restaurar`, {}, tCoord);
verificar('coordinación NO puede deshacer la anulación', r.estado === 403, r.datos);
r = await api('POST', `/api/trayectos/${idSalida}/restaurar`, {}, tokenPrincipal);
verificar('el administrador deshace la anulación', r.estado === 200, r.datos);
r = await api('GET', `/api/dias?desde=${fx(32)}&hasta=${fx(32)}`, null, tCoord);
verificar('y el día vuelve a ser pagable', r.datos[0] && r.datos[0].dia_pagable === 1, r.datos[0]);
r = await api('POST', `/api/trayectos/${idSalida}/restaurar`, {}, tokenPrincipal);
verificar('no se puede deshacer dos veces', r.estado === 400, r.datos);

// Una novedad colgada del viaje: tiene que sobrevivir al borrado.
r = await api('POST', '/api/eventos', {
  tipo: 'reten', descripcion: 'Retén en la vía', trayecto_id: idSalida,
  vehiculo_id: vehiculo, ts_evento: `${fx(32)}T10:00:00Z`,
}, tCondFS);
const idEvento = r.datos.id;

r = await api('DELETE', `/api/trayectos/${idSalida}?definitivo=1`,
  { motivo: 'Viaje de prueba que nunca existió' }, tokenPrincipal);
verificar('el administrador lo borra de verdad',
  r.estado === 200 && r.datos.definitivo === true, r.datos);

r = await api('GET', `/api/trayectos?desde=${fx(32)}&hasta=${fx(32)}&anulados=1`,
              null, tokenPrincipal);
verificar('ya no está ni destapando los anulados', r.datos.length === 0, r.datos.length);
r = await api('GET', `/api/dias?desde=${fx(32)}&hasta=${fx(32)}`, null, tCoord);
verificar('el día vuelve a quedar sin ejecutar',
  r.datos[0] && r.datos[0].ejecutado === 0 && r.datos[0].dia_pagable === 0, r.datos[0]);

r = await api('GET', `/api/eventos?desde=${fx(32)}&hasta=${fx(32)}`, null, tCoord);
const ev = r.datos.find(x => x.id === idEvento);
verificar('la novedad sobrevive al viaje borrado: lo de la vía pasó', !!ev, r.datos.length);
verificar('y queda desenganchada, no apuntando a un viaje que no existe',
  ev && ev.trayecto_id === null, ev && ev.trayecto_id);

r = await api('DELETE', '/api/trayectos/999999', { motivo: 'no existe' }, tokenPrincipal);
verificar('un viaje que no existe responde 404', r.estado === 404, r.estado);

console.log('\n── Revisar y deshacer lo programado en bloque ────────────────');

// Copiar un período se retiró: ni la pantalla ni la API deben ofrecerlo.
r = await api('POST', '/api/itinerario/copiar', {
  desde: fx(60), hasta: fx(62), destino_desde: fx(70),
}, tCoord);
verificar('copiar un período ya no existe en la API', r.estado === 404, r.estado);

// Una carga en bloque, como la de la plantilla de Excel, para tener qué revisar.
const vCopia = (await api('GET', '/api/vehiculos', null, tCoord)).datos[0].id;
r = await coord('POST', '/api/itinerario/lote', {
  operaciones: [70, 71, 72].map(n => ({
    accion: 'crear', fecha: fx(n), vehiculo_id: vCopia, municipio_id: 1,
    destino_nombre: 'CARGA EN BLOQUE', tipo_jornada: 'ebs',
  })),
});
verificar('una carga en bloque crea varias de un golpe', r.datos.creadas === 3, r.datos);

// Lo creado hace poco sale en la revisión, con quién y cuándo.
r = await api('GET', '/api/itinerario/recientes?horas=24', null, tCoord);
const copiadas = r.datos.itinerarios.filter(x => x.fecha >= fx(70) && x.fecha <= fx(72));
verificar('lo recién creado aparece en la revisión', copiadas.length === 3, copiadas.length);
verificar('con quién lo creó',
  copiadas[0].creado_por_usuario === 'coordina', copiadas[0].creado_por_usuario);
verificar('y dice si el día ya tiene viajes', copiadas.every(x => x.viajes === 0), copiadas[0]);

// Quitarlo en bloque: solo el administrador, con motivo.
const idsCopia = copiadas.map(x => x.id);
r = await api('POST', '/api/itinerario/borrar-lote',
  { ids: idsCopia, motivo: 'Se cargó por error' }, tCoord);
verificar('coordinación NO quita en bloque', r.estado === 403, r.datos);
r = await api('POST', '/api/itinerario/borrar-lote', { ids: idsCopia, motivo: 'ups' },
              tokenPrincipal);
verificar('exige un motivo de verdad', r.estado === 400, r.datos);
r = await api('POST', '/api/itinerario/borrar-lote', { ids: [], motivo: 'Nada señalado' },
              tokenPrincipal);
verificar('no hace nada si no se señaló ninguna', r.estado === 400, r.datos);

r = await api('POST', '/api/itinerario/borrar-lote',
  { ids: idsCopia, motivo: 'Se cargó en bloque por error' }, tokenPrincipal);
verificar('el administrador deshace la carga de un golpe',
  r.estado === 200 && r.datos.borradas === 3, r.datos);
r = await api('GET', `/api/itinerario?desde=${fx(70)}&hasta=${fx(72)}`, null, tCoord);
verificar('y los días quedan limpios', r.datos.length === 0, r.datos.length);

// Un día con viajes registrados NO se toca, aunque venga señalado: el
// vehículo salió, y quitarle la programación descuadraría el día pagable.
r = await api('GET', '/api/itinerario/recientes?horas=720', null, tCoord);
const conViajes = r.datos.itinerarios.find(x => x.viajes > 0);
verificar('hay una programación con viajes para contrastar', !!conViajes, conViajes);
r = await api('POST', '/api/itinerario/borrar-lote',
  { ids: [conViajes.id], motivo: 'Intentar quitar un día que sí se operó' }, tokenPrincipal);
verificar('un día con viajes registrados no se quita',
  r.datos.borradas === 0 && /viajes/.test(r.datos.omitidas[0].motivo || ''), r.datos);
r = await api('GET', `/api/itinerario?desde=${conViajes.fecha}&hasta=${conViajes.fecha}`,
              null, tCoord);
verificar('y sigue ahí', r.datos.some(x => x.id === conViajes.id), r.datos.length);

console.log('\n── Corregir un viaje (solo el administrador) ─────────────────');

// Un viaje propio, con su día programado, para ver cómo se mueve el pago.
await coord('POST', '/api/itinerario', {
  fecha: fx(55), vehiculo_id: vehiculo, conductor_id: personaConductor,
  municipio_id: 1, destino_nombre: 'EL TARRA', tipo_jornada: 'ebs',
});
r = await api('POST', '/api/sync', { marcas: [{
  local_id: 'ed1', hito: 'salida', vehiculo_id: vehiculo, conductor_id: personaConductor,
  fecha_operacion: fx(55), ts_dispositivo: `${fx(55)}T06:00:00Z`,
  municipio_id: 1, lugar: 'BASE', km_inicial: 500000, num_tripulantes: 2,
  tripulantes: 'UNO, DOS', lat: 8.07, lon: -73.22,
}] }, tCondFS);
const idEd = r.datos.resultados[0].id;
await api('POST', '/api/sync', { marcas: [{
  local_id: 'ed2', hito: 'llegada', trayecto_id: idEd, vehiculo_id: vehiculo,
  conductor_id: personaConductor, fecha_operacion: fx(55),
  ts_dispositivo: `${fx(55)}T15:00:00Z`, municipio_id: 1, lugar: 'EL TARRA',
  km_final: 500120, lat: 8.15, lon: -73.19,
}] }, tCondFS);

r = await api('PUT', `/api/trayectos/${idEd}`, { km_final: 500150, motivo: 'prueba' }, tCondFS);
verificar('el conductor no corrige su viaje', r.estado === 403, r.datos);
r = await api('PUT', `/api/trayectos/${idEd}`, { km_final: 500150, motivo: 'prueba de rol' }, tCoord);
verificar('coordinación tampoco', r.estado === 403, r.datos);

// ── Lo que no se puede dejar imposible ──
r = await api('PUT', `/api/trayectos/${idEd}`,
  { km_final: 400000, motivo: 'El odómetro estaba mal leído' }, tokenPrincipal);
verificar('rechaza un kilometraje final menor que el inicial', r.estado === 400, r.datos);
r = await api('PUT', `/api/trayectos/${idEd}`,
  { ts_llegada: `${fx(55)}T04:00:00Z`, motivo: 'La hora estaba mal' }, tokenPrincipal);
verificar('rechaza una llegada anterior a la salida', r.estado === 400, r.datos);
r = await api('PUT', `/api/trayectos/${idEd}`,
  { fecha_operacion: 'el martes', motivo: 'Se cargó al día equivocado' }, tokenPrincipal);
verificar('rechaza una fecha que no es fecha', r.estado === 400, r.datos);
r = await api('PUT', `/api/trayectos/${idEd}`,
  { tipo_jornada: 'inventada', motivo: 'Cambio de tipo de jornada' }, tokenPrincipal);
verificar('rechaza un tipo de jornada que no existe', r.estado === 400, r.datos);
r = await api('PUT', `/api/trayectos/${idEd}`,
  { ts_salida: '', motivo: 'Quitar la hora de salida' }, tokenPrincipal);
verificar('no deja un viaje sin hora de salida', r.estado === 400, r.datos);

// La evidencia no se toca ni mandándola explícitamente.
r = await api('PUT', `/api/trayectos/${idEd}`,
  { lat_salida: 0, lon_salida: 0, motivo: 'Mover las coordenadas' }, tokenPrincipal);
verificar('acepta la petición pero NO toca las coordenadas', r.estado === 200, r.datos);
r = await api('GET', `/api/trayectos?desde=${fx(55)}&hasta=${fx(55)}`, null, tCoord);
verificar('las coordenadas siguen siendo las del conductor',
  r.datos[0] && r.datos[0].lat_salida === 8.07, r.datos[0] && r.datos[0].lat_salida);

// ── La corrección buena ──
r = await api('PUT', `/api/trayectos/${idEd}`, {
  km_final: 500150, lugar_llegada: 'EL TARRA - IPS', num_tripulantes: 3,
  tripulantes: 'UNO, DOS, TRES', observaciones: 'Corregido con la planilla en mano',
  motivo: 'El conductor reportó error al digitar el odómetro',
}, tokenPrincipal);
verificar('el administrador corrige', r.estado === 200, r.datos);
verificar('y dice exactamente qué campos cambiaron',
  r.datos.cambiados.length === 5 && r.datos.cambiados.includes('km_final')
  && r.datos.cambiados.includes('tripulantes'), r.datos.cambiados);

r = await api('GET', `/api/trayectos?desde=${fx(55)}&hasta=${fx(55)}`, null, tCoord);
verificar('el dato queda corregido', r.datos[0].km_final === 500150, r.datos[0].km_final);

r = await api('GET', `/api/trayectos/${idEd}/cambios`, null, tCoord);
verificar('queda historial visible, no solo auditoría técnica',
  r.estado === 200 && r.datos.length === 5, r.datos.length);
const camKm = r.datos.find(c => c.campo === 'km_final');
verificar('con el valor de antes y el de después',
  camKm && camKm.valor_antes === '500120' && camKm.valor_despues === '500150', camKm);
verificar('con el motivo', camKm && /error al digitar/.test(camKm.motivo), camKm && camKm.motivo);
verificar('y con quién lo hizo', camKm && camKm.usuario === 'danilo', camKm && camKm.usuario);

// Volver a guardar lo mismo no ensucia el historial.
r = await api('PUT', `/api/trayectos/${idEd}`,
  { km_final: 500150, motivo: 'Se abrió y se guardó sin tocar nada' }, tokenPrincipal);
verificar('guardar sin cambiar nada no agrega filas al historial',
  r.datos.cambiados.length === 0, r.datos.cambiados);
r = await api('GET', `/api/trayectos/${idEd}/cambios`, null, tCoord);
verificar('el historial sigue igual', r.datos.length === 5, r.datos.length);

// ── Mover el día: tiene que recalcular los DOS ──
r = await api('GET', `/api/dias?desde=${fx(55)}&hasta=${fx(55)}`, null, tCoord);
verificar('antes de mover, el día viejo cuenta el viaje',
  r.datos[0] && r.datos[0].ejecutado === 1, r.datos[0]);

r = await api('PUT', `/api/trayectos/${idEd}`, {
  fecha_operacion: fx(56), motivo: 'Quedó cargado al día equivocado',
}, tokenPrincipal);
verificar('se puede mover a otro día', r.estado === 200, r.datos);
verificar('y responde cómo quedaron los dos días',
  r.datos.dias && Object.keys(r.datos.dias).length === 2, r.datos.dias);

r = await api('GET', `/api/dias?desde=${fx(55)}&hasta=${fx(55)}`, null, tCoord);
verificar('el día viejo deja de contarlo',
  !r.datos[0] || r.datos[0].ejecutado === 0, r.datos[0]);
r = await api('GET', `/api/dias?desde=${fx(56)}&hasta=${fx(56)}`, null, tCoord);
verificar('y el día nuevo lo cuenta', r.datos[0] && r.datos[0].ejecutado === 1, r.datos[0]);

// ── Un viaje anulado no se corrige a escondidas ──
await api('DELETE', `/api/trayectos/${idEd}`, { motivo: 'Prueba de anulación' }, tokenPrincipal);
r = await api('PUT', `/api/trayectos/${idEd}`,
  { km_final: 500999, motivo: 'Corregir un anulado' }, tokenPrincipal);
verificar('un viaje anulado no se corrige: primero hay que restaurarlo',
  r.estado === 400 && /anulado/i.test(r.datos.error || ''), r.datos);
await api('POST', `/api/trayectos/${idEd}/restaurar`, {}, tokenPrincipal);

// El estado no se puede mover por la ruta de corrección: anular tiene la suya.
r = await api('PUT', `/api/trayectos/${idEd}`,
  { estado: 'anulado', motivo: 'Anular por la puerta de atrás' }, tokenPrincipal);
verificar('la corrección no puede anular por la puerta de atrás',
  r.estado === 200 && r.datos.sin_cambios === true, r.datos);
r = await api('GET', `/api/trayectos?desde=${fx(56)}&hasta=${fx(56)}`, null, tCoord);
verificar('el viaje sigue vivo', r.datos.length === 1, r.datos.length);

console.log('\n── El consecutivo sobrevive a un viaje borrado ───────────────');

// Reproduce el fallo de producción del 7 de octubre de 2026: el
// administrador borró el viaje de prueba TR-2026-000001 y a la mañana
// siguiente NINGÚN conductor pudo registrar la salida. El consecutivo salía
// de COUNT(*)+1: al borrar uno, el conteo bajaba y el siguiente número
// chocaba contra el último que ya existía. Como la columna es UNIQUE, el
// choque rechazaba la marca, y la rechazaba siempre.
const trayectosDe = () => db.prepare(
  "SELECT consecutivo FROM trayectos WHERE consecutivo LIKE 'TR-%' ORDER BY id").all()
  .results.map(x => x.consecutivo);

async function marcarSalida(fecha, dia) {
  await coord('POST', '/api/itinerario', {
    fecha, vehiculo_id: vehiculo, conductor_id: personaConductor,
    municipio_id: 1, destino_nombre: 'LA PLAYA', tipo_jornada: 'ebs',
  }).catch(() => {});
  return api('POST', '/api/sync', { marcas: [{
    local_id: 'c' + dia, hito: 'salida', vehiculo_id: vehiculo,
    conductor_id: personaConductor, fecha_operacion: fecha,
    ts_dispositivo: `${fecha}T06:00:00Z`, municipio_id: 1, lugar: 'BASE',
    km_inicial: 300000, lat: 8.07, lon: -73.22,
  }] }, tCondFS);
}

r = await marcarSalida(fx(47), 1);
verificar('se registra una salida', r.datos.resultados[0].ok, r.datos);
const antesDeBorrar = trayectosDe();

// El administrador borra el PRIMERO de la serie, como pasó en producción.
const primero = db.prepare(
  "SELECT id FROM trayectos WHERE consecutivo = ?").bind(antesDeBorrar[0]).first();
r = await api('DELETE', `/api/trayectos/${primero.id}?definitivo=1`,
  { motivo: 'Usuario de Prueba' }, tokenPrincipal);
verificar('el administrador borra el viaje de prueba', r.estado === 200, r.datos);

// Y ahora la salida siguiente: es justo la que fallaba.
r = await marcarSalida(fx(48), 2);
verificar('tras borrar uno, la SIGUIENTE salida se registra igual',
  r.estado === 200 && r.datos.resultados[0].ok, r.datos);

const despues = trayectosDe();
verificar('el consecutivo no se repite', new Set(despues).size === despues.length, despues);
verificar('y no retrocede: el número borrado deja un hueco, no se reutiliza',
  despues[despues.length - 1] > antesDeBorrar[antesDeBorrar.length - 1],
  `${despues[despues.length - 1]} tras ${antesDeBorrar[antesDeBorrar.length - 1]}`);

// Varias salidas seguidas, como una cola que se vacía al volver la señal.
r = await api('POST', '/api/sync', { marcas: [1, 2, 3].map(i => ({
  local_id: 'lote' + i, hito: 'salida', vehiculo_id: vehiculo,
  conductor_id: personaConductor, fecha_operacion: fx(48 + i),
  ts_dispositivo: `${fx(48 + i)}T06:00:00Z`, municipio_id: 1, lugar: 'BASE',
  km_inicial: 300000, lat: 8.07, lon: -73.22,
})) }, tCondFS);
verificar('un lote de marcas en una sola petición no choca entre sí',
  r.datos.resultados.every(x => x.ok), r.datos.resultados);
const finales = trayectosDe();
verificar('y todos los consecutivos del lote son distintos',
  new Set(finales).size === finales.length, finales.length);

console.log('\n── Período libre en Novedades ────────────────────────────────');
r = await api('GET', '/api/eventos/rango', null, tCoord);
verificar('se puede preguntar desde cuándo hay novedades',
  r.estado === 200 && r.datos.total > 0 && !!r.datos.primera, r.datos);
r = await api('GET', '/api/eventos?desde=2000-01-01&hasta=2100-01-01&limite=1', null, tCoord);
verificar('la consulta de novedades respeta el tope', r.datos.length === 1, r.datos.length);

console.log('\n── Integridad de catálogos ───────────────────────────────────');
r = await api('DELETE', '/api/catalogos/destinos/8', null, tokenPrincipal);
verificar('borrar un destino solo lo desactiva', r.estado === 200 && r.datos.nota, r.datos);
r = await api('GET', `/api/itinerario?desde=${hoy}&hasta=${hoy}`, null, tCoord);
verificar('el itinerario histórico sobrevive al destino desactivado',
  r.estado === 200 && r.datos[0] && r.datos[0].destino === 'HOYO PILÓN', r.datos[0]);

r = await api('PUT', '/api/usuarios/1', { activo: 0 }, tokenPrincipal);
verificar('no deja al sistema sin usuario principal', r.estado === 400, r.datos);


// ═══════════════════════════════════════════════════════════════════════════
// D41 · Lo que pide la coordinación espera al administrador
// ═══════════════════════════════════════════════════════════════════════════
console.log('\n── Solicitudes de aprobación ─────────────────────────────────');

const fAp = fx(80);
r = await api('POST', '/api/itinerario', {
  fecha: fAp, vehiculo_id: vehiculo, municipio_id: 1, destino_nombre: 'EL TARRA',
  tipo_jornada: 'ebs',
}, tCoord);
verificar('la programación de coordinación no se aplica: queda pedida',
  r.estado === 202 && r.datos.pendiente === true && r.datos.solicitud > 0, r.datos);
verificar('y se le dice en castellano qué fue lo que pidió',
  /Programar .* el / .test(r.datos.resumen), r.datos.resumen);
const solPendiente = r.datos.solicitud;

r = await api('GET', `/api/itinerario?desde=${fAp}&hasta=${fAp}`, null, tokenPrincipal);
verificar('ese día sigue SIN programación mientras no se apruebe',
  r.datos.length === 0, r.datos);

r = await api('GET', '/api/solicitudes', null, tokenPrincipal);
verificar('el administrador la ve en su bandeja',
  r.estado === 200 && r.datos.some(x => x.id === solPendiente), r.datos.length);
verificar('con el nombre de quien la pidió',
  (r.datos.find(x => x.id === solPendiente) || {}).solicitante === 'coordina');

r = await api('GET', '/api/solicitudes/conteo', null, tokenPrincipal);
verificar('y el contador del menú las cuenta', r.datos.pendientes >= 1, r.datos);

r = await api('GET', `/api/solicitudes/dias?desde=${fAp}&hasta=${fAp}`, null, tCoord);
verificar('el día sale marcado como pendiente en la matriz',
  r.datos.length === 1 && r.datos[0].vehiculo_id === vehiculo, r.datos);

// Un segundo toque sobre el mismo día no apila una solicitud contradictoria.
r = await api('POST', '/api/itinerario', {
  fecha: fAp, vehiculo_id: vehiculo, tipo_jornada: 'jornada',
}, tCoord);
verificar('un día que ya tiene solicitud no admite otra',
  r.estado === 400 && /esperando aprobación/i.test(r.datos.error), r.datos);

r = await api('POST', `/api/solicitudes/${solPendiente}/aprobar`, {}, tCoord);
verificar('la coordinación NO puede aprobarse a sí misma', r.estado === 403, r.datos);

r = await api('POST', `/api/solicitudes/${solPendiente}/rechazar`, { motivo: 'no' },
              tokenPrincipal);
verificar('rechazar sin explicar no se permite', r.estado === 400, r.datos);

r = await api('POST', `/api/solicitudes/${solPendiente}/aprobar`, {}, tokenPrincipal);
verificar('el administrador la aprueba y SE APLICA',
  r.estado === 200 && r.datos.aplicada === true, r.datos);

r = await api('GET', `/api/itinerario?desde=${fAp}&hasta=${fAp}`, null, tokenPrincipal);
verificar('ahora sí existe la programación', r.datos.length === 1, r.datos);
verificar('y queda firmada por quien la pidió, no por quien la aprobó',
  r.datos[0].creado_por === idCoord, { creado_por: r.datos[0].creado_por, idCoord });

r = await api('POST', `/api/solicitudes/${solPendiente}/aprobar`, {}, tokenPrincipal);
verificar('no se puede aprobar dos veces la misma', r.estado === 400, r.datos);

r = await api('GET', `/api/solicitudes/dias?desde=${fAp}&hasta=${fAp}`, null, tCoord);
verificar('y el día deja de estar marcado como pendiente', r.datos.length === 0, r.datos);

// ── Rechazo ────────────────────────────────────────────────────────────────
const fRech = fx(81);
r = await api('POST', '/api/itinerario', {
  fecha: fRech, vehiculo_id: vehiculo, tipo_jornada: 'ebs',
}, tCoord);
const solRech = r.datos.solicitud;
r = await api('POST', `/api/solicitudes/${solRech}/rechazar`,
              { motivo: 'Ese vehículo está asignado a otra cosa ese día' }, tokenPrincipal);
verificar('rechazar con motivo sí', r.estado === 200, r.datos);
r = await api('GET', `/api/itinerario?desde=${fRech}&hasta=${fRech}`, null, tokenPrincipal);
verificar('lo rechazado no se aplicó', r.datos.length === 0, r.datos);
r = await api('GET', '/api/solicitudes?estado=rechazada', null, tCoord);
verificar('quien la pidió ve por qué se la rechazaron',
  /asignado a otra cosa/.test((r.datos.find(x => x.id === solRech) || {}).motivo || ''), r.datos[0]);

// ── Retirar lo que uno mismo pidió ─────────────────────────────────────────
const fRet = fx(82);
r = await api('POST', '/api/itinerario', {
  fecha: fRet, vehiculo_id: vehiculo, tipo_jornada: 'ebs',
}, tCoord);
const solRet = r.datos.solicitud;
r = await api('DELETE', `/api/solicitudes/${solRet}`, null, tCoord);
verificar('la coordinación puede retirar lo suyo antes de que lo contesten',
  r.estado === 200, r.datos);
r = await api('POST', '/api/itinerario', {
  fecha: fRet, vehiculo_id: vehiculo, tipo_jornada: 'jornada',
}, tCoord);
verificar('y al retirarla el día vuelve a quedar libre para pedir',
  r.estado === 202 && r.datos.pendiente, r.datos);
await api('DELETE', `/api/solicitudes/${r.datos.solicitud}`, null, tCoord);

// ── Lo que ya no se puede aplicar ──────────────────────────────────────────
const fFall = fx(83);
r = await api('POST', '/api/itinerario',
              { fecha: fFall, vehiculo_id: vehiculo, tipo_jornada: 'ebs' }, tokenPrincipal);
const itFall = r.datos.id;
r = await api('DELETE', `/api/itinerario/${itFall}`, { motivo: 'se cancela' }, tCoord);
const solFall = r.datos.solicitud;
await api('DELETE', `/api/itinerario/${itFall}?definitivo=1`, null, tokenPrincipal);
r = await api('POST', `/api/solicitudes/${solFall}/aprobar`, {}, tokenPrincipal);
verificar('aprobar algo que ya no existe falla y lo dice',
  r.estado === 400 && /no se pudo aplicar/i.test(r.datos.error), r.datos);
r = await api('GET', '/api/solicitudes?estado=fallida', null, tokenPrincipal);
verificar('y queda registrada como fallida, no como aprobada',
  r.datos.some(x => x.id === solFall), r.datos.length);

// ── Se vence sola ──────────────────────────────────────────────────────────
const fVence = fx(84);
r = await api('POST', '/api/itinerario',
              { fecha: fVence, vehiculo_id: vehiculo, tipo_jornada: 'ebs' }, tCoord);
const solVence = r.datos.solicitud;
verificar('la solicitud nace con la fecha en que deja de servir',
  r.datos.vence_el === fVence, r.datos);
// Se adelanta el reloj a mano: el día de la operación ya pasó.
db.prepare("UPDATE solicitudes SET vence_el = '2000-01-01' WHERE id = ?")
  .bind(solVence).run();
r = await api('GET', '/api/solicitudes?estado=pendiente', null, tokenPrincipal);
verificar('al pasar su día deja de estar pendiente',
  !r.datos.some(x => x.id === solVence), r.datos.length);
r = await api('GET', '/api/solicitudes?estado=vencida', null, tokenPrincipal);
verificar('y queda como vencida sin respuesta, no borrada',
  r.datos.some(x => x.id === solVence), r.datos.length);
r = await api('POST', `/api/solicitudes/${solVence}/aprobar`, {}, tokenPrincipal);
verificar('una vencida ya no se puede aprobar', r.estado === 400, r.datos);

// ── A quién NO se le pide permiso ──────────────────────────────────────────
r = await api('POST', '/api/itinerario',
              { fecha: fx(85), vehiculo_id: vehiculo, tipo_jornada: 'ebs' }, tokenPrincipal);
verificar('el administrador no se pide permiso a sí mismo',
  r.estado === 200 && r.datos.id > 0, r.datos);
r = await api('POST', '/api/fuera-servicio', {
  vehiculo_id: vehiculo, causa: 'averia', fecha_inicio: hoy,
  descripcion: 'Se varó en la vía',
}, tCondFS);
verificar('el conductor reporta su avería de una: es un hecho, no un permiso',
  r.estado === 200, r.datos);
if (r.datos.id) await api('DELETE', `/api/fuera-servicio/${r.datos.id}`, null, tokenPrincipal);

// ── La bandeja de cada quien ───────────────────────────────────────────────
r = await api('GET', '/api/solicitudes?estado=todas', null, tSinP);
verificar('una coordinación distinta no ve lo que pidió la otra',
  r.estado === 200 && r.datos.length === 0, r.datos.length);
r = await api('GET', '/api/solicitudes?estado=todas', null, tCondFS);
verificar('y el conductor no entra a la bandeja', r.estado === 403, r.estado);

// ── Las rutas de coordinación están todas cubiertas ────────────────────────
// Esta es la comprobación que impide el olvido: cualquier ruta nueva que
// escriba algo y que coordinación pueda llamar tiene que estar en la lista de
// aprobación, o constar aquí como excepción pensada.
const { REQUIERE_APROBACION } = await import('../src/lib.js');

// Existencia: se le pregunta al Worker que está corriendo, no al registro de
// rutas del código fuente — así vale igual para el bundle, que registra las
// suyas en su propia copia del router.
const inexistentes = [];
for (const entrada of REQUIERE_APROBACION) {
  const [m, patron] = entrada.split(' ');
  const q = await api(m, patron.replace(/:(\w+)/g, '99999999'), {}, tokenPrincipal);
  if (q.datos && q.datos.error === 'Ruta no encontrada') inexistentes.push(entrada);
}
verificar('cada ruta de la lista de aprobación existe de verdad',
  inexistentes.length === 0, inexistentes);

// Cobertura: ninguna ruta que escriba y que coordinación pueda llamar se queda
// fuera de la lista sin que alguien lo haya decidido. Es la comprobación que
// evita el olvido silencioso cuando se agregue la ruta número doce.
const { rutasRegistradas } = await import('../src/router.js');
if (rutasRegistradas && rutasRegistradas().length) {       // no aplica al bundle
  // Rutas de escritura que coordinación puede llamar y que a propósito NO
  // piden permiso. Cada una con su razón.
  const EXENTAS = [
    'POST /api/auth/logout',          // su propia sesión
    'POST /api/auth/cambiar-clave',   // su propia clave
    'DELETE /api/solicitudes/:id',    // retirar lo que uno mismo pidió
    // Marcas de campo: registran un HECHO que ya ocurrió, no una decisión
    // sobre lo que se va a pagar. Son del conductor; que coordinación pueda
    // llamarlas viene de antes y se deja como está.
    'POST /api/trayectos/salida',
    'POST /api/trayectos/:id/llegada',
    'POST /api/trayectos/:id/foto',
    'POST /api/sync',
    'POST /api/checklists',
    'POST /api/eventos',              // crear la novedad es el hecho; CAMBIARLA sí pide permiso
  ];
  const sueltas = rutasRegistradas()
    .filter(x => ['POST', 'PUT', 'DELETE'].includes(x.metodo))
    .filter(x => x.roles && x.roles.includes('coordinacion'))
    .map(x => `${x.metodo} ${x.patron}`)
    .filter(e => !REQUIERE_APROBACION.includes(e) && !EXENTAS.includes(e));
  verificar('ninguna ruta de escritura de coordinación se queda sin aprobación',
    sueltas.length === 0, sueltas);
}


// ═══════════════════════════════════════════════════════════════════════════
// D42 · Informe estadístico firmado
// ═══════════════════════════════════════════════════════════════════════════
console.log('\n── Informe estadístico firmado ───────────────────────────────');

r = await api('GET', '/api/informes/firmantes', null, tokenPrincipal);
verificar('la lista de firmantes son los administradores activos',
  r.estado === 200 && r.datos.length >= 1 && r.datos.every(x => !!x.nombre), r.datos);
const firmante = r.datos[0];

r = await api('GET', '/api/informes/firmantes', null, tCoord);
verificar('coordinación no puede ver quién firma', r.estado === 403, r.estado);

r = await api('POST', '/api/informes', {
  desde: '2000-01-01', hasta: '2100-01-01',
  firmantes: [{ usuario_id: firmante.id, rotulo: 'Elaboró y aprobó' }],
  con_anexo: true,
  observaciones: 'Período completo de la prueba.',
}, tokenPrincipal);
verificar('el administrador emite el informe',
  r.estado === 200 && /^INF-\d{4}-\d{6}$/.test(r.datos.consecutivo || ''), r.datos.consecutivo);
const inf1 = r.datos;

verificar('trae los totales de la operación',
  inf1.cifras.totales && inf1.cifras.totales.trayectos > 0, inf1.cifras.totales);
verificar('y la tabla por vehículo', inf1.cifras.por_vehiculo.length > 0);
verificar('y la tabla por conductor', inf1.cifras.por_conductor.length > 0);
verificar('y la calidad del registro, con los anulados aparte',
  inf1.cifras.calidad && inf1.cifras.calidad.total > 0
  && inf1.cifras.calidad.anulados !== undefined, inf1.cifras.calidad);
verificar('y el anexo viaje por viaje, con su consecutivo',
  inf1.cifras.anexo.length > 0 && /^TR-/.test(inf1.cifras.anexo[0].consecutivo),
  inf1.cifras.anexo[0]);

verificar('el firmante lleva nombre y el rótulo que se le puso',
  inf1.firmantes.length === 1 && inf1.firmantes[0].rotulo === 'Elaboró y aprobó'
  && !!inf1.firmantes[0].nombre, inf1.firmantes);

// Las cifras del informe son LAS MISMAS del tablero: una sola fuente.
r = await api('GET', '/api/dashboard?desde=2000-01-01&hasta=2100-01-01', null, tokenPrincipal);
verificar('el informe y el Dashboard dicen exactamente lo mismo',
  r.datos.totales.pagables === inf1.cifras.totales.pagables
  && r.datos.totales.km === inf1.cifras.totales.km
  && r.datos.por_vehiculo.length === inf1.cifras.por_vehiculo.length,
  { tablero: r.datos.totales, informe: inf1.cifras.totales });

// ── Nadie firma a nombre de otro ──────────────────────────────────────────
r = await api('POST', '/api/informes', {
  desde: '2000-01-01', hasta: '2100-01-01',
  firmantes: [{ usuario_id: idCoord, rotulo: 'Aprobó' }],
}, tokenPrincipal);
verificar('coordinación no puede figurar como firmante',
  r.estado === 400 && /no es administrador/i.test(r.datos.error), r.datos);

r = await api('POST', '/api/informes', {
  desde: '2000-01-01', hasta: '2100-01-01',
  firmantes: [{ usuario_id: firmante.id, nombre: 'QUIEN YO DIGA', cargo: 'GERENTE' }],
}, tokenPrincipal);
verificar('el nombre y el cargo salen de la base, no de lo que mande el navegador',
  r.datos.firmantes[0].nombre !== 'QUIEN YO DIGA'
  && r.datos.firmantes[0].cargo !== 'GERENTE', r.datos.firmantes[0]);
const inf2 = r.datos;

verificar('el consecutivo avanza', inf2.consecutivo !== inf1.consecutivo,
  [inf1.consecutivo, inf2.consecutivo]);

r = await api('POST', '/api/informes', {
  desde: '2000-01-01', hasta: '2100-01-01', firmantes: [],
}, tokenPrincipal);
verificar('sin firmante no hay informe', r.estado === 400, r.datos);

r = await api('POST', '/api/informes', {
  desde: '2100-01-01', hasta: '2000-01-01',
  firmantes: [{ usuario_id: firmante.id }],
}, tokenPrincipal);
verificar('un período al revés se rechaza', r.estado === 400, r.datos);

r = await api('POST', '/api/informes', {
  desde: '2000-01-01', hasta: '2100-01-01',
  firmantes: [{ usuario_id: firmante.id }],
}, tCoord);
verificar('coordinación no emite informes', r.estado === 403, r.estado);

// ── Lo firmado no cambia ──────────────────────────────────────────────────
// Esta es la razón de guardar las cifras y no la receta: el papel que está en
// la carpeta y el que sale hoy de la aplicación tienen que ser el mismo.
const kmAntes = inf1.cifras.totales.km;
r = await api('GET', `/api/trayectos?desde=2000-01-01&hasta=2100-01-01&limite=5`,
              null, tokenPrincipal);
const victima = r.datos.find(t => t.estado === 'cerrado');
if (victima) {
  await api('DELETE', `/api/trayectos/${victima.id}`,
            { motivo: 'Prueba de que el informe no cambia' }, tokenPrincipal);
}
r = await api('GET', `/api/informes/${inf1.id}`, null, tokenPrincipal);
verificar('un informe ya emitido no cambia aunque después se anule un viaje',
  r.datos.cifras.totales.km === kmAntes, { antes: kmAntes, ahora: r.datos.cifras.totales.km });
verificar('y se puede volver a descargar entero, con su anexo',
  r.datos.cifras.anexo.length === inf1.cifras.anexo.length
  && r.datos.consecutivo === inf1.consecutivo);
if (victima) {
  await api('POST', `/api/trayectos/${victima.id}/restaurar`, {}, tokenPrincipal);
}

r = await api('GET', '/api/informes', null, tokenPrincipal);
verificar('los informes emitidos quedan listados, el más nuevo primero',
  r.datos.length >= 2 && r.datos[0].consecutivo === inf2.consecutivo, r.datos.map(x => x.consecutivo));

r = await api('GET', '/api/informes/999999', null, tokenPrincipal);
verificar('pedir uno que no existe contesta 404', r.estado === 404, r.estado);

r = await api('GET', '/api/auditoria?limite=200', null, tokenPrincipal);
verificar('emitir un informe queda en la auditoría',
  r.datos.some(x => x.accion === 'emitir' && x.entidad === 'informes'),
  r.datos.slice(0, 3).map(x => `${x.accion} ${x.entidad}`));


// ── Reemitir: el mismo radicado, con los datos de hoy (D43) ───────────────
console.log('\n── Reemitir un informe ───────────────────────────────────────');

r = await api('POST', '/api/informes', {
  desde: '2000-01-01', hasta: '2100-01-01',
  firmantes: [{ usuario_id: firmante.id, rotulo: 'Elaboró' }],
  con_anexo: true, observaciones: 'Primera versión.',
}, tokenPrincipal);
const base = r.datos;
verificar('un informe nace en la versión 1', base.version === 1, base.version);

// Se cambia el mundo: se anula un viaje del período.
r = await api('GET', '/api/trayectos?desde=2000-01-01&hasta=2100-01-01&limite=20',
              null, tokenPrincipal);
const paraAnular = r.datos.find(t => t.estado === 'cerrado');
await api('DELETE', `/api/trayectos/${paraAnular.id}`,
          { motivo: 'Se registró con el vehículo equivocado' }, tokenPrincipal);

r = await api('POST', `/api/informes/${base.id}/reemitir`,
              { motivo: 'corto', firmantes: [{ usuario_id: firmante.id }] }, tokenPrincipal);
verificar('reemitir sin explicar por qué no se permite',
  r.estado === 400 && /por qué se reemite/i.test(r.datos.error), r.datos);

r = await api('POST', `/api/informes/${base.id}/reemitir`, {
  motivo: 'Se anuló un viaje que estaba cargado al vehículo equivocado',
  firmantes: [{ usuario_id: firmante.id, rotulo: 'Elaboró y aprobó' }],
  observaciones: 'Segunda versión, con el viaje anulado descontado.',
}, tokenPrincipal);
verificar('se reemite y queda en la versión 2', r.estado === 200 && r.datos.version === 2, r.datos.version);
const v2 = r.datos;

verificar('CONSERVA el mismo radicado', v2.consecutivo === base.consecutivo,
  [base.consecutivo, v2.consecutivo]);
verificar('y conserva la fecha en que se radicó, no la de hoy', v2.ts === base.ts);
// La fecha de la versión va aparte de la del radicado. Aquí las dos caen en
// el mismo segundo —la prueba corre de un tirón—, así que lo que se comprueba
// es que el campo exista y no sea anterior; que avanza de verdad se ve abajo,
// en la versión archivada, que conserva LA SUYA.
verificar('la versión trae su propia fecha, aparte de la del radicado',
  !!v2.ts_version && v2.ts_version >= base.ts_version, [base.ts_version, v2.ts_version]);
verificar('las cifras se volvieron a calcular: el viaje anulado ya no cuenta',
  v2.cifras.totales.trayectos < base.cifras.totales.trayectos,
  { antes: base.cifras.totales.trayectos, ahora: v2.cifras.totales.trayectos });
verificar('y el anulado aparece contado aparte',
  v2.cifras.calidad.anulados > base.cifras.calidad.anulados,
  { antes: base.cifras.calidad.anulados, ahora: v2.cifras.calidad.anulados });
verificar('el documento dice a qué versión sustituye y por qué',
  v2.sustituye_a === 1 && /vehículo equivocado/.test(v2.motivo_reemision), v2.motivo_reemision);
verificar('el período no cambia al reemitir',
  v2.desde === base.desde && v2.hasta === base.hasta);

// Lo que ya se había firmado sigue estando.
r = await api('GET', `/api/informes/${base.id}/versiones`, null, tokenPrincipal);
verificar('la versión anterior queda archivada, no se pisa',
  r.estado === 200 && r.datos.length === 1 && r.datos[0].version === 1, r.datos);
verificar('con quién la sustituyó y con qué motivo',
  !!r.datos[0].sustituida_por_usuario && /vehículo equivocado/.test(r.datos[0].motivo || ''),
  r.datos[0]);

r = await api('GET', `/api/informes/${base.id}/versiones/1`, null, tokenPrincipal);
verificar('la versión 1 se puede volver a bajar tal cual se firmó',
  r.datos.cifras.totales.trayectos === base.cifras.totales.trayectos
  && r.datos.consecutivo === base.consecutivo && r.datos.version === 1,
  { v1: r.datos.cifras.totales.trayectos, original: base.cifras.totales.trayectos });
verificar('y dice que fue sustituida, y cuándo',
  !!r.datos.sustituida_en && r.datos.sustituida_en >= r.datos.ts_version,
  { ts_version: r.datos.ts_version, sustituida_en: r.datos.sustituida_en });
verificar('la versión archivada conserva SU fecha, no la de la reemisión',
  r.datos.ts_version === base.ts_version, [base.ts_version, r.datos.ts_version]);

r = await api('GET', `/api/informes/${base.id}`, null, tokenPrincipal);
verificar('lo que se baja por defecto es la versión vigente', r.datos.version === 2);

// Una tercera reemisión apila, no reemplaza el historial.
r = await api('POST', `/api/informes/${base.id}/reemitir`, {
  motivo: 'Se restauró el viaje: la anulación fue un error de digitación',
  firmantes: [{ usuario_id: firmante.id }],
}, tokenPrincipal);
verificar('se puede reemitir otra vez y la versión sigue subiendo', r.datos.version === 3);
r = await api('GET', `/api/informes/${base.id}/versiones`, null, tokenPrincipal);
verificar('quedan guardadas las dos versiones anteriores',
  r.datos.length === 2 && r.datos[0].version === 2 && r.datos[1].version === 1,
  r.datos.map(x => x.version));

r = await api('POST', `/api/informes/${base.id}/reemitir`, {
  motivo: 'Un motivo cualquiera que sí es largo',
  firmantes: [{ usuario_id: idCoord }],
}, tokenPrincipal);
verificar('al reemitir tampoco puede firmar quien no es administrador',
  r.estado === 400 && /no es administrador/i.test(r.datos.error), r.datos);

r = await api('POST', `/api/informes/${base.id}/reemitir`, {
  motivo: 'Un motivo cualquiera que sí es largo',
  firmantes: [{ usuario_id: firmante.id }],
}, tCoord);
verificar('y coordinación no reemite', r.estado === 403, r.estado);

r = await api('POST', '/api/informes/999999/reemitir', {
  motivo: 'Un motivo cualquiera que sí es largo',
  firmantes: [{ usuario_id: firmante.id }],
}, tokenPrincipal);
verificar('reemitir uno que no existe contesta 404', r.estado === 404, r.estado);

r = await api('GET', '/api/auditoria?limite=200', null, tokenPrincipal);
verificar('cada reemisión queda en la auditoría',
  r.datos.filter(x => x.accion === 'reemitir' && x.entidad === 'informes').length >= 2,
  r.datos.filter(x => x.accion === 'reemitir').length);

await api('POST', `/api/trayectos/${paraAnular.id}/restaurar`, {}, tokenPrincipal);


// ═══════════════════════════════════════════════════════════════════════════
// Una base vieja se repara sola, y cuando algo falla lo dice
// ═══════════════════════════════════════════════════════════════════════════
console.log('\n── Esquema viejo: se repara y se diagnostica ─────────────────');

{
  // Una base como la de producción: creada antes de que existieran varias
  // columnas, y migrada únicamente por asegurarEsquema.
  const vieja = crearD1();
  const sinColumnas = esquema
    .replace(/CREATE TABLE fuera_servicio[\s\S]*?\n\);\n/, '')
    .replace(/CREATE INDEX idx_fs_[^;]*;\n/g, '')
    .replace(/^ +destino_texto .*\n/m, '')
    .replace(/^ +tripulantes .*\n/m, '')
    .replace(/^ +cargo .*\n/m, '');
  verificar('la base de prueba arranca SIN esas columnas',
    !/destino_texto/.test(sinColumnas)
    && !/^ +tripulantes /m.test(sinColumnas)
    && !/^ +cargo /m.test(sinColumnas));
  vieja.exec(sinColumnas);
  vieja.exec(semilla);

  const envV = { ...env, DB: vieja };
  const apiV = async (metodo, ruta, cuerpo, token) => {
    const req = new Request('https://flota.test' + ruta, {
      method: metodo,
      headers: { 'Content-Type': 'application/json',
                 ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    });
    const res = await worker.fetch(req, envV);
    return { estado: res.status, datos: await res.json() };
  };

  await apiV('POST', '/api/instalar',
    { clave_instalacion: 'InstalacionHRNO2026', usuario: 'jefe', clave: 'ClaveInicial2026' });
  const tv = (await apiV('POST', '/api/auth/login',
    { usuario: 'jefe', clave: 'ClaveInicial2026' })).datos.token;
  const pv = (await apiV('POST', '/api/personas',
    { nombres: 'FABIAN', apellidos: 'ROPERO', es_conductor: 1, cargo: 'CONDUCTOR' }, tv)).datos;
  const vv = (await apiV('POST', '/api/vehiculos', { placa: 'TFT-215' }, tv)).datos;

  // Esto es exactamente lo que reventó en producción: adjudicar escribe en
  // itinerarios.destino_texto, que en una base vieja no existe.
  r = await apiV('POST', '/api/itinerario', {
    fecha: fx(90), vehiculo_id: vv.id, conductor_id: pv.id,
    municipio_id: 2, destino_nombre: 'CONVENCIÓN', tipo_jornada: 'ebs',
  }, tv);
  verificar('adjudicar funciona contra una base vieja: el esquema se repara solo',
    r.estado === 200 && r.datos.id > 0, r.datos);

  // Y las demás columnas que faltaban también quedaron.
  const esq = await apiV('GET', '/api/diag/esquema', null, tv);
  verificar('el diagnóstico de esquema solo lo ve el administrador',
    esq.estado === 200 && !!esq.datos.tablas, esq.estado);
  verificar('la columna que faltaba en itinerarios quedó agregada',
    esq.datos.tablas.itinerarios.includes('destino_texto'),
    esq.datos.tablas.itinerarios);
  verificar('y la de trayectos, y la de personas',
    esq.datos.tablas.trayectos.includes('tripulantes')
    && esq.datos.tablas.personas.includes('cargo'));
  verificar('también creó las tablas que no existían',
    !!esq.datos.tablas.fuera_servicio && !!esq.datos.tablas.solicitudes
    && !!esq.datos.tablas.informes);

  // Cuando algo SÍ falla, el 500 tiene que decir qué fue: sin esto, la
  // pantalla muestra «Error interno del servidor» y no hay por dónde empezar.
  const rota = crearD1();
  rota.exec(esquema.replace(/^\s+destino_texto TEXT,.*$/m, ''));
  rota.exec(semilla);
  // Se le quita a esta base la reparación, para forzar el fallo de verdad.
  const envR = { ...env, DB: {
    prepare: (sql) => /ALTER TABLE itinerarios/.test(sql)
      ? { bind: () => ({ run: async () => {} }), run: async () => {}, first: async () => null,
          all: async () => ({ results: [] }) }
      : rota.prepare(sql),
    exec: (...a) => rota.exec(...a), batch: (...a) => rota.batch(...a),
  } };
  const apiR = async (metodo, ruta, cuerpo, token) => {
    const res = await worker.fetch(new Request('https://flota.test' + ruta, {
      method: metodo,
      headers: { 'Content-Type': 'application/json',
                 ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined }), envR);
    return { estado: res.status, datos: await res.json() };
  };
  await apiR('POST', '/api/instalar',
    { clave_instalacion: 'InstalacionHRNO2026', usuario: 'jefe2', clave: 'ClaveInicial2026' });
  const tr = (await apiR('POST', '/api/auth/login',
    { usuario: 'jefe2', clave: 'ClaveInicial2026' })).datos.token;
  const pr = (await apiR('POST', '/api/personas', { nombres: 'X', es_conductor: 1 }, tr)).datos;
  const vr = (await apiR('POST', '/api/vehiculos', { placa: 'ZZZ-000' }, tr)).datos;
  r = await apiR('POST', '/api/itinerario', {
    fecha: fx(91), vehiculo_id: vr.id, conductor_id: pr.id, tipo_jornada: 'ebs',
  }, tr);
  verificar('un 500 dice en «detalle» cuál es la causa real, no solo «error interno»',
    r.estado === 500 && /destino_texto/.test(r.datos.detalle || ''), r.datos);
}


// ── La base llena se explica, y no tumba lo demás (D46) ───────────────────
// Producción llegó a los 500 MB del plan gratuito de D1 —472 de ellos en
// fotografías de viajes— y D1 empezó a rechazar escrituras. El Worker
// contestaba «Error interno del servidor», que no le dice nada a quien está
// adjudicando desde el teléfono.
console.log('\n── Cuando la base llega a su tope ────────────────────────────');
{
  const llena = crearD1();
  llena.exec(esquema);
  llena.exec(semilla);
  // Se imita a D1: la base contesta a todo menos a lo que escribe.
  const comoD1 = (real) => ({
    prepare: (sql) => {
      const st = real.prepare(sql);
      const revienta = () => { throw new Error('Exceeded maximum DB size.'); };
      const escribe = /^\s*(INSERT|UPDATE|DELETE|CREATE|ALTER)/i.test(sql);
      return {
        bind: (...a) => { const b = st.bind(...a);
          return { run: escribe ? revienta : (...x) => b.run(...x),
                   first: (...x) => b.first(...x), all: (...x) => b.all(...x) }; },
        run: escribe ? revienta : (...x) => st.run(...x),
        first: (...x) => st.first(...x), all: (...x) => st.all(...x),
      };
    },
    exec: (...a) => real.exec(...a), batch: (...a) => real.batch(...a),
  });

  const envLl = { ...env, DB: comoD1(llena) };
  const apiLl = async (metodo, ruta, cuerpo, token) => {
    const res = await worker.fetch(new Request('https://flota.test' + ruta, {
      method: metodo,
      headers: { 'Content-Type': 'application/json',
                 ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: cuerpo ? JSON.stringify(cuerpo) : undefined }), envLl);
    return { estado: res.status, datos: await res.json() };
  };

  // Lo de solo lectura tiene que seguir funcionando: el itinerario se mira
  // mucho más de lo que se escribe, y dejarlo caído sería peor.
  r = await apiLl('GET', '/api/salud');
  verificar('con la base llena, la sonda de salud sigue contestando',
    r.estado === 200 && r.datos.ok, r.datos);
  r = await apiLl('GET', '/api/catalogos');
  verificar('y las consultas de solo lectura también',
    r.estado === 401 || r.estado === 200, r.estado);   // 401: sin sesión, pero llegó

  // Y lo que escribe lo dice con todas sus letras.
  r = await apiLl('POST', '/api/auth/login', { usuario: 'x', clave: 'y' });
  const esperado = await apiLl('POST', '/api/instalar',
    { clave_instalacion: 'InstalacionHRNO2026', usuario: 'z', clave: 'ClaveInicial2026' });
  verificar('al escribir, contesta 507 y no «error interno»',
    esperado.estado === 507, { estado: esperado.estado, error: esperado.datos.error });
  verificar('y el mensaje dice qué pasa y qué hacer',
    /tope de espacio/i.test(esperado.datos.error || '')
    && /fotograf/i.test(esperado.datos.error || ''), esperado.datos.error);
  verificar('el detalle técnico queda, para el diagnóstico',
    /Exceeded maximum DB size/i.test(esperado.datos.detalle || ''), esperado.datos.detalle);
}


// ═══════════════════════════════════════════════════════════════════════════
// D47 · Expediente del período, y liberar el espacio
// ═══════════════════════════════════════════════════════════════════════════
console.log('\n── Expediente del período ────────────────────────────────────');

// Un mes propio, con viajes Y fotografías, para no depender de lo que hayan
// dejado las secciones de arriba: lo que se prueba aquí es justamente qué
// pasa con las fotos.
const diaExp = fx(97);
const mesExp = diaExp.slice(0, 7);
{
  // Vehículo, persona y cuenta propios: a estas alturas del suite los demás
  // conductores arrastran viajes abiertos y sesiones caducadas, y lo que se
  // prueba aquí no tiene nada que ver con eso.
  const pExp = (await api('POST', '/api/personas',
    { nombres: 'ELKIN', apellidos: 'QUINTERO', es_conductor: 1 }, tokenPrincipal)).datos;
  const vExp = (await api('POST', '/api/vehiculos',
    { placa: 'EXP-001', tipo: 'camioneta', conductor_id: pExp.id }, tokenPrincipal)).datos;
  await api('POST', '/api/usuarios', { usuario: 'condexp', clave: 'Conductor2026',
    rol: 'conductor', persona_id: pExp.id }, tokenPrincipal);
  const tExp = (await api('POST', '/api/auth/login',
    { usuario: 'condexp', clave: 'Conductor2026' })).datos.token;

  const sal = await api('POST', '/api/trayectos/salida', {
    vehiculo_id: vExp.id, fecha_operacion: diaExp, municipio_id: 1, lugar: 'BASE',
    km_inicial: 900000, num_tripulantes: 3, tripulantes: 'A, B, C',
    lat: 8.07, lon: -73.22, foto: FOTO,
    ts_dispositivo: `${diaExp}T06:00:00Z`,
  }, tExp);
  verificar('hay un viaje de prueba para el expediente', sal.estado === 200, sal.datos);
  await api('POST', `/api/trayectos/${sal.datos.id}/llegada`, {
    municipio_id: 1, lugar: 'VEREDA', km_final: 900080,
    lat: 8.11, lon: -73.26, foto: FOTO,
  }, tExp);
}

r = await api('GET', '/api/expediente/periodos', null, tokenPrincipal);
verificar('se listan los meses que tienen viajes',
  r.estado === 200 && r.datos.length > 0 && /^\d{4}-\d{2}$/.test(r.datos[0].periodo),
  r.datos.slice(0, 3));

r = await api('GET', '/api/expediente/periodos', null, tCoord);
verificar('coordinación no entra al expediente', r.estado === 403, r.estado);

const unMes = (await api('GET', '/api/expediente/periodos', null, tokenPrincipal))
  .datos.find(p => p.periodo === mesExp);
verificar('el mes de prueba sale en la lista, con sus fotos',
  !!unMes && unMes.fotos >= 2, unMes);

r = await api('GET', `/api/expediente/resumen?periodo=${unMes.periodo}`, null, tokenPrincipal);
verificar('el resumen dice cuántos viajes, cuántas fotos y cuánto pesa',
  r.estado === 200 && r.datos.viajes > 0 && r.datos.bytes_fotos >= 0, r.datos);
verificar('y en cuántas páginas vienen las fotos',
  r.datos.paginas === Math.ceil(r.datos.fotos / r.datos.por_pagina),
  { fotos: r.datos.fotos, paginas: r.datos.paginas });
const resumen = r.datos;

r = await api('GET', '/api/expediente/resumen?periodo=septiembre', null, tokenPrincipal);
verificar('un período mal escrito se rechaza', r.estado === 400, r.datos);

r = await api('GET', `/api/expediente/datos?periodo=${unMes.periodo}`, null, tokenPrincipal);
verificar('los datos del mes traen las seis secciones',
  r.estado === 200 && Array.isArray(r.datos.viajes) && Array.isArray(r.datos.itinerario)
  && Array.isArray(r.datos.novedades) && Array.isArray(r.datos.averias)
  && Array.isArray(r.datos.checklists) && Array.isArray(r.datos.auditoria),
  Object.keys(r.datos));
verificar('los viajes vienen con placa, conductor y coordenadas',
  r.datos.viajes.length > 0 && 'placa' in r.datos.viajes[0]
  && 'conductor' in r.datos.viajes[0] && 'lat_salida' in r.datos.viajes[0],
  Object.keys(r.datos.viajes[0] || {}).slice(0, 8));
const datosMes = r.datos;

// ── Las fotos, por páginas ────────────────────────────────────────────────
let bajadas = 0, vistos = new Set();
for (let p = 0; p < resumen.paginas; p++) {
  const lote = await api('GET', `/api/expediente/fotos?periodo=${unMes.periodo}&pagina=${p}`,
                         null, tokenPrincipal);
  for (const f of lote.datos.fotos) { bajadas++; vistos.add(f.id); }
}
verificar('bajando página por página salen TODAS las fotos, sin repetir',
  bajadas === resumen.fotos && vistos.size === resumen.fotos,
  { bajadas, esperadas: resumen.fotos, distintas: vistos.size });

r = await api('GET', `/api/expediente/fotos?periodo=${unMes.periodo}&pagina=0`,
              null, tokenPrincipal);
verificar('el mes tiene fotografías que archivar', resumen.fotos >= 2, resumen.fotos);
{
  const f = r.datos.fotos[0];
  verificar('cada foto trae con qué nombrarla: viaje, fecha, placa y momento',
    !!f.consecutivo && !!f.fecha_operacion && !!f.placa
    && ['salida', 'llegada'].includes(f.momento), f && { ...f, datos: '...' });
  verificar('y la imagen misma', typeof f.datos === 'string' && f.datos.length > 0);
}

// ── No se libera lo que no se ha descargado ───────────────────────────────
r = await api('POST', '/api/expediente/liberar', {
  periodo: unMes.periodo, confirmacion: unMes.periodo,
  motivo: 'La base llegó a su tope de espacio',
}, tokenPrincipal);
verificar('sin expediente descargado NO se borra ninguna fotografía',
  r.estado === 400 && /descárguelo primero/i.test(r.datos.error || ''), r.datos);

r = await api('POST', '/api/expediente', {
  periodo: unMes.periodo, archivo: `EXPEDIENTE-${unMes.periodo}.zip`,
  viajes: datosMes.viajes.length, fotos: resumen.fotos, bytes_fotos: resumen.bytes_fotos,
}, tokenPrincipal);
verificar('queda constancia de que el expediente se descargó',
  r.estado === 200 && r.datos.id > 0, r.datos);

r = await api('POST', '/api/expediente/liberar', {
  periodo: unMes.periodo, confirmacion: 'si', motivo: 'La base llegó a su tope de espacio',
}, tokenPrincipal);
verificar('hay que escribir el período a mano para confirmar',
  r.estado === 400 && /escriba el período/i.test(r.datos.error || ''), r.datos);

r = await api('POST', '/api/expediente/liberar', {
  periodo: unMes.periodo, confirmacion: unMes.periodo, motivo: 'porque sí',
}, tokenPrincipal);
verificar('y hay que explicar por qué', r.estado === 400 && /mínimo 10/i.test(r.datos.error || ''));

// ── Un expediente incompleto tampoco sirve ────────────────────────────────
{
  await api('POST', '/api/expediente', {
    periodo: unMes.periodo, archivo: 'corto.zip',
    viajes: 1, fotos: resumen.fotos - 1, bytes_fotos: 1,
  }, tokenPrincipal);
  r = await api('POST', '/api/expediente/liberar', {
    periodo: unMes.periodo, confirmacion: unMes.periodo,
    motivo: 'La base llegó a su tope de espacio',
  }, tokenPrincipal);
  verificar('un expediente al que le faltan fotos NO autoriza a borrar',
    r.estado === 400 && /vuelva a descargarlo/i.test(r.datos.error || ''), r.datos);

  // Se vuelve a registrar completo y ahora sí.
  await api('POST', '/api/expediente', {
    periodo: unMes.periodo, archivo: `EXPEDIENTE-${unMes.periodo}.zip`,
    viajes: datosMes.viajes.length, fotos: resumen.fotos, bytes_fotos: resumen.bytes_fotos,
  }, tokenPrincipal);
}

const viajesAntes = (await api('GET',
  `/api/expediente/resumen?periodo=${unMes.periodo}`, null, tokenPrincipal)).datos.viajes;

r = await api('POST', '/api/expediente/liberar', {
  periodo: unMes.periodo, confirmacion: unMes.periodo,
  motivo: 'La base llegó a su tope y el expediente ya está archivado',
}, tokenPrincipal);
verificar('con el expediente completo sí se libera el espacio',
  r.estado === 200 && r.datos.borradas === resumen.fotos, r.datos);

r = await api('GET', `/api/expediente/resumen?periodo=${unMes.periodo}`, null, tokenPrincipal);
verificar('las fotografías ya no están en la base', r.datos.fotos === 0, r.datos.fotos);
verificar('pero los viajes siguen enteros', r.datos.viajes === viajesAntes,
  { antes: viajesAntes, ahora: r.datos.viajes });
verificar('y queda escrito quién lo hizo y por qué',
  !!r.datos.ultimo_expediente?.fotos_liberadas_en
  && /ya está archivado/.test(r.datos.ultimo_expediente?.motivo_liberacion || ''),
  r.datos.ultimo_expediente);

r = await api('GET', `/api/expediente/datos?periodo=${unMes.periodo}`, null, tokenPrincipal);
verificar('los viajes conservan horas, kilómetros y coordenadas',
  r.datos.viajes.length === viajesAntes
  && r.datos.viajes.some(v => v.km_inicial != null || v.lat_salida != null));

r = await api('POST', '/api/expediente/liberar', {
  periodo: unMes.periodo, confirmacion: unMes.periodo,
  motivo: 'La base llegó a su tope y el expediente ya está archivado',
}, tokenPrincipal);
verificar('no se puede liberar dos veces', r.estado === 400 && /ya no tiene/i.test(r.datos.error || ''));

r = await api('GET', '/api/auditoria?limite=200', null, tokenPrincipal);
verificar('descargar y liberar quedan los dos en la auditoría',
  r.datos.some(x => x.accion === 'descargar' && x.entidad === 'expedientes')
  && r.datos.some(x => x.accion === 'liberar' && x.entidad === 'expedientes'),
  r.datos.filter(x => x.entidad === 'expedientes').map(x => x.accion));

console.log('\n═══════════════════════════════════════════════════════════════');
console.log(`  ${pruebas - fallos} de ${pruebas} verificaciones pasaron`);
if (fallos) { console.log(`  ${fallos} FALLARON`); process.exit(1); }
console.log('  Todo correcto.');
