/**
 * FLOTA VEHICULAR HRNO — expediente del período (D47)
 *
 * Desarrollado por PascalIA para la ESE Hospital Regional Noroccidental
 * Coordinación de Salud Pública
 *
 * Un mes entero, con TODO: los viajes, lo programado, las novedades, las
 * averías, los checklists, la auditoría y —lo que de verdad pesa— las
 * fotografías de cada salida y cada llegada.
 *
 * Existe por dos razones que van juntas:
 *
 *   1. Es el soporte completo de la cuenta de cobro de ese mes. Un ZIP que se
 *      archiva, se graba en un disco y se entrega si alguien audita.
 *   2. Es lo que permite liberar la base. Las fotografías se comieron 472 de
 *      los 500 MB que da D1 en el plan gratuito, y borrarlas sin tenerlas
 *      guardadas sería destruir el soporte de un pago. Con el expediente
 *      descargado, borrarlas deja de ser una pérdida.
 *
 * Las fotos se entregan por páginas, nunca de un golpe: D1 rechaza un
 * resultado de más de 50 MB y un mes son unos 130.
 */

import { ruta } from './router.js';
import {
  ahora, malaPeticion, auditar, asegurarEsquema,
} from './lib.js';

/** Fotos por página. A 327 KB de media son unos 5 MB por petición. */
const POR_PAGINA = 15;

const esPeriodo = (p) => /^\d{4}-\d{2}$/.test(String(p || ''));
/** Primer y último día del mes, como los guarda la base. */
const rango = (periodo) => [`${periodo}-01`, `${periodo}-31`];

/**
 * Qué hay en ese mes y cuánto pesa.
 *
 * Se consulta ANTES de empezar: bajar 130 MB sin avisar, desde un teléfono y
 * con datos del plan, sería una mala sorpresa.
 */
ruta('GET', '/api/expediente/resumen', async ({ db, url }) => {
  await asegurarEsquema(db);
  const periodo = url.searchParams.get('periodo');
  if (!esPeriodo(periodo)) throw malaPeticion('El período va como AAAA-MM');
  const [desde, hasta] = rango(periodo);

  const t = await db.prepare(`
    SELECT COUNT(*) AS viajes,
           SUM(CASE WHEN estado = 'cerrado' THEN 1 ELSE 0 END) AS cerrados,
           SUM(CASE WHEN estado = 'anulado' THEN 1 ELSE 0 END) AS anulados
      FROM trayectos WHERE fecha_operacion BETWEEN ? AND ?`).bind(desde, hasta).first();

  const f = await db.prepare(`
    SELECT COUNT(*) AS fotos, IFNULL(SUM(LENGTH(ft.datos)), 0) AS bytes
      FROM trayecto_fotos ft JOIN trayectos t ON t.id = ft.trayecto_id
     WHERE t.fecha_operacion BETWEEN ? AND ?`).bind(desde, hasta).first();

  const i = await db.prepare(
    "SELECT COUNT(*) AS n FROM itinerarios WHERE fecha BETWEEN ? AND ?")
    .bind(desde, hasta).first();

  // Lo que ya se descargó de este período, y si ya se liberó su espacio.
  const e = await db.prepare(`
    SELECT x.*, u.usuario AS generado_por_usuario, ul.usuario AS liberado_por_usuario
      FROM expedientes x
      LEFT JOIN usuarios u  ON u.id = x.generado_por
      LEFT JOIN usuarios ul ON ul.id = x.fotos_liberadas_por
     WHERE x.periodo = ? ORDER BY x.ts DESC LIMIT 1`).bind(periodo).first();

  return {
    periodo, desde, hasta,
    viajes: (t && t.viajes) || 0,
    cerrados: (t && t.cerrados) || 0,
    anulados: (t && t.anulados) || 0,
    itinerarios: (i && i.n) || 0,
    fotos: (f && f.fotos) || 0,
    bytes_fotos: (f && f.bytes) || 0,
    por_pagina: POR_PAGINA,
    paginas: Math.ceil(((f && f.fotos) || 0) / POR_PAGINA),
    ultimo_expediente: e || null,
  };
}, ['principal']);

