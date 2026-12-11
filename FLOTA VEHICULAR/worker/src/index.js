/**
 * FLOTA VEHICULAR HRNO — punto de entrada del Worker
 *
 * Desarrollado por PascalIA para la ESE Hospital Regional Noroccidental
 * Coordinación de Salud Pública
 *
 * Reglas transversales que la API hace cumplir:
 *   1. La hora de toda marca la pone el servidor, nunca el dispositivo.
 *   2. Solo el rol principal crea usuarios y modifica parámetros.
 *   3. El conductor no puede corregir una marca ya registrada.
 *   4. Todo cambio de itinerario deja rastro visible en itinerario_cambios.
 *   5. Un destino ya usado se desactiva, jamás se borra.
 */

import { resolver, totalRutas } from './router.js';
import { cors, json, ErrorApi, sesionActual, ahora, hashClave, VERSION_API,
         necesitaAprobacion, registrarSolicitud, asegurarEsquema } from './lib.js';

// El sólo hecho de importarlos registra sus rutas en el router.
import './rutas_admin.js';
import './rutas_operacion.js';
import './rutas_fuera_servicio.js';
import './rutas_solicitudes.js';
import './rutas_informes.js';
import './rutas_expediente.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cabecerasCors = cors(request.headers.get('Origin'), env.ORIGENES_PERMITIDOS);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cabecerasCors });
    }

    // Sonda de salud, sin sesión: sirve para verificar el despliegue.
    if (url.pathname === '/api/salud') {
      return json({ ok: true, servicio: 'flota-hrno', version: VERSION_API,
                    rutas: totalRutas(), ts: ahora() }, 200, cabecerasCors);
    }

    // Diagnóstico: prueba cada pieza por separado y dice cuál falla.
    // No expone secretos, solo si están definidos.
    if (url.pathname === '/api/diag') {
      return diagnostico(env, cabecerasCors);
    }

    // Creación del primer usuario principal. Solo funciona si la tabla de
    // usuarios está vacía y quien llama conoce el secreto CLAVE_ADMIN_INICIAL,
    // que vive fuera del repositorio. Después de eso queda inerte para siempre.
    if (url.pathname === '/api/instalar' && request.method === 'POST') {
      // Dentro del mismo traductor de errores que el resto: si falla —la base
      // llena, por ejemplo— tiene que contestar un JSON con su explicación y
      // sus cabeceras CORS, no dejar que el error salga crudo y que Cloudflare
      // conteste su propia página.
      try { return await instalar(request, env, cabecerasCors); }
      catch (e) { return falloInterno(e, cabecerasCors); }
    }

    const encontrada = resolver(request.method, url.pathname);
    if (!encontrada) {
      return json({ error: 'Ruta no encontrada', ruta: url.pathname }, 404, cabecerasCors);
    }

    try {
      let sesion = null;
      if (encontrada.roles) {
        sesion = await sesionActual(env.DB, request);
        if (!sesion) throw new ErrorApi(401, 'Sesión no válida o expirada');
        if (!encontrada.roles.includes(sesion.rol)) {
          throw new ErrorApi(403, 'Su rol no permite esta acción');
        }
      }

      // El esquema se revisa AQUÍ, antes de cualquier manejador.
      //
      // Antes se revisaba de rebote, porque recalcularDia preguntaba por los
      // días fuera de servicio y eso llamaba a asegurarEsquema. Así, una ruta
      // que no pasara por ahí corría contra la base sin migrar: adjudicar un
      // desplazamiento escribe en itinerarios ANTES de recalcular el día, y en
      // producción reventaba con «Error interno del servidor» sin decir por
      // qué. La migración no puede depender de por dónde entre la petición.
      //
      // Cuesta una consulta al WeakSet por petición: el trabajo de verdad se
      // hace una sola vez por isolate.
      //
      // Y va envuelto: migrar es un apaño, no el trabajo. Si falla —y falla,
      // por ejemplo, cuando la base llegó a su tope de tamaño, porque entonces
      // D1 tampoco deja crear tablas ni columnas— no puede dejar sin contestar
      // a TODAS las rutas, incluidas las de solo lectura, que funcionan
      // perfectamente. Cada manejador fallará por su cuenta si de verdad le
      // falta algo, y con su propio mensaje.
      try { await asegurarEsquema(env.DB); }
      catch (e) { console.error('No se pudo revisar el esquema:', e && e.message || e); }

      let cuerpo = {};
      if (request.method === 'POST' || request.method === 'PUT' || request.method === 'DELETE') {
        const texto = await request.text();
        if (texto) {
          try { cuerpo = JSON.parse(texto); }
          catch { throw new ErrorApi(400, 'El cuerpo de la petición no es JSON válido'); }
        }
      }

      // Lo que pide la coordinación NO se aplica: se guarda y espera al
      // administrador (D41). Se intercepta aquí, en el único sitio por el que
      // pasan todas las rutas, y no dentro de cada manejador: una ruta nueva
      // que se olvidara de pedir permiso sería una puerta abierta, y el olvido
      // no se vería hasta que alguien lo usara.
      if (necesitaAprobacion(sesion, request.method, encontrada.patron)) {
        const pendiente = await registrarSolicitud(env.DB, sesion, {
          metodo: request.method, patron: encontrada.patron,
          ruta: url.pathname + url.search, params: encontrada.params, cuerpo, url,
        });
        return json(pendiente, 202, cabecerasCors);
      }

      const resultado = await encontrada.manejador({
        db: env.DB, env, sesion, cuerpo, params: encontrada.params, url, request,
      });
      return json(resultado === undefined ? { ok: true } : resultado, 200, cabecerasCors);

    } catch (e) {
      if (e instanceof ErrorApi) {
        return json({ error: e.message }, e.status, cabecerasCors);
      }
      return falloInterno(e, cabecerasCors);
    }
  },
};

