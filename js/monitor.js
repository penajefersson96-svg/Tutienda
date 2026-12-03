/* =========================================================
   MONITOR - Detecta errores dentro del sistema
   Se carga PRIMERO (antes que todos los demás archivos) para
   poder ver también los fallos al arrancar.

   Qué hace:
   1. Anota los errores que ocurran (de código, de archivos que no
      cargan, de seguridad, de datos dañados) en un registro que se
      queda en el teléfono. Nunca guarda datos del negocio.
   2. Si la app no termina de cargar, muestra un aviso con botones
      para reintentar o reparar los archivos (sin tocar los datos).
   3. "Diagnóstico" (en Ajustes): revisa que todo esté bien y genera
      un informe corto que se puede copiar y mandar por WhatsApp.
   4. ENVÍO AL SOPORTE: cuando hay internet, manda cada error nuevo
      (sin datos del negocio) a un Formulario de Google tuyo. Las
      respuestas caen en una hoja de cálculo. La persona que usa la app
      NO ve nada: el envío es silencioso.

   Está escrito en JavaScript sencillo a propósito, para que funcione
   incluso en teléfonos viejos donde el resto de la app falle.
   ========================================================= */

var Monitor = (function () {
  // ----- A DÓNDE SE ENVÍAN LOS ERRORES (ver instrucciones) -----
  // FORM:  la dirección del formulario terminada en /formResponse
  // CAMPO: el código de la pregunta, ej.: 'entry.1234567890'
  var ENVIO = {
    FORM: 'https://docs.google.com/forms/d/e/1FAIpQLSeYa8Y3nlwG-VPoVxkpPab4kwr3JS_9jQw4UVZwrLVZFBXy1w/formResponse',
    CAMPO: 'entry.1489366415',
    MAX_DIA: 20            // tope de envíos por teléfono al día
  };
  // Mientras pruebas, la persona ve un aviso corto con el código del error.
  // Cuando quieras que NO vean nada, cambia esto a false (el envío a tu hoja sigue igual).
  var AVISAR_USUARIO = true;
  var MOSTRAR_BANDA = true;  // aviso "tarda en abrir" (solo si la app no llega a cargar)

  var CLAVE = 'mon_errores';        // fuera del prefijo de datos: no entra a los respaldos
  var MAX = 40;
  var inicio = Date.now();
  var VERSION = '';

  function leer() {
    try { return JSON.parse(localStorage.getItem(CLAVE)) || []; } catch (e) { return []; }
  }
  function guardar(l) {
    try { localStorage.setItem(CLAVE, JSON.stringify(l.slice(-MAX))); } catch (e) { /* sin espacio: se ignora */ }
  }

  // Deja solo el nombre del archivo y la línea (sin direcciones completas)
  function corto(t) {
    return String(t == null ? '' : t)
      .replace(/https?:\/\/[^\s)'"]*\//g, '')
      .replace(/\s+/g, ' ')
      .slice(0, 220);
  }

  function registrar(tipo, mensaje, donde, extra) {
    try {
      var msg = corto(mensaje), dnd = corto(donde);
      var l = leer(), ahora = new Date().toISOString(), hallado = null, i;
      for (i = 0; i < l.length; i++) {
        if (l[i].tipo === tipo && l[i].msg === msg && l[i].donde === dnd) { hallado = l[i]; break; }
      }
      if (hallado) { hallado.n = (hallado.n || 1) + 1; hallado.ult = ahora; }
      else l.push({ tipo: tipo, msg: msg, donde: dnd, extra: corto(extra || ''), n: 1, t: ahora, ult: ahora });
      guardar(l);
      if (tipo === 'error') { programarEnvio(); avisarUsuario(codigoError(msg, dnd)); }
    } catch (e) { /* el monitor nunca debe dar error */ }
  }

  // Código corto del error (el mismo error siempre da el mismo código), ej.: E-4F2A
  function codigoError(msg, donde) {
    var t = msg + '|' + donde, h = 5381, i;
    for (i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) >>> 0;
    return 'E-' + ('0000' + (h & 0xffff).toString(16).toUpperCase()).slice(-4);
  }

  // Aviso corto para quien usa la app (se apaga con AVISAR_USUARIO = false)
  var yaAvisados = {}, nAvisos = 0;
  function avisarUsuario(cod) {
    if (!AVISAR_USUARIO || yaAvisados[cod] || nAvisos >= 3) return;
    yaAvisados[cod] = 1; nAvisos++;
    setTimeout(function () {
      try {
        if (typeof UI === 'undefined' || !UI.toast) return;
        UI.toast('Se registró un error (' + cod + ').' + (envioActivo() ? ' El soporte ya fue avisado.' : ''), 'error');
      } catch (e) { /* nada */ }
    }, 600);
  }

  /* ---------- Captura automática ---------- */
  window.addEventListener('error', function (e) {
    var t = e.target;
    if (t && t !== window && (t.src || t.href)) {              // un archivo que no cargó
      if (t.tagName !== 'SCRIPT' && t.tagName !== 'LINK') return;   // imágenes sueltas: se ignoran
      var propio = String(t.src || t.href).indexOf(location.origin) === 0;
      registrar(propio ? 'error' : 'aviso', 'No cargó el archivo ' + corto(t.src || t.href).split('?')[0], t.tagName);
      return;
    }
    registrar('error', e.message || 'Error', (e.filename ? corto(e.filename).split('?')[0] : '') + ':' + (e.lineno || 0) + ':' + (e.colno || 0),
      e.error && e.error.stack ? e.error.stack.split('\n').slice(1, 3).join(' | ') : '');
  }, true);

  window.addEventListener('unhandledrejection', function (e) {
    var r = e.reason;
    var m = r && r.message ? r.message : String(r);
    if (/Failed to fetch|NetworkError|Load failed|AbortError|aborted/i.test(m)) return;   // falta de internet: normal
    registrar('error', 'Promesa sin atender: ' + m, '', r && r.stack ? r.stack.split('\n').slice(1, 3).join(' | ') : '');
  });

  document.addEventListener('securitypolicyviolation', function (e) {
    if (ENVIO.FORM && String(e.blockedURI).indexOf('docs.google.com') !== -1) return;   // el envío no se reporta a sí mismo
    registrar('error', 'La política de seguridad bloqueó ' + corto(e.blockedURI).split('?')[0], e.violatedDirective);
  });

  // Errores que el código ya "atrapa" pero que conviene ver (ej.: datos dañados)
  var consolaError = console.error;
  console.error = function () {
    try {
      var a = Array.prototype.slice.call(arguments), partes = [], i;
      for (i = 0; i < a.length; i++) partes.push(a[i] && a[i].message ? a[i].message : (typeof a[i] === 'object' ? '' : String(a[i])));
      var txt = partes.join(' ').trim();
      if (txt && !/Failed to fetch|NetworkError|Load failed|AbortError|aborted/i.test(txt)) registrar('aviso', txt, 'consola');
    } catch (e) { /* nada */ }
    return consolaError.apply(console, arguments);
  };

  /* ---------- Vigía de carga ---------- */
  function visible(id) { var el = document.getElementById(id); return !!(el && el.offsetWidth > 0 && el.offsetHeight > 0); }

  function cargo() {
    try { return typeof App !== 'undefined' && !!App.current && document.querySelector('.view.active') && true; } catch (e) { return false; }
  }

  var intentosVigia = 0;
  function vigilar() {
    if (cargo()) { quitarBanda(); return; }
    // Si está pidiendo PIN, contraseña o licencia, es normal que no haya cargado aún
    if (visible('lock') || visible('lic')) {
      if (++intentosVigia < 30) setTimeout(vigilar, 6000);
      return;
    }
    registrar('error', 'La app no terminó de cargar en ' + Math.round((Date.now() - inicio) / 1000) + ' s', 'arranque');
    if (MOSTRAR_BANDA) mostrarBanda();
  }

  function boton(txt, fn, claro) {
    var b = document.createElement('button');
    b.type = 'button';
    b.textContent = txt;
    b.style.cssText = 'border:0;border-radius:10px;padding:10px 12px;font:inherit;font-weight:600;cursor:pointer;margin:4px 4px 0 0;' +
      (claro ? 'background:#e0f2fe;color:#0369a1' : 'background:#0ea5e9;color:#fff');
    b.addEventListener('click', fn);
    return b;
  }

  function quitarBanda() { var b = document.getElementById('mon-banda'); if (b) b.parentNode.removeChild(b); }

  function mostrarBanda() {
    if (document.getElementById('mon-banda') || !document.body) return;
    var d = document.createElement('div');
    d.id = 'mon-banda';
    d.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:9998;background:#fff;color:#0c2a3f;padding:14px 16px;box-shadow:0 -4px 20px rgba(0,0,0,.18);font-family:system-ui,sans-serif;font-size:.92rem';
    var t = document.createElement('div');
    t.innerHTML = '<b>La app está tardando en abrir.</b><br>Tus datos están a salvo. Prueba una de estas opciones:';
    d.appendChild(t);
    var msg = document.createElement('div');
    msg.style.cssText = 'margin-top:6px;color:#5b7a90;font-size:.85rem';
    d.appendChild(msg);
    d.appendChild(boton('Reintentar', function () { location.reload(); }));
    d.appendChild(boton('Reparar archivos', function () { reparar(msg); }, true));
    d.appendChild(boton('Copiar informe', function () { copiar(informe(), msg); }, true));
    document.body.appendChild(d);
  }

  // Borra los archivos guardados de la app (NO los datos del negocio) y vuelve a descargarlos
  function reparar(msg) {
    if (msg) msg.textContent = 'Reparando…';
    var tareas = [];
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
        tareas.push(navigator.serviceWorker.getRegistrations().then(function (rs) { return Promise.all(rs.map(function (r) { return r.unregister(); })); }));
      }
      if (window.caches) {
        tareas.push(caches.keys().then(function (ks) { return Promise.all(ks.map(function (k) { return caches.delete(k); })); }));
      }
    } catch (e) { /* nada */ }
    return Promise.all(tareas).then(function () { location.reload(); }, function () { location.reload(); });
  }

  function copiar(texto, msg) {
    var ok = function () { if (msg) msg.textContent = 'Informe copiado. Pégalo en un mensaje.'; };
    var mal = function () {
      if (msg) {
        msg.textContent = '';
        var ta = document.createElement('textarea');
        ta.value = texto; ta.readOnly = true; ta.rows = 6;
        ta.style.cssText = 'width:100%;box-sizing:border-box;font-size:.7rem';
        msg.appendChild(ta); ta.select();
      }
    };
    try { navigator.clipboard.writeText(texto).then(ok, mal); } catch (e) { mal(); }
  }

  /* ---------- Revisión (diagnóstico) ---------- */
  var NUM = ['cantidad', 'total', 'precioUnit', 'costoUnit', 'costo', 'costoTotal', 'costoOriginal', 'monto', 'precioOrig', 'pagoMonto', 'tasa', 'cantidadInicial', 'devuelto'];

  function revisar() {
    var r = [];
    function ok(t) { r.push({ nivel: 'ok', texto: t }); }
    function av(t) { r.push({ nivel: 'aviso', texto: t }); }
    function er(t) { r.push({ nivel: 'error', texto: t }); }

    // 1. Piezas de la app
    try {
      var faltan = [];
      if (typeof Utils === 'undefined') faltan.push('Utils');
      if (typeof Store === 'undefined') faltan.push('Store');
      if (typeof UI === 'undefined') faltan.push('UI');
      if (typeof Modules === 'undefined') faltan.push('Modules');
      if (typeof Tasa === 'undefined') faltan.push('Tasa');
      if (typeof Seguridad === 'undefined') faltan.push('Seguridad');
      if (typeof App === 'undefined') faltan.push('App');
      if (faltan.length) er('Faltan partes de la app: ' + faltan.join(', ') + '. Usa "Reparar archivos".');
      else {
        var sin = [];
        Object.keys(App.views).forEach(function (v) { if (!Modules[v] || typeof Modules[v].render !== 'function') sin.push(v); });
        if (sin.length) er('Secciones que no cargaron: ' + sin.join(', ') + '.');
        else ok('Todas las secciones de la app cargaron.');
      }
    } catch (e) { er('No se pudo revisar las secciones: ' + e.message); }

    // 2. Iconos
    if (window.lucide) ok('Los íconos cargaron.');
    else av('Los íconos no cargaron (¿sin internet la primera vez?). La app funciona igual.');

    // 3. Navegador
    var compat = [];
    if (!window.crypto || !crypto.subtle) compat.push('cifrado (crypto)');
    if (!window.isSecureContext) compat.push('conexión segura (https)');
    if (!('serviceWorker' in navigator)) compat.push('modo sin internet');
    if (!window.fetch || !window.Promise) compat.push('red moderna');
    if (compat.length) av('Este navegador no soporta: ' + compat.join(', ') + '.');
    else ok('El navegador soporta todo lo necesario.');

    // 4. Almacenamiento
    try {
      localStorage.setItem('mon_prueba', '1'); localStorage.removeItem('mon_prueba');
      ok('El teléfono permite guardar datos.');
    } catch (e) { er('No se pueden guardar datos (almacenamiento lleno o bloqueado).'); }

    // 5. Datos
    try {
      var problemas = [], total = 0;
      Object.keys(Store.FORMATO).forEach(function (k) {
        if (Store.FORMATO[k] !== 'lista') return;
        var lista = Store.all(k);
        if (!Array.isArray(lista)) { problemas.push(k + ': no es una lista'); return; }
        total += lista.length;
        var ids = {}, malNum = 0, malFecha = 0, dup = 0, negativos = 0;
        lista.forEach(function (x) {
          if (!x || typeof x !== 'object') { malNum++; return; }
          if (ids[x.id]) dup++; ids[x.id] = 1;
          NUM.forEach(function (c) { if (x[c] !== undefined && x[c] !== null && x[c] !== '' && !isFinite(Number(x[c]))) malNum++; });
          if (typeof x.fecha === 'string' && x.fecha && !/^\d{4}-\d{2}-\d{2}/.test(x.fecha)) malFecha++;
          if (k === 'productos' && Number(x.cantidad) < 0) negativos++;
        });
        if (dup) problemas.push(k + ': ' + dup + ' registro(s) repetido(s)');
        if (malNum) problemas.push(k + ': ' + malNum + ' número(s) dañado(s)');
        if (malFecha) problemas.push(k + ': ' + malFecha + ' fecha(s) rara(s)');
        if (negativos) problemas.push('mercancía: ' + negativos + ' producto(s) con existencia negativa');
      });
      if (problemas.length) av('Datos por revisar → ' + problemas.join('; ') + '.');
      else ok('Datos en orden (' + total + ' registros revisados).');
    } catch (e) { er('No se pudieron revisar los datos: ' + e.message); }

    // 6. Tasa
    try {
      var t = Store.getTasa(), hoy = Utils.today();
      if (!(t.valor > 0)) av('No hay tasa del dólar guardada.');
      else if (t.fecha !== hoy) {
        var dias = Math.round((Date.parse(hoy) - Date.parse(t.fecha)) / 86400000);
        av('La tasa es de hace ' + dias + ' día(s). Se actualiza sola al haber internet.');
      } else ok('La tasa del dólar está al día.');
    } catch (e) { /* nada */ }

    // 7. Respaldo
    try {
      var ur = Store.get('ultimoRespaldo', null);
      if (!ur) av('Todavía no has hecho un respaldo. Hazlo desde Ajustes.');
      else {
        var d = Math.round((Date.now() - Date.parse(ur)) / 86400000);
        if (d > 14) av('El último respaldo fue hace ' + d + ' días.'); else ok('Respaldo reciente.');
      }
    } catch (e) { /* nada */ }

    // 8. Errores recientes
    var l = leer(), hace = Date.now() - 86400000, rec = 0;
    l.forEach(function (x) { if (x.tipo === 'error' && Date.parse(x.ult) > hace) rec++; });
    if (rec) av(rec + ' error(es) en las últimas 24 horas. Míralos abajo.'); else ok('Sin errores en las últimas 24 horas.');

    return r;
  }

  /* ---------- Informe ---------- */
  function informe(checks) {
    var L = [], nav = navigator;
    var cache = '';
    L.push('INFORME DE LA APP');
    L.push('Fecha: ' + new Date().toISOString());
    L.push('Ruta: ' + location.pathname + (location.hash || ''));
    L.push('Modo: ' + ((window.matchMedia && matchMedia('(display-mode: standalone)').matches) ? 'app instalada' : 'navegador'));
    L.push('Internet: ' + (nav.onLine ? 'sí' : 'no'));
    L.push('Navegador: ' + corto(nav.userAgent));
    L.push('Pantalla: ' + screen.width + 'x' + screen.height);
    L.push('Segundos abierta: ' + Math.round((Date.now() - inicio) / 1000));
    try { L.push('Versión de archivos: ' + (nav.serviceWorker && nav.serviceWorker.controller ? 'con modo sin internet activo' : 'sin modo sin internet')); } catch (e) { /* nada */ }
    L.push('');
    if (checks) {
      L.push('REVISIÓN:');
      checks.forEach(function (c) { L.push((c.nivel === 'ok' ? '[ok] ' : c.nivel === 'aviso' ? '[aviso] ' : '[ERROR] ') + c.texto); });
      L.push('');
    }
    var l = leer();
    L.push('ERRORES REGISTRADOS (' + l.length + '):');
    l.slice(-15).forEach(function (x) {
      L.push('- [' + x.tipo + '] ' + x.msg + (x.donde ? ' (' + x.donde + ')' : '') + (x.n > 1 ? ' x' + x.n : '') + ' · ' + x.ult);
      if (x.extra) L.push('    ' + x.extra);
    });
    return L.join('\n');
  }

  // Cuántos avisos tuvo la última revisión (para el botón de Ajustes)
  function resumen() {
    try {
      var n = Number(localStorage.getItem('mon_n')) || 0;
      return n ? ' (' + n + ' aviso' + (n === 1 ? '' : 's') + ')' : '';
    } catch (e) { return ''; }
  }

  function revisionSilenciosa() {
    try {
      var r = revisar(), n = 0;
      r.forEach(function (c) { if (c.nivel !== 'ok') n++; });
      localStorage.setItem('mon_n', String(n));
    } catch (e) { /* nada */ }
  }

  /* ---------- Pantalla ---------- */
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function pantalla() {
    var checks = revisar(), l = leer().slice().reverse().slice(0, 10), n = 0;
    checks.forEach(function (c) { if (c.nivel !== 'ok') n++; });
    try { localStorage.setItem('mon_n', String(n)); } catch (e) { /* nada */ }
    var icono = { ok: '✅', aviso: '⚠️', error: '❌' };
    var html =
      '<div class="stack" style="gap:10px">' +
        '<p class="hint">' + (n ? 'Se encontraron ' + n + ' cosa(s) por mirar.' : 'Todo está en orden.') + '</p>' +
        checks.map(function (c) { return '<div style="display:flex;gap:8px;font-size:.9rem"><span>' + icono[c.nivel] + '</span><span>' + esc(c.texto) + '</span></div>'; }).join('') +
        '<div class="card-title" style="margin-top:8px">Errores registrados</div>' +
        (l.length ? l.map(function (x) {
          return '<div style="font-size:.8rem;border-top:1px solid #e0f2fe;padding:6px 0"><b>' + esc(x.tipo) + '</b> · ' + esc(x.msg) + (x.n > 1 ? ' <b>(x' + x.n + ')</b>' : '') +
            '<br><span style="color:#5b7a90">' + esc(x.donde || '') + ' · ' + esc(x.ult.slice(0, 16).replace('T', ' ')) + '</span></div>';
        }).join('') : '<p class="muted">No hay errores registrados.</p>') +
        '<p class="hint">' + (ENVIO.FORM && ENVIO.CAMPO
          ? (envioActivo() ? 'Los errores se envían solos al soporte cuando hay internet (sin datos del negocio).' : 'El envío de errores al soporte está apagado.')
          : 'El envío al soporte no está configurado en esta copia.') + '</p>' +
        (ENVIO.FORM && ENVIO.CAMPO ? '<button type="button" class="btn btn-soft btn-block" data-m="envio">' + (envioActivo() ? 'Apagar' : 'Encender') + ' el envío de errores</button>' : '') +
        '<p id="mon-msg" class="hint"></p>' +
        '<button type="button" class="btn btn-primary btn-block" data-m="copiar">Copiar informe para soporte</button>' +
        '<button type="button" class="btn btn-soft btn-block" data-m="compartir">Compartir informe</button>' +
        '<button type="button" class="btn btn-soft btn-block" data-m="reparar">Reparar archivos de la app</button>' +
        '<button type="button" class="btn btn-soft btn-block" data-m="borrar">Borrar el registro de errores</button>' +
        '<p class="hint">Reparar archivos NO borra tus datos: solo vuelve a descargar la app.</p>' +
      '</div>';
    UI.openModal('Diagnóstico', html, function (body) {
      var msg = body.querySelector('#mon-msg');
      body.addEventListener('click', function (e) {
        var b = e.target.closest('[data-m]');
        if (!b) return;
        var a = b.dataset.m, texto = informe(checks);
        if (a === 'copiar') copiar(texto, msg);
        if (a === 'compartir') {
          if (navigator.share) navigator.share({ text: texto }).catch(function () { /* cancelado */ });
          else copiar(texto, msg);
        }
        if (a === 'reparar') { if (confirm('Se volverán a descargar los archivos de la app. Tus datos no se tocan. ¿Seguir?')) reparar(msg); }
        if (a === 'envio') { alternarEnvio(); UI.closeModal(); pantalla(); return; }
        if (a === 'borrar') { guardar([]); try { localStorage.setItem('mon_n', '0'); } catch (x) { /* nada */ } UI.closeModal(); UI.toast('Registro borrado'); }
      });
    });
  }

  /* ---------- Envío silencioso al soporte ---------- */
  var UMBRALES = [5, 25, 100, 500];   // se vuelve a avisar si el mismo error se repite mucho
  var temporizador = null, enviando = false;

  function envioActivo() {
    try { if (localStorage.getItem('mon_envio') === 'no') return false; } catch (e) { /* nada */ }
    return !!(ENVIO.FORM && ENVIO.CAMPO);
  }

  function codigoNegocio() {
    try {
      var id = localStorage.getItem('lic_id');                 // el mismo código que usa la licencia
      if (!id) {
        var A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', b = new Uint8Array(8), t = '', i;
        crypto.getRandomValues(b);
        for (i = 0; i < 8; i++) t += A[b[i] & 31];
        id = t.slice(0, 4) + '-' + t.slice(4);
        localStorage.setItem('lic_id', id);
      }
      return id;
    } catch (e) { return 'SIN-ID'; }
  }

  function debeEnviar(x) {
    if (x.tipo !== 'error') return false;
    if (!x.env) return true;
    for (var i = 0; i < UMBRALES.length; i++) if (x.env < UMBRALES[i] && x.n >= UMBRALES[i]) return true;
    return false;
  }

  function programarEnvio() {
    if (!envioActivo()) return;
    clearTimeout(temporizador);
    temporizador = setTimeout(enviar, 4000);
  }

  function cuposHoy() {
    try {
      var hoy = new Date().toISOString().slice(0, 10), c = JSON.parse(localStorage.getItem('mon_envios')) || {};
      if (c.dia !== hoy) c = { dia: hoy, n: 0 };
      return c;
    } catch (e) { return { dia: '', n: 0 }; }
  }

  function enviar() {
    if (enviando || !envioActivo() || !navigator.onLine) return;
    var cupo = cuposHoy();
    var lista = leer().filter(debeEnviar).slice(0, 5);
    if (!lista.length || cupo.n >= ENVIO.MAX_DIA) return;
    enviando = true;

    var siguiente = function (i) {
      if (i >= lista.length || cupo.n >= ENVIO.MAX_DIA) { enviando = false; return; }
      var x = lista[i];
      var texto = '[' + codigoNegocio() + '] ' + codigoError(x.msg, x.donde) + ' ' + x.tipo + ': ' + x.msg +
        ' | ' + (x.donde || '-') + ' | veces: ' + x.n + ' | app: ' + (VERSION || 'sin-version') +
        ' | ' + corto(navigator.userAgent).slice(0, 110) + ' | ' + x.ult;
      var cuerpo = new URLSearchParams(); cuerpo.append(ENVIO.CAMPO, texto.slice(0, 900));
      fetch(ENVIO.FORM, { method: 'POST', mode: 'no-cors', body: cuerpo, cache: 'no-store' }).then(function () {
        var actual = leer(), k;
        for (k = 0; k < actual.length; k++) {
          if (actual[k].tipo === x.tipo && actual[k].msg === x.msg && actual[k].donde === x.donde) actual[k].env = x.n;
        }
        guardar(actual);
        cupo.n++;
        try { localStorage.setItem('mon_envios', JSON.stringify(cupo)); } catch (e) { /* nada */ }
        siguiente(i + 1);
      }, function () { enviando = false; });        // sin internet: se intenta más tarde
    };
    siguiente(0);
  }

  function alternarEnvio() {
    try { localStorage.setItem('mon_envio', envioActivo() ? 'no' : 'si'); } catch (e) { /* nada */ }
  }

  /* ---------- Arranque ---------- */
  try {
    if (window.caches) caches.keys().then(function (k) {
      var vs = k.filter(function (n) { return /^Tienda-v\d+(\.\d+)*$/.test(n); });
      var nums = function (n) { return n.split('-v')[1].split('.').map(Number); };
      vs.sort(function (a, b) {
        var x = nums(a), y = nums(b);
        for (var i = 0; i < 4; i++) { var d = (x[i] || 0) - (y[i] || 0); if (d) return d; }
        return 0;
      });
      VERSION = vs.length ? vs[vs.length - 1].split('-v')[1] : '';
      // Al actualizar la app a una versión nueva, el registro viejo se limpia solo:
      // si el error sigue pasando, vuelve a aparecer.
      var antes = localStorage.getItem('mon_version');
      if (VERSION && antes && antes !== VERSION) { guardar([]); localStorage.setItem('mon_n', '0'); }
      if (VERSION) localStorage.setItem('mon_version', VERSION);
    });
  } catch (e) { /* nada */ }
  // Los errores que no se repiten en 30 días se borran solos
  try {
    var hace30 = Date.now() - 30 * 86400000;
    guardar(leer().filter(function (x) { return Date.parse(x.ult) > hace30; }));
  } catch (e) { /* nada */ }
  setTimeout(enviar, 10000);
  setInterval(enviar, 30 * 60000);
  window.addEventListener('online', function () { setTimeout(enviar, 3000); });

  setTimeout(vigilar, 12000);

  // Atajo por si Ajustes no abre: terminar la dirección de la app con  #diagnostico
  if (location.hash === '#diagnostico') {
    var esperas = 0;
    var abrir = setInterval(function () {
      esperas++;
      if (cargo() && typeof UI !== 'undefined') { clearInterval(abrir); pantalla(); }
      else if (esperas > 60) clearInterval(abrir);
    }, 500);
  }
  window.addEventListener('load', function () {
    // Revisión silenciosa una vez al día, sin molestar
    setTimeout(function () {
      try {
        var hoy = new Date().toISOString().slice(0, 10);
        if (localStorage.getItem('mon_dia') === hoy) return;
        if (typeof Store === 'undefined' || !cargo()) return;
        localStorage.setItem('mon_dia', hoy);
        revisionSilenciosa();
      } catch (e) { /* nada */ }
    }, 20000);
  });

  return { enviar: enviar, registrar: registrar, revisar: revisar, informe: informe, pantalla: pantalla, resumen: resumen, leer: leer, reparar: reparar };
})();