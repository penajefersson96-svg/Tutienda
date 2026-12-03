/* =========================================================
   LICENCIA - Bloqueo remoto por falta de pago (gratis)
   Cómo funciona:
   - Tú tienes en GitHub un archivo público licencia.json con la
     lista de códigos de negocio y hasta cuándo pagaron.
   - Cada copia de la app tiene un CÓDIGO propio (se ve en Ajustes).
   - La app lee el archivo al abrir y cada 30 minutos. Si el negocio
     está vencido, bloqueado o no registrado, tapa la pantalla con un
     aviso. NO borra ningún dato: al pagar y reabrir, todo sigue igual.
   - Sin internet funciona hasta GRACIA_DIAS desde la última revisión.
   - Si URL está vacía, la app nunca se bloquea (tu copia y la de tu esposa).
   Aviso honesto: la app corre en el teléfono del cliente. Esto frena al
   cliente común, pero un programador que edite su copia podría saltárselo.
   ========================================================= */

const Licencia = {
  // Dirección del archivo, ej: 'https://TUUSUARIO.github.io/licencias/licencia.json'
  // Debe estar también en la política de seguridad de index.html (connect-src).
  URL: 'licencia.json',   // mismo sitio de la app (GitHub Pages): no necesita permisos extra
  GRACIA_DIAS: 7,
  AVISO_DIAS: 7,          // desde cuántos días antes de vencer avisa que hay que renovar
  CONTACTO: '0424-2300131',        // lo que ve el cliente en pantalla
  WHATSAPP: '584242300131',        // número con código de país, sin + ni espacios
  CADA_MIN: 30,

  estado: 'ok',          // ok | bloqueado | vencido | no_registrado | sin_conexion
  rec: null,

  activa() { return !!this.URL; },

  // Enlace de WhatsApp con el código del negocio ya escrito en el mensaje
  wa(motivo) {
    const t = `Hola, mi código de negocio es ${this.id()}. ${motivo}`;
    return 'https://wa.me/' + this.WHATSAPP + '?text=' + encodeURIComponent(t);
  },

  id() {
    try {
      let id = localStorage.getItem('lic_id');
      if (!id) {
        const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        const b = crypto.getRandomValues(new Uint8Array(8));
        id = [...b].map(x => A[x & 31]).join('');
        id = id.slice(0, 4) + '-' + id.slice(4);
        localStorage.setItem('lic_id', id);
      }
      return id;
    } catch (e) { return 'SIN-ID'; }
  },

  _cache() { try { return JSON.parse(localStorage.getItem('lic_cache')); } catch (e) { return null; } },

  _iso(ms) { return new Date(ms).toISOString().slice(0, 10); },

  // Fecha de hoy que no se puede adelantar ni atrasar fácil: usa la hora del servidor
  // cuando hay internet y, sin internet, nunca retrocede de la mayor fecha vista.
  _hoy(servidorMs) {
    let max = 0;
    try { max = Number(localStorage.getItem('lic_max')) || 0; } catch (e) { /* nada */ }
    const base = servidorMs || Date.now();
    const v = Math.max(base, max);
    try { localStorage.setItem('lic_max', String(v)); } catch (e) { /* nada */ }
    return this._iso(v);
  },

  evaluar(rec, hoy) {
    if (!rec) return 'no_registrado';
    if (rec.bloqueado) return 'bloqueado';
    if (rec.hasta && hoy > rec.hasta) return 'vencido';
    return 'ok';
  },

  diasRestantes(rec, hoy) {
    if (!rec || !rec.hasta) return null;
    return Math.round((Date.parse(rec.hasta) - Date.parse(hoy)) / 86400000);
  },

  async revisar() {
    if (!this.activa()) return;
    const id = this.id();
    let estado, rec = null, hoy;
    try {
      const r = await fetch(this.URL + (this.URL.includes('?') ? '&' : '?') + 't=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) throw new Error('http ' + r.status);
      const j = await r.json();
      if (!j || typeof j !== 'object' || typeof j.clientes !== 'object') throw new Error('formato');
      const d = Date.parse(r.headers.get('date') || '');
      hoy = this._hoy(Number.isFinite(d) ? d : 0);
      rec = j.clientes[id] || null;
      estado = this.evaluar(rec, hoy);
      try { localStorage.setItem('lic_cache', JSON.stringify({ rec, okEn: Date.now() })); } catch (e) { /* nada */ }
    } catch (e) {
      const c = this._cache();
      hoy = this._hoy(0);
      if (c && Date.now() - c.okEn < this.GRACIA_DIAS * 86400000 && c.okEn <= Date.now() + 3600000) {
        rec = c.rec;
        estado = this.evaluar(rec, hoy);
      } else {
        estado = 'sin_conexion';
      }
    }
    this.estado = estado;
    this.rec = rec;
    if (estado === 'ok') {
      this.quitar();
      const dias = this.diasRestantes(rec, hoy);
      if (dias !== null && dias <= this.AVISO_DIAS) this._avisar(dias);
    } else {
      this.poner(estado, rec);
    }
  },

  // Franja visible arriba mientras quede poco para vencer (se puede cerrar hasta la próxima vez que abra la app)
  _avisar(dias) {
    try { if (sessionStorage.getItem('lic_aviso')) return; } catch (e) { /* nada */ }
    if (document.getElementById('lic-aviso')) return;
    const cuando = dias <= 0 ? 'vence hoy' : dias === 1 ? 'vence mañana' : `vence en ${dias} días`;
    const el = document.createElement('div');
    el.id = 'lic-aviso';
    el.style.cssText = 'position:fixed;left:8px;right:8px;top:8px;z-index:9000;background:#fef3c7;color:#78350f;border:1.5px solid #f59e0b;border-radius:14px;padding:10px 12px;font-size:.9rem;line-height:1.35;display:flex;gap:10px;align-items:center;box-shadow:0 4px 14px rgba(0,0,0,.15)';
    const t = document.createElement('div');
    t.style.flex = '1';
    t.textContent = `Tu servicio ${cuando}. Para renovarlo, envía tu código ${this.id()}` + (this.CONTACTO ? ` al ${this.CONTACTO}.` : ' a quien te dio la app.');
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = 'Cerrar';
    b.style.cssText = 'border:0;border-radius:10px;padding:8px 12px;font:inherit;font-weight:600;background:#f59e0b;color:#fff;cursor:pointer';
    b.onclick = () => { el.remove(); try { sessionStorage.setItem('lic_aviso', '1'); } catch (e) { /* nada */ } };
    el.appendChild(t);
    if (this.WHATSAPP) {
      const w = document.createElement('a');
      w.href = this.wa('Quiero renovar mi servicio.'); w.target = '_blank'; w.rel = 'noopener'; w.textContent = 'Renovar por WhatsApp';
      w.style.cssText = 'border-radius:10px;padding:8px 12px;font-weight:600;background:#16a34a;color:#fff;text-decoration:none;text-align:center';
      el.appendChild(w);
    }
    el.appendChild(b);
    document.body.appendChild(el);
  },

  textos(estado, rec) {
    const extra = rec && rec.msg ? String(rec.msg) : '';
    const t = {
      vencido: ['Servicio vencido', 'El período pagado terminó. Tus datos están guardados y seguros: al renovar, todo sigue como estaba.'],
      bloqueado: ['Servicio suspendido', 'El servicio está suspendido. Tus datos están guardados y seguros: al regularizarlo, todo sigue como estaba.'],
      no_registrado: ['Negocio sin registrar', 'Este negocio todavía no está activado. Envía tu código a quien te dio la app para activarlo.'],
      sin_conexion: ['Falta conexión', `Hace más de ${this.GRACIA_DIAS} días que la app no puede comprobar tu servicio. Conéctate a internet y vuelve a intentar.`]
    }[estado];
    return { titulo: t[0], texto: extra || t[1] };
  },

  poner(estado, rec) {
    const x = this.textos(estado, rec);
    let el = document.getElementById('lic');
    if (!el) { el = document.createElement('div'); el.id = 'lic'; document.body.appendChild(el); }
    el.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#f0f9ff;display:flex;align-items:center;justify-content:center;padding:24px;overflow:auto';
    const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    el.innerHTML = `
      <div style="width:100%;max-width:340px;text-align:center;font-family:inherit;color:#0c2a3f">
        <h2 style="margin:0 0 8px;font-size:1.35rem">${esc(x.titulo)}</h2>
        <p style="margin:0 0 16px;color:#5b7a90;line-height:1.4">${esc(x.texto)}</p>
        <p style="margin:0 0 4px;font-size:.85rem;color:#5b7a90">Código de tu negocio</p>
        <div style="font-size:1.5rem;font-weight:700;letter-spacing:2px;background:#fff;border-radius:12px;padding:10px;margin-bottom:12px">${esc(this.id())}</div>
        ${this.WHATSAPP ? `<a href="${esc(this.wa(estado === 'no_registrado' ? 'Quiero activar mi servicio.' : 'Quiero renovar mi servicio.'))}" target="_blank" rel="noopener" style="display:block;box-sizing:border-box;margin:0 0 10px;border-radius:12px;padding:12px 18px;font-weight:600;background:#16a34a;color:#fff;text-decoration:none">Enviar mi código por WhatsApp</a>` : ''}
        ${this.CONTACTO ? `<p style="margin:0 0 14px;font-size:.92rem">Contacto: <b>${esc(this.CONTACTO)}</b></p>` : ''}
        <button type="button" id="lic-reint" style="border:0;border-radius:12px;padding:12px 18px;font:inherit;font-weight:600;background:#0ea5e9;color:#fff;width:100%;cursor:pointer">Ya pagué: volver a comprobar</button>
        <p id="lic-msg" style="min-height:20px;margin:8px 0 0;font-size:.88rem;color:#dc2626;font-weight:600"></p>
      </div>`;
    el.querySelector('#lic-reint').onclick = async e => {
      e.target.disabled = true;
      await this.revisar();
      e.target.disabled = false;
      const m = document.getElementById('lic-msg');
      if (m) m.textContent = this.estado === 'ok' ? '' : 'Todavía no aparece activo.';
    };
  },

  quitar() { const el = document.getElementById('lic'); if (el) el.remove(); },

  iniciar() {
    if (!this.activa()) return;
    this.revisar();
    setInterval(() => this.revisar(), this.CADA_MIN * 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.revisar(); });
    window.addEventListener('online', () => this.revisar());
  },

  // Línea para Ajustes
  resumen() {
    const ok = this.estado === 'ok';
    const hasta = ok && this.rec && this.rec.hasta ? ' · activo hasta ' + this.rec.hasta : '';
    const wa = this.WHATSAPP ? ` · <a href="${this.wa('Quiero renovar o consultar mi servicio.')}" target="_blank" rel="noopener">Enviar por WhatsApp</a>` : '';
    return `Código de tu negocio: <b>${this.id()}</b>${hasta}${wa}`;
  }
};

document.addEventListener('DOMContentLoaded', () => Licencia.iniciar());