/** Los meses que tienen algo, para no hacer escoger a ciegas. */
ruta('GET', '/api/expediente/periodos', async ({ db }) => {
  await asegurarEsquema(db);
  const r = await db.prepare(`
    SELECT substr(t.fecha_operacion, 1, 7) AS periodo,
           COUNT(*) AS viajes,
           (SELECT COUNT(*) FROM trayecto_fotos ft JOIN trayectos t2 ON t2.id = ft.trayecto_id
             WHERE substr(t2.fecha_operacion, 1, 7) = substr(t.fecha_operacion, 1, 7)) AS fotos
      FROM trayectos t
     GROUP BY periodo ORDER BY periodo DESC`).all();
  const ex = await db.prepare(`
    SELECT periodo, MAX(ts) AS ts, MAX(fotos_liberadas_en) AS liberado
      FROM expedientes GROUP BY periodo`).all();
  const porPeriodo = new Map(ex.results.map(x => [x.periodo, x]));
  return r.results.map(x => ({
    ...x,
    descargado_en: porPeriodo.get(x.periodo)?.ts || null,
    liberado_en: porPeriodo.get(x.periodo)?.liberado || null,
  }));
}, ['principal']);

/**
 * Todo lo que NO son fotos: los datos del período, en una sola petición.
 *
 * Son unos pocos megas aun en el mes más cargado, así que no hace falta
 * paginarlo. Las fotos van aparte, que es lo que pesa.
 */
ruta('GET', '/api/expediente/datos', async ({ db, url }) => {
  await asegurarEsquema(db);
  const periodo = url.searchParams.get('periodo');
  if (!esPeriodo(periodo)) throw malaPeticion('El período va como AAAA-MM');
  const [desde, hasta] = rango(periodo);

  const viajes = await db.prepare(`
    SELECT t.*, v.placa, v.tipo AS tipo_vehiculo,
           TRIM(p.nombres || ' ' || IFNULL(p.apellidos,'')) AS conductor,
           ms.nombre AS municipio_salida, ml.nombre AS municipio_llegada,
           (SELECT COUNT(*) FROM trayecto_fotos f WHERE f.trayecto_id = t.id) AS num_fotos,
           ua.usuario AS anulado_por_usuario
      FROM trayectos t
      LEFT JOIN vehiculos v ON v.id = t.vehiculo_id
      LEFT JOIN personas p ON p.id = t.conductor_id
      LEFT JOIN cat_municipios ms ON ms.id = t.municipio_salida_id
      LEFT JOIN cat_municipios ml ON ml.id = t.municipio_llegada_id
      LEFT JOIN usuarios ua ON ua.id = t.anulado_por
     WHERE t.fecha_operacion BETWEEN ? AND ?
     ORDER BY t.fecha_operacion, t.ts_salida`).bind(desde, hasta).all();

  const itinerario = await db.prepare(`
    SELECT i.*, v.placa, TRIM(p.nombres || ' ' || IFNULL(p.apellidos,'')) AS conductor,
           m.nombre AS municipio, IFNULL(d.nombre, i.destino_texto) AS destino,
           u.usuario AS creado_por_usuario
      FROM itinerarios i
      LEFT JOIN vehiculos v ON v.id = i.vehiculo_id
      LEFT JOIN personas p ON p.id = i.conductor_id
      LEFT JOIN cat_municipios m ON m.id = i.municipio_id
      LEFT JOIN cat_destinos d ON d.id = i.destino_id
      LEFT JOIN usuarios u ON u.id = i.creado_por
     WHERE i.fecha BETWEEN ? AND ? ORDER BY i.fecha, v.placa`).bind(desde, hasta).all();

  const novedades = await db.prepare(`
    SELECT e.*, v.placa, TRIM(p.nombres || ' ' || IFNULL(p.apellidos,'')) AS reporta,
           m.nombre AS municipio
      FROM eventos e
      LEFT JOIN vehiculos v ON v.id = e.vehiculo_id
      LEFT JOIN personas p ON p.id = e.persona_id
      LEFT JOIN cat_municipios m ON m.id = e.municipio_id
     WHERE date(e.ts_evento) BETWEEN ? AND ? ORDER BY e.ts_evento`).bind(desde, hasta).all();

  // Un período fuera de servicio puede empezar antes del mes y seguir después:
  // entra si se solapa con el mes, no solo si empieza dentro.
  const averias = await db.prepare(`
    SELECT fs.*, v.placa, u.usuario AS registrado_por_usuario
      FROM fuera_servicio fs
      LEFT JOIN vehiculos v ON v.id = fs.vehiculo_id
      LEFT JOIN usuarios u ON u.id = fs.registrado_por
     WHERE fs.fecha_inicio <= ? AND (fs.fecha_fin IS NULL OR fs.fecha_fin >= ?)
     ORDER BY fs.fecha_inicio`).bind(hasta, desde).all();

  const checklists = await db.prepare(`
    SELECT c.id, c.vehiculo_id, v.placa, c.trayecto_id, t.consecutivo, c.ts, c.completo,
           (SELECT group_concat(i.item || '=' || i.estado, ' | ')
              FROM checklist_items i WHERE i.checklist_id = c.id) AS detalle
      FROM checklists c
      LEFT JOIN vehiculos v ON v.id = c.vehiculo_id
      LEFT JOIN trayectos t ON t.id = c.trayecto_id
     WHERE date(c.ts) BETWEEN ? AND ? ORDER BY c.ts`).bind(desde, hasta).all();

  const auditoria = await db.prepare(`
    SELECT a.ts, a.accion, a.entidad, a.entidad_id, a.rol, a.valor_despues,
           u.usuario, TRIM(IFNULL(p.nombres,'') || ' ' || IFNULL(p.apellidos,'')) AS nombre
      FROM auditoria a
      LEFT JOIN usuarios u ON u.id = a.usuario_id
      LEFT JOIN personas p ON p.id = u.persona_id
     WHERE date(a.ts) BETWEEN ? AND ? ORDER BY a.ts`).bind(desde, hasta).all();

  return {
    periodo, desde, hasta,
    viajes: viajes.results,
    itinerario: itinerario.results,
    novedades: novedades.results,
    averias: averias.results,
    checklists: checklists.results,
    auditoria: auditoria.results,
  };
}, ['principal']);

