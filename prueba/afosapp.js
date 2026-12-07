/* Pasa un tambo de la libreta (de cualquier programa: DHM, SysCaw, DelPro, SIGEA, FOSAPP) a un respaldo con el formato de
   FOSAPP (zip con fosapp.sqlite), el que carga la Nueva FOSAPP (Tambos → Cargar respaldo) y que la libreta vuelve a leer igual.
   Solo modo veterinario. Los GUID salen de la caravana y la fecha: si se vuelve a pasar el mismo tambo, la app actualiza sin duplicar. */
(function (root) {
  'use strict';
  var T = { MASTITIS: 1, PARTO: 4, SERVICIO: 5, SECADO: 6, ABORTO: 7, CELO: 8, TACTO: 9, CONTROL: 10, BAJA: 11, DESCARTE: 12, CELULAS: 13, SANIDAD: 20 };
  var pad = function (n) { return (n < 10 ? '0' : '') + n; };
  var ESQUEMA = 'create table Productor (ProductorId integer, ProductorNombre text);' +
    'create table Animal (AnimalGUID text primary key, AnimalId text, AnimalFchNac text, AnimalSexo text, AnimalEstadoId integer, AnimalTAlias text,' +
    ' AnimalVUbicacion text, AnimalVLactancia integer, AnimalTRP text, AnimalUnidadId text, AnimalMadreRP text);' +
    'create table Evento (EventoGUID text primary key, AnimalGUID text, EventoFch text, TipoEventoId integer, EventoEstadoId integer);' +
    'create table EventoDato (EventoGUID text, EventoDatoAtrStrId text, EventoDatoAtrValorItem text, EventoDatoTexto text, EventoDatoNro real);' +
    'create table Inseminador (InseminadorId integer, InseminadorNombre text);' +
    'create table CausaBaja (CausaBajaId integer, TipoBajaId integer, CausaBajaDesc text);' +
    'create table ParamProd (ParamProdId text, ParamProdValor text);' +
    'create table Unidad (UnidadId text, UnidadNombre text);';

  // resultado del tacto en la libreta (código propio de cada programa) → ESTADOVACA de FOSAPP:
  // 1 preñada, 2 dudosa, 3 vacía, 8 ciclando; lo demás que no es preñez va como vacía, con su nombre en el ítem
  function estadoVaca(cd) {
    if (!cd) return null;
    var n = String(cd[0] || cd[1] || '');
    if (cd[2] === '2' || /^pre[ñn]/i.test(n)) return [1, 'PRENADA'];
    if (/dud/i.test(n)) return [2, 'DUDOSA'];
    if (/^cic/i.test(n)) return [8, 'CICLANDO'];
    if (cd[2] === '1' || /vac/i.test(n)) return [3, /vac/i.test(n) ? 'VACIA' : n.toUpperCase()];
    return null;
  }

  // DB: la libreta del tambo abierto (todos los programas la arman igual). Devuelve las filas de cada tabla.
  function armar(DB, opts) {
    opts = opts || {};
    var R = { Animal: [], Evento: [], EventoDato: [], Inseminador: [], CausaBaja: [], ParamProd: [], Unidad: [] };
    var codes = DB.codes || {}, vistos = {};
    var ins = {}, nIns = 0, insId = function (n) { if (!n) return null; if (!ins[n]) { ins[n] = ++nIns; R.Inseminador.push([nIns, n]); } return ins[n]; };
    var cz = {}, nCz = 0, causaId = function (d, tipo) { var k = tipo + '|' + d; if (!cz[k]) { cz[k] = ++nCz; R.CausaBaja.push([nCz, tipo, d]); } return cz[k]; };
    var toros = {}, toroG = function (n) {
      n = String(n || '').trim(); if (!n || /^celo$/i.test(n)) return null;
      var g = 'T-' + n.toUpperCase().replace(/[^A-Z0-9ÑÁÉÍÓÚÜ]/g, '');
      if (!toros[g]) { toros[g] = 1; R.Animal.push([g, n, null, 'M', 1, n, null, 0, null, null, null]); }
      return g;
    };
    var ev = function (ag, f, tipo, datos, n) {
      if (!f) return;
      var g = ag + '|' + tipo + '|' + f + (n ? '|' + n : '');
      if (vistos[g]) return; vistos[g] = 1;
      R.Evento.push([g, ag, f, tipo, 1]);
      Object.keys(datos || {}).forEach(function (k) { var d = datos[k]; if (d) R.EventoDato.push([g, k, d.i || '', d.t || '', +d.n || 0]); });
    };
    var uni = (DB.unidades || []).length > 1;
    if (uni) DB.unidades.forEach(function (u) { R.Unidad.push([String(u.id), u.nombre || String(u.id)]); });
    var ubic = function (cat) { return cat === 'seca' ? 'SECA' : cat === 'vaca' ? 'ORDENE' : 'RECRIA'; };

    var hembra = function (a, h, baja) {
      if (!h || !a.rp) return;
      var ag = 'L-' + (baja ? a.key : a.rp);
      var pa = h.pa || [], lac = pa.length ? pa[pa.length - 1][1] || 0 : 0;
      var est = baja ? (a.bTipo === 'muerte' ? 5 : 3) : 1;
      R.Animal.push([ag, String(a.rp), h.fn || null, 'H', est, a.nombre || null, ubic(a.cat), baja ? lac : (a.pN || lac), a.idElec || null, uni && a.u != null ? String(a.u) : null, h.ma || null]);
      pa.forEach(function (p) {
        if (/^A/.test(p[2] || '')) { ev(ag, p[0], T.ABORTO, {}); return; }
        var s = String(p[2] || '').split('/');
        ev(ag, p[0], T.PARTO, { TIPOPARTO: { i: 'NORMAL' }, TERNEROSX1: s[0] ? { t: s[0] } : null, TERNEROSX2: s[1] ? { t: s[1] } : null, LACTANCIA: { n: Math.max(0, (p[1] || 1) - 1) }, PADREANIMALGUID: p[3] ? { t: toroG(p[3]) } : null });
        if (p[5]) ev(ag, p[5], T.SECADO, {});
      });
      (h.ab || []).forEach(function (f) { ev(ag, f, T.ABORTO, {}); });
      (h.ev || []).forEach(function (e) {
        if (e[1] === 'C') ev(ag, e[0], T.CELO, {});
        else ev(ag, e[0], T.SERVICIO, { TOROGUID: e[2] ? { t: toroG(e[2]) } : null, INSEMINADORID: e[3] ? { n: insId(e[3]) } : null });
      });
      (h.ta || []).forEach(function (t) { var e = estadoVaca(codes[t[1]]); if (e) ev(ag, t[0], T.TACTO, { ESTADOVACA: { n: e[0], i: e[1] } }); });
      (h.ct || []).forEach(function (c) {
        if (c[1] > 0) ev(ag, c[0], T.CONTROL, { LITROSAM: { n: c[1] } });
        if (c[2] > 0 || c[3] > 0 || c[4] > 0) ev(ag, c[0], T.CELULAS, { GRASA: c[2] > 0 ? { n: c[2] } : null, PROTEINA: c[3] > 0 ? { n: c[3] } : null, RCS: c[4] > 0 ? { n: c[4] } : null });
      });
      (h.sa || []).forEach(function (x, i) {
        if (x[1] === 'S') return; // tratamiento de secado: va con el secado
        ev(ag, x[0], x[1] === 'M' ? T.MASTITIS : T.SANIDAD, { SANTIPO: x[1] === 'M' ? null : { t: x[1] }, DIAGNOSTICO: x[2] ? { t: x[2] } : null, TRATAMIENTO: x[3] ? { t: x[3] } : null }, i + 1);
      });
      if (a.dFecha) ev(ag, a.dFecha, T.DESCARTE, { MOTIVODESCARTE: { n: /mastit/i.test(a.rech || '') ? 1 : /reprod/i.test(a.rech || '') ? 2 : 0 } });
      if (baja && a.bFecha) {
        var tipo = a.bTipo === 'muerte' ? 2 : 1;
        ev(ag, a.bFecha, T.BAJA, { CAUSABAJAID: { n: causaId(a.bCausa || (tipo === 2 ? 'Muerte' : 'Venta'), tipo) }, TIPOBAJA: { n: tipo } });
      }
    };
    (DB.todos || DB.animales || []).forEach(function (a) { hembra(a, DB.hist && DB.hist[a.rp], false); });
    (DB.bajasT || DB.bajas || []).forEach(function (b) { var h = DB.hist && DB.hist[b.key]; if (h && !h.corto) hembra(b, h, true); });
    var cf = DB.config || {};
    if (cf.pev > 0) R.ParamProd.push(['PEV', String(cf.pev)]);
    if (cf.iniMes >= 1) R.ParamProd.push(['MESSERV1INI', String(cf.iniMes)]);
    R.Productor = [[0, opts.nombre || DB.tambo || 'Tambo']];
    return R;
  }

  // SQL: sql.js ya iniciado; XLSX: para armar el zip. Devuelve { bytes, nombre, animales, eventos }
  function respaldo(DB, SQL, XLSX, opts) {
    opts = opts || {};
    var R = armar(DB, opts), db = new SQL.Database();
    try {
      db.exec(ESQUEMA);
      db.exec('begin');
      Object.keys(R).forEach(function (t) {
        if (!R[t].length) return;
        var st = db.prepare('insert or ignore into ' + t + ' values (' + R[t][0].map(function () { return '?'; }).join(',') + ')');
        R[t].forEach(function (r) { st.run(r); }); st.free();
      });
      db.exec('commit');
      var sq = db.export();
    } finally { db.close(); }
    var z = XLSX.CFB.utils.cfb_new();
    XLSX.CFB.utils.cfb_add(z, 'fosapp.sqlite', sq);
    var bytes = XLSX.CFB.write(z, { type: 'array', fileType: 'zip', compression: true });
    var f = DB.fecha || new Date().toISOString().slice(0, 10), p = f.split('-');
    var limpio = String(opts.nombre || DB.tambo || 'Tambo').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '');
    return { bytes: new Uint8Array(bytes), nombre: 'DB' + (+p[2]) + p[1] + p[0] + '_' + limpio + '.zip', animales: R.Animal.filter(function (a) { return a[3] === 'H'; }).length, eventos: R.Evento.length };
  }

  var api = { armar: armar, respaldo: respaldo, estadoVaca: estadoVaca };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.AFosapp = api;
})(typeof self !== 'undefined' ? self : this);
