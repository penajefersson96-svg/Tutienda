/* =========================================================
   TASA - Dólar BCV y calculadora $ <-> Bs
   Otros módulos pueden usar: Tasa.toBs(usd), Tasa.toUsd(bs)
   ========================================================= */

const Tasa = {
  valor() { return Store.getTasa().valor || 0; },
  toBs(usd) { return Utils.num(usd) * Tasa.valor(); },
  toUsd(bs) {
    const v = Tasa.valor();
    return v > 0 ? Utils.num(bs) / v : 0;
  }
};

/* ---------- Actualización automática ----------
   - Al abrir la app, cada 15 min mientras está abierta, al volver a verla
     y al volver el internet.
   - Pide la tasa si no hay, si es de otro día o si tiene más de 1 hora.
   - Si escribiste la tasa a mano HOY, no la pisa hasta mañana.
   - Rechaza valores raros (cambio de más de 35 % de golpe).
   - Sin internet no pasa nada: sigue con la última guardada. */
Tasa.auto = {
  URL: 'https://ve.dolarapi.com/v1/dolares/oficial',
  CADA_MIN: 15,
  VIEJA_MS: 60 * 60 * 1000,
  enCurso: false,
  ultimoIntento: 0,

  necesita() {
    const t = Store.getTasa();
    if (!(t.valor > 0)) return true;
    if (t.manual && t.fecha === Utils.today()) return false;
    if (t.fecha !== Utils.today()) return true;
    return Date.now() - (t.ts || 0) > this.VIEJA_MS;
  },

  async traer(forzar) {
    if (this.enCurso) return { ok: false, motivo: 'en curso' };
    if (!forzar && Date.now() - this.ultimoIntento < 60 * 1000) return { ok: false, motivo: 'reciente' };
    this.enCurso = true;
    this.ultimoIntento = Date.now();
    try {
      let data = null, fallo = null;
      for (let i = 0; i < 2 && !data; i++) {              // 2 intentos
        const ctrl = new AbortController();
        const to = setTimeout(() => ctrl.abort(), 8000);
        try {
          const r = await fetch(this.URL, { cache: 'no-store', signal: ctrl.signal });
          if (!r.ok) throw new Error('http ' + r.status);
          data = await r.json();
        } catch (e) { fallo = e; } finally { clearTimeout(to); }
      }
      if (!data) return { ok: false, motivo: 'sin conexión' };

      const v = Math.round(Number(data.promedio ?? data.venta) * 100) / 100;
      if (!(v > 0 && v < 100000)) return { ok: false, motivo: 'valor inválido' };

      const t = Store.getTasa();
      if (!forzar && t.valor > 0 && Math.abs(v / t.valor - 1) > 0.35) {
        if (window.Monitor) Monitor.registrar('aviso', 'Tasa automática rechazada por cambio brusco: ' + t.valor + ' -> ' + v, 'tasa.js');
        return { ok: false, motivo: 'cambio brusco' };
      }

      const cambio = v !== t.valor;
      const nueva = { valor: v, fecha: Utils.today(), ts: Date.now(), auto: true };
      if (cambio || t.fecha !== Utils.today() || t.manual) Store.set('tasa', nueva);
      else Store.setQuiet('tasa', nueva);                 // solo renueva la hora, sin avisar a nadie

      if (cambio) this.refrescarPantalla();
      return { ok: true, valor: v, cambio };
    } catch (e) {
      if (window.Monitor) Monitor.registrar('error', 'Tasa automática: ' + (e && e.message), 'tasa.js');
      return { ok: false, motivo: 'error' };
    } finally {
      this.enCurso = false;
    }
  },

  // Redibuja la sección actual, salvo que ella esté escribiendo o haya una ventana abierta
  refrescarPantalla() {
    try {
      const a = document.activeElement;
      const escribiendo = a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName);
      const ventana = document.getElementById('modal-backdrop');
      if (escribiendo || (ventana && ventana.classList.contains('open'))) return;
      if (typeof App !== 'undefined' && App.render) { App.render(); UI.icons(); }
    } catch (e) { /* nada */ }
  },

  revisar(forzar) { if (forzar || this.necesita()) return this.traer(!!forzar && forzar === 'duro'); },

  iniciar() {
    this.revisar();
    setInterval(() => this.revisar(), this.CADA_MIN * 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.revisar(); });
    window.addEventListener('online', () => this.revisar());
  }
};