/**
 * Las fotografías, por páginas.
 *
 * De un golpe serían unos 130 MB y D1 rechaza cualquier resultado de más de
 * 50. Van ordenadas por viaje y momento, siempre igual, para que la descarga
 * se pueda reanudar en la página donde se cortó.
 */
ruta('GET', '/api/expediente/fotos', async ({ db, url }) => {
  await asegurarEsquema(db);
  const periodo = url.searchParams.get('periodo');
  if (!esPeriodo(periodo)) throw malaPeticion('El período va como AAAA-MM');
  const pagina = Math.max(Number(url.searchParams.get('pagina')) || 0, 0);
  const [desde, hasta] = rango(periodo);

  const r = await db.prepare(`
    SELECT ft.id, ft.momento, ft.mime, ft.datos, ft.bytes, ft.lat, ft.lon, ft.ts,
           t.consecutivo, t.fecha_operacion, v.placa,
           TRIM(p.nombres || ' ' || IFNULL(p.apellidos,'')) AS conductor
      FROM trayecto_fotos ft
      JOIN trayectos t ON t.id = ft.trayecto_id
      LEFT JOIN vehiculos v ON v.id = t.vehiculo_id
      LEFT JOIN personas p ON p.id = t.conductor_id
     WHERE t.fecha_operacion BETWEEN ? AND ?
     ORDER BY t.fecha_operacion, t.id, ft.momento
     LIMIT ? OFFSET ?`).bind(desde, hasta, POR_PAGINA, pagina * POR_PAGINA).all();
  return { periodo, pagina, por_pagina: POR_PAGINA, fotos: r.results };
}, ['principal']);

/**
 * Dejar constancia de que el expediente se descargó.
 *
 * Es lo que después autoriza a liberar el espacio. Se registra lo que de
 * verdad se bajó —cuántas fotos y cuántos bytes—, no lo que había: si la
 * descarga se cortó a la mitad, el número lo dice.
 */
ruta('POST', '/api/expediente', async ({ db, sesion, cuerpo }) => {
  await asegurarEsquema(db);
  const periodo = String(cuerpo.periodo || '');
  if (!esPeriodo(periodo)) throw malaPeticion('El período va como AAAA-MM');

  const r = await db.prepare(`
    INSERT INTO expedientes (periodo, ts, generado_por, archivo, viajes, fotos, bytes_fotos)
    VALUES (?,?,?,?,?,?,?)`)
    .bind(periodo, ahora(), sesion.id, String(cuerpo.archivo || '').slice(0, 160),
          Number(cuerpo.viajes) || 0, Number(cuerpo.fotos) || 0,
          Number(cuerpo.bytes_fotos) || 0).run();

  await auditar(db, sesion, 'descargar', 'expedientes', r.meta.last_row_id, null,
                { periodo, fotos: Number(cuerpo.fotos) || 0 });
  return { id: r.meta.last_row_id, periodo };
}, ['principal']);

