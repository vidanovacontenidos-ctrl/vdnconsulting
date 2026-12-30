/* El catálogo de equipos de VND Studio.
 *
 * Todo sale de equipos.json. El build ya escribió la lista en el HTML —para
 * que el buscador la lea— y acá se vuelve a leer el archivo, así cambiar un
 * precio o marcar una vendida es editar el JSON y nada más.
 *
 * Los filtros no están escritos a mano: se deducen de los equipos cargados.
 * Un filtro que no separa nada (todos la misma marca) no se muestra, y cada
 * opción lleva cuántos equipos tiene detrás. Así el catálogo sirve igual con
 * tres equipos que con ochenta, y el día que entren celulares aparecen sus
 * filtros solos.
 */
(function () {
  'use strict';

  var WSP = 'https://wa.me/5491125719820';
  var CATS = {
    notebook: 'Notebooks', celular: 'Celulares', tablet: 'Tablets',
    monitor: 'Monitores', accesorio: 'Accesorios'
  };

  var CAT = [];                 // los equipos
  var sel = {};                 // filtros elegidos
  var orden = 'relevancia';
  var busca = '';

  /* ── de texto libre a opción de filtro ────────────────────────────────
     Los campos se cargan a mano, así que "Intel Core i5 8250U" y
     "Core i5-1135G7" tienen que caer en la misma opción. Lo que no se
     reconoce queda afuera del filtro, nunca se inventa una categoría. */
  function cpu(s) {
    if (!s) return '';
    var t = String(s);
    var m = t.match(/\b(?:core\s*)?(i[3579])\b/i);
    if (m) return 'Core ' + m[1].toLowerCase();
    m = t.match(/\bryzen\s*([3579])\b/i);
    if (m) return 'Ryzen ' + m[1];
    m = t.match(/\bapple\s*(m[1-4])\b/i) || t.match(/\b(m[1-4])\s*(?:pro|max)?\b/i);
    if (m) return 'Apple ' + m[1].toUpperCase();
    m = t.match(/\b(celeron|pentium|athlon|snapdragon|dimensity|exynos|xeon)\b/i);
    if (m) return m[1].charAt(0).toUpperCase() + m[1].slice(1).toLowerCase();
    return '';
  }
  function gigas(s) {
    if (!s) return '';
    var t = String(s);
    var m = t.match(/(\d+(?:[.,]\d+)?)\s*tb/i);
    if (m) return String(m[1]).replace('.', ',') + ' TB';
    m = t.match(/(\d+)\s*gb/i);
    return m ? m[1] + ' GB' : '';
  }
  function pulgadas(s) {
    if (!s) return '';
    var m = String(s).match(/(\d{1,2}(?:[.,]\d)?)\s*(?:"|''|pulg|in\b)/i);
    return m ? m[1].replace('.', ',') + '"' : '';
  }
  function sistema(s) {
    if (!s) return '';
    var t = String(s);
    var m = t.match(/windows\s*(\d+)/i);
    if (m) return 'Windows ' + m[1];
    m = t.match(/\b(macos|mac os|ubuntu|linux|android|ios|chrome ?os)\b/i);
    if (m) return m[1].replace(/\s/g, '').toLowerCase() === 'macos' ? 'macOS'
      : m[1].charAt(0).toUpperCase() + m[1].slice(1);
    if (/sin sistema|libre|freedos/i.test(t)) return 'Sin sistema';
    return '';
  }

  /* El orden de las facetas es el orden en que alguien decide: primero qué
     cosa busca, después en qué estado, después la marca, y recién ahí lo
     técnico. El precio va al final porque se mira cuando lo demás ya cerró. */
  var FACETAS = [
    { k: 'categoria', t: 'Equipo', v: function (e) { var c = e.categoria || 'notebook'; return CATS[c] || c; } },
    { k: 'tipo', t: 'Condición', v: function (e) { return (e.tipo || 'usada') === 'nueva' ? 'Nueva' : 'Usada'; } },
    { k: 'marca', t: 'Marca', v: function (e) { return (e.marca || '').trim(); } },
    { k: 'cpu', t: 'Procesador', v: function (e) { return cpu(e.procesador); } },
    { k: 'ram', t: 'Memoria', v: function (e) { return gigas(e.memoria); }, num: true },
    { k: 'disco', t: 'Almacenamiento', v: function (e) { return gigas(e.disco); }, num: true },
    { k: 'pantalla', t: 'Pantalla', v: function (e) { return pulgadas(e.pantalla); }, num: true },
    { k: 'sistema', t: 'Sistema', v: function (e) { return sistema(e.sistema); } },
    { k: 'moneda', t: 'Moneda', v: function (e) { return e.moneda || 'ARS'; } },
    { k: 'estado', t: 'Disponibilidad', v: function (e) {
        var s = e.estado || 'disponible';
        return s === 'disponible' ? 'Disponible' : s === 'reservado' ? 'Reservada' : 'Vendida';
      } }
  ];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function plata(e) {
    var m = (e.moneda || 'ARS') === 'ARS' ? '$' : 'US$';
    return m + String(e.precio).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  }
  /* para ordenar opciones como "8 GB", "16 GB", "1 TB", "14""  */
  function peso(s) {
    var m = String(s).match(/(\d+(?:,\d+)?)/);
    if (!m) return 0;
    var n = parseFloat(m[1].replace(',', '.'));
    return /tb/i.test(s) ? n * 1024 : n;
  }

  /* ── el precio, en tramos sacados de los propios equipos ──────────────
     Sólo tiene sentido con una moneda a la vista: mezclar pesos y dólares en
     el mismo tramo sería mentir. Si hay de las dos, primero se elige moneda. */
  function monedaUnica(l) {
    var ms = {};
    l.forEach(function (e) { ms[e.moneda || 'ARS'] = true; });
    var k = Object.keys(ms);
    return k.length === 1 ? k[0] : null;
  }
  function tramos(l) {
    var mon = monedaUnica(l);
    if (!mon || l.length < 4) return null;
    var p = l.map(function (e) { return Number(e.precio) || 0; }).sort(function (a, b) { return a - b; });
    var a = p[Math.floor(p.length / 3)], b = p[Math.floor(2 * p.length / 3)];
    if (!(a > 0) || a === b || p[0] === p[p.length - 1]) return null;
    var sig = mon === 'ARS' ? '$' : 'US$';
    var fmt = function (n) { return sig + String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); };
    return [
      { id: 'bajo', n: 'Hasta ' + fmt(a), ok: function (e) { return e.precio <= a; } },
      { id: 'medio', n: fmt(a) + ' a ' + fmt(b), ok: function (e) { return e.precio > a && e.precio <= b; } },
      { id: 'alto', n: 'Más de ' + fmt(b), ok: function (e) { return e.precio > b; } }
    ];
  }

  /* ── filtrado ─────────────────────────────────────────────────────── */
  function pasaTexto(e) {
    if (!busca) return true;
    var t = [e.marca, e.modelo, e.procesador, e.memoria, e.disco, e.pantalla,
      e.sistema, e.condicion, e.extras].filter(Boolean).join(' ').toLowerCase();
    return busca.toLowerCase().split(/\s+/).every(function (w) { return t.indexOf(w) >= 0; });
  }
  /* salvo la faceta que se está contando, para que los números de cada
     opción digan "cuántos quedarían si tocás esto", como en cualquier tienda */
  function pasa(e, salvo) {
    if (!pasaTexto(e)) return false;
    for (var i = 0; i < FACETAS.length; i++) {
      var f = FACETAS[i];
      if (f.k === salvo) continue;
      if (sel[f.k] && f.v(e) !== sel[f.k]) return false;
    }
    if (salvo !== 'precio' && sel.precio) {
      var tr = (tramos(CAT.filter(function (x) { return pasa(x, 'precio'); })) || [])
        .filter(function (t) { return t.id === sel.precio; })[0];
      if (tr && !tr.ok(e)) return false;
    }
    return true;
  }
  function filtrados() {
    return CAT.filter(function (e) { return pasa(e, null); });
  }

  /* ── pintar ───────────────────────────────────────────────────────── */
  function tarjeta(e) {
    var est = e.estado || 'disponible', f = e.fotos || [];
    var img = f.length
      ? '<img src="fotos/' + esc(f[0]) + '" alt="' + esc(e.marca + ' ' + e.modelo) +
        '" loading="lazy" decoding="async">'
      : '<span class="vacia">Sin foto</span>';
    var sena = est === 'disponible' ? '' :
      '<span class="sena ' + est + '">' + (est === 'reservado' ? 'Reservada' : 'Vendida') + '</span>';
    var linea = [e.procesador, e.memoria, e.disco].filter(Boolean).map(esc).join(' · ');
    var boton = est === 'vendido' ? '' :
      '<button class="ver" type="button" data-eq="' + esc(e.id) + '">Ver ficha</button>';
    return '<li class="eq ' + est + '" id="eq-' + esc(e.id) + '">' +
      '<div class="foto">' + img + sena + '</div><div class="cuerpo">' +
      '<h3>' + esc(e.marca) + ' ' + esc(e.modelo) + '</h3>' +
      '<p class="ficha">' + linea + '</p>' +
      '<p class="ficha">' + esc(e.condicion) + '</p>' +
      '<div class="pie"><span class="precio">' + plata(e) +
      '<small>' + esc(e.moneda || 'ARS') + '</small></span>' + boton + '</div>' +
      '</div></li>';
  }

  function pintarFiltros() {
    var cont = document.querySelector('#filtro .grupos');
    if (!cont) return;
    var html = '';

    FACETAS.forEach(function (f) {
      var cuentas = {};
      CAT.forEach(function (e) {
        var v = f.v(e);
        if (!v) return;
        if (!(v in cuentas)) cuentas[v] = 0;
        if (pasa(e, f.k)) cuentas[v]++;
      });
      var ops = Object.keys(cuentas);
      if (ops.length < 2) return;                 // un filtro que no separa, no va
      ops.sort(f.num ? function (a, b) { return peso(a) - peso(b); }
                     : function (a, b) { return a.localeCompare(b, 'es'); });
      html += '<div class="grupo-f"><span class="rot-f">' + f.t + '</span><div class="chips">' +
        '<button type="button" class="todo" data-g="' + f.k + '" data-f="" aria-pressed="' +
          (sel[f.k] ? 'false' : 'true') + '">Todos</button>' +
        ops.map(function (v) {
          return '<button type="button" data-g="' + f.k + '" data-f="' + esc(v) + '"' +
            (cuentas[v] ? '' : ' disabled') +
            ' aria-pressed="' + (sel[f.k] === v ? 'true' : 'false') + '">' +
            esc(v) + '<i>' + cuentas[v] + '</i></button>';
        }).join('') + '</div></div>';
    });

    var tr = tramos(CAT.filter(function (e) { return pasa(e, 'precio'); }));
    if (tr) {
      html += '<div class="grupo-f"><span class="rot-f">Precio</span><div class="chips">' +
        '<button type="button" class="todo" data-g="precio" data-f="" aria-pressed="' +
          (sel.precio ? 'false' : 'true') + '">Todos</button>' +
        tr.map(function (t) {
          var n = CAT.filter(function (e) { return pasa(e, 'precio') && t.ok(e); }).length;
          return '<button type="button" data-g="precio" data-f="' + t.id + '"' +
            (n ? '' : ' disabled') + ' aria-pressed="' + (sel.precio === t.id ? 'true' : 'false') +
            '">' + esc(t.n) + '<i>' + n + '</i></button>';
        }).join('') + '</div></div>';
    }

    var activos = Object.keys(sel).filter(function (k) { return sel[k]; }).length;
    if (activos) {
      html += '<button type="button" class="limpiar" id="limpiar">Limpiar filtros (' + activos + ')</button>';
    }
    cont.innerHTML = html;
  }

  function pintar() {
    var pri = { disponible: 0, reservado: 1, vendido: 2 };
    var l = filtrados().slice();
    /* Con pesos y dólares en la misma lista, comparar los números sería un
       disparate: 980 dólares quedaría antes que 280.000 pesos. Se agrupa por
       moneda y se ordena adentro de cada una. No hay cotización que inventar. */
    var porMon = function (a, b) { return (a.moneda || 'ARS').localeCompare(b.moneda || 'ARS'); };
    if (orden === 'barato') l.sort(function (a, b) { return porMon(a, b) || a.precio - b.precio; });
    else if (orden === 'caro') l.sort(function (a, b) { return porMon(a, b) || b.precio - a.precio; });
    else l.sort(function (a, b) {
      return (pri[a.estado || 'disponible'] || 0) - (pri[b.estado || 'disponible'] || 0);
    });

    var rej = document.getElementById('rejilla');
    if (!l.length) {
      rej.outerHTML = '<div id="rejilla"><p class="sinnada">' +
        (CAT.length
          ? 'Ningún equipo coincide con esa búsqueda. Probá sacando algún filtro, o escribinos y lo buscamos.'
          : 'Por ahora no hay equipos publicados. Escribinos por WhatsApp y te avisamos cuando entre el próximo.') +
        '</p></div>';
    } else {
      rej.outerHTML = '<ul class="rejilla" id="rejilla">' + l.map(tarjeta).join('') + '</ul>';
    }

    var d = l.filter(function (e) { return (e.estado || 'disponible') === 'disponible'; }).length;
    var txt = l.length + (l.length === 1 ? ' equipo' : ' equipos') +
      (d !== l.length ? ' · ' + d + ' disponible' + (d === 1 ? '' : 's') : '');
    [].forEach.call(document.querySelectorAll('.cuenta'), function (c) { c.textContent = txt; });
  }

  function refrescar() { pintarFiltros(); pintar(); }

  /* ── ficha ────────────────────────────────────────────────────────── */
  function abrir(id) {
    var e = CAT.filter(function (x) { return x.id === id; })[0];
    if (!e) return;
    var dlg = document.getElementById('ficha');
    var campos = [['Condición', e.condicion], ['Procesador', e.procesador],
      ['Memoria', e.memoria], ['Disco', e.disco], ['Pantalla', e.pantalla],
      ['Sistema', e.sistema], ['Batería', e.bateria], ['Incluye', e.extras]];
    var dl = campos.filter(function (c) { return c[1]; })
      .map(function (c) { return '<dt>' + c[0] + '</dt><dd>' + esc(c[1]) + '</dd>'; }).join('');
    var fotos = (e.fotos || []).map(function (f) {
      return '<img src="fotos/' + esc(f) + '" alt="' + esc(e.marca + ' ' + e.modelo) +
        '" loading="lazy" decoding="async">';
    }).join('');
    var msj = encodeURIComponent('Hola, me interesa la ' + e.marca + ' ' + e.modelo +
      ' que vi en el catálogo. ¿Sigue disponible?');
    document.getElementById('fTitulo').textContent = e.marca + ' ' + e.modelo;
    document.getElementById('fCuerpo').innerHTML =
      (fotos ? '<div class="tiras">' + fotos + '</div>' : '') +
      '<div class="detalle"><dl>' + dl + '</dl>' +
      (e.nota ? '<p class="nota">' + esc(e.nota) + '</p>' : '') +
      '<div class="cierre-eq"><span class="precio">' + plata(e) + ' ' + esc(e.moneda || 'ARS') + '</span>' +
      '<a class="wsp" href="' + WSP + '?text=' + msj + '" target="_blank" rel="noopener">' +
      'Consultar por WhatsApp</a></div></div>';
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  }

  /* ── eventos ──────────────────────────────────────────────────────── */
  document.addEventListener('click', function (ev) {
    var t = ev.target;
    var v = t.closest && t.closest('[data-eq]');
    if (v) { abrir(v.dataset.eq); return; }

    var f = t.closest && t.closest('#filtro button[data-g]');
    if (f) {
      sel[f.dataset.g] = f.dataset.f || '';
      refrescar();
      return;
    }
    if (t.closest && t.closest('#limpiar')) { sel = {}; busca = '';
      var b = document.getElementById('busca'); if (b) b.value = '';
      refrescar(); return; }

    /* la tarjeta entera abre la ficha: en el teléfono nadie apunta al botón */
    var c = t.closest && t.closest('.eq:not(.vendido)');
    if (c) abrir(c.id.replace(/^eq-/, ''));
  });

  document.addEventListener('DOMContentLoaded', function () {
    var dlg = document.getElementById('ficha');
    document.getElementById('fCerrar').addEventListener('click', function () { dlg.close(); });
    dlg.addEventListener('click', function (ev) { if (ev.target === dlg) dlg.close(); });

    var b = document.getElementById('busca');
    if (b) b.addEventListener('input', function () { busca = b.value.trim(); refrescar(); });
    var o = document.getElementById('orden');
    if (o) o.addEventListener('change', function () { orden = o.value; pintar(); });

    fetch('equipos.json', { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (d) {
        CAT = d.equipos || [];
        refrescar();
        var fe = document.querySelector('.fecha');
        if (d.actualizado && fe) fe.textContent = 'Precios y disponibilidad al ' + d.actualizado + '.';
        /* en el teléfono el filtro arranca plegado: primero el producto */
        var fl = document.getElementById('filtro');
        if (fl && matchMedia('(max-width:900px)').matches) fl.removeAttribute('open');
      })
      .catch(function () { /* queda lo que escribió el build */ });
  });
})();