Modules.calculadora = {
  
  render(container) {
    const { valor, fecha } = Store.getTasa();
    const hayTasa = valor > 0;
    const desactualizada = hayTasa && fecha !== Utils.today();
    const montos = [1, 5, 10, 20, 50, 100];
    
    container.innerHTML = `
      <div class="stack">

        <!-- TASA DEL DÍA -->
        <div class="card">
          <div class="row-between">
            <div class="stat">
              <span class="stat-label">Tasa BCV actual</span>
              <span class="stat-value">${hayTasa ? Utils.bs(valor) : 'Sin tasa'}</span>
              <span class="stat-sub">
                ${hayTasa ? 'Actualizada: ' + Utils.formatDate(fecha) + (Store.getTasa().auto ? ' · automática' : Store.getTasa().manual ? ' · a mano' : '') : 'Se trae sola con internet. También puedes escribirla.'}
              </span>
            </div>
            ${desactualizada ? '<span class="badge badge-warning">Actualízala hoy</span>' : ''}
            ${hayTasa && !desactualizada ? '<span class="badge badge-success">Al día</span>' : ''}
          </div>

          <form class="form mt" id="tasa-form">
            <div class="field">
              <label for="tasa-input">Tasa de hoy (Bs por 1 $)</label>
              <input id="tasa-input" type="text" inputmode="decimal"
                     placeholder="Ej: 45,50" value="${hayTasa ? valor : ''}" autocomplete="off">
            </div>
            <div class="row">
              <button type="submit" class="btn btn-primary">
                <i data-lucide="check"></i> Guardar tasa
              </button>
              <button type="button" class="btn btn-soft" id="tasa-auto">
                <i data-lucide="refresh-cw"></i> Traer automática
              </button>
            </div>
            <span class="hint muted" style="font-size:.76rem">
              La tasa se actualiza sola cuando hay internet. Si escribes una a mano, vale solo por hoy.
            </span>
          </form>
        </div>

        <!-- CALCULADORA -->
        <div class="card">
          <div class="card-title">Calculadora</div>
          <div class="form-row">
            <div class="field">
              <label for="calc-usd">Dólares ($)</label>
              <input id="calc-usd" type="text" inputmode="decimal" placeholder="0,00" autocomplete="off" ${hayTasa ? '' : 'disabled'}>
            </div>
            <div class="field">
              <label for="calc-bs">Bolívares (Bs)</label>
              <input id="calc-bs" type="text" inputmode="decimal" placeholder="0,00" autocomplete="off" ${hayTasa ? '' : 'disabled'}>
            </div>
          </div>
          <div class="mt stat" id="calc-result">
            <span class="stat-label">Total a cobrar en bolívares</span>
            <span class="stat-value" style="color:var(--primary-600)">0,00 Bs</span>
          </div>
        </div>

        ${Cambios.cardHtml()}

        <!-- TABLA RÁPIDA -->
        <div class="card">
          <div class="card-title">Referencia rápida</div>
          ${hayTasa ? `
          <div class="table-wrap">
            <table>
              <thead><tr><th>Dólares</th><th class="text-right">Bolívares</th></tr></thead>
              <tbody>
                ${montos.map(m => `
                  <tr>
                    <td class="bold">${Utils.usd(m)}</td>
                    <td class="text-right">${Utils.bs(m * valor)}</td>
                  </tr>`).join('')}
              </tbody>
            </table>
          </div>` : `<p class="muted">Guarda la tasa para ver la tabla.</p>`}
        </div>

      </div>`;
    
    this.bind(container);
  },
  
  bind(container) {
    const form = container.querySelector('#tasa-form');
    const usd = container.querySelector('#calc-usd');
    const bs = container.querySelector('#calc-bs');
    const result = container.querySelector('#calc-result .stat-value');
    Cambios.montar(container);
    
    // Guardar tasa a mano
    form.addEventListener('submit', e => {
      e.preventDefault();
      const v = Utils.num(container.querySelector('#tasa-input').value);
if (v <= 0 || v > 100000) return UI.toast('Escribe una tasa válida', 'error');
      Store.set('tasa', { valor: v, fecha: Utils.today(), ts: Date.now(), manual: true });
      UI.toast('Tasa guardada');
      this.render(container);
      UI.icons();
    });
    
    // Traer tasa automática ahora mismo
    container.querySelector('#tasa-auto').addEventListener('click', async btn => {
      const button = btn.currentTarget;
      button.disabled = true;
      const r = await Tasa.auto.traer(true);
      if (r.ok) {
        UI.toast('Tasa actualizada: ' + Utils.bs(r.valor));
        this.render(container);
        UI.icons();
      } else {
        UI.toast('No se pudo traer (' + r.motivo + '). Escríbela a mano.', 'error');
        button.disabled = false;
      }
    });
    
    // Calculadora en vivo ($ -> Bs y Bs -> $)
    usd.addEventListener('input', () => {
      const bolivares = Tasa.toBs(usd.value);
      bs.value = usd.value.trim() ? bolivares.toFixed(2) : '';
      result.textContent = Utils.bs(bolivares);
    });
    
    bs.addEventListener('input', () => {
      const dolares = Tasa.toUsd(bs.value);
      usd.value = bs.value.trim() ? dolares.toFixed(2) : '';
      result.textContent = Utils.bs(Utils.num(bs.value));
    });
  }
};

// Arranca la actualización automática cuando los datos están listos
Store.listo.then(() => Tasa.auto.iniciar());