/**
 * Traduce a algo legible lo que la base contesta cuando algo sale mal.
 *
 * Quien lo lee está adjudicando un desplazamiento desde el teléfono, no
 * leyendo registros: el mensaje tiene que decirle qué pasó y qué hacer. El
 * texto técnico va aparte, en `detalle`, para el diagnóstico.
 */
function falloInterno(e, cabecerasCors) {
  {
      const m = String(e && e.message || e);
      if (m.includes('UNIQUE constraint failed')) {
        return json({ error: 'Ya existe un registro con esos datos', detalle: m },
                    409, cabecerasCors);
      }
      if (m.includes('FOREIGN KEY constraint failed')) {
        return json({ error: 'El registro referenciado no existe', detalle: m },
                    400, cabecerasCors);
      }
      // La base llena. D1 lo dice en inglés y de varias formas; quien lo lee
      // es quien está adjudicando desde el teléfono, y «Error interno del
      // servidor» no le dice qué hacer. Casi todo el espacio se va en las
      // fotografías de los viajes, así que el mensaje apunta ahí.
      if (/exceeded maximum db size|database or disk is full|SQLITE_FULL/i.test(m)) {
        return json({
          error: 'La base de datos llegó a su tope de espacio y no admite más registros. '
               + 'Avise a la Coordinación: hay que liberar espacio —casi todo lo ocupan '
               + 'las fotografías de los viajes— o ampliar el plan.',
          detalle: m,
        }, 507, cabecerasCors);
      }
      console.error('Error no controlado:', m);
      // Se incluye el mensaje: es una herramienta institucional interna y sin
      // él cada fallo cuesta un viaje de ida y vuelta para diagnosticarlo.
      return json({ error: 'Error interno del servidor', detalle: m }, 500, cabecerasCors);
  }
}

/**
 * Instalación inicial. Deliberadamente irrepetible: en cuanto existe un usuario
 * queda cerrada, para que nadie pueda crearse un administrador más adelante.
 */
async function instalar(request, env, cabeceras) {
  const existentes = await env.DB.prepare('SELECT COUNT(*) AS n FROM usuarios').first();
  if (existentes && existentes.n > 0) {
    return json({ error: 'El sistema ya está instalado' }, 409, cabeceras);
  }
  if (!env.CLAVE_ADMIN_INICIAL) {
    return json({ error: 'Falta configurar el secreto CLAVE_ADMIN_INICIAL' }, 500, cabeceras);
  }

  let cuerpo = {};
  try { cuerpo = JSON.parse(await request.text() || '{}'); } catch { /* cuerpo vacío */ }
  if (cuerpo.clave_instalacion !== env.CLAVE_ADMIN_INICIAL) {
    return json({ error: 'Clave de instalación incorrecta' }, 403, cabeceras);
  }

  const usuario = (cuerpo.usuario || 'admin').trim().toLowerCase();
  const clave = cuerpo.clave || env.CLAVE_ADMIN_INICIAL;

  const r = await env.DB.prepare(`
    INSERT INTO usuarios (usuario, correo, clave_hash, rol, activo,
                          debe_cambiar_clave, creado_en)
    VALUES (?,?,?, 'principal', 1, 1, ?)`)
    .bind(usuario, cuerpo.correo || null, await hashClave(clave), ahora()).run();

  await env.DB.prepare(`
    INSERT INTO auditoria (ts, usuario_id, rol, accion, entidad, entidad_id)
    VALUES (?,?, 'principal', 'crear', 'usuarios', ?)`)
    .bind(ahora(), r.meta.last_row_id, r.meta.last_row_id).run();

  return json({
    ok: true,
    usuario,
    id: r.meta.last_row_id,
    nota: 'Debe cambiar la clave en el primer ingreso',
  }, 200, cabeceras);
}

/**
 * Reporta el estado de cada dependencia del Worker: el enlace con la base, una
 * consulta real, los secretos definidos (solo si existen, nunca su valor) y si
 * el runtime acepta PBKDF2 con distintos números de iteraciones.
 */
async function diagnostico(env, cabeceras) {
  const r = {
    ts: ahora(),
    version: VERSION_API,
    enlace_db: !!env.DB,
    origenes_permitidos: env.ORIGENES_PERMITIDOS || null,
    horas_sesion: env.HORAS_SESION || null,
    clave_instalacion_definida: !!env.CLAVE_ADMIN_INICIAL,
  };

  if (env.DB) {
    try {
      const f = await env.DB.prepare('SELECT COUNT(*) AS n FROM usuarios').first();
      r.consulta_db = 'ok';
      r.usuarios_registrados = f.n;
    } catch (e) {
      r.consulta_db = 'FALLA: ' + (e && e.message || e);
    }
  } else {
    r.consulta_db = 'FALLA: no hay enlace llamado DB';
  }

  r.pbkdf2 = {};
  for (const iter of [1000, 50000, 100000, 120000, 250000]) {
    try {
      await hashClave('prueba', new Uint8Array(16), iter);
      r.pbkdf2[iter] = 'ok';
    } catch (e) {
      r.pbkdf2[iter] = 'FALLA: ' + (e && e.message || e);
    }
  }

  return json(r, 200, cabeceras);
}