/** Los expedientes descargados, con lo que se liberó de cada uno. */
ruta('GET', '/api/expediente', async ({ db }) => {
  await asegurarEsquema(db);
  const r = await db.prepare(`
    SELECT x.*, u.usuario AS generado_por_usuario, ul.usuario AS liberado_por_usuario
      FROM expedientes x
      LEFT JOIN usuarios u  ON u.id = x.generado_por
      LEFT JOIN usuarios ul ON ul.id = x.fotos_liberadas_por
     ORDER BY x.ts DESC LIMIT 100`).all();
  return r.results;
}, ['principal']);

/**
 * Borrar las fotografías de un período que YA se descargó.
 *
 * Esto destruye el soporte que está en la base, así que las condiciones son
 * duras y las hace cumplir el servidor, no la pantalla:
 *
 *   · tiene que existir un expediente descargado de ese período;
 *   · ese expediente tiene que traer TODAS las fotos que hay hoy —si entre la
 *     descarga y ahora se registraron más viajes, el expediente está
 *     incompleto y hay que volver a bajarlo—;
 *   · el motivo es obligatorio;
 *   · y hay que escribir el período a mano, para que no se borre otro mes de
 *     un clic mal dado.
 *
 * Los viajes NO se tocan: quedan sus horas, sus kilómetros, sus coordenadas y
 * su consecutivo. Lo único que se va son las imágenes.
 */
ruta('POST', '/api/expediente/liberar', async ({ db, sesion, cuerpo }) => {
  await asegurarEsquema(db);
  const periodo = String(cuerpo.periodo || '');
  if (!esPeriodo(periodo)) throw malaPeticion('El período va como AAAA-MM');
  if (String(cuerpo.confirmacion || '') !== periodo) {
    throw malaPeticion(`Para confirmar, escriba el período tal cual: ${periodo}`);
  }
  const motivo = String(cuerpo.motivo || '').trim();
  if (motivo.length < 10) {
    throw malaPeticion('Escriba por qué se libera el espacio (mínimo 10 letras)');
  }

  const exp = await db.prepare(
    'SELECT * FROM expedientes WHERE periodo = ? ORDER BY ts DESC LIMIT 1')
    .bind(periodo).first();
  if (!exp) {
    throw malaPeticion(
      `No hay expediente descargado de ${periodo}. Descárguelo primero: las `
      + 'fotografías son el soporte de un pago y no se borran sin tenerlas guardadas.');
  }

  const [desde, hasta] = rango(periodo);
  const hoy = await db.prepare(`
    SELECT COUNT(*) AS n, IFNULL(SUM(LENGTH(ft.datos)), 0) AS bytes
      FROM trayecto_fotos ft JOIN trayectos t ON t.id = ft.trayecto_id
     WHERE t.fecha_operacion BETWEEN ? AND ?`).bind(desde, hasta).first();

  if (!hoy.n) throw malaPeticion('Ese período ya no tiene fotografías en la base');
  if (exp.fotos < hoy.n) {
    throw malaPeticion(
      `El expediente de ${periodo} trae ${exp.fotos} fotografía(s) y hoy hay ${hoy.n}: `
      + 'se registraron más viajes después de descargarlo. Vuelva a descargarlo '
      + 'antes de liberar el espacio.');
  }

  const r = await db.prepare(`
    DELETE FROM trayecto_fotos
     WHERE trayecto_id IN (SELECT id FROM trayectos
                            WHERE fecha_operacion BETWEEN ? AND ?)`)
    .bind(desde, hasta).run();
  const borradas = (r.meta && r.meta.changes) || hoy.n;

  await db.prepare(`
    UPDATE expedientes SET fotos_liberadas = ?, fotos_liberadas_en = ?,
                           fotos_liberadas_por = ?, motivo_liberacion = ?
     WHERE id = ?`).bind(borradas, ahora(), sesion.id, motivo, exp.id).run();

  await auditar(db, sesion, 'liberar', 'expedientes', exp.id,
                { fotos: hoy.n, bytes: hoy.bytes },
                { periodo, borradas, motivo });

  return {
    ok: true, periodo, borradas,
    mb_liberados: Math.round((hoy.bytes / 1048576) * 10) / 10,
  };
}, ['principal']);
