/* =========================================================
   PANEL DE SOPORTE (solo para el dueño del sistema)
   - Crea la llave maestra (ECDH P-256). La llave PRIVADA nunca
     sale de este teléfono sin cifrar: se guarda cifrada con tu
     frase secreta (PBKDF2 600.000 + AES-GCM).
   - Contesta solicitudes de la app: PIN (reiniciar) o datos
     cifrados (solo si el cliente permitió la copia de soporte).
   ========================================================= */

(() => {
  const $ = id => document.getElementById(id);
  const CLAVE = 'soporte_llave';          // { pub, blob }
  const ITER = 600000;
  let priv = null;                         // llave privada abierta (solo en memoria)

  const msg = (id, t, ok) => { const e = $(id); e.textContent = t || ''; e.className = t ? (ok ? 'ok' : 'err') : ''; };
  const guardado = () => { try { return JSON.parse(localStorage.getItem(CLAVE)); } catch (e) { return null; } };
  const copiar = async (txt, id) => {
    try { await navigator.clipboard.writeText(txt); msg(id, 'Copiado', true); }
    catch (e) { msg(id, 'No se pudo copiar. Selecciona el texto y cópialo a mano.'); }
  };

  async function kek(frase, sal) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(frase), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: sal, iterations: ITER, hash: 'SHA-256' },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }

  async function sellarPriv(jwk, frase) {
    const sal = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode('tienda-mk1') },
      await kek(frase, sal), new TextEncoder().encode(JSON.stringify(jwk))));
    const out = new Uint8Array(28 + ct.length);
    out.set(sal, 0); out.set(iv, 16); out.set(ct, 28);
    return 'TMK1-' + Maestra._b64u(out);
  }

  async function abrirPriv(blob, frase) {
    const b = Maestra._deB64u(String(blob).replace(/\s+/g, '').replace(/^TMK1-/, ''));
    const plano = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(16, 28), additionalData: new TextEncoder().encode('tienda-mk1') },
      await kek(frase, b.slice(0, 16)), b.slice(28));
    const jwk = JSON.parse(new TextDecoder().decode(plano));
    return { jwk, key: await crypto.subtle.importKey('jwk', jwk, Maestra.CURVA, false, ['deriveBits']) };
  }

  async function pubDeJwk(jwk) {
    const k = await crypto.subtle.importKey('jwk', { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, ext: true }, Maestra.CURVA, true, []);
    return Maestra._b64u(new Uint8Array(await crypto.subtle.exportKey('raw', k)));
  }

  function pintar() {
    const g = guardado();
    $('sin-llave').classList.toggle('hidden', !!g);
    $('con-llave').classList.toggle('hidden', !g);
    $('estado-llave').textContent = !g ? '' : priv ? 'Tu llave está abierta en esta pantalla.' : 'Escribe tu frase para abrir tu llave.';
    $('pub-box').classList.toggle('hidden', !g);
    $('rest-sec').classList.toggle('hidden', !!g);
    if (g) { $('t-pub').value = g.pub; $('t-blob').value = g.blob; }
  }

  $('b-crear').onclick = async () => {
    const f1 = $('f-nueva').value, f2 = $('f-nueva2').value;
    if (f1.length < 10) return msg('m-llave', 'La frase debe tener al menos 10 caracteres');
    if (f1 !== f2) return msg('m-llave', 'Las frases no coinciden');
    msg('m-llave', 'Creando…', true);
    try {
      const par = await crypto.subtle.generateKey(Maestra.CURVA, true, ['deriveBits']);
      const jwk = await crypto.subtle.exportKey('jwk', par.privateKey);
      const pub = Maestra._b64u(new Uint8Array(await crypto.subtle.exportKey('raw', par.publicKey)));
      const blob = await sellarPriv(jwk, f1);
      localStorage.setItem(CLAVE, JSON.stringify({ pub, blob }));
      priv = par.privateKey;
      $('f-nueva').value = $('f-nueva2').value = '';
      msg('m-llave', 'Listo. Copia la llave pública a js/maestra.js y guarda la copia de seguridad.', true);
    } catch (e) { console.error(e); msg('m-llave', 'No se pudo crear la llave'); }
    pintar();
  };

  $('b-abrir').onclick = async () => {
    const g = guardado();
    try {
      priv = (await abrirPriv(g.blob, $('f-abrir').value)).key;
      $('f-abrir').value = '';
      msg('m-llave', 'Llave abierta', true);
    } catch (e) { msg('m-llave', 'Frase incorrecta'); }
    pintar();
  };

  $('b-bloq').onclick = () => $('pub-box').scrollIntoView();
  $('b-cpub').onclick = () => copiar($('t-pub').value, 'm-llave');
  $('b-cblob').onclick = () => copiar($('t-blob').value, 'm-llave');
  $('b-restaurar').onclick = () => $('rest-box').classList.toggle('hidden');
  $('b-rest-ok').onclick = async () => {
    const frase = $('f-rest').value;
    const texto = $('t-rest').value.replace(/\s+/g, '');
    if (!texto.startsWith('TMK1-')) return msg('m-llave', 'Esa no es una copia de seguridad (debe empezar con TMK1-)');
    if (!frase) return msg('m-llave', 'Escribe la frase secreta de esa copia');
    msg('m-llave', 'Restaurando…', true);
    try {
      const { jwk, key } = await abrirPriv(texto, frase);
      localStorage.setItem(CLAVE, JSON.stringify({ pub: await pubDeJwk(jwk), blob: texto }));
      priv = key;
      $('t-rest').value = $('f-rest').value = '';
      $('rest-box').classList.add('hidden');
      msg('m-llave', 'Llave restaurada y abierta. Ya puedes contestar solicitudes.', true);
    } catch (e) { msg('m-llave', 'No se pudo abrir esa copia (frase incorrecta o copia incompleta)'); }
    pintar();
  };

  /* ---------- Contestar ---------- */
  async function responder(texto) {
    const t = texto.replace(/\s+/g, '');
    if (!t.startsWith('SOL1-')) throw new Error('Eso no es una solicitud (debe empezar con SOL1-)');
    const b = Maestra._deB64u(t.slice(5));
    if (b[0] !== 1 || b.length < 79) throw new Error('La solicitud está incompleta');
    const tipo = b[1] === 2 ? 'dek' : b[1] === 1 ? 'pin' : null;
    if (!tipo) throw new Error('Tipo de solicitud desconocido');
    const nonce = b.slice(2, 14), epub = b.slice(14, 79);
    const huella = await Maestra.huella(epub);

    const o = { t: tipo, n: Maestra._b64u(nonce), ts: Date.now() };
    if (tipo === 'dek') {
      const c3 = b.slice(79);
      if (c3.length < 77 + 16) throw new Error('Esta persona no activó la copia para soporte: sus datos cifrados no se pueden recuperar. Solo con su código de recuperación o un respaldo.');
      const epk = c3.slice(0, 65), iv = c3.slice(65, 77), ct = c3.slice(77);
      const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', epk, Maestra.CURVA, false, []) }, priv, 256);
      const k = await Maestra._llave(bits, new TextEncoder().encode('tienda-escrow'), 'tienda-maestra-escrow-v1');
      let dek;
      try { dek = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, k, ct)); }
      catch (e) { throw new Error('Esa copia no corresponde a tu llave maestra'); }
      o.dek = Maestra._b64u(dek);
    }

    const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', epub, Maestra.CURVA, false, []) }, priv, 256);
    const k = await Maestra._llave(bits, nonce, 'tienda-maestra-resp-v1');
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: nonce }, k, new TextEncoder().encode(JSON.stringify(o))));
    const out = new Uint8Array(13 + ct.length);
    out[0] = 1; out.set(iv, 1); out.set(ct, 13);
    return { tipo, huella, codigo: 'RES1-' + Maestra._b64u(out) };
  }

  $('b-resp').onclick = async () => {
    $('out').classList.add('hidden');
    if (!priv) return msg('m-resp', 'Primero abre tu llave (paso 1)');
    try {
      const r = await responder($('t-sol').value);
      $('o-huella').textContent = r.huella;
      $('o-tipo').textContent = r.tipo === 'pin' ? 'Esta respuesta le deja poner un PIN nuevo.' : 'Esta respuesta le abre sus datos cifrados.';
      $('t-res').value = r.codigo;
      $('out').classList.remove('hidden');
      msg('m-resp', 'Comprueba la huella con la persona antes de enviarle la respuesta.', true);
    } catch (e) { msg('m-resp', e.message || 'No se pudo generar la respuesta'); }
  };
  $('b-cres').onclick = () => copiar($('t-res').value, 'm-resp');
  $('b-sres').onclick = async () => {
    try { if (navigator.share) await navigator.share({ text: $('t-res').value }); else await copiar($('t-res').value, 'm-resp'); } catch (e) { /* cancelado */ }
  };


  /* ---------- Licencias ---------- */
  const LIC = 'soporte_lic';
  const leerLic = () => { try { return JSON.parse(localStorage.getItem(LIC)) || []; } catch (e) { return []; } };
  const guardarLic = l => localStorage.setItem(LIC, JSON.stringify(l));
  const hoyIso = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const sumar = (iso, dias) => new Date(Date.parse(iso) + dias * 86400000).toISOString().slice(0, 10);
  const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function pintarLic() {
    const l = leerLic(), hoy = hoyIso();
    $('l-lista').innerHTML = l.length ? l.map((c, i) => {
      const vence = c.hasta < hoy;
      const est = c.bloqueado ? 'BLOQUEADO' : vence ? 'vencido' : 'activo';
      return `<div class="cli"><div><b>${esc(c.nombre || c.id)}</b> · ${esc(c.id)}<small>${est} · hasta ${esc(c.hasta)}</small></div>
        <div><button class="soft" data-i="${i}" data-a="mas">+30 días</button><button class="soft" data-i="${i}" data-a="blq">${c.bloqueado ? 'Desbloquear' : 'Bloquear'}</button><button class="soft" data-i="${i}" data-a="del">Quitar</button></div></div>`;
    }).join('') : '<p class="muted">Todavía no hay clientes.</p>';
    const clientes = {};
    l.forEach(c => { clientes[c.id] = { hasta: c.hasta, ...(c.bloqueado ? { bloqueado: true } : {}) }; });
    $('l-json').value = JSON.stringify({ v: 1, clientes }, null, 2);
  }

  $('l-add').onclick = () => {
    const id = $('l-id').value.trim().toUpperCase();
    const dias = parseInt($('l-dias').value, 10);
    if (!/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(id)) return msg('m-lic', 'El código tiene el formato XXXX-XXXX');
    if (!(dias > 0 && dias < 3700)) return msg('m-lic', 'Escribe los días pagados');
    const l = leerLic(), hoy = hoyIso();
    let c = l.find(x => x.id === id);
    if (!c) { c = { id, nombre: '', hasta: hoy, bloqueado: false }; l.push(c); }
    if ($('l-nom').value.trim()) c.nombre = $('l-nom').value.trim();
    c.hasta = sumar(c.hasta > hoy ? c.hasta : hoy, dias);
    c.bloqueado = false;
    guardarLic(l); pintarLic();
    msg('m-lic', `Listo: ${id} activo hasta ${c.hasta}. Copia el archivo a GitHub.`, true);
    $('l-id').value = $('l-nom').value = '';
  };

  $('l-lista').onclick = e => {
    const b = e.target.closest('button[data-i]');
    if (!b) return;
    const l = leerLic(), c = l[+b.dataset.i];
    if (!c) return;
    if (b.dataset.a === 'mas') c.hasta = sumar(c.hasta > hoyIso() ? c.hasta : hoyIso(), 30);
    if (b.dataset.a === 'blq') c.bloqueado = !c.bloqueado;
    if (b.dataset.a === 'del') l.splice(+b.dataset.i, 1);
    guardarLic(l); pintarLic();
    msg('m-lic', 'Actualizado. Copia el archivo a GitHub para que se aplique.', true);
  };
  $('l-copiar').onclick = () => copiar($('l-json').value, 'm-lic');
  pintarLic();

  /* ---------- Errores de las apps (lee tu hoja de Google) ---------- */
  const K_URL = 'soporte_err_url', K_VISTO = 'soporte_err_visto', K_ARR = 'soporte_err_arr';
  const csvOk = u => /^https:\/\/docs\.google\.com\/spreadsheets\/d\/e\/.+output=csv/.test(u);
  const lsGet = (k, def) => { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? def : v; } catch (e) { return def; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* nada */ } };
  let filas = [];          // errores ya leídos
  let temporizadorErr = null;

  // Lector de CSV (comillas y saltos de línea dentro de las celdas)
  function leerCsv(t) {
    const out = []; let fila = [], cel = '', q = false;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (q) {
        if (c === '"') { if (t[i + 1] === '"') { cel += '"'; i++; } else q = false; }
        else cel += c;
      } else if (c === '"') q = true;
      else if (c === ',') { fila.push(cel); cel = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; fila.push(cel); cel = ''; out.push(fila); fila = []; }
      else cel += c;
    }
    if (cel !== '' || fila.length) { fila.push(cel); out.push(fila); }
    return out;
  }

  // "[K7QM-2WXA] E-9FD5 error: mensaje | dónde | veces: 3 | app: Tienda-v18 | teléfono | 2026-12-02T12:00:00Z"
  // Mismo cálculo que hace la app para el código del error (E-XXXX)
  function codigoError(msg, donde) {
    const t = msg + '|' + donde;
    let h = 5381;
    for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) >>> 0;
    return 'E-' + ('0000' + (h & 0xffff).toString(16).toUpperCase()).slice(-4);
  }

  function analizar(texto, marca) {
    // El código E-XXXX es opcional: los reportes viejos no lo traían y se calcula aquí
    const m = /^\[([^\]]+)\]\s+(?:(E-[0-9A-F]{4})\s+)?(\w+):\s*(.*)$/.exec(texto.trim());
    if (!m) return null;
    const partes = m[4].split(' | ');
    const iso = partes.length >= 6 && /^\d{4}-\d\d-\d\dT/.test(partes[partes.length - 1]) ? partes[partes.length - 1] : '';
    const veces = (/veces:\s*(\d+)/.exec(partes[2] || '') || [])[1];
    return {
      negocio: m[1], codigo: m[2] || codigoError(partes[0] || '', partes[1] || ''), tipo: m[3], msg: partes[0] || '', donde: partes[1] || '',
      veces: Number(veces) || 1, app: ((partes[3] || '').replace(/^app:\s*/, '')) || '-',
      tel: (partes[4] || '').slice(0, 60), ts: iso || '', marca
    };
  }

  async function traerErrores(silencioso) {
    const url = lsGet(K_URL, '');
    if (!csvOk(url)) return;
    msg('m-err', silencioso ? '' : 'Actualizando…', true);
    try {
      const r = await fetch(url + (url.includes('?') ? '&' : '?') + 't=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) throw new Error('http ' + r.status);
      const filasCsv = leerCsv(await r.text());
      const nuevas = [];
      filasCsv.slice(1).forEach(f => {
        const texto = f.slice(1).join(',') || f[1] || '';
        const e = analizar(texto, f[0] || '');
        if (e) nuevas.push(e);
      });
      const vistoAntes = lsGet(K_VISTO, '');
      const prev = filas.length;
      filas = nuevas;
      pintarErrores();
      msg('m-err', silencioso ? '' : 'Actualizado: ' + filas.length + ' registro(s).', true);
      const hayNuevos = filas.filter(e => e.ts > vistoAntes).length;
      if (silencioso && prev && filas.length > prev && hayNuevos && 'Notification' in window && Notification.permission === 'granted') {
        try { new Notification('Errores nuevos en las apps', { body: hayNuevos + ' registro(s) sin ver' }); } catch (e) { /* nada */ }
      }
    } catch (e) {
      msg('m-err', 'No se pudo leer la hoja. Revisa que esté publicada en la web (formato CSV) y que haya internet.');
    }
  }

  function pintarErrores() {
    const arr = lsGet(K_ARR, {});
    const visto = lsGet(K_VISTO, '');
    const filtro = $('e-filtro').value.trim().toUpperCase();
    const ver = $('e-ver').value;
    const grupos = {};
    filas.forEach(e => {
      const g = grupos[e.codigo] || (grupos[e.codigo] = { codigo: e.codigo, msg: e.msg, donde: e.donde, tipo: e.tipo, negocios: {}, veces: 0, ult: '', apps: {}, filas: [] });
      g.negocios[e.negocio] = Math.max(g.negocios[e.negocio] || 0, e.veces); g.apps[e.app] = 1; g.filas.push(e);
      if (e.ts > g.ult) { g.ult = e.ts; g.tel = e.tel; }
    });
    let lista = Object.values(grupos).map(g => {
      g.veces = Object.values(g.negocios).reduce((a, n) => a + n, 0);   // cuenta repetida: se toma el mayor aviso de cada negocio
      const marca = arr[g.codigo] || '';
      g.arreglado = !!marca && g.ult <= marca;
      g.volvio = !!marca && g.ult > marca;
      g.nuevos = g.filas.filter(e => e.ts > visto).length;
      return g;
    });
    if (filtro) lista = lista.filter(g => g.codigo.includes(filtro) || Object.keys(g.negocios).some(n => n.includes(filtro)));
    lista = lista.filter(g => ver === 'todos' ? true : ver === 'arreglados' ? g.arreglado : !g.arreglado);
    lista.sort((a, b) => (b.ult || '').localeCompare(a.ult || ''));

    const totalNuevos = filas.filter(e => e.ts > visto).length;
    $('e-nuevos').textContent = totalNuevos ? '(' + totalNuevos + ' nuevos)' : '';
    document.title = (totalNuevos ? '(' + totalNuevos + ') ' : '') + 'Panel de soporte';
    $('e-estado').textContent = filas.length ? filas.length + ' registro(s) en total · ' + Object.keys(grupos).length + ' error(es) distintos.' : 'Todavía no hay errores registrados.';

    const fecha = iso => iso ? new Date(iso).toLocaleString('es-VE', { dateStyle: 'short', timeStyle: 'short' }) : '-';
    $('e-lista').innerHTML = lista.length ? lista.map(g => {
      const nn = Object.keys(g.negocios);
      return `<div class="eg ${g.arreglado ? 'arr' : ''}">
        <b class="cod">${esc(g.codigo)}</b> ${g.nuevos ? `<span class="nuevo">${g.nuevos} nuevo(s)</span>` : ''} ${g.volvio ? '<span class="nuevo">volvió a ocurrir</span>' : ''}
        <div>${esc(g.msg)}</div>
        <small>${esc(g.donde)} · ${g.veces} vez/veces · ${nn.length} negocio(s): ${esc(nn.slice(0, 6).join(', '))}${nn.length > 6 ? '…' : ''}</small>
        <small>Última: ${esc(fecha(g.ult))} · ${esc(Object.keys(g.apps).join(', '))} · ${esc(g.tel || '')}</small>
        <button class="soft" data-cod="${esc(g.codigo)}" data-a="${g.arreglado ? 'reabrir' : 'arreglado'}">${g.arreglado ? 'Reabrir' : 'Marcar como arreglado'}</button>
      </div>`;
    }).join('') : '<p class="muted">Nada que mostrar con este filtro.</p>';
  }

  function pintarConfigErr() {
    const ok = csvOk(lsGet(K_URL, ''));
    $('e-config').classList.toggle('hidden', ok);
    $('e-panel').classList.toggle('hidden', !ok);
    if (ok) { traerErrores(false); clearInterval(temporizadorErr); temporizadorErr = setInterval(() => { if (!document.hidden) traerErrores(true); }, 60000); }
    else $('e-estado').textContent = 'Falta el enlace de tu hoja.';
  }

  $('e-guardar').onclick = () => {
    const u = $('e-url').value.trim();
    if (!csvOk(u)) return msg('m-err', 'Pega el enlace de "Publicar en la web" en formato CSV (termina en output=csv).');
    lsSet(K_URL, u); msg('m-err', 'Enlace guardado', true); pintarConfigErr();
  };
  $('e-cfg').onclick = () => { $('e-url').value = lsGet(K_URL, ''); $('e-config').classList.remove('hidden'); };
  $('e-act').onclick = () => traerErrores(false);
  $('e-ver').onchange = $('e-filtro').oninput = pintarErrores;
  $('e-vistos').onclick = () => {
    const max = filas.reduce((a, e) => e.ts > a ? e.ts : a, lsGet(K_VISTO, ''));
    lsSet(K_VISTO, max); pintarErrores();
  };
  $('e-avisar').onclick = async () => {
    if (!('Notification' in window)) return msg('m-err', 'Este teléfono no permite avisos desde esta página.');
    const r = await Notification.requestPermission();
    msg('m-err', r === 'granted' ? 'Listo: te aviso mientras el panel esté abierto en este teléfono.' : 'No diste permiso para avisos.', r === 'granted');
  };
  $('e-lista').onclick = e => {
    const b = e.target.closest('button[data-cod]');
    if (!b) return;
    const arr = lsGet(K_ARR, {});
    if (b.dataset.a === 'arreglado') arr[b.dataset.cod] = new Date().toISOString(); else delete arr[b.dataset.cod];
    lsSet(K_ARR, arr); pintarErrores();
  };
  pintarConfigErr();

  pintar();
})();