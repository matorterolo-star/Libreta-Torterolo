/* © Dr. Mauro Torterolo — Libreta de vacas. Todos los derechos reservados. Uso exclusivo de sus clientes. */
(function (root) {
  'use strict';

  var GEST = 283, SECADO = 60, DX_MIN = 35;
  var pad = function (n) { return String(n).padStart(2, '0'); };

  /* ---------- fechas ---------- */
  function ymd(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function dateToISO(d) { return ymd(new Date(d.getTime() + 6 * 3600 * 1000)); }
  function parseDMY(v) {
    if (v == null || v === '') return null;
    if (v instanceof Date) return isNaN(v) ? null : dateToISO(v);
    var m = String(v).trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/);
    if (!m) return null;
    var y = +m[3]; if (y < 100) y += 2000;
    return y + '-' + pad(+m[2]) + '-' + pad(+m[1]);
  }
  function P(s) { var a = s.split('-').map(Number); return new Date(a[0], a[1] - 1, a[2], 12); }
  function diffDays(a, b) { return Math.round((P(a) - P(b)) / 864e5); }
  function addDays(s, n) { var d = P(s); d.setDate(d.getDate() + n); return ymd(d); }
  function fmt(s) { return s ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : ''; }
  function rel(n) {
    if (n === 0) return 'hoy';
    if (n === 1) return 'mañana';
    if (n === -1) return 'ayer';
    return n > 0 ? 'en ' + n + ' días' : 'hace ' + (-n) + ' días';
  }


  /* ---------- cálculos ---------- */
  function esServicio(a) { return !!a.sFecha && !/^celo/i.test(a.toro || ''); }
  function derive(a, today) {
    var o = {
      partoProb: a.partoProb, partoEstimado: false, secado: null,
      diasParto: a.pFecha ? diffDays(today, a.pFecha) : null,
      diasServ: a.sFecha ? diffDays(today, a.sFecha) : null,
      pendienteTacto: false, servDespuesTacto: false
    };
    if (a.estado === 'prenada') {
      if (!o.partoProb && esServicio(a)) { o.partoProb = addDays(a.sFecha, GEST); o.partoEstimado = true; }
      if (o.partoProb) o.secado = addDays(o.partoProb, -SECADO);
    } else if (esServicio(a)) {
      o.servDespuesTacto = !!(a.tFecha && a.sFecha > a.tFecha);
      if ((!a.tFecha || a.tFecha < a.sFecha) && o.diasServ >= DX_MIN) o.pendienteTacto = true;
    }
    return o;
  }

  function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim(); }
  function search(animales, q) {
    q = norm(q);
    if (!q) return [];
    var tokens = q.split(/\s+/), out = [];
    // ID electrónico: se busca por sus últimos 8 números (desde 5 dígitos escritos)
    var qd = q.replace(/\s+/g, ''); if (!/^\d{5,8}$/.test(qd)) qd = null;
    animales.forEach(function (a) {
      var n = a._n || (a._n = norm(a.nombre)), r = norm(a.rp), score = 0; // caravana sin distinguir mayúsculas: TZ0079 se encuentra escribiendo tz0079
      if (r === q) score = 100;
      else if (r.indexOf(q) === 0) score = 80;
      else if (qd && a.idElec && a.idElec.slice(-8) === qd) score = 95;
      else if (qd && a.idElec && a.idElec.slice(-8).indexOf(qd) === 0) score = 70;
      else if (n.indexOf(q) >= 0) score = 60;
      else if (tokens.every(function (t) { return n.indexOf(t) >= 0 || r.indexOf(t) === 0; })) score = 50;
      else if (q.length >= 3 && r.indexOf(q) >= 0) score = 40;
      if (score) out.push([score, a]);
    });
    out.sort(function (x, y) {
      return (y[0] - x[0]) || (x[1].rp.length - y[1].rp.length) || x[1].rp.localeCompare(y[1].rp, 'es', { numeric: true });
    });
    return out.map(function (x) { return x[1]; });
  }
  function conteo(animales) {
    var c = { prenada: 0, servida: 0, vacia: 0, ciclando: 0, apta: 0, sin: 0, otro: 0 };
    animales.forEach(function (a) { c[a.estado] = (c[a.estado] || 0) + 1; });
    return c;
  }

  /* ---------- listas y resumen ---------- */
  function tareas(animales, hoy, ventana) {
    var tactar = [], secar = [], partos = [];
    animales.forEach(function (a) {
      var d = derive(a, hoy);
      if (d.pendienteTacto) tactar.push({ a: a, dias: d.diasServ, fecha: a.sFecha });
      if (a.estado === 'prenada' && d.partoProb) {
        var ds = diffDays(d.secado, hoy), dp = diffDays(d.partoProb, hoy);
        if (dp >= 0) {
          if (ds <= ventana && a.cat !== 'vaquillona' && a.cat !== 'seca') secar.push({ a: a, dias: ds, fecha: d.secado });
          if (dp <= ventana) partos.push({ a: a, dias: dp, fecha: d.partoProb });
        }
      }
    });
    tactar.sort(function (x, y) { return y.dias - x.dias; });
    secar.sort(function (x, y) { return x.dias - y.dias; });
    partos.sort(function (x, y) { return x.dias - y.dias; });
    return { tactar: tactar, secar: secar, partos: partos };
  }
  // Proyección del rodeo adulto a mitad de cada mes: en ordeñe, secas (secado hasta 30 días antes del parto) y preparto (30 días antes del parto).
  // Vaquillonas preñadas entran al preparto 30 días antes del parto y después pasan a ordeñe. No descuenta descartes ni muertes.
  var PREPARTO = 30;
  // lim: última fecha de parto que ya está confirmada por tacto (fecha de los datos + gestación - días hasta el diagnóstico)
  // sal (opcional): { rp: fecha de salida estimada } para simular descartes; desde esa fecha la vaca deja de contar
  function proyeccion(animales, hoy, nMeses, lim, sal) {
    var y = +hoy.slice(0, 4), m = +hoy.slice(5, 7) - 1, out = [];
    var info = animales.map(function (a) {
      var d = derive(a, hoy), P = a.estado === 'prenada' && d.partoProb && d.partoProb >= hoy ? d.partoProb : null;
      return { a: a, P: P, S: P ? addDays(P, -SECADO) : null, R: P ? addDays(P, -PREPARTO) : null };
    });
    for (var i = 0; i < (nMeses || 12); i++) {
      var yy = y + Math.floor((m + i) / 12), mm = (m + i) % 12, D = i === 0 ? hoy : yy + '-' + pad(mm + 1) + '-15';
      var r = { label: MESES[mm], anio: yy, ord: 0, sec: 0, pre: 0, preQ: 0, delS: 0, delN: 0, okPre: !lim || addDays(D, PREPARTO) <= lim, okSec: !lim || addDays(D, SECADO) <= lim };
      // días en leche promedio de las vacas en ordeñe ese día (desde el último parto, o el parto probable si ya parió)
      var dl = function (f) { if (f && f <= D) { r.delS += diffDays(D, f); r.delN++; } };
      info.forEach(function (x) {
        var c = x.a.cat || 'vaca';
        if (c === 'ternera') return;
        if (sal && sal[x.a.rp] && D >= sal[x.a.rp]) { r.des = (r.des || 0) + 1; return; }
        if (c === 'vaquillona') {
          if (!x.P || D < x.R) return;
          if (D < x.P) { r.pre++; r.preQ++; } else { r.ord++; dl(x.P); }
          return;
        }
        if (!x.P) { if (c === 'seca') r.sec++; else { r.ord++; dl(x.a.pFecha); } return; }
        if (D >= x.P) { r.ord++; dl(x.P); }
        else if (D >= x.R) r.pre++;
        else if (D >= x.S || c === 'seca') r.sec++;
        else { r.ord++; dl(x.a.pFecha); }
      });
      out.push(r);
    }
    return out;
  }
  var MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  function resumen(animales, hoy) {
    var r = { total: animales.length, conteo: conteo(animales), descarte: 0, meses: [], antes: 0, despues: 0, leche: null, nLeche: 0, dLac: null, rodeos: [] };
    var y = +hoy.slice(0, 4), m = +hoy.slice(5, 7) - 1, idx = {};
    for (var i = 0; i < 12; i++) {
      var yy = y + Math.floor((m + i) / 12), mm = (m + i) % 12;
      var key = yy + '-' + pad(mm + 1);
      idx[key] = r.meses.length;
      r.meses.push({ key: key, label: MESES[mm], n: 0, anio: yy });
    }
    var sumL = 0, sumD = 0, nD = 0, rod = {};
    animales.forEach(function (a) {
      if (a.rech) r.descarte++;
      var d = derive(a, hoy);
      if (a.estado === 'prenada' && d.partoProb) {
        if (diffDays(d.partoProb, hoy) < 0) r.antes++;
        else { var k = d.partoProb.slice(0, 7); if (idx[k] != null) r.meses[idx[k]].n++; else r.despues++; }
      }
      if (typeof a.pr[0] === 'number') { sumL += a.pr[0]; r.nLeche++; if (a.dLac != null) { sumD += a.dLac; nD++; } }
      var rk = a.rod || 'Sin rodeo';
      rod[rk] = rod[rk] || { rod: rk, n: 0, pren: 0 };
      rod[rk].n++; if (a.estado === 'prenada') rod[rk].pren++;
    });
    if (r.nLeche) r.leche = sumL / r.nLeche;
    if (nD) r.dLac = sumD / nD;
    r.rodeos = Object.keys(rod).map(function (k) { return rod[k]; }).sort(function (a, b) { return b.n - a.n; });
    return r;
  }

  /* ---------- reproducción cada 21 días ----------
     animales: [{ h: historial, salida: fecha de baja o null }]; esPren(codigoTacto) -> bool
     Apta en un ciclo: vaca con al menos un parto (no vaquillonas), que cumple el período de espera voluntario
     antes de terminar el ciclo, sin preñez al inicio del ciclo, no marcada como descarte programado antes
     del inicio del ciclo y en el rodeo a mitad del ciclo.
     Tasa de servicio = aptas servidas / aptas; tasa de preñez = aptas que se preñan en el ciclo / aptas;
     tasa de concepción = servicios que preñaron / servicios con resultado conocido (de todas las vacas). */
  // informe de ejercicio: los ciclos se cortan en el cierre, pero se cierran con los tactos hechos hasta esta fecha (cierre + 90 días)
  var TACTO_HASTA = null;
  function setTactoHasta(d) { TACTO_HASTA = d || null; }
  function ciclos21(animales, esPren, inicio, pev, ref, det) {
    var C = [], ultTacto = '0000', limT = TACTO_HASTA && TACTO_HASTA > ref ? TACTO_HASTA : ref;
    animales.forEach(function (x) { if (x.h && x.h.ta) x.h.ta.forEach(function (t) { if (t[0] > ultTacto && t[0] <= limT) ultTacto = t[0]; }); });
    // un ciclo está cerrado cuando el último tacto del rodeo es al menos 28 días posterior al fin del ciclo
    for (var c = inicio, k = 1; c <= ref; c = addDays(c, 21), k++) C.push({ n: k, ini: c, fin: addDays(c, 20), mid: addDays(c, 10), aptas: 0, serv: 0, pren: 0, sOk: 0, sMal: 0, sPend: 0, cerrado: addDays(c, 20 + 28) <= ultTacto });
    C.ultTacto = ultTacto; C.svs = []; if (det) C.forEach(function (cy) { cy.det = []; });
    animales.forEach(function (x) {
      var h = x.h; if (!h || !h.pa || !h.pa.length) return;
      var pa = h.pa, servs = h.ev.filter(function (e) { return e[1] === 'S'; });
      // fecha de concepción de cada lactancia
      var lac = pa.map(function (p, i) {
        var np = pa[i + 1] || null, conc = null, hasta = np ? np[0] : '9999';
        var sv = servs.filter(function (e) { return e[0] > p[0] && e[0] < hasta; });
        if (np) {
          conc = np[4] || null;
          if (!conc) { var est = addDays(np[0], -GEST), best = null; sv.forEach(function (e) { var d = Math.abs(diffDays(e[0], est)); if (d <= 15 && (!best || d < best[1])) best = [e[0], d]; }); conc = best ? best[0] : est; }
        } else {
          var pos = h.ta.filter(function (t) { return t[0] > p[0] && esPren(t[1]); });
          if (pos.length) { var T = pos[pos.length - 1][0], antes = sv.filter(function (e) { return e[0] <= T; }); conc = antes.length ? antes[antes.length - 1][0] : null;
 }
        }
        // preñeces perdidas: tacto positivo seguido de un servicio; la vaca está preñada desde la concepción hasta ese servicio
        var neg = h.ta.filter(function (t) { return t[0] > p[0] && t[0] < hasta && !esPren(t[1]); }).map(function (t) { return t[0]; });
        var perd = [];
        h.ta.forEach(function (t) {
          if (t[0] <= p[0] || t[0] >= hasta || !esPren(t[1])) return;
          var desp = sv.filter(function (e) { return e[0] > t[0] && (!np || !conc || e[0] <= conc); }); if (!desp.length) return;
          // termina con el primer servicio posterior o con un tacto vacía anterior a ese servicio
          var f = desp[0][0]; neg.forEach(function (d) { if (d > t[0] && d < f) f = d; });
          var ant = sv.filter(function (e) { return e[0] <= t[0]; });
          perd.push({ c: ant.length ? ant[ant.length - 1][0] : addDays(t[0], -45), f: f });
        });
        return { p: p[0], n: p[1], np: np ? np[0] : null, conc: conc, sv: sv, neg: neg, perd: perd };
      });
      C.forEach(function (cy) {
        // lactancia en curso al inicio del ciclo
        var L = null; lac.forEach(function (l) { if (l.p <= cy.ini) L = l; });
        if (!L) return;
        // servicios del ciclo y su resultado
        var n0 = C.svs.length;
        L.sv.forEach(function (e, i) {
          if (e[0] < cy.ini || e[0] > cy.fin) return;
          if (L.conc) { if (e[0] === L.conc) { cy.sOk++; C.svs.push({ c: cy.n, f: e[0], toro: e[2] || '', ins: e[3] || '', r: 'ok' }); } else if (e[0] < L.conc) { cy.sMal++; C.svs.push({ c: cy.n, f: e[0], toro: e[2] || '', ins: e[3] || '', r: 'mal' }); } return; }
          var luego = L.sv[i + 1] || L.neg.some(function (d) { return d > e[0] && diffDays(d, e[0]) >= 25; });
          // no retorno: solo cuenta si pasaron al menos 24 días desde el servicio (si no, todavía no pudo repetir)
          if (diffDays(limT, e[0]) < 24) return;
          if (luego) cy.sMal++; else cy.sPend++;
          C.svs.push({ c: cy.n, f: e[0], toro: e[2] || '', ins: e[3] || '', r: luego ? 'mal' : 'pend' });
        });
        if (det) C.svs.slice(n0).forEach(function (s) { s.pri = L.n === 1; var an = L.sv.filter(function (e) { return e[0] < s.f; }); s.dp = an.length ? diffDays(s.f, an[an.length - 1][0]) : null; });
        // servida en un ciclo anterior y todavía sin resultado (sin tacto vacía ni nuevo servicio): no es apta
        // hasta que se la vuelva a servir; si después el tacto da vacía, cuenta para atrás
        var prev = null; L.sv.forEach(function (e) { if (e[0] < cy.ini) prev = e[0]; });
        var pendiente = prev && !L.conc && !L.sv.some(function (e) { return e[0] > prev; }) && !L.neg.some(function (d) { return d > prev && diffDays(d, prev) >= 25; });
        // preñada al inicio del ciclo con una preñez que después se perdió
        var prenIni = L.perd.some(function (q) { return q.c < cy.ini && q.f >= cy.ini; });
        // espera voluntaria con el día del parto incluido (como FOSAPP)
        var apta = !pendiente && !prenIni && diffDays(cy.fin, L.p) + 1 >= pev && (!L.conc || L.conc >= cy.ini) && (!x.salida || x.salida > cy.mid) && !(x.desc && x.desc <= cy.ini);
        // como SysCaw: una vaca servida en el ciclo cuenta como apta aunque no haya cumplido la espera voluntaria
        var servCiclo = L.sv.some(function (e) { return e[0] >= cy.ini && e[0] <= cy.fin; });
        // (también si estaba preñada de antes: servirla quiere decir que esa preñez se perdió)
        if (!apta && servCiclo && (!L.conc || L.conc >= cy.ini || L.perd.some(function (q) { return q.c === L.conc; }))) apta = true;
        if (!apta) return;
        cy.aptas++;
        if (L.sv.some(function (e) { return e[0] >= cy.ini && e[0] <= cy.fin; })) cy.serv++;
        if (L.conc && L.conc >= cy.ini && L.conc <= cy.fin) cy.pren++;
        if (det) {
          var act = function (e) { return (e[1] === 'S' || e[1] === 'C') && e[0] > L.p; };
          // vacía al tacto en el ciclo sin haber repetido: servida hace 35 días o más y sin celo ni servicio desde entonces
          var vsr = L.neg.some(function (d) {
            if (d < cy.ini || d > cy.fin) return false;
            var u = null; L.sv.forEach(function (e) { if (e[0] < d) u = e[0]; });
            return u && diffDays(d, u) >= 35 && !h.ev.some(function (e) { return act(e) && e[0] > u && e[0] <= d; });
          });
          cy.det.push({ rp: x.rp, pri: L.n === 1, sv: servCiclo, pren: !!(L.conc && L.conc >= cy.ini && L.conc <= cy.fin),
            alzo: h.ev.some(function (e) { return act(e) && e[0] <= cy.fin; }), vsr: vsr });
        }
      });
    });
    return C;
  }
  /* ---------- preñez de la zafra y preñez a 150 días en leche ----------
     Por lactancia: concepción (del parto siguiente, o el último servicio antes del último tacto positivo si no se perdió;
     sin servicio anotado, como con toro, se estima 45 días antes del tacto) y si la preñez confirmada se perdió. */
  function lactConc(h, esPren, esVac) {
    var pa = h.pa, S = h.ev.filter(function (e) { return e[1] === 'S'; }), ab = h.ab || [];
    return pa.map(function (p, i) {
      var np = pa[i + 1] || null, hasta = np ? np[0] : '9999';
      var sv = S.filter(function (e) { return e[0] > p[0] && e[0] < hasta; });
      var ta = h.ta.filter(function (t) { return t[0] > p[0] && t[0] < hasta; });
      var abN = !!np && /^A/i.test(np[2] || '');
      // pérdida después de un tacto positivo T: tacto vacía, nuevo servicio más de 20 días después o aborto, antes del parto siguiente
      var perdida = function (T) {
        return abN || ta.some(function (t) { return t[0] > T && esVac(t[1]); }) || sv.some(function (e) { return diffDays(e[0], T) > 20; }) || ab.some(function (f) { return f > T && f < hasta; });
      };
      var conc = null, est = false;
      if (np && !abN) {
        conc = np[4] || null;
        if (!conc) { var e0 = addDays(np[0], -GEST), best = null; sv.forEach(function (e) { var d = Math.abs(diffDays(e[0], e0)); if (d <= 15 && (!best || d < best[1])) best = [e[0], d]; }); conc = best ? best[0] : e0; est = !best; }
      } else if (!np) {
        var pos = ta.filter(function (t) { return esPren(t[1]); });
        if (pos.length) {
          var T = pos[pos.length - 1][0];
          if (!perdida(T)) {
            var an = sv.filter(function (e) { return e[0] <= T; });
            if (an.length) conc = an[an.length - 1][0];
            else { conc = addDays(T, -45); est = true; if (conc <= p[0]) conc = addDays(p[0], 1); }
          }
        }
      }
      return { p: p[0], n: p[1], np: np ? np[0] : null, sv: sv, ta: ta, conc: conc, est: est, pos: ta.filter(function (t) { return esPren(t[1]); }).map(function (t) { return t[0]; }), perdida: perdida };
    });
  }
  // servida sin resultado: después del último servicio no hay otro servicio ni tacto vacía (25 días o más después)
  function sinResultado(L, ult, esPren) {
    return !L.sv.some(function (e) { return e[0] > ult; }) && !L.ta.some(function (t) { return t[0] > ult && diffDays(t[0], ult) >= 25 && !esPren(t[1]); });
  }
  /* Zafra: del inicio de servicios (ini) al último servicio que cuenta (fin). Entra cada vaca (al menos un parto) con la
     lactancia que corre en la zafra: en el rodeo al inicio o parida después, no preñada al inicio, y parida al menos
     pev días antes del fin. Excluidas: descarte programado antes del fin sin preñarse ('desc') y las que se fueron
     antes de cumplir la espera voluntaria ('antes'). Las que se fueron vacías después cuentan como no preñadas.
     animales: [{ rp, h, salida, desc }]; desc '0000' = descarte sin fecha (se toma la del respaldo). */
  function zafraPren(animales, esPren, esVac, ini, fin, pev, ref) {
    var R = [], lim = addDays(fin, -pev);
    animales.forEach(function (x) {
      var h = x.h; if (!h || !h.pa || !h.pa.length || !h.ev || !h.ta) return;
      var Ls = lactConc(h, esPren, esVac), L = null;
      for (var i = 0; i < Ls.length; i++) {
        var l = Ls[i];
        if (l.p > lim) break;
        if (l.np && l.np <= ini) continue;
        if (l.conc && l.conc < ini) continue;
        if (x.salida && x.salida <= (l.p > ini ? l.p : ini)) break;
        L = l; break;
      }
      if (!L) return;
      var conc = L.conc && L.conc <= fin ? L.conc : null;
      // con varias unidades: entra a la zafra cuando está en la unidad elegida (al inicio, al parir o al llegar por un pase);
      // si se va a otra unidad sin preñarse, queda fuera ('pase'): sigue en la otra unidad, no es una falla de esta
      var ent = L.p > ini ? L.p : ini, pase = null;
      if (x.uEn) {
        if (!x.uEn(ent)) {
          var lleg = (x.cambios || []).filter(function (m) { return m > ent && m <= fin && x.uEn(m); })[0];
          if (!lleg || (conc && conc <= lleg)) return;
          ent = lleg;
        }
        pase = (x.cambios || []).filter(function (m) { return m > ent && !x.uEn(m); })[0] || null;
      }
      var svz = L.sv.filter(function (e) { return e[0] <= fin; });
      var s1 = svz.length ? svz[0][0] : null, ult = svz.length ? svz[svz.length - 1][0] : null;
      var pend = !conc && !L.np && !!ult && !x.salida && sinResultado(L, ult, esPren);
      var d = x.desc === '0000' ? ref : x.desc, excl = null;
      if (d && d <= fin && (!conc || conc > d) && (!x.salida || d <= x.salida)) excl = 'desc';
      else if (!conc && x.salida && diffDays(x.salida, L.p) < pev) excl = 'antes';
      else if (pase && (!conc || conc > pase)) excl = 'pase';
      // pérdida: el primer tacto positivo de una preñez de la zafra
      var T1 = L.pos.filter(function (t) { return diffDays(t, ini) >= 25; })[0] || null, sT1 = null;
      if (T1) { var sa = L.sv.filter(function (e) { return e[0] <= T1; }); if (sa.length && sa[sa.length - 1][0] > fin) T1 = null; else if (sa.length) sT1 = sa[sa.length - 1][0]; }
      // concepción de la zafra, por servicio: preña el servicio de la concepción (o el del tacto positivo, aunque después se pierda);
      // falla si después hubo otro servicio, un tacto vacía (25 días o más) o una concepción posterior; si no, queda sin resultado
      var sOk = 0, sRes = 0;
      L.sv.forEach(function (e) {
        var f = e[0]; if (f < ini || f > fin) return;
        if (f === L.conc || f === sT1) { sOk++; sRes++; return; }
        var falla = L.sv.some(function (o) { return o[0] > f; }) || (L.conc && L.conc > f) || !!L.np ||
          L.ta.some(function (t) { return t[0] > f && diffDays(t[0], f) >= 25 && !esPren(t[1]); });
        if (falla) sRes++;
      });
      R.push({ n: L.n, ent: ent, sz: svz.some(function (e) { return e[0] >= ini; }), sOk: sOk, sRes: sRes, sTot: L.sv.filter(function (e) { return e[0] >= ini && e[0] <= fin; }).length, rp: x.rp, p: L.p, conc: conc, est: conc ? L.est : false, s1: s1, ult: ult, pend: pend, salida: x.salida || null, excl: excl, conf: !!T1, perd: T1 ? L.perdida(T1) : false });
    });
    return R;
  }
  // resultado de cada servicio entre desde y hasta: true preñó (aunque después se perdiera), false falló, null sin resultado todavía
  function servRes(h, esPren, esVac, desde, hasta) {
    var out = [];
    if (!h || !h.pa || !h.pa.length || !h.ev || !h.ta) return out;
    lactConc(h, esPren, esVac).forEach(function (L) {
      var T1 = L.pos[0] || null, sT1 = null;
      if (T1) { var sa = L.sv.filter(function (e) { return e[0] <= T1; }); if (sa.length) sT1 = sa[sa.length - 1][0]; }
      L.sv.forEach(function (e) {
        var f = e[0]; if (f < desde || f > hasta) return;
        if (f === L.conc || f === sT1) { out.push([f, true]); return; }
        var falla = L.sv.some(function (o) { return o[0] > f; }) || (L.conc && L.conc > f) || !!L.np ||
          L.ta.some(function (t) { return t[0] > f && diffDays(t[0], f) >= 25 && !esPren(t[1]); });
        out.push([f, falla ? false : null]);
      });
    });
    return out;
  }
  /* detalle de cada servicio entre desde y hasta, para Rodeo › Informes (toros, semen, inseminadores; dic 2026).
     Vacas: cada servicio con su lactancia, número de servicio en esa lactancia y días de parida (lactConc, como servRes).
     Vaquillonas (lac 0): servicios antes del primer parto; la preñez sale del parto o del tacto positivo (servicio de al menos
     28 días antes del tacto, como Reproducción de vaquillonas).
     r: 'ok' preñó (perd: esa preñez se perdió después), 'mal' falló, 'pend' sin resultado (solo con 24 días o más desde el servicio) */
  function servDet(h, esPren, esVac, desde, hasta, ref) {
    var out = [];
    if (!h || !h.ev) return out;
    var ta0 = h.ta || [], pa = h.pa || [], ab = h.ab || [];
    var S = h.ev.filter(function (e) { return e[1] === 'S'; });
    var push = function (e, ns, r, perd, lac, p) {
      out.push({ f: e[0], toro: String(e[2] || '').trim(), ins: String(e[3] || '').trim(), ns: ns, r: r, perd: !!perd, lac: lac, del: p ? diffDays(e[0], p) : null });
    };
    var p1 = pa.length ? pa[0] : null, lim = p1 ? p1[0] : '9999', abQ = !!p1 && /^A/i.test(p1[2] || '');
    var sq = S.filter(function (e) { return e[0] < lim; });
    if (sq.length) {
      var tq = ta0.filter(function (t) { return t[0] < lim; }), conc = null, sT1 = null, perd = false;
      var antesDe = function (T) { var a = sq.filter(function (e) { return diffDays(T, e[0]) >= 28; }); return a.length ? a[a.length - 1][0] : null; };
      if (p1 && !abQ) {
        conc = p1[4] || null;
        if (!conc) { var e0 = addDays(p1[0], -GEST), best = null; sq.forEach(function (e) { var d = Math.abs(diffDays(e[0], e0)); if (d <= 20 && (!best || d < best[1])) best = [e[0], d]; }); conc = best ? best[0] : null; }
      }
      var pos = tq.filter(function (t) { return esPren(t[1]); });
      if (pos.length) {
        var T1 = pos[0][0]; sT1 = antesDe(T1);
        perd = abQ || tq.some(function (t) { return t[0] > T1 && esVac(t[1]); }) || sq.some(function (e) { return diffDays(e[0], T1) > 20; }) || ab.some(function (f) { return f > T1 && f < lim; });
        if (!p1 && !conc) { var Tl = pos[pos.length - 1][0]; if (!(tq.some(function (t) { return t[0] > Tl && esVac(t[1]); }) || sq.some(function (e) { return diffDays(e[0], Tl) > 20; }))) conc = antesDe(Tl); }
      }
      sq.forEach(function (e, i) {
        var f = e[0]; if (f < desde || f > hasta) return;
        if (f === conc) return push(e, i + 1, 'ok', false, 0, null);
        if (f === sT1) return push(e, i + 1, 'ok', perd, 0, null);
        var falla = sq.some(function (o) { return o[0] > f; }) || (conc && conc > f) || !!p1 || tq.some(function (t) { return t[0] > f && diffDays(t[0], f) >= 25 && !esPren(t[1]); });
        if (falla) return push(e, i + 1, 'mal', false, 0, null);
        if (diffDays(ref, f) < 24) return;
        push(e, i + 1, 'pend', false, 0, null);
      });
    }
    if (pa.length) lactConc(h.ta ? h : Object.assign({}, h, { ta: [] }), esPren, esVac).forEach(function (L) {
      var T1 = L.pos[0] || null, sT1 = null;
      if (T1) { var sa = L.sv.filter(function (e) { return e[0] <= T1; }); if (sa.length) sT1 = sa[sa.length - 1][0]; }
      var perd = !!(sT1 && sT1 !== L.conc && L.perdida(T1));
      L.sv.forEach(function (e, i) {
        var f = e[0]; if (f < desde || f > hasta) return;
        if (f === L.conc || f === sT1) return push(e, i + 1, 'ok', f !== L.conc && perd, L.n, L.p);
        var falla = L.sv.some(function (o) { return o[0] > f; }) || (L.conc && L.conc > f) || !!L.np || L.ta.some(function (t) { return t[0] > f && diffDays(t[0], f) >= 25 && !esPren(t[1]); });
        if (falla) return push(e, i + 1, 'mal', false, L.n, L.p);
        if (diffDays(ref, f) < 24) return;
        push(e, i + 1, 'pend', false, L.n, L.p);
      });
    });
    return out;
  }
  // lactancias que cumplen 150 días en leche entre desde y hasta: ¿se preñaron antes de los 150 días?
  // dias: 150 por defecto; también se usa con 200 (preñadas antes de los 200 días en leche, para los informes anuales)
  function pren150(animales, esPren, esVac, desde, hasta, pev, ref, dias) {
    var R = [], D = dias || 150;
    animales.forEach(function (x) {
      var h = x.h; if (!h || !h.pa || !h.pa.length || !h.ev || !h.ta) return;
      lactConc(h, esPren, esVac).forEach(function (l) {
        var d150 = addDays(l.p, D); if (d150 < desde || d150 > hasta) return;
        if (x.salida && x.salida <= l.p) return;
        if (x.uEn && !x.uEn(d150)) return; // con varias unidades: cuenta donde estaba a los 150 días
        var ok = !!l.conc && l.conc <= d150;
        var d = x.desc === '0000' ? ref : x.desc, excl = null;
        if (d && d <= d150 && (!ok || l.conc > d) && (!x.salida || d <= x.salida)) excl = 'desc';
        else if (!ok && x.salida && diffDays(x.salida, l.p) < pev) excl = 'antes';
        var sv = l.sv.filter(function (e) { return e[0] <= d150; }), ult = sv.length ? sv[sv.length - 1][0] : null;
        var pend = !ok && !l.np && !!ult && !x.salida && sinResultado(l, ult, esPren);
        R.push({ rp: x.rp, p: l.p, d150: d150, ok: ok, pend: pend, excl: excl });
      });
    });
    return R;
  }
  function setSecado(n) { SECADO = n; api.SECADO = n; }
  /* ===== índice del tambo: reproducción (70%) + leche (30%), comparado contra el propio tambo ===== */
  // parto a primer celo fuera del índice (nov 2026): la mayoría de los tambos no anota celos y ese tramo ya está en los días abiertos;
  // se sigue calculando y la ficha lo muestra como dato, sin puntos. El anestro se mira en el ¿Por qué? de los ciclos de 21 días
  var IDX_W = { da: 35, spc: 20, pc: 0, pe: 15, le: 30 };
  function idxMedia(v) { var s = 0; v.forEach(function (x) { s += x; }); return v.length ? s / v.length : null; }
  function idxDesv(v, m) { if (v.length < 2) return null; var s = 0; v.forEach(function (x) { s += (x - m) * (x - m); }); return Math.sqrt(s / (v.length - 1)); }
  function idxZ(x, m, sd) { if (x == null || !sd) return null; var z = (x - m) / sd; return Math.max(-3, Math.min(3, z)); }
  // animales: vacas y secas activas; hist por caravana; esPren(código de tacto) -> bool; ref: fecha del respaldo
  // pérdidas de gestación: preñez confirmada por tacto y después tacto vacía, nuevo servicio (más de 20 días después) o aborto, antes del parto
  function perdidas(h, esPren, esVac) {
    var out = { n: 0, gest: 0, fechas: [] };
    var cortes = ['0000'].concat(h.pa.map(function (p) { return p[0]; })).concat(['9999']);
    var abs = (h.ab || []).concat(h.pa.filter(function (p) { return /^A/.test(p[2] || ''); }).map(function (p) { return p[0]; }));
    for (var i = 0; i < cortes.length - 1; i++) {
      var a0 = cortes[i], a1 = cortes[i + 1];
      var ta = h.ta.filter(function (t) { return t[0] > a0 && t[0] < a1; }), sv = h.ev.filter(function (e) { return e[1] === 'S' && e[0] > a0 && e[0] < a1; });
      var abT = abs.filter(function (f) { return f > a0 && f <= a1; }), usados = {};
      var desde = a0;
      while (true) {
        var pos = ta.filter(function (t) { return t[0] > desde && esPren(t[1]); })[0];
        if (!pos) break;
        out.gest++;
        var T = pos[0];
        var neg = ta.filter(function (t) { return t[0] > T && esVac(t[1]); })[0];
        var rs = sv.filter(function (e) { return diffDays(e[0], T) > 20; })[0];
        var ab = abT.filter(function (f) { return f > T; })[0];
        var fin = [neg && neg[0], rs && rs[0], ab].filter(Boolean).sort()[0];
        if (!fin) break;
        out.n++; out.fechas.push(fin); if (ab) usados[ab] = 1;
        desde = fin;
      }
      // abortos cargados sin tacto previo
      abT.forEach(function (f) { if (!usados[f] && out.fechas.indexOf(f) < 0 && !out.fechas.some(function (x) { return Math.abs(diffDays(x, f)) < 60; })) { out.n++; out.gest++; out.fechas.push(f); } });
    }
    return out;
  }
  // Línea de vida del tambo: promedios de las etapas de la vaca, con lo que pasó en los últimos 2 años
  // L: [{ h: historia, baja: fecha de baja o null }]
  function lineaVida(L, esPren, ref) {
    var minEv = '9999', d24 = addDays(ref, -730), d12 = addDays(ref, -365);
    L.forEach(function (x) { var h = x.h; if (h && h.ev && h.ev.length && h.ev[0][0] < minEv) minEv = h.ev[0][0]; });
    var desdeOk = addDays(minEv, 60); // eventos con registros de servicios completos
    var mes = function (d) { return d / 30.44; };
    var Z = { e1s: [], spcV: [], ePren: [], e1p: [], l1: { pc: [], da: [], spc: [], n: 0, pren: 0 }, la: { pc: [], da: [], spc: [], n: 0, pren: 0 }, iep: [], salEdad: [], salLac: [], seca: [], secaD: [0, 0, 0, 0, 0], gP: [], gM: [], gE: { oP: [], oM: [], rP: [], rM: [] } };
    // fecha de concepción de un tramo: el servicio que cuadra con el parto siguiente (±15 días) o el último antes del tacto positivo
    var concDe = function (sv, h, desde, np) {
      if (np) {
        var est = addDays(np[0], -GEST), best = null;
        sv.forEach(function (e) { var d = Math.abs(diffDays(e[0], est)); if (d <= 15 && (!best || d < best[1])) best = [e[0], d]; });
        return best ? best[0] : null;
      }
      var pos = (h.ta || []).filter(function (t) { return t[0] > desde && esPren(t[1]); });
      if (!pos.length) return null;
      var T = pos[pos.length - 1][0], an = sv.filter(function (e) { return e[0] <= T; });
      return an.length ? an[an.length - 1][0] : null;
    };
    L.forEach(function (x) {
      var h = x.h; if (!h) return;
      var pa = (h.pa || []).filter(function (p) { return p[0]; }), ev = h.ev || [], S = ev.filter(function (e) { return e[1] === 'S'; });
      var fn = h.fn && h.fn > '1980' ? h.fn : null;
      // recría: hasta el primer parto
      var p1 = pa.length && pa[0][1] === 1 ? pa[0] : null, tieneP = pa.length > 0;
      // recría: un solo grupo, las vaquillonas que parieron en los últimos 2 años. Para cada una: edad al primer servicio,
      // a la preñez (el servicio que cuadra con el parto), servicios por preñez y edad al parto. Al ser las mismas vaquillonas
      // en todos los pasos, la cadena siempre cierra: primer servicio ≤ preñez < parto.
      if (p1 && fn && p1[0] >= d24) {
        var svq = S.filter(function (e) { return e[0] < p1[0]; });
        var cq = svq.length && svq[0][0] >= desdeOk ? concDe(svq, h, svq[0][0], p1) : null;
        if (cq) {
          var e1 = mes(diffDays(svq[0][0], fn)), ep = mes(diffDays(cq, fn)), ea = mes(diffDays(p1[0], fn));
          if (e1 > 8 && e1 < 40 && ep >= e1 && ea > 17 && ea < 50) {
            Z.e1s.push(e1); Z.ePren.push(ep); Z.e1p.push(ea);
            Z.spcV.push(Math.min(svq.filter(function (e) { return e[0] <= cq; }).length, 6));
          }
        }
      }
      // lactancias: parto a servicio, parto a preñez, servicios por preñez
      pa.forEach(function (p, i) {
        var np = pa[i + 1];
        if (np && np[0] >= d24 && p[0] >= desdeOk) { var iv = diffDays(np[0], p[0]); if (iv > 300 && iv < 800) Z.iep.push(iv); }
        // días seca: del cierre de la lactancia (SysCaw) al parto siguiente
        if (np && np[0] >= d24 && p[5] && p[5] < np[0]) { var ds = diffDays(np[0], p[5]); if (ds >= 10 && ds <= 200) { Z.seca.push(ds); Z.secaD[ds < 40 ? 0 : ds < 50 ? 1 : ds <= 60 ? 2 : ds <= 70 ? 3 : 4]++; } }
        // largo de gestación: fecha de servicio que SysCaw asigna al parto; primíparas y multíparas
        if (p[0] >= d24 && p[4] && p[4] < p[0] && !/^A/.test(p[2] || '')) { var gl = diffDays(p[0], p[4]); if (gl >= 260 && gl <= 300) { var pr1 = (p[1] || i + 1) === 1, oto = /-0[234]-/.test(p[0]); (pr1 ? Z.gP : Z.gM).push(gl); Z.gE[(oto ? 'o' : 'r') + (pr1 ? 'P' : 'M')].push(gl); } }
        if (p[0] < d24 || p[0] < desdeOk) return;
        var G = (p[1] || i + 1) === 1 ? Z.l1 : Z.la, hasta = np ? np[0] : '9999';
        // mismas reglas que el índice: primer celo o servicio, concepción estimada con el parto siguiente, vacías de 150 días o más penalizan
        var evs = ev.filter(function (e) { return e[0] > p[0] && e[0] < hasta; }), sv = evs.filter(function (e) { return e[1] === 'S'; });
        var abierta = diffDays(x.baja && x.baja < ref ? x.baja : ref, p[0]);
        var c = concDe(sv, h, p[0], np), estim = false;
        if (!c && np) { c = addDays(np[0], -GEST); estim = true; }
        var da = null, spc = null;
        if (c) { da = diffDays(c, p[0]); spc = estim ? null : sv.filter(function (e) { return e[0] <= c; }).length || null; }
        else if (abierta >= 150) { da = abierta; spc = sv.length + 1; }
        if (c || abierta >= 150) {
          G.n++; if (c) G.pren++;
          // parto al primer celo o servicio, en las mismas vacas que los días abiertos (así nunca da más que los días abiertos)
          var pc = evs.length ? diffDays(evs[0][0], p[0]) : 150; if (pc > 0) G.pc.push(Math.min(pc, 150));
        }
        if (da != null && da > 0) G.da.push(Math.min(da, 300));
        if (spc) G.spc.push(Math.min(spc, 6));
      });
      // salida del rodeo: vacas adultas dadas de baja en los últimos 12 meses
      if (x.baja && x.baja >= d12 && x.baja <= ref && pa.length && pa[0][0] <= x.baja) {
        if (fn) { var ey = diffDays(x.baja, fn) / 365.25; if (ey > 1.5 && ey < 20) Z.salEdad.push(ey); }
        var nl = Math.max.apply(null, pa.map(function (p) { return p[1] || 0; })); if (nl > 0 && nl <= 20) Z.salLac.push(nl);
      }
    });
    var m = function (v) { return v.length ? idxMedia(v) : null; };
    var et = function (G) { return { pc: m(G.pc), nPc: G.pc.length, da: m(G.da), spc: m(G.spc), n: G.n, pren150: G.n ? G.pren / G.n : null }; };
    return {
      e1s: m(Z.e1s), nE1s: Z.e1s.length, spcV: m(Z.spcV), nSpcV: Z.spcV.length, ePren: m(Z.ePren), e1p: m(Z.e1p), nE1p: Z.e1p.length,
      l1: et(Z.l1), la: et(Z.la), iep: m(Z.iep), nIep: Z.iep.length, salEdad: m(Z.salEdad), salLac: m(Z.salLac), nSal: Math.max(Z.salEdad.length, Z.salLac.length), seca: m(Z.seca), nSeca: Z.seca.length, secaD: Z.secaD, gE: { o: m(Z.gE.oP.concat(Z.gE.oM)), nO: Z.gE.oP.length + Z.gE.oM.length, r: m(Z.gE.rP.concat(Z.gE.rM)), nR: Z.gE.rP.length + Z.gE.rM.length, oP: m(Z.gE.oP), rP: m(Z.gE.rP), oM: m(Z.gE.oM), rM: m(Z.gE.rM), nOP: Z.gE.oP.length, nRP: Z.gE.rP.length, nOM: Z.gE.oM.length, nRM: Z.gE.rM.length }, gP: m(Z.gP), nGP: Z.gP.length, gM: m(Z.gM), nGM: Z.gM.length,
      desde: d24
    };
  }
  function indice(animales, hist, esPren, ref, esVac) {
    esVac = esVac || function () { return false; };
    var minEv = '9999';
    animales.forEach(function (a) { var h = hist[a.rp]; if (h && h.ev.length && h.ev[0][0] < minEv) minEv = h.ev[0][0]; });
    var vacas = [], lacs = [], nPc = 0, nCelo = 0;
    animales.forEach(function (a) {
      var h = hist[a.rp]; if (!h || !h.pa.length) return;
      var V = { a: a, da: [], spc: [], pc: [], le: [], nLac: 0, detalle: [] };
      var PG = perdidas(h, esPren, esVac); V.perd = PG.n; V.gestConf = PG.gest; V.perdFechas = PG.fechas;
      // vaquillona (lactancia 0): servicios hasta la preñez que terminó en el primer parto
      var p1 = h.pa[0];
      if (p1 && p1[1] === 1 && p1[0] >= minEv) {
        var svq = h.ev.filter(function (e) { return e[1] === 'S' && e[0] < p1[0]; });
        var estq = addDays(p1[0], -GEST), bq = null;
        svq.forEach(function (e) { var d = Math.abs(diffDays(e[0], estq)); if (d <= 15 && (!bq || d < bq[1])) bq = [e[0], d]; });
        if (bq) { V.spcVaq = svq.filter(function (e) { return e[0] <= bq[0]; }).length; V.spc.push(Math.min(V.spcVaq, 6)); }
      }
      h.pa.forEach(function (p, i) {
        if (p[0] < minEv) return; // lactancias anteriores a los registros de servicios
        var np = h.pa[i + 1], hasta = np ? np[0] : '9999';
        var evs = h.ev.filter(function (e) { return e[0] > p[0] && e[0] < hasta; });
        var sv = evs.filter(function (e) { return e[1] === 'S'; });
        var conc = null, estimada = false;
        if (np) {
          var est = addDays(np[0], -GEST), best = null;
          sv.forEach(function (e) { var d = Math.abs(diffDays(e[0], est)); if (d <= 15 && (!best || d < best[1])) best = [e[0], d]; });
          if (best) conc = best[0]; else { conc = est; estimada = true; }
        } else {
          var pos = h.ta.filter(function (t) { return t[0] > p[0] && esPren(t[1]); });
          if (pos.length) { var T = pos[pos.length - 1][0], antes = sv.filter(function (e) { return e[0] <= T; }); if (antes.length) conc = antes[antes.length - 1][0]; }
        }
        var abierta = diffDays(ref, p[0]);
        var da = null, spc = null;
        if (conc) { da = diffDays(conc, p[0]); spc = estimada ? null : sv.filter(function (e) { return e[0] <= conc; }).length || null; }
        else if (!np && abierta >= 150) { da = abierta; spc = sv.length + 1; } // sigue vacía: se cuenta lo que lleva (penaliza)
        var pc = evs.length ? diffDays(evs[0][0], p[0]) : null;
        if (pc != null) { nPc++; if (evs[0][1] === 'C') nCelo++; }
        // topes para que una vaca muy extrema no desarme la escala del resto
        if (da != null && da > 0) { V.da.push(Math.min(da, 300)); V.nLac++; }
        if (spc) V.spc.push(Math.min(spc, 6));
        // parto al primer celo o servicio: solo en las lactancias que cuentan en días abiertos y nunca más que esos días
        // (una lactancia en curso todavía vacía y con menos de 150 días no entra en días abiertos: tampoco acá)
        if (pc != null && pc > 0 && da != null && da > 0) V.pc.push(Math.min(pc, da, 150));
        var l = null; h.la.forEach(function (x) { if (x[0] === p[1]) l = x; });
        // leche: a 305 días; si la lactancia cerró antes de 305 días SysCaw no lo calcula y se usa su total. La lactancia en curso cuenta solo con 305 días cumplidos
        var lit305 = l ? (l[2] || (np ? l[1] : null)) : null;
        if (lit305) {
          // análisis de sólidos: los controles del respaldo cubren la lactancia actual y la anterior
          // % de grasa + proteína: con los controles de la lactancia (ponderado por litros) si tiene 4 análisis o más; si no, el total
          // de SysCaw (en las lactancias recientes ese total suele venir vacío o incompleto)
          var nAn = null, pctC = null;
          if (h.ct && h.ct.length && i >= h.pa.length - 2) {
            var cc = h.ct.filter(function (c) { return c[0] >= p[0] && c[0] < hasta && c[1] > 0 && c[2] >= 2 && c[2] <= 7 && c[3] >= 2 && c[3] <= 5.5; });
            nAn = cc.length;
            if (nAn) { var sl = 0, ss = 0; cc.forEach(function (c) { sl += c[1]; ss += c[1] * (c[2] + c[3]); }); pctC = ss / sl; }
          }
          var pctOk = l[3] >= 2 && l[3] <= 7 && l[4] >= 2 && l[4] <= 5.5, pctL = nAn >= 4 ? pctC : pctOk ? l[3] + l[4] : null;
          var r = { v: V, nro: p[1], lit: lit305, nAn: nAn, sol: pctL ? lit305 * pctL / 100 : null };
          lacs.push(r); V.le.push(r);
        }
      });
      if (V.da.length && V.le.length) vacas.push(V); // hace falta al menos una lactancia con leche cerrada
    });
    // leche: kg de sólidos si casi todas las lactancias tienen grasa y proteína; si no, litros. Comparada dentro de 1ª, 2ª y 3ª o más lactancia
    // sólidos solo si el tambo hace análisis regular: la mayoría de las vacas con 4 o más controles con grasa y proteína
    var MIN_AN = 4;
    var conSol = lacs.filter(function (r) { return r.sol != null; }).length;
    var ultAn = vacas.map(function (V) { var k = null; V.le.forEach(function (r) { if (r.nAn != null) k = r.nAn; }); return k; }).filter(function (k) { return k != null; });
    var regulares = ultAn.filter(function (k) { return k >= MIN_AN; }).length;
    var usaSol = lacs.length > 0 && conSol / lacs.length >= 0.7 && ultAn.length > 0 && regulares / ultAn.length >= 0.5;
    // lactancias con pocos análisis: los sólidos se estiman con los litros y el % promedio del tambo
    var buenas = lacs.filter(function (r) { return r.sol != null && (r.nAn == null || r.nAn >= MIN_AN); });
    var pctT = buenas.length ? idxMedia(buenas.map(function (r) { return r.sol / r.lit * 100; })) : null;
    lacs.forEach(function (r) { if (pctT && (r.sol == null || (r.nAn != null && r.nAn < MIN_AN))) { r.sol = r.lit * pctT / 100; r.est = true; } });
    var grupos = { 1: [], 2: [], 3: [] };
    lacs.forEach(function (r) { r.val = usaSol ? r.sol : r.lit; if (r.val != null) grupos[Math.min(3, r.nro || 1)].push(r); });
    Object.keys(grupos).forEach(function (g) {
      var vs = grupos[g].map(function (r) { return r.val; }), m = idxMedia(vs), sd = idxDesv(vs, m);
      grupos[g].forEach(function (r) { r.z = idxZ(r.val, m, sd); });
    });
    // celos poco anotados: el dato parto–primer celo pesa menos
    var cobCelo = nPc ? nCelo / nPc : 0;
    var w = { da: IDX_W.da, spc: IDX_W.spc, pc: IDX_W.pc * Math.min(1, cobCelo / 0.5), pe: IDX_W.pe, le: IDX_W.le };
    var resto = IDX_W.pc - w.pc; if (resto > 0) { w.da += resto * IDX_W.da / (IDX_W.da + IDX_W.spc); w.spc += resto * IDX_W.spc / (IDX_W.da + IDX_W.spc); }
    vacas.forEach(function (V) {
      V.m = { da: idxMedia(V.da), spc: idxMedia(V.spc), pc: idxMedia(V.pc), pe: V.gestConf ? V.perd / V.gestConf : null };
      var zs = V.le.map(function (r) { return r.z; }).filter(function (z) { return z != null; });
      V.zle = zs.length ? idxMedia(zs) : null;
      V.mle = V.le.length ? idxMedia(V.le.map(function (r) { return r.val; }).filter(function (x) { return x != null; })) : null;
      V.mlit = V.le.length ? idxMedia(V.le.map(function (r) { return r.lit; })) : null;
      V.msol = V.le.length ? idxMedia(V.le.map(function (r) { return r.sol; }).filter(function (x) { return x != null; })) : null;
      V.nAn = null; V.solEst = false; V.le.forEach(function (r) { if (r.nAn != null) V.nAn = r.nAn; if (r.est) V.solEst = true; });
    });
    var ref0 = {};
    ['da', 'spc', 'pc', 'pe'].forEach(function (k) {
      var vs = vacas.map(function (V) { return V.m[k]; }).filter(function (x) { return x != null; }), m = idxMedia(vs);
      ref0[k] = { m: m, sd: idxDesv(vs, m) };
    });
    var zl = vacas.map(function (V) { return V.zle; }).filter(function (x) { return x != null; }), mzl = idxMedia(zl);
    ref0.le = { m: mzl, sd: idxDesv(zl, mzl) };
    var lit = vacas.map(function (V) { return V.mle; }).filter(function (x) { return x != null; });
    ref0.leProm = idxMedia(lit);
    ref0.litProm = idxMedia(vacas.map(function (V) { return V.mlit; }).filter(function (x) { return x != null; }));
    ref0.solProm = idxMedia(vacas.map(function (V) { return V.msol; }).filter(function (x) { return x != null; }));
    vacas.forEach(function (V) {
      V.z = { da: idxZ(V.m.da, ref0.da.m, ref0.da.sd), spc: idxZ(V.m.spc, ref0.spc.m, ref0.spc.sd), pc: idxZ(V.m.pc, ref0.pc.m, ref0.pc.sd), pe: idxZ(V.m.pe, ref0.pe.m, ref0.pe.sd), le: idxZ(V.zle, ref0.le.m, ref0.le.sd) };
      ['da', 'spc', 'pc', 'pe'].forEach(function (k) { if (V.z[k] != null) V.z[k] = -V.z[k]; }); // menos días / servicios es mejor
      var s = 0, sw = 0;
      Object.keys(w).forEach(function (k) { if (V.z[k] != null && w[k] > 0) { s += w[k] * V.z[k]; sw += w[k]; } });
      V.raw = sw ? s / sw : null;
    });
    vacas = vacas.filter(function (V) { return V.raw != null; });
    // vaca probada: con 1 lactancia evaluada el índice cuenta 60%, con 2 el 80% y desde 3 entero (el resto se acerca al promedio)
    var m0 = idxMedia(vacas.map(function (V) { return V.raw; }));
    vacas.forEach(function (V) { V.conf = V.nLac >= 3 ? 1 : V.nLac === 2 ? 0.8 : 0.6; V.raw = m0 + V.conf * (V.raw - m0); Object.keys(V.z).forEach(function (k) { if (V.z[k] != null) V.z[k] *= V.conf; }); });
    var rs = vacas.map(function (V) { return V.raw; }), mr = idxMedia(rs), sr = idxDesv(rs, mr) || 1;
    vacas.forEach(function (V) {
      V.idx = Math.round(100 + 10 * (V.raw - mr) / sr);
      // puntos que aporta cada dato al índice
      V.pts = {}; var sw = 0; Object.keys(w).forEach(function (k) { if (V.z[k] != null && w[k] > 0) sw += w[k]; });
      Object.keys(w).forEach(function (k) { V.pts[k] = V.z[k] != null && w[k] > 0 ? 10 * w[k] * V.z[k] / sw / sr : null; });
    });
    vacas.sort(function (x, y) { return y.raw - x.raw; });
    var n = vacas.length, k10 = Math.max(1, Math.round(n * 0.1)), por = {};
    vacas.forEach(function (V, i) {
      V.puesto = i + 1;
      V.mejorQue = n > 1 ? Math.round(vacas.filter(function (o) { return o.raw < V.raw; }).length / (n - 1) * 100) : null;
      V.tier = n >= 10 && i < k10 ? 'top' : n >= 10 && i >= n - k10 ? 'peor' : null;
      por[V.a.rp] = V;
    });
    var prom = { pe: ref0.pe.m, da: ref0.da.m, spc: ref0.spc.m, pc: ref0.pc.m, le: ref0.leProm, lit: ref0.litProm, sol: ref0.solProm };
    return { vacas: vacas, por: por, n: n, k10: k10, usaSol: usaSol, minAn: MIN_AN, hayAn: ultAn.length > 0, pesos: w, prom: prom, celoBajo: cobCelo < 0.5 };
  }
  var api = { setTactoHasta: setTactoHasta, MESES: MESES, indice: indice, lineaVida: lineaVida, ciclos21: ciclos21, zafraPren: zafraPren, pren150: pren150, servRes: servRes, servDet: servDet, setSecado: setSecado, proyeccion: proyeccion, PREPARTO: PREPARTO, derive: derive, search: search, conteo: conteo, tareas: tareas, resumen: resumen, fmt: fmt, rel: rel, diffDays: diffDays, addDays: addDays, ymd: ymd, GEST: GEST, SECADO: SECADO, DX_MIN: DX_MIN };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof document !== 'undefined') initUI(api);

  /* ================= interfaz ================= */
  function initUI(A) {
    var KEY = 'libreta:v1', KEYP = 'libreta:perfil';
    var DB = { animales: [], cargada: null, archivo: '' };
    var PERFIL = { nombre: '', logo: '' };
    // varios tambos guardados en el teléfono: la lista va en localStorage y cada libreta en IndexedDB ('db:<id>')
    var KEYT = 'libreta:tambos';
    var TAMBOS = { activo: null, lista: [] };
    var state = { tab: 'panel', q: '', filtro: 'todas', n: 60, rp: null, ventana: 183, abiertas: {}, error: '', persisted: true, draft: null, cat: 'vaca' };
    var $ = function (s) { return document.querySelector(s); };
    var esc = function (s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
    var today = function () { return A.ymd(new Date()); };
    var nf = function (n, d, dmin) { return n == null ? '' : Number(n).toLocaleString('es-UY', { maximumFractionDigits: d || 0, minimumFractionDigits: dmin || 0 }); };
    var pct = function (n, t) { return t ? nf(n / t * 100, 1) + '%' : ''; };

    var LABEL = { prenada: 'Preñada', servida: 'Servida', vacia: 'Vacía', ciclando: 'Ciclando', apta: 'Apta', sin: 'Sin tacto', otro: 'Otros' };
    var ORDEN = ['prenada', 'servida', 'vacia', 'ciclando', 'apta', 'sin', 'otro'];

    /* ----- almacenamiento ----- */
    function idb() {
      return new Promise(function (res, rej) {
        try {
          var r = indexedDB.open('libreta', 1);
          r.onupgradeneeded = function () { r.result.createObjectStore('kv'); };
          r.onsuccess = function () { res(r.result); };
          r.onerror = function () { rej(r.error); };
        } catch (e) { rej(e); }
      });
    }
    function idbGet(k) { return idb().then(function (db) { return new Promise(function (res, rej) { var q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = function () { res(q.result); }; q.onerror = function () { rej(q.error); }; }); }); }
    function idbSet(k, v) { return idb().then(function (db) { return new Promise(function (res, rej) { var tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(v, k); tx.oncomplete = function () { res(); }; tx.onerror = function () { rej(tx.error); }; }); }); }
    function idbDel(k) { return idb().then(function (db) { return new Promise(function (res) { var tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').delete(k); tx.oncomplete = function () { res(); }; tx.onerror = function () { res(); }; }); }, function () {}); }
    function dbKey(id) { return 'db:' + id; }
    function saveTambos() { try { localStorage.setItem(KEYT, JSON.stringify(TAMBOS)); } catch (e) {} }
    function tamboAct() { for (var i = 0; i < TAMBOS.lista.length; i++) if (TAMBOS.lista[i].id === TAMBOS.activo) return TAMBOS.lista[i]; return null; }
    function nuevoTambo(nombre) {
      var t = { id: 't' + Date.now().toString(36) + Math.floor(Math.random() * 1e3), nombre: nombre || '', logo: '' };
      TAMBOS.lista.push(t); return t;
    }
    function normNom(n) { return String(n || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); }
    function tamboPorNombre(n) { var k = normNom(n); if (!k) return null; for (var i = 0; i < TAMBOS.lista.length; i++) if (normNom(TAMBOS.lista[i].nombre) === k) return TAMBOS.lista[i]; return null; }
    // ajustes que dependen del tambo (inicio de ciclos, fecha de secado, categoría abierta)
    function getP(k) { var v = null; try { v = localStorage.getItem('libreta:' + k + ':' + TAMBOS.activo); if (v == null && TAMBOS.lista.length < 2) v = localStorage.getItem('libreta:' + k); } catch (e) {} return v; }
    function setP(k, v) { try { localStorage.setItem('libreta:' + k + ':' + TAMBOS.activo, v); } catch (e) {} }
    function leerDB(id) {
      return idbGet(dbKey(id)).then(function (o) { return o; }, function () { return null; }).then(function (o) {
        if (!o) { try { var r = localStorage.getItem(KEY + ':' + id); if (r) o = JSON.parse(r); } catch (e) {} }
        if (o && o.todos && !o.animales) o.animales = [];
        if (o && Array.isArray(o.animales)) fosappCic(o);
        return o && Array.isArray(o.animales) ? o : null;
      });
    }
    // FOSAPP: el estado 8 del control reproductivo es "ciclando" (1/12/2026). Los tambos guardados antes lo tenían como "Estado 8":
    // se corrige al abrirlos, sin volver a cargar el respaldo
    function fosappCic(o) {
      if (o.origen !== 'fosapp' || !o.codes || !o.codes['8'] || !/^Estado 8/.test(o.codes['8'][0] || '')) return;
      o.codes['8'] = ['Ciclando', 'Ciclando', '1'];
      (o.animales || []).concat(o.todos || []).forEach(function (a) { if (a && a.estado === 'otro' && /^Estado 8/.test(a.result || '')) { a.estado = 'ciclando'; a.result = 'Ciclando'; } });
    }
    // deja activo un tambo: carga su libreta y sus ajustes
    function abrirTambo(id) {
      TAMBOS.activo = id;
      var t = tamboAct() || { nombre: '', logo: '' };
      if (t.id) t.uso = Date.now();
      saveTambos();
      PERFIL = { nombre: t.nombre || '', logo: t.logo || '' };
      DB = { animales: [], cargada: null, archivo: '' };
      state.q = ''; state.rp = null; state.error = ''; state.filtro = 'todas'; state.n = 60; state.tab = 'panel';
      state.ini21 = null; state.fsec = null; state.pev = null; state.insD0 = state.insD1 = state.insR = null; state.insSel = ''; state.abiertas = {};
      state.cat = 'todas';
      try { if (location.hash) location.hash = ''; } catch (e) {}
      return leerDB(id).then(function (o) { if (o && TAMBOS.activo === id) { DB = o; aplicarUnidad(); } return true; });
    }
    function loadAll() {
      try { var p = localStorage.getItem(KEYP); if (p) { var q = JSON.parse(p); if (q) PERFIL = { nombre: q.nombre || '', logo: q.logo || '' }; } } catch (e) {}
      try { var sc = +localStorage.getItem('libreta:secado'); if (SECS.indexOf(sc) >= 0) A.setSecado(sc < 55 ? 50 : sc > 65 ? 70 : 60); } catch (e) {} // tres rangos: 45–50, 50–60, 60–70
      try { var t = JSON.parse(localStorage.getItem(KEYT)); if (t && Array.isArray(t.lista)) TAMBOS = t; } catch (e) {}
      if (TAMBOS.lista.length) {
        if (!tamboAct()) TAMBOS.activo = TAMBOS.lista[0].id;
        return abrirTambo(TAMBOS.activo);
      }
      // versión anterior (un solo tambo): se pasa a la lista de tambos sin perder nada
      var viejo = null;
      try { var r = localStorage.getItem(KEY); if (r) { viejo = JSON.parse(r); } } catch (e) { state.persisted = false; }
      return idbGet('db').then(function (o) { return o || viejo; }, function () { return viejo; }).then(function (o) {
        if (o && o.todos && !o.animales) o.animales = [];
        if (!o || !Array.isArray(o.animales) || !(o.animales.length || (o.todos && o.todos.length))) return false;
        var t = nuevoTambo(PERFIL.nombre); t.logo = PERFIL.logo;
        TAMBOS.activo = t.id;
        state.cat = 'todas';
        DB = o; aplicarUnidad();
        return saveDB().then(function () { idbDel('db'); try { localStorage.removeItem(KEY); } catch (e) {} return true; });
      });
    }
    function saveDB() {
      if (!tamboAct()) { TAMBOS.activo = nuevoTambo(PERFIL.nombre).id; }
      var t = tamboAct();
      DB.guardada = Date.now();
      t.n = DB.animales.length; t.fuente = DB.fuente; t.fecha = DB.fuente === 'syscaw' ? DB.fecha : DB.cargada; if (DB.idProd && DB.idProd.length) t.idp = DB.idProd;
      saveTambos();
      var g = DB, k = dbKey(t.id);
      if (DB.todos) { g = {}; Object.keys(DB).forEach(function (k) { if (k !== 'animales' && k !== 'bajas') g[k] = DB[k]; }); }
      return idbSet(k, g).then(function () {
        state.persisted = true; try { localStorage.removeItem(KEY + ':' + t.id); } catch (e) {}
      }, function () {
        try { localStorage.setItem(KEY + ':' + t.id, JSON.stringify(g)); state.persisted = true; } catch (e) { state.persisted = false; }
      }).then(function () { render(); });
    }
    function savePerfil() {
      var t = tamboAct(); if (t) { t.nombre = PERFIL.nombre; t.logo = PERFIL.logo; saveTambos(); }
      try { localStorage.setItem(KEYP, JSON.stringify(PERFIL)); } catch (e) {}
    }
    // a qué tambo va un archivo nuevo. 'nuevo' = agregar tambo; si no, el tambo abierto.
    // Si el respaldo es de otro tambo que ya está guardado, va a ese; si es de uno que no está, se agrega (nunca pisa otro tambo).
    function prepararDestino(nombre, idp) {
      var act = tamboAct(), igual = tamboPorNombre(nombre), cambio = '';
      // si el nombre no coincide, se busca por número de productor de SysCaw (solo si hay un único tambo con ese número)
      if (!igual && idp && idp.length) { var mm = TAMBOS.lista.filter(function (t) { return (t.idp || []).some(function (x) { return idp.indexOf(x) >= 0; }); }); if (mm.length === 1) igual = mm[0]; }
      if (igual) { if (!act || igual.id !== act.id) cambio = 'actualizado'; TAMBOS.activo = igual.id; }
      else if (state.destino === 'nuevo' || !act || (nombre && act.n && normNom(act.nombre) && normNom(act.nombre) !== normNom(nombre))) {
        var t = nuevoTambo(nombre); TAMBOS.activo = t.id; cambio = act && act.n ? 'nuevo' : '';
      }
      state.destino = null;
      var t2 = tamboAct();
      PERFIL = { nombre: t2.nombre || nombre || '', logo: t2.logo || '' };
      state.ini21 = null; state.fsec = null; state.pev = null; state.insD0 = state.insD1 = state.insR = null; state.insSel = '';
      return cambio;
    }
    function quitarTambo(id) {
      var t = null; TAMBOS.lista.forEach(function (x) { if (x.id === id) t = x; });
      if (!t || !confirm('¿Quitar ' + (t.nombre || 'este tambo') + ' de este teléfono? Se borran sus datos; los podés volver a cargar con el respaldo.')) return;
      TAMBOS.lista = TAMBOS.lista.filter(function (x) { return x.id !== id; });
      idbDel(dbKey(id)); try { localStorage.removeItem(KEY + ':' + id); } catch (e) {}
      ['cat', 'ini21', 'fsec'].forEach(function (k) { try { localStorage.removeItem('libreta:' + k + ':' + id); } catch (e) {} });
      if (TAMBOS.activo === id) {
        if (TAMBOS.lista.length) abrirTambo(TAMBOS.lista[0].id).then(function () { render(); tambosSheet(); });
        else { TAMBOS.activo = null; saveTambos(); PERFIL = { nombre: '', logo: '' }; DB = { animales: [], cargada: null, archivo: '' }; savePerfil(); closeSheetT(); render(); }
      } else { saveTambos(); tambosSheet(); }
      toast((t.nombre || 'Tambo') + ' quitado');
    }
    /* ----- elegir tambo ----- */
    function tambosSheet() {
      var L = TAMBOS.lista.slice().sort(function (a, b) { return (a.nombre || '').trim().localeCompare((b.nombre || '').trim(), 'es', { sensitivity: 'base', numeric: true }); });
      $('#tlist').innerHTML = L.length ? L.map(function (t) {
        var act = t.id === TAMBOS.activo;
        return '<div class="topt' + (act ? ' act' : '') + '"><button class="tsel" data-tambo="' + t.id + '"' + (act ? ' aria-current="true"' : '') + '><b>' + esc(t.nombre || 'Sin nombre') + '</b><span>' +
          (t.n ? nf(t.n) + (t.n === 1 ? ' animal' : ' animales') : 'Sin respaldo') + (t.fecha ? ' · ' + 'respaldo del ' + A.fmt(t.fecha) : '') + (act ? ' · abierto' : '') + '</span></button>' +
          '<button class="tdel" data-tdel="' + t.id + '" aria-label="Quitar ' + esc(t.nombre || 'tambo') + '"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2M7 7l1 13h8l1-13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div>';
      }).join('') : '<p class="hint">Todavía no hay tambos cargados.</p>';
      closeSheet();
      $('#sheetT').hidden = false;
    }
    function closeSheetT() { $('#sheetT').hidden = true; }
    function elegirTambo(id) {
      closeSheetT();
      var deInicio = state.inicio; state.inicio = false;
      if (id === TAMBOS.activo) { if (deInicio) { render(); window.scrollTo(0, 0); } return; }
      busy(true, 'Abriendo tambo…');
      abrirTambo(id).then(function () { busy(false); render(); window.scrollTo(0, 0); toast((PERFIL.nombre || 'Tambo') + ': ' + DB.animales.length + ' animales'); });
    }
    /* ----- inicio del modo veterinario: aparece al abrir la app; desde ahí se elige el tambo ----- */
    function irInicio() { closeSheet(); closeSheetT(); state.inicio = true; state.pobl = false; state.informe = false; state.rp = null; try { if (location.hash) location.hash = ''; } catch (e) {} render(); window.scrollTo(0, 0); }
    function inicioHTML() {
      var fecha = new Date().toLocaleDateString('es-UY', { weekday: 'long', day: 'numeric', month: 'long' });
      // siempre en orden alfabético (dic 2026); "último" marca el tambo abierto más recientemente
      var L = TAMBOS.lista.slice().sort(function (a, b) { return (a.nombre || '').trim().localeCompare((b.nombre || '').trim(), 'es', { sensitivity: 'base', numeric: true }); });
      var ult = null, mu = 0; L.forEach(function (t) { if ((t.uso || 0) > mu) { mu = t.uso; ult = t.id; } }); var hoy = today();
      var tot = 0; L.forEach(function (t) { tot += t.n || 0; });
      var filas = L.map(function (t) {
        var d = t.fecha ? A.diffDays(hoy, t.fecha) : null;
        var cls = d == null ? '' : d > 45 ? ' late' : d <= 14 ? ' ok' : '';
        var hace = d == null ? '–' : d <= 0 ? 'hoy' : d === 1 ? 'ayer' : d + ' días';
        var ini = (t.nombre || '?').trim().charAt(0).toUpperCase() || '?';
        return '<button class="itambo" data-tambo="' + t.id + '" data-nom="' + esc(normNom(t.nombre)) + '">' +
          '<span class="ilogo' + (t.logo ? ' has' : '') + '">' + (t.logo ? '<img alt="" src="' + t.logo + '">' : esc(ini)) + '</span>' +
          '<span class="itx"><b>' + esc(t.nombre || 'Sin nombre') + '</b>' +
          '<span>' + (t.n ? nf(t.n) + (t.n === 1 ? ' animal' : ' animales') : 'Sin respaldo') + (t.fecha ? ' · ' + A.fmt(t.fecha) : '') + '</span></span>' +
          '<span class="irt"><span class="iwhen' + cls + '">' + hace + '</span>' + (t.id === ult ? '<small>último</small>' : '') + '</span></button>';
      }).join('');
      return '<section class="ihola"><p class="ifecha">' + esc(fecha.charAt(0).toUpperCase() + fecha.slice(1)) + '</p>' +
        '<p class="hint">' + (L.length ? L.length + (L.length === 1 ? ' tambo' : ' tambos') + ' en este teléfono · ' + nf(tot) + ' animales' : 'Todavía no hay tambos cargados.') + '</p></section>' +
        (L.length > 6 ? '<div class="isearch"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M15.5 15.5L21 21" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg><input id="qTambo" type="search" enterkeyhint="search" placeholder="Buscar tambo" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Buscar tambo"></div>' : '') +
        '<div class="ilist" id="ilist">' + filas + '</div><p class="hint inada" id="inada" hidden>Ningún tambo con ese nombre.</p>' +
        '<p class="hint ihint">La fecha es la del último respaldo cargado (en rojo, más de 45 días).</p>' +
        '<div class="iacc"><button class="btn primary big" data-a="tnuevo">Agregar tambo</button>' +
        (L.length > 1 ? '<button class="btn" data-a="poblacion">Población de tambos</button>' : '') +
        '<button class="btn" data-a="ajustes">Ajustes</button></div>' +
        '<button class="lnk" data-a="pegaract" style="display:block;margin:14px auto 0">¿Tenés un link de tambo? Pegalo acá</button>';
    }
    function byRp(rp) {
      for (var i = 0; i < DB.animales.length; i++) if (DB.animales[i].rp === rp) return DB.animales[i];
      var B = DB.bajas || []; for (i = 0; i < B.length; i++) if (B[i].key === rp) return B[i];
      return null;
    }
    // madre de una vaca: los programas la anotan por caravana, y la caravana se recicla (una 121 vendida hace años y la 121 de hoy).
    // Entre las que tienen ese número, la madre es la que tuvo un parto a ±7 días del nacimiento de la hija; si no, la que ya había
    // nacido 300 días antes y no había salido del tambo; entre varias, la activa. Devuelve la clave de su ficha (rp o clave de baja).
    function madreDe(h) {
      if (!h || h.ma == null || h.ma === '') return null;
      var rp = String(h.ma), fn = h.fn || null, C = [];
      DB.animales.forEach(function (x) { if (String(x.rp) === rp) C.push({ k: x.rp, h: hist(x.rp), sale: null, act: 1 }); });
      (DB.bajas || []).forEach(function (b) { if (String(b.rp) === rp) C.push({ k: b.key, h: hist(b.key), sale: b.bFecha || null, act: 0 }); });
      if (!C.length) return null;
      if (!fn) return C[0].k;
      var pts = function (c) {
        var hm = c.h, n = 0;
        if (hm && (hm.pa || []).some(function (p) { return Math.abs(A.diffDays(p[0], fn)) <= 7; })) n += 4;
        if (hm && hm.fn) { if (A.diffDays(fn, hm.fn) < 300) return -1; n += 2; }
        if (c.sale) { if (A.diffDays(c.sale, fn) < -7) return -1; n += 1; }
        return n + c.act;
      };
      var best = null, bp = -1;
      C.forEach(function (c) { var v = pts(c); if (v > bp) { bp = v; best = c; } });
      return best && bp >= 0 ? best.k : null;
    }
    function madreHTML(h) {
      if (!h || h.ma == null || h.ma === '') return null;
      var k = madreDe(h);
      return k != null && byRp(k) ? '<button class="lnk" data-rp="' + esc(k) + '">' + esc(h.ma) + '</button>' : esc(h.ma);
    }
    var BAJA = { muerte: 'Muerta', venta: 'Vendida', baja: 'Dada de baja' };
    function bajaTxt(a) { return BAJA[a.bTipo] + (a.bFecha ? ' el ' + A.fmt(a.bFecha) : ''); }
    function toast(msg) {
      var t = $('#toast'); t.textContent = msg; t.classList.add('on');
      clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove("on"); }, Math.max(3200, String(msg).length * 70));
    }

    /* ----- caravana (silueta con el número) ----- */
    // color de la caravana (1/12/2026): amarilla en ordeñe, gris desde el secado, celeste si es descarte (el descarte manda), roja la baja
    function tagCls(a) { return !a ? '' : a.rech ? 'desc' : a.cat === 'seca' ? 'seca' : ''; }
    function tagSVG(rp, w, tachada, cls) {
      var s = String(rp), n = s.length, fs = n <= 3 ? 40 : n === 4 ? 34 : n === 5 ? 28 : 23;
      return '<svg class="eartag' + (tachada ? ' baja' : cls ? ' ' + cls : '') + '" width="' + w + '" height="' + Math.round(w * 1.3) + '" viewBox="0 0 100 130" role="img" aria-label="Caravana ' + esc(s) + '">' +
        '<path class="tg" d="M38 14 L62 14 L62 33 C62 46 96 42 96 60 L96 119 Q96 127 88 127 L12 127 Q4 127 4 119 L4 60 C4 42 38 46 38 33 Z"/>' +
        '<circle class="tbtn" cx="50" cy="13" r="11"/><circle class="tbtn2" cx="50" cy="13" r="6"/><circle class="tbtn3" cx="50" cy="13" r="2.4"/>' +
        '<text class="tgnum" x="50" y="' + (96 + fs * 0.18).toFixed(1) + '" text-anchor="middle" font-size="' + fs + '">' + esc(s) + '</text>' +
        '</svg>';
    }

    /* ----- archivo ----- */
    function nombreDesdeArchivo(f) {
      var n = f.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').replace(/\b(copia de|libreta|syscaw|sys caw)\b/gi, '').replace(/[-]+/g, ' ').replace(/\s+/g, ' ').trim();
      return n;
    }
    function busy(on, msg) { if (LOTE && !on) return; $('#busy').hidden = !on && !LOTE; if (msg) $('#busyMsg').innerHTML = (LOTE ? '<b>' + LOTE.i + ' de ' + LOTE.n + '</b> · ' : '') + msg; }
    function b64(s) { var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
    function esRar(buf) { var u = new Uint8Array(buf, 0, Math.min(4, buf.byteLength)); return u[0] === 0x52 && u[1] === 0x61 && u[2] === 0x72 && u[3] === 0x21; }
    // sql.js (lector de la base de FOSAPP): se descarga recién la primera vez que se usa
    // la librería de Excel no se carga al abrir: solo al exportar una lista o al leer una base de FOSAPP (la usa para abrir el .zip)
    var XLSXP = null;
    function cargarXlsx() {
      if (root.XLSX) return Promise.resolve(root.XLSX);
      if (XLSXP) return XLSXP;
      XLSXP = new Promise(function (ok, mal) {
        var s = document.createElement('script'); s.src = 'xlsx.full.min.js';
        s.onload = function () { root.XLSX ? ok(root.XLSX) : mal(new Error('no se pudo cargar Excel')); };
        s.onerror = function () { XLSXP = null; mal(new Error('no se pudo descargar Excel (hace falta internet la primera vez)')); };
        document.head.appendChild(s);
      });
      return XLSXP;
    }
    function cargarSqlJs() {
      if (root.initSqlJs) return Promise.resolve(root.initSqlJs);
      return new Promise(function (ok, mal) {
        var s = document.createElement('script'); s.src = 'sql-wasm.js?v=1';
        s.onload = function () { root.initSqlJs ? ok(root.initSqlJs) : mal(new Error('no se pudo cargar el lector de FOSAPP')); };
        s.onerror = function () { mal(new Error('no se pudo descargar el lector de FOSAPP (hace falta internet la primera vez)')); };
        document.head.appendChild(s);
      });
    }
    // lector de SIGEA (Macoel): se baja recién la primera vez que el veterinario abre una base .GDB
    function cargarSigea() {
      if (root.Sigea) return Promise.resolve(root.Sigea);
      return new Promise(function (ok, mal) {
        var s = document.createElement('script'); s.src = 'sigea.js?v=5';
        s.onload = function () { root.Sigea ? ok(root.Sigea) : mal(new Error('no se pudo cargar el lector de SIGEA')); };
        s.onerror = function () { mal(new Error('no se pudo descargar el lector de SIGEA (hace falta internet la primera vez)')); };
        document.head.appendChild(s);
      });
    }
    // lector de DHM (base de Access .mdb): se baja recién la primera vez que el veterinario abre una base de DHM
    function cargarDhm() {
      if (root.Dhm && root.MDBReader) return Promise.resolve(root.Dhm);
      var uno = function (src) { return new Promise(function (ok, mal) { var s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = function () { mal(new Error('no se pudo descargar el lector de DHM (hace falta internet la primera vez)')); }; document.head.appendChild(s); }); };
      return (root.MDBReader ? Promise.resolve() : uno('mdb-reader.js?v=1')).then(function () { return root.Dhm ? null : uno('dhm.js?v=13'); }).then(function () { if (!root.Dhm || !root.MDBReader) throw new Error('no se pudo cargar el lector de DHM'); return root.Dhm; });
    }
    // DelPro (DeLaval): .zip con las tablas en CSV o respaldo automático (.zip con DelPro.bak); el lector se baja recién la primera vez
    function cargarDelpro() {
      if (root.Delpro) return Promise.resolve(root.Delpro);
      return new Promise(function (ok, mal) { var s = document.createElement('script'); s.src = 'delpro.js?v=9'; s.onload = function () { root.Delpro ? ok(root.Delpro) : mal(new Error('no se pudo cargar el lector de DelPro')); }; s.onerror = function () { mal(new Error('no se pudo descargar el lector de DelPro (hace falta internet la primera vez)')); }; document.head.appendChild(s); });
    }
    // ¿es un .zip con las tablas de DelPro? (se busca el nombre de sus tablas en el índice del .zip, al final del archivo)
    function esDelpro(buf) {
      if (!buf || buf.byteLength < 30) return false; var u = new Uint8Array(buf); if (u[0] !== 0x50 || u[1] !== 0x4b) return false;
      var t = new TextDecoder('latin1').decode(u.subarray(Math.max(0, u.length - 262144)));
      return (t.indexOf('AbstractAnimalEvent.csv') >= 0 && t.indexOf('BasicAnimal.csv') >= 0) || t.indexOf('DelPro.bak') >= 0; // exportación en CSV o respaldo automático (DelPro.bak)
    }
    // base de Access (DHM): "Standard Jet DB" o "Standard ACE DB" en el encabezado
    function esAccess(buf) { if (!buf || buf.byteLength < 32) return false; var u = new Uint8Array(buf, 4, 15), t = ''; for (var i = 0; i < u.length; i++) t += String.fromCharCode(u[i]); return t === 'Standard Jet DB' || t === 'Standard ACE DB'; }
    // ¿el .rar trae una base de Access (DHM.rar) en vez de un respaldo de SysCaw?
    function rarConMdb(buf) {
      return root.Unrar.createExtractorFromData({ data: buf.slice(0), wasmBinary: b64(root.UNRAR_WASM_B64) }).then(function (ex) {
        var hay = false; for (var h of ex.getFileList().fileHeaders) if (/\.(mdb|accdb)$/i.test(h.name)) hay = true; return hay;
      }).catch(function () { return false; });
    }
    // base de Firebird (SIGEA de Macoel): página de encabezado con la firma 12345 y ODS 10 u 11
    function esFirebird(buf) { if (!buf || buf.byteLength < 64) return false; var u = new Uint8Array(buf, 0, 64), ods = (u[18] | u[19] << 8) & 0x7fff; return u[0] === 1 && u[2] === 0x39 && u[3] === 0x30 && (ods === 10 || ods === 11); }
    // tambos que vienen de otro programa (FOSAPP, SIGEA): solo para el modo veterinario
    function externo(o) { return o === 'fosapp' || o === 'sigea' || o === 'dhm' || o === 'delpro'; }
    // tambos de otros programas que se mandan al productor solo por link (no tienen activación ni respaldo de SysCaw)
    function soloLink(o) { return o === 'fosapp' || o === 'dhm' || o === 'delpro'; }
    function cargarRespaldo(buf, f, tipo) {
      return new Promise(function (FIN) {
      var fosapp = tipo === true || tipo === 'fosapp', sigea = tipo === 'sigea', dhm = tipo === 'dhm' || tipo === 'dhmrar', delpro = tipo === 'delpro';
      busy(true, (tipo === 'pre' ? 'Cargando el tambo…' : delpro ? 'Leyendo respaldo de DelPro…' : dhm ? 'Leyendo respaldo de DHM…' : sigea ? 'Leyendo respaldo de SIGEA…' : fosapp ? 'Leyendo respaldo de FOSAPP…' : 'Leyendo respaldo de SysCaw…') + '<small>Puede tardar unos segundos</small>');
      setTimeout(function () {
        (tipo === 'pre' ? buf : delpro ? cargarDelpro().then(function (D) { return D.fromFile(buf, f.name, { progreso: function (t) { busy(true, t + '<small>Puede tardar uno o dos minutos</small>'); } }); }).then(function (d) { busy(true, 'Guardando el tambo…'); return d; }) : dhm ? cargarDhm().then(function (H) {
          return (tipo === 'dhmrar' ? H.mdbDeRar(buf, { unrar: root.Unrar, wasmBinary: b64(root.UNRAR_WASM_B64) }) : Promise.resolve(buf)).then(function (mdb) {
            return H.fromFile(mdb, f.name, { elegir: elegirLote });
          }).then(function (d) { busy(true, 'Guardando el tambo…'); return d; });
        }) : sigea ? cargarSigea().then(function (S) { return S.fromFile(buf, f.name); }) : fosapp ? Promise.all([cargarSqlJs(), cargarXlsx()]).then(function (r) { return root.Fosapp.fromFile(buf, f.name, { initSqlJs: r[0], wasmUrl: 'sql-wasm.wasm?v=1', XLSX: r[1], diasHist: esVet() ? 1461 : 730 }); })
          : root.SysCaw.fromRar(buf, f.name, { unrar: root.Unrar, wasmBinary: b64(root.UNRAR_WASM_B64), Paradox: root.Paradox, elegir: elegirLote, todas: true })).then(function (d) {
          if (!habilitado(d.idProd)) { busy(false); state.destino = null; bloqueado(d.tambo || nombreDesdeArchivo(f.name)); return; }
          var sel = d.unidadesSel || [], parcial = !!d.sel;
          var nom = d.tambo || nombreDesdeArchivo(f.name) || '';
          // tambos guardados antes de esta versión: se averigua su número de productor
          return Promise.all(TAMBOS.lista.map(function (t) { return t.idp || t.fuente !== 'syscaw' ? null : leerDB(t.id).then(function (o) { if (o && o.idProd) t.idp = o.idProd; }, function () {}); })).then(function () { return { d: d, nom: nom }; });
        }).then(function (q) {
          if (!q) return;
          var d = q.d, nom = q.nom, cambio = prepararDestino(nom, d.idProd || []);
          if ((!d.tambo || externo(d.origen)) && tamboAct() && tamboAct().nombre) nom = tamboAct().nombre; // sin nombre en el respaldo: se mantiene el que ya tenía
          var nuevo = { animales: [], todos: d.animales, idProd: d.idProd || [], vovsH: d.vovsH || null, ctrls: d.ctrls || [], curvas: d.curvas || null, bajasT: d.bajas || [], config: d.config || {}, unidades: d.unidades.length > 1 ? d.unidades : null, sel: d.sel, hist: d.hist, codes: d.codes, fecha: d.fecha, desdeHist: d.desdeHist, cargada: today(), archivo: f.name, fuente: 'syscaw', origen: d.origen || 'syscaw', idsMano: d.idsMano || null, fotosZaf: d.fotosZaf || null };
          return leerDB(TAMBOS.activo).then(function (viejo) { return { cambio: cambio, nom: nom, n: unirRespaldo(nuevo, viejo) }; }, function () { return { cambio: cambio, nom: nom, n: { db: nuevo, bajas: 0 } }; });
        }).then(function (r) {
          if (!r) return;
          var cambio = r.cambio, nom = r.nom;
          DB = r.n.db;
          aplicarUnidad();
          busy(false);
          if (state.lnkPend) { var tl = tamboAct(); if (tl) { tl.lnkIn = state.lnkPend; saveTambos(); } state.lnkPend = null; }
          if (state.archPend) { var ta = tamboAct(); if (ta) { ta.arch = state.archPend; saveTambos(); } state.archPend = null; }
          saveDB(); state.q = ''; state.rp = null; state.error = ''; state.filtro = 'todas'; state.tab = 'panel'; state.cat = 'todas';
          try { location.hash = ''; } catch (e) {}
          render();
          // el nombre queda fijo: el que trae el respaldo
          PERFIL.nombre = nom || PERFIL.nombre; savePerfil(); render();
          toast((cambio === 'nuevo' ? 'Tambo nuevo: ' : cambio === 'actualizado' ? 'Actualizado: ' : '') + (PERFIL.nombre ? PERFIL.nombre + ' · ' : '') + DB.animales.length + ' animales' + (r.n.bajas ? ' · se ' + (r.n.bajas === 1 ? 'conserva 1 baja' : 'conservan ' + r.n.bajas + ' bajas') + ' de respaldos anteriores' : ''));
        }).catch(function (e) {
          busy(false);
          state.destino = null; state.lnkPend = null; state.archPend = null;
          if (e && e.cancelado) { toast('Carga cancelada. El tambo sigue con el respaldo anterior.'); return; }
          state.error = 'No pude leer el respaldo: ' + (e && e.message || e); render();
        }).then(FIN, FIN);
      }, 30);
      });
    }
    // al actualizar un tambo con un respaldo nuevo no se pierde nada de lo que ya estaba: se suma lo que el respaldo nuevo no trae
    // (bajas viejas que quedaron fuera de los 2 años, su historia y controles lecheros anteriores). Lo del respaldo nuevo manda.
    function unirRespaldo(N, V) {
      var out = { db: N, bajas: 0 };
      if (V && V.fotosZaf) N.fotosZaf = Object.assign({}, N.fotosZaf || {}, V.fotosZaf); // las fotos de cierre de zafra no se pierden ni se pisan
      if (V && V.idsMano) N.idsMano = Object.assign({}, V.idsMano, N.idsMano || {}); // los IDs cargados a mano no se pierden con el respaldo nuevo; si el archivo o link nuevo trae los suyos, se suman (en la misma caravana manda el que llega)
      if (!V || V.fuente !== 'syscaw' || !V.hist) return out;
      var ids = N.idProd || [], vids = V.idProd || [];
      if (ids.length && vids.length && !ids.some(function (x) { return vids.indexOf(x) >= 0; })) return out; // otro productor: no se mezcla
      var unir = function (a, b, n) {
        var vis = {}, r = [];
        (a || []).concat(b || []).forEach(function (x) { var k = JSON.stringify(n && x && x.slice ? x.slice(0, n) : x); if (!vis[k]) { vis[k] = 1; r.push(x); } });
        return r.sort(function (x, y) { return String(x[0]) < String(y[0]) ? -1 : String(x[0]) > String(y[0]) ? 1 : 0; });
      };
      var vivo = {}; (N.todos || []).forEach(function (x) { vivo[x.rp] = 1; });
      var enN = {}; (N.bajasT || []).forEach(function (b) { enN[b.key] = 1; });
      (V.bajasT || V.bajas || []).forEach(function (b) {
        var hv = V.hist[b.key]; if (!hv) return;
        if (enN[b.key]) {
          // la baja está en los dos: se completa su historia (el respaldo nuevo recorta partos viejos)
          var hn = N.hist[b.key]; if (!hn) { N.hist[b.key] = hv; return; }
          ['pa', 'ev', 'ta', 'la', 'ct', 'ab', 'ec', 'mv', 'sa'].forEach(function (k) { if (hv[k] || hn[k]) hn[k] = unir(hn[k], hv[k], k === 'ta' ? 2 : 0); });
          return;
        }
        if (vivo[b.key]) return;
        N.bajasT.push(b); N.hist[b.key] = hv; out.bajas++;
      });
      if (!N.vovsH && V.vovsH) N.vovsH = V.vovsH;
      var cv = {}; (N.ctrls || []).forEach(function (c) { cv[c[0] + '|' + c[1]] = 1; });
      (V.ctrls || []).forEach(function (c) { if (!cv[c[0] + '|' + c[1]]) N.ctrls.push(c); });
      N.ctrls.sort(function (x, y) { return x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0; });
      var dv = V.desdeHist != null ? V.desdeHist : (V.fecha ? A.addDays(V.fecha, -730) : null);
      if (dv && (N.desdeHist == null || dv < N.desdeHist)) N.desdeHist = dv;
      return out;
    }
    /* ----- elegir unidad del respaldo ----- */
    var uResolve = null;
    var uCargando = false;
    function elegirUnidad(us, pre, cargando) {
      return new Promise(function (res) {
        busy(false); uResolve = res; uCargando = !!cargando;
        $('#sheetUTitle').textContent = cargando ? '¿Qué unidad cargás?' : 'Cambiar de unidad';
        $('#sheetU .unote').textContent = cargando ? 'Este respaldo trae más de una unidad. Marcá la que corresponde a esta libreta (podés marcar más de una). Después podés cambiar de unidad sin volver a cargar el archivo.' : 'Elegí qué unidad ver. Podés marcar más de una.';
        $('#btnU').textContent = cargando ? 'Cargar' : 'Ver';
        var cats = [['vaca', 'vacas', 'vaca'], ['seca', 'secas', 'seca'], ['vaquillona', 'vaquillonas', 'vaquillona'], ['ternera', 'terneras', 'ternera']];
        var det = function (u) { return cats.filter(function (c) { return u[c[0]]; }).map(function (c) { return nf(u[c[0]]) + ' ' + (u[c[0]] === 1 ? c[2] : c[1]); }).join(' · '); };
        var tot = us.reduce(function (s, u) { return s + u.total; }, 0);
        $('#ulist').innerHTML = us.map(function (u) {
          return '<label class="uopt"><input type="checkbox" name="u" value="' + u.id + '"><b>' + esc(u.nombre) + '</b><span>' + nf(u.total) + ' animales · ' + det(u) + '</span></label>';
        }).join('') + '<label class="uopt todas"><input type="checkbox" id="uTodas"><b>Todas las unidades</b><span>' + nf(tot) + ' animales en total</span></label>';
        var marc = pre === null && !cargando ? us.map(function (u) { return u.id; }) : (pre || []);
        Array.prototype.forEach.call(document.querySelectorAll('#ulist input[name=u]'), function (i) { i.checked = marc.indexOf(+i.value) >= 0; });
        $('#uTodas').checked = marc.length === us.length;
        $('#btnU').disabled = !marc.length;
        $('#sheetU').hidden = false;
      });
    }
    function cerrarUnidad(ids) {
      $('#sheetU').hidden = true;
      var r = uResolve; uResolve = null;
      if (ids && ids.length && uCargando) busy(true, 'Armando la libreta…');
      if (r) setTimeout(function () { r(ids); }, 30);
    }
    function nombreSel(sel) {
      if (!DB.unidades) return '';
      var ids = sel || DB.unidades.map(function (u) { return u.id; });
      if (!sel || ids.length === DB.unidades.length) return 'Todas las unidades';
      return DB.unidades.filter(function (u) { return ids.indexOf(u.id) >= 0; }).map(function (u) { return u.nombre; }).join(' + ');
    }
    // arma la vista (DB.animales) según las unidades elegidas
    /* IDs electrónicos cargados a mano (Excel caravana + ID): se guardan con el tambo, aparte de lo que trae el respaldo,
       y se vuelven a aplicar después de cada respaldo nuevo. Mandan sobre el ID del respaldo. */
    function rpClave(r) { var t = String(r == null ? '' : r).trim().toUpperCase(); return /^\d+(\.0+)?$/.test(t) ? String(parseInt(t, 10)) : t; }
    function normIdElec(v) {
      var d = String(v == null ? '' : v).replace(/\.0+$/, '').replace(/\D/g, '');
      if (d.length === 8) return '8580000' + d;
      if (d.length === 9) return '858000' + d;
      if (d.length > 9 && d.length < 15) return '858' + ('000000000000' + d).slice(-12);
      return d.length >= 15 ? d.slice(-15) : '';
    }
    function aplicarIdsMano(db) {
      var M = db && db.idsMano; if (!M) return;
      (db.todos || db.animales || []).forEach(function (a) { var v = M[rpClave(a.rp)]; if (v) a.idElec = v; });
    }
    function aplicarUnidad() {
      aplicarIdsMano(DB);
      if (!DB.todos) return;
      var s = DB.sel && DB.sel.length ? DB.sel : null;
      DB.animales = s ? DB.todos.filter(function (a) { return s.indexOf(a.u) >= 0; }) : DB.todos;
      DB.bajas = s ? (DB.bajasT || []).filter(function (a) { return s.indexOf(a.u) >= 0; }) : (DB.bajasT || []);
      DB.unidad = DB.unidades && s ? nombreSel(s) : '';
    }
    function cambiarUnidad() {
      if (!DB.unidades) return;
      var antes = nombreSel(DB.sel);
      elegirUnidad(DB.unidades, DB.sel, false).then(function (ids) {
        if (!ids || !ids.length) return;
        DB.sel = ids.length === DB.unidades.length ? null : ids;
        aplicarUnidad();
        var ahora = nombreSel(DB.sel);
        state.q = ''; state.rp = null; state.error = ''; state.filtro = 'todas'; state.n = 60;
        try { location.hash = ''; } catch (e) {}
        saveDB();
        toast(ahora + ': ' + DB.animales.length + ' animales');
      });
    }
    function idsMarcados() { return Array.prototype.map.call(document.querySelectorAll('#ulist input[name=u]:checked'), function (i) { return +i.value; }); }
    $('#ulist').addEventListener('change', function (e) {
      var all = document.querySelectorAll('#ulist input[name=u]');
      if (e.target.id === 'uTodas') Array.prototype.forEach.call(all, function (i) { i.checked = e.target.checked; });
      else $('#uTodas').checked = idsMarcados().length === all.length;
      $('#btnU').disabled = !idsMarcados().length;
    });
    $('#sheetU').addEventListener('click', function (e) { if (e.target.id === 'sheetU') cerrarUnidad(null); });

    // carga en grupo (solo modo veterinario): varios respaldos o bases elegidos de una vez, uno atrás del otro,
    // cada uno como tambo nuevo (o actualiza el que tenga el mismo nombre o número de productor), con todas sus unidades
    var LOTE = null;
    function elegirLote(us) { return LOTE ? Promise.resolve(us.map(function (u) { return u.id; })) : elegirUnidad(us, null, true); }
    function handleFiles(L) {
      if (!esVet()) { handleFile(L[0]); return; }
      LOTE = { n: L.length, i: 0, ok: [], mal: [] };
      var paso = function () {
        if (LOTE.i >= LOTE.n) {
          var R = LOTE; LOTE = null; busy(false); state.error = ''; render();
          toast(R.ok.length + ' de ' + R.n + ' cargados' + (R.mal.length ? ' · ' + R.mal.length + ' no se pudieron leer' : ''));
          if (R.mal.length) { state.error = 'No se pudieron cargar: ' + R.mal.join(' · '); render(); }
          return;
        }
        var f = L[LOTE.i++]; state.destino = 'nuevo'; state.error = '';
        handleFile(f).then(function () {
          if (state.error) { LOTE.mal.push(f.name); state.error = ''; } else LOTE.ok.push(f.name);
          setTimeout(paso, 50);
        });
      };
      paso();
    }
    function handleFile(f) {
      if (!f) return Promise.resolve();
      return new Promise(function (FIN) {
      var fr = new FileReader();
      fr.onload = function () {
        if (esArchTambo(fr.result)) { leerArchTambo(fr.result); FIN(); return; } // archivo del tambo que manda el veterinario
        if (esFirebird(fr.result)) {
          // base de SIGEA (Macoel): solo en el modo veterinario; fuera de él se responde como cualquier archivo que la app no lee
          if (!esVet()) { state.destino = null; state.error = 'No pude leer el archivo. Elegí el respaldo de SysCaw (.rar).'; render(); FIN(); return; }
          cargarRespaldo(fr.result, f, 'sigea').then(FIN); return;
        }
        if (esDelpro(fr.result)) {
          // exportación de DelPro: solo en el modo veterinario
          if (!esVet()) { state.destino = null; state.error = 'No pude leer el archivo. Elegí el respaldo de SysCaw (.rar).'; render(); FIN(); return; }
          cargarRespaldo(fr.result, f, 'delpro').then(FIN); return;
        }
        if (root.Fosapp && root.Fosapp.es(fr.result, f.name)) {
          // base de FOSAPP: modo veterinario, o productor activado para un tambo de FOSAPP (cargarRespaldo comprueba que la base sea de su tambo)
          // a cualquier otro se le responde como a un archivo que la app no lee
          if (!esVet() && !ACT.some(function (x) { return (x.p || []).some(function (q) { return /^F\d/.test(q); }); })) { state.destino = null; state.error = 'No pude leer el archivo. Elegí el respaldo de SysCaw (.rar).'; render(); FIN(); return; }
          cargarRespaldo(fr.result, f, true).then(FIN); return;
        }
        if (esAccess(fr.result)) {
          // base de DHM (Access): solo en el modo veterinario
          if (!esVet()) { state.destino = null; state.error = 'No pude leer el archivo. Elegí el respaldo de SysCaw (.rar).'; render(); FIN(); return; }
          cargarRespaldo(fr.result, f, 'dhm').then(FIN); return;
        }
        if (esRar(fr.result) || /\.rar$/i.test(f.name)) {
          // en el modo veterinario, un .rar puede traer la base de DHM (DHM.rar)
          if (esVet()) { rarConMdb(fr.result).then(function (m) { return cargarRespaldo(fr.result, f, m ? 'dhmrar' : undefined); }).then(FIN, FIN); return; }
          cargarRespaldo(fr.result, f).then(FIN); return;
        }
        // las libretas en Excel ya no se leen: todo entra por respaldo
        if (!esVet() && !ACT.length) { bloqueado(nombreDesdeArchivo(f.name)); FIN(); return; }
        state.destino = null; state.error = 'No pude leer el archivo. Elegí el respaldo de SysCaw (.rar).' + (esVet() ? '' : ' Si te mandaron un link, abrilo tocándolo o pegalo en Ajustes → Pegar un link que me mandaron.');
        render(); FIN();
      };
      fr.onerror = function () { state.destino = null; state.error = 'No pude abrir el archivo.'; render(); FIN(); };
      fr.readAsArrayBuffer(f);
      });
    }

    /* ----- ajustes: nombre y logo ----- */
    function openSheet(titulo, nombrePropuesto) {
      state.draft = { nombre: nombrePropuesto != null ? nombrePropuesto : PERFIL.nombre, logo: PERFIL.logo };
      $('#sheetTitle').textContent = titulo || 'Ajustes';
      $('#inNombre').value = state.draft.nombre;
      // con respaldo de SysCaw el nombre es el del respaldo y no se edita
      var fijo = DB.fuente === 'syscaw' && !externo(DB.origen); // con FOSAPP el nombre lo pone el veterinario
      $('label[for="inNombre"]').hidden = fijo;
      paintLogoPreview();
      $('#btnAct').hidden = !(esVet() && DB.idProd && DB.idProd.length && !externo(DB.origen));
      $('#btnLnk').hidden = !(esVet() && (soloLink(DB.origen) || (DB.idProd && DB.idProd.length && !externo(DB.origen))));
      $('#btnIds').hidden = !(!esOperario() && DB.animales.length); // veterinario y productor (el operario no) $('#btnIds').textContent = DB.idsMano ? 'IDs electrónicos: ' + Object.keys(DB.idsMano).length + ' cargados con Excel (sumar o cambiar)' : 'Cargar IDs electrónicos (Excel: caravana + ID)';
      $('#btnIdsB').hidden = !(!esOperario() && DB.idsMano);
      $('#btnArch').hidden = $('#btnLnk').hidden; // el mismo tambo que va por link puede ir por archivo // FOSAPP, DHM y DelPro: solo por link
      $('#btnGh').hidden = !esVet(); $('#btnGh').textContent = ghToken() ? 'Permiso de GitHub para links: cargado (cambiar)' : 'Cargar permiso de GitHub para links';
      $('#btnInf').hidden = !(esVet() && DB.hist && DB.animales.length);
      // productor con un tambo de FOSAPP que le llegó por link: no carga archivos ni códigos; los datos le llegan por el link
      var porLink = !esVet() && tamboAct() && tamboAct().lnkIn;
      $('#btnLnkBuscar').hidden = !porLink;
      $('#btnCambiar').hidden = !esVet() && (DB.origen === 'dhm' || DB.origen === 'delpro') && !(tamboAct() && tamboAct().arch); // DHM y DelPro: solo los carga el veterinario, salvo que le llegue por archivo // DHM y DelPro: solo los carga el veterinario
      $('#btnCambiar').textContent = DB.origen === 'fosapp' && !esVet() ? 'Actualizar este tambo (cargar el respaldo de FOSAPP)' : 'Actualizar este tambo (cargar respaldo)';
      ['#btnPob', '#btnBase', '#btnBaseIn', '#btnVetClave'].forEach(function (s) { $(s).hidden = !esVet(); });
      $('#sheet .sheet-card').classList.toggle('vet', esVet());
      $('#sheet .sheet-card').classList.toggle('fos', esVet() && externo(DB.origen)); // FOSAPP: el veterinario le pone el nombre al tambo
      Array.prototype.forEach.call(document.querySelectorAll('#sheet .sg'), function (g, i) { g.classList.remove('abierto'); });
      $('#btnCod').hidden = esVet() || (!!porLink && soloLink(DB.origen));
      $('#btnCerrar').textContent = esVet() ? 'Cerrar' : 'Cancelar';
      $('#nTambos').hidden = esOperario();
      $('#btnVet').textContent = esVet() ? 'Modo veterinario activo · salir' : 'Modo veterinario';
      $('#btnVet').hidden = !esVet(); // productores y operarios no ven el botón; el veterinario lo prende con el link …/#vet
      $('#actInfo').textContent = esVet() ? '' : ACT.length ? 'Activada para: ' + ACT.map(function (x) { return (x.n || ('productor ' + x.p.join(', '))) + (x.r === 'op' ? ' (operario)' : ''); }).join(' · ') : 'Sin activar';
      $('#sheet').hidden = false;
      if (!fijo) setTimeout(function () { $('#inNombre').focus(); }, 60);
    }
    function closeSheet() { $('#sheet').hidden = true; state.draft = null; }
    function paintLogoPreview() {
      var d = state.draft || PERFIL;
      $('#logoPrev').innerHTML = d.logo ? '<img alt="" src="' + d.logo + '">' : '<span>Sin logo</span>';
      $('#btnQuitarLogo').hidden = !d.logo;
    }
    function procesarLogo(file) {
      if (!file) return;
      var fr = new FileReader();
      fr.onload = function () {
        var img = new Image();
        img.onload = function () {
          var max = 192, k = Math.min(1, max / Math.max(img.width, img.height));
          var c = document.createElement('canvas');
          c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
          c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
          var png = /png|gif|webp|svg/i.test(file.type);
          try { state.draft.logo = c.toDataURL(png ? 'image/png' : 'image/jpeg', 0.88); } catch (e) { return; }
          paintLogoPreview();
        };
        img.onerror = function () { toast('No pude leer esa imagen. Probá con otra.'); };
        img.src = fr.result;
      };
      fr.readAsDataURL(file);
    }
    // si en el nombre se pegó un link (por ejemplo el de activación), se usa el link y no queda en el nombre
    function limpiarNombre(t) { return String(t || '').replace(/https?:\/\/\S*/gi, '').replace(/#act=\S*/g, '').replace(/\s+/g, ' ').trim(); }
    function guardarSheet() {
      if (!state.draft) return;
      var crudo = $('#inNombre').value;
      if (/#act=/.test(crudo)) leerActivacion(crudo);
      PERFIL = { nombre: DB.fuente === 'syscaw' && !externo(DB.origen) ? PERFIL.nombre : (limpiarNombre(crudo) || PERFIL.nombre), logo: state.draft.logo || '' };
      savePerfil(); closeSheet(); render(); toast('Guardado');
    }

    /* ----- navegación ----- */
    function setTab(t) {
      state.tab = t; state.rp = null; state.informe = false; state.pobl = false; state.voy = false; state.voyLista = null; state.ayu = false;
      try { if (location.hash) location.hash = ''; } catch (e) {}
      render(); window.scrollTo(0, 0);
    }
    // caravanas con letras o espacios (p. ej. TZ… de DHM): van codificadas en el #ficha-
    function rpDeHash() { var m = /^#ficha-(.+)$/.exec(location.hash || ''); if (!m) return null; try { var r = decodeURIComponent(m[1]); return byRp(r) ? r : null; } catch (e) { return null; } }
    // al volver de la ficha, la lista queda donde estaba
    function volverALista() { var y = state.volverY || 0; render(); window.scrollTo(0, y); requestAnimationFrame(function () { window.scrollTo(0, y); }); }
    function openFicha(rp) {
      if (!state.rp) state.volverY = window.scrollY || 0;
      state.rp = rp;
      try { location.hash = 'ficha-' + encodeURIComponent(rp); } catch (e) {}
      render(); window.scrollTo(0, 0);
    }
    function back() {
      state.rp = null;
      try { location.hash = ''; } catch (e) {}
      volverALista();
    }
    window.addEventListener('hashchange', function () {
      // un link de libreta abierto con la app ya abierta en el navegador (iPhone/Safari solo cambia el #, no recarga la página)
      if (/#libreta=/.test(location.hash || '')) { state.error = null; leerLibreta(); return; }
      if (vetDeHash()) return;
      var tenia = !!state.rp, r = rpDeHash();
      if (r === state.rp) return;
      state.rp = r;
      if (tenia && !r) volverALista(); else render();
    });

    /* ----- piezas comunes ----- */
    // preñada con servicio o celo después del tacto preñada (nov 2026): "Preñada + servicio" / "Preñada + celo" con alerta;
    // si después hay otro tacto preñada, el último tacto ya es posterior y vuelve a ser preñada (la preñez se toma del último servicio)
    function postTacto(a) {
      if (a.estado !== 'prenada' || !a.tFecha || !DB.hist) return null;
      var h = DB.hist[a.rp], L = h && h.ev ? h.ev.filter(function (e) { return e[0] > a.tFecha && (e[1] === 'S' || e[1] === 'C'); }) : [];
      // celo y servicio el mismo día: es el mismo evento, manda el servicio (1/12/2026)
      if (L.length) { var u = L[L.length - 1]; if (u[1] === 'C') { var uS = L.filter(function (e) { return e[1] === 'S' && e[0] === u[0]; }); if (uS.length) u = uS[uS.length - 1]; } return u; }
      // sin historia: lo que dijo el respaldo
      return !h && a.celo ? [null, 'C'] : null;
    }
    // preñada con celo después del tacto preñada (con la historia; sin historia, lo que dijo el respaldo)
    function celoDe(a) { if (!DB.hist || !DB.hist[a.rp]) return !!a.celo; var pt = postTacto(a); return !!(pt && pt[1] === 'C'); }
    var ALR_SVG = '<svg class="alr-ic" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 3.5 2.5 20h19z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path d="M12 10v4.5M12 17.2v.3" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
    function labelOf(a) {
      var pt = postTacto(a); if (pt) return pt[1] === 'S' ? 'Preñada + servicio' : 'Preñada + celo';
      if (a.cat === 'ternera' && a.estado === 'sin') return 'Ternera';
      if (a.cat === 'vaquillona' && a.estado === 'sin') return 'Sin servicio';
      return celoDe(a) ? 'Preñada + celo' : a.estado === 'otro' ? (a.result || 'Otro') : LABEL[a.estado];
    }
    function chip(a) { return '<span class="chip ' + a.estado + '">' + esc(labelOf(a)) + (postTacto(a) ? ALR_SVG : '') + '</span>'; }
    function subDefault(a) {
      var d = A.derive(a, today()), sub = '';
      if (a.estado === 'prenada' && d.partoProb) sub = (d.partoEstimado ? 'Parto estimado ' : 'Parto probable ') + A.fmt(d.partoProb);
      else if (a.estado === 'servida' && a.sFecha) sub = 'Servicio ' + A.fmt(a.sFecha) + (a.toro && !/^celo/i.test(a.toro) ? ' · ' + a.toro : '');
      else if (a.tFecha) sub = 'Tacto ' + A.fmt(a.tFecha);
      else if (a.sFecha) sub = (/^celo/i.test(a.toro || '') ? 'Celo ' : 'Servicio ') + A.fmt(a.sFecha);
      return (a.cat && a.cat !== 'vaca' ? '<span class="catlbl">' + CATL[a.cat] + '</span>' + (sub ? ' · ' : '') : '') + (paraVenta(a) ? esc(nf(a.pr[0], 1) + ' lts · ' + nf(delDe(a)) + ' días en leche') + ' <span class="vta">VENTA</span>' : esc(sub) + (a.rech ? ' <span class="dsc">Descarte' + ': ' + esc(a.rechDet || a.rech) + '</span>' : ''));
    }
    function rowBajaHTML(a) {
      return '<button class="row baja" data-rp="' + esc(a.key) + '">' + tagSVG(a.rp, 54, true) +
        '<span class="rt"><span class="chip ' + a.bTipo + '">' + BAJA[a.bTipo] + '</span></span>' +
        '<span class="sub">' + (a.cat ? '<span class="catlbl">' + CATL[a.cat] + '</span> · ' : '') + esc(bajaTxt(a)) + (a.bCausa ? ' · ' + esc(a.bCausa) : '') + '</span></button>';
    }
    // repetidora: vaca con 4 servicios o más en la lactancia actual que todavía no está preñada
    function repetidora(a) { return !!a && (a.cat === 'vaca' || a.cat === 'seca') && a.estado !== 'prenada' && (a.sN || 0) >= 4; }
    var SELLO_REP = '<span class="sellorep" title="4 servicios o más sin preñar">Repetidora</span>';
    function rowHTML(a, o) {
      if (a.bTipo) return rowBajaHTML(a);
      o = o || {};
      var qd = String(state.q || '').replace(/\s+/g, '');
      if (o.sub == null && /^\d{5,8}$/.test(qd) && a.idElec && a.idElec.slice(-8).indexOf(qd) === 0) o.sub = '<b>ID …' + esc(a.idElec.slice(-8)) + '</b>';
      return '<button class="row" data-rp="' + esc(a.rp) + '">' + tagSVG(a.rp, 54, false, tagCls(a)) +
        '<span class="rt' + (repetidora(a) ? ' conrep' : '') + '">' + (repetidora(a) ? SELLO_REP : '') + (o.right != null ? o.right : chip(a)) + '</span>' +
        '<span class="sub">' + (o.sub != null ? (a.cat && a.cat !== 'vaca' ? '<span class="catlbl">' + CATL[a.cat] + '</span> · ' : '') + o.sub : subDefault(a)) + '</span></button>';
    }
    function emptyHTML() {
      return '<section class="empty"><div class="emptytag">' + tagSVG('0000', 64) + '</div><h2>Cargá el respaldo</h2>' +
        '<p>Elegí el respaldo de SysCaw (.rar)' + (esVet() ? ', el respaldo de FOSAPP (.zip)' : '') + '. Se lee en este teléfono y no se sube a ningún servidor.</p>' +
        (state.error ? '<p class="error" role="alert">' + esc(state.error) + '</p>' : '') +
        '<button class="btn primary big" data-a="load">Elegir archivo</button>' + (!esVet() && !ACT.length ? '<p style="margin:18px 0 8px"><b>¿Todavía no activaste?</b> Escribí tu código:</p>' + codigoHTML() : '') + '</section>';
    }
    // Para venta: descarte programado + más de 300 días en leche + menos de 15 litros en el último control
    var VTA_DEL = 300, VTA_LTS = 15;
    function delDe(a) { return a.pFecha && (a.cat === 'vaca' || !a.cat) ? (DB.fuente === 'syscaw' ? A.diffDays(today(), a.pFecha) : a.dLac) : null; }
    // criterio de venta: lo define cada productor (se guarda por tambo); lo que quede vacío no se toma
    function vtaCfg() { var c = null; try { c = JSON.parse(getP('vta')); } catch (e) {} return c || { desc: true, vacia: false, del: VTA_DEL, lts: VTA_LTS }; }
    function vtaTxt(c) {
      c = c || vtaCfg();
      var t = [c.desc ? 'descarte programado' : null, c.vacia ? 'vacías' : null, c.del ? 'más de ' + c.del + ' días en leche' : null, c.lts ? 'menos de ' + c.lts + ' litros' : null].filter(Boolean);
      return t.length ? t.join(' · ') : 'sin criterio';
    }
    function paraVenta(a) {
      if (a.cat && a.cat !== 'vaca') return false;
      var c = vtaCfg(); if (!c.desc && !c.vacia && !c.del && !c.lts) return false;
      if (c.desc && !a.rech) return false;
      if (c.vacia && a.estado === 'prenada') return false;
      var d = delDe(a), l = a.pr && a.pr[0];
      if (c.del && !(d != null && d > c.del)) return false;
      if (c.lts && !(typeof l === 'number' && l < c.lts)) return false;
      return true;
    }
    function vtaSheet() {
      state.vtaDraft = vtaCfg();
      var c = state.vtaDraft, chk = function (k, t) { return '<button class="fchip" data-vk="' + k + '" aria-pressed="' + !!c[k] + '">' + t + '</button>'; };
      var num = function (k, a1, b1) { return '<label class="xnum">' + a1 + ' <input type="number" inputmode="numeric" min="1" max="999" data-vn="' + k + '" value="' + (c[k] || '') + '" placeholder="–"> ' + b1 + '</label>'; };
      $('#sheetXTitle').textContent = 'Criterio para venta';
      $('#xopts').innerHTML = '<p class="cap" style="margin:0 0 6px">Vacas en ordeñe que cumplen todo lo marcado. Lo que quede vacío no se toma.</p>' +
        num('del', 'Más de', 'días en leche') + num('lts', 'Menos de', 'litros en el último control') +
        '<div class="filters" style="margin-top:8px">' + chk('desc', 'Solo descarte programado') + chk('vacia', 'Solo vacías (no preñadas)') + '</div>' +
        '<p class="xcount" id="vtaN"></p>';
      $('#xbtns').innerHTML = '<button class="btn primary big" data-a="vtaok">Guardar criterio</button><button class="btn" data-a="xcancel">Cancelar</button>';
      vtaCuenta(); $('#sheetX').hidden = false;
    }
    function vtaCuenta() {
      var g = getP('vta'); setP('vta', JSON.stringify(state.vtaDraft));
      var n = DB.animales.filter(paraVenta).length;
      if (g == null) { try { localStorage.removeItem('libreta:vta:' + TAMBOS.activo); } catch (e) {} } else setP('vta', g);
      $('#vtaN').innerHTML = '<b>' + n + '</b> ' + (n === 1 ? 'vaca' : 'vacas') + ' para venta con este criterio';
    }
    function matchFiltro(a, f) { if (f === 'ptvac') { var PD = panelOK() ? panelDatos() : null; return !!(PD && PD.pr && PD.pr.vac[a.rp]); } if (f === 'itop' || f === 'ipeor') { var V = idxDe(a); return !!V && V.tier === (f === 'itop' ? 'top' : 'peor'); } return f === 'todas' || (f === 'descarte' ? !!a.rech : f === 'venta' ? paraVenta(a) : f === 'pcelo' ? celoDe(a) : a.estado === f); }
    function numRp(a, b) { return a.rp.localeCompare(b.rp, 'es', { numeric: true }); }
    /* ----- categorías (vacas, vaquillonas, terneras) ----- */
    var CATL = { vaca: 'Vaca', seca: 'Vaca seca', vaquillona: 'Vaquillona', ternera: 'Ternera' };
    var GL = { todas: 'Todas', vaca: 'En ordeñe', seca: 'Secas', vaquillona: 'Vaquillonas', ternera: 'Terneras' };
    function grupo(a) { return a.cat || 'vaca'; }
    function grupos() { var g = {}; DB.animales.forEach(function (a) { g[grupo(a)] = (g[grupo(a)] || 0) + 1; }); return g; }
    // teclado del buscador: numérico si todas las caravanas del tambo son solo números; si alguna tiene letras (p. ej. TZ0079), el de letras. El botón ABC/123 lo cambia a mano.
    function caravanasConLetras() {
      if (DB._kbF === DB.animales) return DB._kbL;
      DB._kbF = DB.animales; DB._kbL = DB.animales.some(function (a) { return /[^0-9\s.\-\/]/.test(String(a.rp || '')); });
      return DB._kbL;
    }
    function tecladoNum() { return state.kbForzado ? state.kbForzado === 'num' : !caravanasConLetras(); }
    function tecladoAttr() { return tecladoNum() ? 'inputmode="numeric" pattern="[0-9]*"' : 'inputmode="text"'; }
    function cambiarTeclado() {
      state.kbForzado = tecladoNum() ? 'txt' : 'num';
      var q = $('#q'), b = $('#kbtog'); if (!q) return;
      if (tecladoNum()) { q.setAttribute('inputmode', 'numeric'); q.setAttribute('pattern', '[0-9]*'); } else { q.setAttribute('inputmode', 'text'); q.removeAttribute('pattern'); }
      if (b) b.textContent = tecladoNum() ? 'ABC' : '123';
      q.blur(); setTimeout(function () { q.focus(); }, 30); // el teclado se cambia al volver a enfocar
    }
    function lista() {
      var g = grupos(), orden = ['vaca', 'seca', 'vaquillona', 'ternera'].filter(function (k) { return g[k]; });
      if (state.cat === 'todas') return DB.animales;
      if (orden.indexOf(state.cat) < 0) state.cat = orden[0] || 'vaca';
      return DB.animales.filter(function (a) { return grupo(a) === state.cat; });
    }
    function catsHTML() {
      var g = grupos(), orden = ['vaca', 'seca', 'vaquillona', 'ternera'].filter(function (k) { return g[k]; });
      if (orden.length < 2) return '';
      // en Rodeo se agrega "Todas" (partos proyectados de vacas y vaquillonas juntos)
      var conTodas = true;
      return '<div class="cats' + (orden.length === 4 || conTodas ? ' n4' : '') + '" role="group" aria-label="Categoría">' +
        (conTodas ? '<button class="todas" data-cat="todas" aria-pressed="' + (state.cat === 'todas') + '">Todas <b>' + DB.animales.length + '</b></button>' : '') +
        orden.map(function (k) {
          return '<button data-cat="' + k + '" aria-pressed="' + (state.cat === k) + '">' + GL[k] + ' <b>' + g[k] + '</b></button>';
        }).join('') + '</div>';
    }
    function nombreGrupo(n) { if (state.cat === 'todas') return n === 1 ? 'animal' : 'animales'; return state.cat === 'vaquillona' ? (n === 1 ? 'vaquillona' : 'vaquillonas') : state.cat === 'ternera' ? (n === 1 ? 'ternera' : 'terneras') : state.cat === 'seca' ? (n === 1 ? 'vaca seca' : 'vacas secas') : (n === 1 ? 'vaca en ordeñe' : 'vacas en ordeñe'); }
    function ordenar(list, f) {
      var h = today();
      var key = function (a) {
        if (f === 'prenada') { var d = A.derive(a, h); return d.partoProb || '9999'; }
        if (f === 'servida') return a.sFecha || '9999';
        if (f === 'venta') return ('00000' + Math.round((a.pr[0] || 0) * 10)).slice(-5);
        if (f === 'itop' || f === 'ipeor') { var V = idxDe(a); return ('00000' + (f === 'itop' ? V.puesto : 99999 - V.puesto)).slice(-5); }
        if (f === 'descarte') return paraVenta(a) ? '0' + ('00000' + Math.round((a.pr[0] || 0) * 10)).slice(-5) : '1';
        if (f === 'ptvac') return a.pFecha || '9999'; // parto más antiguo = más días de parida
        if (f === 'vacia' || f === 'ciclando' || f === 'apta' || f === 'otro') return a.tFecha || '9999';
        return '';
      };
      return list.slice().sort(function (x, y) { var kx = key(x), ky = key(y); return kx < ky ? -1 : kx > ky ? 1 : numRp(x, y); });
    }

    /* ----- pestaña Buscar ----- */
    function buscarHTML() {
      var L = lista(), c = A.conteo(L), nDesc = L.filter(function (a) { return a.rech; }).length;
      var fl = [['todas', 'Todas', L.length]];
      ORDEN.forEach(function (k) { if (c[k]) fl.push([k, k === 'prenada' ? 'Preñadas' : k === 'servida' ? 'Servidas' : k === 'vacia' ? 'Vacías' : (k === 'sin' && state.cat === 'vaquillona') ? 'Sin servicio' : (k === 'sin' && state.cat === 'ternera') ? 'Sin servicio' : LABEL[k], c[k]]); });
      var nCelo = L.filter(celoDe).length;
      if (nCelo) fl.push(['pcelo', 'Preñada + celo', nCelo]);
      if (nDesc) fl.push(['descarte', 'Descarte', nDesc]);
      var nVta = esOperario() ? 0 : L.filter(paraVenta).length;
      if (nVta) fl.push(['venta', 'Para venta', nVta]);
      if (panelOK() && (state.cat === 'todas' || state.cat === 'vaca' || state.cat === 'seca')) { var PDv = panelDatos(); if (PDv.pr && PDv.pr.PP) fl.push(['ptvac', 'Por preñar', L.filter(function (a) { return PDv.pr.vac[a.rp]; }).length]); }
      if (IDX() && !esOperario()) {
        var nTop = L.filter(function (a) { var V = idxDe(a); return V && V.tier === 'top'; }).length, nPeor = L.filter(function (a) { var V = idxDe(a); return V && V.tier === 'peor'; }).length;
        if (nTop) fl.push(['itop', 'Top 10%', nTop]);
        if (nPeor) fl.push(['ipeor', 'Peores 10%', nPeor]);
      }
      return '<div class="searchbox"><label class="sr" for="q">Caravana, nombre o ID electrónico (últimos 8 números)</label>' +
        '<svg class="mag" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M15.5 15.5L21 21" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>' +
        '<input id="q" type="search" enterkeyhint="search" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Caravana, nombre o ID" style="padding-right:72px" ' + tecladoAttr() + ' value="' + esc(state.q) + '">' +
        '<button type="button" class="kbtog" id="kbtog" aria-label="Cambiar teclado" style="position:absolute;right:12px;top:50%;transform:translateY(-62%);min-width:52px;height:38px;padding:0 10px;border:0;border-radius:10px;background:var(--bg);color:var(--muted);font:700 14px var(--sans);letter-spacing:.04em;margin:0">' + (tecladoNum() ? 'ABC' : '123') + '</button></div>' + catsHTML() +
        '<div class="filters" role="group" aria-label="Filtrar por estado">' + fl.map(function (f) {
          return '<button class="fchip ' + f[0] + '" data-f="' + f[0] + '" aria-pressed="' + (state.filtro === f[0]) + '">' + f[1] + ' <b>' + f[2] + '</b></button>';
        }).join('') + '</div><div id="results"></div>';
    }
    function updateResults() {
      var box = $('#results'); if (!box) return;
      var q = state.q.trim(), f = state.filtro, html = '', list;
      if (q) {
        // busca dentro de la categoría elegida; si no está, avisa en qué otra categoría aparece
        list = A.search(lista(), q).filter(function (a) { return f === 'todas' || matchFiltro(a, f); });
        if (list.length) {
          html = '<h2 class="h">' + list.length + (list.length === 1 ? ' resultado' : ' resultados') + (state.cat === 'todas' ? '' : ' en ' + GL[state.cat].toLowerCase()) + '</h2>' + list.slice(0, 40).map(function (a) { return rowHTML(a); }).join('');
          if (list.length > 40) html += '<p class="hint">Mostrando 40. Escribí más para acotar.</p>';
        } else {
          var otros = A.search(DB.animales, q).filter(function (a) { return grupo(a) !== state.cat; });
          html = '<p class="hint">No hay ' + nombreGrupo(2) + ' con "' + esc(q) + '"' + (f !== 'todas' ? ' en este filtro' : '') + '.' + (otros.length ? '' : ' Probá con otra caravana o con parte del nombre.') + '</p>';
          if (otros.length) html += '<h2 class="h">En otras categorías</h2>' + otros.slice(0, 20).map(function (a) { return rowHTML(a); }).join('');
        }
        // muertas y vendidas: solo aparecen si se busca la caravana
        var bj = A.search(DB.bajas || [], q).filter(function (a) { return a.rp === q || a.rp.indexOf(q) === 0 || q.length >= 3; });
        if (bj.length) html += '<h2 class="h">Dadas de baja (muertas o vendidas)</h2>' + bj.slice(0, 15).map(rowBajaHTML).join('');
        if (bj.length > 15) html += '<p class="hint">Hay ' + (bj.length - 15) + ' bajas más con ese número. Escribí la caravana completa.</p>';
      } else {
        list = f === 'todas' ? lista().slice().sort(numRp) : ordenar(lista().filter(function (a) { return matchFiltro(a, f); }), f);
        var tit = f === 'ptvac' ? 'por preñar (más días de paridas primero)' : f === 'prenada' ? 'por fecha de parto' : f === 'servida' ? 'servicio más antiguo primero' : f === 'descarte' ? 'descarte programado' : f === 'venta' ? 'para venta, menos litros primero' : f === 'pcelo' ? 'preñadas con celo registrado' : '';
        // por preñar: el orden es por días de parida, así que se muestran en cada fila
        var refP = DB.fecha || today(), subP = function (a) { return a.pFecha ? '<b>' + A.diffDays(refP, a.pFecha) + ' días de parida</b> · ' + subDefault(a) : subDefault(a); };
        html = '<h2 class="h">' + list.length + ' ' + (f === 'ptvac' ? (list.length === 1 ? 'vaca' : 'vacas') : nombreGrupo(list.length)) + (tit ? ', ' + tit : '') + '</h2>' + list.slice(0, state.n).map(function (a) { return f === 'ptvac' ? rowHTML(a, { sub: subP(a) }) : rowHTML(a); }).join('');
        if (list.length > state.n) html += '<button class="btn more" data-a="mas">Mostrar más (' + (list.length - state.n) + ' restantes)</button>';
      }
      box.innerHTML = html;
      // el filtro elegido siempre a la vista (p. ej. "Por preñar" al venir del panel queda al final de la fila de filtros)
      var fs = document.querySelector('.filters'), ch = fs && fs.querySelector('[aria-pressed="true"]');
      if (ch) { var rf = fs.getBoundingClientRect(), rc = ch.getBoundingClientRect(); if (rc.left < rf.left || rc.right > rf.right) fs.scrollLeft += rc.left - rf.left - (rf.width - rc.width) / 2; }
    }

    /* ----- pestaña Tareas ----- */
    var SECS = [45, 50, 55, 60, 65, 70, 75, 80, 85, 90]; // perilla de 45 a 90 de a 5; por defecto 60
    var VENT = [[7, '7 días'], [30, '30 días'], [90, '90 días'], [183, '6 meses'], [365, '12 meses']];
    // seca o vaquillona preñada en los últimos 30 días antes del parto probable (como en Rodeo por mes)
    function enPreparto(a) {
      if (a.estado !== 'prenada' || (a.cat !== 'seca' && a.cat !== 'vaquillona')) return false;
      var hoy = today(), pp = A.derive(a, hoy).partoProb || a.partoProb; if (!pp) return false;
      var d = A.diffDays(pp, hoy); return d >= 0 && d <= A.PREPARTO;
    }
    // preñada con el parto probable vencido hace más de 30 días (solo modo veterinario): dato a revisar con el productor
    var ATRASO_DIAS = 30;
    function partoAtrasado(a) {
      if (a.estado !== 'prenada' || (a.cat !== 'vaca' && a.cat !== 'seca')) return null;
      var hoy = today(), pp = A.derive(a, hoy).partoProb || a.partoProb; if (!pp) return null;
      var d = A.diffDays(hoy, pp); return d > ATRASO_DIAS ? { pp: pp, d: d } : null;
    }
    function secTareas(key, titulo, nota, items, mapRow, vacio, cnt) {
      var abierta = !!state.abiertas[key], lim = abierta ? items.length : 12;
      // cada lista arranca plegada: título y cantidad; se despliega tocando el título
      var desp = !!(state.desp && state.desp[key]);
      var ds = descDe(key);
      var h = '<section class="sec' + (desp ? ' open' : '') + '"><button class="sechead" data-desp="' + key + '" aria-expanded="' + desp + '"><span class="pttl"><h2>' + titulo + (key === 'atrasados' ? ' ' + VTAG : '') + '</h2>' + (ds ? '<small class="pdesc">' + esc(ds) + '</small>' : '') + '</span><span class="count">' + (cnt != null ? cnt : items.length) + '</span>' +
        '<svg class="chev" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>';
      if (!desp) return h + '</section>';
      h += (nota ? (nota.charAt(0) === '<' ? nota : '<p class="secnote">' + nota + '</p>') : '');
      if (!items.length) { if (vacio) h += '<p class="hint">' + vacio + '</p>'; }
      else {
        h += items.slice(0, lim).map(mapRow).join('');
        if (items.length > 12) h += '<button class="btn more" data-a="ver" data-k="' + key + '">' + (abierta ? 'Ver menos' : 'Ver las ' + items.length) + '</button>';
      }
      return h + '</section>';
    }
    /* ----- Inseminadores: liquidación por número de servicio de las preñeces confirmadas en los tactos del período ----- */
    var INS_B = [['1', '1er servicio'], ['2', '2º servicio'], ['3', '3er servicio'], ['4', '4º o más'], ['T', 'Toro']];
    function insPrecios() { var p = null; try { p = JSON.parse(getP('insprec')); } catch (e) {} return p || { '1': null, '2': null, '3': null, '4': null, 'T': 0 }; }
    function insTactosSesiones() {
      var c = {}; Object.keys(DB.hist || {}).forEach(function (k) { (DB.hist[k].ta || []).forEach(function (t) { c[t[0]] = (c[t[0]] || 0) + 1; }); });
      return Object.keys(c).filter(function (d) { return c[d] >= 3; }).sort();
    }
    function insFechas() {
      if (!state.insD1) state.insD1 = getP('insd1');
      if (!state.insD0) state.insD0 = getP('insd0');
      if (!state.insD1 || !state.insD0) {
        var S = insTactosSesiones(), last = S.length ? S[S.length - 1] : (DB.fecha || today());
        state.insD1 = state.insD1 || last; state.insD0 = state.insD0 || A.addDays(state.insD1, -30);
      }
      return [state.insD0, state.insD1];
    }
    // cada preñez se paga una sola vez: en el primer tacto positivo posterior al servicio que la originó
    function insCalc(d0, d1) {
      var R = { items: [], tactos: {} }, L = [];
      DB.animales.forEach(function (a) { if (DB.hist[a.rp]) L.push({ rp: a.rp, a: a, h: DB.hist[a.rp] }); });
      (DB.bajas || []).forEach(function (b) { if (DB.hist[b.key]) L.push({ rp: b.rp, a: b, h: DB.hist[b.key], baja: true }); });
      L.forEach(function (x) {
        var h = x.h, ta = h.ta || [], ev = h.ev || [], pa = h.pa || [];
        ta.forEach(function (t) {
          if (t[0] < d0 || t[0] > d1 || !esPren(t[1])) return;
          var lpf = '0000'; pa.forEach(function (p) { if (p[0] < t[0]) lpf = p[0]; });
          var sv = ev.filter(function (e) { return e[1] === 'S' && e[0] > lpf && e[0] < t[0]; });
          var ok = sv.filter(function (e) { return A.diffDays(t[0], e[0]) >= 25; }), conc = ok.length ? ok[ok.length - 1] : null;
          var desde = conc ? conc[0] : lpf;
          if (ta.some(function (u) { return u[0] > desde && u[0] < t[0] && esPren(u[1]); })) return; // reconfirmación: ya se pagó
          var toro = !conc || /^(toro|monta|natural)\b/i.test(String(conc[2] || '').trim());
          var n = conc ? sv.indexOf(conc) + 1 : null;
          R.items.push({ rp: x.rp, a: x.a, baja: !!x.baja, t: t[0], s: conc ? conc[0] : null, n: n, toro: conc ? conc[2] || '' : '', ins: toro ? null : (String(conc[3] || '').trim() || 'Sin dato de inseminador'), b: toro ? 'T' : n >= 4 ? '4' : String(n) });
          R.tactos[t[0]] = (R.tactos[t[0]] || 0) + 1;
        });
      });
      R.items.sort(function (p, q) { return p.t < q.t ? -1 : p.t > q.t ? 1 : p.rp.localeCompare(q.rp, 'es', { numeric: true }); });
      return R;
    }
    function insResumen(items, P) {
      var r = { c: {}, m: {}, n: 0, tot: 0 };
      INS_B.forEach(function (b) { r.c[b[0]] = 0; r.m[b[0]] = 0; });
      items.forEach(function (it) { r.c[it.b]++; r.n++; });
      INS_B.forEach(function (b) { r.m[b[0]] = r.c[b[0]] * (+P[b[0]] || 0); r.tot += r.m[b[0]]; });
      return r;
    }
    function insLista() { return Object.keys((state.insR || { items: [] }).items.reduce(function (o, it) { if (it.ins) o[it.ins] = 1; return o; }, {})).sort(); }
    function insSel() { var s = state.insSel || ''; return s && insLista().indexOf(s) < 0 ? '' : s; }
    function insItemsSel() { var s = insSel(), R = state.insR || { items: [] }; return s ? R.items.filter(function (it) { return it.ins === s; }) : R.items; }
    function pesos(n) { return '$ ' + Math.round(n || 0).toLocaleString('es-UY'); }
    function insCSS() { if (document.getElementById('insCss')) return; var st = document.createElement('style'); st.id = 'insCss'; st.textContent = '.inscard{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:12px 14px;margin:0 0 12px}.inscard h4{margin:0 0 8px;font-size:12.5px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);font-weight:700}.insper{display:grid;grid-template-columns:1fr 1fr;gap:10px}.insper label{display:flex;flex-direction:column;gap:4px;font-size:13px;font-weight:600;color:var(--muted);min-width:0}.insper input{width:100%;box-sizing:border-box;min-height:46px;font:inherit;font-size:16px;font-weight:700;color:var(--ink);padding:6px 10px;border:1.5px solid var(--line);border-radius:10px;background:var(--bg);-webkit-appearance:none;appearance:none}.inspr{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:6px 0;border-top:1px solid var(--line)}.inspr:first-of-type{border-top:0}.inspr span{font-size:15.5px;font-weight:600;color:var(--ink)}.inspr .pin{display:flex;align-items:center;gap:6px;color:var(--muted);font-weight:700}.inspr input{width:110px;box-sizing:border-box;min-height:44px;font:inherit;font-size:17px;font-weight:700;text-align:right;color:var(--ink);padding:6px 10px;border:1.5px solid var(--line);border-radius:10px;background:var(--bg);-webkit-appearance:none;appearance:none}.insper input:focus,.inspr input:focus{border-color:var(--gold);outline:none}.inscalc{width:100%;margin:0 0 14px}.instot{display:flex;align-items:baseline;justify-content:space-between;gap:10px;background:var(--navy);color:#fff;border-radius:14px;padding:14px 16px;margin:10px 0 4px}.instot small{display:block;font-size:12.5px;letter-spacing:.06em;text-transform:uppercase;color:var(--gold);font-weight:700}.instot b{font-size:28px;font-variant-numeric:tabular-nums}.instot span{font-size:15px;opacity:.9;text-align:right}.instbl{margin:6px 0 12px}.instbl tr.tot td{font-size:16px}.insdet tr[data-rp]{cursor:pointer}.insbtns{display:grid;grid-template-columns:1fr;gap:8px;margin:4px 0 12px}.insses{margin:6px 0 10px;font-size:13.5px;color:var(--muted)}.inscor{margin:12px 0 10px;font-size:15px;font-weight:700;color:var(--ink);line-height:1.4}.inscor small{font-weight:600;color:var(--muted)}.insfb{display:flex;flex-direction:column;align-items:flex-start;gap:2px;min-height:56px;padding:8px 12px;border:1.5px solid var(--line);border-radius:10px;background:var(--bg);color:var(--ink);font:inherit;cursor:pointer;text-align:left}.insfb small{font-size:12.5px;font-weight:600;color:var(--muted)}.insfb b{font-size:17px;font-variant-numeric:tabular-nums}.insfb.on{border-color:var(--gold);box-shadow:0 0 0 2px var(--gold) inset}.inscal{margin-top:12px}.ichead{display:flex;align-items:center;justify-content:space-between;margin-bottom:6px}.ichead b{font-size:16px;text-transform:capitalize}.ichead button{width:44px;height:40px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--ink);font-size:22px;cursor:pointer}.icgrid{display:grid;grid-template-columns:repeat(7,1fr);gap:4px}.icw{text-align:center;font-size:12px;font-weight:700;color:var(--muted);padding:2px 0}.icd{position:relative;height:44px;border:0;border-radius:10px;background:transparent;color:var(--ink);font:inherit;font-size:15px;font-weight:600;cursor:pointer;display:flex;flex-direction:column;align-items:center;justify-content:center;line-height:1.05;font-variant-numeric:tabular-nums}.icd small{font-size:10px;font-weight:700;opacity:.85}.icd.icin{background:color-mix(in srgb,var(--gold) 14%,transparent)}.icd.ict{background:var(--gold);color:#14233F;font-weight:800}.icd.icend{box-shadow:0 0 0 2.5px var(--navy) inset}.icd.icsel{background:var(--navy);color:#fff}.icd.ict.icsel{box-shadow:0 0 0 3px var(--gold) inset}.icley{display:flex;align-items:center;gap:6px;margin:8px 0 0;font-size:12.5px;color:var(--muted)}.icdot{width:12px;height:12px;border-radius:4px;background:var(--gold);display:inline-block}@media (prefers-color-scheme:dark){.insper input,.inspr input{color-scheme:dark}.instot{border:1px solid var(--gold)}.icd.icend{box-shadow:0 0 0 2.5px var(--ink) inset}.icd.icsel{background:var(--ink);color:var(--bg)}}'; document.head.appendChild(st); }
    // calendario propio: marca los días con tacto (con cuántos animales se tactaron) para elegir el período
    function insTactosDias() { var c = {}; Object.keys(DB.hist || {}).forEach(function (k) { (DB.hist[k].ta || []).forEach(function (t) { c[t[0]] = (c[t[0]] || 0) + 1; }); }); return c; }
    function insCalHTML(F) {
      var k = state.insCal; if (!k) return '';
      var sel = k === 'd0' ? F[0] : F[1], m = state.insCalM || sel.slice(0, 7), y = +m.slice(0, 4), mo = +m.slice(5, 7);
      var C = insTactosDias(), MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'setiembre', 'octubre', 'noviembre', 'diciembre'];
      var first = new Date(y, mo - 1, 1, 12), off = (first.getDay() + 6) % 7, dim = new Date(y, mo, 0).getDate();
      var h = '<div class="inscal"><div class="ichead"><button data-icm="-1" aria-label="Mes anterior">‹</button><b>' + MES[mo - 1] + ' ' + y + '</b><button data-icm="1" aria-label="Mes siguiente">›</button></div>' +
        '<div class="icgrid">' + ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(function (d) { return '<span class="icw">' + d + '</span>'; }).join('');
      for (var i = 0; i < off; i++) h += '<span></span>';
      for (var d = 1; d <= dim; d++) {
        var f = y + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0'), n = C[f] || 0;
        var cls = (n ? ' ict' : '') + (f === sel ? ' icsel' : '') + (f > F[0] && f < F[1] ? ' icin' : '') + (f === F[0] || f === F[1] ? ' icend' : '');
        h += '<button class="icd' + cls + '" data-icd="' + f + '"' + (n ? ' aria-label="' + d + ', tacto de ' + n + ' animales"' : '') + '>' + d + (n ? '<small>' + n + '</small>' : '') + '</button>';
      }
      var meses = {}; Object.keys(C).forEach(function (f) { if (f.slice(0, 7) === m) meses[f] = C[f]; });
      return h + '</div><p class="icley"><span class="icdot"></span> Día con tacto (número: animales tactados)</p></div>';
    }
    function insHTML() {
      insCSS();
      var key = 'insem', desp = !!(state.desp && state.desp[key]);
      var h = '<section class="sec' + (desp ? ' open' : '') + '"><button class="sechead" data-desp="' + key + '" aria-expanded="' + desp + '"><span class="pttl"><h2>Inseminadores</h2><small class="pdesc">' + descDe(key) + '</small></span>' +
        '<svg class="chev" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>';
      if (!desp) return h + '</section>';
      if (!DB.hist) return h + '<p class="hint">Para liquidar a los inseminadores hace falta cargar el respaldo con el historial de servicios y tactos.</p></section>';
      var F = insFechas(), P = insPrecios();
      h += '<p class="secnote">Se paga cada preñez confirmada en los tactos del período, según el número de servicio en que quedó preñada. Cada preñez se paga una sola vez.</p>' +
        '<div class="inscard"><h4>Período de tactos</h4><div class="insper">' + [['d0', 'Desde', F[0]], ['d1', 'Hasta', F[1]]].map(function (q) { return '<button class="insfb' + (state.insCal === q[0] ? ' on' : '') + '" data-icf="' + q[0] + '" aria-expanded="' + (state.insCal === q[0]) + '"><small>' + q[1] + '</small><b>' + A.fmt(q[2]) + '</b></button>'; }).join('') + '</div>' + insCalHTML(F) + '</div>' +
        '<div class="inscard"><h4>Precio por preñez</h4>' + INS_B.map(function (b) {
          return '<label class="inspr"><span>' + b[1] + '</span><span class="pin">$<input type="number" inputmode="decimal" min="0" data-ip="' + b[0] + '" value="' + (P[b[0]] != null ? P[b[0]] : '') + '" placeholder="0"></span></label>';
        }).join('') + '</div>' +
        '<button class="btn primary big inscalc" data-a="inscalc">Calcular</button>';
      var R = state.insR;
      if (R && R.d0 === F[0] && R.d1 === F[1]) {
        var I = insLista(), s = insSel();
        if (I.length > 1) h += '<div class="filters" role="group" aria-label="Inseminador"><button class="fchip plain" data-insel="" aria-pressed="' + !s + '">Todos</button>' + I.map(function (k) { return '<button class="fchip plain" data-insel="' + esc(k) + '" aria-pressed="' + (s === k) + '">' + esc(k) + '</button>'; }).join('') + '</div>';
        var its = insItemsSel(), r = insResumen(its, P);
        if (its.length) { var ct = its.reduce(function (o, it) { o[it.t] = (o[it.t] || 0) + 1; return o; }, {}), tf = Object.keys(ct).sort();
          h += '<p class="inscor">' + (tf.length === 1 ? 'Corresponde al tacto del ' : 'Corresponde a los tactos del ') + tf.map(function (d) { return A.fmt(d) + ' <small>(' + ct[d] + ' preñ.)</small>'; }).join(tf.length === 2 ? ' y ' : ', ') + '</p>'; }
        else h += '<p class="inscor">No hay preñeces confirmadas por tacto en este período.</p>';
        h += '<div class="instot"><div><small>Total' + (s ? ' · ' + esc(s) : '') + '</small><b>' + pesos(r.tot) + '</b></div><span>' + r.n + (r.n === 1 ? ' preñez' : ' preñeces') + '</span></div>';
        h += '<table class="tbl instbl"><thead><tr><th>Servicio</th><th>Preñadas</th><th>$ c/u</th><th>$</th></tr></thead><tbody>' +
          INS_B.filter(function (b) { return b[0] !== 'T' || !s; }).map(function (b) { return '<tr><td>' + b[1] + '</td><td>' + r.c[b[0]] + '</td><td>' + (P[b[0]] != null && P[b[0]] !== '' ? nf(+P[b[0]]) : '–') + '</td><td>' + nf(r.m[b[0]]) + '</td></tr>'; }).join('') +
          '<tr class="sep tot"><td><b>Total' + (s ? ' ' + esc(s) : '') + '</b></td><td><b>' + r.n + '</b></td><td></td><td><b>' + pesos(r.tot) + '</b></td></tr></tbody></table>';
        if (!s && I.length > 1) {
          h += '<h3 class="vh3">Por inseminador</h3><table class="tbl instbl"><thead><tr><th>Inseminador</th><th>Preñadas</th><th>$</th></tr></thead><tbody>' +
            I.map(function (k) { var q = insResumen(R.items.filter(function (it) { return it.ins === k; }), P); return '<tr><td><b>' + esc(k) + '</b></td><td>' + q.n + '</td><td>' + nf(q.tot) + '</td></tr>'; }).join('') + '</tbody></table>';
        }
        if (INS_B.some(function (b) { return b[0] !== 'T' && (P[b[0]] == null || P[b[0]] === ''); })) h += '<p class="hint">Faltan precios: cargalos arriba y tocá Calcular.</p>';
        h += '<div class="insbtns"><button class="btn share" data-a="inswa"' + (r.n ? '' : ' disabled') + '>Enviar comprobante por WhatsApp</button><button class="btn share" data-a="instk"' + (r.n ? '' : ' disabled') + '>Ticket (imagen)</button></div>';
        var ab = !!state.insVer;
        h += '<button class="despbtn" data-a="insver" aria-expanded="' + ab + '"><span>Ver las ' + its.length + ' vacas</span><span class="chev">' + (ab ? 'ocultar' : 'ver') + '</span></button>';
        if (ab) h += '<table class="tbl instbl insdet"><thead><tr><th>Caravana</th><th>Serv.</th><th>Fecha serv.</th><th>Tacto</th></tr></thead><tbody>' + its.map(function (it) {
          return '<tr' + (it.baja ? '' : ' data-rp="' + esc(it.rp) + '"') + '><td><b>' + esc(it.rp) + '</b>' + (it.baja ? ' <small>baja</small>' : '') + (!s && it.ins ? '<br><small>' + esc(it.ins) + '</small>' : '') + '</td><td>' + (it.b === 'T' ? 'Toro' : it.n) + '</td><td>' + (it.s ? A.fmt(it.s).slice(0, 5) : '–') + (it.toro && it.b !== 'T' ? '<br><small>' + esc(it.toro) + '</small>' : '') + '</td><td>' + A.fmt(it.t).slice(0, 5) + '</td></tr>';
        }).join('') + '</tbody></table>';
      }
      return h + '</section>';
    }
    // fechas de los tactos que originan la liquidación (de lo seleccionado: todos o un inseminador)
    function insTactosDe(its) { return Object.keys(its.reduce(function (o, it) { o[it.t] = 1; return o; }, {})).sort(); }
    function insCorresp(its) { var f = insTactosDe(its).map(A.fmt); if (!f.length) return ''; return (f.length === 1 ? 'Corresponde al tacto del ' : 'Corresponde a los tactos del ') + (f.length === 1 ? f[0] : f.slice(0, -1).join(', ') + ' y ' + f[f.length - 1]); }
    function insTitulo() { var s = insSel(); return 'Liquidación inseminación' + (s ? ' — ' + s : ''); }
    function insComprobanteWA() {
      var R = state.insR; if (!R) return;
      var P = insPrecios(), s = insSel(), its = insItemsSel(), r = insResumen(its, P);
      var txt = '*' + insTitulo() + '*\n' + (PERFIL.nombre ? PERFIL.nombre + '\n' : '') + insCorresp(its) + '\n\n' +
        INS_B.filter(function (b) { return (b[0] !== 'T' || !s) && r.c[b[0]]; }).map(function (b) { return b[1] + ': ' + r.c[b[0]] + ' × ' + pesos(+P[b[0]] || 0) + ' = ' + pesos(r.m[b[0]]); }).join('\n') +
        '\n\n*Total: ' + r.n + (r.n === 1 ? ' preñez' : ' preñeces') + ' · ' + pesos(r.tot) + '*';
      if (!s) { var I = insLista(); if (I.length > 1) txt += '\n\n' + I.map(function (k) { var q = insResumen(R.items.filter(function (it) { return it.ins === k; }), P); return k + ': ' + q.n + ' · ' + pesos(q.tot); }).join('\n'); }
      txt += '\n\nEmitido ' + A.fmt(today()) + ' · Libreta de vacas';
      if (navigator.share) navigator.share({ text: txt }).catch(function () {});
      else window.open('https://wa.me/?text=' + encodeURIComponent(txt), '_blank');
    }
    // ticket: imagen tipo recibo (PNG) para compartir o guardar
    function insTicket() {
      var R = state.insR; if (!R) return;
      var P = insPrecios(), s = insSel(), its = insItemsSel(), r = insResumen(its, P), I = s ? [] : insLista();
      var filas = INS_B.filter(function (b) { return (b[0] !== 'T' || !s); });
      var W = 720, pad = 48, lh = 46, H = 2400;
      var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
      var g = cv.getContext('2d'), navy = '#1B2A4A', gold = '#B8963E', mut = '#5f6b7a';
      g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
      g.fillStyle = navy; g.fillRect(0, 0, W, 10);
      var y = 70, txt = function (t, x, al, font, col) { g.font = font; g.fillStyle = col || navy; g.textAlign = al; g.fillText(t, x, y); };
      var linea = function (dash) { g.strokeStyle = '#c9ced6'; g.lineWidth = 2; g.setLineDash(dash ? [8, 8] : []); g.beginPath(); g.moveTo(pad, y); g.lineTo(W - pad, y); g.stroke(); g.setLineDash([]); };
      txt('LIQUIDACIÓN INSEMINACIÓN', W / 2, 'center', 'bold 32px system-ui,sans-serif'); y += 42;
      if (PERFIL.nombre) { txt(PERFIL.nombre, W / 2, 'center', '600 26px system-ui,sans-serif', gold); y += 38; }
      if (s) { txt('Inseminador: ' + s, W / 2, 'center', 'bold 26px system-ui,sans-serif'); y += 38; }
      (function () {
        var f = insTactosDe(its).map(A.fmt), pre = f.length === 1 ? 'Corresponde al tacto del' : 'Corresponde a los tactos del';
        txt(pre, W / 2, 'center', '24px system-ui,sans-serif', mut); y += 34;
        var ls = [], cur = '', font = 'bold 26px system-ui,sans-serif'; g.font = font;
        f.forEach(function (d, i) { var pz = d + (i < f.length - 2 ? ',' : i === f.length - 2 ? ' y' : ''), t = cur ? cur + ' ' + pz : pz; if (g.measureText(t).width > W - 2 * pad && cur) { ls.push(cur); cur = pz; } else cur = t; });
        if (cur) ls.push(cur);
        ls.forEach(function (l, i) { txt(l, W / 2, 'center', font); y += i < ls.length - 1 ? 34 : 30; });
      })();
      linea(true); y += 44;
      txt('Servicio', pad, 'left', 'bold 22px system-ui,sans-serif', mut); txt('Cant.', 360, 'right', 'bold 22px system-ui,sans-serif', mut); txt('$ c/u', 500, 'right', 'bold 22px system-ui,sans-serif', mut); txt('$', W - pad, 'right', 'bold 22px system-ui,sans-serif', mut); y += lh;
      filas.forEach(function (b) {
        txt(b[1], pad, 'left', '26px system-ui,sans-serif'); txt(String(r.c[b[0]]), 360, 'right', '26px system-ui,sans-serif'); txt(nf(+P[b[0]] || 0), 500, 'right', '26px system-ui,sans-serif', mut); txt(nf(r.m[b[0]]), W - pad, 'right', '26px system-ui,sans-serif'); y += lh;
      });
      y -= 18; linea(false); y += 50;
      txt('TOTAL', pad, 'left', 'bold 32px system-ui,sans-serif'); txt(String(r.n), 360, 'right', 'bold 30px system-ui,sans-serif'); txt(pesos(r.tot), W - pad, 'right', 'bold 34px system-ui,sans-serif'); y += 30;
      if (I.length > 1) {
        linea(true); y += 44; txt('Por inseminador', pad, 'left', 'bold 22px system-ui,sans-serif', mut); y += lh;
        I.forEach(function (k) { var q = insResumen(R.items.filter(function (it) { return it.ins === k; }), P); txt(k, pad, 'left', '26px system-ui,sans-serif'); txt(String(q.n), 360, 'right', '26px system-ui,sans-serif'); txt(pesos(q.tot), W - pad, 'right', '26px system-ui,sans-serif'); y += lh; });
        y -= 16;
      }
      y += 30; linea(true); y += 40;
      txt('Emitido ' + A.fmt(today()), W / 2, 'center', '20px system-ui,sans-serif', mut); y += 30;
      txt('Libreta de vacas · Dr. Mauro Torterolo', W / 2, 'center', '20px system-ui,sans-serif', mut);
      // se recorta a lo dibujado (el alto depende de cuántas líneas lleva el encabezado y de cuántos inseminadores hay)
      var Hf = Math.ceil(y + 36), cf = document.createElement('canvas'); cf.width = W; cf.height = Hf;
      var gf = cf.getContext('2d'); gf.drawImage(cv, 0, 0); gf.fillStyle = gold; gf.fillRect(0, Hf - 10, W, 10); cv = cf;
      var nombre = ('Ticket inseminacion ' + (s ? s + ' ' : '') + (PERFIL.nombre || '') + ' ' + R.d1).replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').trim() + '.png';
      cv.toBlob(function (bl) {
        if (!bl) { toast('No se pudo armar el ticket.'); return; }
        var file = null; try { file = new File([bl], nombre, { type: 'image/png' }); } catch (e) {}
        var guardar = function () { var u = URL.createObjectURL(bl), el = document.createElement('a'); el.href = u; el.download = nombre; document.body.appendChild(el); el.click(); el.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 4000); toast('Ticket guardado en Descargas'); };
        if (file && navigator.canShare && navigator.canShare({ files: [file] })) navigator.share({ files: [file], title: nombre }).catch(function (e) { if (!e || e.name !== 'AbortError') guardar(); });
        else guardar();
      }, 'image/png');
    }
    /* ----- Listado de eventos (2/12/2026): servicios, celos, partos, secados, tactos, tratamientos y bajas entre dos fechas,
       con un resumen arriba y la lista de animales debajo (para todos los modos) ----- */
    var EV_T = [['serv', 'Servicios'], ['celo', 'Celos'], ['parto', 'Partos'], ['secado', 'Secados'], ['tacto', 'Tactos'], ['trat', 'Tratamientos'], ['baja', 'Bajas']];
    function evFechas() {
      var ref = DB.fecha || today();
      if (!state.evD1) state.evD1 = getP('evd1') || ref;
      if (!state.evD0) state.evD0 = getP('evd0') || A.addDays(state.evD1, -30);
      return [state.evD0, state.evD1];
    }
    function evNomToro(t) { var s = String(t || '').trim(); if (!s || s === '???..') return ''; var r = s.replace(/^\d+\s+/, ''); return r || s; }
    function evCalc(tipo, d0, d1) {
      var R = [], dentro = function (f) { return f && f >= d0 && f <= d1; };
      infLista().forEach(function (x) {
        var h = x.h, a = x.a, baja = !x.a.estado && !!x.a.bFecha && !!x.a.key, pa = (h.pa || []).filter(function (p) { return p[0]; });
        var ok = function (f) { return enSel(unidadEn(x, f)); };
        var pAntes = function (f) { var r = null; pa.forEach(function (p) { if (p[0] <= f) r = p; }); return r; };
        var base = function (f) { var p = pAntes(f); return { rp: a.rp, baja: baja, f: f, lac: p ? p[1] || null : null, vq: !p, dpp: p ? A.diffDays(f, p[0]) : null }; };
        if (tipo === 'serv' || tipo === 'celo') {
          var ev = h.ev || [];
          ev.forEach(function (e) {
            if (!dentro(e[0]) || !ok(e[0])) return;
            if (tipo === 'celo') { if (e[1] !== 'C' || ev.some(function (s) { return s[1] === 'S' && s[0] === e[0]; })) return; R.push(base(e[0])); return; }
            if (e[1] !== 'S') return;
            var p = pAntes(e[0]), lpf = p ? p[0] : '0000', n = ev.filter(function (s) { return s[1] === 'S' && s[0] > lpf && s[0] <= e[0]; }).length;
            var o = base(e[0]), tr = evNomToro(e[2]); o.n = n; o.toro = /^(toro|monta|natural)\b/i.test(tr) ? 'Toro' : tr; o.ins = String(e[3] || '').trim(); R.push(o);
          });
        } else if (tipo === 'parto') {
          pa.forEach(function (p, i) {
            if (!dentro(p[0]) || !ok(p[0])) return;
            var cr = String(p[2] || ''), o = { rp: a.rp, baja: baja, f: p[0], lac: p[1] || (i + 1), vq: (p[1] || (i + 1)) === 1 };
            o.ab = cr === 'A'; o.cr = o.ab ? [] : cr.split('/').filter(function (c) { return c === 'H' || c === 'M'; });
            o.hij = o.ab ? [] : criasDe(a.rp).filter(function (c) { return Math.abs(A.diffDays(c.fn, p[0])) <= 7; }).map(function (c) { return c.rp; }); o.toro = evNomToro(p[3]); o.iep = i > 0 ? A.diffDays(p[0], pa[i - 1][0]) : null; R.push(o);
          });
        } else if (tipo === 'secado') {
          var vistos = {}, sa = h.sa || [];
          var poner = function (f, p, sig) {
            if (!dentro(f) || vistos[f] || !ok(f)) return; vistos[f] = 1;
            var o = { rp: a.rp, baja: baja, f: f, lac: p ? p[1] || null : null, del: p ? A.diffDays(f, p[0]) : null };
            if (sig) o.dps = A.diffDays(sig[0], f); else if (a.partoProb && a.partoProb > f) o.dpsp = A.diffDays(a.partoProb, f);
            var t = sa.filter(function (e) { return e[1] === 'S' && Math.abs(A.diffDays(e[0], f)) <= 3; })[0]; o.dr = t ? String(t[3] || t[2] || '').trim() : '';
            R.push(o);
          };
          pa.forEach(function (p, i) { if (p[5]) poner(p[5], p, pa[i + 1] || null); });
          sa.forEach(function (e) { if (e[1] === 'S') poner(e[0], pAntes(e[0]), pa.filter(function (p) { return p[0] > e[0]; })[0] || null); });
        } else if (tipo === 'tacto') {
          (h.ta || []).forEach(function (t) {
            if (!dentro(t[0]) || !ok(t[0])) return;
            var o = base(t[0]), nm = codeName(t[1]); o.pren = esPren(t[1]); o.res = o.pren ? 'Preñada' : /^vac/i.test(nm) ? 'Vacía' : nm; o.dr = t[2] ? String(t[2]).trim() : ''; R.push(o);
          });
        } else if (tipo === 'trat') {
          (h.sa || []).forEach(function (e) {
            if (e[1] === 'S' || !dentro(e[0]) || !ok(e[0])) return;
            var o = base(e[0]); o.tp = e[1] === 'M' ? 'Mastitis' : e[1] === 'P' ? 'Patas' : (String(e[2] || '').trim() || 'Otros');
            o.det = e[1] === 'M' ? String(e[2] || '').trim() : ''; o.dr = String(e[3] || '').trim(); R.push(o);
          });
          (h.ta || []).forEach(function (t) { if (!t[2] || !dentro(t[0]) || !ok(t[0])) return; var o = base(t[0]); o.tp = 'En el tacto'; o.det = codeName(t[1]); o.dr = String(t[2]).trim(); R.push(o); });
        }
      });
      if (tipo === 'baja') (DB.bajasT || DB.bajas || []).forEach(function (b) {
        if (!dentro(b.bFecha)) return; var h = (DB.hist || {})[b.key];
        if (h && !enSel(unidadEn({ a: b, h: h }, b.bFecha))) return; if (!h && !enSel(b.u)) return;
        R.push({ rp: b.rp, baja: true, f: b.bFecha, tb: b.bTipo === 'muerte' ? 'Muerte' : b.bTipo === 'venta' ? 'Venta' : 'Baja', causa: b.bCausa || '', cat: b.cat });
      });
      R.sort(function (p, q) { return p.f < q.f ? -1 : p.f > q.f ? 1 : String(p.rp).localeCompare(String(q.rp), 'es', { numeric: true }); });
      return R;
    }
    // cuenta por una clave y devuelve [nombre, cantidad] de mayor a menor
    function evCuenta(L, fn) { var c = {}; L.forEach(function (o) { var k = fn(o); if (k) c[k] = (c[k] || 0) + 1; }); return Object.keys(c).map(function (k) { return [k, c[k]]; }).sort(function (p, q) { return q[1] - p[1] || p[0].localeCompare(q[0], 'es', { numeric: true }); }); }
    function evProm(L) { L = L.filter(function (v) { return v != null; }); return L.length ? Math.round(L.reduce(function (s, v) { return s + v; }, 0) / L.length) : null; }
    function evAnimales(L) { var c = {}; L.forEach(function (o) { c[o.rp] = 1; }); return Object.keys(c).length; }
    // resumen: números grandes arriba (k) y tablas de reparto (t: [título, filas, total])
    function evResumen(tipo, L) {
      var n = L.length, k = [], t = [], top = function (tt, F) { if (F.length === 1 && F[0][0] === 'Sin dato') return; if (F.length > 1 || (F.length === 1 && tt)) t.push([tt, F.slice(0, 12), n, F.length > 12 ? F.length - 12 : 0]); };
      if (tipo === 'serv') {
        var vq = L.filter(function (o) { return o.vq; }).length;
        k = [['Servicios', n], ['Vacas', n - vq], ['Vaquillonas', vq], ['Animales', evAnimales(L)]];
        top('Por toro', evCuenta(L, function (o) { return o.toro || 'Sin dato'; }));
        var I = evCuenta(L, function (o) { return o.toro === 'Toro' ? null : o.ins || 'Sin dato'; }); if (I.length > 1 || (I.length === 1 && I[0][0] !== 'Sin dato')) top('Por inseminador', I);
      } else if (tipo === 'celo') {
        var vq2 = L.filter(function (o) { return o.vq; }).length;
        k = [['Celos', n], ['Vacas', n - vq2], ['Vaquillonas', vq2], ['Animales', evAnimales(L)]];
      } else if (tipo === 'parto') {
        var ab = L.filter(function (o) { return o.ab; }).length, P = L.filter(function (o) { return !o.ab; }), vqp = P.filter(function (o) { return o.vq; }).length;
        var H = 0, M = 0, mel = 0; P.forEach(function (o) { o.cr.forEach(function (c) { if (c === 'H') H++; else M++; }); if (o.cr.length > 1) mel++; });
        k = [['Partos', P.length], ['Vacas', P.length - vqp], ['Vaquillonas', vqp], ['Hembras', H]];
        var f = [['Hembras', H], ['Machos', M]]; if (mel) f.push(['Partos mellizos', mel]); if (ab) f.push(['Abortos', ab]);
        if (H + M || ab) t.push(['Crías', f, null, 0]);
        var iep = evProm(P.map(function (o) { return o.iep; })); if (iep) t.push(['', [['Intervalo entre partos promedio', iep + ' días']], null, 0]);
      } else if (tipo === 'secado') {
        var dr = L.filter(function (o) { return o.dr; }).length, del = evProm(L.map(function (o) { return o.del; })), dps = evProm(L.map(function (o) { return o.dps != null ? o.dps : o.dpsp; }));
        k = [['Secados', n], ['Días de lactancia', del != null ? del : '–'], ['Días al parto', dps != null ? dps : '–'], ['Con tratamiento', dr]];
        var S = L.filter(function (o) { return o.dps != null || o.dpsp != null; });
        if (S.length) { var sd = function (o) { return o.dps != null ? o.dps : o.dpsp; }; t.push(['Días de seca (al parto)', [['Menos de 40', S.filter(function (o) { return sd(o) < 40; }).length], ['40 a 50', S.filter(function (o) { return sd(o) >= 40 && sd(o) < 50; }).length], ['50 a 60 (óptimo)', S.filter(function (o) { return sd(o) >= 50 && sd(o) <= 60; }).length], ['60 a 70', S.filter(function (o) { return sd(o) > 60 && sd(o) <= 70; }).length], ['Más de 70', S.filter(function (o) { return sd(o) > 70; }).length]], S.length, 0]); }
        if (dr) top('Tratamiento de secado', evCuenta(L, function (o) { return o.dr || null; }));
      } else if (tipo === 'tacto') {
        var pr = L.filter(function (o) { return o.pren; }).length, va = L.filter(function (o) { return o.res === 'Vacía'; }).length, vqt = L.filter(function (o) { return o.vq; }).length;
        k = [['Tactos', n], ['Preñadas', pr], ['Vacías', va], ['Vaquillonas', vqt]];
        top('Por resultado', evCuenta(L, function (o) { return o.res; }));
        var tr = evCuenta(L, function (o) { return o.dr || null; }); if (tr.length) top('Tratamientos en el tacto', tr);
        var fs = evCuenta(L, function (o) { return A.fmt(o.f); }); if (fs.length > 1) t.push(['Por día de tacto', fs.sort(function (p, q) { return p[0].split('/').reverse().join() < q[0].split('/').reverse().join() ? -1 : 1; }), n, 0]);
      } else if (tipo === 'trat') {
        var ma = L.filter(function (o) { return o.tp === 'Mastitis'; }).length;
        k = [['Tratamientos', n], ['Animales', evAnimales(L)], ['Mastitis', ma], ['Otros', n - ma]];
        top('Por motivo', evCuenta(L, function (o) { return o.tp; }));
        top('Por droga', evCuenta(L, function (o) { return o.dr || 'Sin dato'; }));
      } else if (tipo === 'baja') {
        var mu = L.filter(function (o) { return o.tb === 'Muerte'; }).length, ve = L.filter(function (o) { return o.tb === 'Venta'; }).length;
        k = [['Bajas', n], ['Ventas', ve], ['Muertes', mu], ['Recría', L.filter(function (o) { return o.cat === 'vaquillona' || o.cat === 'ternera'; }).length]];
        top('Por motivo', evCuenta(L, function (o) { return o.tb + (o.causa ? ': ' + o.causa : ''); }));
      }
      return { k: k, t: t };
    }
    // columnas de la lista (pantalla y Excel): [título, valor]
    function evCols(tipo, xls) {
      var lac = function (o) { return o.vq ? 'Vaq.' : o.lac ? o.lac + 'ª' : ''; };
      if (tipo === 'serv') return [['Nº', function (o) { return o.n; }], ['Toro', function (o) { return o.toro; }], ['Inseminador', function (o) { return o.ins; }], ['Lact.', lac]];
      if (tipo === 'celo') return [['Lact.', lac], ['Días parida', function (o) { return o.dpp; }]];
      if (tipo === 'parto') return [['Lact.', function (o) { return o.lac ? o.lac + 'ª' : ''; }], ['Cría', function (o) { if (o.ab) return 'Aborto'; if (xls || !(o.hij || []).length) return criaTxt(o.cr.join('/')); var mac = o.cr.filter(function (c) { return c === 'M'; }).length; return 'Hembra ' + o.hij.join(' y ') + (mac ? ' y ' + (mac === 1 ? 'Macho' : mac + ' machos') : ''); }]].concat(xls ? [['Caravana hembra', function (o) { return (o.hij || []).join(' y '); }]] : []).concat([['Toro', function (o) { return o.toro; }]]);
      if (tipo === 'secado') return [['Lact.', function (o) { return o.lac ? o.lac + 'ª' : ''; }], ['Días lact.', function (o) { return o.del; }], ['Días al parto', function (o) { return o.dps != null ? o.dps : o.dpsp != null ? o.dpsp + '*' : ''; }], ['Tratamiento', function (o) { return o.dr; }]];
      if (tipo === 'tacto') return [['Resultado', function (o) { return o.res; }], ['Tratamiento', function (o) { return o.dr; }], ['Lact.', lac]];
      if (tipo === 'trat') return [['Motivo', function (o) { return o.tp + (o.det ? ' · ' + o.det : ''); }], ['Droga', function (o) { return o.dr; }], ['Días parida', function (o) { return o.dpp; }]];
      return [['Tipo', function (o) { return o.tb; }], ['Motivo', function (o) { return o.causa; }]];
    }
    function evCSS() { if (document.getElementById('evCss')) return; var st = document.createElement('style'); st.id = 'evCss'; st.textContent =
      '.evtipos{flex-wrap:wrap}.evrap{display:flex;gap:6px;flex-wrap:wrap;margin:10px 0 0}.evrap .fchip{min-height:36px;padding:5px 12px;font-size:13.5px}' +
      '.evk{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;background:var(--navy);color:#fff;border-radius:14px;padding:12px 8px;margin:6px 0 10px;text-align:center}' +
      '.evk b{display:block;font-size:24px;line-height:1.1;font-variant-numeric:tabular-nums}.evk small{display:block;font-size:11.5px;letter-spacing:.03em;color:var(--gold);font-weight:700;margin-top:3px}' +
      '.evk div:first-child b{font-size:28px}.evtb{margin:4px 0 12px}.evtb td:first-child,.evtb th:first-child{text-align:left}.evtb td small{color:var(--muted);font-weight:600}' +
      '.evbar{display:inline-block;height:6px;border-radius:3px;background:var(--gold);vertical-align:middle;margin-right:6px;opacity:.85}' +
      '.evdet td{text-align:left;font-size:14px;padding:8px 4px}.evdet th{text-align:left;font-size:12.5px;color:var(--muted)}.evdet td:first-child b{font-size:15px}.evdet tr[data-rp]{cursor:pointer}.evdet td small{color:var(--muted)}' +
      '.evvac{margin:10px 0 4px;color:var(--muted);font-size:14.5px}' +
      '.evseg{display:grid;grid-template-columns:repeat(4,1fr);margin-top:10px;border:1px solid var(--line);border-radius:12px;overflow:hidden}.evseg button{min-height:40px;border:0;border-left:1px solid var(--line);background:var(--card);color:var(--ink);font:inherit;font-size:13.5px;font-weight:600}.evseg button:first-child{border-left:0}.evseg button[aria-pressed=true]{background:var(--navy);color:#fff}' +
      '.evgrid{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin:2px 0 14px}.evcel{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-height:66px;padding:6px 2px;border:1px solid var(--line);border-radius:12px;background:var(--card);color:var(--ink);font:inherit}.evcel b{font-size:21px;line-height:1.1;font-variant-numeric:tabular-nums}.evcel small{font-size:11px;font-weight:600;color:var(--muted)}.evcel[aria-pressed=true]{background:var(--navy);border-color:var(--navy);color:#fff}.evcel[aria-pressed=true] small{color:var(--gold)}' +
      '.evcab{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:14px 0 6px}.evcab h3{margin:0;font-size:19px}.evcab small{color:var(--muted);font-size:13px}.evxls{flex:0 0 auto;width:48px;height:48px;border-radius:12px;border:1px solid var(--line);background:var(--card);display:grid;place-items:center;padding:0}' +
      '.evbloq{margin:12px 0 0}.evbloq h4{margin:0 0 2px;font-size:12.5px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}.evbloq .evtb{margin:0}' +
      '.insper label.evfb{position:relative;flex-direction:column;align-items:flex-start;gap:2px;color:var(--ink)}.insper .evfb input{position:absolute;inset:0;width:100%;height:100%;min-height:0;margin:0;padding:0;border:0;opacity:0;cursor:pointer}';
      document.head.appendChild(st); }
    // símbolo de Excel para todo lo que baja un listado en Excel (2/12/2026)
    function xlsIco(px) { return '<svg class="xlsico" viewBox="0 0 32 32" width="' + px + '" height="' + px + '" aria-hidden="true"><rect x="9" y="4" width="20" height="24" rx="2.5" fill="#fff" stroke="#1D6F42" stroke-width="1.6"/><path d="M19 9h7M19 13.5h7M19 18h7M19 22.5h7" stroke="#1D6F42" stroke-width="1.5"/><rect x="3" y="8" width="15" height="16" rx="2.2" fill="#1D6F42"/><path d="M6.6 11.6l7.8 8.8M14.4 11.6l-7.8 8.8" stroke="#fff" stroke-width="2.3" stroke-linecap="round"/></svg>'; }
    var EV_XLS = xlsIco(34);
    function evHTML() {
      insCSS(); evCSS();
      var key = 'eventos', desp = !!(state.desp && state.desp[key]);
      var h = '<section class="sec' + (desp ? ' open' : '') + '"><button class="sechead" data-desp="' + key + '" aria-expanded="' + desp + '"><span class="lico evico" style="margin-right:4px"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><rect x="4" y="5" width="16" height="15" rx="2.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M4 10h16M8.5 3v4M15.5 3v4M8 14h3M13 14h3M8 17h3" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></span><span class="pttl"><h2>Listado de eventos</h2><small class="pdesc">Servicios, partos, secados, tactos, tratamientos y bajas entre dos fechas</small></span>' +
        '<svg class="chev" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>';
      if (!desp) return h + '</section>';
      if (!DB.hist) return h + '<p class="hint">Para listar los eventos hace falta cargar el respaldo con el historial del tambo.</p></section>';
      var F = evFechas(), tipo = state.evTipo || getP('evtipo') || 'serv';
      if (!EV_T.some(function (x) { return x[0] === tipo; })) tipo = 'serv';
      var ref = DB.fecha || today(), rap = [[7, '7 días'], [30, '30 días'], [90, '3 meses'], [365, '12 meses']];
      var per = '<div class="insper evper"><label class="insfb evfb"><small>Desde</small><b>' + A.fmt(F[0]) + '</b><input type="date" id="evd0" value="' + F[0] + '" max="' + F[1] + '" aria-label="Desde"></label><label class="insfb evfb"><small>Hasta</small><b>' + A.fmt(F[1]) + '</b><input type="date" id="evd1" value="' + F[1] + '" min="' + F[0] + '" aria-label="Hasta"></label></div>' +
        '<div class="evseg" role="group" aria-label="Período rápido">' + rap.map(function (r) { var on = F[1] === ref && F[0] === A.addDays(ref, -r[0]); return '<button data-evr="' + r[0] + '" aria-pressed="' + on + '">' + r[1] + '</button>'; }).join('') + '</div>';
      var L = evCalc(tipo, F[0], F[1]); state.evL = { tipo: tipo, d0: F[0], d1: F[1], L: L };
      var nomT = EV_T.filter(function (x) { return x[0] === tipo; })[0][1];
      // período arriba y un cuadro por evento con su cantidad; el elegido se abre debajo (opción B, 2/12/2026)
      var cuenta = function (t, LL) { return t === 'parto' ? LL.filter(function (o) { return !o.ab; }).length : LL.length; };
      h += '<div class="inscard"><h4>Período</h4>' + per + '</div><div class="evgrid">' + EV_T.map(function (x) {
        var n = cuenta(x[0], x[0] === tipo ? L : evCalc(x[0], F[0], F[1]));
        return '<button class="evcel" data-evt="' + x[0] + '" aria-pressed="' + (tipo === x[0]) + '"><b>' + nf(n) + '</b><small>' + x[1] + '</small></button>';
      }).join('') + '</div>';
      var cab = '<div class="evcab"><div><h3>' + nomT + '</h3><small>Del ' + A.fmt(F[0]) + ' al ' + A.fmt(F[1]) + '</small></div>' + (L.length ? '<button class="evxls" data-a="evxls" aria-label="Bajar Excel con el listado" title="Excel con el listado">' + EV_XLS + '</button>' : '') + '</div>';
      if (!L.length) return h + cab + '<p class="evvac">No hay ' + nomT.toLowerCase() + ' registrados en este período' + (tipo === 'trat' || tipo === 'secado' ? '. Si el tambo no anota estos eventos en el programa, no aparecen.' : '.') + '</p></section>';
      var R = evResumen(tipo, L);
      h += cab + '<div class="evk">' + R.k.map(function (q) { return '<div><b>' + (typeof q[1] === 'number' ? nf(q[1]) : esc(String(q[1]))) + '</b><small>' + q[0] + '</small></div>'; }).join('') + '</div>';
      R.t.forEach(function (tb) {
        var mx = Math.max.apply(null, tb[1].map(function (f) { return typeof f[1] === 'number' ? f[1] : 0; }).concat([1]));
        h += '<div class="evbloq">' + (tb[0] ? '<h4>' + esc(tb[0]) + '</h4>' : '') + '<table class="tbl evtb"><tbody>' + tb[1].map(function (f) {
          var num = typeof f[1] === 'number';
          return '<tr><td>' + esc(f[0]) + '</td><td>' + (num ? '<span class="evbar" style="width:' + Math.round(f[1] / mx * 60) + 'px"></span>' + nf(f[1]) + (tb[2] ? ' <small>' + pct(f[1], tb[2]) + '</small>' : '') : esc(String(f[1]))) + '</td></tr>';
        }).join('') + (tb[3] ? '<tr><td colspan="2"><small>y ' + tb[3] + ' más (en el Excel)</small></td></tr>' : '') + '</tbody></table></div>';
      });
      if (tipo === 'secado' && L.some(function (o) { return o.dps == null && o.dpsp != null; })) h += '<p class="cap">* Días al parto probable (vacas que todavía no parieron).</p>';
      var ab = !!state.evVer, C = evCols(tipo);
      h += '<button class="despbtn" data-a="evver" aria-expanded="' + ab + '"><span>Ver ' + (L.length === 1 ? 'el evento' : 'los ' + nf(L.length) + ' eventos') + '</span><span class="chev">' + (ab ? 'ocultar' : 'ver') + '</span></button>';
      if (ab) h += '<table class="tbl evdet"><thead><tr><th>Caravana</th><th>Fecha</th>' + C.map(function (c) { return '<th>' + c[0] + '</th>'; }).join('') + '</tr></thead><tbody>' + L.map(function (o) {
        return '<tr' + (o.baja ? '' : ' data-rp="' + esc(o.rp) + '"') + '><td><b>' + esc(o.rp) + '</b>' + (o.baja && tipo !== 'baja' ? ' <small>baja</small>' : '') + '</td><td>' + A.fmt(o.f).slice(0, 5) + '<br><small>' + o.f.slice(0, 4) + '</small></td>' +
          C.map(function (c) { var v = c[1](o); return '<td>' + (v == null ? '' : esc(String(v))) + '</td>'; }).join('') + '</tr>';
      }).join('') + '</tbody></table>';
      return h + '</section>';
    }
    function evExcel() {
      var E = state.evL; if (!E || !E.L.length) return;
      var C = evCols(E.tipo, true), head = ['Caravana', 'Fecha'].concat(C.map(function (c) { return c[0]; }));
      var fila = function (o) { return [/^\d+$/.test(o.rp) ? +o.rp : o.rp, A.fmt(o.f)].concat(C.map(function (c) { var v = c[1](o); return v == null ? '' : v; })); };
      var nomT = EV_T.filter(function (x) { return x[0] === E.tipo; })[0][1];
      var anchos = [10, 11].concat(C.map(function (c) { return /Toro|Motivo|Tratamiento|Droga|Inseminador|Resultado|Caravana hembra/.test(c[0]) ? 20 : 9; }));
      var enc = { hoja: nomT, titulo: nomT, crit: 'Del ' + A.fmt(E.d0) + ' al ' + A.fmt(E.d1), anchos: anchos, tambo: PERFIL.nombre || 'Tambo', fecha: A.fmt(today()), n: E.L.length, head: head, filas: E.L.map(fila) };
      var nombre = (nomT + ' ' + (PERFIL.nombre || '') + ' ' + E.d0 + ' a ' + E.d1).replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').trim() + '.xlsx', buf = xlsxConEncabezado(enc);
      var file = null; try { file = new File([buf], nombre, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }); } catch (e) {}
      var csv = '﻿' + [head].concat(E.L.map(fila)).map(function (r) { return r.map(function (v) { v = v == null ? '' : String(v); return /[,;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(','); }).join('\r\n');
      var fcsv = null; try { fcsv = new File([csv], nombre.replace(/\.xlsx$/, '.csv'), { type: 'text/csv' }); } catch (e) {}
      state.xout = { wb: null, blob: new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), file: file, csv: fcsv, nombre: nombre };
      var puedeComp = !!(navigator.share && (file || fcsv));
      $('#sheetXTitle').textContent = nomT + ' · ' + E.L.length + (E.L.length === 1 ? ' evento' : ' eventos');
      $('#xopts').innerHTML = '<p class="cap">Del ' + A.fmt(E.d0) + ' al ' + A.fmt(E.d1) + '</p><p class="cap">Archivo: ' + esc(nombre) + '</p>';
      $('#xbtns').innerHTML = (puedeComp ? '<button class="btn primary big" data-a="xshare">Compartir Excel (WhatsApp, mail…)</button><button class="btn" data-a="xsharecsv">Compartir como CSV (se abre con Excel)</button>' : '') +
        '<button class="btn' + (puedeComp ? '' : ' primary big') + '" data-a="xsave">Guardar Excel en el teléfono</button><button class="btn" data-a="xcancel">Cerrar</button>';
      $('#sheetX').hidden = false;
    }
    function tareasHTML() {
      var t = A.tareas(DB.animales.filter(function (a) { return a.cat !== 'ternera'; }), today(), state.ventana), vtxt = (VENT.filter(function (v) { return v[0] === state.ventana; })[0] || [0, ''])[1];
      var fs = fechaSecado(), sLts = secLts(), sec = listaSecar(fs, sLts);
      state.secarLista = sec;
      var nSel = sec.filter(secSel).length;
      // seca óptima en tres rangos (como Yo te ayudo): entran todas las que llegan al máximo; las que ya bajaron del mínimo, en rojo
      var secMn = secMin();
      var secChips = '<div class="secreg"><p class="cap">Seca óptima</p><div class="rcut">' + [[45, 50], [50, 60], [60, 70]].map(function (x) { return '<button class="fchip" data-secrng="' + x[1] + '" aria-pressed="' + (A.SECADO === x[1]) + '">' + x[0] + ' a ' + x[1] + ' d</button>'; }).join('') + '</div>';
      var ltsChips = '<p class="cap">O con menos de</p><div class="rcut">' + SECLTS.map(function (v) { return '<button class="fchip" data-seclts="' + v + '" aria-pressed="' + (v === sLts) + '">' + v + ' L</button>'; }).join('') + '</div></div>';
      var chips = '<div class="filters" role="group" aria-label="Ventana de tiempo">' + VENT.map(function (v) {
        return '<button class="fchip plain" data-v="' + v[0] + '" aria-pressed="' + (state.ventana === v[0]) + '">' + v[1] + '</button>';
      }).join('') + '</div>';
      var GT = [], grp = function (t, html) { if (html) GT.push([t, html]); return ''; };
      var lrow = function (a, t, d) { return '<button class="lrow" data-a="' + a + '"><span class="lico">' + xlsIco(28) + '</span><span class="pttl"><h2>' + t + '</h2><small class="pdesc">' + d + '</small></span><svg class="chev rt" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>'; };
      return '<h1 class="ptitle">Tareas</h1>' + (esVet() ? '<button class="voyent" data-a="voy"><span><b>Voy mañana ' + VTAG + '</b><small>Lo que hay que ver en la visita de mañana</small></span><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' : '') + '<button class="voyent ayuent" data-a="ayu"><span><b>Yo te ayudo</b><small>Programar secados y entradas a preparto</small></span><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' + grp('Para hacer',
        (function () {
          var rowT = function (x) { return rowHTML(x.a, { right: '<span class="when late">hace ' + x.dias + ' días</span>', sub: 'Servicio ' + A.fmt(x.fecha) + (x.a.toro && !/^celo/i.test(x.a.toro) ? ' · ' + esc(x.a.toro) : '') }); };
          var nota = 'Servidas hace ' + A.DX_MIN + ' días o más, sin tacto posterior.';
          var vq = t.tactar.filter(function (x) { return x.a.cat === 'vaquillona'; }), vc = t.tactar.filter(function (x) { return x.a.cat !== 'vaquillona'; });
          return secTareas('tactar', 'Para tactar · vacas', nota, vc, rowT, 'No hay vacas pendientes de tacto.') +
            secTareas('tactarvq', 'Para tactar · vaquillonas', nota, vq, rowT, 'No hay vaquillonas pendientes de tacto.');
        })() +
        secTareas('secar', 'Para secar', '<label class="secfecha">Fecha de secado <input type="date" id="fsec" value="' + fs + '" min="' + today() + '"></label>' + secChips + ltsChips +
          '<p class="secnote">Vacas preñadas en ordeñe que el ' + A.fmt(fs) + ' están a ' + A.SECADO + ' días o menos del parto (en rojo, las de menos de ' + secMn + ': atrasadas), o que dieron menos de ' + sLts + ' litros en el último control. Ordenadas por caravana. Con la alerta, las que tuvieron celo o servicio después del tacto preñada: confirmar la preñez antes de secar.</p>' +
          ('<button class="btn share" id="secenv" data-a="compsecar"' + (nSel ? '' : ' disabled') + '><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 4v11M7.5 8.5L12 4l4.5 4.5M5 14v5h14v-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg><span>' + envTxt(nSel) + '</span></button><p class="secselnote">Tocá la casilla para sumarla o sacarla del mensaje.</p>'), sec, function (x) {
          var lt = x.lt != null ? nf(x.lt, 1) + ' lts' : '', pt = postTacto(x.a);
          var al = pt ? '<span class="alr"><b>' + (pt[1] === 'S' ? 'Preñada + servicio' : 'Preñada + celo') + (pt[0] ? ' ' + A.fmt(pt[0]).slice(0, 5) : '') + '</b>' + ALR_SVG + '</span><br>' : '';
          var on = secSel(x), rp = esc(x.a.rp);
          return '<div class="selw' + (on ? '' : ' off') + '">' + rowHTML(x.a, { right: '<span class="secrt"><span class="secpill ' + (x.porF ? 'pp">Por preñez' : 'pl">Por leche') + '</span><span class="when' + (x.porF && x.dp != null ? (x.dp < secMn ? ' late' : ' ok') : '') + '">' + (x.porF ? x.dp + ' días al parto' : lt) + '</span></span>', sub: al + (x.P ? 'Parto ' + A.fmt(x.P).slice(0, 5) : 'Preñada') + (x.porF ? (lt ? '<br>' + lt : '') : x.dp != null ? '<br>' + x.dp + ' días al parto' : '') }) +
            '<span class="secck" data-secck="' + rp + '" role="checkbox" aria-checked="' + on + '" aria-label="Incluir ' + rp + ' en el mensaje"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></span></div>';
        }, 'Ninguna vaca para secar el ' + A.fmt(fs) + ' ni con menos de ' + sLts + ' litros.') +
        secTareas('partos', 'Próximos partos', chips + '<p class="secnote">Partos probables en los próximos ' + vtxt + '.</p>', t.partos, function (x) {
          return rowHTML(x.a, { right: '<span class="when">' + A.rel(x.dias) + '</span>', sub: 'Parto probable ' + A.fmt(x.fecha) });
        }, 'Ningún parto probable en los próximos ' + vtxt + '.') +
        (esVet() ? (function () {
          var L = DB.animales.map(function (a) { var pa = partoAtrasado(a); return pa ? { a: a, pp: pa.pp, d: pa.d } : null; }).filter(Boolean).sort(function (x, y) { return y.d - x.d; });
          return secTareas('atrasados', 'Partos atrasados', '<p class="secnote">Preñadas con el parto probable vencido hace más de ' + ATRASO_DIAS + ' días. Puede faltar cargar un parto, un aborto o la baja: revisarlo con el productor.</p>', L, function (x) {
            return rowHTML(x.a, { right: '<span class="when late">' + x.d + ' días</span>', sub: 'Parto probable ' + A.fmt(x.pp) + (x.a.tFecha ? ' · tacto ' + A.fmt(x.a.tFecha) : '') });
          }, 'No hay partos atrasados.');
        })() : '')) +
        grp('Listas para llevar', evHTML() + lrow('exptodos', 'Listado de animales', 'Todos, por categoría: estado, servicio, leche y descarte') + lrow('exptactar', 'Lista para revisación', 'Tacto, secado y venta, con todos los datos') + lrow('expparches', 'Listado de parches', 'Servidas entre X e Y días, paridas y vacías') + (esVet() ? lrow('expplanilla', 'Planilla de tacto ' + VTAG, 'Vacas en ordeñe por caravana, para anotar en el corral') : '')) +
        grp('Gestión', secTareas('venta', 'Para venta', '<p class="secnote">Criterio: ' + esc(vtaTxt()) + '. <button class="lnk" data-a="vtacfg">Cambiar criterio</button></p>', DB.animales.filter(paraVenta).sort(function (x, y) { return x.pr[0] - y.pr[0]; }), function (a) {
          return rowHTML(a, { right: '<span class="vta">VENTA</span>', sub: nf(a.pr[0], 1) + ' lts · ' + nf(delDe(a)) + ' días en leche' + (a.rech ? ' · ' + esc(a.rechDet || a.rech) : '') });
        }, 'Ninguna vaca cumple el criterio de venta.') + insHTML()) +
        (function () { var sh = esOperario() ? '' : sanTareasHTML(); if (sh) GT.push(['Sanidad', sh, true]); return mosaicoHTML('tareas', GT); })();
    }

    /* ----- pestaña Rodeo ----- */
    function mesesChart(meses) {
      var max = Math.max.apply(null, meses.map(function (m) { return mesReal(m) ? m.n : 0; })); if (!max) return '<p class="hint">No hay partos probables en los próximos 12 meses.</p>';
      var W = 320, H = 150, padx = 6, gap = 5, bw = (W - padx * 2 - gap * 11) / 12, s = '';
      meses.forEach(function (m, i) {
        var x = padx + i * (bw + gap), h = m.n ? Math.max(3, m.n / max * (H - 48)) : 0, y = H - 26 - h;
        if (!mesReal(m)) { s += '<text class="mlbl" x="' + (x + bw / 2).toFixed(1) + '" y="' + (H - 12) + '" text-anchor="middle">' + m.label + '</text>'; return; }
        if (m.n) s += '<rect class="mbar" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="3"/><text class="mval" x="' + (x + bw / 2).toFixed(1) + '" y="' + (y - 4).toFixed(1) + '" text-anchor="middle">' + m.n + '</text>';
        else s += '<rect class="mzero" x="' + x.toFixed(1) + '" y="' + (H - 28) + '" width="' + bw.toFixed(1) + '" height="2" rx="1"/>';
        s += '<text class="mlbl" x="' + (x + bw / 2).toFixed(1) + '" y="' + (H - 12) + '" text-anchor="middle">' + m.label + '</text>';
        if (m.label === 'ene' || i === 0) s += '<text class="myear" x="' + (x + bw / 2).toFixed(1) + '" y="' + (H - 1) + '" text-anchor="middle">' + String(m.anio).slice(2) + '</text>';
      });
      return '<svg class="mchart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Partos probables por mes">' + s + '</svg>';
    }
    // números de vacas y vaquillonas adentro de cada tramo de la barra, solo si el tramo da la altura para leerlos
    function numsDentro(x, bw, base, hv, hq, nv, nq) {
      var t = '', cx = (x + bw / 2).toFixed(1);
      if (nq && nv && hv >= 11) t += '<text class="minv" x="' + cx + '" y="' + (base - hv / 2 + 3.5).toFixed(1) + '" text-anchor="middle">' + nv + '</text>';
      if (nq && nv && hq >= 11) t += '<text class="minq" x="' + cx + '" y="' + (base - hv - hq / 2 + 3.5).toFixed(1) + '" text-anchor="middle">' + nq + '</text>';
      return t;
    }
    function mesesStack(mv, mq) {
      var tot = mv.map(function (m, i) { return m.n + mq[i].n; });
      var max = Math.max.apply(null, tot); if (!max) return '<p class="hint">No hay partos probables en los próximos 12 meses.</p>';
      // desde este mes hasta el último mes con partos (los meses vacíos del final no se muestran; los del medio quedan con su raya)
      var i0 = 0, i1 = tot.length - 1; while (!tot[i1]) i1--;
      mv = mv.slice(i0, i1 + 1); mq = mq.slice(i0, i1 + 1); tot = tot.slice(i0, i1 + 1);
      var nM = mv.length, W = 320, H = 150, padx = 6, gap = 5, bw = Math.min((W - padx * 2 - gap * (nM - 1)) / nM, 40), s = '', k = (H - 48) / max;
      var hayInc = false, x0 = (W - (nM * bw + (nM - 1) * gap)) / 2;
      mv.forEach(function (m, i) {
        var x = x0 + i * (bw + gap), base = H - 26, hv = m.n * k, hq = mq[i].n * k;
        // mes incompleto (todavía puede haber preñeces sin confirmar): se muestran las confirmadas hasta hoy, rayadas
        var inc = !mesReal(m);
        if (inc && !tot[i]) { s += '<text class="mlbl" x="' + (x + bw / 2).toFixed(1) + '" y="' + (H - 12) + '" text-anchor="middle">' + m.label + '</text>'; return; }
        if (inc) hayInc = true;
        if (tot[i]) {
          var cl = inc ? ' minc' : '', rz = function (y, h) { return inc ? '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) + '" fill="url(#mraya)"/>' : ''; }, hoy = inc ? ' confirmadas hasta hoy (mes incompleto)' : '';
          if (hv) s += '<rect class="mbv' + cl + '" x="' + x.toFixed(1) + '" y="' + (base - hv).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + hv.toFixed(1) + '"><title>' + m.label + ': ' + m.n + ' vacas' + hoy + '</title></rect>' + rz(base - hv, hv);
          if (hq) s += '<rect class="mbq' + cl + '" x="' + x.toFixed(1) + '" y="' + (base - hv - hq).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + hq.toFixed(1) + '"><title>' + m.label + ': ' + mq[i].n + ' vaquillonas' + hoy + '</title></rect>' + rz(base - hv - hq, hq);
          if (!inc) s += numsDentro(x, bw, base, hv, hq, m.n, mq[i].n);
          s += '<text class="mval" x="' + (x + bw / 2).toFixed(1) + '" y="' + (base - hv - hq - 4).toFixed(1) + '" text-anchor="middle">' + tot[i] + '</text>';
        } else s += '<rect class="mzero" x="' + x.toFixed(1) + '" y="' + (H - 28) + '" width="' + bw.toFixed(1) + '" height="2" rx="1"/>';
        s += '<text class="mlbl" x="' + (x + bw / 2).toFixed(1) + '" y="' + (H - 12) + '" text-anchor="middle">' + m.label + '</text>';
        if (m.label === 'ene' || i === 0) s += '<text class="myear" x="' + (x + bw / 2).toFixed(1) + '" y="' + (H - 1) + '" text-anchor="middle">' + String(m.anio).slice(2) + '</text>';
      });
      return '<svg class="mchart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Partos probables por mes, vacas y vaquillonas">' +
        (hayInc ? '<defs><pattern id="mraya" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="3" height="6" class="mrz"/></pattern></defs>' : '') + s + '</svg>' +
        (hayInc ? '<div class="mleg"><span><i class="minc"></i>Confirmadas hasta hoy, mes incompleto</span></div>' : '');
    }
    // Para secar en una fecha: vacas preñadas (no secas) que ese día están a SECADO días o menos del parto
    function fechaSecado() {
      var f = state.fsec;
      if (!f) f = getP('fsec');
      if (!f || f < today()) f = today();
      return (state.fsec = f);
    }
    function listaSecado(f) {
      var out = [];
      DB.animales.forEach(function (a) {
        if (a.estado !== 'prenada' || (a.cat && a.cat !== 'vaca')) return;
        var d = A.derive(a, today()); if (!d.partoProb) return;
        var dp = A.diffDays(d.partoProb, f);
        if (dp >= 0 && dp <= A.SECADO) out.push({ a: a, dp: dp, P: d.partoProb });
      });
      return out.sort(function (x, y) { return numRp(x.a, y.a); });
    }
    // Para secar por litros: vacas preñadas en ordeñe con menos de N litros en el último control
    var SECLTS = [8, 10, 12, 14, 15]; // botones de litros; por defecto 14
    function secMin() { return A.SECADO === 50 ? 45 : A.SECADO - 10; }
    function secLts() { if (!state.secLts) { var n = null; try { n = +localStorage.getItem('libreta:seclts'); } catch (e) {} state.secLts = SECLTS.indexOf(n) >= 0 ? n : 14; } return state.secLts; }
    function listaSecadoLts(L) {
      var out = [], hoy = today();
      DB.animales.forEach(function (a) {
        if (a.estado !== 'prenada' || (a.cat && a.cat !== 'vaca')) return;
        var lt = (a.pr || [])[0]; if (typeof lt !== 'number' || lt <= 0 || lt >= L) return;
        var d = A.derive(a, hoy), P = d.partoProb || null;
        out.push({ a: a, lt: lt, P: P, dp: P ? A.diffDays(P, hoy) : null });
      });
      return out.sort(function (x, y) { return numRp(x.a, y.a); });
    }
    // lista única para secar: por preñez (a SECADO días o menos del parto en la fecha elegida) o por leche (menos de N litros)
    function listaSecar(f, lim) {
      var M = {};
      listaSecado(f).forEach(function (x) { M[x.a.rp] = { a: x.a, P: x.P, dp: x.dp, porF: true, lt: typeof (x.a.pr || [])[0] === 'number' ? x.a.pr[0] : null }; });
      listaSecadoLts(lim).forEach(function (x) { if (M[x.a.rp]) M[x.a.rp].porL = true; else M[x.a.rp] = { a: x.a, P: x.P, dp: x.P ? A.diffDays(x.P, f) : null, lt: x.lt, porL: true }; });
      return Object.keys(M).map(function (k) { return M[k]; }).sort(function (x, y) { return numRp(x.a, y.a); });
    }
    // selección para el mensaje: por defecto van marcadas las de por preñez y sin marcar las de por leche; el veterinario elige
    function secSel(x) { var m = state.secSel || {}; return m[x.a.rp] != null ? m[x.a.rp] : !!x.porF; }
    function envTxt(n) { return n ? 'Enviar ' + n + (n === 1 ? ' vaca' : ' vacas') + ' por WhatsApp' : 'Marcá las vacas para enviar'; }
    function secToggle(el) {
      var rp = el.dataset.secck, x = (state.secarLista || []).filter(function (y) { return String(y.a.rp) === rp; })[0]; if (!x) return;
      state.secSel = state.secSel || {}; var on = !secSel(x); state.secSel[x.a.rp] = on;
      el.setAttribute('aria-checked', on); el.parentNode.classList.toggle('off', !on);
      var n = state.secarLista.filter(secSel).length, b = document.getElementById('secenv');
      if (b) { b.disabled = !n; b.querySelector('span').textContent = envTxt(n); }
    }
    function compartirSecar() {
      var L = (state.secarLista || []).filter(secSel); if (!L.length) return;
      var txt = '*Vacas para secar' + (PERFIL.nombre ? ' — ' + PERFIL.nombre : '') + '*\n' +
        'Secado del ' + A.fmt(state.fsec) + ' · hasta ' + A.SECADO + ' días antes del parto o menos de ' + secLts() + ' litros\n\n' +
        L.map(function (x) { return '*' + x.a.rp + '*' + (x.P ? ' · parto ' + A.fmt(x.P).slice(0, 5) + ' (' + x.dp + ' días)' : '') + (x.porL ? ' · ' + nf(x.lt, 1) + ' lts' : '') + (function () { var pt = postTacto(x.a); return pt ? ' · ⚠ ' + (pt[1] === 'S' ? 'preñada + servicio' : 'preñada + celo') + (pt[0] ? ' ' + A.fmt(pt[0]).slice(0, 5) : '') : ''; })(); }).join('\n') +
        '\n\nTotal: ' + L.length + (L.length === 1 ? ' vaca' : ' vacas') + '\nDr. Mauro Torterolo';
      if (navigator.share) navigator.share({ text: txt }).catch(function () {});
      else window.open('https://wa.me/?text=' + encodeURIComponent(txt), '_blank');
    }
    // hasta dónde los datos son reales: preñeces confirmadas por tacto a la fecha de los datos
    function limReal() { var ref = DB.fuente === 'syscaw' ? (DB.fecha || today()) : (DB.cargada || today()); return A.addDays(ref, A.GEST - A.DX_MIN); }
    function mesReal(m) { return !m.key || m.key < limReal().slice(0, 7); }
    /* ----- simulación de descartes -----
       Aprende del tambo con qué litros salieron las vacas vendidas en los últimos 24 meses (último control dentro de los 60 días
       antes de la salida; mediana). Cada vaca en ordeñe con descarte programado o vacía sigue su curva (pendiente de sus últimos
       controles de la lactancia actual con más de 100 días, o la del rodeo) y sale cuando llega a ese nivel. Tope: los días en leche
       del 90 % de las vacas vendidas. Las preñadas con descarte programado salen como tarde al secado. Las secas vacías salen ya. */
    function medianaDe(v) { if (!v.length) return null; v = v.slice().sort(function (a, b) { return a - b; }); var m = v.length >> 1; return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2; }
    function pctlDe(v, q) { if (!v.length) return null; v = v.slice().sort(function (a, b) { return a - b; }); return v[Math.min(v.length - 1, Math.floor(q * v.length))]; }
    function ctLac(a) { var h = DB.hist && DB.hist[a.rp]; if (!h || !h.ct || !a.pFecha) return []; return h.ct.filter(function (c) { return c[0] >= a.pFecha && c[1] > 0; }); }
    function pendiente(a) {
      var c = ctLac(a).filter(function (x) { return A.diffDays(x[0], a.pFecha) > 100; }).slice(-5);
      if (c.length < 3) return null;
      var n = c.length, mx = 0, my = 0, sxx = 0, sxy = 0, t0 = c[0][0];
      c.forEach(function (x) { mx += A.diffDays(x[0], t0) / n; my += x[1] / n; });
      c.forEach(function (x) { var dx = A.diffDays(x[0], t0) - mx; sxx += dx * dx; sxy += dx * (x[1] - my); });
      return sxx ? sxy / sxx : null;
    }
    function modeloDescarte() {
      if (state.mdesc && state.mdesc.db === DB) return state.mdesc.m;
      var hoy = today(), desde = A.addDays(DB.fecha || hoy, -730), L = [], DL = [], nV = 0;
      var tipos = { venta: 1 };
      var bj = (DB.bajas || []).filter(function (b) { return b.bFecha && b.bFecha >= desde && (b.cat === 'vaca' || b.cat === 'seca' || !b.cat); });
      if (bj.filter(function (b) { return b.bTipo === 'venta'; }).length < 5) tipos.baja = 1;
      bj.forEach(function (b) {
        if (!tipos[b.bTipo]) return; nV++;
        var h = DB.hist && DB.hist[b.key]; if (!h || !h.ct) return;
        var u = null; h.ct.forEach(function (c) { if (c[0] <= b.bFecha && A.diffDays(b.bFecha, c[0]) <= 60 && c[1] > 0) u = c; });
        if (!u) return;
        var p = null; (h.pa || []).forEach(function (x) { if (x[0] <= u[0]) p = x[0]; });
        if (p && A.diffDays(u[0], p) < 30) return; // salió recién parida: no es por producción
        L.push(u[1]); if (p) DL.push(A.diffDays(b.bFecha, p));
      });
      var sl = []; DB.animales.forEach(function (a) { if ((a.cat || 'vaca') === 'vaca') { var k = pendiente(a); if (k != null && k < 0 && k > -0.5) sl.push(k); } });
      var m = L.length >= 5 ? { L: medianaDe(L), n: L.length, nV: nV, del: DL.length ? medianaDe(DL) : 305, p90: DL.length >= 5 ? pctlDe(DL, 0.9) : 500, pend: sl.length >= 5 ? medianaDe(sl) : -0.05, tipos: tipos } : { n: L.length, nV: nV };
      state.mdesc = { db: DB, m: m };
      return m;
    }
    function salidasDescarte(m) {
      var hoy = today(), min = A.addDays(hoy, 1), out = [];
      DB.animales.forEach(function (a) {
        var c = a.cat || 'vaca', d = A.derive(a, hoy), pren = a.estado === 'prenada';
        if (c !== 'vaca' && c !== 'seca') return;
        if (!a.rech && a.estado !== 'vacia') return;
        if (pren && !a.rech) return;
        var f, mot = a.rech ? 'Descarte programado' : 'Vacía', como;
        if (c === 'seca') { if (pren) return; f = min; como = 'seca, sale ya'; }
        else {
          var ct = ctLac(a), u = ct[ct.length - 1], k = pendiente(a), kk = k != null && k < 0 ? k : m.pend;
          if (u) {
            if (u[1] <= m.L) { f = min; como = u[1].toFixed(1).replace('.', ',') + ' L, ya está en el nivel de salida'; }
            else { f = A.addDays(u[0], Math.round((u[1] - m.L) / -kk)); como = u[1].toFixed(1).replace('.', ',') + ' L al ' + A.fmt(u[0]).slice(0, 5) + (k != null && k < 0 ? '' : ' (curva del rodeo)'); }
          } else if (typeof a.pr[0] === 'number' && a.pr[0] <= m.L) { f = min; como = a.pr[0] + ' L'; }
          else { f = a.pFecha ? A.addDays(a.pFecha, Math.round(m.del)) : min; como = 'sin controles: días en leche de salida'; }
          if (a.pFecha) { var tope = A.addDays(a.pFecha, m.p90); if (f > tope && tope > min) { f = tope; como += ' · tope ' + Math.round(m.p90) + ' DEL'; } }
          if (pren && d.partoProb) { var S = A.addDays(d.partoProb, -A.SECADO); if (S < f) { f = S; como += ' · sale al secado'; } }
        }
        if (f < min) f = min;
        out.push({ a: a, f: f, mot: mot + (pren ? ' (preñada)' : ''), como: como });
      });
      return out.sort(function (x, y) { return x.f < y.f ? -1 : x.f > y.f ? 1 : numRp(x.a, y.a); });
    }
    // control: cuántas vacas salieron en los mismos meses de años anteriores (descartes = ventas y bajas; muertes aparte)
    function histDescarte(desde, hasta, nSim) {
      var B = (DB.bajas || []).filter(function (b) { return b.bFecha && (b.cat === 'vaca' || b.cat === 'seca' || !b.cat); });
      if (!B.length) return '';
      var prim = B.reduce(function (m, b) { return b.bFecha < m ? b.bFecha : m; }, '9999'), anios = [], sd = 0, sm = 0;
      var corre = function (f, n) { return (+f.slice(0, 4) - n) + f.slice(4); };
      for (var n = 1; n <= 2; n++) {
        var d = corre(desde, n), h = corre(hasta, n); if (d < prim) continue;
        var nd = 0, nm = 0; B.forEach(function (b) { if (b.bFecha >= d && b.bFecha <= h) { if (b.bTipo === 'muerte') nm++; else nd++; } });
        anios.push({ d: d, nd: nd, nm: nm }); sd += nd; sm += nm;
      }
      if (!anios.length) return '';
      var pd = Math.round(sd / anios.length), pm = Math.round(sm / anios.length), dif = pd - nSim;
      var det = anios.map(function (a) { return a.d.slice(0, 4) + '/' + String(+a.d.slice(0, 4) + 1).slice(2) + ': ' + a.nd + ' descartes, ' + a.nm + ' muertas'; }).join(' · ');
      return '<div class="simcmp' + (dif > Math.max(3, nSim * 0.15) ? ' falta' : '') + '"><b>Comparación con años anteriores</b>' +
        '<p>En los mismos meses salían en promedio <b>' + pd + '</b> vacas por descarte' + (pm ? ' y morían ' + pm : '') + '. La simulación saca <b>' + nSim + '</b>.' +
        (dif > Math.max(3, nSim * 0.15) ? ' Faltan unas ' + dif + ' vacas para llegar al nivel de otros años: puede haber vacas para descarte todavía sin marcar.' : -dif > Math.max(3, pd * 0.15) ? ' Es más que otros años: puede que no todas salgan tan rápido como dice la curva.' : '') + '</p>' +
        '<small>' + det + (anios.length < 2 ? ' (solo hay datos de un año)' : '') + '</small></div>';
    }
    function proyHTML() {
      if (state.simDesc === undefined) state.simDesc = getP('simdesc') === '1';
      var lim = limReal(), sim = !!state.simDesc, M = sim ? modeloDescarte() : null, SL = null, sal = null;
      if (M && M.L != null) { SL = salidasDescarte(M); sal = {}; SL.forEach(function (x) { sal[x.a.rp] = x.f; }); }
      var P0 = A.proyeccion(DB.animales, today(), 10, lim).filter(function (r) { return r.okPre; });
      var P = sal ? A.proyeccion(DB.animales, today(), 10, lim, sal).filter(function (r) { return r.okPre; }) : P0, N = P.length;
      if (!N) return '';
      var max = Math.max.apply(null, P.map(function (r) { return r.okSec ? r.ord + r.sec + r.pre : 0; })); if (!max) return '';
      var W = 320, H = 150, padx = 6, gap = 12, bw = (W - padx * 2 - gap * (N - 1)) / N, s = '', k = (H - 48) / max;
      P.forEach(function (r, i) {
        var x = padx + i * (bw + gap), y = H - 26, tot = r.ord + r.sec + r.pre;
        if (r.okSec) [['pord', r.ord], ['psec', r.sec], ['ppre', r.pre - r.preQ], ['pprq', r.preQ]].forEach(function (p) { var h = p[1] * k; if (h) { y -= h; s += '<rect class="' + p[0] + '" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) + '"/>'; } });
        if (r.okSec) s += '<text class="mval" x="' + (x + bw / 2).toFixed(1) + '" y="' + (y - 4).toFixed(1) + '" text-anchor="middle">' + tot + '</text>';
        s += '<text class="mlbl" x="' + (x + bw / 2).toFixed(1) + '" y="' + (H - 12) + '" text-anchor="middle">' + r.label + '</text>';
        if (r.label === 'ene' || i === 0) s += '<text class="myear" x="' + (x + bw / 2).toFixed(1) + '" y="' + (H - 1) + '" text-anchor="middle">' + String(r.anio).slice(2) + '</text>';
      });
      var sm = function (v, v0) { return sal && v !== v0 ? v + '<small class="psinv">' + v0 + '</small>' : v; };
      var filas = P.map(function (r, i) { var r0 = P0[i]; return '<tr><td>' + (i === 0 ? 'Hoy' : r.label + ' ' + String(r.anio).slice(2)) + '</td><td>' + (r.okSec ? sm(r.ord, r0.ord) : '') + '</td><td>' + (r.okSec && r.delN ? Math.round(r.delS / r.delN) : '') + '</td><td>' + (r.okSec ? sm(r.sec, r0.sec) : '') + '</td><td>' + sm(r.pre - r.preQ, r0.pre - r0.preQ) + '</td><td>' + r.preQ + '</td></tr>'; }).join('');
      var simTxt = '';
      if (sim && !sal) simTxt = '<p class="simnota">No se puede simular: hacen falta al menos 5 vacas vendidas en los últimos 24 meses con un control en los 60 días antes de salir (hay ' + M.n + (M.nV ? ' de ' + M.nV + ' ventas' : '') + ').</p>';
      else if (sal) {
        var PU = P[N - 1], fin = PU.anio + '-' + ('0' + (A.MESES.indexOf(PU.label) + 1)).slice(-2) + '-15', nIn = SL.filter(function (x) { return x.f <= fin; }).length;
        var lt = SL.map(function (x) { return '<tr><td>' + esc(x.a.rp) + '</td><td>' + A.MESES[+x.f.slice(5, 7) - 1] + ' ' + x.f.slice(2, 4) + '</td><td>' + x.mot + '<small class="psinv">' + esc(x.como) + '</small></td></tr>'; }).join('');
        simTxt = '<p class="simnota">Salen cuando su curva baja a <b>' + M.L.toFixed(1).replace('.', ',') + ' L</b>: los litros con que se fueron las ' + M.n + ' vacas ' + (M.tipos.baja ? 'vendidas o dadas de baja' : 'vendidas') + ' de los últimos 24 meses (mediana del último control antes de salir). Ninguna pasa de ' + Math.round(M.p90) + ' días en leche (9 de cada 10 vendidas salieron antes). ' + nIn + (nIn === 1 ? ' vaca sale' : ' vacas salen') + ' antes de ' + PU.label + ' ' + String(PU.anio).slice(2) + (SL.length > nIn ? ' (' + (SL.length - nIn) + ' más después)' : '') + '. El número chico de la tabla es el rodeo sin descartes.</p>' + histDescarte(today(), fin, nIn) +
          (SL.length ? '<button class="despbtn" data-a="simlista" aria-expanded="' + !!state.simLista + '"><span>Vacas que salen (' + SL.length + ')</span><span class="chev">' + (state.simLista ? 'ocultar' : 'ver') + '</span></button>' +
          (state.simLista ? '<table class="tbl simtbl"><thead><tr><th>RP</th><th>Sale</th><th>Motivo</th></tr></thead><tbody>' + lt + '</tbody></table>' : '') : '');
      }
      return '<section class="card"><h2>Rodeo por mes</h2>' +
        '<label class="simsw"><input type="checkbox" id="simDesc"' + (sim ? ' checked' : '') + '><span>Simular descartes</span></label>' +
        '<div class="mleg"><span><i class="pord"></i>En ordeñe</span><span><i class="psec"></i>Secas</span><span><i class="ppre"></i>Preparto vacas</span><span><i class="pprq"></i>Preparto vaquillonas</span></div>' +
        '<svg class="mchart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Proyección de vacas en ordeñe, secas y preparto por mes">' + s + '</svg>' +
        '<table class="tbl ptbl ptbl6"><thead><tr><th>Mes</th><th>Ordeñe</th><th>DEL</th><th>Secas</th><th>Prep. vacas</th><th>Prep. vaq.</th></tr></thead><tbody>' + filas + '</tbody></table>' + simTxt +
        '<p class="cap">A mitad de cada mes. DEL: días en leche promedio de las vacas en ordeñe. Secado ' + A.SECADO + ' días antes del parto; preparto los últimos ' + A.PREPARTO + ' días (las vaquillonas entran al preparto ' + A.PREPARTO + ' días antes y después pasan a ordeñe). ' + (sal ? 'Con descartes simulados; no descuenta muertes.' : 'No descuenta descartes ni muertes, y las vacas no preñadas siguen en ordeñe.') + ' Solo con preñeces confirmadas por tacto: lo que todavía depende de vacas sin diagnóstico queda en blanco.</p></section>';
    }
    /* ----- proyección de guachera (nov 2026) -----
       Terneras hembras esperadas en la guachera semana a semana, con crianza de 45, 60 o 75 días.
       Solo partos confirmados por tacto (hasta limReal). Cada parto aporta una fracción de ternera:
       prob. de hembra según el semen del servicio fecundante × (1 - pérdida de preñez) × (1 - mortalidad al parto).
       Sexado: si el tambo tiene toros sexados identificados (marcados o con "sexado"/"SX" en el nombre) se deduce de los servicios;
       si no, % de vaquillonas que paren con sexado por estación (otoño feb–may, invierno jun–ago, primavera sep–ene). */
    var GP_H = { s: 0.90, n: 0.48, c: 0 };
    var GP_DEF = { cap: '', perd: 6, mort: 5, so: '', si: '', sp: '', sxv: '', carv: '' };
    function gParams() {
      var P = {}; try { P = JSON.parse(getP('guach') || '{}') || {}; } catch (e) { P = {}; }
      Object.keys(GP_DEF).forEach(function (k) { if (P[k] === undefined) P[k] = GP_DEF[k]; });
      return P;
    }
    function gToros() { try { return JSON.parse(getP('gtoros') || '{}') || {}; } catch (e) { return {}; } }
    function gNomToro(t) { if (!t || t === '???..' || /^celo/i.test(t)) return null; var s = String(t).trim(), r = s.replace(/^\d+\s+/, ''); return r || s; }
    function gAutoTipo(t) { return /sexad|sexed|\bsx\b|\(s\)/i.test(t) ? 's' : null; }
    // toro del servicio fecundante: el servicio más cercano a la concepción (parto probable - gestación)
    function gToroFec(a, P) {
      var h = DB.hist && DB.hist[a.rp], conc = A.addDays(P, -A.GEST), best = null;
      if (h && h.ev) h.ev.forEach(function (e) { if (e[1] !== 'S') return; var d = Math.abs(A.diffDays(e[0], conc)); if (d <= 10 && (!best || d < best[1])) best = [e, d]; });
      if (best) return gNomToro(best[0][2]);
      return gNomToro(a.toro);
    }
    function gEstacion(f) { var m = +f.slice(5, 7); return m >= 2 && m <= 5 ? 'so' : m >= 6 && m <= 8 ? 'si' : 'sp'; }
    function gNum(v) { var n = parseFloat(String(v == null ? '' : v).replace(',', '.')); return isFinite(n) ? n : null; }
    function guacheraDatos() {
      var hoy = today(), lim = limReal(), P = gParams(), TM = gToros();
      var tipo = function (t) { return t ? (TM[t] || gAutoTipo(t) || 'n') : null; };
      var esc0 = function (t) { return t && (TM[t] === 's' || (!TM[t] && gAutoTipo(t) === 's')); };
      var partos = [], toros = {};
      DB.animales.forEach(function (a) {
        var c = a.cat || 'vaca'; if (c === 'ternera' || a.estado !== 'prenada') return;
        var Pp = A.derive(a, hoy).partoProb; if (!Pp || Pp < hoy || Pp > lim) return;
        var t = gToroFec(a, Pp); if (t) { toros[t] = toros[t] || { n: 0, q: 0 }; toros[t].n++; if (c === 'vaquillona') toros[t].q++; }
        partos.push({ f: Pp, q: c === 'vaquillona', t: t });
      });
      // posibles: vacas y vaquillonas servidas sin tacto, como si todas quedaran preñadas del último servicio
      var serv = [];
      DB.animales.forEach(function (a) {
        var c = a.cat || 'vaca'; if (c === 'ternera' || a.estado !== 'servida' || !a.sFecha) return;
        var Pp = A.addDays(a.sFecha, A.GEST); if (Pp < hoy) return;
        serv.push({ f: Pp, q: c === 'vaquillona', t: gNomToro(a.toro) });
      });
      var dedu = Object.keys(toros).some(esc0);
      var perd = (gNum(P.perd) || 0) / 100, mort = (gNum(P.mort) || 0) / 100, sxv = (gNum(P.sxv) || 0) / 100, carv = (gNum(P.carv) || 0) / 100;
      var nQ = 0, nQsx = 0, nQsin = 0, nQman = 0, nV = 0, nVsin = 0, esp = 0, espQ = 0;
      var pesar = function (x, cuenta) {
        var tp = dedu ? tipo(x.t) : null, ph;
        if (x.q) {
          nQ++;
          if (tp) { ph = GP_H[tp]; if (tp === 's') nQsx++; }
          else { var ps = (gNum(P[gEstacion(x.f)]) || 0) / 100; ph = ps * GP_H.s + (1 - ps) * GP_H.n; nQman++; if (dedu) nQsin++; }
        } else {
          nV++;
          if (x.t && TM[x.t]) ph = GP_H[TM[x.t]];
          else if (tp) ph = GP_H[tp];
          else { ph = sxv * GP_H.s + carv * GP_H.c + Math.max(0, 1 - sxv - carv) * GP_H.n; if (dedu) nVsin++; }
        }
        x.w = ph * (1 - perd) * (1 - mort);
      };
      partos.forEach(function (x) { pesar(x); esp += x.w; if (x.q) espQ += x.w; });
      var nQ0 = nQ, nQsx0 = nQsx, nQsin0 = nQsin, nQman0 = nQman, nV0 = nV, nVsin0 = nVsin, espS = 0;
      serv.forEach(function (x) { pesar(x); espS += x.w; });
      nQ = nQ0; nQsx = nQsx0; nQsin = nQsin0; nQman = nQman0; nV = nV0; nVsin = nVsin0; // el resumen del sexado sigue siendo de los partos confirmados
      // terneras que ya están: hembras nacidas en los últimos 75 días (terneras registradas; si no hay, crías hembra anotadas en los partos)
      var naci = [], d75 = A.addDays(hoy, -75);
      DB.animales.forEach(function (a) { if (a.cat !== 'ternera') return; var h = DB.hist && DB.hist[a.rp]; if (h && h.fn && h.fn > d75 && h.fn <= hoy) naci.push({ f: h.fn, w: 1 }); });
      if (!naci.length && DB.hist) Object.keys(DB.hist).forEach(function (k) { var h = DB.hist[k]; if (!h || !h.pa) return; h.pa.forEach(function (p) { if (p[0] > d75 && p[0] <= hoy) { var nh = String(p[2] || '').split('/').filter(function (c) { return c === 'H'; }).length; if (nh) naci.push({ f: p[0], w: nh * (1 - mort) }); } }); });
      return { hoy: hoy, lim: lim, P: P, TM: TM, partos: partos, naci: naci, toros: toros, dedu: dedu, nQ: nQ, nQsx: nQsx, nQsin: nQsin, nQman: nQman, nV: nV, nVsin: nVsin, esp: esp, espQ: espQ, serv: serv, espS: espS };
    }
    function guacheraSemanas(G, N) {
      var d = new Date(G.hoy + 'T12:00:00'), dw = (d.getDay() + 6) % 7, ini = A.addDays(G.hoy, -dw), S = [], todos = G.naci.concat(G.partos);
      for (var D = ini; D <= G.lim; D = A.addDays(D, 7)) {
        var fin = A.addDays(D, 6), desde = A.addDays(fin, -N), v = 0;
        todos.forEach(function (x) { if (x.f > desde && x.f <= fin) v += x.w; });
        S.push({ f: D, v: v });
      }
      return S;
    }
    function guacheraHTML() {
      if (!esVet() || esOperario()) return ''; // por ahora solo en el modo veterinario (nov 2026)
      if (esOperario() || !DB.animales.length) return '';
      var G = guacheraDatos(); if (!G.partos.length) return '';
      if (!state.gCr) state.gCr = +getP('gcr') || 60;
      var N = state.gCr, S = guacheraSemanas(G, N), cap = gNum(G.P.cap), fd = function (f) { return +f.slice(8, 10) + ' ' + A.MESES[+f.slice(5, 7) - 1]; };
      if (!S.length) return '';
      var vals = S.map(function (s) { return Math.round(s.v); }), pico = Math.max.apply(null, vals), iP = vals.indexOf(pico);
      var sobre = cap ? vals.map(function (v, i) { return v > cap ? i : -1; }).filter(function (i) { return i >= 0; }) : [];
      // gráfico semanal: barras rojas las semanas en que se pasa de la capacidad
      var W = 320, H = 150, padx = 4, n = S.length, gap = n > 30 ? 1.5 : 2.5, bw = (W - padx * 2 - gap * (n - 1)) / n, top = Math.max(pico, cap || 0) || 1, k = (H - 40) / top, base = H - 24, s = '', mAnt = null, xAnt = null;
      S.forEach(function (w, i) {
        var x = padx + i * (bw + gap), h = vals[i] * k, mal = cap && vals[i] > cap;
        if (h) s += '<rect class="' + (mal ? 'gbarm' : 'gbar') + '" x="' + x.toFixed(1) + '" y="' + (base - h).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="1"><title>Semana del ' + fd(w.f) + ': ' + vals[i] + ' terneras</title></rect>';
        var mm = w.f.slice(0, 7); if (mm !== mAnt && (xAnt == null || x - xAnt >= 20)) { mAnt = mm; xAnt = x; s += '<text class="mlbl" x="' + x.toFixed(1) + '" y="' + (H - 9) + '">' + A.MESES[+w.f.slice(5, 7) - 1] + '</text>'; }
      });
      if (iP >= 0 && pico) s += '<text class="mval" x="' + Math.min(W - 14, Math.max(10, padx + iP * (bw + gap) + bw / 2)).toFixed(1) + '" y="' + (base - pico * k - 4).toFixed(1) + '" text-anchor="middle">' + pico + '</text>';
      if (cap) { var yc = (base - cap * k).toFixed(1); s += '<line class="gcap" x1="' + padx + '" x2="' + (W - padx) + '" y1="' + yc + '" y2="' + yc + '"/><text class="gcapt" x="' + padx + '" y="' + (yc - 4) + '">capacidad ' + cap + '</text>'; }
      var chips = '<div class="secsel"><span>Crianza</span>' + [45, 60, 75].map(function (d) { return '<button class="fchip plain" data-gcr="' + d + '" aria-pressed="' + (N === d) + '">' + d + '</button>'; }).join('') + '<span>días</span></div>';
      var kp = '<div class="kpis kpis2"><div' + (sobre.length ? ' class="mal"' : '') + '><b>' + pico + '</b><span>Pico · semana del ' + fd(S[iP].f) + '</span></div>' +
        (cap ? '<div' + (sobre.length ? ' class="mal"' : ' class="ok"') + '><b>' + sobre.length + '</b><span>' + (sobre.length ? 'Semanas sobre ' + cap + ' · desde el ' + fd(S[sobre[0]].f) : 'Semanas sobre ' + cap + ' · no se pasa') + '</span></div>'
          : '<div><b>' + vals[0] + '</b><span>Hoy en la guachera</span></div>') + '</div>' +
        '<div class="kpis kpis2"><div><b>' + nf(Math.round(G.esp)) + '</b><span>Terneras esperadas · ' + G.partos.length + ' partos confirmados</span></div>' +
        '<div><b>' + (G.serv.length ? '~' : '') + nf(Math.round(G.esp + G.espS)) + '</b><span>' + (G.serv.length ? 'Posibles · si preñan las ' + G.serv.length + ' servidas sin tacto' : 'Posibles · no hay servidas sin tacto') + '</span></div></div>';
      // resumen del sexado de las vaquillonas
      var pc = function (v) { var x = gNum(v); return x == null ? '0%' : nf(x) + '%'; };
      var sx = !G.nQ ? '' : G.dedu ? 'de los servicios: ' + nf(Math.round(G.nQsx / Math.max(1, G.nQ - G.nQsin) * 100)) + '%' + (G.nQsin ? ' (' + G.nQsin + ' sin toro, a mano)' : '')
        : 'otoño ' + pc(G.P.so) + ' · inv ' + pc(G.P.si) + ' · prim ' + pc(G.P.sp);
      var fila = sx ? '<div class="gfila"><span>Vaquillonas con sexado</span><b>' + sx + '</b></div>' : '';
      var aj = state.gAj ? guacheraAjustes(G) : '';
      return '<section class="card guach"><h2>Proyección de guachera</h2>' + chips + kp +
        '<svg class="mchart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Terneras en la guachera por semana">' + s + '</svg>' +
        '<p class="cap">Hasta el ' + fd(S[S.length - 1].f) + ': lo que viene después todavía depende de vacas sin tacto.</p>' + fila +
        '<button class="despbtn" data-a="gaj" aria-expanded="' + !!state.gAj + '"><span>Ajustes del tambo</span><span class="chev">' + (state.gAj ? 'ocultar' : 'ver') + '</span></button>' + aj +
        '<details class="nota"><summary>Cómo se calcula</summary><p class="cap">Cada parto confirmado por tacto aporta una ternera esperada: probabilidad de hembra (semen sexado 0,90; convencional 0,48; carne 0) × (1 − pérdida de preñez) × (1 − mortalidad al parto). La ternera ocupa un lugar desde que nace hasta el día ' + N + '. Cada barra es la suma de las terneras esperadas nacidas en los ' + N + ' días anteriores a esa semana, más las hembras que ya nacieron. La baja de preñez del sexado no cuenta: ya son preñeces confirmadas. Posibles: las esperadas más las servidas sin tacto, como si todas quedaran preñadas del último servicio (parto a los ' + A.GEST + ' días), con la misma cuenta de hembras; es el máximo, no una predicción. Estaciones para el sexado de vaquillonas: otoño feb–may, invierno jun–ago, primavera sep–ene, según la fecha de parto.</p></details></section>';
    }
    function guacheraAjustes(G) {
      var P = G.P, inp = function (k, lbl, suf) { return '<label class="xnum">' + lbl + ' <input type="number" inputmode="decimal" min="0" max="' + (k === 'cap' ? 9999 : 100) + '" data-gp="' + k + '" value="' + esc(P[k] == null ? '' : P[k]) + '" placeholder="–"> ' + (suf || '') + '</label>'; };
      var h = '<div class="gaj">' + inp('cap', 'Capacidad de la guachera', 'lugares');
      if (G.nQ) {
        h += '<h3 class="vh3">Vaquillonas que paren con sexado</h3>';
        if (G.dedu && !G.nQsin) h += '<p class="gok">No hace falta: se calcula de los servicios (' + nf(Math.round(G.nQsx / G.nQ * 100)) + '% de las vaquillonas preñadas con sexado).</p>';
        else {
          if (G.dedu) h += '<p class="cap">Se usa solo para ' + G.nQsin + (G.nQsin === 1 ? ' parto' : ' partos') + ' de vaquillona sin toro identificado.</p>';
          h += inp('so', 'Otoño (feb–may)', '%') + inp('si', 'Invierno (jun–ago)', '%') + inp('sp', 'Primavera (sep–ene)', '%');
        }
      }
      if (G.nV) {
        h += '<h3 class="vh3">Vacas</h3>';
        if (G.dedu && !G.nVsin) h += '<p class="gok">No hace falta: el semen de las vacas se calcula de los servicios.</p>';
        else { if (G.dedu) h += '<p class="cap">Se usa solo para ' + G.nVsin + (G.nVsin === 1 ? ' parto' : ' partos') + ' de vaca sin toro identificado.</p>'; h += inp('sxv', 'Con sexado', '%') + inp('carv', 'Con carne', '%'); }
      }
      h += '<h3 class="vh3">Pérdidas</h3>' + inp('perd', 'Pérdida de preñez hasta el parto', '%') + inp('mort', 'Mortalidad al parto', '%');
      var T = Object.keys(G.toros).sort(function (a, b) { return G.toros[b].n - G.toros[a].n; });
      if (T.length) {
        h += '<h3 class="vh3">Toros de las preñadas</h3><p class="cap">Marcá los sexados y los de carne. Si hay al menos un sexado marcado, el sexado se calcula de los servicios y no hace falta el porcentaje.</p><div class="gtoros">' +
          T.map(function (t) { var tp = G.TM[t] || gAutoTipo(t) || 'n', x = G.toros[t]; return '<div class="gtoro"><span>' + esc(t) + '<small>' + x.n + (x.n === 1 ? ' preñez' : ' preñeces') + (x.q ? ' · ' + x.q + ' vaq.' : '') + '</small></span><span class="gtsel">' +
            [['n', 'Conv.'], ['s', 'Sexado'], ['c', 'Carne']].map(function (o) { return '<button class="fchip plain" data-gtoro="' + esc(t) + '" data-gt="' + o[0] + '" aria-pressed="' + (tp === o[0]) + '">' + o[1] + '</button>'; }).join('') + '</span></div>'; }).join('') + '</div>';
      }
      return h + '</div>';
    }
    /* ----- reproducción cada 21 días ----- */
    var PEVS = [40, 45, 50, 60];
    // espera voluntaria: la que eligió el veterinario para este tambo (queda guardada), si no la de la base, si no 45
    function pevActual() { return state.pev || +getP('pev') || (DB.config && DB.config.pev) || 45; }
    // por defecto: el primer servicio a una vaca (con al menos un parto) desde el 1 de mayo de la zafra; el productor lo puede cambiar
    // servicio todo el año (parición continua): no tiene 2 meses seguidos sin servicios en los últimos 12 meses
    // (la misma regla de Población). Dentro de Población no se usa, para no cambiar sus cuentas.
    var SCONT = { db: null, v: null }, POBCALC = false;
    function servTodoAnio() {
      if (SCONT.db === DB && SCONT.sel === String(DB.sel) && SCONT.f === DB.fecha) return SCONT.v;
      var ref = DB.fecha || today(), d12 = A.addDays(ref, -365), sm = {}, ts = 0, v = null;
      try { infLista().forEach(function (x) { (x.h.ev || []).forEach(function (e) { if (e[1] === 'S' && e[0] > d12 && e[0] <= ref && enSel(unidadEn(x, e[0]))) { var mm = +e[0].slice(5, 7); sm[mm] = (sm[mm] || 0) + 1; ts++; } }); }); } catch (e) { ts = 0; }
      if (ts >= 30) {
        var lim = Math.max(2, ts * 0.02), sin = [], run = 0;
        for (var mi = 1; mi <= 12; mi++) sin[mi] = (sm[mi] || 0) < lim;
        for (var m0 = 1; m0 <= 12; m0++) { if (!sin[m0] || sin[(m0 + 10) % 12 + 1]) continue; var kk = 0; while (kk < 12 && sin[(m0 - 1 + kk) % 12 + 1]) kk++; if (kk > run) run = kk; }
        v = run < 2;
      }
      SCONT = { db: DB, sel: String(DB.sel), f: DB.fecha, v: v };
      return v;
    }
    function esCont() { if (POBCORTE && POBCORTE.cont) return true; return !POBCALC && !POBCORTE && servTodoAnio() === true; }
    function iniZafra() {
      if (state.ini21def !== undefined && state.ini21def.db === DB && state.ini21def.pob === POBCALC) return state.ini21def.f;
      // parición continua (1/12/2026): la zafra va del 1 de enero al 31 de diciembre; en las primeras 3 semanas del año
      // todavía no cerró ningún ciclo, así que se muestra el año anterior
      if (esCont()) { var hc = DB.fecha || today(), yc = +hc.slice(0, 4); if (hc.slice(5) < '01-22') yc--; state.ini21def = { db: DB, f: yc + '-01-01', pob: POBCALC }; return state.ini21def.f; }
      var ref = DB.fecha || today(), y = +ref.slice(0, 4); if (ref.slice(5) < '05-01') y--;
      var prim = function (d0) {
        var best = null; if (!DB.hist) return null;
        DB.animales.map(function (a) { return DB.hist[a.rp]; }).concat((DB.bajas || []).map(function (b) { return DB.hist[b.key]; })).forEach(function (h) {
          if (!h || !h.pa || !h.pa.length || !h.ev) return; var p0 = h.pa[0][0];
          h.ev.forEach(function (e) { if (e[1] === 'S' && e[0] >= d0 && e[0] <= ref && e[0] > p0 && (!best || e[0] < best)) best = e[0]; });
        });
        return best;
      };
      // si todavía no hay servicios en esta zafra, la anterior
      var f = prim(y + '-05-01') || prim((y - 1) + '-05-01');
      state.ini21def = { db: DB, f: f, pob: POBCALC };
      return f;
    }
    function inicio21() {
      var f = state.ini21;
      if (!f) f = getP('ini21');
      if (!f) f = iniZafra();
      if (!f) { var h = today(), y = +h.slice(0, 4); if (h.slice(5) < '05-22') y--; f = y + '-05-22'; }
      return (state.ini21 = f);
    }
    function ini21Default() {
      try { localStorage.removeItem('libreta:ini21:' + TAMBOS.activo); if (TAMBOS.lista.length < 2) localStorage.removeItem('libreta:ini21'); } catch (e) {}
      state.ini21 = null; render();
    }
    function SRC() { return DB.origen === 'fosapp' ? 'FOSAPP' : DB.origen === 'sigea' ? 'SIGEA' : DB.origen === 'dhm' ? 'DHM' : DB.origen === 'delpro' ? 'DelPro' : 'SysCaw'; }
    function SRCbase() { return DB.origen === 'fosapp' ? 'respaldo FOSAPP' : DB.origen === 'sigea' ? 'respaldo SIGEA' : DB.origen === 'dhm' ? 'respaldo DHM' : DB.origen === 'delpro' ? 'respaldo DelPro' : 'respaldo SysCaw'; }
    function esVacia(c) { var x = DB.codes && DB.codes[c]; return !!x && x[2] === '1' && !/^(evnor|evol)/i.test(x[0] || ''); }
    function esPren(c) { var x = DB.codes && DB.codes[c]; return !!x && (x[2] != null ? x[2] === '2' : /^pr(e|ñ)/i.test(x[0] || '')); }
    // preñez que llegó a parto: los ciclos de 21 días de una temporada ya parida, sin usar tactos. La concepción sale del
    // parto siguiente (el servicio que cae a 283 ± 15 días, o el parto menos 283 si no hay servicio, como con toro). Un servicio
    // sin parto 300 días después, con la vaca todavía en el tambo, cuenta como fallado; si la vaca salió antes, no se sabe.
    // Solo ciclos que terminaron 300 días o más antes de la fecha del respaldo. Las preñeces perdidas y las vacas vendidas
    // preñadas cuentan como no preñadas: da unos puntos menos que la tasa con tacto (entre 4 y 5 puntos de mediana en la población).
    function prenPartos(an, ini, fin, pev, ref) {
      var anP = an.map(function (x) {
        var h = x.h; if (!h) return x;
        var pa = h.pa || [], neg = [];
        (h.ev || []).forEach(function (e) {
          if (e[1] !== 'S') return;
          var np = null; pa.forEach(function (p) { if (p[0] > e[0] && !np) np = p; });
          if (np && Math.abs(A.diffDays(np[0], A.addDays(e[0], A.GEST))) <= 20) return;
          var lim = A.addDays(e[0], 300);
          if ((np && np[0] <= lim) || lim > ref || (x.salida && x.salida < lim)) return;
          neg.push([A.addDays(e[0], 35), '__vacia__']);
        });
        var h2 = {}; for (var k in h) h2[k] = h[k]; h2.ta = neg;
        return { rp: x.rp, h: h2, salida: x.salida, desc: x.desc };
      });
      var C = A.ciclos21(anP, esPren, ini, pev, fin), T = { aptas: 0, serv: 0, pren: 0, n: 0, ini: ini, fin: null };
      C.forEach(function (c) { if (A.addDays(c.fin, 300) > ref) return; T.n++; T.fin = c.fin; T.aptas += c.aptas; T.serv += c.serv; T.pren += c.pren; });
      return T;
    }
    /* ----- Panel: primera pantalla del productor, 4 indicadores con semáforo ----- */
    function panelOK() { return DB.fuente === 'syscaw' && !!DB.hist && !esOperario(); }
    var PANC = { k: null, r: null };
    function finTemporada(ini) { var y = +ini.slice(0, 4), m = +ini.slice(5, 7) + 9; if (m > 12) { y++; m -= 12; } return A.addDays(y + '-' + pad2(m) + '-01', +ini.slice(8, 10) - 2); }
    // vacas preñadas y por preñar: foto del rodeo adulto (vacas en ordeñe y secas), igual que la libreta.
    // Por preñar: no preñadas, sin descarte programado y con la espera voluntaria cumplida.
    function rodeoPren(pev, ref) {
      var R = { P: 0, PP: 0, E: 0, DS: 0, vac: {} };
      DB.animales.forEach(function (a) {
        if (a.cat !== 'vaca' && a.cat !== 'seca') return;
        if (a.estado === 'prenada') { R.P++; return; }
        if (a.rech) { R.DS++; return; }
        if (a.pFecha && A.diffDays(ref, a.pFecha) < pev) { R.E++; return; }
        R.PP++; R.vac[a.rp] = true;
      });
      R.pct = R.P + R.PP ? R.P / (R.P + R.PP) * 100 : null;
      return R;
    }
    // la misma foto hace un año, con el historial: preñada si el último tacto después del parto dio preñada y no hubo servicio después
    function rodeoPrenHist(L, D, pev) {
      var P = 0, PP = 0;
      L.forEach(function (x) {
        var h = x.h; if (x.a.bFecha && x.a.bFecha <= D) return;
        var pa = (h.pa || []).filter(function (q) { return q[0] <= D; }); if (!pa.length || !enSel(unidadEn(x, D))) return;
        var p = pa[pa.length - 1][0], ta = (h.ta || []).filter(function (t) { return t[0] > p && t[0] <= D; }), lt = ta[ta.length - 1];
        if (lt && esPren(lt[1]) && !h.ev.some(function (e) { return e[1] === 'S' && e[0] > lt[0] && e[0] <= D; })) { P++; return; }
        if (x.a.dFecha && x.a.dFecha <= D) return;
        if (A.diffDays(D, p) < pev) return;
        PP++;
      });
      return P + PP ? P / (P + PP) * 100 : null;
    }
    function panelDatos() {
      var ini = inicio21(), pev = pevActual(), ref = DB.fecha || today();
      var k = (DB.guardada || 0) + '|' + (DB.sel ? DB.sel.join(',') : '') + '|' + DB.animales.length + '|' + ini + '|' + pev + '|' + ref + '|' + today();
      if (PANC.k === k) return PANC.r;
      var R = { ref: ref, ini: ini, fin: finTemporada(ini) };
      // 1) reproducción cada 21 días: último ciclo terminado (servicio) y último ciclo con resultados (concepción)
      if (ini <= ref) {
        var an = DB.animales.map(function (a) { return { h: DB.hist[a.rp], salida: null, desc: a.dFecha || (a.rech ? '0000' : null) }; })
          .concat((DB.bajas || []).map(function (b) { return { h: DB.hist[b.key], salida: b.bFecha, desc: b.dFecha || null }; }));
        var C = []; try { C = A.ciclos21(an, esPren, ini, pev, ref); } catch (e) { C = []; }
        C.forEach(function (c) { if (c.fin < ref && c.aptas >= 10) R.cs = { n: c.n, ini: c.ini, v: c.serv / c.aptas * 100, serv: c.serv, aptas: c.aptas }; });
        C.forEach(function (c) {
          var dn = c.sOk + c.sMal + c.sPend, dr = c.sOk + c.sMal, tact = c.cerrado && c.sPend <= dn * 0.1;
          if (tact ? dr >= 10 : dn >= 10) R.cc = { n: c.n, ini: c.ini, tact: tact, v: (tact ? c.sOk / dr : (c.sOk + c.sPend) / dn) * 100, ok: tact ? c.sOk : c.sOk + c.sPend, de: tact ? dr : dn };
        });
      }
      // 2) vacas preñadas y por preñar hoy, y el % preñadas de hace un año
      var L = infLista();
      R.pr = rodeoPren(pev, ref);
      var refA = (+ref.slice(0, 4) - 1) + ref.slice(4);
      // contra el promedio de los 2 años anteriores (mismo día); si el historial no llega a 2 años, contra hace un año
      // (la foto de hace 2 años necesita historial completo desde un año antes: las bajas viejas traen solo sus últimos partos)
      var refB = (+ref.slice(0, 4) - 2) + ref.slice(4), dH = DB.desdeHist != null ? DB.desdeHist : A.addDays(ref, -730), vA = [];
      [refA, refB].forEach(function (d, i) { if (i === 0 ? d >= dH : (dH === '0000' || d >= A.addDays(dH, 365))) { var v = rodeoPrenHist(L, d, pev); if (v != null) vA.push(v); } });
      if (vA.length) { R.prA = vA.reduce(function (a, b) { return a + b; }, 0) / vA.length; R.prAn = vA.length; R.prAv = vA; }
      // 3) último diagnóstico de gestación (tacto) cargado, y vacas y vaquillonas pendientes de tacto
      // último día de tacto real: al menos 5 vacas en ordeñe tactadas ese día (no cuentan vaquillonas, secas ni diagnósticos sueltos
      // como un aborto cargado en la tabla de tactos)
      var UT = ultTactoVacas(ref); R.ultTactoN = UT.n; R.ultTacto = UT.f;
      try { R.nTactar = A.tareas(DB.animales.filter(function (a) { return a.cat === 'vaca'; }), today(), 30).tactar.length; } catch (e) { R.nTactar = null; }
      // 4) leche: litros por vaca del último mes con control, contra el mismo mes del año anterior
      var E = evolucion('lv'), u = E && E.meses[E.meses.length - 1];
      if (u && u.cur != null) R.le = { v: u.cur, prev: u.prev, mes: u.label, anio: u.anio };
      PANC = { k: k, r: R };
      return R;
    }
    var SEM = { v: 'ok', a: 'at', r: 'mal', g: 'nd' };
    // Panel en tablero 2×2: un número grande por indicador, semáforo y una línea de comparación; arriba, el resumen de lo que hay que revisar
    function panelHTML() {
      var R = panelDatos(), n0 = function (x) { return x == null ? '–' : nf(Math.round(x)); }, p0 = function (x) { return x == null ? '–' : Math.round(x) + '%'; };
      var MESL = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'setiembre', 'octubre', 'noviembre', 'diciembre'];
      var avisos = [];
      var tile = function (sem, act, tit, v, l, d, dsem) {
        var c = SEM[sem];
        return '<button class="ptile ' + c + '" data-pan="' + act + '" aria-label="' + tit + '"><span class="pth">' + tit + '</span><i class="pdot" aria-hidden="true"></i>' +
          '<b class="pv">' + v + '</b><span class="pl">' + l + '</span>' + (d ? '<span class="pd ' + SEM[dsem || sem] + '">' + d + '</span>' : '') + '</button>';
      };
      var flecha = function (x) { return x >= 0 ? '▲ +' : '▼ '; };
      // 1) reproducción cada 21 días
      var enT = R.ini <= R.ref && R.ref <= R.fin, t1;
      if (R.ini > R.ref || (!R.cs && !R.cc)) t1 = tile('g', 'rep', 'Reproducción 21 días', '–', 'Sin ciclos con datos todavía', 'Inicio: ' + A.fmt(R.ini).slice(0, 5));
      else {
        var sv = R.cs ? R.cs.v : null, cv = R.cc ? R.cc.v : null;
        var mal = (sv != null && sv < 50) || (cv != null && cv < 40), at = (sv != null && sv < 60) || (cv != null && cv < 45);
        var sem = !enT ? 'g' : mal ? 'r' : at ? 'a' : 'v', cn = R.cc && !R.cc.tact ? 'Concep. máx.' : 'Concepción';
        if (enT && mal) avisos.push(['mal', 'Revisá Tasas cada 21 días: ' + [sv != null && sv < 50 ? 'servicio ' + p0(sv) + ' en el ciclo ' + R.cs.n : '', cv != null && cv < 40 ? cn.toLowerCase() + ' ' + p0(cv) + ' en el ciclo ' + R.cc.n : ''].filter(Boolean).join(' y ')]);
        t1 = tile(sem, 'rep', 'Reproducción 21 días', p0(sv), 'Tasa de servicio' + (R.cs ? ' · ciclo ' + R.cs.n : ''),
          cv != null ? cn + ' ' + p0(cv) + (R.cc.n !== (R.cs && R.cs.n) ? ' · ciclo ' + R.cc.n : '') : (enT ? '' : 'Temporada terminada'));
      }
      // 2) leche por vaca
      var t2;
      // tambo guardado con una versión anterior a la v31 (sin el resumen de controles del tambo) pero con controles por vaca:
      // hay que volver a cargar el respaldo
      var viejo = DB.ctrls === undefined && (DB.todos || DB.animales || []).some(function (a) { return a.pr && a.pr.length; });
      if (!R.le) t2 = tile('g', 'leche', 'Leche por vaca', '–', viejo ? 'Volvé a cargar el respaldo de ' + SRC() + ' para ver la leche' : 'Sin controles lecheros', '');
      else {
        var d4 = R.le.prev ? (R.le.v / R.le.prev - 1) * 100 : null, s4 = d4 == null ? 'g' : d4 <= -10 ? 'r' : d4 <= -5 ? 'a' : 'v';
        if (s4 === 'r') avisos.push(['mal', 'Leche por vaca ' + nf(Math.abs(d4), 0) + '% abajo del año anterior']);
        t2 = tile(s4, 'leche', 'Leche por vaca', nf(R.le.v, 1) + '<small> L</small>', MESL[A.MESES.indexOf(R.le.mes)].replace(/^./, function (c) { return c.toUpperCase(); }) + ' ' + R.le.anio,
          d4 == null ? '' : flecha(d4) + nf(d4, 0) + '% vs ' + R.le.mes + ' ' + (R.le.anio - 1));
      }
      // 3) vacas preñadas
      var t3, P = R.pr;
      if (P.P + P.PP === 0) t3 = tile('g', 'ptvac', 'Vacas preñadas', '–', 'Sin vacas para contar', '');
      else {
        var d2 = R.prA != null && P.pct != null ? P.pct - R.prA : null, s2 = d2 == null ? 'g' : d2 <= -10 ? 'r' : d2 <= -5 ? 'a' : 'v';
        var cA = R.prAn === 2 ? 'el promedio de los 2 años anteriores' : 'hace un año';
        if (s2 === 'r') avisos.push(['mal', 'Vacas preñadas: ' + nf(Math.abs(Math.round(d2))) + ' puntos menos que ' + cA]);
        t3 = tile(s2, 'ptvac', 'Vacas preñadas', p0(P.pct), n0(P.P) + ' preñadas · ' + n0(P.PP) + ' por preñar',
          d2 == null ? '' : flecha(d2) + nf(Math.round(d2)) + (R.prAn === 2 ? ' pts vs prom. 2 años' : ' pts vs hace un año'));
      }
      // 4) último diagnóstico: amarillo desde 21 días, rojo con más de 30
      var t4;
      if (!R.ultTacto) t4 = tile('g', 'tactar', 'Último tacto', '–', 'Sin tactos de vacas en ordeñe', '');
      else {
        var dt = A.diffDays(today(), R.ultTacto), s3 = dt > 30 ? 'r' : dt >= 21 ? 'a' : 'v';
        if (dt >= 21) avisos.push([s3 === 'r' ? 'mal' : 'at', 'Pasaron ' + dt + ' días desde el último tacto: coordiná la visita para el diagnóstico']);
        t4 = tile(s3, 'tactar', 'Último tacto', dt + '<small> ' + (dt === 1 ? 'día' : 'días') + '</small>', 'Desde el ' + A.fmt(R.ultTacto).slice(0, 5) + (R.ultTactoN ? ' · ' + R.ultTactoN + ' vacas' : ''),
          R.nTactar != null ? n0(R.nTactar) + ' para tactar' : '');
      }
      var hayMal = avisos.some(function (x) { return x[0] === 'mal'; });
      var res = avisos.length
        ? '<div class="pres ' + (hayMal ? 'mal' : 'at') + '" role="alert"><span class="pri" aria-hidden="true">⚠</span><div><b>' + (avisos.length === 1 ? '1 indicador para revisar' : avisos.length + ' indicadores para revisar') + '</b>' + avisos.map(function (x) { return '<span>' + x[1] + '</span>'; }).join('') + '</div></div>'
        : '<div class="pres ok"><span class="pri" aria-hidden="true">✓</span><div><b>Todo en orden</b><span>Los indicadores están bien.</span></div></div>';
      var sanBtn = sanPanelHTML();
      return '<h1 class="ptitle">Panel</h1>' + res + '<div class="panel">' + t1 + t2 + t3 + t4 + '</div>' + sanBtn +
        '<p class="cap">Según ' + SRC() + ' del ' + A.fmt(R.ref) + '. Tocá un cuadro para ver el detalle. Reproducción: tasa de servicio del último ciclo terminado y concepción del último ciclo con resultados (la máxima si todavía no está tactado); en rojo con servicio menor a 50% o concepción menor a 40%, en amarillo con menos de 60% o 45%. Leche: litros por vaca en ordeñe del último mes con control, contra el mismo mes del año anterior (amarillo 5% menos, rojo 10% menos). Vacas preñadas: vacas en ordeñe y secas preñadas sobre las preñadas más las por preñar (sin descarte y con la espera voluntaria cumplida' + (P.E || P.DS ? '; aparte quedan ' + [P.E ? P.E + ' en espera' : '', P.DS ? P.DS + ' vacías con descarte' : ''].filter(Boolean).join(' y ') : '') + '), contra el promedio del mismo día de los 2 años anteriores' + (R.prAv && R.prAv.length === 2 ? ' (' + R.prAv.map(function (v) { return p0(v); }).join(' y ') + ')' : R.prAv ? ' (con historial de un solo año: ' + p0(R.prAv[0]) + ')' : '') + ' (amarillo 5 puntos menos, rojo 10). Último tacto: último día en que se tactaron 5 vacas en ordeñe o más (no cuentan vaquillonas, secas ni registros sueltos, como un aborto cargado como tacto); amarillo desde 21 días, rojo con más de 30.</p>';
    }
    // Celos perdidos: días entre un celo o servicio y el siguiente de cada animal en la temporada (mismo inicio que los ciclos de 21 días).
    // 17 a 24 días: ciclo normal; 25 a 60 días: celo no detectado; más de 60, aparte.
    /* ----- Tactos de la zafra: cada visita de tacto con su % de preñez; al tocar una, el detalle (nov 2026) ----- */
    function tactosZafraHTML() {
      if (!DB.hist || esOperario()) return '';
      var ini = inicio21(), ref = DB.fecha || today(); if (ini > ref) return '';
      // vacía = diagnóstico de tacto vacía (no cuenta ciclando, apta, anestro ni sucia, que no son diagnósticos de preñez)
      var vac = function (c) { return esVacia(c) && /^vac/i.test(codeName(c)); };
      var dias = {};
      infLista().forEach(function (x) {
        (x.h.ta || []).forEach(function (t) {
          if (t[0] < ini || t[0] > ref || !enSel(unidadEn(x, t[0]))) return;
          var vq = !(x.h.pa || []).some(function (p) { return p[0] < t[0]; });
          (dias[t[0]] = dias[t[0]] || []).push({ c: t[1], dr: t[2] || null, vq: vq });
        });
      });
      // una visita puede llevar dos días seguidos: se juntan; las fechas con menos de 5 tactos no son una recorrida
      var V = [];
      Object.keys(dias).sort().forEach(function (d) {
        var u = V[V.length - 1];
        if (u && A.diffDays(d, u.hasta) <= 1) { u.L = u.L.concat(dias[d]); u.hasta = d; } else V.push({ f: d, hasta: d, L: dias[d] });
      });
      V = V.filter(function (v) { return v.L.length >= 5; });
      if (!V.length) return '';
      var tp = 0, tv = 0;
      V.forEach(function (v) {
        v.p = v.L.filter(function (o) { return esPren(o.c); }).length; v.v = v.L.filter(function (o) { return vac(o.c); }).length;
        v.pct = v.p + v.v >= 5 ? v.p / (v.p + v.v) * 100 : null; tp += v.p; tv += v.v;
      });
      var media = tp + tv ? tp / (tp + tv) * 100 : null, sel = state.tzSel;
      var filas = V.map(function (v) {
        var bajo = v.pct != null && media != null && v.pct < media - 5, abierto = sel === v.f;
        var row = '<button class="tzr" data-a="tzsel" data-tzf="' + v.f + '" aria-expanded="' + abierto + '"><span class="tzf">' + A.fmt(v.f).slice(0, 5) + '</span><span class="tzn">' + nf(v.L.length) + '</span>' +
          '<span class="tzb">' + (v.pct != null ? '<i style="width:' + Math.round(v.pct) + '%"' + (bajo ? ' class="bajo"' : '') + '></i>' : '') + '</span><b class="tzp">' + (v.pct != null ? nf(v.pct) + '%' : '–') + '</b></button>';
        if (!abierto) return row;
        var R = {}, tr = {}, nTr = 0, nVq = 0;
        v.L.forEach(function (o) { var n = esPren(o.c) ? 'Preñadas' : vac(o.c) ? 'Vacías' : codeName(o.c); R[n] = (R[n] || 0) + 1; if (o.dr) { nTr++; tr[o.dr] = (tr[o.dr] || 0) + 1; } if (o.vq) nVq++; });
        var orden = Object.keys(R).sort(function (a, b) { return (b === 'Preñadas') - (a === 'Preñadas') || (b === 'Vacías') - (a === 'Vacías') || R[b] - R[a]; });
        var det = orden.map(function (n) { var al = n !== 'Preñadas' && n !== 'Vacías' && tacAlerta(n); return '<span' + (al ? ' class="alr"' : '') + '>' + esc(n) + ' <b>' + nf(R[n]) + '</b></span>'; }).join('');
        var trt = nTr ? '<p class="tzt">Tratadas <b>' + nf(nTr) + '</b>: ' + Object.keys(tr).sort(function (a, b) { return tr[b] - tr[a]; }).map(function (k) { return esc(k) + ' ' + nf(tr[k]); }).join(' · ') + '</p>' : '<p class="tzt">Sin tratamientos anotados.</p>';
        return row + '<div class="tzd"><p class="cap" style="margin:0 0 6px">' + (v.hasta !== v.f ? A.fmt(v.f) + ' y ' + A.fmt(v.hasta) : A.fmt(v.f)) + ' · ' + nf(v.L.length) + ' tactadas' + (nVq ? ' (' + nVq + (nVq === 1 ? ' vaquillona)' : ' vaquillonas)') : '') + '</p><div class="tzc">' + det + '</div>' + trt + '</div>';
      }).join('');
      return '<section class="card"><h2>Tactos de la zafra</h2>' +
        '<div class="tzh"><span class="tzf">Fecha</span><span class="tzn">Tact.</span><span></span><span class="tzp">Preñez</span></div>' + filas +
        '<p class="cap" style="margin-top:8px">Preñez del tacto: preñadas sobre las diagnosticadas preñadas o vacías ese día' + (media != null ? ' (promedio de la zafra ' + nf(media) + '%; en ámbar, más de 5 puntos por debajo)' : '') + '. Tocá un tacto para ver el detalle.</p></section>';
    }
    function celosPerdidosHTML() {
      if (!DB.hist) return '';
      var ini = inicio21(), ref = DB.fecha || today(); if (ini > ref) return '';
      // último tacto: el día más reciente con 5 vacas o más tactadas en ordeñe (como el Panel)
      var porDia = {}, ut = null;
      DB.animales.forEach(function (a) { var h = DB.hist[a.rp]; if (!h || !h.ta) return; h.ta.forEach(function (t) { if (t[0] > ref) return; var lp = null; (h.pa || []).forEach(function (p) { if (p[0] < t[0]) lp = p; }); if (!lp || (lp[5] && lp[5] <= t[0])) return; porDia[t[0]] = (porDia[t[0]] || 0) + 1; }); });
      Object.keys(porDia).forEach(function (d) { if (porDia[d] >= 5 && (!ut || d > ut)) ut = d; });
      var vista = state.cpVista || 'tacto'; if (vista === 'tacto' && !ut) vista = 'zafra';
      var corte = vista === 'tacto' ? ut : null;
      // 17 a 24 días = ciclo normal; 25 a 60 = celo no detectado (todo cuenta como falla de detección); más de 60, aparte
      var B = [['Menos de 17 días', function (d) { return d < 17; }], ['17 a 24 días (ciclo normal)', function (d) { return d >= 17 && d <= 24; }],
        ['25 a 60 días (celo no detectado)', function (d) { return d >= 25 && d <= 60; }, 1], ['Más de 60 días', function (d) { return d > 60; }]];
      var cnt = B.map(function () { return [0, 0]; }), tot = [0, 0], perd = [], vacas = {};
      var an = DB.animales.map(function (a) { return { a: a, h: DB.hist[a.rp] }; }).concat((DB.bajas || []).map(function (b) { return { a: b, h: DB.hist[b.key], baja: true }; }));
      an.forEach(function (x) {
        var h = x.h; if (!h || !h.ev) return;
        var E = h.ev.filter(function (e) { return (e[1] === 'S' || e[1] === 'C') && e[0] >= ini && e[0] <= ref; });
        for (var i = 1; i < E.length; i++) {
          var e1 = E[i - 1][0], e2 = E[i][0], d = A.diffDays(e2, e1); if (d <= 1) continue;
          if ((h.pa || []).some(function (p) { return p[0] > e1 && p[0] <= e2; })) continue; // parto en el medio: otra lactancia
          if (!(h.pa || []).some(function (p) { return p[0] <= e1; })) continue; // vaquillonas (lactancia 0) no
          if (corte && e2 <= corte) continue; // desde el último tacto: las que repitieron después de la visita
          var q = 0;
          tot[q]++;
          B.forEach(function (b, k) { if (b[1](d)) { cnt[k][q]++; if (b[2]) { perd.push({ x: x, e1: E[i - 1], e2: E[i], d: d, q: q, n: b[2] }); vacas[(x.baja ? 'b' : '') + (x.a.key || x.a.rp)] = 1; } } });
        }
      });
      if (vista === 'zafra' && tot[0] < 10) return '';
      var nP = cnt[2][0] + cnt[2][1], nN = cnt[1][0] + cnt[1][1], T = tot[0] + tot[1], pc = function (n, d) { return d ? nf(n / d * 100, 1) + '%' : '–'; };
      CLAVE['Celos perdidos'] = 'ciclo normal (17 a 24 días) ' + pc(nN, tot[0] + tot[1]) + ' · celo no detectado (25 a 60 días) ' + nP + ' intervalos (' + pc(nP, T) + ' de ' + T + ') · ' + Object.keys(vacas).length + ' animales';
      var hayQ = false;
      var filas = B.map(function (b, k) { return '<tr' + (b[2] ? ' class="cpk"' : '') + '><td>' + b[0] + '</td><td>' + nf(cnt[k][0]) + ' <small>' + pc(cnt[k][0], tot[0]) + '</small></td>' + (hayQ ? '<td>' + nf(cnt[k][1]) + ' <small>' + pc(cnt[k][1], tot[1]) + '</small></td>' : '') + '</tr>'; }).join('') +
        '<tr class="sep"><td><b>Total intervalos</b></td><td><b>' + nf(tot[0]) + '</b></td>' + (hayQ ? '<td><b>' + nf(tot[1]) + '</b></td>' : '') + '</tr>';
      var L = perd.filter(function (p) { return !p.x.baja; }).sort(function (a, b) { var x = String(a.x.a.rp), y = String(b.x.a.rp), nx = parseInt(x, 10), ny = parseInt(y, 10); return (nx - ny) || x.localeCompare(y) || (a.e2[0] < b.e2[0] ? 1 : -1); }); // por caravana
      var ab = !!state.abiertas.cperd, lista = L.slice(0, ab ? L.length : 8).map(function (p) {
        var t = function (e) { return (e[1] === 'C' ? 'Celo ' : 'Serv. ') + A.fmt(e[0]).slice(0, 5); };
        return rowHTML(p.x.a, { right: '<span class="when late">' + p.d + ' días</span>', sub: t(p.e1) + ' → ' + t(p.e2) });
      }).join('') + (L.length > 8 ? '<button class="btn more" data-a="ver" data-k="cperd">' + (ab ? 'Ver menos' : 'Ver las ' + L.length) + '</button>' : '');
      return '<section class="card"><h2>Celos perdidos</h2>' +
        '<div class="filters cpv">' + [['tacto', 'Desde el último tacto'], ['zafra', 'Toda la zafra']].map(function (v) { return '<button class="fchip plain" data-cpv="' + v[0] + '" aria-pressed="' + (vista === v[0]) + '"' + (v[0] === 'tacto' && !ut ? ' disabled' : '') + '>' + v[1] + '</button>'; }).join('') + '</div>' +
        '<p class="secnote" style="margin:6px 0 0">' + (vista === 'tacto' ? 'Repeticiones después del tacto del ' + A.fmt(ut) + '.' : 'Toda la zafra, desde el ' + A.fmt(ini) + '.') + ' Solo vacas (sin vaquillonas).</p>' +
        (T ? '' : '<p class="hint">Todavía no hay repeticiones después del último tacto.</p>') + '<div class="kpis kpis2"><div><b>' + pc(nN, T) + '</b><span>Ciclo normal (17 a 24 días) · ' + nN + ' de ' + T + '</span></div><div><b>' + pc(nP, T) + '</b><span>Celo no detectado (25 a 60 días) · ' + nP + ' de ' + T + ' · ' + Object.keys(vacas).length + ' vacas</span></div></div>' +
        '<table class="tbl"><thead><tr><th>Días entre celos o servicios</th><th>Vacas</th>' + (hayQ ? '<th>Vaquill.</th>' : '') + '</tr></thead><tbody>' + filas + '</tbody></table>' +
        (L.length ? '<h3 class="vh3">Celo no detectado (25 a 60 días)</h3>' + lista : '') +
        '<details class="nota"><summary>Cómo se calcula</summary><p class="cap">Zafra: desde el ' + A.fmt(ini) + ' (el mismo inicio de los ciclos de 21 días) hasta el ' + A.fmt(ref) + '. Desde el último tacto: solo los celos o servicios después del tacto' + (ut ? ' del ' + A.fmt(ut) : '') + ' (el día más reciente con 5 vacas o más tactadas en ordeñe), contando los días desde el celo o servicio anterior. Solo vacas: las vaquillonas (lactancia 0) no entran. Para cada vaca, los días entre un celo o servicio y el siguiente, sin parto en el medio; también cuentan las vacas que después se vendieron o murieron (no van en la lista). De 17 a 24 días es un ciclo normal: el celo siguiente se vio a tiempo. De 25 a 60 días cuenta todo como celo no detectado (uno o más celos que no se vieron o no se anotaron). Más de 60 días va aparte.</p></details></section>';
    }
    /* ----- ¿Por qué? de cada ciclo de 21 días (solo veterinario): color del ciclo y 4 o 5 causas ----- */
    function cicloColor(c) {
      var dn = c.sOk + c.sMal + c.sPend, mx = dn ? (c.sOk + c.sPend) / dn * 100 : null, dr = c.sOk + c.sMal, cr = dr ? c.sOk / dr * 100 : null;
      var tact = c.cerrado && c.sPend <= dn * 0.1, tc = tact ? cr : mx, ts = c.aptas ? c.serv / c.aptas * 100 : null;
      var corre = c.fin > (DB.fecha || today());
      var col = ts == null || corre ? 'eq' : ts < 50 || (tc != null && tc < 40) ? 'mal' : ts < 60 || (tc != null && tc < 45) ? 'at' : 'ok';
      return { col: col, ts: ts, tc: tc, tact: tact, dn: dn, dr: dr, corre: corre };
    }
    function cicloPqHTML(c, svs, hab) {
      var K = cicloColor(c), D = c.det || [], P = [], pc = function (n, d) { return d ? Math.round(n / d * 100) : 0; };
      var pr = D.filter(function (v) { return v.pri; }), mu = D.filter(function (v) { return !v.pri; });
      var lista = function (V) { var r = V.map(function (v) { return v.rp; }).sort(function (a, b) { return (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0) || (a < b ? -1 : 1); }); return r.length ? '<details class="c21car"><summary>Ver caravanas</summary><p>' + r.map(esc).join(' · ') + '</p></details>' : ''; };
      var dos = function (fn) { var a = pr.filter(fn).length, b = mu.filter(fn).length; return { a: a, b: b, pa: pc(a, pr.length), pb: pc(b, mu.length) }; };
      // 1) tasa de servicio
      if (K.ts != null) {
        var sP = dos(function (v) { return v.sv; });
        P.push({ c: K.ts < 50 ? 'mal' : K.ts < 60 ? 'at' : 'ok', t: 'Tasa de servicio ' + Math.round(K.ts) + ' %', x: 'se sirvieron ' + c.serv + ' de ' + c.aptas + ' vacas aptas' + (pr.length >= 5 && mu.length >= 5 ? ' (primíparas ' + sP.pa + ' %, multíparas ' + sP.pb + ' %)' : '') + '.' });
      }
      // 2) no se alzaron: aptas sin ningún celo ni servicio desde el parto
      var NA = D.filter(function (v) { return !v.sv && !v.alzo; });
      if (NA.length) {
        var nP = dos(function (v) { return !v.sv && !v.alzo; }), r = NA.length / (c.aptas || 1);
        P.push({ c: r >= 0.15 ? 'mal' : r >= 0.05 ? 'at' : 'ok', t: 'No se alzaron', x: NA.length + (NA.length === 1 ? ' vaca apta' : ' vacas aptas') + ' sin ningún celo ni servicio desde el parto: ' + nP.a + ' primíparas (' + nP.pa + ' % de las primíparas aptas) y ' + nP.b + ' multíparas (' + nP.pb + ' %).' + (nP.pa >= nP.pb + 10 && nP.a >= 3 ? ' Se concentra en las de primera lactancia.' : nP.pb >= nP.pa + 10 && nP.b >= 3 ? ' Se concentra en las multíparas.' : ''), l: lista(NA) });
      }
      // 3) celos perdidos: ya habían mostrado celo y no se sirvieron, o vacías al tacto sin haber repetido
      var CP = D.filter(function (v) { return !v.sv && v.alzo; }), VS = D.filter(function (v) { return v.vsr; });
      if (CP.length || VS.length) {
        var r2 = (CP.length + VS.length) / (c.aptas || 1);
        P.push({ c: r2 >= 0.2 ? 'mal' : r2 >= 0.1 ? 'at' : 'ok', t: 'Celos perdidos', x: (CP.length ? CP.length + (CP.length === 1 ? ' vaca que ya había mostrado celo no se sirvió' : ' vacas que ya habían mostrado celo no se sirvieron') + ' en el ciclo' : '') + (CP.length && VS.length ? ', y ' : '') + (VS.length ? VS.length + (VS.length === 1 ? ' dio vacía' : ' dieron vacías') + ' al tacto sin haber repetido celo' : '') + '.', l: lista(CP.concat(VS.filter(function (v) { return CP.indexOf(v) < 0; }))) });
      }
      // 4) concepción: contra la habitual, por categoría y el toro o inseminador que más baja
      var S = svs.filter(function (s) { return s.r === 'ok' || s.r === 'mal' || (!K.tact && s.r === 'pend'); });
      if (K.tc != null && S.length) {
        var okf = function (s) { return s.r !== 'mal'; }, cc = function (L) { var d = K.tact ? L.filter(function (s) { return s.r !== 'pend'; }) : L; return d.length ? pc(d.filter(okf).length, d.length) : null; };
        var sp = S.filter(function (s) { return s.pri; }), sm = S.filter(function (s) { return !s.pri; }), x = (K.tact ? '' : 'máxima ') + Math.round(K.tc) + ' %' + (hab != null ? ' (la habitual es ' + Math.round(hab) + ' %)' : '');
        if (sp.length >= 8 && sm.length >= 8) x += '; primíparas ' + cc(sp) + ' %, multíparas ' + cc(sm) + ' %';
        var peor = null;
        ['toro', 'ins'].forEach(function (f) {
          var G = {}; S.forEach(function (s) { var k = String(s[f] || '').trim(); if (k) (G[k] = G[k] || []).push(s); });
          Object.keys(G).forEach(function (k) { var v = cc(G[k]); if (G[k].length >= 6 && v != null && v <= K.tc - 15 && (!peor || v < peor.v)) peor = { f: f, k: k, v: v, n: G[k].length }; });
        });
        if (peor) x += '. ' + (peor.f === 'toro' ? 'El toro ' : 'El inseminador ') + peor.k + ' dio ' + peor.v + ' % en ' + peor.n + ' servicios';
        P.push({ c: K.tc < 40 ? 'mal' : K.tc < 45 ? 'at' : 'ok', t: 'Concepción', x: x + '.' });
      }
      // 5) servicios muy seguidos (menos de 18 días del anterior): celos mal detectados
      var cor = svs.filter(function (s) { return s.dp != null && s.dp < 18; });
      if (cor.length >= 3 && cor.length >= svs.length * 0.1) P.push({ c: cor.length >= svs.length * 0.2 ? 'mal' : 'at', t: 'Celos dudosos', x: cor.length + ' servicios a menos de 18 días del anterior: revisar la detección de celos.' });
      // como mucho 5 puntos: si sobran, salen primero los verdes; después de verde a rojo
      var ORD = { ok: 0, eq: 1, at: 2, mal: 3 };
      while (P.length > 5) { var iv = -1; P.forEach(function (q, i) { if (iv < 0 && q.c === 'ok') iv = i; }); P.splice(iv < 0 ? P.length - 1 : iv, 1); }
      P = P.map(function (q, i) { q.i = i; return q; }).sort(function (a, b) { return ORD[a.c] - ORD[b.c] || a.i - b.i; });
      var res = K.corre ? 'El ciclo todavía no terminó: los números van a cambiar.' : !c.cerrado ? 'Ciclo sin tactar del todo: todavía no se puede medir la preñez.'
        : K.col === 'ok' ? 'Preñez ' + pc(c.pren, c.aptas) + ' %: servicio y concepción en rango.'
        : (K.ts != null && K.ts < 60) && !(K.tc != null && K.tc < 45) ? 'Preñez ' + pc(c.pren, c.aptas) + ' %: la concepción está bien, faltó servir vacas.'
        : !(K.ts != null && K.ts < 60) ? 'Preñez ' + pc(c.pren, c.aptas) + ' %: se sirvió bien, pero quedaron pocas preñadas.'
        : 'Preñez ' + pc(c.pren, c.aptas) + ' %: fallan la tasa de servicio y la concepción.';
      return '<div class="c21pq ' + K.col + '"><div class="c21h"><b>¿Por qué ' + (K.col === 'ok' ? 'está en verde' : K.col === 'at' ? 'está en amarillo' : K.col === 'mal' ? 'está en rojo' : 'está en gris') + ' el ciclo ' + c.n + '? ' + VTAG + '</b><small>' + A.fmt(c.ini).slice(0, 5) + ' al ' + A.fmt(c.fin).slice(0, 5) + '</small></div><p class="c21res">' + res + '</p>' +
        P.map(function (q) { return '<div class="lln"><i class="ldot ' + q.c + '"></i><div><p><b>' + esc(q.t) + ':</b> ' + esc(q.x) + '</p>' + (q.l || '') + '</div></div>'; }).join('') + '</div>';
    }
    function ciclosPanelHTML(C, hab, habP) {
      if (!esVet() || esOperario() || !C.length) return '';
      var ab = state.cicloPq, sel = C.filter(function (c) { return c.n === ab; })[0];
      var cerr = C.filter(function (c) { return c.cerrado; });
      var habAnt = habP != null;
      if (habP == null && cerr.length) { var a0 = 0, p0 = 0; cerr.forEach(function (c) { a0 += c.aptas; p0 += c.pren; }); if (a0) habP = p0 / a0 * 100; }
      var n = C.length, W = 320, H = 150, mt = 20, mb = 20, bw = Math.min(30, (W - 8) / n * 0.72), paso = (W - 8) / n;
      var mx = Math.max(20, habP || 0); cerr.forEach(function (c) { var v = c.aptas ? c.pren / c.aptas * 100 : 0; if (v > mx) mx = v; }); mx *= 1.12;
      var Y = function (v) { return mt + (1 - v / mx) * (H - mt - mb); }, COL = { ok: 'var(--prenada)', at: 'var(--gold)', mal: 'var(--vacia)', eq: 'var(--bar)' };
      var g = '';
      if (habP != null) g += '<line x1="0" x2="' + W + '" y1="' + Y(habP).toFixed(1) + '" y2="' + Y(habP).toFixed(1) + '" stroke="var(--line)" stroke-width="1.5" stroke-dasharray="4 3"/><text class="mlbl" x="' + (W - 2) + '" y="' + (Y(habP) - 4).toFixed(1) + '" text-anchor="end">habitual ' + Math.round(habP) + '%</text>';
      C.forEach(function (c, i) {
        var K = cicloColor(c), x = 4 + paso * i + (paso - bw) / 2, cx = (x + bw / 2).toFixed(1), on = ab === c.n;
        g += '<g data-a="c21" data-n="' + c.n + '" role="button" tabindex="0" aria-pressed="' + on + '" style="cursor:pointer"><rect x="' + (4 + paso * i).toFixed(1) + '" y="0" width="' + paso.toFixed(1) + '" height="' + H + '" fill="transparent"/>';
        if (c.cerrado) {
          var v = c.aptas ? c.pren / c.aptas * 100 : 0, y = Y(v);
          g += '<rect x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(2, H - mb - y).toFixed(1) + '" rx="3" fill="' + COL[K.col] + '"' + (on ? ' stroke="var(--navy)" stroke-width="2.5"' : '') + '/><text class="val" x="' + cx + '" y="' + (y - 5).toFixed(1) + '" text-anchor="middle">' + Math.round(v) + '</text>';
        } else {
          var y2 = H - mb - 22;
          g += '<rect x="' + x.toFixed(1) + '" y="' + y2 + '" width="' + bw.toFixed(1) + '" height="22" rx="3" fill="none" stroke="' + COL[K.col] + '" stroke-width="' + (on ? 2.5 : 1.5) + '" stroke-dasharray="3 2"/>';
        }
        g += '<text class="mlbl" x="' + cx + '" y="' + (H - 5) + '" text-anchor="middle"' + (on ? ' style="font-weight:700;fill:var(--ink)"' : '') + '>' + c.n + '</text></g>';
      });
      return '<div class="c21"><h3 class="vh3">Preñez por ciclo</h3><p class="c21t">Tocá una barra para ver por qué está de ese color</p>' +
        '<svg class="bars" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Preñez por ciclo de 21 días">' + g + '</svg>' +
        '<p class="cap">Punteadas: ciclos sin tactar del todo o que todavía no terminaron. Verde, amarillo o rojo según la tasa de servicio y la concepción del ciclo.' + (habAnt ? ' <b>Habitual:</b> la preñez de los mismos ciclos de la temporada anterior (preñadas / aptas).' : '') + '</p>' +
        (sel ? cicloPqHTML(sel, C.svs.filter(function (s) { return s.c === sel.n; }), hab) : '') + '</div>';
    }
    function prenPartosHTML() {
      if (!esVet() || esOperario() || DB.fuente !== 'syscaw' || !DB.hist) return '';
      var ini = inicio21(), pev = pevActual(), ref = DB.fecha || today(), iniAnt = (+ini.slice(0, 4) - 1) + ini.slice(4);
      if (iniAnt < (DB.desdeHist != null ? DB.desdeHist : A.addDays(ref, -730))) return '';
      var finAnt = finTemporada(iniAnt); if (finAnt >= ini) finAnt = A.addDays(ini, -1);
      var an = DB.animales.map(function (a) { return { rp: a.rp, h: DB.hist[a.rp], salida: null, desc: a.dFecha || (a.rech ? '0000' : null) }; })
        .concat((DB.bajas || []).map(function (b) { return { rp: b.rp, h: DB.hist[b.key], salida: b.bFecha, desc: b.dFecha || null }; }));
      var T = prenPartos(an, iniAnt, finAnt, pev, ref);
      if (T.n < 3 || T.aptas < 30) return '';
      // la misma temporada con tacto, para comparar (solo los ciclos que la libreta da por cerrados con tacto)
      // (se arma hasta la fecha del respaldo para que cuenten los tactos posteriores al fin de la temporada)
      var CA = A.ciclos21(an, esPren, iniAnt, pev, ref), ta = 0, tp = 0, nt = 0;
      CA.forEach(function (c) { if (c.fin <= T.fin && c.cerrado) { nt++; ta += c.aptas; tp += c.pren; } });
      var p = function (n, d) { return d ? Math.round(n / d * 100) + '%' : '–'; };
      return '<section class="card"><h2>Preñez que llegó a parto ' + VTAG + '</h2>' +
        '<div class="kpis"><div><b>' + p(T.serv, T.aptas) + '</b><span>Tasa de servicio</span></div><div class="tp"><b>' + p(T.pren, T.aptas) + '</b><span>Preñez que llegó a parto</span></div>' +
        '<div><b>' + (nt === T.n && ta >= 30 ? p(tp, ta) : '–') + '</b><span>Tasa de preñez con tacto</span></div></div>' +
        '<p class="cap">Temporada anterior, del ' + A.fmt(T.ini) + ' al ' + A.fmt(T.fin) + ' (' + T.n + ' ciclos de 21 días ya paridos), armada solo con servicios, partos y bajas: sirve aunque se tacte poco. ' +
        'Las preñeces perdidas y las vacas vendidas preñadas cuentan como no preñadas, así que da unos puntos menos que la tasa con tacto (entre 4 y 5 puntos de mediana en la población).' +
        (nt === T.n && ta >= 30 ? '' : ' Con tacto no alcanza para calcularla en esos ciclos.') + '</p></section>';
    }
    function repHTML() {
      if (DB.fuente !== 'syscaw' || !DB.hist) return '';
      var ini = inicio21(), pev = pevActual(), ref = DB.fecha || today();
      var an = DB.animales.map(function (a) { return { rp: a.rp, h: DB.hist[a.rp], salida: null, desc: a.dFecha || (a.rech ? '0000' : null) }; })
        .concat((DB.bajas || []).map(function (b) { return { rp: b.rp, h: DB.hist[b.key], salida: b.bFecha, desc: b.dFecha || null }; }));
      var C = ini <= ref ? A.ciclos21(an, esPren, ini, pev, ref, esVet() && !esOperario()) : [];
      var p = function (n, d) { return d ? Math.round(n / d * 100) + '%' : '–'; };
      var T = { aptas: 0, serv: 0, pren: 0, sOk: 0, sMal: 0 }, nCerr = 0;
      C.forEach(function (c) { if (!c.cerrado) return; nCerr++; ['aptas', 'serv', 'pren', 'sOk', 'sMal'].forEach(function (k) { T[k] += c[k]; }); });
      // referencia: concepción promedio de la temporada anterior (mismo inicio, un año antes); si no hay, los ciclos cerrados de esta
      var iniAnt = (+ini.slice(0, 4) - 1) + ini.slice(4), hab = null, habTxt = '', habP = null;
      if (iniAnt >= (DB.desdeHist != null ? DB.desdeHist : A.addDays(ref, -730))) {
        var CA = A.ciclos21(an, esPren, iniAnt, pev, A.addDays(ini, -1)), ok = 0, mal = 0, na = 0;
        CA.svs.forEach(function (s) { if (s.r === 'ok') ok++; else if (s.r === 'mal') mal++; });
        if (ok + mal >= 30) { hab = ok / (ok + mal) * 100; habTxt = 'temporada ' + A.fmt(iniAnt).slice(-4); }
        // preñez habitual: los mismos ciclos de la temporada anterior (si van 7 ciclos cerrados, los ciclos 1 a 7),
        // para no diluirla con los ciclos de verano y otoño sin servicios
        var nAct = C.filter(function (c) { return c.cerrado; }).length || C.length;
        var apA = 0, prA = 0; CA.forEach(function (c) { if (c.cerrado && c.n <= nAct) { apA += c.aptas; prA += c.pren; } }); if (apA >= 100) habP = prA / apA * 100;
      }
      if (hab == null && T.sOk + T.sMal) { hab = T.sOk / (T.sOk + T.sMal) * 100; habTxt = 'los ciclos cerrados de esta temporada'; }
      var hayRojo = false;
      // el aviso de cada ciclo en rojo aparece solo al tocarlo, debajo de su fila
      var filas = C.map(function (c) {
        // ciclo cerrado: la alerta va en la concepción real; ciclo en curso: en la concepción máxima
        var dn = c.sOk + c.sMal + c.sPend, mx = dn ? (c.sOk + c.sPend) / dn * 100 : null, dr = c.sOk + c.sMal, cr = dr ? c.sOk / dr * 100 : null;
        // tactado: ciclo cerrado y como mucho un 10% de sus servicios sin resultado de tacto todavía
        var tact = c.cerrado && c.sPend <= dn * 0.1;
        var val = tact ? cr : mx, mal = hab != null && val != null && val < hab - 10;
        if (mal) hayRojo = true;
        var ab = !!dn && state.cicloAl === c.n;
        // al tocar la concepción (o la máxima) de un ciclo se abre debajo el detalle por toro e inseminador
        var marca = function (cls, al) { return '<td class="' + cls + (al ? ' alerta' : '') + (dn ? ' tq' : '') + '"' + (dn ? ' data-cal="' + c.n + '" role="button" tabindex="0" aria-expanded="' + ab + '"' : '') + '>'; };
        var cmax = marca('cmax', mal && !tact) + (dn ? '<span>' + (mal && !tact ? '⚠ ' : '') + p(c.sOk + c.sPend, dn) + '</span><small>' + (c.sOk + c.sPend) + '/' + dn + '</small>' : '–') + '</td>';
        var creal = marca('creal', mal && tact) + '<span>' + (mal && tact ? '⚠ ' : '') + p(c.sOk, dr) + '</span><small>' + c.sOk + '/' + dr + '</small></td>';
        var aviso = !ab ? '' : '<tr class="ralrow"><td colspan="6">' + (!mal ? '' : '<p class="ralerta">⚠ Ciclo ' + c.n + ': ' + (tact ? 'la concepción fue ' + Math.round(cr) + '% (' + c.sOk + ' de ' + dr + ' servicios con tacto)' : 'mucha repetición antes del tacto. La concepción máxima es ' + Math.round(mx) + '% y la concepción no va a pasar de ese número' + (c.cerrado ? ' (faltan tactar ' + c.sPend + ' servicios)' : '')) + '; lo habitual del tambo es ' + Math.round(hab) + '% (' + habTxt + ').</p>') +
          tiHTML(C.svs.filter(function (s) { return s.c === c.n; }), 'Ciclo ' + c.n + ' · ' + A.fmt(c.ini).slice(0, 5) + ' al ' + A.fmt(c.fin).slice(0, 5), 0, 'data-cal="' + c.n + '"') + '</td></tr>';
        return '<tr' + (c.cerrado ? '' : ' class="abierto"') + '><td><b>' + c.n + '</b> <small>' + A.fmt(c.ini).slice(0, 5) + '</small></td><td>' + c.aptas + '</td>' +
          '<td>' + p(c.serv, c.aptas) + '<small>' + c.serv + '</small></td>' +
          (c.cerrado ? creal + cmax + '<td><b>' + p(c.pren, c.aptas) + '</b><small>' + c.pren + '</small></td>'
            : '<td class="enc">en curso</td>' + cmax + '<td class="enc">–</td>') + '</tr>' + aviso;
      }).join('');
      var pevTxt = DB.config && DB.config.pev ? SRC() + ': ' + DB.config.pev : 'sin dato en ' + SRC();
      return '<section class="card rep"><h2>Tasas cada 21 días</h2>' +
        '<label class="secfecha">Inicio de servicios <input type="date" id="ini21" value="' + ini + '" max="' + ref + '"></label>' +
        (function () { var d = iniZafra(); if (!d) return ''; if (esCont()) return d === ini ? '<p class="cap inidef">Servicio todo el año: la zafra va del 1 de enero al 31 de diciembre.</p>' : '<p class="cap inidef">Servicio todo el año: la zafra va del 1 de enero al 31 de diciembre · <button class="lnk" data-a="ini21def">usar esa fecha</button></p>'; return d === ini ? '<p class="cap inidef">Primer servicio a una vaca de la zafra (desde el 1 de mayo).</p>' : '<p class="cap inidef">Primer servicio de la zafra: ' + A.fmt(d) + ' · <button class="lnk" data-a="ini21def">usar esa fecha</button></p>'; })() +
        '<div class="secsel"><span>Espera voluntaria</span>' + PEVS.map(function (n) { return '<button class="fchip plain" data-pev="' + n + '" aria-pressed="' + (pev === n) + '">' + n + '</button>'; }).join('') + '<span>días <small>(' + pevTxt + ')</small></span></div>' +
        (C.length ? '<div class="kpis"><div><b>' + p(T.serv, T.aptas) + '</b><span>Tasa de servicio</span></div><div><b>' + p(T.sOk, T.sOk + T.sMal) + '</b><span>Tasa de concepción</span></div><div class="tp"><b>' + p(T.pren, T.aptas) + '</b><span>Tasa de preñez</span></div></div>' +
          '<p class="cap">Promedio de los ' + nCerr + ' ciclos cerrados.</p>' +
          torosHTML(C.svs) +
          '<p class="cap ralhint">Tocá la concepción de un ciclo para verla por toro e inseminador' + (hayRojo ? ' (en los ⚠ en rojo, también el aviso)' : '') + '.</p>' +
          '<table class="tbl rtbl"><thead><tr><th>Ciclo</th><th>Aptas</th><th>Servicio</th><th>Concep.</th><th>Conc. máx.</th><th>Preñez</th></tr></thead><tbody>' + filas + '</tbody></table>' +
          ciclosPanelHTML(C, hab, habP) +
          '<p class="cap">Vacas con al menos una lactancia (sin vaquillonas). <b>Aptas:</b> vacas vacías que cumplen ' + pev + ' días posparto dentro del ciclo (contando el día del parto), no marcadas como descarte programado y en el rodeo, más toda vaca servida en el ciclo aunque no haya cumplido la espera (como SysCaw). Las vendidas o muertas cuentan en los ciclos en que estaban en el rodeo a mitad del ciclo. Una vaca con tacto preñada que después se volvió a servir perdió esa preñez: no es apta mientras estaba preñada, y entra en el ciclo en que se la sirve. Una vaca servida en un ciclo anterior no es apta hasta que se la vuelva a servir o el tacto dé vacía (ahí cuenta para atrás). <b>Servicio:</b> aptas servidas / aptas. <b>Concepción:</b> servicios que preñaron / servicios con resultado conocido. <b>Conc. máx.:</b> lo mejor que puede dar el ciclo, contando como preñadas todas las servidas que no volvieron a servirse ni dieron vacía al tacto (no retorno). Solo cuenta servicios con al menos 24 días, para darles tiempo a repetir. <b style="color:var(--bad,#c0392b)">En rojo:</b> en los ciclos ya tactados (cerrados y con no más del 10% de sus servicios sin tacto) se marca la concepción; en los ciclos en curso o tactados en parte, la concepción máxima, cuando queda más de 10 puntos por debajo de la concepción habitual del tambo' + (habTxt ? ' (' + habTxt + ': ' + Math.round(hab) + '%)' : '') + '. <b>Alerta de toro o inseminador:</b> aparece cuando uno con 20 servicios o más en la temporada queda más de 10 puntos por debajo del resto en concepción máxima. <b>Preñez:</b> aptas que quedaron preñadas en el ciclo / aptas. Un ciclo queda <b>en curso</b> hasta que hay tacto 28 días después de que termina' + (C.ultTacto && C.ultTacto > '0000' ? ' (último tacto: ' + A.fmt(C.ultTacto) + ')' : '') + '.</p>' +
          '<button class="despbtn" data-a="repti" aria-expanded="' + !!state.repTI + '"><span>Concepción en el período por toro e inseminador</span><span class="chev">' + (state.repTI ? 'ocultar' : 'ver') + '</span></button>' +
          (state.repTI ? tiHTML(C.svs, 'Del ' + A.fmt(ini) + ' al ' + A.fmt(C[C.length - 1].fin < ref ? C[C.length - 1].fin : ref) + ' · ' + C.length + ' ciclos', 5, 'data-a="repti"') : '')
          : '<p class="hint">Elegí una fecha de inicio anterior al ' + A.fmt(ref) + '.</p>') + '</section>';
    }
    /* ----- Condición corporal del rodeo: distribución en tres momentos (secado, parto, 30 días) y evolución en la lactancia ----- */
    // rango óptimo (escala 1 a 5) de multíparas (m) y primíparas (p); 0,25 por debajo o por encima es riesgo, más allá, mucho riesgo
    var CC_OPT = { secado: { m: [3, 3.5], p: [3.25, 3.75] }, parto: { m: [3, 3.5], p: [3.25, 3.75] }, d30: { m: [2.5, 3], p: [2.75, 3.25] } };
    function ccClase(v, r) { return v < r[0] - 0.25 - 1e-9 ? 0 : v < r[0] - 1e-9 ? 1 : v <= r[1] + 1e-9 ? 2 : v <= r[1] + 0.25 + 1e-9 ? 3 : 4; }
    function ccRodeoHTML() {
      var ref = DB.fecha || today(), desde = A.addDays(ref, -365);
      var ev = { secado: [], parto: [], d30: [] }, bins = [];
      var cerca = function (E, f, a, b, ideal) { var c = null; E.forEach(function (x) { var d = A.diffDays(x[0], f); if (d >= a && d <= b && (!c || Math.abs(A.diffDays(x[0], ideal)) < Math.abs(A.diffDays(c[0], ideal)))) c = x; }); return c; };
      var lista = DB.animales.map(function (a) { return DB.hist[a.rp]; }).concat((DB.bajas || []).map(function (b) { return DB.hist[b.key]; }));
      var hay = false;
      lista.forEach(function (h) {
        if (!h || !h.ech || !h.ech.length || !h.pa) return; hay = true; var E = h.ech;
        h.pa.forEach(function (p, i) {
          var np = h.pa[i + 1], sec = p[5];
          // primípara: la lactancia que empieza en este parto es la primera (también al secarla)
          var pri = p[1] === 1;
          if (p[0] >= desde && p[0] <= ref) { var c = cerca(E, p[0], -21, 10, p[0]); if (c) ev.parto.push([c[1], pri]); }
          var f30 = A.addDays(p[0], 30);
          if (f30 >= desde && f30 <= ref) { var c3 = cerca(E, p[0], 20, 45, f30); if (c3) ev.d30.push([c3[1], pri]); }
          if (sec && sec >= desde && sec <= ref) { var cs = cerca(E, sec, -21, 21, sec); if (cs) ev.secado.push([cs[1], pri]); }
          // evolución: cada registro de los últimos 12 meses ubicado en su lactancia (por días en leche), o en el período seco
          E.forEach(function (x) {
            if (x[0] < desde || x[0] < p[0] || (np && x[0] >= np[0])) return;
            var k = sec && x[0] >= sec ? 'seca' : Math.min(10, Math.floor(A.diffDays(x[0], p[0]) / 30));
            (bins[k] = bins[k] || []).push(x[1]);
          });
        });
      });
      if (!hay) return '';
      var cc = function (v) { return Number(v).toLocaleString('es-UY', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
      var COL = ['var(--vacia)', '#D9A21B', 'var(--prenada)', '#D9A21B', 'var(--vacia)'];
      var barra = function (tit, L, R) {
        if (L.length < 5) return '<div class="ccrow"><div class="cct"><b>' + tit + '</b><small>sin datos suficientes</small></div></div>';
        var n = [0, 0, 0, 0, 0]; L.forEach(function (x) { n[ccClase(x[0], x[1] ? R.p : R.m)]++; });
        var seg = n.map(function (c, k) { var pc = c / L.length * 100; return c ? '<span style="width:' + pc.toFixed(1) + '%;background:' + COL[k] + '">' + (pc >= 9 ? Math.round(pc) + '%' : '') + '</span>' : ''; }).join('');
        var ok = Math.round(n[2] / L.length * 100);
        var np_ = L.filter(function (x) { return x[1]; }).length;
        return '<div class="ccrow"><div class="cct"><b>' + tit + '</b><small>' + L.length + ' vacas (' + np_ + (np_ === 1 ? ' primípara' : ' primíparas') + ')</small><em>' + ok + '% óptima</em></div><div class="ccbar">' + seg + '</div>' +
          '<p class="ccopt">Óptima: multíparas ' + cc(R.m[0]) + ' a ' + cc(R.m[1]) + ' · primíparas ' + cc(R.p[0]) + ' a ' + cc(R.p[1]) + '</p></div>';
      };
      // evolución en la lactancia: promedio y mitad central (25 a 75%) por tramo de 30 días
      var q = function (l, f) { var a = l.slice().sort(function (x, y) { return x - y; }), i = (a.length - 1) * f, lo = Math.floor(i); return a[lo] + (a[Math.ceil(i)] - a[lo]) * (i - lo); };
      var pts = []; for (var k = 0; k <= 10; k++) if (bins[k] && bins[k].length >= 5) pts.push({ x: k, lbl: k === 10 ? '300+' : String(k * 30), v: q(bins[k], 0.5), a: q(bins[k], 0.25), b: q(bins[k], 0.75), n: bins[k].length });
      if (bins.seca && bins.seca.length >= 5) pts.push({ x: 11, lbl: 'seca', v: q(bins.seca, 0.5), a: q(bins.seca, 0.25), b: q(bins.seca, 0.75), n: bins.seca.length });
      var linea = '';
      if (pts.length >= 3) {
        var W = 320, H = 170, ml = 30, mr = 14, mt = 18, mb = 24, lo = 2, hi = 4;
        var X = function (x) { return ml + x / 11 * (W - ml - mr); }, Y = function (v) { return mt + (1 - (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo)) * (H - mt - mb); };
        var g = '';
        for (var v = lo; v <= hi + 1e-9; v += 0.5) g += '<line class="lgrid" x1="' + ml + '" x2="' + (W - mr) + '" y1="' + Y(v).toFixed(1) + '" y2="' + Y(v).toFixed(1) + '"/><text class="mlbl" x="' + (ml - 4) + '" y="' + (Y(v) + 3).toFixed(1) + '" text-anchor="end">' + String(v).replace('.', ',') + '</text>';
        g += '<polygon fill="var(--bar)" opacity=".35" points="' + pts.map(function (p) { return X(p.x).toFixed(1) + ',' + Y(p.b).toFixed(1); }).concat(pts.slice().reverse().map(function (p) { return X(p.x).toFixed(1) + ',' + Y(p.a).toFixed(1); })).join(' ') + '"/>';
        g += '<polyline fill="none" stroke="var(--navy)" stroke-width="2.5" stroke-linejoin="round" points="' + pts.map(function (p) { return X(p.x).toFixed(1) + ',' + Y(p.v).toFixed(1); }).join(' ') + '"/>';
        pts.forEach(function (p) { g += '<circle cx="' + X(p.x).toFixed(1) + '" cy="' + Y(p.v).toFixed(1) + '" r="3" fill="var(--navy)"><title>' + p.lbl + ': ' + cc(p.v) + ' (' + p.n + ' registros)</title></circle><text class="val" x="' + X(p.x).toFixed(1) + '" y="' + (Y(p.v) - 7).toFixed(1) + '" text-anchor="middle" style="font-size:9px">' + cc(p.v) + '</text>'; });
        [0, 2, 4, 6, 8, 10].forEach(function (x) { g += '<text class="mlbl" x="' + X(x).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="' + (x ? 'middle' : 'start') + '">' + x * 30 + '</text>'; });
        g += '<text class="mlbl" x="' + X(11).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle">seca</text>';
        linea = '<h3 class="cch3">A lo largo de la lactancia</h3><svg class="bars" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Condición corporal según los días en leche">' + g + '</svg>' +
          '<p class="cap">Línea: valor del medio de cada tramo de 30 días en leche; franja: la mitad de las vacas (del 25 al 75%). Registros de los últimos 12 meses.</p>';
      }
      if (!document.getElementById('ccCss')) { var st = document.createElement('style'); st.id = 'ccCss'; st.textContent = '.ccrow{margin:12px 0 14px}.cct{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap;margin-bottom:6px}.cct b{font-size:15px}.cct small{font-size:12.5px;color:var(--muted);flex:1}.cct em{font-style:normal;font-weight:700;font-size:13px;color:var(--prenada)}.ccbar{display:flex;height:26px;border-radius:8px;overflow:hidden;background:var(--bg)}.ccbar span{display:grid;place-items:center;color:#fff;font-size:12px;font-weight:700;min-width:0}.ccleg{display:flex;flex-wrap:wrap;gap:6px 14px;font-size:12.5px;color:var(--muted);margin:4px 0 2px}.ccleg i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:5px;vertical-align:-1px}.cch3{font-size:15px;margin:18px 0 4px}.ccopt{margin:5px 0 0;font-size:12px;color:var(--muted)}'; document.head.appendChild(st); }
      return '<section class="card"><h2>Condición corporal</h2>' +
        '<div class="ccleg"><span><i style="background:var(--vacia)"></i>Muy flaca / muy gorda</span><span><i style="background:#D9A21B"></i>Flaca / gorda</span><span><i style="background:var(--prenada)"></i>Óptima</span></div>' +
        barra('Al secado', ev.secado, CC_OPT.secado) + barra('Al parto', ev.parto, CC_OPT.parto) + barra('A los 30 días', ev.d30, CC_OPT.d30) +
        '<p class="cap">En cada barra, de izquierda a derecha: de más flaca a más gorda. Cada vaca se compara con el óptimo de su categoría; 0,25 fuera del óptimo es riesgo (amarillo) y más allá, mucho riesgo (rojo). Eventos de los últimos 12 meses con condición registrada cerca (secado ±21 días, parto de 21 días antes a 10 después, entre 20 y 45 días en leche).</p>' + linea + '</section>';
    }
    /* ----- Preñez: preñez acumulada de la zafra, preñadas a 150 días en leche y cierre de zafra ----- */
    // preñez de la zafra y comparar zafras: solo en el modo veterinario
    function prenOK() { return DB.fuente === 'syscaw' && !!DB.hist && !esOperario() && esVet(); }
    // último servicio que cuenta en la zafra: por defecto el 15 de febrero, el productor lo puede cambiar (se guarda día y mes)
    function finMD() { if (POBCORTE && POBCORTE.finMD) return POBCORTE.finMD; var v = getP('finzaf'); return /^\d{2}-\d{2}$/.test(v || '') ? v : '02-15'; }
    function finZaf(ini) { if (esCont()) return A.addDays((+ini.slice(0, 4) + 1) + ini.slice(4), -1); var y = +ini.slice(0, 4), md = finMD(); return (md > ini.slice(5) ? y : y + 1) + '-' + md; }
    function zafLbl(ini) { return 'Zafra ' + ini.slice(2, 4); }
    function primServ(d0, hasta) {
      var best = null;
      DB.animales.map(function (a) { return DB.hist[a.rp]; }).concat((DB.bajas || []).map(function (b) { return DB.hist[b.key]; })).forEach(function (h) {
        if (!h || !h.pa || !h.pa.length || !h.ev) return; var p0 = h.pa[0][0];
        h.ev.forEach(function (e) { if (e[1] === 'S' && e[0] >= d0 && e[0] <= hasta && e[0] > p0 && (!best || e[0] < best)) best = e[0]; });
      });
      return best;
    }
    function zafResumen(Z, ini, Q) {
      var M = Z.filter(function (r) { return !r.excl; }), P = M.filter(function (r) { return r.conc; });
      var media = function (v) { if (!v.length) return null; var s = 0; v.forEach(function (x) { s += x; }); return s / v.length; };
      var ipps = M.filter(function (r) { return r.s1; }), ippsT = ipps.filter(function (r) { return r.p >= ini; });
      var cf = Z.filter(function (r) { return r.conf; }), Q1 = Q.filter(function (r) { return !r.excl; });
      return {
        n0: Z.length, n: M.length, pren: P.length, vac: M.length - P.length,
        desc: Z.filter(function (r) { return r.excl === 'desc'; }).length, antes: Z.filter(function (r) { return r.excl === 'antes'; }).length, pase: Z.filter(function (r) { return r.excl === 'pase'; }).length,
        salV: M.filter(function (r) { return !r.conc && r.salida; }).length, pend: M.filter(function (r) { return r.pend; }).length, est: P.filter(function (r) { return r.est; }).length,
        ipps: media(ipps.map(function (r) { return A.diffDays(r.s1, r.p); })), ippsT: media(ippsT.map(function (r) { return A.diffDays(r.s1, r.p); })), nIppsT: ippsT.length,
        ipc: media(P.map(function (r) { return A.diffDays(r.conc, r.p); })), conf: cf.length, perd: cf.filter(function (r) { return r.perd; }).length,
        n150: Q1.length, ok150: Q1.filter(function (r) { return r.ok; }).length, pend150: Q1.filter(function (r) { return r.pend; }).length,
        sOk: Z.reduce(function (a, r) { return a + (r.sOk || 0); }, 0), sRes: Z.reduce(function (a, r) { return a + (r.sRes || 0); }, 0), sTot: Z.reduce(function (a, r) { return a + (r.sTot || 0); }, 0)
      };
    }
    // % preñadas (confirmadas) y máximo (sumando las servidas sin resultado) a una fecha, sobre las vacas de la zafra ya paridas a esa fecha
    function zafEn(Z, d) {
      var den = 0, num = 0, mx = 0;
      Z.forEach(function (r) { if (r.excl || (r.ent || r.p) > d) return; den++; if (r.conc && r.conc <= d) { num++; mx++; } else if (r.pend && r.ult <= d) mx++; });
      return { den: den, v: den ? num / den * 100 : null, mx: den ? mx / den * 100 : null, num: num };
    }
    var PZC = { k: null, r: null };
    function zafAn() {
      var porU = !!(DB.sel && DB.sel.length && DB.todos);
      var conU = function (o, a, h) {
        if (porU && h) { var xx = { a: a, h: h }; o.uEn = function (D) { return enSel(unidadEn(xx, D)); }; o.cambios = (h.mv || []).map(function (m) { return m[0]; }); }
        return o;
      };
      return (porU ? DB.todos : DB.animales).map(function (a) { var h = DB.hist[a.rp]; return conU({ rp: a.rp, h: h, salida: null, desc: a.dFecha || (a.rech ? '0000' : null) }, a, h); })
        .concat(((porU ? DB.bajasT : DB.bajas) || []).map(function (b) { var h = DB.hist[b.key]; return conU({ rp: b.rp, h: h, salida: b.bFecha, desc: b.dFecha || null }, b, h); }));
    }
    /* ----- cierre de zafra y fotos (1/12/2026) -----
       Estacionales: la zafra se cierra cuando empieza la siguiente (primer servicio a una vaca desde el 1 de mayo), con todo
       lo que había hasta el último tacto antes de ese servicio. Parición continua: se cierra el 15 de marzo del año siguiente.
       La foto guarda solo los números y no se vuelve a calcular nunca: viaja con el tambo (archivo, link y copia de la base)
       y no se pierde al cargar un respaldo nuevo. Las zafras viejas se reconstruyen con la historia del respaldo. */
    function lacGrp(n) { n = +n || 1; return n >= 4 ? '4' : String(n); }
    var LACG = [['1', '1ª'], ['2', '2ª'], ['3', '3ª'], ['4', '4ª y más']];
    function lacResumen(Z) {
      var G = {}, nueva = function () { return { n: 0, sv: 0, pren: 0, sOk: 0, sRes: 0, ipps: 0, nIpps: 0, ipc: 0, nIpc: 0 }; };
      var T = nueva();
      Z.forEach(function (r) {
        if (r.excl) return; var k = lacGrp(r.n), g = G[k] || (G[k] = nueva());
        [g, T].forEach(function (o) {
          o.n++; if (r.sz) o.sv++; if (r.conc) o.pren++; o.sOk += r.sOk || 0; o.sRes += r.sRes || 0;
          if (r.s1) { o.ipps += A.diffDays(r.s1, r.p); o.nIpps++; }
          if (r.conc) { o.ipc += A.diffDays(r.conc, r.p); o.nIpc++; }
        });
      });
      G.T = T; return G;
    }
    function fotoSel() { return DB.sel && DB.sel.length ? DB.sel.slice().sort().join(',') : 'todo'; }
    // inicio de la zafra del año y0 (la que empieza en mayo de y0, o en enero de y0 en los continuos)
    function zafIni(y0, ini) {
      if (esCont()) return y0 + '-01-01';
      if (ini && +ini.slice(0, 4) === y0) return ini;
      return primServ(y0 + '-05-01', (y0 + 1) + '-' + finMD()) || null;
    }
    // fecha con la que se cierra la zafra (null si todavía no se cerró)
    function zafCorte(i0, ref) {
      var y = +i0.slice(0, 4);
      if (esCont()) { var c = (y + 1) + '-03-15'; return ref >= c ? c : null; }
      var ns = primServ((y + 1) + '-05-01', ref); if (!ns) return null;
      var ult = null;
      zafAn().forEach(function (x) { ((x.h && x.h.ta) || []).forEach(function (t) { if (t[0] < ns && t[0] > i0 && (!ult || t[0] > ult)) ult = t[0]; }); });
      return ult || A.addDays(ns, -1);
    }
    // los animales como estaban el día d: sin lo que pasó después (partos, servicios, tactos, bajas)
    function anAl(an, d, ref) {
      var hoy = A.diffDays(ref, d) < 60;
      return an.map(function (x) {
        var h = x.h; if (!h) return x;
        var h2 = Object.assign({}, h, { pa: (h.pa || []).filter(function (q) { return q[0] <= d; }), ev: (h.ev || []).filter(function (e) { return e[0] <= d; }), ta: (h.ta || []).filter(function (t) { return t[0] <= d; }), ab: (h.ab || []).filter(function (f) { return f <= d; }) });
        var y = Object.assign({}, x, { h: h2, salida: x.salida && x.salida <= d ? x.salida : null, desc: x.desc === '0000' ? (hoy ? '0000' : null) : (x.desc && x.desc <= d ? x.desc : null) });
        return y;
      });
    }
    function fotoZafra(an, i0, f0, corte, pev, ref) {
      var A2 = anAl(an, corte, ref), Z = A.zafraPren(A2, esPren, esVacia, i0, f0, pev, corte);
      var Q = A.pren150(A2, esPren, esVacia, i0, f0 < corte ? f0 : corte, pev, corte), R = zafResumen(Z, i0, Q), Q2 = [];
      try { Q2 = A.pren150(A2, esPren, esVacia, i0, f0 < corte ? f0 : corte, pev, corte, 200).filter(function (r) { return !r.excl; }); } catch (e) {}
      R.n200 = Q2.length; R.ok200 = Q2.filter(function (r) { return r.ok; }).length;
      return { ini: i0, fin: f0, corte: corte, hecha: ref, rec: A.diffDays(ref, corte) > 60, cont: esCont(), pev: pev, R: R, L: lacResumen(Z) };
    }
    // arma las fotos que faltan de las zafras cerradas (hasta 5 para atrás, con la historia que tenga el respaldo)
    function fotosZafras(an, ini, pev, ref) {
      if (POBCALC || POBCORTE || DB.fuente !== 'syscaw' || !DB.hist) return false;
      var F = DB.fotosZaf || {}, sk = fotoSel(), desde = DB.desdeHist || '0000', nuevo = false;
      for (var j = 0; j < 6; j++) {
        var y0 = +ini.slice(0, 4) - j, k = y0 + '|' + sk; if (F[k]) continue;
        var i0 = zafIni(y0, ini); if (!i0 || i0 > ref || i0 < desde) continue;
        var corte = zafCorte(i0, ref); if (!corte) continue;
        try { F[k] = fotoZafra(an, i0, finZaf(i0), corte, pev, ref); nuevo = true; } catch (e) {}
      }
      if (nuevo) { DB.fotosZaf = F; setTimeout(function () { saveDB(); }, 0); }
      return nuevo;
    }
    function fotoDe(i0) { if (POBCALC || POBCORTE) return null; var F = DB.fotosZaf || {}; return F[+i0.slice(0, 4) + '|' + fotoSel()] || null; }
    function prenDatos() {
      var ini = inicio21(), pev = pevActual(), ref = DB.fecha || today(), fin = finZaf(ini);
      var k = (DB.guardada || 0) + '|' + (DB.sel ? DB.sel.join(',') : '') + '|' + DB.animales.length + '|' + ini + '|' + pev + '|' + fin + '|' + ref;
      if (PZC.k === k) return PZC.r;
      // con una o algunas unidades elegidas: todos los animales del respaldo, cada uno contado en la unidad donde estaba en cada fecha (pases)
      var an = zafAn();
      var desde = DB.desdeHist || '0000', Zs = [];
      fotosZafras(an, ini, pev, ref);
      // zafra actual y hasta dos anteriores (con historial completo; si no, la foto guardada al cerrarla)
      var guard = {}; try { guard = JSON.parse(getP('zafras') || '{}') || {}; } catch (e) { guard = {}; }
      for (var j = 0; j < 3; j++) {
        var y0 = +ini.slice(0, 4) - j, i0 = j ? (esCont() ? y0 + ini.slice(4) : primServ(y0 + '-05-01', (y0 + 1) + '-' + finMD()) || y0 + ini.slice(4)) : ini, f0 = finZaf(i0);
        if (i0 > ref) continue;
        var FZ = fotoDe(i0);
        if (j && i0 < desde) { if (FZ) { Zs.push({ ini: FZ.ini, fin: FZ.fin, lbl: zafLbl(FZ.ini), R: FZ.R, foto: true, F: FZ, estado: 'Cerrada' }); continue; } if (guard[i0]) Zs.push({ ini: i0, fin: guard[i0].fin, lbl: zafLbl(i0), R: guard[i0].R, foto: true, estado: 'Cerrada' }); continue; }
        var Z = A.zafraPren(an, esPren, esVacia, i0, f0, pev, ref), corte = f0 < ref ? f0 : ref;
        var Q = A.pren150(an, esPren, esVacia, i0, corte, pev, ref), R = zafResumen(Z, i0, Q);
        // cerrada: tiene foto (se cerró con el último tacto antes de la zafra siguiente, o el 15/3 en los continuos); sus números son los de la foto
        var estado = FZ ? 'Cerrada' : ref <= f0 ? 'En curso' : 'Provisoria';
        if (FZ) R = FZ.R;
        Zs.push({ ini: i0, fin: f0, lbl: zafLbl(i0), Z: Z, an: an, R: R, F: FZ, estado: estado });
        if (estado === 'Cerrada' && R.n) guard[i0] = { fin: f0, R: R, f: ref };
      }
      try { setP('zafras', JSON.stringify(guard)); } catch (e) {}
      PZC = { k: k, r: { ini: ini, fin: fin, pev: pev, ref: ref, Zs: Zs, an: an } };
      return PZC.r;
    }
    function prenChart(cur, prev, sem) {
      var W = 340, H = 200, ml = 30, mr = 10, mt = 10, mb = 30, s = '';
      var X = function (w) { return ml + w * (W - ml - mr) / sem; }, Y = function (v) { return H - mb - v / 100 * (H - mt - mb); };
      for (var v = 0; v <= 100; v += 20) s += '<line class="lgrid" x1="' + ml + '" x2="' + (W - mr) + '" y1="' + Y(v).toFixed(1) + '" y2="' + Y(v).toFixed(1) + '"/><text class="mlbl" x="' + (ml - 5) + '" y="' + (Y(v) + 4).toFixed(1) + '" text-anchor="end">' + v + '</text>';
      for (var w = 0; w <= sem; w += 6) s += '<text class="mlbl" x="' + X(w).toFixed(1) + '" y="' + (H - mb + 15) + '" text-anchor="' + (w ? 'middle' : 'start') + '">' + w + '</text>';
      s += '<text class="myear" x="' + (W - mr) + '" y="' + (H - 2) + '" text-anchor="end">semanas desde el inicio de servicios</text>';
      var linea = function (pts, key, cls) {
        var q = pts.filter(function (p) { return p[key] != null; }).map(function (p) { return X(p.w).toFixed(1) + ',' + Y(p[key]).toFixed(1); });
        return q.length > 1 ? '<polyline class="pzl ' + cls + '" points="' + q.join(' ') + '"/>' : '';
      };
      if (prev) s += linea(prev, 'v', 'pz0');
      s += linea(cur, 'mx', 'pzm') + linea(cur, 'v', 'pz1');
      var u = cur[cur.length - 1];
      if (u && u.v != null) s += '<circle cx="' + X(u.w).toFixed(1) + '" cy="' + Y(u.v).toFixed(1) + '" r="3.5" style="fill:var(--pz1)"><title>Semana ' + u.w + ': ' + Math.round(u.v) + '% preñadas</title></circle>';
      return '<svg class="mchart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Preñez acumulada por semana de la zafra, esta y la anterior">' + s + '</svg>';
    }
    function lacZafHTML() {
      if (DB.fuente !== 'syscaw' || !DB.hist || esOperario()) return '';
      var D; try { D = prenDatos(); } catch (e) { return ''; }
      var Z0 = D.Zs[0]; if (!Z0) return '';
      var F = Z0.F, G = F ? F.L : (Z0.Z ? lacResumen(Z0.Z) : null); if (!G || !G.T || !G.T.n) return '';
      if (!document.getElementById('lzCss')) {
        var st = document.createElement('style'); st.id = 'lzCss';
        st.textContent = '.lztbl td.lzm{color:#B3261E}.lztbl td.lzm small{color:#B3261E;opacity:.85}@media (prefers-color-scheme:dark){.lztbl td.lzm,.lztbl td.lzm small{color:#F2B8B5}}' +
          '.evlac{width:100%;table-layout:fixed;border-collapse:separate;border-spacing:3px;font-size:14px;margin:4px 0 2px}.evlac th{font-size:12px;color:var(--muted);font-weight:600;text-align:center}.evlac th:first-child{width:24%}.evlac td:first-child{font-weight:600;text-align:left}.evlac td.evc{text-align:center;padding:7px 0;border-radius:8px;background:var(--chip,rgba(127,127,127,.10))}.evlac td.evtot{background:transparent;font-weight:700}.evlac td.evmal{background:rgba(226,75,74,.16);color:#A32D2D}.evlac td.evbien{background:rgba(29,158,117,.16);color:#0F6E56}.evlac td.evpoc{color:var(--muted)}.evlac .evcur{opacity:.6}@media (prefers-color-scheme:dark){.evlac td.evmal{color:#F2B8B5}.evlac td.evbien{color:#9FE1CB}}' +
          '.evotbl{font-size:14px}.evotbl th:first-child{width:31%}.evotbl tr.pzest td{font-size:12px;color:var(--muted);font-weight:600}.evotbl td:not(:first-child){white-space:nowrap}.evotbl td small{display:block!important}.evotbl td:first-child small{display:inline!important}.pzin{margin:0 0 14px}.evotbl tr[data-evo]{cursor:pointer}.evotbl tr[data-evo]>td:first-child b{border-bottom:1.5px dotted currentColor}.lztbl tr[data-lz]{cursor:pointer}.lztbl tr[data-lz]>td:first-child b{border-bottom:1.5px dotted currentColor}.lztbl tr.lzab>td{background:var(--chip,rgba(127,127,127,.12))}' +
          '.lztbl tr.lzdet td{text-align:left;white-space:normal;padding:4px 6px 10px;font-size:13.5px;border-top:0}.lzvs{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}.lzvs button{font:inherit;font-size:13px;padding:4px 9px;border-radius:999px;border:1px solid var(--line);background:transparent;color:var(--ink);cursor:pointer}';
        document.head.appendChild(st);
      }
      var pc = function (n, d) { return d ? Math.round(n / d * 100) : null; }, T = G.T, tv = { sv: pc(T.sv, T.n), c: pc(T.sOk, T.sRes), p: pc(T.pren, T.n) };
      var celda = function (n, d, ref, tot) { var v = pc(n, d); if (v == null) return '<td>–</td>'; var mal = !tot && d >= 10 && ref != null && v <= ref - 5; return '<td' + (mal ? ' class="lzm"' : '') + '>' + v + '%<small>' + n + '/' + d + '</small></td>'; };
      var dias = function (s, n) { return n ? Math.round(s / n) + ' días' : '–'; };
      var fila = function (k, lbl, g, tot) {
        var ab = state.lzAb === k;
        var h = '<tr' + (tot ? ' class="ttot"' : ' data-lz="' + k + '"' + (ab ? ' class="lzab"' : '')) + '><td>' + (tot ? 'Tambo' : '<b>' + lbl + '</b>') + '</td><td>' + g.n + '</td>' +
          celda(g.sv, g.n, tv.sv, tot) + celda(g.sOk, g.sRes, tv.c, tot) + celda(g.pren, g.n, tv.p, tot) + '</tr>';
        if (ab && !tot) {
          var vac = Z0.Z && !F ? Z0.Z.filter(function (r) { return !r.excl && !r.conc && lacGrp(r.n) === k; }).sort(function (a, b) { return String(a.rp).localeCompare(String(b.rp), 'es', { numeric: true }); }) : [];
          h += '<tr class="lzdet"><td colspan="5">Parto a 1er servicio: <b>' + dias(g.ipps, g.nIpps) + '</b> · Parto a preñez: <b>' + dias(g.ipc, g.nIpc) + '</b>' +
            (vac.length ? '<div class="cap" style="margin:8px 0 0">Sin preñar (' + vac.length + '):</div><div class="lzvs">' + vac.map(function (r) { return '<button data-rp="' + esc(r.rp) + '">' + esc(r.rp) + '</button>'; }).join('') + '</div>' : '') + '</td></tr>';
        }
        return h;
      };
      var filas = LACG.filter(function (c) { return G[c[0]] && G[c[0]].n; }).map(function (c) { return fila(c[0], c[1], G[c[0]]); }).join('');
      var sub = F ? 'Cerrada con el tacto del ' + A.fmt(F.corte) + (F.rec ? ' · reconstruida' : '') : 'Desde el 1er servicio (' + A.fmt(Z0.ini) + ') hasta hoy';
      return '<section class="card"><h2>Reproducción por lactancia</h2><p class="cap" style="margin-top:0">' + zafLbl(Z0.ini) + ' · ' + sub.charAt(0).toLowerCase() + sub.slice(1) + '</p>' +
        '<table class="tbl rtbl titbl lztbl"><thead><tr><th>Lact.</th><th>Vacas</th><th>Servidas</th><th>Concep.</th><th>Preñadas</th></tr></thead><tbody>' + filas + fila('T', 'Tambo', T, true) + '</tbody></table>' +
        '<p class="cap">Vacas: las de la zafra que cumplieron la espera voluntaria (sin descartes ni las que se fueron antes). Servidas y preñadas: % de esas vacas. Concepción: servicios que preñaron / servicios con resultado. En rojo, 5 puntos o más abajo del tambo (grupos de 10 o más). Tocá una lactancia para ver los intervalos y las vacas sin preñar.</p></section>';
    }
    /* ----- Evolución de las zafras (1/12/2026): tabla con una columna por zafra (fotos de cierre + la zafra en curso);
       al tocar un indicador, una línea por lactancia ----- */
    // filas de Evolución: las de Comparar zafras más servidas y preñadas a 200 días; las que tienen dato por lactancia (lac) se abren
    var EVO_IND = [
      { k: 'n', t: 'Vacas en la zafra', f: function (R) { return nf(R.n); } },
      { k: 'sv', t: 'Servidas', u: '%', v: function (g) { return g.n ? g.sv / g.n * 100 : null; }, lac: true },
      { k: 'p', t: 'Preñez total', u: '%', v: function (g) { return g.n ? g.pren / g.n * 100 : null; }, lac: true, fuerte: true,
        f: function (R) { return '<b>' + pcE(R.pren, R.n) + '</b><small>' + R.pren + '/' + R.n + '</small>' + (R.pend > R.n * 0.05 ? '<small>hasta ' + pcE(R.pren + R.pend, R.n) + '</small>' : ''); } },
      { k: 'np', t: 'No preñadas', f: function (R) { var v = R.vac - (R.pend || 0); return nf(v) + (R.salV ? '<small>' + R.salV + ' se fueron</small>' : ''); } },
      { k: 'pend', t: 'Servidas sin tacto', solo: function (C) { return C.some(function (c) { return c.R.pend; }); }, f: function (R) { return nf(R.pend || 0); } },
      { k: 'ex', t: 'Excluidas', f: function (R) { var e = R.desc + R.antes + (R.pase || 0); return pcE(e, R.n0) + '<small>' + e + '</small>'; } },
      { k: 'c', t: 'Concepción', u: '%', v: function (g) { return g.sRes ? g.sOk / g.sRes * 100 : null; }, lac: true,
        f: function (R) { return R.sRes == null ? '–' : pcE(R.sOk, R.sRes) + '<small>' + R.sOk + '/' + R.sRes + '</small>'; } },
      { k: 'q150', t: 'Preñadas a 150 días', f: function (R) { return pcE(R.ok150, R.n150); } },
      { k: 'q200', t: 'Preñadas a 200 días', f: function (R, c) { return c.cur || R.n200 == null ? '–' : pcE(R.ok200, R.n200); } },
      { k: 'ips', t: 'Parto–1er servicio', u: 'd', v: function (g) { return g.nIpps ? g.ipps / g.nIpps : null; }, lac: true,
        f: function (R) { return dE(R.ipps) + '<small>zafra ' + dE(R.ippsT) + '</small>'; } },
      { k: 'ipc', t: 'Parto–concepción', u: 'd', v: function (g) { return g.nIpc ? g.ipc / g.nIpc : null; }, lac: true, f: function (R) { return dE(R.ipc); } },
      { k: 'perd', t: 'Pérdida de preñez', f: function (R) { return pcE(R.perd, R.conf) + '<small>' + R.perd + '/' + R.conf + '</small>'; } }
    ];
    function pcE(n, d) { return d ? Math.round(n / d * 100) + '%' : '–'; }
    function dE(v) { return v == null ? '–' : Math.round(v) + ''; }
    function evoHTML() {
      if (DB.fuente !== 'syscaw' || !DB.hist || esOperario()) return '';
      var D; try { D = prenDatos(); } catch (e) { return ''; }
      var F = DB.fotosZaf || {}, sk = '|' + fotoSel();
      var cols = Object.keys(F).filter(function (k) { return k.slice(-sk.length) === sk; }).sort().slice(-4).map(function (k) { var f = F[k]; return { y: +k.slice(0, 4), lbl: zafLbl(f.ini) + (f.rec ? '*' : ''), L: f.L, R: f.R, estado: 'Cerrada' }; });
      var Z0 = D.Zs[0];
      if (Z0 && !Z0.F && Z0.Z && Z0.R && Z0.R.n0 && (!cols.length || cols[cols.length - 1].y < +Z0.ini.slice(0, 4))) cols.push({ y: +Z0.ini.slice(0, 4), lbl: zafLbl(Z0.ini), L: lacResumen(Z0.Z), R: Z0.R, cur: true, estado: Z0.estado });
      if (!cols.length) return '';
      cols = cols.slice(-4);
      var gris = 'color:var(--muted)';
      var filas = '<tr class="pzest"><td>Estado</td>' + cols.map(function (c) { return '<td>' + c.estado + '</td>'; }).join('') + '</tr>' +
        EVO_IND.filter(function (I) { return !I.solo || I.solo(cols); }).map(function (I) {
          var ab = state.evoInd === I.k;
          return '<tr' + (I.lac ? ' data-evo="' + I.k + '"' : '') + (ab ? ' class="lzab"' : '') + '><td>' + (I.lac ? '<b' + (I.fuerte ? '' : ' style="font-weight:500"') + '>' + I.t + '</b>' : I.t) + (I.u === 'd' ? ' <small>días</small>' : '') + '</td>' +
            cols.map(function (c) { var x = I.f ? I.f(c.R, c) : (I.v(c.L.T) == null ? '–' : Math.round(I.v(c.L.T)) + '%') + '<small>' + c.L.T.sv + '/' + c.L.T.n + '</small>'; return '<td' + (c.cur ? ' style="' + gris + '"' : '') + '>' + x + '</td>'; }).join('') + '</tr>';
        }).join('');
      // un indicador por lactancia (opción A, 1/12/2026): tabla con color contra el tambo de esa zafra.
      // Porcentajes: rojo 5 puntos o más abajo, verde 5 o más arriba. Intervalos (días): al revés, con 10 días.
      var graf = '';
      var I = EVO_IND.filter(function (x) { return x.k === state.evoInd && x.lac; })[0];
      if (I) {
        var dias = I.u === 'd', lim = dias ? 10 : 5;
        var celda = function (c, g, tot) {
          var x = g && g.n ? I.v(g) : null, t = c.L && c.L.T ? I.v(c.L.T) : null, cls = '';
          if (x == null) return '<td class="evc' + (c.cur ? ' evcur' : '') + '">–</td>';
          if (!tot && g.n >= 10 && t != null) { var d = dias ? t - x : x - t; cls = d <= -lim ? ' evmal' : d >= lim ? ' evbien' : ''; }
          if (!tot && g.n < 10) cls = ' evpoc';
          return '<td class="evc' + cls + (tot ? ' evtot' : '') + (c.cur ? ' evcur' : '') + '">' + Math.round(x) + (dias ? '' : '%') + '</td>';
        };
        var filasL = LACG.filter(function (gc) { return cols.some(function (c) { return c.L && c.L[gc[0]] && c.L[gc[0]].n; }); }).map(function (gc) {
          return '<tr><td>' + gc[1] + '</td>' + cols.map(function (c) { return celda(c, c.L && c.L[gc[0]]); }).join('') + '</tr>';
        }).join('');
        graf = '<h3 class="vh3">' + I.t + (dias ? ' (días)' : '') + ' por lactancia</h3>' +
          '<table class="evlac"><thead><tr><th></th>' + cols.map(function (c) { return '<th' + (c.cur ? ' class="evcur"' : '') + '>' + c.lbl.replace('Zafra ', 'Z') + '</th>'; }).join('') + '</tr></thead><tbody>' + filasL +
          '<tr><td><b>Tambo</b></td>' + cols.map(function (c) { return celda(c, c.L && c.L.T, true); }).join('') + '</tr></tbody></table>' +
          '<p class="cap">' + (dias ? 'Rojo: 10 días o más arriba del tambo en esa zafra. Verde: 10 días o más abajo.' : 'Rojo: 5 puntos o más abajo del tambo en esa zafra. Verde: 5 o más arriba.') + ' Sin color los grupos de menos de 10 vacas. Más claro, la zafra que todavía no cerró.</p>';
      }
      var pev = D.pev;
      return '<section class="card"><h2>Evolución</h2>' + (prenOK() ? prenHTML(true) : '') +
        '<h3 class="vh3">Zafras</h3><p class="cap" style="margin-top:0">' + (cols.some(function (c) { return /\*/.test(c.lbl); }) ? '* reconstruida con la historia del respaldo · ' : '') + 'en gris, la zafra que todavía no cerró</p>' +
        '<table class="tbl rtbl titbl lztbl evotbl"><thead><tr><th></th>' + cols.map(function (c) { return '<th' + (c.cur ? ' style="' + gris + '"' : '') + '>' + c.lbl.replace('Zafra ', 'Z') + '</th>'; }).join('') + '</tr></thead><tbody>' + filas + '</tbody></table>' +
        graf + '<p class="cap">Tocá Servidas, Preñez total, Concepción o los intervalos para verlos por lactancia. Parto–1er servicio: abajo, el de las paridas dentro de la zafra. ' +
        '<b>En curso</b> hasta el último servicio que cuenta; <b>provisoria</b> hasta que se cierra; <b>cerrada</b>: ' + (esCont() ? 'el 15 de marzo del año siguiente' : 'con el último tacto antes del primer servicio de la zafra siguiente') + '. Al cerrarse sus números se guardan fijos y ya no cambian. ' +
        '<b>Vacas en la zafra:</b> vacas con al menos un parto, en el rodeo al inicio de servicios o paridas después, no preñadas al inicio y paridas al menos ' + pev + ' días (espera voluntaria) antes del último servicio que cuenta. Las vaquillonas entran cuando paren. ' +
        '<b>Servidas:</b> vacas en la zafra con al menos un servicio. ' +
        '<b>Excluidas:</b> descarte programado antes del fin de la zafra sin haberse preñado, las que se fueron antes de cumplir la espera voluntaria y, con varias unidades, las que pasaron vacías a otra unidad. Las que se fueron vacías después de la espera cuentan como no preñadas. ' +
        '<b>Concepción:</b> servicios a vacas en la zafra que preñaron (por tacto positivo, aunque después se haya perdido) sobre los servicios con resultado. ' +
        '<b>Preñadas a 150 y a 200 días:</b> vacas que cumplieron esos días en leche en la zafra y se preñaron antes. ' +
        '<b>Parto–1er servicio:</b> promedio de todas; aparte, el de las paridas dentro de la zafra. <b>Parto–concepción:</b> solo de las preñadas. ' +
        '<b>Pérdida de preñez:</b> vacas con tacto positivo que después dieron vacía, se volvieron a servir (más de 20 días después) o abortaron, sobre las que tuvieron tacto positivo.</p></section>';
    }
    function prenHTML(dentro) {
      if (!document.getElementById('pzCss')) {
        var st = document.createElement('style'); st.id = 'pzCss';
        st.textContent = ':root{--pz1:#C9A227;--pz0:#12274A}@media (prefers-color-scheme:dark){:root{--pz1:#E3B84A;--pz0:#7FA8EE}}' +
          '.pzl{fill:none;stroke-width:2.5;stroke-linejoin:round;stroke-linecap:round}.pzl.pz1{stroke:var(--pz1);stroke-width:3}.pzl.pz0{stroke:var(--pz0);opacity:.75}.pzl.pzm{stroke:var(--pz1);stroke-dasharray:5 4;stroke-width:2}' +
          '.mleg i.pz1{background:var(--pz1)}.mleg i.pz0{background:var(--pz0);opacity:.75}.mleg i.pzm{background:transparent;border-top:2px dashed var(--pz1);border-radius:0;height:0;margin-top:5px}' +
          '.kpis small{display:block;font-size:11.5px;color:var(--muted);margin-top:3px;font-weight:500;line-height:1.3}.pztbl{font-size:14px;table-layout:fixed;width:100%}.pztbl th:first-child{width:36%}.pztbl th,.pztbl td{text-align:right;padding:7px 2px}.pztbl th:first-child,.pztbl td:first-child{text-align:left;white-space:normal}.pztbl td small{display:block}' +
          '.pztbl tr.pzest td{font-size:12.5px;color:var(--muted);font-weight:600}.pzab tr[data-rp]{cursor:pointer}.pzfec{margin:12px 0 0;font-size:13px}';
        document.head.appendChild(st);
      }
      var D = prenDatos(), ini = D.ini, fin = D.fin, ref = D.ref, pev = D.pev;
      var p = function (n, d) { return d ? Math.round(n / d * 100) + '%' : '–'; }, dias = function (v) { return v == null ? '–' : Math.round(v) + ''; };
      var cab = dentro ? '<h3 class="vh3">Preñez de la ' + zafLbl(ini).toLowerCase() + ' ' + VTAG + '</h3>' : '<h2>Preñez de la ' + zafLbl(ini).toLowerCase() + '</h2>';
      // las fechas de la zafra van al pie, chicas; el último servicio se cambia solo si se toca "cambiar"
      var fechas = '<p class="cap pzfec">Servicios del ' + A.fmt(ini) + ' al ' + A.fmt(fin) + ' · <button class="lnk" data-a="pzfec">' + (state.pzFec ? 'listo' : 'cambiar') + '</button></p>' +
        (state.pzFec ? '<label class="secfecha">Último servicio que cuenta <input type="date" id="finZaf" value="' + fin + '" min="' + A.addDays(ini, 60) + '"></label>' +
          '<p class="cap inidef">El inicio se cambia en Tasas cada 21 días.' + (finMD() !== '02-15' ? ' Por defecto el último es el 15 de febrero · <button class="lnk" data-a="finzafdef">volver a esa fecha</button>' : '') + '</p>' : '');
      var cur = D.Zs[0];
      if (dentro && (!cur || ini > ref)) return '';
      if (!cur || ini > ref) return '<section class="card rep">' + cab + fechas + '<p class="hint">Elegí una fecha de inicio anterior al ' + A.fmt(ref) + '.</p></section>';
      var prev = D.Zs[1] && !D.Zs[1].foto ? D.Zs[1] : null, R = cur.R;
      if (dentro && !R.n0) return '';
      if (!R.n0) return '<section class="card rep">' + cab + '<p class="hint">No hay vacas en esta zafra.</p>' + fechas + '</section>';
      // hoy (o el fin de la zafra si ya terminó) y el mismo momento de la zafra anterior
      var dCur = fin < ref ? fin : ref, off = A.diffDays(dCur, ini), sem = Math.ceil(A.diffDays(fin, ini) / 7);
      var ptsC = [], ptsP = null;
      for (var w = 0; A.addDays(ini, 7 * w) <= dCur; w++) { var e = zafEn(cur.Z, A.addDays(ini, 7 * w)); ptsC.push({ w: w, v: e.v, mx: e.mx }); }
      var hoy = zafEn(cur.Z, dCur), ant = null, ant150 = null;
      if (prev) {
        ptsP = []; var semP = Math.ceil(A.diffDays(prev.fin, prev.ini) / 7); if (semP > sem) sem = semP;
        for (var wp = 0; A.addDays(prev.ini, 7 * wp) <= prev.fin; wp++) { var ep = zafEn(prev.Z, A.addDays(prev.ini, 7 * wp)); ptsP.push({ w: wp, v: ep.v }); }
        var dPrev = A.addDays(prev.ini, off); if (dPrev > prev.fin) dPrev = prev.fin;
        ant = zafEn(prev.Z, dPrev).v;
        var Qp = A.pren150(prev.an, esPren, esVacia, prev.ini, dPrev, pev, ref).filter(function (r) { return !r.excl; });
        ant150 = Qp.length ? Qp.filter(function (r) { return r.ok; }).length / Qp.length * 100 : null;
      }
      var flecha = function (a, b) { if (a == null || b == null) return ''; var d = Math.round(a) - Math.round(b); return d > 0 ? ' ▲' + d : d < 0 ? ' ▼' + (-d) : ' ='; };
      var exN = R.desc + R.antes + (R.pase || 0);
      var kpis = '<div class="kpis"><div class="tp"><b>' + (hoy.v == null ? '–' : Math.round(hoy.v) + '%') + '</b><span>Preñez acumulada</span><small>' +
        (hoy.mx != null && Math.round(hoy.mx) > Math.round(hoy.v) ? 'hasta ' + Math.round(hoy.mx) + '% con las servidas sin tacto' : hoy.num + ' de ' + hoy.den) + (ant != null ? '<br>año ant. ' + Math.round(ant) + '%' + (hoy.mx - hoy.v <= 5 ? flecha(hoy.v, ant) : '') : '') + '</small></div>' +
        '<div><b>' + p(R.ok150, R.n150) + '</b><span>Preñadas a 150 días en leche</span><small>' + R.ok150 + ' de ' + R.n150 + (R.pend150 ? ' · ' + R.pend150 + ' sin tacto' : '') + (ant150 != null ? '<br>año ant. ' + Math.round(ant150) + '%' + flecha(R.n150 ? R.ok150 / R.n150 * 100 : null, ant150) : '') + '</small></div>' +
        '<div><b>' + p(exN, R.n0) + '</b><span>Excluidas</span><small>' + R.desc + ' descarte' + (R.antes ? ' · ' + R.antes + ' se fueron antes de la espera' : '') + (R.pase ? ' · ' + R.pase + ' pasaron vacías a otra unidad' : '') + '</small></div></div>' +
        '<p class="cap">' + (fin < ref ? 'Zafra terminada el ' + A.fmt(fin) : 'Al ' + A.fmt(ref) + ', semana ' + Math.floor(off / 7) + ' de ' + sem) + '. ' + R.n + ' vacas en la zafra' + (R.salV ? '; ' + R.salV + ' se fueron vacías y cuentan como no preñadas' : '') + '.' + (prev ? ' La zafra anterior, al mismo día de servicios.' : '') + '</p>';
      var leg = '<div class="mleg"><span><i class="pz1"></i>' + zafLbl(ini) + '</span><span><i class="pzm"></i>con servidas sin tacto</span>' + (prev ? '<span><i class="pz0"></i>' + zafLbl(prev.ini) + '</span>' : '') + '</div>';
      // vacas con más de 150 días en leche sin preñar, hoy
      var abiertas = DB.animales.filter(function (a) { return (a.cat === 'vaca' || a.cat === 'seca') && a.estado !== 'prenada' && !a.rech && a.pFecha && A.diffDays(ref, a.pFecha) > 150; })
        .sort(function (a, b) { return a.pFecha < b.pFecha ? -1 : 1; });
      var lista = abiertas.length ? '<button class="despbtn" data-a="pzab" aria-expanded="' + !!state.pzAb + '"><span>Vacas con más de 150 días en leche sin preñar (' + abiertas.length + ')</span><span class="chev">' + (state.pzAb ? 'ocultar' : 'ver') + '</span></button>' +
        (state.pzAb ? '<table class="tbl rtbl pzab"><thead><tr><th>RP</th><th>Días en leche</th><th>Servicios</th><th>Estado</th></tr></thead><tbody>' + abiertas.map(function (a) {
          return '<tr data-rp="' + esc(a.rp) + '"><td><b>' + esc(a.rp) + '</b></td><td>' + A.diffDays(ref, a.pFecha) + '</td><td>' + (a.sN || 0) + (a.sFecha ? '<small>últ. ' + A.fmt(a.sFecha).slice(0, 5) + '</small>' : '') + '</td><td>' + esc(LABEL[a.estado] || a.result || '–') + '</td></tr>';
        }).join('') + '</tbody></table><p class="cap">Sin preñez confirmada y sin descarte programado. Tocá una para ver su ficha.</p>' : '') : '';
      if (dentro) return '<div class="rep pzin">' + cab + kpis + leg + prenChart(ptsC, ptsP, sem || 1) + lista + fechas + '</div>';
      var card1 = '<section class="card rep">' + cab + kpis + leg + prenChart(ptsC, ptsP, sem || 1) + lista + fechas + '</section>';
      // cierre de zafra: de la más vieja a la actual
      var Zc = D.Zs.slice().reverse();
      var fila = function (tit, f) { return '<tr><td>' + tit + '</td>' + Zc.map(function (z) { return '<td>' + f(z.R, z) + '</td>'; }).join('') + '</tr>'; };
      var card2 = '<section class="card"><h2>Comparar zafras</h2>' +
        '<table class="tbl rtbl pztbl"><thead><tr><th></th>' + Zc.map(function (z) { return '<th>' + z.lbl + '</th>'; }).join('') + '</tr></thead><tbody>' +
        '<tr class="pzest"><td>Estado</td>' + Zc.map(function (z) { return '<td>' + z.estado + '</td>'; }).join('') + '</tr>' +
        fila('Vacas en la zafra', function (R) { return nf(R.n); }) +
        // en una zafra abierta, las servidas sin tacto no son vacías: van aparte (y la preñez muestra hasta dónde puede llegar)
        fila('<b>Preñez total</b>', function (R) { return '<b>' + p(R.pren, R.n) + '</b><small>' + R.pren + ' de ' + R.n + '</small>' + (R.pend > R.n * 0.05 ? '<small>hasta ' + p(R.pren + R.pend, R.n) + '</small>' : ''); }) +
        fila('No preñadas', function (R) { var v = R.vac - (R.pend || 0); return nf(v) + (R.salV ? '<small>' + R.salV + ' se fueron</small>' : ''); }) +
        (Zc.some(function (z) { return z.R.pend; }) ? fila('Servidas sin tacto', function (R) { return nf(R.pend || 0); }) : '') +
        fila('Excluidas', function (R) { var e = R.desc + R.antes + (R.pase || 0); return p(e, R.n0) + '<small>' + e + '</small>'; }) +
        fila('Concepción de la zafra', function (R) { return R.sRes == null ? '–' : p(R.sOk, R.sRes) + '<small>' + R.sOk + ' de ' + R.sRes + ' serv.</small>'; }) +
        fila('Preñadas a 150 días en leche', function (R) { return p(R.ok150, R.n150); }) +
        fila('Parto – 1er servicio (días)', function (R) { return dias(R.ipps) + '<small>en zafra ' + dias(R.ippsT) + '</small>'; }) +
        fila('Parto – concepción (días)', function (R) { return dias(R.ipc); }) +
        fila('Pérdida de preñez', function (R) { return p(R.perd, R.conf) + '<small>' + R.perd + ' de ' + R.conf + '</small>'; }) +
        '</tbody></table>' +
        '<p class="cap"><b>En curso</b> hasta el último servicio que cuenta; <b>provisoria</b> mientras falten tactar servicios; <b>cerrada</b> cuando no quedan servicios sin tacto (o son menos del 5%) y pasaron 35 días del fin. Al cerrarse, sus números se guardan fijos. La pérdida de preñez sigue sumando hasta el parto. ' +
          '<b>Vacas en la zafra:</b> vacas con al menos un parto, en el rodeo al inicio de servicios o paridas después, no preñadas al inicio y paridas al menos ' + pev + ' días (espera voluntaria) antes del último servicio que cuenta. Las vaquillonas entran cuando paren. ' +
          '<b>Preñez acumulada:</b> preñadas por tacto (o por el parto siguiente), ubicadas en la fecha del servicio que las preñó, sobre las vacas de la zafra ya paridas a esa fecha. La línea punteada suma las servidas que todavía no tienen tacto ni repitieron: es lo máximo que puede dar. ' +
          '<b>Excluidas:</b> marcadas como descarte programado antes del fin de la zafra sin haberse preñado, las que se fueron antes de cumplir la espera voluntaria y, con varias unidades, las que pasaron vacías a otra unidad (cada vaca cuenta en la unidad donde estaba en cada fecha). Las que se fueron (venta o muerte) vacías después de la espera cuentan como no preñadas. ' +
          '<b>Preñadas a 150 días en leche:</b> vacas que cumplieron 150 días en leche en la zafra y se preñaron antes. ' +
          '<b>Parto – 1er servicio:</b> promedio de todas; las paridas antes del inicio esperan a que empiecen los servicios, por eso se muestra aparte el de las paridas dentro de la zafra. ' +
          '<b>Parto – concepción:</b> solo de las preñadas; leelo junto con las vacías. ' +
          '<b>Concepción de la zafra:</b> servicios a vacas en la zafra que preñaron (por tacto positivo, aunque después se haya perdido) sobre los servicios con resultado; los que todavía no tienen tacto ni repitieron no cuentan. ' +
          '<b>Pérdida de preñez:</b> vacas con tacto positivo que después dieron vacía, se volvieron a servir (más de 20 días después) o abortaron, sobre las que tuvieron tacto positivo.' +
          (R.est ? ' Esta zafra tiene ' + R.est + ' preñeces sin servicio anotado (toro): su fecha de concepción es estimada.' : '') + '</p>' +
        '</section>';
      return card1 + card2;
    }
    /* ----- reproducción de vaquillonas por zafra (1/5 al 30/4): servicios antes del primer parto ----- */
    function vaqZafra(y, ref) {
      var d0 = y + '-05-01', d1 = (y + 1) + '-04-30';
      var R = { serv: 0, ok: 0, mal: 0, pend: 0, s1ok: 0, s1mal: 0, nVaq: 0, pren: 0, vac: 0, espera: 0, baja: 0, edad: [], meses: {}, toros: {}, ins: {}, det: {} };
      var an = DB.animales.map(function (a) { return { rp: a.rp, h: DB.hist[a.rp], salida: null }; }).concat((DB.bajas || []).map(function (b) { return { rp: b.key, h: DB.hist[b.key], salida: b.bFecha || null }; }));
      var f5 = function (d) { return A.fmt(d).slice(0, 5); };
      an.forEach(function (x) {
        var h = x.h; if (!h || !h.ev) return;
        var p1 = h.pa && h.pa.length ? h.pa[0][0] : '9999';
        var sv = h.ev.filter(function (e) { return e[1] === 'S' && e[0] < p1; });
        var svz = sv.filter(function (e) { return e[0] >= d0 && e[0] <= d1 && e[0] <= ref; });
        if (!svz.length) return;
        // concepción: por el parto (fecha de concepción o servicio compatible con la gestación) o por el último tacto positivo
        var conc = null, src = '';
        if (p1 !== '9999') {
          src = 'parto ' + A.fmt(p1);
          conc = h.pa[0][4] || null;
          if (!conc) { var est = A.addDays(p1, -A.GEST), best = null; sv.forEach(function (e) { var d = Math.abs(A.diffDays(e[0], est)); if (d <= 20 && (!best || d < best[1])) best = [e[0], d]; }); conc = best ? best[0] : null; }
        } else {
          // un tacto positivo solo confirma servicios de al menos 28 días antes (antes no se puede diagnosticar)
          var pos = (h.ta || []).filter(function (t) { return t[0] > sv[0][0] && esPren(t[1]); });
          if (pos.length) { var T = pos[pos.length - 1][0], antes = sv.filter(function (e) { return A.diffDays(T, e[0]) >= 28; }); conc = antes.length ? antes[antes.length - 1][0] : null; var tc = pos[pos.length - 1][1], tn = DB.codes && DB.codes[tc] ? DB.codes[tc][0] || tc : tc; src = 'tacto «' + esc(tn) + '» ' + f5(T); }
        }
        var neg = (h.ta || []).filter(function (t) { return t[0] > sv[0][0] && t[0] < p1 && !esPren(t[1]); }).map(function (t) { return t[0]; });
        R.nVaq++;
        if (h.fn && h.fn > '1980') R.edad.push(A.diffDays(svz[0][0], h.fn) / 30.44);
        svz.forEach(function (e, i) {
          var r = null, k = e[0].slice(0, 7), por = '';
          var j = sv.indexOf(e), sig = sv[j + 1] && sv[j + 1][0] <= ref ? sv[j + 1][0] : null, ng = neg.filter(function (d) { return d > e[0] && A.diffDays(d, e[0]) >= 25; })[0];
          if (conc && e[0] <= conc) { r = e[0] === conc ? 'ok' : 'mal'; por = r === 'ok' ? src : sig ? 'repitió ' + f5(sig) : src; }
          else if (!conc) {
            r = sig || ng ? 'mal' : A.diffDays(ref, e[0]) < 24 ? null : 'pend';
            por = sig ? 'repitió ' + f5(sig) : ng ? 'tacto vacía ' + f5(ng) : 'sin diagnóstico';
          }
          if (!r) return;
          (R.det[k] = R.det[k] || []).push({ rp: x.rp, f: e[0], toro: e[2] || '', r: r, por: por });
          R.serv++; R[r]++;
          var M = R.meses[k] = R.meses[k] || { ok: 0, mal: 0, pend: 0 }; M[r]++;
          var tk = String(e[2] || '').trim() || 'Sin dato de toro', B = R.toros[tk] = R.toros[tk] || { ok: 0, mal: 0, pend: 0, s1ok: 0, s1mal: 0 }; B[r]++;
          if (i === 0 && r !== 'pend') B[r === 'ok' ? 's1ok' : 's1mal']++;
          var ik = String(e[3] || '').trim() || 'Sin dato de inseminador', I = R.ins[ik] = R.ins[ik] || { ok: 0, mal: 0, pend: 0, s1ok: 0, s1mal: 0 }; I[r]++;
          if (i === 0 && r !== 'pend') I[r === 'ok' ? 's1ok' : 's1mal']++;
          if (i === 0 && r !== 'pend') R[r === 'ok' ? 's1ok' : 's1mal']++;
        });
        var cz = conc && conc >= d0 && conc <= d1;
        if (cz) R.pren++;
        else if (x.salida) R.baja++;
        else if (conc) R.espera++; // preñada antes de la zafra (no debería pasar)
        else { var ult = svz[svz.length - 1][0], fallo = neg.some(function (d) { return d > ult && A.diffDays(d, ult) >= 25; }); if (fallo) R.vac++; else R.espera++; }
      });
      R.edad.sort(function (a, b) { return a - b; });
      R.edadMed = R.edad.length ? R.edad[Math.floor(R.edad.length / 2)] : null;
      return R;
    }
    // por semen (toro): los de 5 servicios o más, el resto junto en "Otros"
    function torosVaqHTML(Z, zt, campo, titulo, col) {
      campo = campo || 'toros'; titulo = titulo || 'Por semen'; col = col || 'Toro';
      var p = function (n, d) { return d ? Math.round(n / d * 100) + '%' : '–'; };
      var G = Z[campo], L = Object.keys(G).map(function (k) { var b = G[k]; return { k: k, b: b, n: b.ok + b.mal + b.pend }; }).sort(function (a, b) { return b.n - a.n; });
      if (!L.length) return '';
      var big = L.filter(function (t) { return t.n >= 5; }), chic = L.filter(function (t) { return t.n < 5; });
      if (chic.length) { var o = { ok: 0, mal: 0, pend: 0, s1ok: 0, s1mal: 0 }; chic.forEach(function (t) { Object.keys(o).forEach(function (q) { o[q] += t.b[q]; }); }); big.push({ k: 'Otros (' + chic.length + ')', b: o, n: o.ok + o.mal + o.pend, otros: true }); }
      return '<h3 class="vh3">' + titulo + ' · zafra ' + zt + '</h3><table class="tbl rtbl vtbl"><thead><tr><th>' + col + '</th><th>Serv.</th><th>1er serv.</th><th>Concep.</th><th>Conc. máx.</th></tr></thead><tbody>' +
        big.map(function (t) { var b = t.b; return '<tr><td>' + (t.otros ? '<i>' + esc(t.k) + '</i>' : '<b>' + esc(t.k) + '</b>') + '</td><td>' + t.n + '</td><td>' + p(b.s1ok, b.s1ok + b.s1mal) + '<small>' + b.s1ok + '/' + (b.s1ok + b.s1mal) + '</small></td><td>' + p(b.ok, b.ok + b.mal) + '<small>' + b.ok + '/' + (b.ok + b.mal) + '</small></td><td>' + p(b.ok + b.pend, t.n) + '</td></tr>'; }).join('') +
        '</tbody></table>' + (campo === 'ins' ? '<p class="cap">Con pocos servicios (menos de 20) la diferencia entre toros o inseminadores puede ser casualidad.</p>' : '');
    }
    function vaqHTML() {
      if (DB.fuente !== 'syscaw' || !DB.hist) return '';
      var ref = DB.fecha || today(), y = +ref.slice(0, 4); if (ref.slice(5) < '05-01') y--;
      var Z = vaqZafra(y, ref), Za = vaqZafra(y - 1, ref);
      if (!Z.nVaq && !Za.nVaq) return '';
      var p = function (n, d) { return d ? Math.round(n / d * 100) + '%' : '–'; };
      var zt = function (a) { return a + '-' + String(a + 1).slice(2); };
      var f5x = function (d) { return A.fmt(d).slice(0, 5); };
      // vaquillonas en el rodeo de 15 meses o más que todavía no tienen servicio
      var sinS = DB.animales.filter(function (a) { if (a.cat !== 'vaquillona') return false; var h = DB.hist[a.rp]; if (!h || !h.fn || A.diffDays(ref, h.fn) < 15 * 30.44) return false; return !h.ev.some(function (e) { return e[1] === 'S'; }); }).length;
      var fila = function (t, f, b) { return '<tr><td>' + t + '</td><td><b>' + f(Z) + '</b></td><td>' + (Za.nVaq ? f(Za) : '–') + '</td></tr>'; };
      var RL = { ok: 'Preñó', mal: 'No preñó', pend: 'Sin resultado' };
      var meses = Object.keys(Z.meses).sort().map(function (k) {
        var m = Z.meses[k], dn = m.ok + m.mal + m.pend, ab = state.vaqMes === k;
        var det = ab ? '<tr class="ralrow"><td colspan="4"><div class="vdet">' + (Z.det[k] || []).sort(function (a, b) { return a.f < b.f ? -1 : 1; }).map(function (d) {
          return '<button class="vdrow" data-rp="' + esc(d.rp) + '"><b>' + esc(d.rp) + '</b><span>' + f5x(d.f) + (d.toro ? ' · ' + esc(d.toro) : '') + '</span><span class="vr ' + d.r + '">' + RL[d.r] + '<small>' + d.por + '</small></span></button>';
        }).join('') + '</div></td></tr>' : '';
        return '<tr class="vmes" data-vmes="' + k + '" aria-expanded="' + ab + '"><td>' + A.MESES[+k.slice(5, 7) - 1] + ' <small>' + k.slice(2, 4) + '</small></td><td>' + dn + '</td><td>' + p(m.ok, m.ok + m.mal) + '<small>' + m.ok + '/' + (m.ok + m.mal) + '</small></td><td>' + p(m.ok + m.pend, dn) + '</td></tr>' + det;
      }).join('');
      return '<section class="card rep"><h2>Reproducción de vaquillonas</h2>' +
        '<p class="cap">Servicios antes del primer parto, por zafra (del 1 de mayo al 30 de abril).</p>' +
        (Z.nVaq ? '<div class="kpis"><div><b>' + p(Z.s1ok, Z.s1ok + Z.s1mal) + '</b><span>Concepción 1er servicio</span></div><div><b>' + p(Z.ok, Z.ok + Z.mal) + '</b><span>Concepción</span></div><div class="tp"><b>' + p(Z.pren, Z.nVaq - Z.baja) + '</b><span>Preñadas</span></div></div>' : '<p class="hint">Todavía no hay vaquillonas servidas en la zafra ' + zt(y) + '.</p>') +
        '<table class="tbl rtbl vtbl"><thead><tr><th></th><th>Zafra ' + zt(y) + '</th><th>Zafra ' + zt(y - 1) + '</th></tr></thead><tbody>' +
        fila('Vaquillonas servidas', function (R) { return nf(R.nVaq); }) +
        fila('Preñadas', function (R) { return nf(R.pren) + ' <small>' + p(R.pren, R.nVaq - R.baja) + '</small>'; }) +
        fila('Vacías al tacto', function (R) { return nf(R.vac); }) +
        fila('Servidas sin resultado', function (R) { return nf(R.espera); }) +
        fila('Concepción 1er servicio', function (R) { return p(R.s1ok, R.s1ok + R.s1mal) + ' <small>' + R.s1ok + '/' + (R.s1ok + R.s1mal) + '</small>'; }) +
        fila('Concepción (todos)', function (R) { return p(R.ok, R.ok + R.mal) + ' <small>' + R.ok + '/' + (R.ok + R.mal) + '</small>'; }) +
        fila('Servicios por preñez', function (R) { return R.ok ? nf((R.ok + R.mal) / R.ok, 1) : '–'; }) +
        fila('Edad al 1er servicio', function (R) { return R.edadMed != null ? nf(R.edadMed, 1) + ' <small>meses</small>' : '–'; }) +
        '</tbody></table>' +
        (sinS ? '<p class="cap"><b>' + sinS + (sinS === 1 ? ' vaquillona' : ' vaquillonas') + '</b> de 15 meses o más en el rodeo todavía sin servicio.</p>' : '') +
        torosVaqHTML(Z, zt(y)) + torosVaqHTML(Z, zt(y), 'ins', 'Por inseminador', 'Inseminador') +
        (meses ? '<h3 class="vh3">Por mes · zafra ' + zt(y) + '</h3><p class="cap">Tocá un mes para ver cada vaquillona y de dónde sale su resultado.</p><table class="tbl rtbl"><thead><tr><th>Mes</th><th>Servicios</th><th>Concep.</th><th>Conc. máx.</th></tr></thead><tbody>' + meses + '</tbody></table>' : '') +
        '<p class="cap"><b>Concepción:</b> servicios que preñaron / servicios con resultado conocido (por tacto, parto o nuevo servicio). <b>Conc. máx.:</b> contando como preñadas las servidas que no repitieron ni dieron vacía al tacto (solo servicios con 24 días o más). <b>Preñadas:</b> vaquillonas que quedaron preñadas en la zafra / servidas que siguen en el rodeo o se preñaron antes de salir. <b>Edad al 1er servicio:</b> mediana. Las vaquillonas vendidas o muertas sin preñez no cuentan para el % de preñadas.</p>' +
        '</section>';
    }
    // alertas por toro e inseminador en la temporada: aviso solo cuando uno repite claramente más que el resto (sin tabla)
    /* concepción por toro y por inseminador de una lista de servicios (un ciclo o todo el período);
       con minimo > 0, los de menos servicios van juntos en "Otros" */
    /* toros o inseminadores que repiten más que el resto: 20 servicios o más, concepción máxima más de 10 puntos por debajo
       del resto (con 20 servicios o más) y una diferencia que no se explica por casualidad (prueba de dos proporciones, 95%).
       "El resto" son los que andan normal: se marca el peor, se lo saca del resto y se vuelve a comparar, así un toro malo no
       tapa a otro; la prueba estadística frena el corte cuando ya no hay diferencias reales. Devuelve { nombre: { mx, rmx, n } }
       Además: nunca es aviso una concepción máxima de 50% o más (es buena aunque otro ande mejor), y los toros que parecen de
       monta (servicio anotado a la preñez: concepción de 85% o más con 10 servicios con resultado) no entran en la comparación. */
    var CONC_OK = 50;
    function probMonta(svs) {
      var G = {}; svs.forEach(function (s) { var k = String(s.toro || '').trim(); if (!k) return; var g = G[k] || (G[k] = { ok: 0, mal: 0 }); if (s.r !== 'pend') g[s.r]++; });
      var M = {}; Object.keys(G).forEach(function (k) { var g = G[k], d = g.ok + g.mal; if (d >= 10 && g.ok / d >= 0.85) M[k] = Math.round(g.ok / d * 100); });
      return M;
    }
    function repitenMas(svs, campo) {
      var mon = campo === 'toro' ? probMonta(svs) : {};
      var G = {}; svs.forEach(function (s) { var k = String(s[campo] || '').trim(); if (!k || mon[k] != null) return; var g = G[k] || (G[k] = { ok: 0, pend: 0, mal: 0 }); g[s.r]++; });
      var malos = {}, sigue = true;
      while (sigue) {
        sigue = false; var peor = null;
        var R = { ok: 0, pend: 0, mal: 0 }; Object.keys(G).forEach(function (k) { if (!malos[k]) { R.ok += G[k].ok; R.pend += G[k].pend; R.mal += G[k].mal; } });
        Object.keys(G).forEach(function (k) {
          if (malos[k]) return; var g = G[k], n = g.ok + g.pend + g.mal, rn = R.ok + R.pend + R.mal - n; if (n < 20 || rn < 20) return;
          var x1 = g.ok + g.pend, x2 = R.ok - g.ok + R.pend - g.pend, mx = x1 / n * 100, rmx = x2 / rn * 100;
          var pp = (x1 + x2) / (n + rn), se = Math.sqrt(pp * (1 - pp) * (1 / n + 1 / rn)), z = se > 0 ? (x2 / rn - x1 / n) / se : 0;
          if (mx < CONC_OK && mx < rmx - 10 && z >= 1.96 && (!peor || mx - rmx < peor.mx - peor.rmx)) peor = { k: k, mx: mx, rmx: rmx, n: n };
        });
        if (peor) { malos[peor.k] = peor; sigue = true; }
      }
      return malos;
    }
    // cerrar: atributo del botón que cierra el recuadro (el mismo toque que lo abrió)
    function tiHTML(svs, sub, minimo, cerrar) {
      var p = function (n, d) { return d ? Math.round(n / d * 100) + '%' : '–'; };
      var cab = '<div class="tihead"><span><small>Concepción por toro e inseminador</small><b>' + esc(sub) + '</b></span>' + (cerrar ? '<button class="ticerrar" ' + cerrar + ' aria-label="Cerrar">Cerrar ✕</button>' : '') + '</div>';
      if (!svs.length) return '<div class="tibox">' + cab + '<p class="cap">Sin servicios en este ' + (minimo ? 'período' : 'ciclo') + '.</p></div>';
      var avisos = [];
      var tabla = function (campo, col, sinDato) {
        var MAL = repitenMas(svs, campo);
        Object.keys(MAL).forEach(function (k) { var m = MAL[k]; avisos.push('<p class="ralerta">⚠ ' + (campo === 'toro' ? 'El toro' : 'El inseminador') + ' <b>' + esc(k) + '</b> repite más que el resto: ' + Math.round(m.mx) + '% de concepción máxima contra ' + Math.round(m.rmx) + '% del resto (' + m.n + ' servicios).</p>'); });
        var G = {};
        svs.forEach(function (s) { var k = String(s[campo] || '').trim() || sinDato; var g = G[k] = G[k] || { ok: 0, mal: 0, pend: 0 }; g[s.r]++; });
        var L = Object.keys(G).map(function (k) { var g = G[k]; return { k: k, g: g, n: g.ok + g.mal + g.pend, sd: k === sinDato }; })
          .sort(function (a, b) { return a.sd !== b.sd ? (a.sd ? 1 : -1) : b.n - a.n || (a.k < b.k ? -1 : 1); });
        if (minimo) {
          var chic = L.filter(function (t) { return t.n < minimo && !t.sd; });
          if (chic.length > 1) {
            var o = { ok: 0, mal: 0, pend: 0 }; chic.forEach(function (t) { o.ok += t.g.ok; o.mal += t.g.mal; o.pend += t.g.pend; });
            L = L.filter(function (t) { return chic.indexOf(t) < 0; }); L.push({ k: 'Otros (' + chic.length + ')', g: o, n: o.ok + o.mal + o.pend, otros: true });
          }
        }
        var fila = function (t, tot) { var g = t.g, mal = !tot && MAL[t.k]; return '<tr' + (tot ? ' class="ttot"' : mal ? ' class="tmal"' : '') + '><td>' + (t.otros || t.sd ? '<i>' + esc(t.k) + '</i>' : '<b>' + (mal ? '⚠ ' : '') + esc(t.k) + '</b>') + '</td><td>' + t.n + '</td><td>' + p(g.ok, g.ok + g.mal) + '<small>' + g.ok + '/' + (g.ok + g.mal) + '</small></td><td>' + p(g.ok + g.pend, t.n) + '<small>' + (g.ok + g.pend) + '/' + t.n + '</small></td></tr>'; };
        var T = { ok: 0, mal: 0, pend: 0 }; svs.forEach(function (s) { T[s.r]++; });
        return '<table class="tbl rtbl vtbl titbl"><thead><tr><th>' + col + '</th><th>Serv.</th><th>Concep.</th><th>Conc. máx.</th></tr></thead><tbody>' +
          L.map(function (t) { return fila(t); }).join('') + (L.length > 1 ? fila({ k: 'Total', g: T, n: svs.length }, true) : '') + '</tbody></table>';
      };
      return '<div class="tibox">' + cab +
        '<h3 class="vh3">Por toro</h3>' + tabla('toro', 'Toro', 'Sin dato de toro') +
        '<h3 class="vh3">Por inseminador</h3>' + tabla('ins', 'Inseminador', 'Sin dato de inseminador') + avisos.join('') +
        (function () { var M = probMonta(svs), k = Object.keys(M); return k.length ? '<p class="cap">' + k.map(function (t) { return '<b>' + esc(t) + '</b> (' + M[t] + '%)'; }).join(', ') + (k.length === 1 ? ' parece un toro de monta' : ' parecen toros de monta') + ' (servicio anotado a la preñez): no se usa' + (k.length === 1 ? '' : 'n') + ' para comparar.</p>' : ''; })() +
        '<p class="cap">Concepción: servicios que preñaron / servicios con resultado. Conc. máx.: contando como preñadas las que no repitieron. Solo se avisa si la concepción máxima es menor a ' + CONC_OK + '% y claramente peor que el resto. Con pocos servicios (menos de 20) la diferencia puede ser casualidad.</p></div>';
    }
    function torosHTML(svs) {
      var grupo = function (campo, quien) {
        var M = repitenMas(svs, campo);
        return Object.keys(M).map(function (k) { var m = M[k]; return '<p class="ralerta">⚠ ' + quien + ' <b>' + esc(k) + '</b> repite más que el resto: ' + Math.round(m.mx) + '% de concepción máxima contra ' + Math.round(m.rmx) + '% del resto (' + m.n + ' servicios en la temporada).</p>'; });
      };
      // una sola línea; los avisos se ven al tocarla
      var T = grupo('toro', 'El toro'), I = grupo('ins', 'El inseminador'), n = T.length + I.length;
      if (!n) return '';
      var qu = T.length && I.length ? 'toro o inseminador' : T.length ? (T.length === 1 ? 'toro' : 'toros') : (I.length === 1 ? 'inseminador' : 'inseminadores');
      var txt = n === 1 ? '1 ' + qu + ' repite más que el resto' : n + ' ' + qu + (T.length && I.length ? '' : '') + ' repiten más que el resto';
      if (T.length && I.length) txt = n + ' avisos de toro o inseminador';
      return '<button class="ralbtn" data-a="toroal" aria-expanded="' + !!state.toroAb + '"><span>⚠ ' + txt + '</span><span class="chev">' + (state.toroAb ? 'ocultar' : 'ver') + '</span></button>' +
        (state.toroAb ? T.concat(I).join('') : '');
    }
    /* ----- Rodeo › Informes (dic 2026, solo modo veterinario) -----
       Toros, semen (tipo y pajuelas por toro), inseminadores, número de servicio y días de parida al servicio,
       de una zafra o la evolución de hasta 4 zafras. Vacas: los servicios de la zafra (del inicio de servicios al último
       servicio que cuenta); vaquillonas: del 1 de mayo al 30 de abril (en los de parición continua, la misma zafra de enero
       a diciembre). Cada servicio con su resultado (A.servDet). Las tarjetas se comparten como imagen con el ícono de arriba. */
    var INFC = { k: null, r: null }, INF_DIS = 'c';
    var INF_R = [['toro', 'Toros'], ['semen', 'Semen'], ['ins', 'Inseminadores'], ['ns', 'Nº de servicio'], ['dp', 'Días de parida']];
    var INF_TIPO = { s: 'Sexado', n: 'Convencional', c: 'Carne', m: 'Toro (monta)', x: 'Sin dato' };
    var INF_DP = [[0, 59, 'Menos de 60'], [60, 89, '60 a 89'], [90, 119, '90 a 119'], [120, 179, '120 a 179'], [180, 99999, '180 y más']];
    function rinfDatos() {
      var ref = DB.fecha || today(), ini = inicio21(), cont = esCont(), desde = DB.desdeHist || '0000';
      var k = (DB.guardada || 0) + '|' + (DB.sel ? DB.sel.join(',') : '') + '|' + DB.animales.length + '|' + ini + '|' + ref + '|' + finMD() + '|' + (getP('gtoros') || '');
      if (INFC.k === k) return INFC.r;
      var Zs = [], y = +ini.slice(0, 4);
      for (var j = 0; j < 4; j++) {
        var y0 = y - j, i0 = j ? zafIni(y0, ini) : ini; if (!i0 || i0 > ref) continue;
        var qa = cont ? i0 : y0 + '-05-01'; if (j && qa < desde) continue;
        var f0 = finZaf(i0);
        Zs.push({ ini: i0, lbl: zafLbl(i0), v0: i0, v1: f0 < ref ? f0 : ref, q0: qa, q1: cont ? f0 : (y0 + 1) + '-04-30', S: [], curso: ref <= f0 });
      }
      if (Zs.length) {
        var u = Zs[Zs.length - 1], d0 = u.q0 < u.v0 ? u.q0 : u.v0;
        var TM = gToros();
        var tipo = function (nom, crudo) {
          if (!nom) return 'x';
          if (/^toro\b/i.test(nom) || /^toro\b/i.test(crudo)) return 'm';
          return TM[nom] || gAutoTipo(crudo) || 'n';
        };
        var an = DB.animales.map(function (a) { return { rp: a.rp, h: DB.hist[a.rp] }; }).concat((DB.bajas || []).map(function (b) { return { rp: b.rp, h: DB.hist[b.key] }; }));
        an.forEach(function (x) {
          A.servDet(x.h, esPren, esVacia, d0, ref, ref).forEach(function (s) {
            var vq = s.lac === 0, Z = null;
            Zs.forEach(function (z) { if (vq ? s.f >= z.q0 && s.f <= z.q1 : s.f >= z.v0 && s.f <= z.v1) Z = z; });
            if (!Z) return;
            var nom = gNomToro(s.toro) || '';
            Z.S.push({ rp: x.rp, f: s.f, r: s.r, perd: s.perd, ns: s.ns, del: s.del, c: vq ? 'q' : 'v', toro: nom, tp: tipo(nom, s.toro), ins: s.ins });
          });
        });
        // toros que parecen de monta (servicio anotado a la preñez) cuentan como monta en el tipo de semen y no suman pajuelas
        Zs.forEach(function (z) { var M = probMonta(z.S); z.monta = M; z.S.forEach(function (s) { if (M[s.toro] != null) s.tp = 'm'; }); });
      }
      INFC = { k: k, r: { Zs: Zs, ref: ref } };
      return INFC.r;
    }
    function infCss() {
      if (document.getElementById('infCss')) return;
      var st = document.createElement('style'); st.id = 'infCss';
      st.textContent = '.infrep1{flex-wrap:nowrap;padding-bottom:6px;margin-top:2px}.infrep1 .fchip{min-height:38px;padding:6px 14px}' +
        '.secsel.infins,.secsel.infsl{margin:4px 0 6px}.secsel.infins>span,.secsel.infsl>span{min-width:86px}.secsel.infsl>span{min-width:52px}.secsel.infins{margin:2px 4px 10px}' +
        '.infrc{display:flex;gap:6px;margin:0 0 8px}.infrc .fchip{flex:1;min-height:36px;padding:5px 0;text-align:center;white-space:nowrap;font-size:14px}.infrc.infins{margin:2px 0 10px;flex-wrap:wrap}.infrc.infins .fchip{flex:1 1 22%}' +
        '.kpis .kmal b{color:#B3261E}' +
        '.infdd{display:grid;grid-template-columns:repeat(auto-fit,minmax(0,1fr));gap:8px;margin:2px 0 10px}.infdd1{display:flex;flex-direction:column;gap:3px;min-width:0}.infdd1 small{font-size:12px;font-weight:700;color:var(--muted);letter-spacing:.02em;padding-left:2px}' +
        '.infdd1 select{appearance:none;-webkit-appearance:none;width:100%;min-height:42px;padding:6px 28px 6px 12px;border:1.5px solid var(--line);border-radius:12px;background:var(--surface) url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2712%27 height=%2712%27 viewBox=%270 0 24 24%27%3E%3Cpath d=%27M6 9l6 6 6-6%27 fill=%27none%27 stroke=%27%23889%27 stroke-width=%273%27 stroke-linecap=%27round%27/%3E%3C/svg%3E") no-repeat right 10px center;font:inherit;font-size:15px;font-weight:700;color:var(--ink);text-overflow:ellipsis}' +
        '.inftbl td:not(:first-child),.inftbl th:not(:first-child){text-align:right;white-space:nowrap}.inftbl td:first-child{overflow-wrap:break-word;hyphens:manual}.inftbl tr.ttot td{border-top:2px solid var(--line);font-weight:700}' +
        '.inftbl td.infm,.inftbl td.infm small{color:#B3261E}.inftbl tr.infal td:first-child b{color:#B3261E}.inftbl td small{display:block}' +
        '.insk{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:6px 0 4px}.insk>div{background:var(--chip,rgba(127,127,127,.10));border-radius:12px;padding:10px 12px}.insk small{display:block;font-size:12.5px;color:var(--muted);font-weight:600}.insk b{display:block;font-size:30px;font-weight:800;line-height:1.15;color:var(--ink)}.insk b.infm{color:#B3261E}.inshist{margin:10px 0 2px;font-size:14px;color:var(--muted)}.inshist b{color:var(--ink)}' +
        '.infevo{table-layout:fixed;font-size:14px}.infevo th:first-child{width:38%}.infevo th{font-size:12.5px}.infevo td{padding:6px 2px}.infevo td:first-child b{font-size:14px}' +
        '.infpill{display:inline-block;font-size:11px;font-weight:700;padding:1px 6px;border-radius:999px;background:rgba(127,127,127,.12);color:var(--muted);margin-left:4px;vertical-align:1px}.infpill.s{background:rgba(46,196,182,.18);color:#13877C}.infpill.c{background:rgba(186,117,23,.16);color:#854F0B}' +
        '@media (prefers-color-scheme:dark){.inftbl td.infm,.inftbl td.infm small,.inftbl tr.infal td:first-child b{color:#F2B8B5}.infpill.s{color:#5DCAA5}.infpill.c{color:#EF9F27}}';
      document.head.appendChild(st);
    }
    function infG() { return { ok: 0, mal: 0, pend: 0, perd: 0, n: 0 }; }
    function infSum(S, kf) {
      var G = {}; S.forEach(function (s) { var k = kf(s); if (k == null) return; var g = G[k] || (G[k] = infG()); g[s.r]++; g.n++; if (s.perd) g.perd++; });
      return G;
    }
    function infTot(S) { var T = infG(); S.forEach(function (s) { T[s.r]++; T.n++; if (s.perd) T.perd++; }); return T; }
    function infPct(n, d) { return d ? Math.round(n / d * 100) : null; }
    // celda de concepción: % y servicios con resultado; en rojo si queda 10 puntos o más abajo del total (con 20 servicios o más)
    function infCelda(g, T) {
      if (!g || !g.n) return '<td>–</td>';
      var d = g.ok + g.mal, v = infPct(g.ok, d), t = T ? infPct(T.ok, T.ok + T.mal) : null;
      var mal = T && v != null && t != null && d >= 20 && v <= t - 10;
      return '<td' + (mal ? ' class="infm"' : '') + '>' + (v == null ? '–' : v + '%') + '<small>' + g.ok + '/' + d + '</small></td>';
    }
    // clave de cada servicio en cada informe (null: no entra)
    function infClave(rep) {
      if (rep === 'toro') return function (s) { return s.toro || 'Sin dato de toro'; };
      if (rep === 'ins') return function (s) { return s.tp === 'm' ? null : s.ins || 'Sin dato de inseminador'; };
      if (rep === 'ns') return function (s) { return s.ns >= 4 ? '4' : String(s.ns); };
      if (rep === 'dp') return function (s) { if (s.del == null) return null; for (var i = 0; i < INF_DP.length; i++) if (s.del >= INF_DP[i][0] && s.del <= INF_DP[i][1]) return String(i); return null; };
      return function (s) { return s.tp; };
    }
    function infEtq(rep, k) {
      if (rep === 'ns') return k === '4' ? '4º y más' : k + 'º';
      if (rep === 'dp') return INF_DP[+k][2] + ' días';
      if (rep === 'semen') return INF_TIPO[k] || k;
      return k;
    }
    function infOrden(rep, G) {
      var K = Object.keys(G);
      if (rep === 'ns' || rep === 'dp') return K.sort();
      if (rep === 'semen') return ['s', 'n', 'c', 'm', 'x'].filter(function (k) { return G[k]; });
      var sd = /^Sin dato/;
      return K.sort(function (a, b) { return sd.test(a) !== sd.test(b) ? (sd.test(a) ? 1 : -1) : G[b].n - G[a].n || (a < b ? -1 : 1); });
    }
    // tabla de una zafra
    function infTabla(rep, S, col) {
      var kf = infClave(rep), S1 = S.filter(function (s) { return kf(s) != null; }), G = infSum(S1, kf), K = infOrden(rep, G);
      // el total (y la referencia del rojo) sin los servicios de monta: su concepción no es comparable
      var sinM = rep === 'toro' || rep === 'semen', hayM = sinM && S1.some(function (s) { return s.tp === 'm'; }), T = infTot(S1.filter(function (s) { return !sinM || s.tp !== 'm'; }));
      if (!K.length) return '<p class="hint">Sin servicios para este informe.</p>';
      var MAL = rep === 'toro' || rep === 'ins' ? repitenMas(S1.map(function (s) { return { toro: s.toro, ins: s.ins, r: s.r }; }), rep) : {};
      var tipoDe = {}; if (rep === 'toro') S1.forEach(function (s) { if (s.toro) tipoDe[s.toro] = s.tp; });
      var otros = null;
      if (rep === 'toro' || rep === 'ins') {
        var chic = K.filter(function (k) { return G[k].n < 5 && !/^Sin dato/.test(k); });
        if (chic.length > 1) { otros = infG(); chic.forEach(function (k) { ['ok', 'mal', 'pend', 'perd', 'n'].forEach(function (q) { otros[q] += G[k][q]; }); }); K = K.filter(function (k) { return chic.indexOf(k) < 0; }); otros.k = 'Otros (' + chic.length + ')'; }
      }
      var fila = function (k, g, tot) {
        var al = !tot && k && MAL[k], t = rep === 'toro' && k ? tipoDe[k] : null;
        var tp = t === 's' || t === 'c' ? '<span class="infpill ' + t + '">' + (t === 's' ? 'SX' : 'Carne') + '</span>' : '';
        var et = tot ? 'Total' + (hayM ? ' <small>sin monta</small>' : '') : g.k ? '<i>' + esc(g.k) + '</i>' : /^Sin dato/.test(k) ? '<i>' + esc(k) + '</i>' : '<b>' + (al ? '⚠ ' : '') + esc(infEtq(rep, k)) + '</b>' + tp;
        return '<tr' + (tot ? ' class="ttot"' : al ? ' class="infal"' : '') + '><td>' + et + '</td><td>' + g.n + '</td>' + infCelda(g, tot ? null : T) + '<td>' + (g.n ? infPct(g.ok + g.pend, g.n) + '%' : '–') + '</td></tr>';
      };
      var av = Object.keys(MAL).map(function (k) { var m = MAL[k]; return '<p class="ralerta">⚠ ' + (rep === 'toro' ? 'El toro' : 'El inseminador') + ' <b>' + esc(k) + '</b> repite más que el resto: ' + Math.round(m.mx) + '% de concepción máxima contra ' + Math.round(m.rmx) + '% del resto (' + m.n + ' servicios).</p>'; }).join('');
      return '<table class="tbl rtbl inftbl"><thead><tr><th>' + col + '</th><th>Serv.</th><th>Concep.</th><th>Conc. máx.</th></tr></thead><tbody>' +
        K.map(function (k) { return fila(k, G[k]); }).join('') + (otros ? fila(null, otros) : '') + (K.length + (otros ? 1 : 0) > 1 ? fila(null, T, true) : '') + '</tbody></table>' + av;
    }
    // pajuelas por toro: cada servicio de inseminación es una pajuela (sin toros de monta ni servicios sin dato de toro)
    function infPajuelas(S) {
      var P = S.filter(function (s) { return s.toro && s.tp !== 'm'; }), G = infSum(P, function (s) { return s.toro; });
      var K = Object.keys(G).sort(function (a, b) { return G[b].n - G[a].n || (a < b ? -1 : 1); });
      if (!K.length) return '';
      var tp = {}; P.forEach(function (s) { tp[s.toro] = s.tp; });
      var T = infTot(P), pp = function (g) { return g.ok ? nf(g.n / g.ok, 1) : '–'; };
      return '<h3 class="vh3">Pajuelas por toro</h3><table class="tbl rtbl inftbl"><thead><tr><th>Toro</th><th>Tipo</th><th>Pajuelas</th><th>Por preñez</th></tr></thead><tbody>' +
        K.map(function (k) { var t = tp[k]; return '<tr><td><b>' + esc(k) + '</b></td><td>' + (t === 's' ? 'Sexado' : t === 'c' ? 'Carne' : 'Conv.') + '</td><td>' + G[k].n + '</td><td>' + pp(G[k]) + '</td></tr>'; }).join('') +
        (K.length > 1 ? '<tr class="ttot"><td>Total</td><td></td><td>' + T.n + '</td><td>' + pp(T) + '</td></tr>' : '') + '</tbody></table>';
    }
    // evolución: una columna por zafra (de la más vieja a la actual)
    function infEvo(rep, Zs, cat, col) {
      var kf = infClave(rep), Z = Zs.slice().reverse(), filt = function (z) { return z.S.filter(function (s) { return (cat === 't' || s.c === cat) && kf(s) != null; }); };
      var sinM = rep === 'toro' || rep === 'semen', hayM = false;
      var Gs = Z.map(function (z) { return infSum(filt(z), kf); }), Ts = Z.map(function (z) { return infTot(filt(z).filter(function (s) { if (sinM && s.tp === 'm') { hayM = true; return false; } return true; })); });
      var tot = {}; Gs.forEach(function (G) { Object.keys(G).forEach(function (k) { tot[k] = tot[k] || infG(); tot[k].n += G[k].n; }); });
      var K = infOrden(rep, tot), nota = '';
      if (rep === 'toro' || rep === 'ins') {
        var n0 = K.length; K = K.filter(function (k) { return tot[k].n >= 10 && !/^Sin dato/.test(k); }).slice(0, 15);
        if (n0 > K.length) nota = '<p class="cap">Solo ' + (rep === 'toro' ? 'toros' : 'inseminadores') + ' con 10 servicios o más en estas zafras' + (K.length === 15 ? ' (los 15 más usados)' : '') + '.</p>';
      }
      if (!K.length) return '<p class="hint">Sin datos suficientes para comparar zafras.</p>';
      var cab = '<thead><tr><th>' + col + '</th>' + Z.map(function (z) { return '<th>' + z.lbl.replace('Zafra ', 'Z') + (z.curso ? '*' : '') + '</th>'; }).join('') + '</tr></thead>';
      var h = (rep === 'semen' ? '<h3 class="vh3">Concepción por tipo de semen</h3>' : '') + '<table class="tbl rtbl inftbl infevo">' + cab + '<tbody>' +
        K.map(function (k) { return '<tr><td><b>' + esc(infEtq(rep, k)) + '</b></td>' + Gs.map(function (G, i) { return infCelda(G[k], Ts[i]); }).join('') + '</tr>'; }).join('') +
        '<tr class="ttot"><td>Total' + (hayM ? ' <small>sin monta</small>' : '') + '</td>' + Ts.map(function (T) { return infCelda(T, null); }).join('') + '</tr></tbody></table>';
      if (rep === 'semen') {
        var P = Z.map(function (z) { return z.S.filter(function (s) { return (cat === 't' || s.c === cat) && s.toro && s.tp !== 'm'; }); });
        var tps = ['s', 'n', 'c'].filter(function (t) { return P.some(function (L) { return L.some(function (s) { return s.tp === t; }); }); });
        if (tps.length) h += '<h3 class="vh3">Pajuelas usadas</h3><table class="tbl rtbl inftbl infevo">' + cab + '<tbody>' +
          tps.map(function (t) { return '<tr><td><b>' + INF_TIPO[t] + '</b></td>' + P.map(function (L) { var n = L.filter(function (s) { return s.tp === t; }).length; return '<td>' + (n || '–') + '</td>'; }).join('') + '</tr>'; }).join('') +
          '<tr class="ttot"><td>Total</td>' + P.map(function (L) { return '<td>' + L.length + '</td>'; }).join('') + '</tr></tbody></table>';
      }
      return h + nota;
    }
    /* ficha de un inseminador (opción A, dic 2026): concepción y servicios en grande contra el tambo, tabla inseminador / tambo
       y cómo le fue en cada zafra; el tambo son todos los servicios de inseminación (sin monta) de la misma zafra y categoría */
    function infInsFicha(Zs, zi, cat, nom) {
      var es = function (s) { return (cat === 't' || s.c === cat) && s.tp !== 'm'; };
      var pc = function (L) { var ok = 0, d = 0; L.forEach(function (s) { if (s.r === 'ok') { ok++; d++; } else if (s.r === 'mal') d++; }); return { v: d ? Math.round(ok / d * 100) : null, ok: ok, d: d }; };
      var mx = function (L) { return L.length ? Math.round(L.filter(function (s) { return s.r !== 'mal'; }).length / L.length * 100) : null; };
      var vs = function (o) { return o.v == null ? '–' : o.v + '%'; };
      if (zi === 'evo') {
        var Z = Zs.slice().reverse();
        var col = Z.map(function (z) { var T = z.S.filter(es), I = T.filter(function (s) { return s.ins === nom; }); return { z: z, T: T, I: I }; });
        var fila = function (t, f, rojo) { return '<tr><td><b>' + t + '</b></td>' + col.map(function (c) { var o = f(c); var mal = rojo && o.v != null && o.t != null && o.d >= 10 && o.v <= o.t - 10; return '<td' + (mal ? ' class="infm"' : '') + '>' + o.txt + '</td>'; }).join('') + '</tr>'; };
        var cc = function (L) { var o = pc(L); return o; };
        return '<table class="tbl rtbl inftbl infevo"><thead><tr><th></th>' + Z.map(function (z) { return '<th>' + z.lbl.replace('Zafra ', 'Z') + (z.curso ? '*' : '') + '</th>'; }).join('') + '</tr></thead><tbody>' +
          fila('Servicios', function (c) { return { txt: c.I.length || '–' }; }) +
          fila('Concepción', function (c) { var o = cc(c.I), t = cc(c.T); return { v: o.v, t: t.v, d: o.d, txt: vs(o) + '<small>' + o.ok + '/' + o.d + '</small>' }; }, true) +
          fila('Tambo', function (c) { var t = cc(c.T); return { txt: vs(t) }; }) +
          fila('1er servicio', function (c) { var o = cc(c.I.filter(function (s) { return s.ns === 1; })), t = cc(c.T.filter(function (s) { return s.ns === 1; })); return { v: o.v, t: t.v, d: o.d, txt: vs(o) }; }, true) +
          fila('Sexado', function (c) { var o = cc(c.I.filter(function (s) { return s.tp === 's'; })), t = cc(c.T.filter(function (s) { return s.tp === 's'; })); return { v: o.v, t: t.v, d: o.d, txt: o.d ? vs(o) : '–' }; }, true) +
          '</tbody></table>';
      }
      var z = Zs[zi], T = z.S.filter(es), I = T.filter(function (s) { return s.ins === nom; });
      if (!I.length) return '<p class="hint">Sin servicios de ' + esc(nom) + ' en la ' + z.lbl.toLowerCase() + (cat === 'q' ? ' en vaquillonas' : cat === 'v' ? ' en vacas' : '') + '.</p>';
      var oI = pc(I), oT = pc(T), prn = I.filter(function (s) { return s.r === 'ok'; }).length;
      var filas = [['1er servicio', function (s) { return s.ns === 1; }], ['Repeticiones', function (s) { return s.ns > 1; }], ['Sexado', function (s) { return s.tp === 's'; }], ['Convencional', function (s) { return s.tp === 'n'; }], ['Carne', function (s) { return s.tp === 'c'; }]];
      if (cat === 't') filas.push(['Vacas', function (s) { return s.c === 'v'; }], ['Vaquillonas', function (s) { return s.c === 'q'; }]);
      var tb = filas.map(function (f) {
        var a = pc(I.filter(f[1])), b = pc(T.filter(f[1])); if (!a.d && !b.d) return '';
        var mal = a.v != null && b.v != null && a.d >= 10 && a.v <= b.v - 10;
        return '<tr><td><b>' + f[0] + '</b></td><td' + (mal ? ' class="infm"' : '') + '>' + (a.d ? vs(a) + '<small>' + a.ok + '/' + a.d + '</small>' : '–') + '</td><td>' + vs(b) + '<small>' + b.ok + '/' + b.d + '</small></td></tr>';
      }).join('') + '<tr><td><b>Conc. máx.</b></td><td>' + (mx(I) == null ? '–' : mx(I) + '%') + '</td><td>' + (mx(T) == null ? '–' : mx(T) + '%') + '</td></tr>';
      var dif = oI.v != null && oT.v != null ? oI.v - oT.v : null;
      var hist = Zs.slice().reverse().map(function (y) { var o = pc(y.S.filter(function (s) { return es(s) && s.ins === nom; })); return o.d ? '<span style="white-space:nowrap">' + y.lbl.replace('Zafra ', 'Z') + ' <b>' + o.v + '%</b></span>' : null; }).filter(Boolean);
      return '<div class="kpis"><div' + (dif != null && dif <= -10 && oI.d >= 10 ? ' class="kmal"' : ' class="tp"') + '><b>' + vs(oI) + '</b><span>Concepción</span></div><div><b>' + vs(oT) + '</b><span>Tambo</span></div><div><b>' + I.length + '</b><span>Servicios</span></div></div>' +
        '<p class="cap" style="margin:6px 0 2px">' + prn + (prn === 1 ? ' preñada' : ' preñadas') + (dif != null ? ' · ' + (dif > 0 ? '+' : '') + dif + ' puntos contra el tambo' : '') + ' · hizo el ' + Math.round(I.length / (T.length || 1) * 100) + '% de los servicios</p>' +
        '<table class="tbl rtbl inftbl"><thead><tr><th></th><th>' + esc(nom) + '</th><th>Tambo</th></tr></thead><tbody>' + tb + '</tbody></table>' +
        (hist.length > 1 ? '<p class="inshist">Zafras: ' + hist.join(' · ') + '</p>' : '');
    }
    function infHTML() {
      if (!esVet() || esOperario() || !DB.hist) return '';
      var D; try { D = rinfDatos(); } catch (e) { return ''; }
      if (!D.Zs.length) return '';
      infCss();
      var Zs = D.Zs, rep = state.infR || 'toro', zi = state.infZ == null ? 0 : state.infZ, cat = state.infC || 'v';
      if (zi !== 'evo' && !Zs[zi]) zi = 0;
      if (zi === 'evo' && Zs.length < 2) zi = 0;
      if (rep === 'dp') cat = 'v';
      var COL = { toro: 'Toro', semen: 'Semen', ins: 'Inseminador', ns: 'Servicio', dp: 'Días de parida' };
      var TIT = { toro: 'Concepción por toro', semen: 'Semen', ins: 'Concepción por inseminador', ns: 'Concepción por número de servicio', dp: 'Concepción por días de parida' };
      var chip = function (a, v, txt, on, ctx) { return '<button class="fchip plain" data-a="' + a + '" data-rinf="' + v + '" aria-pressed="' + on + '"' + (ctx ? ' data-ctx="' + esc(ctx) + '"' : '') + '>' + txt + '</button>'; };
      var h = '<p class="grp">Informes ' + VTAG + '</p><div class="filters infrep1" role="group" aria-label="Informe">' + INF_R.map(function (r) { return chip('infr', r[0], r[1], rep === r[0]); }).join('') + '</div>';
      var zch = Zs.map(function (z, i) { return chip('infz', i, INF_DIS === 'a' ? z.lbl.replace('Zafra ', '') : z.lbl, zi === i, z.lbl + (z.curso ? ' (en curso, al ' + A.fmt(D.ref) + ')' : '')); }).join('') +
        (Zs.length > 1 ? chip('infz', 'evo', 'Evolución', zi === 'evo', 'Evolución zafras ' + Zs[Zs.length - 1].lbl.replace('Zafra ', '') + ' a ' + Zs[0].lbl.replace('Zafra ', '')) : '');
      var cch = rep === 'dp' ? '' : [['v', 'Vacas'], ['q', 'Vaquillonas'], ['t', 'Todas']].map(function (c) { return chip('infc', c[0], c[1], cat === c[0]); }).join('');
      var cuerpo, zs = zi === 'evo' ? null : Zs[zi], insSel = null;
      if (rep === 'ins') {
        // inseminadores con servicios en las zafras cargadas (sin "sin dato"), los que más sirvieron primero
        var cnt = {}; Zs.forEach(function (z) { z.S.forEach(function (s) { if (s.tp !== 'm' && s.ins) cnt[s.ins] = (cnt[s.ins] || 0) + 1; }); });
        var IL = Object.keys(cnt).sort(function (a, b) { return cnt[b] - cnt[a] || (a < b ? -1 : 1); });
        if (state.infIns && IL.indexOf(state.infIns) >= 0) insSel = state.infIns;
        if (IL.length > 1 && INF_DIS !== 'c') h += (INF_DIS === 'a' ? '<div class="secsel infins"><span>Inseminador</span>' : '<div class="infrc infins" role="group" aria-label="Inseminador">') + ['<button class="fchip plain" data-a="infins" data-rinf="" aria-pressed="' + !insSel + '">Todos</button>'].concat(IL.map(function (k, i) { return '<button class="fchip plain" data-a="infins" data-rinf="' + i + '" aria-pressed="' + (insSel === k) + '">' + esc(k) + '</button>'; })).join('') + '</div>';
        state.infInsL = IL;
      }
      if (insSel) cuerpo = infInsFicha(Zs, zi, cat, insSel);
      else if (!zs) cuerpo = infEvo(rep, Zs, cat, COL[rep]);
      else {
        var S = zs.S.filter(function (s) { return cat === 't' || s.c === cat; });
        cuerpo = !S.length ? '<p class="hint">Sin servicios ' + (cat === 'q' ? 'de vaquillonas ' : cat === 'v' ? 'de vacas ' : '') + 'en la ' + zs.lbl.toLowerCase() + '.</p>'
          : rep === 'semen' ? '<h3 class="vh3">Por tipo de semen</h3>' + infTabla('semen', S, 'Tipo') + infPajuelas(S)
          : infTabla(rep, S, COL[rep]);
        var mt = zs.monta ? Object.keys(zs.monta) : [];
        if (S.length && mt.length && (rep === 'toro' || rep === 'semen')) cuerpo += '<p class="cap">' + mt.map(function (t) { return '<b>' + esc(t) + '</b>'; }).join(', ') + (mt.length === 1 ? ' parece un toro de monta' : ' parecen toros de monta') + ' (servicio anotado a la preñez): va como monta en el tipo de semen y no suma pajuelas.</p>';
      }
      var fq = function (z) { return A.fmt(z.q0) + ' al ' + A.fmt(z.q1 < D.ref ? z.q1 : D.ref); };
      var per = zs ? (cat === 'q' ? 'Vaquillonas: ' + fq(zs) : 'Vacas: ' + A.fmt(zs.v0) + ' al ' + A.fmt(zs.v1) + (cat === 't' ? ' · vaquillonas: ' + fq(zs) : '')) : '';
      h += '<section class="card fijo infcard"><h2>' + (insSel ? 'Inseminador ' + esc(insSel) : TIT[rep]) + '</h2>' +
        (INF_DIS === 'c' ? (function () {
          var opt = function (v, t, on) { return '<option value="' + v + '"' + (on ? ' selected' : '') + '>' + esc(t) + '</option>'; };
          var dd = function (k, lbl, ops, ctx) { return '<label class="infdd1"><small>' + lbl + '</small><select data-infdd="' + k + '" data-ctx="' + esc(ctx) + '">' + ops + '</select></label>'; };
          var zc = zs ? zs.lbl + (zs.curso ? ' (en curso, al ' + A.fmt(D.ref) + ')' : '') : 'Evolución zafras ' + Zs[Zs.length - 1].lbl.replace('Zafra ', '') + ' a ' + Zs[0].lbl.replace('Zafra ', '');
          var x = dd('z', 'Zafra', Zs.map(function (z, i) { return opt(i, z.lbl, zi === i); }).join('') + (Zs.length > 1 ? opt('evo', 'Evolución', zi === 'evo') : ''), zc);
          if (rep !== 'dp') x += dd('c', 'Rodeo', [['v', 'Vacas'], ['q', 'Vaquillonas'], ['t', 'Todas']].map(function (c) { return opt(c[0], c[1], cat === c[0]); }).join(''), { v: 'Vacas', q: 'Vaquillonas', t: 'Vacas y vaquillonas' }[cat]);
          if (rep === 'ins' && state.infInsL && state.infInsL.length > 1) x += dd('i', 'Inseminador', opt('', 'Todos', !insSel) + state.infInsL.map(function (k, i) { return opt(i, k, insSel === k); }).join(''), '');
          return '<div class="infdd">' + x + '</div>';
        })() : INF_DIS === 'a' ? '<div class="secsel infsl"><span>Zafra</span>' + zch + '</div>' + (cch ? '<div class="secsel infsl"><span>Rodeo</span>' + cch + '</div>' : '')
          : '<div class="infrc">' + zch + '</div>' + (cch ? '<div class="infrc">' + cch + '</div>' : '')) +
        (per ? '<p class="cap" style="margin:0 0 4px">' + per + '</p>' : '') + cuerpo +
        (!zs && Zs.some(function (z) { return z.curso; }) ? '<p class="cap">* Zafra en curso: los servicios con menos de 24 días todavía no cuentan.</p>' : '') +
        '<details class="nota"><summary>Cómo se calcula</summary><p class="cap"><b>Concepción:</b> servicios que preñaron / servicios con resultado (por tacto, parto o nuevo servicio); un servicio que preñó cuenta aunque después esa preñez se pierda. <b>Conc. máx.:</b> contando como preñadas las servidas que no repitieron ni dieron vacía al tacto (solo servicios con 24 días o más). En rojo: 10 puntos o más abajo del total, con 20 servicios o más. ' +
        '<b>Vacas:</b> servicios desde el inicio de la zafra hasta el último servicio que cuenta. <b>Vaquillonas:</b> servicios antes del primer parto, del 1 de mayo al 30 de abril' + (esCont() ? ' (en parición continua, de enero a diciembre)' : '') + '. ' +
        '<b>Tipo de semen:</b> sexado si el nombre del toro lo dice (SX, sexado) o si se marcó en Proyección de guachera; carne si se marcó ahí; toro de monta si el servicio dice "Toro" o si el toro da 85% o más de concepción con 10 servicios (servicio anotado a la preñez). <b>Pajuelas:</b> cada servicio de inseminación es una pajuela; los respaldos no traen la partida. <b>Por preñez:</b> pajuelas / servicios que preñaron. ' +
        '<b>Nº de servicio:</b> número de servicio en la lactancia (en vaquillonas, antes del primer parto). <b>Días de parida:</b> días del parto al servicio (solo vacas). Con pocos servicios (menos de 20) las diferencias pueden ser casualidad.</p></details></section>';
      return h;
    }
    // Rodeo: vacas en ordeñe y secas, promedio diario de los 12 meses que terminan en el mes elegido
    var VOVSC = { k: null, r: null };
    // los 12 meses que terminan en el mes elegido ("Hasta el mes"), compartidos por Vacas en ordeñe y secas y Partos ocurridos
    function rangoVO() {
      var ref = DB.fecha || today(), maxMes = ref.slice(0, 7);
      // las bajas solo se guardan de los últimos 2 años: no dejar elegir meses donde el rodeo quedaría incompleto
      var dh = DB.desdeHist != null ? DB.desdeHist : A.addDays(ref, -730), minMes = '';
      if (dh && dh > '0000') { var y0 = +dh.slice(0, 4), m0 = +dh.slice(5, 7) + (dh.slice(8, 10) === '01' ? 0 : 1) + 11; while (m0 > 12) { m0 -= 12; y0++; } minMes = y0 + '-' + pad2(m0); if (minMes > maxMes) minMes = maxMes; }
      var fin = state.vomes && state.vomes <= maxMes && (!minMes || state.vomes >= minMes) ? state.vomes : maxMes;
      var y = +fin.slice(0, 4), m = +fin.slice(5, 7), M = [];
      for (var i = 11; i >= 0; i--) { var mm = m - i, yy = y; while (mm < 1) { mm += 12; yy--; } M.push({ key: yy + '-' + pad2(mm), label: A.MESES[mm - 1], anio: yy }); }
      var k = (DB.guardada || 0) + '|' + (DB.sel ? DB.sel.join(',') : '') + '|' + fin;
      if (VOVSC.k !== k) VOVSC = { k: k, r: vovsMeses(M) };
      return { M: M, fin: fin, minMes: minMes, maxMes: maxMes, y: y, m: m, R: VOVSC.r };
    }
    function selMesHTML(G, id) { return '<label class="secfecha">Hasta el mes <input type="month" id="' + id + '" value="' + G.fin + '"' + (G.minMes ? ' min="' + G.minMes + '"' : '') + ' max="' + G.maxMes + '"></label>'; }
    // Partos ocurridos en los 12 meses: vacas y vaquillonas (sin abortos), en % de la vaca masa promedio
    // resumen de las crías de Partos ocurridos: hembras y machos de vacas y de vaquillonas
    function sexoHTML(SX) {
      var T = { m: SX.v.m + SX.q.m, h: SX.v.h + SX.q.h, sd: SX.v.sd + SX.q.sd, mel: SX.v.mel + SX.q.mel };
      if (!T.m && !T.h) return '';
      var pH = function (x) { var n = x.m + x.h; return n ? nf(x.h / n * 100, 0) + '%' : '–'; };
      var fila = function (nom, x, cls) { return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td>' + nom + '</td><td>' + nf(x.h) + '</td><td>' + nf(x.m) + '</td><td><b>' + pH(x) + '</b></td></tr>'; };
      return '<h3 class="vh3">Crías: hembras y machos</h3><table class="tbl"><thead><tr><th></th><th>Hembras</th><th>Machos</th><th>% hembras</th></tr></thead><tbody>' +
        fila('Partos de vacas', SX.v) + fila('Partos de vaquillonas', SX.q) + fila('<b>Total</b>', T, 'sep tot') + '</tbody></table>' +
        '<p class="cap">Cuenta cada cría' + (T.mel ? ' (hubo ' + T.mel + (T.mel === 1 ? ' parto de mellizos' : ' partos de mellizos') + ')' : '') + (T.sd ? '; ' + T.sd + (T.sd === 1 ? ' cría sin sexo anotado' : ' crías sin sexo anotado') : '') + '. El % de hembras es sobre las crías con sexo anotado.</p>';
    }
    function partosOcHTML() {
      if (DB.fuente !== 'syscaw' || !DB.hist) return '';
      var G = rangoVO(), M = G.M, keys = M.map(function (x) { return x.key; }), pv = M.map(function () { return 0; }), pq = pv.slice(), ab = 0;
      var SX = { v: { m: 0, h: 0, sd: 0, mel: 0 }, q: { m: 0, h: 0, sd: 0, mel: 0 } };
      infLista().forEach(function (x) { x.h.pa.forEach(function (p) {
        var k = keys.indexOf(p[0].slice(0, 7)); if (k < 0 || !enSel(unidadEn(x, p[0]))) return;
        if (/^A/.test(p[2] || '')) { ab++; return; }
        if (p[1] === 1) pq[k]++; else pv[k]++;
        // sexo de las crías (mellizos: cuenta cada cría)
        var cs = SX[p[1] === 1 ? 'q' : 'v'], cr = String(p[2] || '').split('/').filter(Boolean);
        if (cr.length > 1) cs.mel++;
        if (!cr.length) cs.sd++; cr.forEach(function (c) { if (c === 'M') cs.m++; else if (c === 'H') cs.h++; else cs.sd++; });
      }); });
      var tv = pv.reduce(function (a, b) { return a + b; }, 0), tq = pq.reduce(function (a, b) { return a + b; }, 0);
      var vms = G.R.vm.filter(function (v) { return v != null; }), vm = vms.length ? vms.reduce(function (a, b) { return a + b; }, 0) / vms.length : null;
      var pc = function (n) { return vm ? nf(n / vm * 100, 1) + '%' : '–'; };
      var max = Math.max.apply(null, pv.map(function (v, i) { return v + pq[i]; })) || 1, W = 340, H = 160, padx = 6, gap = 5, bw = (W - padx * 2 - gap * 11) / 12, s = '', kk = (H - 48) / max;
      M.forEach(function (mo, i) {
        var x = padx + i * (bw + gap), base = H - 26, hv = pv[i] * kk, hq = pq[i] * kk, t = pv[i] + pq[i];
        if (t) {
          if (hv) s += '<rect class="mbv" x="' + x.toFixed(1) + '" y="' + (base - hv).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + hv.toFixed(1) + '"><title>' + mo.label + ': ' + pv[i] + ' vacas</title></rect>';
          if (hq) s += '<rect class="mbq" x="' + x.toFixed(1) + '" y="' + (base - hv - hq).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + hq.toFixed(1) + '"><title>' + mo.label + ': ' + pq[i] + ' vaquillonas</title></rect>';
          s += numsDentro(x, bw, base, hv, hq, pv[i], pq[i]);
          s += '<text class="mval" x="' + (x + bw / 2).toFixed(1) + '" y="' + (base - hv - hq - 4).toFixed(1) + '" text-anchor="middle">' + t + '</text>';
        } else s += '<rect class="mzero" x="' + x.toFixed(1) + '" y="' + (H - 28) + '" width="' + bw.toFixed(1) + '" height="2" rx="1"/>';
        s += '<text class="mlbl" x="' + (x + bw / 2).toFixed(1) + '" y="' + (H - 12) + '" text-anchor="middle">' + mo.label + '</text>';
        if (mo.label === 'ene' || i === 0) s += '<text class="myear" x="' + (x + bw / 2).toFixed(1) + '" y="' + (H - 1) + '" text-anchor="middle">' + String(mo.anio).slice(2) + '</text>';
      });
      var hT = SX.v.h + SX.q.h, mT = SX.v.m + SX.q.m;
      CLAVE['Partos'] = nf(tv + tq) + ' partos en 12 meses' + (hT + mT ? ' · ' + Math.round(hT / (hT + mT) * 100) + '% hembras' : '');
      return '<section class="card"><h2>Partos</h2>' + selMesHTML(G, 'pomes') +
        '<div class="kpis kpis2"><div><b>' + nf(tv) + '</b><span>Partos de vacas · ' + pc(tv) + '</span></div><div><b>' + nf(tq) + '</b><span>Partos de vaquillonas · ' + pc(tq) + '</span></div></div>' +
        '<div class="mleg"><span><i class="v"></i>Vacas</span><span><i class="q"></i>Vaquillonas</span></div>' +
        '<svg class="mchart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Partos ocurridos por mes, vacas y vaquillonas">' + s + '</svg>' +
        sexoHTML(SX) +
        '<p class="cap">Partos de los 12 meses que terminan en ' + A.MESES[G.m - 1] + ' ' + G.y + ', sin abortos' + (ab ? ' (hubo ' + ab + ')' : '') + '. Los % son sobre la vaca masa promedio de esos meses (ordeñe + secas: ' + (vm != null ? nf(vm) : '–') + '). El mes del respaldo puede estar incompleto.</p></section>';
    }
    // Salidas tempranas: de los partos de 12 meses (con 60 días de seguimiento cumplidos), cuántas vacas se vendieron o murieron
    // antes de los 60 días de paridas. Termómetro del período de transición. Referencia: hasta 5% bien, más de 8% problema.
    var SALT = { dias: 60, ok: 5, mal: 8 };
    function salTempDatos(desde, hasta) {
      var out = { n: 0, nP: 0, nM: 0, sal: [], s30: 0, mu: 0, ve: 0, salP: 0, salM: 0 };
      infLista().forEach(function (x) {
        var pa = x.h.pa || [];
        pa.forEach(function (p, i) {
          if (p[0] <= desde || p[0] > hasta || /^A/.test(p[2] || '') || !enSel(unidadEn(x, p[0]))) return;
          var prim = p[1] === 1; out.n++; if (prim) out.nP++; else out.nM++;
          var b = x.a.bFecha, sig = pa[i + 1];
          if (!b || b < p[0] || (sig && sig[0] <= b)) return;
          var d = A.diffDays(b, p[0]); if (d > SALT.dias) return;
          out.sal.push({ a: x.a, p: p[0], d: d, prim: prim });
          if (d <= 30) out.s30++;
          if (x.a.bTipo === 'muerte') out.mu++; else out.ve++;
          if (prim) out.salP++; else out.salM++;
        });
      });
      out.pct = out.n ? out.sal.length / out.n * 100 : null;
      return out;
    }
    function salTempHTML() {
      if (DB.fuente !== 'syscaw' || !DB.hist) return '';
      var ref = DB.fecha || today(), hasta = A.addDays(ref, -SALT.dias), desde = A.addDays(hasta, -365);
      var R = salTempDatos(desde, hasta); if (R.n < 10) return '';
      var dh = DB.desdeHist != null ? DB.desdeHist : A.addDays(ref, -730), dA = A.addDays(desde, -365);
      var RA = dh && dh <= dA ? salTempDatos(dA, desde) : null; if (RA && RA.n < 10) RA = null;
      var p1 = function (v) { return v == null ? '–' : nf(v, 1) + '%'; };
      var sem = R.pct <= SALT.ok ? 'ok' : R.pct <= SALT.mal ? 'at' : 'mal';
      var pp = function (a, b) { return b ? nf(a / b * 100, 1) + '%' : '–'; };
      var cz = {}; R.sal.forEach(function (s) { var c = s.a.bCausa || (s.a.bTipo === 'muerte' ? 'Muerte sin causa anotada' : 'Venta sin causa anotada'); cz[c] = (cz[c] || 0) + 1; });
      var czL = Object.keys(cz).sort(function (a, b) { return cz[b] - cz[a]; });
      var dif = RA && RA.pct != null ? R.pct - RA.pct : null;
      CLAVE['Salidas tempranas'] = p1(R.pct) + ' de los partos salieron antes de los ' + SALT.dias + ' días (' + R.sal.length + ' de ' + R.n + ')' + (R.mu ? ' · ' + R.mu + ' muertas' : '');
      var filas = R.sal.slice().sort(function (x, y) { return x.d - y.d; }).map(function (s) {
        return '<tr data-rp="' + esc(s.a.key || s.a.rp) + '"><td><b>' + esc(s.a.rp) + '</b>' + (s.prim ? ' <small>1ª</small>' : '') + '</td><td>' + (function (f) { return f.slice(0, 6) + f.slice(8); })(A.fmt(s.p)) + '</td><td>' + s.d + '</td><td>' + (BAJA[s.a.bTipo] || 'Baja') + (s.a.bCausa ? '<br><small>' + esc(s.a.bCausa) + '</small>' : '') + '</td></tr>';
      }).join('');
      return '<section class="card"><h2>Salidas tempranas</h2>' +
        '<div class="kpis kpis2"><div class="' + sem + '"><b>' + p1(R.pct) + '</b><span>Salieron antes de los ' + SALT.dias + ' días · ' + R.sal.length + ' de ' + nf(R.n) + ' partos</span></div>' +
        '<div><b>' + nf(R.mu) + '</b><span>Muertas · ' + nf(R.ve) + ' vendidas</span></div></div>' +
        (dif != null ? '<p class="cap" style="margin-top:8px">Año anterior: <b>' + p1(RA.pct) + '</b> (' + RA.sal.length + ' de ' + nf(RA.n) + ') · ' + (Math.abs(dif) < 0.5 ? 'igual' : (dif > 0 ? '▲ ' : '▼ ') + nf(Math.abs(dif), 1) + ' puntos') + '</p>' : '') +
        '<table class="tbl"><thead><tr><th></th><th>Partos</th><th>Salieron</th><th>%</th></tr></thead><tbody>' +
        '<tr><td>Primíparas</td><td>' + nf(R.nP) + '</td><td>' + nf(R.salP) + '</td><td>' + pp(R.salP, R.nP) + '</td></tr>' +
        '<tr><td>Multíparas</td><td>' + nf(R.nM) + '</td><td>' + nf(R.salM) + '</td><td>' + pp(R.salM, R.nM) + '</td></tr>' +
        '<tr class="sep"><td>En los primeros 30 días</td><td></td><td>' + nf(R.s30) + '</td><td>' + pp(R.s30, R.n) + '</td></tr></tbody></table>' +
        (czL.length ? '<h3 class="vh3">Motivos</h3><table class="tbl"><tbody>' + czL.slice(0, 6).map(function (c) { return '<tr><td>' + esc(c) + '</td><td>' + cz[c] + '</td></tr>'; }).join('') + '</tbody></table>' : '') +
        (filas ? '<details class="nota"><summary>Ver las ' + R.sal.length + ' vacas</summary><table class="tbl"><thead><tr><th>Caravana</th><th>Parto</th><th>Días</th><th>Salida</th></tr></thead><tbody>' + filas + '</tbody></table></details>' : '') +
        '<details class="nota"><summary>Cómo se calcula</summary><p class="cap">Partos de vacas y vaquillonas del ' + A.fmt(A.addDays(desde, 1)) + ' al ' + A.fmt(hasta) + ' (12 meses que terminan ' + SALT.dias + ' días antes del ' + SRCbase() + ' del ' + A.fmt(ref) + ', para que todas hayan cumplido los ' + SALT.dias + ' días), sin abortos. Cuenta las que se vendieron o murieron antes de cumplir ' + SALT.dias + ' días de paridas. Referencia: hasta ' + SALT.ok + '% está bien, entre ' + SALT.ok + ' y ' + SALT.mal + '% hay que mirarlo, más de ' + SALT.mal + '% es un problema del período de transición (preparto, parto y arranque de la lactancia). 1ª = primípara.</p></details></section>';
    }
    function vovsHTML() {
      if (DB.fuente !== 'syscaw' || !DB.hist) return '';
      var G = rangoVO(), M = G.M, fin = G.fin, minMes = G.minMes, maxMes = G.maxMes, y = G.y, m = G.m;
      var R = G.R, r0 = function (v) { return v == null ? null : Math.round(v); };
      var W = 340, H = 170, padx = 6, gap = 5, bw = (W - padx * 2 - gap * 11) / 12, s = '';
      var max = Math.max.apply(null, R.vm.map(function (v) { return v || 0; })) || 1, kk = (H - 48) / max;
      M.forEach(function (mo, i) {
        var x = padx + i * (bw + gap), base = H - 26, o = r0(R.vo[i]), se = r0(R.vs[i]);
        if (o != null) {
          s += '<rect class="pord" x="' + x.toFixed(1) + '" y="' + (base - o * kk).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + (o * kk).toFixed(1) + '"/>';
          if (se) s += '<rect class="psec" x="' + x.toFixed(1) + '" y="' + (base - (o + se) * kk).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + (se * kk).toFixed(1) + '"/>';
          s += '<text class="mval" x="' + (x + bw / 2).toFixed(1) + '" y="' + (base - (o + (se || 0)) * kk - 4).toFixed(1) + '" text-anchor="middle">' + (o + (se || 0)) + '</text>';
        }
        s += '<text class="mlbl" x="' + (x + bw / 2).toFixed(1) + '" y="' + (H - 12) + '" text-anchor="middle">' + mo.label + '</text>';
        if (mo.label === 'ene' || i === 0) s += '<text class="myear" x="' + (x + bw / 2).toFixed(1) + '" y="' + (H - 1) + '" text-anchor="middle">' + String(mo.anio).slice(2) + '</text>';
      });
      var av = function (l) { var v = l.filter(function (x) { return x != null; }); return v.length ? v.reduce(function (a1, b1) { return a1 + b1; }, 0) / v.length : null; };
      var filas = M.map(function (mo, i) { var o = r0(R.vo[i]), se = r0(R.vs[i]); return '<tr><td>' + mo.label + ' ' + String(mo.anio).slice(2) + '</td><td>' + (o != null ? o : '–') + '</td><td>' + (se != null ? se : '–') + '</td><td>' + (o != null ? o + (se || 0) : '–') + '</td><td>' + (o != null && o + se ? pct(o, o + se) : '–') + '</td></tr>'; }).reverse().join('');
      var ao = av(R.vo), as = av(R.vs);
      // vacas adultas (con al menos un parto) vendidas y muertas en los mismos 12 meses, sobre la vaca masa promedio
      var d0 = M[0].key + '-01', d1 = A.addDays((m === 12 ? (y + 1) + '-01' : y + '-' + pad2(m + 1)) + '-01', -1), BJ = { venta: 0, muerte: 0, baja: 0 }, MV = {};
      (DB.bajas || []).forEach(function (b) {
        if (!b.bFecha || b.bFecha < d0 || b.bFecha > d1) return;
        var h = DB.hist[b.key], adulta = h && h.pa ? h.pa.some(function (pp) { return pp[0] <= b.bFecha; }) : (b.cat === 'vaca' || b.cat === 'seca');
        if (!adulta) return;
        BJ[b.bTipo in BJ ? b.bTipo : 'baja']++;
        if (b.bTipo === 'venta') { var cz = (b.bCausa || '').trim() || 'Sin motivo'; MV[cz] = (MV[cz] || 0) + 1; }
      });
      var vmp = ao != null ? ao + (as || 0) : null, pv = function (n) { return vmp ? nf(n / vmp * 100, 1) + '%' : '–'; }, nb = BJ.venta + BJ.muerte + BJ.baja;
      var bajasH = '<h3 class="h">Vacas adultas vendidas y muertas</h3>' +
        '<div class="kpis"><div><b>' + BJ.venta + '</b><span>Vendidas · ' + pv(BJ.venta) + '</span></div><div><b>' + BJ.muerte + '</b><span>Muertas · ' + pv(BJ.muerte) + '</span></div><div class="tp"><b>' + pv(nb) + '</b><span>Total ' + nb + (BJ.baja ? ' (' + BJ.baja + ' sin tipo)' : '') + '</span></div></div>' +
        motivosHTML(MV, BJ.venta) +
        '<p class="cap">Vacas con al menos un parto dadas de baja en ' + SRC() + ' entre el ' + A.fmt(d0) + ' y el ' + A.fmt(d1) + '. El % es sobre la vaca masa promedio de esos 12 meses (ordeñe + secas: ' + (vmp != null ? nf(vmp) : '–') + ').</p>';
      return '<section class="card"><h2>Ordeñe y secas</h2>' +
        selMesHTML(G, 'vomes') +
        '<div class="kpis"><div><b>' + (ao != null ? nf(ao) : '–') + '</b><span>En ordeñe, promedio</span></div><div><b>' + (as != null ? nf(as) : '–') + '</b><span>Secas, promedio</span></div><div class="tp"><b>' + (ao != null && ao + as ? pct(ao, ao + as) : '–') + '</b><span>En ordeñe / total</span></div></div>' +
        '<div class="mleg"><span><i class="pord"></i>En ordeñe</span><span><i class="psec"></i>Secas</span></div>' +
        '<svg class="mchart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Vacas en ordeñe y secas por mes">' + s + '</svg>' +
        '<table class="tbl ptbl"><thead><tr><th>Mes</th><th>Ordeñe</th><th>Secas</th><th>Total</th><th>% ordeñe</th></tr></thead><tbody>' + filas + '</tbody></table>' +
        '<p class="cap">Promedio de todos los días de cada mes, calculado con los partos, secados y bajas de ' + SRC() + '.</p>' + bajasH + '</section>';
    }
    // línea de proporción de motivos de venta: los 5 más frecuentes y el resto en "Otros"
    var MCOL = ['#2E6FBA', '#D08A1E', '#3C9A6B', '#B5486B', '#7A5CC4', '#8A8F98'];
    function motivosHTML(MV, tot) {
      if (!tot) return '';
      var L = Object.keys(MV).map(function (k) { return [k, MV[k]]; }).sort(function (a, b) { return b[1] - a[1] || (a[0] < b[0] ? -1 : 1); });
      if (L.length > 6) { var resto = L.slice(5).reduce(function (t, x) { return t + x[1]; }, 0); L = L.slice(0, 5).concat([['Otros', resto]]); }
      var bar = L.map(function (x, i) { return '<i style="flex:' + x[1] + ';background:' + MCOL[i] + '" title="' + esc(x[0]) + ': ' + x[1] + '"></i>'; }).join('');
      var leg = L.map(function (x, i) { return '<li><i style="background:' + MCOL[i] + '"></i><span>' + esc(x[0]) + '</span><b>' + Math.round(x[1] / tot * 100) + '%</b><small>' + x[1] + '</small></li>'; }).join('');
      return '<h3 class="h">Motivos de venta</h3><div class="pbar" role="img" aria-label="Proporción de motivos de venta">' + bar + '</div><ul class="pleg">' + leg + '</ul>';
    }
    // Línea de vida del tambo (reemplaza el cuadro de animales por categoría)
    var LVC = { k: null, r: null };
    function vidaFoto(r) { var o = {}, rd = function (x) { return x == null ? null : Math.round(x * 10) / 10; };
      ['e1s', 'ePren', 'spcV', 'e1p', 'iep', 'salEdad', 'salLac', 'seca', 'gP', 'gM'].forEach(function (k) { o[k] = rd(r[k]); });
      o.l1da = rd(r.l1.da); o.lada = rd(r.la.da); o.l1pc = rd(r.l1.pc); o.lapc = rd(r.la.pc); o.l1spc = rd(r.l1.spc); o.laspc = rd(r.la.spc); o.v = 2; return o; }
    function vidaHTML() {
      if (DB.fuente !== 'syscaw' || !DB.hist) return '';
      var k = (DB.guardada || 0) + '|' + (DB.sel ? DB.sel.join(',') : '') + '|' + DB.animales.length;
      if (LVC.k !== k) {
        var L = DB.animales.map(function (a) { return { h: DB.hist[a.rp], baja: null }; })
          .concat((DB.bajas || []).map(function (b) { return { h: DB.hist[b.key], baja: b.bFecha || null }; }));
        var ref = DB.fecha || today(), r = null; try { r = A.lineaVida(L, esPren, ref); } catch (e) { r = null; }
        // foto fija al 1 de julio: se calcula una sola vez (con el primer respaldo posterior) y queda guardada para comparar
        var t = tamboAct(), y = +ref.slice(0, 4) - (ref.slice(5) < '07-01' ? 1 : 0), fj = y + '-07-01', sk = DB.sel ? DB.sel.join(',') : '', ant = null;
        if (r && t) {
          t.vida = t.vida || {}; var V = t.vida[sk] || (t.vida[sk] = {});
          if ((!V[fj] || V[fj].v !== 2) && fj > (DB.desdeHist || '0000')) { try { var f = A.lineaVida(L, esPren, fj); if (f.nE1p || f.l1.n || f.la.n) { V[fj] = vidaFoto(f); saveTambos(); } } catch (e) {} }
          // se compara con la última foto que tenga al menos 6 meses de diferencia con este respaldo
          // fotos guardadas con el cálculo anterior de la recría: se rehacen con el actual
          Object.keys(V).forEach(function (d) { if (V[d].v !== 2 && d > (DB.desdeHist || '0000')) { try { V[d] = vidaFoto(A.lineaVida(L, esPren, d)); saveTambos(); } catch (e) {} } });
          Object.keys(V).sort().forEach(function (d) { if (A.diffDays(ref, d) >= 180 && V[d].v === 2) ant = { f: d, v: V[d] }; });
        }
        LVC = { k: k, r: r, ant: ant };
      }
      var r = LVC.r, ant = LVC.ant; if (!r) return '';
      var vs = function (key, d, u) { var x = ant && ant.v[key]; return x == null ? '' : '<span class="lvant">jul ' + ant.f.slice(2, 4) + ': ' + n1(x, d) + (u || '') + '</span>'; };
      var n1 = function (x, d) { return x == null ? '–' : nf(x, d == null ? 1 : d); };
      var nom = (PERFIL.nombre || '').split(' - ')[0].trim();
      // regla de edad: nacimiento → salida
      var e2p = r.e1p != null && r.iep != null ? r.e1p + r.iep / 30.44 : null, eSal = r.salEdad != null ? r.salEdad * 12 : null;
      var fin = eSal != null && eSal > (r.e1p || 0) ? eSal : null, maxM = Math.max(fin || e2p || r.e1p || 36, 36) * 1.02, W = 340, x0 = 8, x1 = W - 8, X = function (v) { return x0 + (x1 - x0) * v / maxM; };
      var svg = '<rect class="lvbar" x="' + x0 + '" y="30" width="' + (x1 - x0) + '" height="14" rx="7"/>', lb = function (x, y, t, c, an) { return '<text class="' + c + '" x="' + x.toFixed(1) + '" y="' + y + '" text-anchor="' + (an || 'middle') + '">' + t + '</text>'; };
      if (r.e1p != null) {
        var xp = X(r.e1p), xf = fin != null ? X(fin) : x1;
        svg += '<rect class="lvrec" x="' + x0 + '" y="30" width="' + (xp - x0).toFixed(1) + '" height="14" rx="7"/><rect class="lvpro" x="' + xp.toFixed(1) + '" y="30" width="' + (xf - xp).toFixed(1) + '" height="14" rx="7"/>';
        svg += lb((x0 + xp) / 2, 22, 'Recría', 'lvlb') + lb((xp + xf) / 2, 22, 'En producción' + (r.salLac != null ? ' · ' + n1(r.salLac) + ' lactancias' : ''), 'lvlb');
        [r.e1s, r.ePren].forEach(function (v) { if (v != null) svg += '<circle class="lvdot" cx="' + X(v).toFixed(1) + '" cy="37" r="3.5"/>'; });
        if (e2p != null) svg += '<circle class="lvdot" cx="' + X(e2p).toFixed(1) + '" cy="37" r="3.5"/>';
        svg += lb(x0, 62, 'Nace', 'lvval', 'start') + lb(xp, 62, '1er parto ' + n1(r.e1p) + ' m', 'lvval', xp > W * 0.6 ? 'end' : 'middle') + (fin != null ? lb(xf, 62, 'Sale ' + n1(fin / 12) + ' años', 'lvval', 'end') : '');
      }
      var paso = function (cls, ico, tit, big, det) { return '<li class="lv-' + cls + '"><span class="lvi">' + ico + '</span><div><h4>' + tit + '</h4><b>' + big + '</b>' + (det ? '<small>' + det + '</small>' : '') + '</div></li>'; };
      var lac = function (G, cls, tit, kk) {
        if (!G.nPc && !G.n) return '';
        return paso(cls, cls === 'l1' ? '1ª' : '2ª+', tit, (G.da != null ? n1(G.da, 0) + ' días' : '–') + '<em> abiertos</em>' + vs(kk + 'da', 0, ' d'),
          [G.pc != null ? '<b>' + n1(G.pc, 0) + '</b> días al 1er celo o servicio' : null, G.spc != null ? '<b>' + nf(G.spc, 1, 1) + '</b> servicios por preñez' : null, G.pren150 != null ? Math.round(G.pren150 * 100) + '% preñadas (de ' + G.n + ')' : null].filter(Boolean).join(' · '));
      };
      var lista = '<ol class="lvlist">' +
        paso('n', '●', 'Nace', 'Empieza la recría', '') +
        (r.e1s != null ? paso('s', '1', 'Primer servicio', n1(r.e1s) + ' meses<em> de edad</em>' + vs('e1s', 1, ' m'), 'De ' + r.nE1s + ' vaquillonas que parieron en los últimos 2 años') : '') +
        (r.spcV != null || r.ePren != null ? paso('p', '✓', 'Se preña', (r.ePren != null ? n1(r.ePren) + ' meses' : '–') + '<em> de edad</em>' + vs('ePren', 1, ' m'), r.spcV != null ? '<b>' + nf(r.spcV, 1, 1) + '</b> servicios por preñez' : '') : '') +
        (r.e1p != null ? paso('r', '★', 'Primer parto', n1(r.e1p) + ' meses<em> de edad</em>' + vs('e1p', 1, ' m'), (r.ePren != null ? n1(r.e1p - r.ePren) + ' meses después de preñarse' : '')) : '') +
        lac(r.l1, 'l1', 'Primera lactancia', 'l1') +
        (r.iep != null ? paso('r', '↻', 'Intervalo entre partos', n1(r.iep, 0) + ' días' + vs('iep', 0, ' d'), n1(r.iep / 30.44) + ' meses (de ' + r.nIep + ')') : '') +
        lac(r.la, 'la', 'Vacas adultas (2ª lactancia o más)', 'la') +
        (r.nSal ? paso('x', '→', 'Sale del tambo', (r.salEdad != null ? n1(r.salEdad) + ' años' : '–') + '<em> de edad</em>' + vs('salEdad', 1, ' años'), (r.salLac != null ? 'Con <b>' + n1(r.salLac) + '</b> lactancias en promedio' : '') + ' · ' + r.nSal + ' vacas vendidas o muertas en 12 meses') : '') +
        '</ol>';
      var GE = r.gE, geOk = GE && GE.nO >= 5 && GE.nR >= 5;
      var chip = function (v, t, n, key) { var x = ant && ant.v[key]; return v == null ? '' : '<div' + (geOk && key !== 'seca' ? ' data-lvge class="lvtap"' : '') + '><b>' + n1(v, 0) + '<em> días</em></b><span>' + t + '</span><small>' + (x != null ? 'jul ' + ant.f.slice(2, 4) + ': ' + n1(x, 0) + ' d' : 'de ' + n) + '</small></div>'; };
      var extra = chip(r.seca, 'Seca', r.nSeca, 'seca') + chip(r.gP, 'Gestación primíparas', r.nGP, 'gP') + chip(r.gM, 'Gestación multíparas', r.nGM, 'gM');
      if (extra) lista += '<div class="lvx">' + extra + '</div>';
      // días de seca: barra con los límites (40, 50, 60, 70) arriba y el % debajo de cada tramo (no se muestra si es menor de 8%)
      var sd = r.secaD, nsd = sd ? sd.reduce(function (t, v) { return t + v; }, 0) : 0;
      if (nsd >= 5) {
        var COLs = ['var(--vacia)', '#D9A21B', 'var(--prenada)', '#D9A21B', 'var(--vacia)'], TXs = ['var(--vacia)', '#9A6E0A', 'var(--prenada)', '#9A6E0A', 'var(--vacia)'];
        var pc = sd.map(function (c) { return c / nsd * 100; }), acc = 0, tk = '', xs = [];
        // límites en el borde de cada tramo, separados al menos 8% para que no se pisen
        [0, 1, 2, 3].forEach(function (k) { acc += pc[k]; xs.push(Math.max(4, acc)); });
        for (var q = 1; q < 4; q++) xs[q] = Math.max(xs[q], xs[q - 1] + 8);
        xs[3] = Math.min(xs[3], 96); for (q = 2; q >= 0; q--) xs[q] = Math.min(xs[q], xs[q + 1] - 8);
        [40, 50, 60, 70].forEach(function (lim, k) { tk += '<span style="left:' + xs[k].toFixed(1) + '%">' + lim + '</span>'; });
        var seg = pc.map(function (w, k) { return w ? '<span style="width:' + w.toFixed(1) + '%;background:' + COLs[k] + '"></span>' : ''; }).join('');
        var pcs = pc.map(function (w, k) { return w ? '<span style="width:' + w.toFixed(1) + '%;color:' + TXs[k] + '">' + (w >= 8 ? Math.round(w) + '%' : '') + '</span>' : ''; }).join('');
        lista += '<div class="lvsd"><div class="lvsdt"><b>Días de seca</b><small>' + nsd + ' vacas · promedio ' + n1(r.seca, 0) + ' días · óptimo 50 a 60</small></div><div class="lvsdk">' + tk + '</div><div class="lvsdbar">' + seg + '</div><div class="lvsdp">' + pcs + '</div></div>';
      }
      // largo de gestación según la época del parto (febrero a abril contra el resto del año); se despliega al tocar un cuadro de gestación
      if (geOk) {
        var dif = function (a, b) { if (a == null || b == null) return '–'; var d = Math.round(a) - Math.round(b); return (d > 0 ? '+' : '') + d; };
        var fila = function (t, a, b, na, nb) { return na >= 3 && nb >= 3 ? '<div><span>' + t + '</span><span>' + n1(a, 0) + ' vs ' + n1(b, 0) + ' · ' + dif(a, b) + '</span></div>' : ''; };
        lista += '<div class="lvge"><b class="lvget">Gestación por época de parto</b><div class="lvgen"><div><b>' + n1(GE.o, 0) + '<em> días</em></b><span>Febrero a abril</span><small>de ' + GE.nO + '</small></div><div><b>' + n1(GE.r, 0) + '<em> días</em></b><span>Resto del año</span><small>de ' + GE.nR + '</small></div></div>' +
          '<p class="lvged"><b>' + dif(GE.o, GE.r) + ' días</b> en los partos de febrero a abril</p><div class="lvgef">' + fila('Primíparas', GE.oP, GE.rP, GE.nOP, GE.nRP) + fila('Multíparas', GE.oM, GE.rM, GE.nOM, GE.nRM) + '</div></div>';
      }
      return '<section class="card lvcard"><h2>La vaca ' + esc(nom || 'del tambo') + '</h2><p class="cap" style="margin:0 0 6px">La vida promedio de una vaca en este tambo.</p>' +
        '<svg class="lvsvg" viewBox="0 0 ' + W + ' 70" role="img" aria-label="Línea de vida: edad promedio en cada etapa">' + svg + '</svg>' + lista +
        '<p class="cap">Promedios con lo que pasó desde el ' + A.fmt(r.desde) + ' (salida: últimos 12 meses), según ' + SRC() + '. Recría: las vaquillonas que parieron en los últimos 2 años, con su edad al primer servicio, a la preñez (el servicio que coincide con el parto) y al parto. Lactancias, mismas reglas que el índice: parto al primer celo o servicio; días abiertos hasta el servicio que coincide con el parto siguiente o el último antes del tacto positivo, y las vacas que siguen vacías con 150 días o más cuentan con los días que llevan (tope 300); servicios por preñez con tope 6. % preñadas: de las vacas con 150 días o más de paridas. Seca: del cierre de la lactancia al parto siguiente. Gestación: del servicio de la preñez hasta el parto; al tocar un cuadro de gestación se compara la de los partos de febrero a abril con la del resto del año. Días de seca: rojo menos de 40 o más de 70, amarillo 40 a 49 y 61 a 70, verde 50 a 60.' + (ant ? ' En gris, la foto fija del 1/7/' + ant.f.slice(0, 4) + ' (los mismos 24 meses hasta esa fecha), para ver la evolución.' : ' Cada 1 de julio se guarda una foto fija de estos números para comparar con los años siguientes.') + '</p></section>';
    }
    // Vacas por año: promedio de vacas en ordeñe, secas y vaca masa de cada año, con el resumen de cada control lechero
    // (SysCaw lo guarda desde que el tambo usa el programa, más allá de los 2-3 años de historial de animales)
    function vacasAnio() {
      var H = DB.vovsH, mes = {}, fuente = 'ctrl';
      if (H && H.u) {
        fuente = 'anim';
        var y0 = +H.desde.slice(0, 4);
        Object.keys(H.u).forEach(function (u) {
          if (DB.sel && DB.sel.length && DB.sel.indexOf(+u) < 0 && DB.sel.indexOf(u) < 0) return;
          H.u[u].forEach(function (x, i) { var k = (y0 + Math.floor(i / 12)) + '-' + pad2(i % 12 + 1), m = mes[k] || (mes[k] = { v: 0, n: 1, s: 0, ns: 1 }); m.v += x[0]; m.s += x[1]; });
        });
        Object.keys(mes).forEach(function (k) { if (!mes[k].v && !mes[k].s) delete mes[k]; });
        return vacasAnioDe(mes, fuente);
      }
      var C = (DB.ctrls || []).filter(function (c) { return !DB.sel || !DB.sel.length || DB.sel.indexOf(c[1]) >= 0; });
      if (C.length < 6) return null;
      // rondas de control: una fecha por control (si hay varias unidades, se suman)
      var L = C.slice().sort(function (x, y) { return x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0; }), R = [], cur = null;
      L.forEach(function (c) {
        if (!(c[2] > 0)) return;
        var u = c[1] == null ? 0 : c[1];
        if (!cur || A.diffDays(c[0], cur.ini) > 7 || cur.us[u]) { cur = { ini: c[0], f: c[0], us: {}, v: 0, s: 0, sok: true }; R.push(cur); }
        cur.us[u] = 1; cur.f = c[0]; cur.v += c[2]; if (c[5] == null) cur.sok = false; else cur.s += c[5];
      });
      R.forEach(function (r) { var k = r.f.slice(0, 7), m = mes[k] || (mes[k] = { v: 0, n: 0, s: 0, ns: 0 }); m.v += r.v; m.n++; if (r.sok) { m.s += r.s; m.ns++; } });
      var k0 = Object.keys(mes).sort();
      // el primer mes con registros suele estar incompleto
      if (k0.length > 1 && mes[k0[0]].v / mes[k0[0]].n < 0.7 * mes[k0[1]].v / mes[k0[1]].n) delete mes[k0[0]];
      return vacasAnioDe(mes, fuente);
    }
    function vacasAnioDe(mes, fuente) {
      var ks = Object.keys(mes).sort();
      if (!ks.length) return null;
      var ult = ks[ks.length - 1], yU = +ult.slice(0, 4), mU = +ult.slice(5, 7);
      var anio = function (y, hasta) {
        var vs = [], ss = [], ms = 0;
        for (var m = 1; m <= (hasta || 12); m++) { var x = mes[y + '-' + pad2(m)]; if (!x) continue; ms++; vs.push(x.v / x.n); if (x.ns) ss.push(x.s / x.ns); }
        if (!ms) return null;
        var o = vs.reduce(function (a, b) { return a + b; }, 0) / vs.length, s = ss.length >= ms * 0.75 ? ss.reduce(function (a, b) { return a + b; }, 0) / ss.length : null;
        return { o: o, s: s, m: s != null ? o + s : null, meses: ms };
      };
      var y0 = +ks[0].slice(0, 4), out = [];
      for (var y = y0; y <= yU; y++) {
        var a = anio(y), parcial = y === yU && mU < 12;
        if (!a) continue;
        // año en curso: se compara con los mismos meses del año anterior
        var ant = parcial ? anio(y - 1, mU) : anio(y - 1);
        var inc = !parcial && a.meses < 10;
        out.push({ y: y, o: a.o, s: a.s, m: a.m, meses: a.meses, parcial: parcial, incompleto: inc, cO: ant && ant.o ? (a.o / ant.o - 1) * 100 : null, cM: ant && ant.m && a.m != null ? (a.m / ant.m - 1) * 100 : null, mU: mU });
      }
      if (out.length) out.fuente = fuente;
      return out.length ? out : null;
    }
    function vacasAnioHTML() {
      var V0 = vacasAnio(); if (!V0) return '';
      // últimos 10 años (gráfico, tabla y crecimiento promedio)
      var V = V0.slice(-10); V.fuente = V0.fuente;
      var S = V, hayS = S.some(function (x) { return x.s != null; });
      var max = Math.max.apply(null, S.map(function (x) { return x.m != null ? x.m : x.o; })) || 1;
      var W = 340, H = 190, padx = 6, gap = 8, N = S.length, bw = Math.min(40, (W - padx * 2 - gap * (N - 1)) / N), off = (W - padx * 2 - (bw * N + gap * (N - 1))) / 2, k = (H - 64) / max, sv = '';
      var cr = function (v) { return v == null ? '' : Math.abs(v) < 0.05 ? '0%' : (v >= 0 ? '+' : '−') + nf(Math.abs(v), 1) + '%'; };
      var crB = function (v) { var r = Math.round(v); return r === 0 ? '0%' : (r > 0 ? '+' : '−') + Math.abs(r) + '%'; }; // en las barras, sin decimales
      S.forEach(function (x, i) {
        var X = padx + off + i * (bw + gap), base = H - 40, ho = x.o * k, hs = (x.s || 0) * k, tot = x.m != null ? x.m : x.o;
        sv += '<rect class="pord' + (x.parcial || x.incompleto ? ' parc' : '') + '" x="' + X.toFixed(1) + '" y="' + (base - ho).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + ho.toFixed(1) + '"><title>' + x.y + ': ' + nf(x.o) + ' en ordeñe</title></rect>';
        if (hs) sv += '<rect class="psec' + (x.parcial || x.incompleto ? ' parc' : '') + '" x="' + X.toFixed(1) + '" y="' + (base - ho - hs).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + hs.toFixed(1) + '"><title>' + x.y + ': ' + nf(x.s) + ' secas</title></rect>';
        sv += '<text class="mval" x="' + (X + bw / 2).toFixed(1) + '" y="' + (base - ho - hs - 4).toFixed(1) + '" text-anchor="middle">' + nf(tot) + '</text>';
        sv += '<text class="mlbl" x="' + (X + bw / 2).toFixed(1) + '" y="' + (H - 24) + '" text-anchor="middle">' + (x.parcial ? String(x.y).slice(2) + '*' : String(x.y).slice(2)) + '</text>';
        var c = hayS ? x.cM : x.cO;
        if (c != null) sv += '<text class="vpac ' + (Math.round(c) === 0 ? 'eq' : c > 0 ? 'up' : 'dn') + '" x="' + (X + bw / 2).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle">' + crB(c) + '</text>';
      });
      var ult = V.filter(function (x) { return !x.parcial; }).pop() || V[V.length - 1], pri = V[0];
      var tot = function (x) { return hayS && x.m != null ? x.m : x.o; };
      var anos = ult.y - pri.y, cagr = anos > 0 && tot(pri) ? (Math.pow(tot(ult) / tot(pri), 1 / anos) - 1) * 100 : null;
      CLAVE['Vacas por año'] = ult.y + ': ' + nf(ult.o) + ' vacas en ordeñe' + (ult.m != null ? ' · ' + nf(ult.m) + ' de vaca masa' : '') + (cagr != null ? ' · desde ' + pri.y + ' ' + cr(cagr) + ' por año' : '');
      var filas = V.slice().reverse().map(function (x) {
        var c = function (v) { return v == null ? '–' : '<span class="' + (Math.abs(v) < 0.05 ? 'eq' : v > 0 ? 'up' : 'dn') + '">' + cr(v) + '</span>'; };
        return '<tr' + (x.parcial ? ' class="parc"' : '') + '><td>' + x.y + (x.parcial ? '*' : x.incompleto ? '**' : '') + '</td><td>' + nf(x.o) + '</td>' + (hayS ? '<td>' + (x.s != null ? nf(x.s) : '–') + '</td><td><b>' + (x.m != null ? nf(x.m) : '–') + '</b></td>' : '') + '<td>' + c(x.cO) + '</td>' + (hayS ? '<td>' + c(x.cM) + '</td>' : '') + '</tr>';
      }).join('');
      var hay = V.some(function (x) { return x.parcial; }), inc = V.some(function (x) { return x.incompleto; });
      return '<section class="card"><h2>Vacas por año</h2>' +
        '<div class="kpis' + (hayS ? '' : ' kpis2') + '"><div><b>' + nf(ult.o) + '</b><span>En ordeñe ' + ult.y + '</span></div>' + (hayS && ult.m != null ? '<div><b>' + nf(ult.m) + '</b><span>Vaca masa ' + ult.y + '</span></div>' : '') +
        '<div class="vpak ' + (cagr == null || Math.abs(cagr) < 0.5 ? 'eq' : cagr > 0 ? 'up' : 'dn') + '"><b>' + (cagr != null ? cr(cagr) : '–') + '</b><span>Por año, ' + pri.y + '–' + String(ult.y).slice(2) + '</span></div></div>' +
        (hayS ? '<div class="mleg"><span><i class="pord"></i>En ordeñe</span><span><i class="psec"></i>Secas</span></div>' : '') +
        '<svg class="mchart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Promedio de vacas por año">' + sv + '</svg>' +
        '<table class="tbl vpatbl"><thead><tr><th>Año</th><th>Ordeñe</th>' + (hayS ? '<th>Secas</th><th>Masa</th>' : '') + '<th>Crec. ordeñe</th>' + (hayS ? '<th>Crec. masa</th>' : '') + '</tr></thead><tbody>' + filas + '</tbody></table>' +
        '<details class="nota"><summary>Cómo se calcula</summary><p class="cap">' + (V.fuente === 'anim' ? 'Con los partos, secados y bajas de todas las vacas ' + (/^base/.test(SRCbase()) ? 'de la ' : 'del ') + SRCbase() + ' (también las que se fueron hace años): cuántas vacas había en ordeñe y secas cada día, promediado por mes y después por año. No depende del control lechero. El primer año con partos anotados queda afuera, porque las vacas que ya estaban no tienen su parto cargado. Si falta la fecha de secado, se toma 60 días antes del parto siguiente.' : 'Promedio de los controles lecheros de cada año: vacas ordeñadas y secas de cada control, primero por mes y después por año.' + ' Volvé a cargar el respaldo del tambo para calcularlo con los animales, sin depender del control lechero.') + ' Vaca masa = en ordeñe + secas. Crecimiento: contra el año anterior. ' + (V0.length > V.length ? 'Se muestran los últimos ' + V.length + ' años; la historia empieza en ' + V0[0].y + '.' : 'Historia desde ' + pri.y + '.') + (hay ? ' * Año en curso, hasta ' + MESL[V[V.length - 1].mU - 1] + ': se compara con los mismos meses del año anterior.' : '') + (inc ? ' ** Año con menos de 10 meses de controles.' : '') + ' El % de cada barra es el crecimiento de ' + (hayS ? 'la vaca masa' : 'las vacas en ordeñe') + '. "Por año": cuánto creció (o bajó, en rojo) por año en promedio entre el primer año y el último completo.</p></details></section>';
    }
    /* ----- Lectura del tambo (solo veterinario): lo que dicen los números, en frases -----
       Solo con lo confirmado: partos de preñeces confirmadas por tacto, ordeñe proyectado como en "Rodeo por mes",
       vaquillonas tal como están cargadas. Compara por estación del año (no un mes suelto). */
    var EST = [['ver', 'Verano'], ['oto', 'Otoño'], ['inv', 'Invierno'], ['pri', 'Primavera']];
    function estDe(key) { var y = +key.slice(0, 4), m = +key.slice(5, 7); return m === 12 ? { i: 0, y: y + 1 } : { i: m <= 2 ? 0 : m <= 5 ? 1 : m <= 8 ? 2 : 3, y: y }; }
    function estMeses(e) { var M = [[12, 1, 2], [3, 4, 5], [6, 7, 8], [9, 10, 11]][e.i]; return M.map(function (m) { return (m === 12 ? e.y - 1 : e.y) + '-' + pad2(m); }); }
    function estSig(e, n) { var i = e.i + n, y = e.y; while (i > 3) { i -= 4; y++; } while (i < 0) { i += 4; y--; } return { i: i, y: y }; }
    function estLbl(e) { return EST[e.i][1] + ' ' + String(e.y).slice(2); }
    function finMes(key) { var y = +key.slice(0, 4), m = +key.slice(5, 7); return key + '-' + pad2(new Date(y, m, 0).getDate()); }
    // vacas en ordeñe promedio de un mes pasado: historia larga del respaldo si está, si no los partos, secados y bajas
    function ordMesPasado(key, minMes) {
      var H = DB.vovsH;
      if (H && H.u && H.desde) {
        var y0 = +H.desde.slice(0, 4), m0 = +H.desde.slice(5, 7), i = (+key.slice(0, 4) - y0) * 12 + (+key.slice(5, 7) - 1) - (m0 - 1), s = null;
        Object.keys(H.u).forEach(function (u) {
          if (DB.sel && DB.sel.length && DB.sel.indexOf(+u) < 0 && DB.sel.indexOf(u) < 0) return;
          var x = H.u[u][i]; if (x && x[0] != null) s = (s || 0) + x[0];
        });
        if (s) return s;
      }
      if (minMes && key < minMes) return null;
      var r = vovsMeses([{ key: key }]); return r.vo[0];
    }
    var LECC = { k: null, r: null };
    function lecturaDatos() {
      var ref = DB.fecha || today(), hoy = today(), lim = limReal(), refK = ref.slice(0, 7);
      var k = (DB.guardada || 0) + '|' + (DB.sel ? DB.sel.join(',') : '') + '|' + hoy + '|' + (state.simDesc ? 1 : 0);
      if (LECC.k === k) return LECC.r;
      var minMes = rangoVO().minMes, L = [], dh = DB.desdeHist || null;
      var avg = function (v) { return v.length && v.every(function (x) { return x != null; }) ? v.reduce(function (a, b) { return a + b; }, 0) / v.length : null; };
      var dif = function (a, b) { return b ? (a / b - 1) * 100 : null; };
      var pc = function (v) { return nf(Math.abs(Math.round(v))) + '\u00a0%'; };
      // 1) partos de la estación que viene, contra la misma estación del año pasado
      var pas = {}, fut = {};
      infLista().forEach(function (x) { x.h.pa.forEach(function (p) { if (/^A/.test(p[2] || '') || p[0] > ref || !enSel(unidadEn(x, p[0]))) return; var kk = p[0].slice(0, 7); pas[kk] = (pas[kk] || 0) + 1; }); });
      DB.animales.forEach(function (a) {
        if (a.estado !== 'prenada' || a.cat === 'ternera') return;
        var P = A.derive(a, ref).partoProb; if (!P || P < ref || P > lim) return;
        var kk = P.slice(0, 7); fut[kk] = (fut[kk] || 0) + 1;
      });
      var e0 = estDe(refK), cand = [];
      for (var n = 1; n <= 3; n++) {
        var e = estSig(e0, n), M = estMeses(e), Ma = estMeses({ i: e.i, y: e.y - 1 });
        if (M[0] + '-01' > lim) break;
        var full = finMes(M[2]) <= lim, nf0 = M.reduce(function (s, kk) { return s + (fut[kk] || 0); }, 0);
        var okA = (!dh || Ma[0] + '-01' >= dh) && finMes(Ma[2]) <= ref, na = okA ? Ma.reduce(function (s, kk) { return s + (pas[kk] || 0); }, 0) : null;
        cand.push({ e: e, full: full, n: nf0, na: na });
      }
      // la estación que más pesó el año pasado (la parición fuerte del tambo); si no hay comparación, la que tiene más partos confirmados
      var cP = cand.filter(function (c) { return c.na; }).sort(function (a, b) { return b.na - a.na; })[0] || cand.slice().sort(function (a, b) { return b.n - a.n; })[0];
      if (cP && (cP.n || cP.na)) {
        var la = estLbl({ i: cP.e.i, y: cP.e.y - 1 }).toLowerCase(), d = cP.na ? dif(cP.n, cP.na) : null;
        if (cP.full && d != null) L.push({ c: Math.abs(d) < 5 ? 'eq' : d > 0 ? 'ok' : 'mal', t: estLbl(cP.e), x: nf(cP.n) + ' partos confirmados, ' + (Math.abs(d) < 0.5 ? 'igual que' : pc(d) + (d > 0 ? ' más que' : ' menos que')) + ' los ' + nf(cP.na) + ' del ' + la + '.' });
        else if (cP.full) L.push({ c: 'eq', t: estLbl(cP.e), x: nf(cP.n) + ' partos confirmados.' });
        else L.push({ c: cP.na && cP.n >= cP.na ? 'ok' : 'eq', t: estLbl(cP.e), x: 'ya hay ' + nf(cP.n) + ' partos confirmados' + (cP.na ? ' (el ' + la + ' tuvo ' + nf(cP.na) + ')' : '') + '; faltan tactar las servidas que parirían en esa estación.' });
      }
      // 2) vacas en ordeñe: promedio de la próxima estación completa que ya está confirmada (igual que "Rodeo por mes")
      var sal = null;
      if (state.simDesc === undefined) state.simDesc = getP('simdesc') === '1';
      if (state.simDesc) { var MD = modeloDescarte(); if (MD && MD.L != null) { sal = {}; salidasDescarte(MD).forEach(function (x) { sal[x.a.rp] = x.f; }); } }
      var P = A.proyeccion(DB.animales, hoy, 10, lim, sal), pm = {};
      P.forEach(function (r, i) { if (i && r.okSec) pm[r.anio + '-' + pad2(A.MESES.indexOf(r.label) + 1)] = r.ord; });
      for (var n2 = 1; n2 <= 3; n2++) {
        var eo = estSig(estDe(hoy.slice(0, 7)), n2), Mo = estMeses(eo), vf = avg(Mo.map(function (kk) { return pm[kk] != null ? pm[kk] : null; }));
        if (vf == null) continue;
        var va = avg(estMeses({ i: eo.i, y: eo.y - 1 }).map(function (kk) { return kk < refK ? ordMesPasado(kk, minMes) : null; })), d2 = va ? dif(vf, va) : null;
        L.push({ c: d2 == null || Math.abs(d2) < 3 ? 'eq' : d2 > 0 ? 'ok' : 'mal', t: estLbl(eo), x: 'promedio de ' + nf(vf) + ' vacas en ordeñe' + (d2 != null ? ', ' + (Math.abs(d2) < 0.5 ? 'igual que' : pc(d2) + (d2 > 0 ? ' más que' : ' menos que')) + ' el ' + estLbl({ i: eo.i, y: eo.y - 1 }).toLowerCase() + ' (' + nf(va) + ')' : '') + (sal ? '' : ', sin descontar descartes') + '.' });
        break;
      }
      // 3) tendencia: las últimas 4 estaciones completas contra la misma estación del año anterior
      var tl = [];
      for (var n3 = 1; n3 <= 4; n3++) {
        var et = estSig(e0, -n3), a1 = avg(estMeses(et).map(function (kk) { return ordMesPasado(kk, minMes); })), a0 = avg(estMeses({ i: et.i, y: et.y - 1 }).map(function (kk) { return ordMesPasado(kk, minMes); }));
        if (a1 == null || !a0) break; tl.push(dif(a1, a0));
      }
      if (tl.length >= 3) {
        var up = tl.filter(function (v) { return v > 2; }).length, dn = tl.filter(function (v) { return v < -2; }).length, md = tl.reduce(function (a, b) { return a + b; }, 0) / tl.length;
        L.push(up >= tl.length - 1 ? { c: 'ok', t: 'Tendencia', x: 'el rodeo en ordeñe viene creciendo: ' + up + ' de las últimas ' + tl.length + ' estaciones por encima del año anterior (' + pc(md) + ' en promedio).' }
          : dn >= tl.length - 1 ? { c: 'mal', t: 'Tendencia', x: 'el rodeo en ordeñe viene bajando: ' + dn + ' de las últimas ' + tl.length + ' estaciones por debajo del año anterior (' + pc(md) + ' en promedio).' }
          : { c: 'eq', t: 'Tendencia', x: 'el rodeo en ordeñe viene estable: las últimas ' + tl.length + ' estaciones, cerca del año anterior.' });
      }
      // 4) reposición: vacas adultas que salen por año contra las vaquillonas preñadas que hay hoy en el programa
      var d0 = dh && dh > A.addDays(ref, -730) ? dh : A.addDays(ref, -730), dias = A.diffDays(ref, d0), nb = 0;
      if (dias >= 330) {
        (DB.bajas || []).forEach(function (b) {
          if (!b.bFecha || b.bFecha <= d0 || b.bFecha > ref) return;
          var h = DB.hist[b.key], adulta = h && h.pa ? h.pa.some(function (pp) { return pp[0] <= b.bFecha; }) : (b.cat === 'vaca' || b.cat === 'seca');
          if (adulta) nb++;
        });
        var nec = Math.round(nb / dias * 365), Q = DB.animales.filter(function (a) { return a.cat === 'vaquillona'; }), qp = Q.filter(function (a) { return a.estado === 'prenada'; }).length, qn = Q.length - qp;
        if (nec > 0) {
          var falta = nec - qp, otras = qn ? ' Hay además ' + nf(qn) + (qn === 1 ? ' vaquillona sin preñar.' : ' vaquillonas sin preñar.') : '';
          L.push(falta > 0 ? { c: 'mal', t: 'Reposición', x: 'salen unas ' + nf(nec) + ' vacas por año. Con las vaquillonas que hay hoy en el programa (' + nf(qp) + (qp === 1 ? ' preñada' : ' preñadas') + '), ' + (falta === 1 ? 'falta 1.' : 'faltan ' + nf(falta) + '.') + otras }
            : { c: 'ok', t: 'Reposición', x: 'salen unas ' + nf(nec) + ' vacas por año y hay ' + nf(qp) + ' vaquillonas preñadas: alcanzan.' + otras });
        }
      }
      // 5) vacas en ordeñe con muchos días de paridas y sin preñez confirmada
      var vac = DB.animales.filter(function (a) { return (a.cat === 'vaca' || !a.cat) && a.estado !== 'prenada' && !a.rech && a.pFecha && A.diffDays(ref, a.pFecha) > 200; });
      if (vac.length) { var sv = vac.filter(function (a) { return a.estado === 'servida'; }).length; L.push({ c: 'at', t: 'Sin preñar', x: nf(vac.length) + (vac.length === 1 ? ' vaca en ordeñe' : ' vacas en ordeñe') + ' con más de 200 días de paridas y sin preñez confirmada' + (sv ? ' (' + nf(sv) + ' servidas, esperando tacto)' : '') + '.' }); }
      // de lo bueno a lo malo: verde, gris, amarillo y rojo al final (dentro de cada color, el orden de siempre)
      var ORD = { ok: 0, eq: 1, at: 2, mal: 3 };
      L = L.map(function (l, i) { l.i = i; return l; }).sort(function (a, b) { return ORD[a.c] - ORD[b.c] || a.i - b.i; });
      LECC = { k: k, r: L };
      return L;
    }
    function lecturaHTML() {
      if (!esVet() || esOperario() || !DB.hist || !DB.animales.length) return '';
      var L = lecturaDatos(); if (!L.length) return '';
      // sin dato clave: en la imagen repetiría la primera frase
      return '<section class="card lect"><h2>Lectura del tambo</h2><p class="lsub">Solo preñeces confirmadas por tacto</p>' +
        L.map(function (l) { return '<div class="lln"><i class="ldot ' + l.c + '"></i><p><b>' + esc(l.t) + ':</b> ' + esc(l.x) + '</p></div>'; }).join('') +
        '<details class="nota"><summary>Cómo se calcula</summary><p class="cap">Estaciones: verano dic–feb, otoño mar–may, invierno jun–ago, primavera sep–nov. Partos: preñeces confirmadas por tacto, contra los partos reales de la misma estación del año anterior (si la estación todavía no está toda confirmada, se dice cuántos hay hasta ahora). Ordeñe: el mismo cálculo de "Rodeo por mes", promedio de la estación, contra el promedio real de la misma estación del año anterior. Tendencia: cada una de las últimas estaciones contra la misma del año anterior. Reposición: vacas con al menos un parto vendidas o muertas en los últimos 2 años, llevado a un año, contra las vaquillonas preñadas que figuran hoy en el programa. Verde: mejor que el año anterior o alcanza; rojo: peor o falta; amarillo: para mirar; gris: parecido.</p></details></section>';
    }
    // mosaico de Rodeo, Tareas y Leche (nov 2026): cuadros grandes con un ícono de línea acorde al título;
    // cada cuadro abre su propia pantalla con Volver
    var MS_IC = {
      'Lo que pasó': ['gr', '<rect x="4" y="6" width="20" height="18" rx="2.5"/><path d="M4 11h20M9 3.5v4M19 3.5v4M10 17l2.5 2.5L18 14"/>'],
      'Reproducción': ['', '<g transform="translate(-1 2)"><path d="M5.2 7.5C3.2 6 1.2 6.4.6 8c1.2 1.6 3 2.2 4.8 1.8M14.8 7.5c2-1.5 4-1.1 4.6.5-1.2 1.6-3 2.2-4.8 1.8"/><path d="M5 7.8c0-2.4 2.2-4 5-4s5 1.6 5 4c0 2.6-1 5.2-1.6 8.2-.4 2-1.3 3.3-3.4 3.3s-3-1.3-3.4-3.3C6 13 5 10.4 5 7.8z"/><ellipse cx="10" cy="18.6" rx="3.6" ry="2.4"/></g><g transform="translate(20 2)"><path d="M5.2 7.5C3.2 6 1.2 6.4.6 8c1.2 1.6 3 2.2 4.8 1.8M14.8 7.5c2-1.5 4-1.1 4.6.5-1.2 1.6-3 2.2-4.8 1.8"/><path d="M5 7.8c0-2.4 2.2-4 5-4s5 1.6 5 4c0 2.6-1 5.2-1.6 8.2-.4 2-1.3 3.3-3.4 3.3s-3-1.3-3.4-3.3C6 13 5 10.4 5 7.8z"/><ellipse cx="10" cy="18.6" rx="3.6" ry="2.4"/></g>', '-1 1 41 23', 52],
      'Lo que viene': ['', '<rect x="4" y="6" width="20" height="18" rx="2.5"/><path d="M4 11h20M9 3.5v4M19 3.5v4M8.5 15h2M8.5 19.5h2M13 15h2"/><circle cx="18" cy="18" r="2.6"/>'],
      'El rodeo': ['', '<path d="M4 24h20M7.5 24v-8M14 24V6M20.5 24v-11"/>'],
      'Informes': ['', '<path d="M7 3.5h10l5 5v16H7z"/><path d="M17 3.5v5h5M11 20.5v-3.5M14.5 20.5v-7M18 20.5v-5"/>'],
      'Para hacer': ['', '<rect x="5" y="5" width="18" height="20" rx="2.5"/><path d="M10.5 3.5h7v3h-7zM9 12l1.6 1.6L13.5 11M9 18.5l1.6 1.6 2.9-2.6M16 12.5h3.5M16 19h3.5"/>'],
      'Listas para llevar': ['', '<rect x="4" y="4" width="17" height="20" rx="2"/><path d="M4 9.5h17M4 14.5h17M10.5 9.5V24M22 16v8M19 21l3 3 3-3"/>'],
      'Gestión': ['', '<rect x="3" y="8" width="22" height="13" rx="2"/><circle cx="14" cy="14.5" r="3"/><path d="M7 11.5v.01M21 17.5v.01"/>'],
      'Sanidad': ['', '<path d="M19.5 3.5l5 5M22 6l-3 3M18 7.5l2.5 2.5-10 10-4-4zM8.5 19.5L4 24M12 13.5l1.5 1.5M14.5 11l1.5 1.5"/>'],
      'Evolución': ['', '<path d="M4 4v20h20M7.5 19l5-5.5 4 3 6.5-8M19.5 8.5H23V12"/>'],
      'Control': ['', '<path d="M4 4v20h20"/><circle cx="9" cy="17" r="1.6"/><circle cx="13" cy="11" r="1.6"/><circle cx="17" cy="13" r="1.6"/><circle cx="21" cy="17" r="1.6"/><circle cx="12" cy="18" r="1.6"/>'],
      'Mastitis': ['', '<path d="M14 3.5s-7.5 8.6-7.5 14a7.5 7.5 0 0 0 15 0c0-5.4-7.5-14-7.5-14z"/><path d="M14 13v8M10 17h8"/>'],
      'Siempre abajo': ['', '<circle cx="14" cy="14" r="9.5"/><path d="M17 10.8c-.5-1-1.6-1.6-3-1.6-1.7 0-3 .9-3 2.2 0 2.9 6 1.5 6 4.6 0 1.3-1.3 2.2-3 2.2-1.4 0-2.6-.6-3.1-1.7M14 7.2v13.6M4.5 4.5l19 19"/>'],
      'Las vacas': ['', '<path d="M6 10h16l-2 14H8zM6 10c0-3 3.5-5 8-5s8 2 8 5M14 13.5s-2.5 3-2.5 4.6a2.5 2.5 0 0 0 5 0c0-1.6-2.5-4.6-2.5-4.6z"/>'] };
    var MS_DESC = { 'Lo que pasó': 'Partos, ordeñe y secas, salidas', 'Reproducción': 'Tasas cada 21 días, por lactancia y evolución', 'Lo que viene': 'Partos, rodeo y guachera', 'El rodeo': 'Vacas por año, índice, condición', 'Informes': 'Toros, semen, inseminadores y evolución',
      'Para hacer': 'Tactar, secar y partos', 'Listas para llevar': 'Listados y planillas en Excel', 'Gestión': 'Venta e inseminadores', 'Sanidad': 'Plan sanitario del tambo',
      'Control': 'Último control, curva y vacas por debajo', 'Evolución': 'Últimos 12 meses y curva de lactancia', 'Las vacas': 'Por lactancia, por lote, las que más bajaron', 'Mastitis': 'Casos, metas y días en leche', 'Siempre abajo': 'Bajas en la mayoría de sus lactancias' };
    // G: [título, html, crudo] (crudo = el html ya trae su propio título)
    function mosaicoHTML(tab, G) {
      G = G.filter(function (g) { return g[1]; }); state.msec = state.msec || {};
      var sel = G.filter(function (g) { return g[0] === state.msec[tab]; })[0];
      if (sel) return (sel[3] || '<button class="rvolver" data-msec="' + tab + '|"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M15 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>Volver</button>') +
        (sel[2] ? sel[1] : '<p class="grp">' + sel[0] + '</p><div class="glist">' + sel[1] + '</div>');
      state.msec[tab] = null;
      return '<div class="mosaico">' + G.map(function (g) {
        var ic = MS_IC[g[0]] || ['', ''];
        return '<button class="mtile" data-msec="' + tab + '|' + g[0] + '"><svg class="' + ic[0] + '" viewBox="' + (ic[2] || '0 0 28 28') + '" width="' + (ic[3] || 30) + '" height="' + (ic[3] ? 32 : 30) + '" aria-hidden="true">' + ic[1] + '</svg><span><b>' + g[0] + (g[0] === 'Informes' ? ' ' + VTAG : '') + '</b><small>' + ((g[0] === 'Lo que viene' && !esVet() ? 'Partos y rodeo que se vienen' : MS_DESC[g[0]]) || '') + '</small></span></button>';
      }).join('') + '</div>';
    }
    function rodeoTodasHTML() {
      var h = today(), V = DB.animales.filter(function (a) { return a.cat === 'vaca' || a.cat === 'seca' || !a.cat; }), Q = DB.animales.filter(function (a) { return a.cat === 'vaquillona'; });
      var rv = A.resumen(V, h), rq = A.resumen(Q, h);
      var sv = rv.meses.reduce(function (s, m) { return s + m.n; }, 0), sq = rq.meses.reduce(function (s, m) { return s + m.n; }, 0);
      var antes = rv.antes + rq.antes, despues = rv.despues + rq.despues;
      var g = grupos(), filas = ['vaca', 'seca', 'vaquillona', 'ternera'].filter(function (k) { return g[k]; }).map(function (k) {
        var L = DB.animales.filter(function (a) { return grupo(a) === k; }), p = L.filter(function (a) { return a.estado === 'prenada'; }).length;
        return '<tr><td>' + GL[k] + '</td><td>' + nf(L.length) + '</td><td>' + (k === 'ternera' ? '' : nf(p) + ' <small>' + pct(p, L.length) + '</small>') + '</td></tr>';
      }).join('');
      var probables = '<section class="card"><h2>Partos por mes</h2>' +
        '<div class="mleg"><span><i class="v"></i>Vacas <b>' + nf(sv) + '</b></span><span><i class="q"></i>Vaquillonas <b>' + nf(sq) + '</b></span></div>' +
        mesesStack(rv.meses, rq.meses) +
        (despues ? '<p class="cap">Además, ' + despues + ' después de ese período.</p>' : '') + '</section>';
      // orden: lo que pasó (partos, ordeñe y secas), lo que viene (partos, rodeo), y después índice, reproducción y línea de vida
      // agrupadas por tema; un grupo sin tarjetas no muestra su título
      // mosaico: cuatro cuadros que abren su propia pantalla con Volver; un tema sin tarjetas no aparece
      var G = [['Lo que pasó', partosOcHTML() + vovsHTML() + salTempHTML()],
        ['Reproducción', repHTML() + lacZafHTML() + evoHTML() + (prenOK() ? tactosZafraHTML() + celosPerdidosHTML() : '')],
        ['Lo que viene', lecturaHTML() + probables + proyHTML() + guacheraHTML()],
        ['El rodeo', vacasAnioHTML() + idxCardHTML() + (prenOK() ? ccRodeoHTML() : '') + vidaHTML()],
        ['Informes', state.msec && state.msec.rodeo === 'Informes' ? infHTML() : (esVet() && !esOperario() && DB.hist ? 'x' : ''), true]];
      return '<h1 class="ptitle">Rodeo</h1>' + catsHTML() + mosaicoHTML('rodeo', G);
    }
    function rodeoHTML() {
      if (state.cat === 'pren') state.cat = 'todas';
      if (state.cat === 'todas') return rodeoTodasHTML();
      var L = lista(), r = A.resumen(L, today()), c = r.conteo;
      var seg = ORDEN.filter(function (k) { return c[k]; }).map(function (k) {
        return '<span class="seg ' + k + '" style="flex:' + c[k] + '" title="' + LABEL[k] + '"></span>';
      }).join('');
      var leg = ORDEN.filter(function (k) { return c[k]; }).map(function (k) {
        return '<button class="lg" data-go="' + k + '"><i class="dot ' + k + '"></i><span class="ln">' + (k === 'prenada' ? 'Preñadas' : k === 'servida' ? 'Servidas' : k === 'vacia' ? 'Vacías' : k === 'otro' ? 'Otros' : (k === 'sin' && (state.cat === 'vaquillona' || state.cat === 'ternera')) ? 'Sin servicio' : LABEL[k]) + '</span><b>' + c[k] + '</b><span class="pc">' + pct(c[k], r.total) + '</span></button>';
      }).join('');
      var nPc = L.filter(celoDe).length;
      if (nPc) leg += '<button class="lg" data-go="pcelo"><i class="dot prenada"></i><span class="ln">Preñada + celo</span><b>' + nPc + '</b><span class="pc">' + pct(nPc, r.total) + '</span></button>';
      if (r.descarte) leg += '<button class="lg" data-go="descarte"><i class="dot descarte"></i><span class="ln">Descarte programado</span><b>' + r.descarte + '</b><span class="pc">' + pct(r.descarte, r.total) + '</span></button>';
      var rod = r.rodeos.length > 1 ? '<section class="card"><h2>Por rodeo</h2><table class="tbl"><thead><tr><th>Rodeo</th><th>' + GL[state.cat] + '</th><th>Preñadas</th></tr></thead><tbody>' + r.rodeos.map(function (x) {
        return '<tr><td>' + esc(x.rod) + '</td><td>' + x.n + '</td><td>' + x.pren + ' <small>' + pct(x.pren, x.n) + '</small></td></tr>';
      }).join('') + '</tbody></table></section>' : '';
      // cada categoría muestra solo lo suyo; lo que es de todo el rodeo (partos por mes, ordeñe y secas, índice) queda en Todas.
      // mismo formato que Todas: grupos con título y tarjetas plegables en una lista
      var grp = function (t, html) { return html ? '<p class="grp">' + t + '</p><div class="glist">' + html + '</div>' : ''; };
      return '<h1 class="ptitle">Rodeo</h1>' + catsHTML() +
        '<p class="grp">Estado</p><section class="card fijo"><h2>' + nf(r.total) + ' ' + nombreGrupo(r.total) + '</h2><div class="comp" role="img" aria-label="Composición del rodeo por estado">' + seg + '</div><div class="legend">' + leg + '</div></section>' +
        (state.cat === 'vaquillona' ? grp('Reproducción', vaqHTML()) : '') +
        grp('El rodeo', (r.leche != null ? '<section class="card"><h2>Producción</h2>' + kv([['Litros por vaca, último control', nf(r.leche, 1) + ' lts'], ['Vacas con control lechero', nf(r.nLeche)], ['Días en lactancia, promedio', r.dLac != null ? nf(r.dLac) : null]]) + '</section>' : '') + rod);
    }

    /* ----- ficha ----- */
    function kv(rows, cls) {
      var items = rows.filter(function (r) { return r[1] != null && r[1] !== ''; });
      if (!items.length) return '';
      return '<dl class="kv' + (cls ? ' ' + cls : '') + '">' + items.map(function (r) { return '<div><dt>' + r[0] + '</dt><dd>' + r[1] + '</dd></div>'; }).join('') + '</dl>';
    }
    function bars(pr) {
      var vals = pr.slice().reverse(), n = vals.length;
      var nums = vals.filter(function (v) { return typeof v === 'number'; });
      if (!nums.length) return '';
      var max = Math.max.apply(null, nums), W = 300, H = 118, padx = 6, gap = 6;
      var bw = (W - padx * 2 - gap * (n - 1)) / n, s = '';
      vals.forEach(function (v, i) {
        var x = padx + i * (bw + gap), label = 'Pr' + (n - i);
        if (typeof v === 'number') {
          var h = Math.max(3, (v / max) * (H - 40)), y = H - 18 - h;
          s += '<rect class="bar' + (i === n - 1 ? ' last' : '') + '" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="3"/>' +
            '<text class="val" x="' + (x + bw / 2).toFixed(1) + '" y="' + (y - 4).toFixed(1) + '" text-anchor="middle">' + v + '</text>';
        } else if (v) {
          s += '<text class="val" x="' + (x + bw / 2).toFixed(1) + '" y="' + (H - 24) + '" text-anchor="middle">' + esc(v) + '</text>';
        }
        s += '<text class="lbl" x="' + (x + bw / 2).toFixed(1) + '" y="' + (H - 4) + '" text-anchor="middle">' + label + '</text>';
      });
      return '<svg class="bars" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Litros por control lechero">' + s + '</svg>' +
        '<p class="cap">Litros por control, del más viejo al más reciente (Pr1).</p>';
    }

    /* ----- historial SysCaw ----- */
    var EVL = { C: 'Celo', S: 'Servicio' };
    function hist(rp) { return DB.hist ? DB.hist[rp] || null : null; }
    /* ----- índice del tambo ----- */
    var IDXC = { k: null, r: null };
    function IDX() {
      if (!DB.hist || !DB.codes) return null;
      var k = (DB.guardada || 0) + '|' + (DB.sel ? DB.sel.join(',') : '') + '|' + DB.animales.length;
      if (IDXC.k === k) return IDXC.r;
      var ad = DB.animales.filter(function (a) { return !a.cat || a.cat === 'vaca' || a.cat === 'seca'; });
      var r = null;
      try { r = A.indice(ad, DB.hist, esPren, DB.fecha || today(), esVacia); if (r.n < 10) r = null; } catch (e) { r = null; }
      IDXC = { k: k, r: r };
      return r;
    }
    function idxDe(a) { var r = IDX(); return r ? r.por[a.rp] || null : null; }
    function nf1(n) { return n == null ? '–' : nf(n, n < 10 ? 1 : 0); }
    function idxMini(V, r) {
      return [V.a.rech ? '<b class="perd">Descarte' + ': ' + esc(V.a.rechDet || V.a.rech) + '</b>' : null, V.perd ? '<b class="perd">' + V.perd + (V.perd === 1 ? ' pérdida' : ' pérdidas') + '</b>' : null, V.m.da != null ? nf(V.m.da) + ' d abiertos' : null, V.m.spc != null ? nf(V.m.spc, 1) + ' serv' : null, V.m.pc != null ? nf(V.m.pc) + ' d a celo' : null, lecheTxt(V, r)].filter(Boolean).join(' · ');
    }
    function lecheTxt(V, r) {
      if (V.mlit == null) return null;
      return nf(V.mlit) + ' L' + (V.msol != null && r.hayAn ? ' · ' + nf(V.msol) + ' kg sól.' : '');
    }
    function idxNum(V) { return '<b class="ixn' + (V.tier ? ' ix-' + V.tier : '') + '">' + V.idx + '</b>'; }
    var MEDALLA = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M8 2h8l-2 6h-4z" fill="currentColor" opacity=".55"/><circle cx="12" cy="15" r="6" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M12 12l.9 1.9 2 .3-1.5 1.4.4 2-1.8-1-1.8 1 .4-2-1.5-1.4 2-.3z" fill="currentColor"/></svg>';
    /* ----- índice por toro padre (solo veterinario): promedio de las hijas, reproducción y leche por separado ----- */
    function padreDe(a) {
      var h = DB.hist[a.rp]; if (!h) return null;
      if (h.pd) return String(h.pd).trim() || null;
      // sin padre en el animal (FOSAPP): el toro anotado en el parto de la madre en que nació
      var mk = h.ma ? madreDe(h) : null, hm = mk != null ? DB.hist[mk] : null, t = null;
      if (hm && h.fn) (hm.pa || []).forEach(function (p) { if (!t && p[3] && Math.abs(A.diffDays(p[0], h.fn)) <= 7) t = String(p[3]).trim(); });
      return t || null;
    }
    function idxTorosHTML(r) {
      var G = {}, sinP = 0;
      r.vacas.forEach(function (V) { var t = padreDe(V.a); if (!t) { sinP++; return; } (G[t] = G[t] || []).push(V); });
      var rep = function (V) { var s = null; ['da', 'spc', 'pe'].forEach(function (k) { if (V.pts[k] != null) s = (s || 0) + V.pts[k]; }); return s; };
      var prom = function (L, f) { var v = L.map(f).filter(function (x) { return x != null; }); return v.length ? v.reduce(function (a, b) { return a + b; }, 0) / v.length : null; };
      var T = Object.keys(G).map(function (t) { var L = G[t]; return { t: t, L: L, n: L.length, ix: prom(L, function (V) { return V.idx; }), re: prom(L, rep), le: prom(L, function (V) { return V.pts.le; }) }; });
      var V5 = T.filter(function (x) { return x.n >= 5; }).sort(function (a, b) { return b.ix - a.ix; }), chicos = T.length - V5.length;
      var sel = state.idxToro && G[state.idxToro] ? state.idxToro : null;
      if (sel) {
        var X = T.filter(function (x) { return x.t === sel; })[0], H = G[sel].slice().sort(function (a, b) { return b.raw - a.raw; });
        return '<button class="btn" data-a="ixtoros" style="margin:0 0 8px">‹ Todos los toros</button><p class="cap" style="margin:0 0 6px"><b>' + esc(sel) + '</b> · ' + X.n + (X.n === 1 ? ' hija' : ' hijas') + ' con índice · promedio ' + Math.round(X.ix) + '</p>' +
          H.map(function (V) { return rowHTML(V.a, { right: idxNum(V), sub: V.puesto + 'º · ' + idxMini(V, r) }); }).join('');
      }
      var sg = function (v) { if (v == null) return '<span class="itc">–</span>'; var k = Math.round(v); return '<span class="itc ' + (k >= 1 ? 'up' : k <= -1 ? 'dn' : '') + '">' + (k > 0 ? '+' : k < 0 ? '−' : '') + Math.abs(k) + '</span>'; };
      var out = !V5.length ? '<p class="cap">Ningún toro tiene todavía 5 hijas o más con índice en este tambo.</p>'
        : '<div class="itor"><div class="ith"><span>Toro · hijas</span><span class="itc">Reprod.</span><span class="itc">Leche</span><span class="itc ix">Índice</span></div>' +
          V5.map(function (x) { var k = Math.round(x.ix); return '<button class="itr" data-a="ixtoro" data-tor="' + esc(x.t) + '"><span class="itn"><b>' + esc(x.t) + '</b> <small>· ' + x.n + '</small></span>' + sg(x.re) + sg(x.le) + '<span class="itc ix ' + (k >= 101 ? 'up' : k <= 99 ? 'dn' : '') + '">' + k + '</span></button>'; }).join('') + '</div>';
      // madres e hijas: hijas de madres del 10% mejor contra el resto, y la correlación entre los dos índices
      var P = []; r.vacas.forEach(function (V) { var h = DB.hist[V.a.rp], mk = h && h.ma ? madreDe(h) : null, M = mk != null ? r.por[mk] : null; if (M) P.push([M, V]); });
      var nota = '';
      if (P.length >= 15) {
        var tp = P.filter(function (q) { return q[0].tier === 'top'; }), ot = P.filter(function (q) { return q[0].tier !== 'top'; });
        var mx = prom(P, function (q) { return q[0].idx; }), my = prom(P, function (q) { return q[1].idx; }), sxy = 0, sxx = 0, syy = 0;
        P.forEach(function (q) { var dx = q[0].idx - mx, dy = q[1].idx - my; sxy += dx * dy; sxx += dx * dx; syy += dy * dy; });
        var cor = sxx && syy ? sxy / Math.sqrt(sxx * syy) : null;
        if (tp.length >= 5 && ot.length >= 5) nota += 'Hijas de madres del 10% mejor: promedian ' + Math.round(prom(tp, function (q) { return q[1].idx; })) + ' (' + tp.length + '), contra ' + Math.round(prom(ot, function (q) { return q[1].idx; })) + ' del resto (' + ot.length + '). ';
        if (cor != null) nota += 'Correlación entre el índice de la madre y el de la hija: ' + nf(cor, 2) + ' en ' + P.length + ' pares (' + (Math.abs(cor) < 0.1 ? 'casi nula' : Math.abs(cor) < 0.3 ? 'baja' : Math.abs(cor) < 0.5 ? 'moderada' : 'alta') + ').';
      }
      return out + (nota ? '<p class="cap" style="margin-top:10px">' + nota + '</p>' : '') +
        '<p class="cap">Promedio del índice de las hijas de cada toro, con 5 hijas o más' + (chicos ? ' (' + chicos + (chicos === 1 ? ' toro con menos queda afuera' : ' toros con menos quedan afuera') + ')' : '') + '. Reproducción y leche: puntos promedio que suman o restan sus hijas. Con menos de 10 hijas la diferencia puede ser azar' + (sinP ? '; ' + sinP + ' vacas sin padre anotado' : '') + '.</p>';
    }
    function idxCardHTML() {
      var r = IDX(); if (!r) return '';
      var ver = state.idxVer || 'top';
      var L = ver === 'top' ? r.vacas.slice(0, r.k10) : ver === 'peor' ? r.vacas.slice(-r.k10).reverse() : r.vacas;
      var lim = ver === 'todas' ? (state.idxN || 40) : L.length;
      var vet = esVet() && !esOperario(); if (ver === 'toro' && !vet) ver = 'top';
      var chips = '<div class="filters" role="group" aria-label="Ranking">' + [['top', 'Mejores 10%'], ['peor', 'Peores 10%'], ['todas', 'Todas (' + r.n + ')']].concat(vet ? [['toro', 'Por toro ' + VTAG]] : []).map(function (v) {
        return '<button class="fchip" data-iv="' + v[0] + '" aria-pressed="' + (ver === v[0]) + '">' + v[1] + '</button>';
      }).join('') + '</div>';
      return '<section class="card"><h2>Índice del tambo</h2>' +
        '<p class="cap" style="margin:0 0 10px">100 = promedio de las ' + r.n + ' vacas de este tambo. Toda la vida de cada vaca: días abiertos (35%), servicios por concepción (20%), pérdidas de gestación (15%) y leche a 305 días (30%, ' + (r.usaSol ? 'comparada en kg de sólidos' : r.hayAn ? 'comparada en litros: los análisis de sólidos no son regulares' : 'en litros, sin análisis de sólidos') + ').</p>' + chips +
        (ver === 'toro' ? idxTorosHTML(r) : L.slice(0, lim).map(function (V) { return rowHTML(V.a, { right: idxNum(V), sub: (ver === 'todas' ? V.puesto + 'º · ' : '') + idxMini(V, r) }); }).join('')) +
        (L.length > lim ? '<button class="btn more" data-a="idxmas">Mostrar más (' + (L.length - lim) + ' restantes)</button>' : '') +
        '</section>';
    }
    function idxFichaHTML(a) {
      if (esOperario()) return '';
      var r = IDX(); if (!r || !(a.cat === 'vaca' || a.cat === 'seca' || !a.cat)) return '';
      var V = r.por[a.rp];
      if (!V) return '<section class="card"><h2>Índice del tambo</h2><p class="cap" style="margin:0">Sin índice todavía: le falta cerrar al menos una lactancia con datos de reproducción y de leche.</p></section>';
      var comp = [
        ['da', 'Días abiertos', nf1(V.m.da) + ' d', nf(r.prom.da)],
        ['spc', 'Servicios por concepción' + (V.spcVaq ? ' <small>(de vaquillona: ' + V.spcVaq + ')</small>' : ''), nf(V.m.spc, 1), nf(r.prom.spc, 1)],
        ['pc', 'Parto a primer celo', nf1(V.m.pc) + ' d', nf(r.prom.pc)],
        ['pe', 'Pérdidas de gestación', V.perd ? V.perd + ' de ' + V.gestConf + ' preñeces' : '0 de ' + V.gestConf, nf(r.prom.pe * 100, 1) + '%'],
        ['le', 'Leche 305 días', lecheTxt(V, r) || '–', nf(r.prom.lit) + ' L' + (r.prom.sol != null && r.hayAn ? ' · ' + nf(r.prom.sol) + ' kg' : '')]
      ].filter(function (c) { return V.pts[c[0]] != null; });
      var bar = comp.map(function (c) {
        var p = V.pts[c[0]], w = Math.min(50, Math.abs(p) * 5);
        return '<div class="ixc"><div class="ixl"><span>' + c[1] + ': <b>' + c[2] + '</b> <small>(tambo ' + c[3] + ')</small></span><b class="' + (p >= 0 ? 'up' : 'dn') + '">' + (p >= 0 ? '+' : '−') + nf(Math.abs(p), 1) + '</b></div>' +
          '<div class="ixt"><i class="' + (p >= 0 ? 'up' : 'dn') + '" style="' + (p >= 0 ? 'left:50%' : 'right:50%') + ';width:' + w.toFixed(1) + '%"></i></div></div>';
      }).join('');
      // parto a primer celo o servicio: solo como dato, no suma ni resta puntos
      if (V.m.pc != null) bar += '<div class="ixc"><div class="ixl"><span>Parto a primer celo o servicio: <b>' + nf1(V.m.pc) + ' d</b> <small>(tambo ' + nf(r.prom.pc) + ')</small></span><small class="ixinf" style="white-space:nowrap">sin puntos</small></div></div>';
      return '<section class="card"><div class="ixhead"><h2>Índice del tambo</h2>' + idxNum(V) + '</div>' +
        '<p class="cap" style="margin:-4px 0 8px">Puesto ' + V.puesto + ' de ' + r.n + (V.mejorQue != null ? ' · mejor que el ' + Math.min(99, V.mejorQue) + '% de las vacas del tambo' : '') + ' · ' + V.nLac + (V.nLac === 1 ? ' lactancia evaluada' : ' lactancias evaluadas') + (V.conf < 1 ? ' (cuenta ' + Math.round(V.conf * 100) + '% hasta tener 3)' : '') + '</p>' + bar +
        '<p class="cap">' + (r.usaSol ? 'La leche se compara en kg de sólidos.' : 'La leche se compara en litros' + (r.hayAn ? ' (en este tambo los análisis de sólidos no son regulares).' : '.')) +
        (V.nAn != null && r.hayAn ? ' Última lactancia: ' + V.nAn + (V.nAn === 1 ? ' control' : ' controles') + ' con sólidos' + (V.solEst ? '; con menos de ' + r.minAn + ' los sólidos se estiman con el % promedio del tambo' : '') + '.' : '') +
        ' Puntos que suma o resta cada dato; la línea del medio es el promedio del tambo.</p></section>';
    }
    function idxBadge(a) {
      if (esOperario()) return '';
      var V = idxDe(a); if (!V) return '';
      var cls = V.tier === 'top' ? '' : V.tier === 'peor' ? ' peor' : ' neutro';
      return '<span class="medalla' + cls + '" title="Índice del tambo: ' + V.idx + '">' + (V.tier === 'top' ? MEDALLA : '') + '<span class="ixb">' + V.idx + '</span>' +
        (V.tier === 'top' ? '<b>Top 10%</b>' : V.tier === 'peor' ? '<b>10% inferior</b>' : '<b class="lbl">Índice</b>') + '</span>';
    }
    function codeName(c) { var k = DB.codes && DB.codes[String(c)]; return k ? k[1] : 'Código ' + c; }
    // diagnósticos del tacto que piden atención (sucia, anestro, quiste, metritis…): van resaltados en el historial
    function tacAlerta(n) { return /suci|anestr|quist|metrit|endometr|piometr|retenc|involuc|urovag|prolap/i.test(n || ''); }
    function tacClass(c) { return c === 1 ? 'prenada' : (c === 7 || c === 105 || c === 72) ? 'vacia' : ''; }
    function criaTxt(r) {
      var m = { M: 'Macho', H: 'Hembra', A: 'Aborto', '?': 'Sin dato' };
      return String(r || '').split('/').filter(Boolean).map(function (x) { return m[x] || x; }).join(' y ');
    }
    function lactaciones(h) {
      // segmentos: [desde, hasta) por parto; índice 0 = antes del 1er parto
      var pa = h.pa, segs = [];
      var bounds = ['0000-00-00'].concat(pa.map(function (p) { return p[0]; })).concat(['9999-99-99']);
      for (var i = 0; i < bounds.length - 1; i++) {
        var from = bounds[i], to = bounds[i + 1], parto = i > 0 ? pa[i - 1] : null, next = pa[i] || null;
        var items = [];
        h.ev.forEach(function (e) { if (e[0] >= from && e[0] < to && !(parto && e[0] === from && e[1] === 'C')) items.push({ f: e[0], t: e[1], toro: e[2], ins: e[3] }); });
        h.ta.forEach(function (t) { if (t[0] >= from && t[0] < to) items.push({ f: t[0], t: 'T', c: t[1], dr: t[2] || null }); });
        items.sort(function (a, b) { return a.f < b.f ? -1 : a.f > b.f ? 1 : (b.t === 'T') - (a.t === 'T'); });
        var conc = next ? next[4] : null, nServ = 0, nServTot = 0;
        items.forEach(function (it) { if (it.t === 'S') { nServTot++; if (!conc || it.f <= conc) nServ++; if (conc && it.f === conc) it.ok = true; } });
        segs.push({ parto: parto, next: next, items: items, conc: conc, nServ: conc ? nServ : null, nServTot: nServTot, from: from });
      }
      if (!segs[0].items.length) segs.shift();
      return segs;
    }
    function resumenHist(h) {
      var segs = lactaciones(h), spc = [], iep = [], pcon = [];
      segs.forEach(function (s) {
        if (s.parto && s.next && s.conc) {
          if (s.nServ) spc.push(s.nServ);
          iep.push(A.diffDays(s.next[0], s.parto[0]));
          pcon.push(A.diffDays(s.conc, s.parto[0]));
        }
      });
      var avg = function (l) { return l.length ? l.reduce(function (a, b) { return a + b; }, 0) / l.length : null; };
      return { segs: segs, spc: avg(spc), iep: avg(iep), pcon: avg(pcon), n: iep.length };
    }
    // hijas de cada vaca (por la madre anotada en cualquier programa), para nombrar la cría hembra en el parto
    var CRIAS = { k: null, m: null };
    function criasDe(rp) {
      var k = (DB.guardada || 0) + '|' + DB.animales.length + '|' + (DB.bajas || []).length;
      if (CRIAS.k !== k) {
        var M = {};
        DB.animales.forEach(function (x) { var hh = DB.hist[x.rp]; if (hh && hh.ma && hh.fn) (M[hh.ma] = M[hh.ma] || []).push({ rp: x.rp, ir: x.rp, fn: hh.fn }); });
        (DB.bajas || []).forEach(function (b) { var hh = DB.hist[b.key]; if (hh && hh.ma && hh.fn) (M[hh.ma] = M[hh.ma] || []).push({ rp: b.rp, ir: b.key, fn: hh.fn }); });
        CRIAS = { k: k, m: M };
      }
      return CRIAS.m[rp] || [];
    }
    /* ----- Sanidad (nov 2026): eventos sanitarios de la vaca (mastitis, secado con tratamiento, patas, otros) e informe de mastitis ----- */
    function sanPartoAntes(h, f) { var r = null; (h.pa || []).forEach(function (p) { if (p[0] <= f) r = p; }); return r; }
    function sanNombre(e) { return e[1] === 'S' ? 'Secado' : e[2] || (e[1] === 'M' ? 'Mastitis' : e[1] === 'P' ? 'Patas' : 'Evento sanitario'); }
    function sanidadHTML(h) {
      var S = (h && h.sa) || []; if (!S.length) return '';
      var lp = sanPartoAntes(h, '9999'), nL = 0, nT = 0;
      S.forEach(function (e) { if (e[1] === 'M') { nT++; if (lp && e[0] >= lp[0]) nL++; } });
      var filas = S.slice().reverse().map(function (e) {
        var p = sanPartoAntes(h, e[0]), der = e[1] === 'S' ? (p && p[1] ? 'Lact. ' + p[1] : '') : (p ? A.diffDays(e[0], p[0]) + ' dpp' : '');
        return '<li><span class="f">' + A.fmt(e[0]) + '</span><span><span class="' + (e[1] === 'M' ? 'ma' : e[1] === 'S' ? 'se' : 'ot') + '">' + esc(sanNombre(e)) + '</span>' + (e[3] ? '<small>' + esc(String(e[3]).replace(/\s*\+\s*/g, ' + ')) + '</small>' : '') + '</span><span class="d">' + der + '</span></li>';
      }).join('');
      return '<section class="card"><h2>Sanidad</h2><ul class="sanl">' + filas + '</ul>' +
        (nT ? '<p class="cap" style="margin-top:8px">' + (lp ? nL + (nL === 1 ? ' mastitis' : ' mastitis') + ' en esta lactancia · ' : '') + nT + ' en toda la vida</p>' : '') + '</section>';
    }
    // informe de mastitis (nov 2026, opción B con criterios de Michigan State / Ruegg): caso a nivel de vaca (otro registro de la
    // misma vaca dentro de 14 días es el mismo caso); casos cada 100 vacas en ordeñe por año (meta < 24); repetidos en la lactancia
    // (meta < 20 %); más de un cuarto (meta < 20 %); barras por días en leche o por mes
    var MAST_META = 24, MAST_ALERTA = 35, MAST_META_PCT = 20;
    function mastitisHTML() {
      if (!DB.hist) return '';
      var ref = DB.fecha || today(), desde = A.addDays(ref, -365), casos = [], vacasDias = 0, hayCuarto = false, expuestas = {};
      var cuarto = function (t) { return /\b[ap]\.?\s?[id]\b\.?/i.test(t || ''); };
      infLista().forEach(function (x, ix) {
        var h = x.h, pa = h.pa || [], fb = x.a.bFecha || null;
        // días en ordeñe dentro de los 12 meses: de cada parto al secado (o al parto siguiente, la baja o hoy)
        pa.forEach(function (p, i) {
          var fin = p[5] || (pa[i + 1] ? pa[i + 1][0] : (fb || ref)), a0 = p[0] > desde ? p[0] : desde, b0 = fin < ref ? fin : ref;
          if (b0 > a0 && enSel(unidadEn(x, a0))) { vacasDias += A.diffDays(b0, a0); expuestas[ix] = 1; }
        });
        var ult = null, cur = null;
        (h.sa || []).forEach(function (e) {
          if (e[1] !== 'M') return;
          if (ult && A.diffDays(e[0], ult) <= 14 && cur) { if (e[2]) cur.q[e[2]] = 1; ult = e[0]; return; }
          var p = sanPartoAntes(h, e[0]);
          cur = { v: ix, f: e[0], q: {}, dpp: p ? A.diffDays(e[0], p[0]) : null, nro: p ? p[1] : null, lac: p ? p[0] : '' };
          if (e[2]) cur.q[e[2]] = 1; if (cuarto(e[2])) hayCuarto = true;
          ult = e[0]; casos.push(cur);
          cur.u = enSel(unidadEn(x, e[0]));
        });
      });
      var visto = {};
      casos.sort(function (a, b) { return a.f < b.f ? -1 : a.f > b.f ? 1 : 0; }).forEach(function (c) { var k = c.v + '|' + c.lac; c.rep = !!visto[k]; visto[k] = 1; });
      casos = casos.filter(function (c) { return c.u && c.f > desde && c.f <= ref; });
      if (!casos.length) return '';
      var vacas = {}; casos.forEach(function (c) { vacas[c.v] = 1; }); var nV = Object.keys(vacas).length;
      var vo = vacasDias / 365, inc = vo >= 10 ? casos.length / vo * 100 : null;
      var rep = casos.filter(function (c) { return c.rep; }).length, multi = casos.filter(function (c) { return Object.keys(c.q).filter(cuarto).length > 1; }).length;
      // para la población: los números principales, sin armar la tarjeta
      if (POBX) { var nE = Object.keys(expuestas).length; POBX.mast = { inc: inc, pv: nE >= 30 ? nV / nE * 100 : null, rep: casos.length >= 10 ? rep / casos.length * 100 : null, n: casos.length }; return ''; }
      var conD = casos.filter(function (c) { return c.dpp != null; }), p30 = conD.filter(function (c) { return c.dpp <= 30; }).length;
      var conN = casos.filter(function (c) { return c.nro; }), pri = conN.filter(function (c) { return c.nro === 1; }).length;
      // incidencia: verde hasta la meta de Michigan (24), ámbar hasta la alerta de AHDB (35), rojo arriba; los % solo tienen la meta de Michigan
      var cls = function (v, meta) { return v == null ? '' : v < meta ? ' ok' : ' mal'; };
      var clsInc = function (v) { return v == null ? '' : v < MAST_META ? ' ok' : v < MAST_ALERTA ? ' cerca' : ' mal'; };
      var tile = function (t, v, sub, c) { return '<div class="mk"><span>' + t + '</span><b class="' + (c || '') + '">' + v + '</b>' + (sub ? ' <small>' + sub + '</small>' : '') + '</div>'; };
      var pRep = rep / casos.length * 100, pMul = multi / casos.length * 100;
      var big = inc != null ? '<div class="mbig"><b class="' + clsInc(inc) + '">' + nf(inc) + '</b><span>casos cada 100 vacas en ordeñe por año</span></div>' +
        '<div class="mmeter"><i style="width:' + (MAST_META / 50 * 100) + '%"></i><em style="left:' + (MAST_META / 50 * 100) + '%;width:' + ((MAST_ALERTA - MAST_META) / 50 * 100) + '%"></em><u style="left:' + Math.min(99, inc / 50 * 100) + '%"></u></div>' +
        '<div class="mml"><span>0</span><span style="left:' + (MAST_META / 50 * 100) + '%">' + MAST_META + ' meta</span><span style="left:' + (MAST_ALERTA / 50 * 100) + '%">' + MAST_ALERTA + ' alerta</span><span>50</span></div>' : '';
      // dos formas de contar (nov 2026): por casos (Michigan / AHDB, con metas) o por vacas tratadas (sin meta en la bibliografía)
      var cont = state.mastCont === 'vacas' ? 'vacas' : 'casos', vista = state.mastVista || 'del', barras;
      var cuenta = function (L) { if (cont === 'casos') return L.length; var o = {}; L.forEach(function (c) { o[c.v] = 1; }); return Object.keys(o).length; };
      if (vista === 'del') {
        barras = [['0–30', 0, 30], ['31–60', 31, 60], ['61–100', 61, 100], ['101–200', 101, 200], ['201–300', 201, 300], ['+300', 301, 1e9]].map(function (b) { return { l: b[0], n: cuenta(conD.filter(function (c) { return c.dpp >= b[1] && c.dpp <= b[2]; })) }; });
      } else {
        var MS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic'], y = +ref.slice(0, 4), m = +ref.slice(5, 7); barras = [];
        for (var k = 0; k < 12; k++) { barras.unshift({ k: y + '-' + (m < 10 ? '0' : '') + m, l: MS[m - 1], n: 0 }); if (--m < 1) { m = 12; y--; } }
        barras.forEach(function (o) { o.n = cuenta(casos.filter(function (c) { return c.f.slice(0, 7) === o.k; })); });
      }
      var mx = Math.max.apply(null, barras.map(function (o) { return o.n; })) || 1, cuerpo, nota;
      if (cont === 'casos') {
        cuerpo = big + '<div class="mks">' +
          tile('Repetidos', nf(pRep) + '%', 'meta &lt;' + MAST_META_PCT + '%', cls(pRep, MAST_META_PCT)) +
          tile('Más de un cuarto', hayCuarto ? nf(pMul) + '%' : '–', hayCuarto ? 'meta &lt;' + MAST_META_PCT + '%' : 'sin cuarto anotado', hayCuarto ? cls(pMul, MAST_META_PCT) : '') +
          tile('Primeros 30 días', conD.length ? nf(p30 / conD.length * 100) + '%' : '–', 'de los casos') +
          tile('Primíparas', conN.length ? nf(pri / conN.length * 100) + '%' : '–', 'de los casos') + '</div>';
        nota = 'Un caso es mastitis en uno o más cuartos de la vaca; otro registro dentro de 14 días es el mismo caso (Michigan State University, Ruegg). Casos cada 100 vacas en ordeñe por año: verde por debajo de la meta de Michigan (24); ámbar de 24 a 35, el nivel en que la guía inglesa AHDB pide actuar; rojo 35 o más. Repetidos y más de un cuarto: meta de Michigan, menos de 20 %. Un mes sin casos puede ser un mes sin registro.';
      } else {
        // por vaca: cada vaca cuenta una vez en el año (y una vez en cada tramo de días en leche o mes en que tuvo un caso)
        var porV = {}; casos.forEach(function (c) { (porV[c.v] = porV[c.v] || []).push(c); });
        var VV = Object.keys(porV).map(function (k) { return porV[k]; });
        var nExp = Object.keys(expuestas).length, incV = nExp >= 10 ? nV / nExp * 100 : null, v2 = VV.filter(function (L) { return L.length >= 2; }).length;
        var vD = VV.filter(function (L) { return L.some(function (c) { return c.dpp != null; }); }), v30 = vD.filter(function (L) { return L.some(function (c) { return c.dpp != null && c.dpp <= 30; }); }).length;
        var vN = VV.filter(function (L) { return L[0].nro; }), vPri = vN.filter(function (L) { return L[0].nro === 1; }).length;
        cuerpo = (incV != null ? '<div class="mbig"><b>' + nf(incV) + '%</b><span>de las vacas que estuvieron en ordeñe tuvo mastitis</span></div><p class="msub" style="margin:-2px 0 10px">' + nf(nV) + ' de ' + nf(nExp) + ' vacas que pasaron por el ordeñe en los últimos 12 meses</p>' : '') +
          '<div class="mks">' +
          tile('Casos por vaca', (casos.length / nV).toLocaleString('es-UY', { minimumFractionDigits: 1, maximumFractionDigits: 1 }), nf(casos.length) + ' casos ÷ ' + nf(nV) + ' vacas') +
          tile('Con 2 casos o más', nf(v2 / nV * 100) + '%', 'de las vacas') +
          tile('Primeros 30 días', vD.length ? nf(v30 / vD.length * 100) + '%' : '–', 'de las vacas') +
          tile('Primíparas', vN.length ? nf(vPri / vN.length * 100) + '%' : '–', 'de las vacas') + '</div>';
        nota = 'Cada vaca cuenta una sola vez aunque haya tenido varios casos en el año; en las barras, una vez en cada tramo de días en leche o mes en que tuvo un caso. % de vacas con mastitis: vacas con al menos un caso ÷ todas las vacas que estuvieron en ordeñe en algún momento de los 12 meses (las que tuvieron chance de enfermar, aunque después se secaran, se vendieran o murieran) × 100. La bibliografía da metas por casos, no por vacas: esta vista no tiene semáforo y sirve para comparar el tambo consigo mismo. Un caso: registros de la misma vaca dentro de 14 días son el mismo caso.';
      }
      return '<section class="card"><h2>Mastitis</h2><p class="msub" style="margin:-4px 0 10px">' + nf(casos.length) + (casos.length === 1 ? ' caso' : ' casos') + ' en ' + nf(nV) + (nV === 1 ? ' vaca' : ' vacas') + ' · últimos 12 meses</p>' +
        '<div class="mtg mtg2"><button data-a="mastc" data-mc="casos"' + (cont === 'casos' ? ' class="on"' : '') + '>Casos</button><button data-a="mastc" data-mc="vacas"' + (cont === 'vacas' ? ' class="on"' : '') + '>Vacas tratadas</button></div>' +
        cuerpo +
        '<div class="mtg"><button data-a="mastv" data-mv="del"' + (vista === 'del' ? ' class="on"' : '') + '>Por días en leche</button><button data-a="mastv" data-mv="mes"' + (vista === 'mes' ? ' class="on"' : '') + '>Por mes</button></div>' +
        '<p class="mabt">' + (cont === 'casos' ? 'Casos' : 'Vacas tratadas') + (vista === 'del' ? ' por días en leche' : ' por mes') + '</p>' +
        '<div class="mab">' + barras.map(function (o) { return '<div><i style="height:' + Math.round(o.n / mx * 100) + '%"></i><b>' + (o.n || '') + '</b></div>'; }).join('') + '</div>' +
        '<div class="mabl">' + barras.map(function (o) { return '<span>' + o.l + '</span>'; }).join('') + '</div>' +
        '<p class="cap">' + nota + '</p>' +
        '<button class="btn mxls xbtn" data-a="mastxls">' + xlsIco(24) + 'Listado por lactancia (Excel)</button></section>';
    }
    function histHTML(a, h) {
      var t = today(), R = resumenHist(h), segs = R.segs.slice().reverse();
      var dec = function (x, d) { return x == null ? '–' : x.toLocaleString('es-UY', { maximumFractionDigits: d, minimumFractionDigits: d }); };
      var sum = R.n ? '<div class="histsum">' +
        '<div><b>' + dec(R.spc, 1) + '</b><span>Servicios por preñez</span></div>' +
        '<div><b>' + dec(R.pcon, 0) + '</b><span>Días parto a concepción</span></div>' +
        '<div><b>' + dec(R.iep, 0) + '</b><span>Intervalo entre partos</span></div></div>' +
        '<p class="cap" style="margin:-4px 0 8px">Promedio de ' + R.n + (R.n === 1 ? ' lactancia cerrada.' : ' lactancias cerradas.') + '</p>' : '';
      var body = segs.map(function (s, i) {
        var title, sub = [];
        if (s.parto) {
          title = 'Lactancia ' + s.parto[1];
          sub.push('Parto ' + A.fmt(s.parto[0]));
        } else {
          // eventos anteriores al primer parto que trae el respaldo: si ese parto no es el 1.º, no es la vaquillona sino la lactancia anterior,
          // cuyo parto el programa no mandó (DHM y otros guardan solo los últimos partos)
          var p1 = R.segs.filter(function (z) { return z.parto; })[0], n1 = p1 ? +p1.parto[1] : 0;
          if (n1 > 1) { title = 'Lactancia ' + (n1 - 1); sub.push('parto sin dato'); } else title = 'Vaquillona';
        }
        if (s.conc) sub.push(s.nServ + ' serv. a preñez');
        else if (s.nServTot) sub.push(s.nServTot + ' serv.');
        var li = [];
        if (s.parto) {
          var pt = s.parto, cria = criaTxt(pt[2]);
          // cría hembra registrada (nacida dentro de los 7 días del parto): su caravana, con link a su ficha
          var hij = criasDe(a.rp).filter(function (c) { return Math.abs(A.diffDays(c.fn, pt[0])) <= 7; });
          var hTxt = hij.map(function (c) { return 'Hembra ' + (byRp(c.ir) ? '<button class="lnk" data-rp="' + esc(c.ir) + '">' + esc(c.rp) + '</button>' : esc(c.rp)); }).join(' y ');
          if (hij.length) { var mac = String(pt[2] || '').split('/').filter(function (x) { return x === 'M'; }).length; cria = hTxt + (mac ? ' y ' + (mac === 1 ? 'Macho' : mac + ' machos') : ''); }
          else cria = cria ? esc(cria) : '';
          li.push('<li class="parto"><span class="f">' + A.fmt(pt[0]) + '</span><span><b>Parto ' + pt[1] + '</b>' + (cria ? ' · ' + cria : '') + (pt[3] ? ' · ' + esc(pt[3]) : '') + '</span><span class="d"></span></li>');
        }
        s.items.forEach(function (it) {
          var dpp = s.parto ? A.diffDays(it.f, s.parto[0]) : null, cls, txt;
          if (it.t === 'T') { var tc = tacClass(it.c), nm = codeName(it.c), alr = !tc && tacAlerta(nm); cls = 'tac ' + (tc || (alr ? 'alerta' : '')); txt = 'Tacto: <b' + (alr ? ' class="alr"' : '') + '>' + esc(nm) + '</b>' + (it.dr ? '<span class="trat">' + esc(it.dr) + '</span>' : ''); }
          else if (it.t === 'S') { cls = 'serv' + (it.ok ? ' ok' : ''); txt = '<b>Servicio</b>' + (it.toro ? ' · ' + esc(it.toro) : '') + (it.ins ? ' <small class="insem">' + esc(it.ins) + '</small>' : '') + (it.ok ? '<span class="x">preñó</span>' : ''); }
          else { cls = 'celo'; txt = 'Celo'; }
          li.push('<li class="' + cls + '"><span class="f">' + A.fmt(it.f) + '</span><span>' + txt + '</span><span class="d">' + (dpp != null ? dpp + ' dpp' : '') + '</span></li>');
        });
        if (s.parto && s.parto[5]) li.push('<li><span class="f">' + A.fmt(s.parto[5]) + '</span><span>' + (a.bTipo && a.bFecha && s.parto[5] >= a.bFecha ? 'Fin de lactancia (' + (a.bTipo === 'muerte' ? 'muerte' : a.bTipo === 'venta' ? 'venta' : 'baja') + ')' : 'Secado') + '</span><span class="d">' + A.diffDays(s.parto[5], s.parto[0]) + ' días</span></li>');
        if (!s.items.length && !s.parto) return '';
        return '<details class="lac"' + (i === 0 ? ' open' : '') + '><summary><span class="l"><b>' + title + '</b></span><small>' + sub.join(' · ') + '</small></summary><ul class="tl">' + li.join('') + '</ul></details>';
      }).join('');
      return '<section class="card"><h2>Historial reproductivo</h2>' + sum + body + '</section>';
    }
    function ctrlChart(ct) {
      var pts = ct.filter(function (c) { return c[1] != null; });
      if (pts.length < 2) return '';
      var W = 300, H = 140, L = 26, Rr = 40, T = 20, B = 22, n = pts.length;
      var maxL = Math.max.apply(null, pts.map(function (c) { return c[1]; })) * 1.1;
      var csv = pts.map(function (c) { return c[4]; }).filter(function (v) { return v != null; });
      var maxC = Math.max(400, csv.length ? Math.max.apply(null, csv) * 1.1 : 0);
      var bw0 = Math.max(4, Math.min(18, (W - L - Rr) / n * 0.6));
      var X = function (i) { return L + bw0 / 2 + 4 + (n === 1 ? 0 : i * (W - L - Rr - bw0 - 8) / (n - 1)); };
      var Y = function (v) { return T + (1 - v / maxL) * (H - T - B); };
      var YC = function (v) { return T + (1 - v / maxC) * (H - T - B); };
      var bw = bw0, s = '';
      s += '<line x1="' + L + '" x2="' + (W - Rr) + '" y1="' + YC(200).toFixed(1) + '" y2="' + YC(200).toFixed(1) + '" stroke="var(--vacia)" stroke-dasharray="3 3" stroke-width="1" opacity=".6"/>';
      s += '<text class="lbl" x="' + (W - Rr + 3) + '" y="' + (YC(200) + 3).toFixed(1) + '">200</text>';
      pts.forEach(function (c, i) {
        var x = X(i), y = Y(c[1]);
        s += '<rect class="bar' + (i === n - 1 ? ' last' : '') + '" x="' + (x - bw / 2).toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + (H - B - y).toFixed(1) + '" rx="2"><title>' + A.fmt(c[0]) + ': ' + c[1] + ' lts</title></rect>';
        // litros arriba de cada barra (con muchos controles, la letra se achica para que no se pisen)
        s += '<text class="val" x="' + x.toFixed(1) + '" y="' + (y - 4).toFixed(1) + '" text-anchor="middle"' + (n > 8 ? ' style="font-size:' + (n > 10 ? 8.5 : 9.5) + 'px"' : '') + '>' + nf(c[1], c[1] >= 100 ? 0 : 1) + '</text>';
        if (i === 0 || i === n - 1 || n <= 8) s += '<text class="lbl" x="' + x.toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle">' + c[0].slice(8, 10) + '/' + c[0].slice(5, 7) + '</text>';
      });
      var cp = pts.map(function (c, i) { return c[4] != null ? [X(i), YC(Math.min(c[4], maxC))] : null; }).filter(Boolean);
      if (cp.length > 1) s += '<polyline class="cs" points="' + cp.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ') + '"/>';
      cp.forEach(function (p) { s += '<circle class="csd" cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="2.6"/>'; });
      return '<svg class="bars" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Litros y células somáticas por control">' + s + '</svg>' +
        '<div class="clegend"><span><i style="background:var(--bar)"></i>Litros/día</span><span><i style="background:var(--vacia)"></i>CS (miles) · punteada = 200</span></div>';
    }
    function prodHistHTML(a, h) {
      var lastP = h.pa.length ? h.pa[h.pa.length - 1][0] : '0000';
      var cur = h.ct.filter(function (c) { return c[0] >= lastP; });
      var antP = h.pa.length > 1 ? h.pa[h.pa.length - 2][0] : '0000';
      var prev = h.ct.filter(function (c) { return c[0] < lastP && c[0] >= antP; });
      var d1 = function (v) { return v == null ? '–' : Number(v).toLocaleString('es-UY', { minimumFractionDigits: 1, maximumFractionDigits: 2 }); };
      var rows = function (l) {
        return l.slice().reverse().map(function (c) {
          return '<tr><td>' + A.fmt(c[0]) + '</td><td>' + d1(c[1]) + '</td><td>' + d1(c[2]) + '</td><td>' + d1(c[3]) + '</td><td' + (c[4] != null && c[4] >= 200 ? ' class="hi"' : '') + '>' + (c[4] == null ? '–' : nf(c[4])) + '</td></tr>';
        }).join('');
      };
      var head = '<thead><tr><th>Control</th><th>Lts</th><th>% G</th><th>% P</th><th>CS (miles)</th></tr></thead>';
      var out = '';
      if (cur.length) out += ctrlChart(cur) + '<div class="scroll"><table class="htbl">' + head + '<tbody>' + rows(cur) + '</tbody></table></div>';
      if (prev.length) out += '<details class="lac"><summary><span class="l"><b>Lactancia anterior</b></span><small>' + prev.length + ' controles</small></summary><div class="scroll"><table class="htbl">' + head + '<tbody>' + rows(prev) + '</tbody></table></div></details>';
      return out;
    }
    // condición corporal de la vaca: evolución (con los partos marcados) y los últimos registros
    function ccHTML(h) {
      var L = h.ech && h.ech.length ? h.ech : (h.ec ? [h.ec] : []);
      if (!L.length) return '';
      var cc = function (v) { return Number(v).toLocaleString('es-UY', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
      var del = function (f) { var p = null; h.pa.forEach(function (q) { if (q[0] <= f) p = q[0]; }); return p ? A.diffDays(f, p) : null; };
      var g = '';
      if (L.length > 1) {
        var W = 300, H = 130, ml = 26, mr = 10, mt = 18, mb = 20, f0 = L[0][0], f1 = L[L.length - 1][0], span = Math.max(1, A.diffDays(f1, f0));
        var lo = Math.min(2, Math.floor(Math.min.apply(null, L.map(function (x) { return x[1]; })) * 2) / 2), hi = Math.max(4, Math.ceil(Math.max.apply(null, L.map(function (x) { return x[1]; })) * 2) / 2);
        var X = function (f) { return ml + A.diffDays(f, f0) / span * (W - ml - mr); }, Y = function (v) { return mt + (1 - (v - lo) / (hi - lo)) * (H - mt - mb); };
        for (var v = lo; v <= hi + 1e-9; v += 0.5) g += '<line class="lgrid" x1="' + ml + '" x2="' + (W - mr) + '" y1="' + Y(v).toFixed(1) + '" y2="' + Y(v).toFixed(1) + '"/><text class="mlbl" x="' + (ml - 4) + '" y="' + (Y(v) + 3).toFixed(1) + '" text-anchor="end">' + (v % 1 ? v.toFixed(1).replace('.', ',') : v) + '</text>';
        h.pa.forEach(function (p) { if (p[0] < f0 || p[0] > f1) return; var x = X(p[0]).toFixed(1); g += '<line x1="' + x + '" x2="' + x + '" y1="' + mt + '" y2="' + (H - mb) + '" stroke="var(--gold)" stroke-dasharray="3 3"/><text class="mlbl" x="' + x + '" y="' + (H - 6) + '" text-anchor="middle">parto</text>'; });
        g += '<polyline fill="none" stroke="var(--navy)" stroke-width="2" stroke-linejoin="round" points="' + L.map(function (x) { return X(x[0]).toFixed(1) + ',' + Y(x[1]).toFixed(1); }).join(' ') + '"/>';
        L.forEach(function (x, i) { g += '<circle cx="' + X(x[0]).toFixed(1) + '" cy="' + Y(x[1]).toFixed(1) + '" r="3" fill="var(--navy)"/>' + (L.length <= 10 || i === L.length - 1 ? '<text class="val" x="' + X(x[0]).toFixed(1) + '" y="' + (Y(x[1]) - 6).toFixed(1) + '" text-anchor="middle" style="font-size:9.5px">' + cc(x[1]) + '</text>' : ''); });
        g = '<svg class="bars" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Condición corporal en el tiempo">' + g + '</svg>';
      }
      var filas = L.slice(-8).reverse().map(function (x) { var d = del(x[0]); return '<tr><td>' + A.fmt(x[0]) + '</td><td><b>' + cc(x[1]) + '</b></td><td>' + (d != null ? d : '–') + '</td></tr>'; }).join('');
      return '<section class="card"><h2>Condición corporal</h2>' + g + '<div class="scroll"><table class="htbl"><thead><tr><th>Fecha</th><th>Condición</th><th>Días en leche</th></tr></thead><tbody>' + filas + '</tbody></table></div></section>';
    }
    function lactHTML(h) {
      if (!h.la.length) return '';
      var d2 = function (v) { return v == null ? '–' : Number(v).toLocaleString('es-UY', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
      var maxN = h.la[h.la.length - 1][0], rq = rinde().M.get(h);
      var rows = h.la.slice().reverse().map(function (l) {
        var rd = rq && rq[l[0]];
        return '<tr' + (l[0] === maxN ? ' class="cur"' : '') + '><td>' + l[0] + (l[0] === maxN ? ' (actual)' : '') + (rd ? rindDot(rd, true) : '') + '</td><td>' + nf(l[1]) + '</td><td>' + (l[2] ? nf(l[2]) : '–') + '</td><td>' + d2(l[3]) + '</td><td>' + d2(l[4]) + '</td></tr>';
      }).join('');
      return '<section class="card"><h2>Lactancias</h2><div class="scroll"><table class="htbl"><thead><tr><th>N°</th><th>Litros</th><th>305 días</th><th>% G</th><th>% P</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
        (rq ? RIND_CSS + '<div class="rtip" hidden></div>' + rindLeyenda() : '') +
        (h.vit ? '<p class="cap">Producción vitalicia: <b>' + nf(h.vit) + ' lts</b></p>' : '') + '</section>';
    }

    // ----- rinde de cada lactancia (nov 2026): cada lactancia cerrada contra las lactancias cerradas del tambo con su mismo número
    // (5ª o más juntas; si son pocas, con la 4ª), en kg de sólidos si el respaldo trae grasa y proteína (tambos con varias razas)
    // y si no en litros a 305 días. La lactancia en curso, contra lo que llevan por día las vacas en ordeñe de su número con días en leche parecidos.
    // Rojo: menos del corte (por defecto 75% del promedio); ámbar: hasta 90%; verde: 90% o más.
    var RIND = null, RIND_DEF = 75, RIND_VERDE = 90, RIND_VOTO = 100;
    function rindCorte() { var v = parseInt(getP('rindcorte'), 10); return v >= 60 && v <= 80 ? v : RIND_DEF; }
    function rindOrd(n) { return n + 'ª'; }
    function rinde() {
      var corte = rindCorte();
      if (RIND && RIND.db === DB && RIND.corte === corte) return RIND;
      var L = [], H = DB.hist || {};
      (DB.animales || []).forEach(function (a) { var h = H[a.rp]; if (h && h.la && h.la.length) L.push({ a: a, h: h }); });
      (DB.bajas || []).forEach(function (b) { var h = H[b.key]; if (h && h.la && h.la.length) L.push({ a: b, h: h, baja: true }); });
      var nT = 0, nS = 0; L.forEach(function (x) { x.h.la.forEach(function (l) { nT++; if (l[3] > 0 && l[4] > 0) nS++; }); });
      var sol = nT > 0 && nS / nT >= 0.5;
      var val = function (l, v) { if (!(v > 0)) return null; if (!sol) return v; return l[3] > 0 && l[4] > 0 ? v * (l[3] + l[4]) / 100 : null; };
      var fP = function (h, n) { var f = null; (h.pa || []).forEach(function (p) { if (p[1] === n) f = p[0]; }); return f; };
      // largo de la lactancia: hasta el cierre que trae el programa, o hasta el parto siguiente menos 60 días de seca
      var largo = function (h, n) {
        var pa = h.pa || [], i = -1; pa.forEach(function (p, j) { if (p[1] === n) i = j; }); if (i < 0) return null;
        var p = pa[i]; if (p[5] && p[5] > p[0]) return A.diffDays(p[5], p[0]);
        return pa[i + 1] ? A.diffDays(pa[i + 1][0], p[0]) - 60 : null;
      };
      var med = function (P) { var w = P.map(function (z) { return z.v; }).sort(function (a, b) { return a - b; }), k = Math.floor(w.length / 2); return w.length % 2 ? w[k] : (w[k - 1] + w[k]) / 2; };
      var C = {}, E = {}, gk = function (n) { return Math.min(n, 5); };
      L.forEach(function (x) {
        var maxN = x.h.la[x.h.la.length - 1][0];
        x.h.la.forEach(function (l) {
          var ult = l[0] === maxN;
          if (ult && !x.baja && (x.a.cat === 'vaca' || !x.a.cat) && !l[2]) {
            var d = delDe(x.a), v = val(l, l[1]);
            if (d >= 30 && v) (E[gk(l[0])] = E[gk(l[0])] || []).push({ h: x.h, n: l[0], d: d, v: v / d, tot: v });
            return;
          }
          if (ult && x.baja && !l[2]) return; // salió del tambo con la lactancia sin terminar
          // por día de lactancia: las de 305 días o más, con lo de los primeros 305; las más cortas (240 días o más), por sus días,
          // así una vaca que se secó antes porque volvió a parir rápido no queda baja; menos de 240 días cuenta como 305 (lactancia corta de verdad)
          var bruto = l[2] || l[1], ln = l[2] ? 305 : largo(x.h, l[0]), dias = l[2] ? 305 : ln && ln >= 240 ? ln : 305, v2 = val(l, bruto);
          if (!v2 || bruto < 500) return;
          (C[gk(l[0])] = C[gk(l[0])] || []).push({ h: x.h, n: l[0], v: v2 / dias, f: fP(x.h, l[0]) });
        });
      });
      var junta = function (O) { if (O[5] && O[5].length < 8) { O[4] = (O[4] || []).concat(O[5]); delete O[5]; } };
      junta(C); junta(E);
      var kDe = function (O, n) { var k = gk(n); return O[k] ? k : (k === 5 && O[4] ? 4 : null); };
      var nomG = function (O, k) { return k === 5 ? '5ª o más' : k === 4 && O[4] && O[4].some(function (y) { return y.n >= 5; }) ? '4ª o más' : rindOrd(k); };
      var un = sol ? 'kg de sólidos' : 'litros', fmtV = function (v) { return nf(v) + ' ' + un; };
      var M = new Map(), put = function (h, r) { var q = M.get(h); if (!q) M.set(h, q = {}); q[r.n] = r; };
      var col = function (pc) { return pc < corte ? 'r' : pc < RIND_VERDE ? 'a' : 'g'; };
      Object.keys(C).forEach(function (k) {
        var G = C[k];
        G.forEach(function (y) {
          var P = y.f ? G.filter(function (z) { return z !== y && z.f && Math.abs(A.diffDays(z.f, y.f)) <= 730; }) : [];
          if (P.length < 8) P = G.filter(function (z) { return z !== y; });
          if (P.length < 5) return;
          var m = med(P), pc = Math.round(y.v / m * 100);
          put(y.h, { n: y.n, pc: pc, c: col(pc), tip: 'Lactancia ' + y.n + ': ' + pc + '% de la vaca del medio de las lactancias cerradas de ' + nomG(C, +k) + ' del tambo (' + nf(y.v, sol ? 2 : 1) + ' contra ' + nf(m, sol ? 2 : 1) + ' ' + un + ' por día de lactancia).' });
        });
      });
      Object.keys(E).forEach(function (k) {
        var G = E[k];
        G.forEach(function (y) {
          var P = G.filter(function (z) { return z !== y && Math.abs(z.d - y.d) <= 30; });
          if (P.length < 5) return;
          var m = med(P), pc = Math.round(y.v / m * 100);
          put(y.h, { n: y.n, pc: pc, c: col(pc), curso: true, d: y.d, tip: 'Lactancia ' + y.n + ', en curso (' + y.d + ' días en leche): ' + pc + '% de la vaca del medio de las vacas en ordeñe de ' + nomG(E, +k) + ' lactancia con días en leche parecidos (' + nf(y.v, sol ? 2 : 1) + ' contra ' + nf(m, sol ? 2 : 1) + ' ' + un + ' por día).' + (y.d < RIND_VOTO ? ' Todavía no cuenta para el listado: cuenta desde los ' + RIND_VOTO + ' días en leche.' : '') });
        });
      });
      RIND = { db: DB, corte: corte, sol: sol, M: M };
      return RIND;
    }
    function rindDot(r, tip) {
      return '<span class="rdot ' + r.c + (r.curso ? ' cur' : '') + '"' + (tip ? ' role="button" tabindex="0" data-rtip="' + esc(r.tip) + '" aria-label="' + esc(r.tip) + '"' : ' aria-hidden="true"') + '></span>';
    }
    var RIND_CSS = '<style>.rdot{display:inline-block;width:12px;height:12px;border-radius:50%;vertical-align:-1px;margin-left:7px;box-sizing:border-box;cursor:pointer;-webkit-tap-highlight-color:transparent}' +
      '.rdot.r{background:#D64541}.rdot.a{background:#E8A317}.rdot.g{background:#2E9E5B}.rdot.cur{background:transparent;border:2px dashed}.rdot.cur.r{border-color:#D64541}.rdot.cur.a{border-color:#E8A317}.rdot.cur.g{border-color:#2E9E5B}' +
      '.rdot.sel{box-shadow:0 0 0 4px rgba(214,69,65,.18)}.rtip{background:var(--navy);color:var(--on-navy);border-radius:10px;padding:9px 12px;font-size:13px;line-height:1.45;margin:10px 0 0}' +
      '.rdots{display:inline-flex;gap:5px;align-items:center}.rdots .rdot{margin:0;cursor:default}.rleg{font-size:12px;color:var(--muted);margin:8px 0 0}.rleg .rdot{margin:0 4px 0 10px;cursor:default}.rleg .rdot:first-child{margin-left:0}</style>';
    function rindLeyenda() { return '<p class="rleg"><span class="rdot g"></span>bien<span class="rdot a"></span>justa<span class="rdot r"></span>baja · punteado: en curso</p>'; }
    // vacas del tambo con punto rojo en la mayoría de sus lactancias (contando la que está en curso)
    function rindLista() {
      var R = rinde(), out = [];
      (DB.animales || []).forEach(function (a) {
        if (a.cat && a.cat !== 'vaca' && a.cat !== 'seca') return;
        var h = DB.hist && DB.hist[a.rp], q = h && R.M.get(h); if (!q) return;
        var D = Object.keys(q).map(Number).sort(function (x, y) { return x - y; }).map(function (n) { return q[n]; });
        var V = D.filter(function (r) { return !r.curso || r.d >= RIND_VOTO; }), rojos = V.filter(function (r) { return r.c === 'r'; }).length;
        if (V.length >= 2 && rojos * 2 > V.length) out.push({ a: a, D: D });
      });
      return out.sort(function (x, y) { return numRp(x.a, y.a); });
    }
    // ----- visor de Siempre abajo (opción A): la curva de la vaca en una lactancia contra la de sus compañeras del mismo número
    // (franja de la mitad del medio, P25 a P75, y la vaca del medio), con los controles lecheros del respaldo, en litros
    function rindCurvas(n) {
      var R = rinde(); R.cur = R.cur || {};
      var k = Math.min(n, 5); if (R.cur[k]) return R.cur[k];
      var B = {}, H = DB.hist || {};
      Object.keys(H).forEach(function (key) {
        var h = H[key]; if (!h || !h.ct || !h.ct.length || !h.pa) return;
        h.pa.forEach(function (p, i) {
          if (Math.min(p[1] || 0, 5) !== k || !p[1]) return;
          var hasta = h.pa[i + 1] ? h.pa[i + 1][0] : '9999';
          h.ct.forEach(function (c) { if (c[0] < p[0] || c[0] >= hasta || !(c[1] > 0)) return; var d = A.diffDays(c[0], p[0]); if (d > 330) return; var b = Math.floor(d / 20); (B[b] = B[b] || []).push(c[1]); });
        });
      });
      var q = function (w, f) { var x = (w.length - 1) * f, i = Math.floor(x); return w[i] + (w[Math.min(i + 1, w.length - 1)] - w[i]) * (x - i); };
      var out = Object.keys(B).map(Number).sort(function (a, b) { return a - b; }).filter(function (b) { return B[b].length >= 8; }).map(function (b) {
        var w = B[b].sort(function (x, y) { return x - y; }); return { d: b * 20 + 10, p25: q(w, 0.25), p50: q(w, 0.5), p75: q(w, 0.75) };
      });
      R.cur[k] = out; return out;
    }
    function rindPuntos(h, n) {
      var pa = h.pa || [], i = -1; pa.forEach(function (p, j) { if (p[1] === n) i = j; }); if (i < 0) return [];
      var p = pa[i], hasta = pa[i + 1] ? pa[i + 1][0] : '9999';
      return (h.ct || []).filter(function (c) { return c[0] >= p[0] && c[0] < hasta && c[1] > 0; }).map(function (c) { return { d: A.diffDays(c[0], p[0]), l: c[1] }; });
    }
    function rindVisorHTML() {
      var L = rindLista(), i = -1; L.forEach(function (x, j) { if (x.a.rp === state.rindVer) i = j; });
      if (i < 0) { state.rindVer = null; return null; }
      // solo las lactancias con curva (2 controles o más); si ninguna tiene, se dice y no se dibuja nada
      var x = L[i], h = DB.hist[x.a.rp], D = x.D.filter(function (r) { return rindPuntos(h, r.n).length >= 2; }), sel = D.filter(function (r) { return r.n === state.rindLac; })[0];
      if (!sel && D.length) { sel = D[D.length - 1]; state.rindLac = sel.n; }
      if (!sel) {
        return RIND_CSS + '<section class="card fijo"><h2>Siempre abajo</h2><div class="rvhd" style="display:flex;align-items:center;justify-content:space-between;gap:8px">' +
          '<button class="rvnav" data-rindnav="-1" aria-label="Vaca anterior" style="width:42px;height:42px;border-radius:50%;border:1px solid var(--line);background:var(--surface);color:var(--navy)">‹</button>' +
          '<div style="text-align:center;flex:1"><b style="display:block;font-size:24px;color:var(--navy)">' + esc(x.a.rp) + '</b><small style="color:var(--muted)">' + esc(labelOf(x.a)) + ' · ' + (i + 1) + ' de ' + L.length + '</small></div>' +
          '<button class="rvnav" data-rindnav="1" aria-label="Vaca siguiente" style="width:42px;height:42px;border-radius:50%;border:1px solid var(--line);background:var(--surface);color:var(--navy)">›</button></div>' +
          '<p class="hint" style="margin:10px 0 0">El respaldo no trae los controles de sus lactancias, así que no hay curvas para mostrar. Está en el listado por el total de cada lactancia: <span class="rdots">' + x.D.map(function (r) { return rindDot(r, false); }).join('') + '</span></p>' +
          '<div class="rvbtns noimg" style="display:flex;gap:8px;margin-top:14px"><button class="btn" style="flex:1" data-rp="' + esc(x.a.rp) + '">Ver ficha</button></div></section>';
      }
      var G = rindCurvas(sel.n), P = rindPuntos(h, sel.n);
      var W = 330, Hh = 200, ml = 30, mr = 12, mt = 20, mb = 32;
      var xm = Math.max(305, Math.min(400, Math.ceil(Math.max.apply(null, [0].concat(P.map(function (p) { return p.d; }))) / 50) * 50));
      var ym = Math.max(20, Math.ceil(Math.max.apply(null, [0].concat(G.map(function (g) { return g.p75; }), P.map(function (p) { return p.l; }))) / 10) * 10);
      var X = function (d) { return (ml + d / xm * (W - ml - mr)).toFixed(1); }, Y = function (l) { return (mt + (1 - l / ym) * (Hh - mt - mb)).toFixed(1); };
      var g = '', y, d;
      for (y = 0; y <= ym; y += 10) g += '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + Y(y) + '" y2="' + Y(y) + '" stroke="var(--line)" stroke-width="1"/><text x="' + (ml - 5) + '" y="' + (+Y(y) + 3.5) + '" text-anchor="end">' + y + '</text>';
      for (d = 0; d <= xm; d += 100) g += '<text x="' + X(d) + '" y="' + (Hh - 17) + '" text-anchor="middle">' + d + '</text>';
      g += '<text x="' + (W - mr) + '" y="' + (Hh - 2) + '" text-anchor="end">días en leche</text><text x="' + (ml + 4) + '" y="11" text-anchor="start">litros por control</text>';
      if (G.length > 1) {
        g += '<polygon fill="var(--gold)" fill-opacity=".16" points="' + G.map(function (q) { return X(q.d) + ',' + Y(q.p75); }).concat(G.slice().reverse().map(function (q) { return X(q.d) + ',' + Y(q.p25); })).join(' ') + '"/>';
        g += '<polyline fill="none" stroke="var(--gold)" stroke-width="2.2" stroke-dasharray="6 4" stroke-linejoin="round" points="' + G.map(function (q) { return X(q.d) + ',' + Y(q.p50); }).join(' ') + '"/>';
      }
      if (P.length) {
        g += '<polyline fill="none" stroke="var(--navy)" stroke-width="2.4" stroke-linejoin="round"' + (sel.curso ? ' stroke-dasharray="5 3"' : '') + ' points="' + P.map(function (p) { return X(p.d) + ',' + Y(p.l); }).join(' ') + '"/>';
        P.forEach(function (p) { g += '<circle cx="' + X(p.d) + '" cy="' + Y(p.l) + '" r="3.4" fill="var(--navy)"/>'; });
      }
      var graf = P.length || G.length > 1 ? '<svg class="rvsvg" viewBox="0 0 ' + W + ' ' + Hh + '" width="100%" role="img" aria-label="Curva de la vaca ' + esc(x.a.rp) + ' en su lactancia ' + sel.n + ' contra sus compañeras">' + g + '</svg>' : '';
      var nada = '';
      var hx = { r: '#D64541', a: '#B97F0A', g: '#2E9E5B' };
      var flecha = function (k, lbl, path) { return '<button class="rvnav" data-rindnav="' + k + '" aria-label="' + lbl + '"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="' + path + '" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>'; };
      return RIND_CSS + '<style>.rvnav{width:42px;height:42px;border-radius:50%;border:1px solid var(--line);background:var(--surface);color:var(--navy);display:flex;align-items:center;justify-content:center;padding:0;cursor:pointer}' +
        '.rvhd{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:4px 0 6px}.rvcv{text-align:center;flex:1}.rvcv b{display:block;font-size:24px;color:var(--navy);line-height:1.15}.rvcv small{color:var(--muted);font-size:13px}' +
        '.rvchips{display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 8px}.rvchips .fchip{display:inline-flex;align-items:center;gap:6px}.rvchips .rdot{margin:0;cursor:inherit}' +
        '.rvsvg{display:block;font-size:11px;fill:var(--muted)}.rvleg{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:12px;color:var(--muted);margin:6px 0 0}.rvleg span{display:inline-flex;align-items:center;gap:6px}' +
        '.rvtxt{font-size:14px;margin:10px 0 0;line-height:1.45}.rvbtns{display:flex;gap:8px;margin-top:14px}.rvbtns .btn{flex:1}</style>' +
        '<section class="card fijo"><h2>Siempre abajo</h2>' +
        '<div class="rvhd">' + flecha(-1, 'Vaca anterior', 'M15 6l-6 6 6 6') + '<div class="rvcv"><b>' + esc(x.a.rp) + '</b><small>' + esc(labelOf(x.a)) + ' · ' + (i + 1) + ' de ' + L.length + '</small></div>' + flecha(1, 'Vaca siguiente', 'M9 6l6 6-6 6') + '</div>' +
        '<div class="rvchips">' + D.map(function (r) { return '<button class="fchip" data-rindlac="' + r.n + '" data-ctx="Vaca ' + esc(x.a.rp) + ' · lactancia ' + r.n + (r.curso ? ' (en curso)' : '') + '" aria-pressed="' + (r.n === sel.n) + '"><span class="rdot ' + r.c + (r.curso ? ' cur' : '') + '" aria-hidden="true"></span>L' + r.n + '</button>'; }).join('') + '</div>' +
        graf + nada +
        (graf ? '<div class="rvleg">' + (P.length ? '<span><svg width="18" height="8" aria-hidden="true"><line x1="0" x2="18" y1="4" y2="4" stroke="var(--navy)" stroke-width="2.4"/></svg>Ella</span>' : '') + '<span><svg width="18" height="8" aria-hidden="true"><line x1="0" x2="18" y1="4" y2="4" stroke="var(--gold)" stroke-width="2.2" stroke-dasharray="5 3"/></svg>Vaca del medio</span><span><svg width="18" height="10" aria-hidden="true"><rect width="18" height="10" rx="2" fill="var(--gold)" fill-opacity=".16"/></svg>Lo normal del tambo</span></div>' : '') +
        '<p class="rvtxt">Lactancia ' + sel.n + (sel.curso ? ', en curso' : '') + ': <b style="color:' + hx[sel.c] + '">' + sel.pc + '%</b> de la vaca del medio de su grupo' + (R_SOLTXT() ? ' (en ' + R_SOLTXT() + ')' : '') + '.</p>' +
        '<p class="cap" style="margin:6px 0 0">Curvas con los litros de cada control lechero, contra las ' + (sel.n >= 5 ? 'lactancias de 5ª o más' : sel.n + 'ª lactancias') + ' del tambo; la franja es lo normal del tambo: la mitad de sus compañeras, sin el cuarto que da menos ni el cuarto que da más.</p>' +
        '<div class="rvbtns noimg"><button class="btn" data-rp="' + esc(x.a.rp) + '">Ver ficha</button><button class="btn primary" data-a="cardimg">Compartir imagen</button></div></section>';
    }
    function R_SOLTXT() { return rinde().sol ? 'kg de sólidos por día' : ''; }
    // ficha: franja "Siempre abajo" al pie del encabezado (opción C), con los puntos de sus lactancias; abre el visor de esa vaca
    function rindFranja(a) {
      if (!DB.hist || (a.cat !== 'vaca' && a.cat !== 'seca')) return '';
      var x = rindLista().filter(function (y) { return y.a.rp === a.rp; })[0]; if (!x) return '';
      return RIND_CSS + '<style>.rfr{display:flex;align-items:center;gap:10px;width:100%;margin:-6px 0 14px;padding:11px 14px;border:0;border-radius:14px;background:color-mix(in srgb,#D64541 12%,var(--surface));color:var(--ink);font:inherit;text-align:left;cursor:pointer}' +
        '.rfr .rft{font-weight:800;font-size:15px;color:#B3261E;display:inline-flex;align-items:center;gap:6px}.rfr .rdots{flex:1}.rfr .rch{font-size:22px;line-height:1;color:#B3261E}</style>' +
        '<button class="rfr" data-rindficha="' + esc(a.rp) + '" aria-label="Siempre abajo: ver sus curvas"><span class="rft"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 4v15M6 13l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>Siempre abajo</span>' +
        '<span class="rdots">' + x.D.map(function (r) { return rindDot(r, false); }).join('') + '</span><span class="rch" aria-hidden="true">›</span></button>';
    }
    function rindListaHTML() {
      if (!DB.hist) return '';
      var R = rinde(), L = rindLista(), c = R.corte;
      // corte elegible por todos (veterinario, productor y operario), con botones: no se mueve sin querer al hacer scroll
      var per = '<p class="cap noimg" style="margin:4px 0 6px">Baja: menos de este % de su grupo</p><div class="rcut noimg" role="group" aria-label="Corte para lactancia baja">' + [60, 65, 70, 75, 80].map(function (v) { return '<button class="fchip" data-rindcut="' + v + '" aria-pressed="' + (v === c) + '">' + v + '%</button>'; }).join('') + '</div>' +
        '<style>.rcut{display:flex;gap:6px;margin:0 0 12px}.rcut .fchip{flex:1;padding:7px 0;text-align:center}</style>';
      var fila = function (x) { return rowHTML(x.a, { right: '<span class="rdots">' + x.D.map(function (r) { return rindDot(r, false); }).join('') + '</span>' }).replace('data-rp=', 'data-rindver='); };
      return RIND_CSS + '<section class="card fijo"><h2>Siempre abajo · ' + nf(L.length) + (L.length === 1 ? ' vaca' : ' vacas') + '</h2>' +
        '<p class="cap" style="margin:0 0 8px">Vacas con la mayoría de sus lactancias por debajo del ' + c + '% de la vaca del medio de su grupo (las lactancias cerradas del tambo con su mismo número), ' + (R.sol ? 'en kg de sólidos' : 'en litros') + ' por día de lactancia, hasta 305 días: una lactancia más corta porque la vaca volvió a parir rápido no la perjudica. La que está en curso se compara con las vacas en ordeñe de su lactancia con días en leche parecidos y cuenta para el listado desde los ' + RIND_VOTO + ' días en leche. Un punto por lactancia, de la 1ª a la última.</p>' + per +
        (L.length ? L.map(fila).join('') + rindLeyenda() +
          '<p class="cap" style="margin:10px 0 0">Tocá una vaca para ver su curva en cada lactancia contra sus compañeras.</p>' +
          '<button class="btn share noimg" data-a="cardimg" style="margin-top:14px"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 4v11M7.5 8.5L12 4l4.5 4.5M5 14v5h14v-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Compartir imagen del listado</span></button>'
          : '<p class="hint">Ninguna vaca queda baja en la mayoría de sus lactancias.</p>') + '</section>';
    }

    // ----- ficha: franja de estado -----
    var ATRASO_FICHA = 7, SIN_SERV_ROJO = 80;
    // preñada con el parto probable pasado hace más de 7 días: lo ven todos (veterinario, productor y operario)
    function atrasoFicha(a) {
      if (a.estado !== 'prenada') return null;
      var hoy = today(), pp = A.derive(a, hoy).partoProb || a.partoProb; if (!pp) return null;
      var d = A.diffDays(hoy, pp); return d > ATRASO_FICHA ? { pp: pp, d: d } : null;
    }
    function edadTxt(fn, t) {
      var m = Math.floor(A.diffDays(t, fn) / 30.44);
      return m < 24 ? m + ' meses' : Math.floor(m / 12) + ' años' + (m % 12 ? ' y ' + (m % 12) + (m % 12 === 1 ? ' mes' : ' meses') : '');
    }
    function nroServ(n) { return n == null ? '' : n === 1 ? '1.er servicio' : n === 3 ? '3.er servicio' : n + '.º servicio'; }
    // fecha · toro · inseminador · número de servicio del último servicio
    function servTxt(a, h) {
      if (!a.sFecha) return '';
      var ins = null;
      if (h) { var e = h.ev.filter(function (x) { return x[1] === 'S' && x[0] === a.sFecha; }).pop(); if (e && e[3]) ins = e[3]; }
      var toro = a.toro && a.toro !== '???..' && !/^celo/i.test(a.toro) ? a.toro : null;
      return [A.fmt(a.sFecha).slice(0, 5), toro, ins, nroServ(a.sN)].filter(Boolean).map(esc).join(' · ');
    }
    function festBar(dias, pp, seca, atr, fS, fP) {
      // barra de la gestación: del servicio que la preñó al parto (283 días); marca de seca; si el parto ya pasó, tramo rojo hasta hoy
      var W = 280, tot = A.GEST || 283, ext = atr ? Math.max(25, Math.min(60, atr.d)) : 0, esc2 = W / (tot + ext);
      var xh = (atr ? tot + Math.min(atr.d, ext) : Math.min(dias, tot)) * esc2, xp = tot * esc2, xs = seca ? (tot - 60) * esc2 : null, s = '';
      s += '<rect x="0" y="9" width="' + W + '" height="10" rx="5" class="fbt"/>';
      if (atr) s += '<rect x="' + (xp - 5).toFixed(1) + '" y="9" width="' + (xh - xp + 5).toFixed(1) + '" height="10" rx="5" fill="var(--vacia)"/>';
      s += '<rect x="0" y="9" width="' + Math.min(xh, xp).toFixed(1) + '" height="10" rx="5" class="fbf"/>';
      if (xs != null) s += '<line x1="' + xs.toFixed(1) + '" y1="4" x2="' + xs.toFixed(1) + '" y2="24" stroke="var(--apta)" stroke-width="2"/><text x="' + xs.toFixed(1) + '" y="33" text-anchor="middle" class="fbl" fill="var(--apta)">seca</text>' + (fS && !atr ? '<text x="' + xs.toFixed(1) + '" y="47" text-anchor="middle" class="fbd">' + fS + '</text>' : '');
      if (atr) s += '<line x1="' + xp.toFixed(1) + '" y1="7" x2="' + xp.toFixed(1) + '" y2="23" stroke="var(--ink)" stroke-width="1.5"/><text x="' + xp.toFixed(1) + '" y="33" text-anchor="middle" class="fbl" fill="var(--prenada)">parto</text><text x="' + Math.min(xh, W - 10).toFixed(1) + '" y="5" text-anchor="middle" class="fbl" fill="var(--vacia)">hoy</text>';
      else {
        var cerca = xs != null && Math.abs(xh - xs) < 26;
        if (!(xh > W - 30)) s += '<text x="' + Math.max(10, xh).toFixed(1) + '" y="' + (cerca ? 6 : 33) + '" text-anchor="middle" class="fbl" fill="var(--ink)">hoy</text>';
        s += '<text x="' + (W - 2) + '" y="33" text-anchor="end" class="fbl" fill="var(--prenada)">' + (xh > W - 30 ? 'a parir' : 'parto') + '</text>' + (fP ? '<text x="' + (W - 2) + '" y="47" text-anchor="end" class="fbd">' + fP + '</text>' : '');
      }
      return '<svg class="fbar" viewBox="0 0 ' + W + ' ' + ((fS || fP) && !atr ? 50 : 36) + '" role="img" aria-label="Avance de la gestación">' + s + '</svg>';
    }
    function festHTML(a, d, h, t) {
      if (a.cat === 'ternera') return '';
      var col, tit, sub = '', extra = '', atr = atrasoFicha(a);
      var sv = servTxt(a, h);
      var tacto = a.tFecha ? 'tacto ' + A.fmt(a.tFecha).slice(0, 5) : '';
      // casilleros (opción B, nov 2026): servicio con su número, toro y tacto, a todo el ancho y centrados
      var casi = function (L) { L = L.filter(function (x) { return x[1]; }); return L.length ? '<div class="fgrid">' + L.map(function (x) { return '<div><span>' + x[0] + '</span><b>' + x[1] + '</b></div>'; }).join('') + '</div>' : ''; };
      var toroF = a.toro && a.toro !== '???..' && !/^celo/i.test(a.toro) ? esc(a.toro) : '';
      var servF = a.sFecha ? A.fmt(a.sFecha).slice(0, 5) + (a.sN ? ' · ' + a.sN + '.º' : '') : '', grid = '';
      if (a.estado === 'prenada') {
        var pp = d.partoProb, dias = pp ? (A.GEST || 283) - A.diffDays(pp, t) : null, seca = a.cat === 'seca';
        var lpH = h && h.pa && h.pa.length ? h.pa[h.pa.length - 1] : null, secada = seca && lpH && lpH[5] && (!a.pFecha || lpH[5] > a.pFecha) ? lpH[5] : null;
        if (atr) { col = 'vacia'; tit = 'Parto atrasado ' + atr.d + ' días'; sub = ['Debía parir el ' + A.fmt(pp).slice(0, 5), dias + ' días de preñez', sv].filter(Boolean).join(' · '); }
        else { col = 'prenada'; tit = (dias != null ? dias + ' días de preñez' : 'Preñada') + (seca ? ' · seca' : ''); sub = [sv, tacto].filter(Boolean).join(' · '); 
          // el servicio que la preñó (concepción = parto probable − gestación), no el último: puede haber servicios después del tacto
          var concF = pp ? A.addDays(pp, -(A.GEST || 283)) : null, lpF = a.pFecha || '0000';
          var svL = h && h.ev ? h.ev.filter(function (e) { return e[1] === 'S' && e[0] > lpF; }) : [], eC = concF ? svL.filter(function (e) { return e[0] === concF; }).pop() : null;
          if (eC) { var nC = svL.filter(function (e) { return e[0] <= concF; }).length; servF = A.fmt(concF).slice(0, 5) + ' · ' + nC + '.º'; toroF = eC[2] && !/^celo/i.test(eC[2]) && eC[2] !== '???..' ? esc(eC[2]) : ''; }
          grid = casi([['Servicio', servF], ['Toro', toroF], ['Tacto', a.tFecha ? A.fmt(a.tFecha).slice(0, 5) : '']]);
          var pt = postTacto(a);
          if (pt) grid = '<div class="falr">' + ALR_SVG + '<span>' + (pt[1] === 'S' ? 'Servicio' : 'Celo') + (pt[0] ? ' <b>' + A.fmt(pt[0]).slice(0, 5) + '</b>' : '') + (pt[1] === 'S' && pt[2] && !/^celo/i.test(pt[2]) && pt[2] !== '???..' ? ' con <b>' + esc(pt[2]) + '</b>' : '') + '</span></div>' + grid; }
        if (pp && dias != null && dias >= 0) {
          var conSeca = a.cat === 'vaca' || a.cat === 'seca' || !a.cat;
          var fSeca = secada || (conSeca && d.secado) || null;
          extra = festBar(dias, pp, conSeca, atr, fSeca ? A.fmt(fSeca).slice(0, 5) : null, A.fmt(pp).slice(0, 5));
        }
      } else if (a.estado === 'servida') {
        col = 'servida'; tit = 'Servida hace ' + d.diasServ + (d.diasServ === 1 ? ' día' : ' días'); sub = sv;
        grid = casi([['Servicio', servF], ['Toro', toroF], ['Último tacto', a.tFecha && a.tFecha < a.sFecha ? A.fmt(a.tFecha).slice(0, 5) + (a.result ? ' · ' + esc(a.result) : '') : '']]);
      } else {
        var desdeParto = a.pFecha ? A.diffDays(t, a.pFecha) : null;
        var servLac = a.sFecha && (!a.pFecha || a.sFecha > a.pFecha) && !/^celo/i.test(a.toro || '');
        var ultT = a.tFecha ? 'Último tacto ' + A.fmt(a.tFecha).slice(0, 5) + (a.result ? ' · ' + esc(a.result) : '') : '';
        if (!servLac && desdeParto != null && a.cat !== 'vaquillona') {
          // dentro de la espera voluntaria del tambo + 20 días todavía es normal no tener servicio: solo "Parida hace N días", en gris (opción A, nov 2026)
          var enEspera = desdeParto <= pevActual() + 20;
          col = enEspera ? 'sin' : desdeParto > SIN_SERV_ROJO ? 'vacia' : 'apta';
          tit = 'Parida hace ' + desdeParto + (desdeParto === 1 ? ' día' : ' días') + (enEspera ? '' : ', sin servicio'); sub = ultT;
          grid = casi([['Parto', A.fmt(a.pFecha).slice(0, 5)], ['Lactancia', a.pN ? a.pN + '.ª' : ''], ['Último tacto', a.tFecha && a.tFecha >= a.pFecha ? A.fmt(a.tFecha).slice(0, 5) + (a.result ? ' · ' + esc(a.result) : '') : 'sin tacto']]);
        } else if (!servLac) {
          col = 'sin'; tit = 'Sin servicio'; sub = ultT || (h && h.fn ? edadTxt(h.fn, t) : '');
        } else {
          col = a.estado === 'vacia' ? 'vacia' : a.estado === 'ciclando' ? 'ciclando' : a.estado === 'apta' ? 'apta' : 'sin';
          // casilleros como preñada y servida (opción B, nov 2026): vacía con los días desde el tacto
          var dT = a.tFecha ? A.diffDays(t, a.tFecha) : null;
          tit = a.estado === 'vacia' && dT != null && dT >= 0 ? 'Vacía hace ' + dT + (dT === 1 ? ' día' : ' días') : labelOf(a);
          grid = casi([['Servicio', servF], ['Toro', toroF], ['Tacto', a.tFecha ? A.fmt(a.tFecha).slice(0, 5) + (a.estado !== 'vacia' && a.result ? ' · ' + esc(a.result) : '') : '']]);
          sub = [a.tFecha ? 'Último tacto ' + A.fmt(a.tFecha).slice(0, 5) : '', a.sN ? a.sN + (a.sN === 1 ? ' servicio' : ' servicios') + ', el último ' + sv.replace(/ · \d+\.(er|º) servicio$/, '') : ''].filter(Boolean).join(' · ');
        }
      }
      // descarte: el motivo es lo primero; el estado reproductivo baja a la línea chica
      if (a.rech && !atr) {
        var mot = a.rechDet || a.rech;
        sub = [tit, sub].filter(Boolean).join(' · ');
        col = 'vacia'; tit = 'Descarte' + (mot ? ' por ' + String(mot).toLowerCase() : '');
        // opción B2 (nov 2026): motivo en el título; casilleros desde, último servicio y tacto
        var dD = a.dFecha ? A.diffDays(t, a.dFecha) : null, servD = a.sFecha && (!a.pFecha || a.sFecha > a.pFecha) && !/^celo/i.test(a.toro || '') ? A.fmt(a.sFecha).slice(0, 5) + (a.sFecha.slice(0, 4) !== String(t).slice(0, 4) ? '/' + a.sFecha.slice(2, 4) : '') : '';
        extra = ''; grid = '<div class="fgrid">' + [[a.dFecha ? 'Desde ' + A.fmt(a.dFecha).slice(0, 5) : 'Desde', a.dFecha ? (dD != null && dD >= 0 ? dD + (dD === 1 ? ' día' : ' días') : A.fmt(a.dFecha).slice(0, 5)) : ''], ['Último servicio', servD], [a.tFecha ? 'Tacto ' + A.fmt(a.tFecha).slice(0, 5) : 'Tacto', a.tFecha ? esc(a.result || '') || '–' : 'sin tacto']].filter(function (x) { return x[1]; }).map(function (x) { return '<div><span>' + x[0] + '</span><b>' + x[1] + '</b></div>'; }).join('') + '</div>';
        if (grid === '<div class="fgrid"></div>') grid = '';
      }
      return '<section class="fest" style="--c:var(--' + col + ')"><div class="ftit">' + tit + '</div>' + (grid || (sub ? '<div class="fsub">' + sub + '</div>' : '')) + extra + '</section>';
    }
    function fichaBajaHTML(a) {
      var h = hist(a.key);
      var madre = madreHTML(h);
      var lp = h && h.pa.length ? h.pa[h.pa.length - 1] : null;
      var ls = h && h.ev.length ? h.ev[h.ev.length - 1] : null, lt = h && h.ta.length ? h.ta[h.ta.length - 1] : null;
      var codes = DB.codes || {};
      return '<button class="backbtn" data-a="back"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>Volver</button>' +
        '<header class="fh baja"><div class="fhtag">' + tagSVG(a.rp, 118, true) + '</div><div class="fhinfo"><div class="nm">' + esc(a.nombre || 'Sin nombre') + '</div>' +
        '<div class="fhchips">' + (a.cat ? '<span class="chip cat">' + CATL[a.cat] + '</span>' : '') + '<span class="chip ' + a.bTipo + '">' + BAJA[a.bTipo] + '</span></div></div></header>' +
        '<div class="bajabox"><b>' + esc(bajaTxt(a).toUpperCase()) + '</b>' + (a.bCausa ? '<span>Causa: ' + esc(a.bCausa) + '</span>' : '') + '</div>' +
        (function (x) { return x ? '<section class="card datos">' + x + '</section>' : ''; })(kv([
          ['Último parto', lp ? A.fmt(lp[0]) + ' <small>parto ' + lp[1] + '</small>' : null],
          ['Último celo o servicio', ls ? A.fmt(ls[0]) + ' <small>' + (ls[1] === 'C' ? 'celo' : esc(ls[2] || 'servicio')) + '</small>' : null],
          ['Último tacto', lt ? A.fmt(lt[0]) + (codes[lt[1]] ? ' <small>' + esc(codes[lt[1]][0]) + '</small>' : '') : null]
        ])) +
        (h && h.ct.length ? '<section class="card"><h2>Control lechero</h2>' + bars(h.ct.slice(-10).reverse().map(function (c) { return c[1]; })) + '</section>' : '') +
        (h ? lactHTML(h) + (h.pa.length || h.ev.length || h.ta.length ? histHTML(a, h) : '') + sanidadHTML(h) + ccHTML(h) : '') +
        (h && h.corto ? '<p class="hint">Baja de hace más de 2 años: la app guarda solo los datos básicos. El historial completo está en ' + SRC() + '.</p>' : h && h.ult && h.pa.length ? '<p class="hint">De las bajas se guardan los últimos 2 años. El historial completo está en SysCaw.</p>' : '') +
        '<section class="card"><h2>Identificación</h2>' + kv([['RP', esc(a.rp)], ['Origen', esc(a.nombre)], ['Nacimiento', h && h.fn ? A.fmt(h.fn) : null], ['Edad al primer parto', h && h.fn && h.pa.length && h.pa[0][1] === 1 ? nf(A.diffDays(h.pa[0][0], h.fn) / 30.44, 1) + ' meses' : null], ['Madre (RP)', madre], ['Padre', h && h.pd ? esc(h.pd) : null]], 'kvs') + '</section>' +
        '<p class="src">' + SRCbase().replace(/^./, function (c) { return c.toUpperCase(); }) + (DB.fecha ? ' del ' + A.fmt(DB.fecha) : '') + '</p>';
    }
    function fichaHTML(a) {
      if (a.bTipo) return fichaBajaHTML(a);
      var t = today(), d = A.derive(a, t);
      var toro = a.toro ? (a.toro === '???..' ? 'Sin dato' : esc(a.toro)) : null;
      var tacto = null;
      if (a.tFecha || a.result) tacto = (a.tFecha ? A.fmt(a.tFecha) : '') + (a.result ? (a.tFecha ? ' <small>' : '') + esc(a.result) + (a.tFecha ? '</small>' : '') : '');
      else if (a.partoProb) tacto = 'Preñada <small>parto probable ' + A.fmt(a.partoProb) + '</small>';
      var h = hist(a.rp);
      var dLac = a.dLac != null && DB.fuente === 'syscaw' && a.pFecha ? A.diffDays(t, a.pFecha) : a.dLac;
      var torosLac = null;
      if (h) {
        var lp = h.pa.length ? h.pa[h.pa.length - 1][0] : '0000';
        var sl = h.ev.filter(function (e) { return e[1] === 'S' && e[0] > lp; });
        var ult = sl.length ? sl[sl.length - 1] : null;
        if (toro && ult && ult[3] && a.sFecha === ult[0]) toro += ' <small class="insem">' + esc(ult[3]) + '</small>';
        // servicios anteriores al último (el último ya está en Toro), numerados desde el 1
        if (sl.length > 1) torosLac = '<span class="torl">' + sl.slice(0, -1).map(function (e, i) { return '<span><small class="nro">' + (i + 1) + 'º</small> ' + esc(e[2] || '?') + (e[3] ? ' <small>' + esc(e[3]) + '</small>' : '') + '</span>'; }).join('') + '</span>';
      }
      // franja de estado: lo principal de la vaca según su estado, de un vistazo (servicios y tactos anteriores quedan en el historial)
      var fest = festHTML(a, d, h, t);
      var esVaq = a.cat === 'vaquillona' || a.cat === 'ternera';
      var datos = esVaq ? kv([
        ['Nacimiento', h && h.fn ? A.fmt(h.fn) : null],
        ['Edad', h && h.fn ? edadTxt(h.fn, t) : null]
      ]) : kv([
        ['Último parto', a.pFecha ? A.fmt(a.pFecha) : null],
        ['Días de parida', a.pFecha ? nf(A.diffDays(t, a.pFecha)) : (dLac != null ? nf(dLac) : null)]
      ]);
      var madre = madreHTML(h);
      return '<button class="backbtn" data-a="back"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>Volver</button>' +
        // debajo de la caravana, una sola palabra: ordeñe, seca, vaquillona o ternera
        '<header class="fh"><div class="fhtag">' + tagSVG(a.rp, 118, false, tagCls(a)) + '<div class="fhlote" style="text-align:center;margin-top:6px;max-width:118px;font-size:15px;font-weight:700;line-height:1.2">' + (enPreparto(a) ? 'Preparto' : ({ vaca: 'Ordeñe', seca: 'Seca', vaquillona: 'Vaquillona', ternera: 'Ternera' }[a.cat] || '')) + '</div>' + (a.pN > 0 && a.cat !== 'vaquillona' && a.cat !== 'ternera' ? '<div class="fhlac" style="text-align:center;max-width:118px;margin-top:1px;font-size:14px;font-weight:500;color:var(--muted)">' + a.pN + 'ª lactancia</div>' : '') + '</div><div class="fhinfo"><div class="nm">' + esc(a.nombre || 'Sin nombre') + '</div>' +
        '<div class="fhchips">' + chip(a) + (repetidora(a) ? SELLO_REP : '') + (a.rech && (a.cat === 'ternera' || atrasoFicha(a)) ? '<span class="chip descarte">Descarte</span>' : '') + (!esOperario() && paraVenta(a) ? '<span class="chip venta2">Para venta</span>' : '') + (atrasoFicha(a) ? '<span class="chip venta2">Parto atrasado</span>' : '') + '</div></div>' + idxBadge(a) + '</header>' +
        rindFranja(a) + fest + (datos ? '<section class="card datos">' + datos + '</section>' : '') +
        (h && h.ct.length ? '<section class="card"><h2>Control lechero</h2>' + prodHistHTML(a, h) + '</section>' : (bars(a.pr || []) ? '<section class="card"><h2>Control lechero</h2>' + bars(a.pr) + '</section>' : '')) +
        (h ? lactHTML(h) + (h.pa.length || h.ev.length || h.ta.length ? histHTML(a, h) : '') + sanidadHTML(h) + ccHTML(h) : '') +
        idxFichaHTML(a) +
        '<section class="card"><h2>Identificación</h2>' + kv([['RP', esc(a.rp)], ['Origen', esc(a.nombre)], ['Id electrónica', esc(a.idElec)], ['Nacimiento', h && h.fn ? A.fmt(h.fn) : null], ['Edad al primer parto', h && h.fn && h.pa.length && h.pa[0][1] === 1 ? nf(A.diffDays(h.pa[0][0], h.fn) / 30.44, 1) + ' meses' : null], ['Madre (RP)', madre], ['Padre', h && h.pd ? esc(h.pd) : null], ['Rodeo', esc(a.rod)]], 'kvs') + '</section>' +
        (h ? '<p class="src">Historial ' + 'del ' + SRCbase() + (DB.fecha ? ' del ' + A.fmt(DB.fecha) : '') + '</p>' : '');
    }

    // tarjetas de la ficha: se ven solo con el título y se despliegan al tocarlo (se recuerda cuáles quedan abiertas)
    var FICHA_AB = {};
    /* ----- modo veterinario: compartir una tarjeta como imagen (para mandar por WhatsApp) ----- */
    /* ----- modo veterinario: compartir como imagen (WhatsApp). Cada tarjeta se puede mandar como Gráfico, Tabla o las dos;
       formato vertical, encabezado con el tambo (o anónimo), línea con lo elegido, "dato clave" y firma ----- */
    var CLAVE = {}; // dato clave de cada tarjeta, por título; lo escriben las tarjetas al dibujarse
    function vetCompartir(main) {
      if (!esVet()) return;
      if (!document.getElementById('shCss')) { var st = document.createElement('style'); st.id = 'shCss'; st.textContent = '.shbtn{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:44px;margin-top:12px;border:1.5px dashed var(--line);border-radius:12px;background:transparent;color:var(--link);font:inherit;font-size:15px;font-weight:700;cursor:pointer}.shopt{display:flex;align-items:center;gap:10px;font-weight:600;margin:4px 0 12px}.shopt input{width:22px;height:22px}'; document.head.appendChild(st); }
      var ico = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 3v12M7 8l5-5 5 5M5 14v5h14v-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      Array.prototype.forEach.call(main.querySelectorAll('section.card'), function (sec) {
        if (!sec.querySelector('h2') || sec.querySelector('.shic')) return;
        sec.classList.add('consh');
        sec.insertAdjacentHTML('afterbegin', '<button class="shic" data-a="cardimg" aria-label="Compartir como imagen" title="Compartir">' + ico + '</button>');
      });
      var pan = main.querySelector('.panel');
      var pt = main.querySelector('h1.ptitle'); if (pan && pt && !pt.querySelector('.shic')) { pt.classList.add('ptsh'); pt.insertAdjacentHTML('beforeend', '<button class="shic" data-a="panelimg" aria-label="Compartir resumen de visita" title="Compartir resumen de visita">' + ico + '</button>'); }
    }
    function cargarH2C() {
      if (root.html2canvas) return Promise.resolve(root.html2canvas);
      return new Promise(function (ok, mal) { var sc = document.createElement('script'); sc.src = 'html2canvas.min.js?v=1'; sc.onload = function () { ok(root.html2canvas); }; sc.onerror = function () { mal(new Error('sin conexión')); }; document.head.appendChild(sc); });
    }
    function shNombre() { var v = null; try { v = localStorage.getItem('libreta:shnom'); } catch (e) {} return v !== '0'; }
    // lo que está elegido en la tarjeta (botones marcados, mes), dicho en una línea
    function shContexto(sec, soloGraf) {
      var t = [], corte = soloGraf ? sec.querySelector('h3, table') : null;
      var antes = function (el) { return !corte || (corte.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING); };
      Array.prototype.forEach.call(sec.querySelectorAll('.fchip[aria-pressed="true"]'), function (b) { if (!antes(b)) return; var x = b.dataset.ctx || b.textContent.trim(); if (/^\d+ meses$/.test(x)) x = 'Últimos ' + x; t.push(x); });
      Array.prototype.forEach.call(sec.querySelectorAll('select[data-infdd]'), function (x) { if (!antes(x)) return; var v = x.dataset.ctx; if (v) t.push(v); });
      Array.prototype.forEach.call(sec.querySelectorAll('input[type=month],input[type=date]'), function (x) { var v = x.value || ''; if (/^\d{4}-\d{2}$/.test(v)) t.push('Hasta ' + A.MESES[+v.slice(5, 7) - 1] + ' ' + v.slice(0, 4)); else if (v) t.push(A.fmt(v)); });
      return t.join(' · ');
    }
    function shPartes(sec) { return { g: !!sec.querySelector('svg.mchart'), t: !!sec.querySelector('table') }; }
    function compartirCard(sec) {
      state.shSec = sec;
      var tit = sec.querySelector('h2').textContent.split(' · ')[0].trim(), P = shPartes(sec);
      $('#sheetXTitle').textContent = 'Compartir · ' + tit;
      $('#xopts').innerHTML = '<label class="shopt"><input type="checkbox" id="shNom"' + (shNombre() ? ' checked' : '') + '> Con el nombre del tambo</label>' +
        '<p class="cap" style="margin:0 0 6px">Sin nombre sale como "Tambo" (para mandar a colegas).</p>';
      $('#xbtns').innerHTML = (P.g && P.t ? '<button class="btn primary big" data-a="shdos">Las dos imágenes</button><button class="btn big" data-a="shgraf">Solo el gráfico</button><button class="btn big" data-a="shtab">Solo la tabla</button>'
        : '<button class="btn primary big" data-a="shtodo">Compartir imagen</button>') + '<button class="btn" data-a="xcancel">Cancelar</button>';
      $('#sheetX').hidden = false;
    }
    // arma una "hoja" para la imagen: encabezado, título, contexto, dato clave, contenido y firma
    function shHoja(titulo, ctx, clave, nodo, alto) {
      var conNom = shNombre(), w = document.createElement('div');
      w.setAttribute('data-shhoja', '1');
      w.style.cssText = 'position:fixed;left:-10000px;top:0;width:400px;' + (alto ? 'min-height:' + alto + 'px;' : '') + 'box-sizing:border-box;padding:14px;background:#F0F2F3;color-scheme:light;font-family:var(--sans);display:flex;flex-direction:column;' +
        '--bg:#F0F2F3;--surface:#FFFFFF;--ink:#1F2427;--muted:#5C656C;--line:#D9DDE0;--navy:#2B3034;--on-navy:#FFFFFF;--gold:#2EC4B6;--link:#13877C;--prenada:#16794A;--servida:#6B3FA0;--vacia:#B3261E;--ciclando:#2457A6;--apta:#8A6510;--sin:#5C656C;--descarte:#B3261E;--bar:#9FB0CC;--bar-last:#12274A;--cl1:#C9A227;--cl2:#12274A;--clm:#0E7C86;--medal:#C9A227';
      w.innerHTML = '<div style="background:#2B3034;color:#fff;border-radius:14px;padding:12px 16px;margin-bottom:12px;border-bottom:4px solid #2EC4B6"><div style="font-size:12px;letter-spacing:.06em;color:#3DD6C9;font-weight:700">DR. MAURO TORTEROLO</div><div style="font-size:21px;font-weight:800;line-height:1.2">' + esc(conNom ? ((SHX ? SHX.nombre : PERFIL.nombre) || 'Tambo') : 'Tambo') + '</div><div style="font-size:13px;opacity:.85">Datos al ' + A.fmt((SHX ? SHX.fecha : DB.fecha) || today()) + '</div></div>' +
        '<div class="shcard" style="background:#fff;border:1px solid #D9DDE0;border-radius:16px;padding:14px 16px;flex:1"><div style="font-size:20px;font-weight:800;color:#1F2427">' + esc(titulo) + '</div>' +
        (ctx ? '<div style="font-size:14px;color:#5C656C;font-weight:600;margin-top:2px">' + esc(ctx) + '</div>' : '') +
        (clave ? '<div style="margin:8px 0 0;font-size:14px;font-weight:400;color:#1F2427;line-height:1.45">' + clave.split('\n').map(esc).join('<br>') + '</div>' : '') +
        '<div class="shbody" style="margin-top:8px"></div></div>' +
        '<div style="text-align:center;font-size:12px;color:#5C656C;margin-top:10px">Libreta de vacas · Dr. Mauro Torterolo · ' + A.fmt(today()) + '</div>';
      w.querySelector('.shbody').appendChild(nodo);
      return w;
    }
    function shLimpio(sec) {
      var c = sec.cloneNode(true);
      c.classList.add('open'); c.style.cssText = 'border:0;padding:0;margin:0;background:transparent;box-shadow:none';
      Array.prototype.forEach.call(c.querySelectorAll('.shbtn,.shic,.pdesc,.infdd,.infrc,.chev,details.nota,.despbtn,.insbtns,.filters,.secfecha,button.lnk,p.cap,.ralhint,h2,.clclave,.secsel,.mxls,.noimg,.rvnav'), function (x) { x.remove(); });
      Array.prototype.forEach.call(c.querySelectorAll('.plgh'), function (x) { x.remove(); });
      return c;
    }
    // html2canvas no entiende color-mix(): en la copia para la imagen se quitan esas propiedades (incluidas las de @supports)
    function sinColorMix(doc) {
      var limpiar = function (rs) { for (var q = rs.length - 1; q >= 0; q--) { var r = rs[q]; if (r.cssRules && !r.style) { limpiar(r.cssRules); continue; } if (!r.style) continue; for (var k = r.style.length - 1; k >= 0; k--) { var pr = r.style[k]; if (/color-mix/.test(r.style.getPropertyValue(pr))) r.style.removeProperty(pr); } } };
      Array.prototype.forEach.call(doc.styleSheets, function (sh) { try { limpiar(sh.cssRules); } catch (e) {} });
      Array.prototype.forEach.call(doc.querySelectorAll('[style*="color-mix"]'), function (el) { el.style.cssText = el.style.cssText.replace(/[a-z-]+\s*:\s*color-mix\([^;]*\)\s*;?/g, ''); });
    }
    // el navegador puede dar colores como color(srgb …) (por ejemplo, cuando una variable trae color-mix); html2canvas no los entiende
    // y la imagen falla. En la copia, cada color así de la hoja se pasa a rgba() en el estilo del elemento
    var SH_COLS = ['color', 'background-color', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color', 'outline-color', 'text-decoration-color', 'fill', 'stroke', 'box-shadow', 'background-image'];
    function aRgba(v) {
      return v.replace(/color\(srgb\s+([\d.e-]+)\s+([\d.e-]+)\s+([\d.e-]+)(?:\s*\/\s*([\d.e-]+%?))?\)/g, function (m, r, g, b, a) {
        var al = a == null ? 1 : /%$/.test(a) ? parseFloat(a) / 100 : +a, c = function (x) { return Math.round(Math.max(0, Math.min(1, +x)) * 255); };
        return 'rgba(' + c(r) + ',' + c(g) + ',' + c(b) + ',' + al + ')';
      });
    }
    function sinColorFn(doc) {
      var hoja = doc.querySelector('[data-shhoja]'); if (!hoja) return;
      var win = doc.defaultView || window;
      [hoja].concat(Array.prototype.slice.call(hoja.querySelectorAll('*'))).forEach(function (el) {
        var cs = win.getComputedStyle(el);
        SH_COLS.forEach(function (pr) {
          var v = cs.getPropertyValue(pr);
          if (v && /color\(|oklch\(|oklab\(|lab\(|lch\(/.test(v)) el.style.setProperty(pr, /color\(srgb/.test(v) ? aRgba(v) : (pr === 'box-shadow' || pr === 'background-image' ? 'none' : 'transparent'), 'important');
        });
      });
    }
    function shImagen(w) {
      Array.prototype.forEach.call(w.querySelectorAll('.vtag'), function (x) { x.remove(); });
      document.body.appendChild(w);
      return cargarH2C().then(function (h2c) {
        return h2c(w, { scale: 2.7, backgroundColor: '#F0F2F3', logging: false,
          onclone: function (doc) { Array.prototype.forEach.call(doc.styleSheets, function (sh) { var rs; try { rs = sh.cssRules; } catch (e) { return; } for (var q = rs.length - 1; q >= 0; q--) if (rs[q].media && /dark/.test(rs[q].media.mediaText)) sh.deleteRule(q); }); sinColorMix(doc); sinColorFn(doc); Array.prototype.forEach.call(doc.querySelectorAll('.lvtap'), function (el) { el.style.boxShadow = 'none'; el.style.border = '1px solid #D9DDE0'; }); } });
      }).then(function (cv) { w.remove(); marcaAgua(cv); return new Promise(function (ok) { cv.toBlob(ok, 'image/png'); }); }, function (e) { w.remove(); throw e; });
    }
    // marca de agua: la firma repetida en diagonal, muy tenue, sobre toda la imagen (aunque la recorten, sigue estando)
    function marcaAgua(cv) {
      var g = cv.getContext('2d'), k = 2.7, dx = 190 * k, dy = 90 * k, D = Math.sqrt(cv.width * cv.width + cv.height * cv.height);
      g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.translate(cv.width / 2, cv.height / 2); g.rotate(-25 * Math.PI / 180);
      g.font = '500 ' + Math.round(13 * k) + 'px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif'; g.fillStyle = 'rgba(18,39,74,0.07)'; g.textBaseline = 'middle';
      for (var y = -D / 2, f = 0; y < D / 2; y += dy, f++) for (var x = -D / 2 + (f % 2 ? dx / 2 : 0); x < D / 2; x += dx) g.fillText('Dr. Mauro Torterolo', x, y);
      g.restore();
    }
    // que: 'g' gráfico, 't' tabla, 'gt' las dos, 'todo' la tarjeta entera
    function shArmar(sec, que) {
      var tit = sec.querySelector('h2').textContent.split(' · ')[0].trim(), ctx = shContexto(sec), ctxG = shContexto(sec, true), clave = CLAVE[tit] || '', hojas = [];
      if (que.indexOf('g') >= 0 || que === 'todo') {
        var g = shLimpio(sec);
        if (que !== 'todo') Array.prototype.forEach.call(g.querySelectorAll('table,h3'), function (x) { x.remove(); });
        hojas.push(shHoja(tit, que === 'todo' ? ctx : ctxG, clave, g, que === 'todo' ? 0 : 500));
      }
      if (que.indexOf('t') >= 0 && que !== 'todo') {
        var t = shLimpio(sec);
        Array.prototype.forEach.call(t.querySelectorAll('svg.mchart,.mleg,.kpis,.panel,.vlinea'), function (x) { x.remove(); });
        // tablas largas: se parten en hojas de 13 filas (el encabezado se repite y el total va en la última)
        var tbs = t.querySelectorAll('table'), largo = tbs.length === 1 ? tbs[0].querySelectorAll('tbody tr') : [];
        if (largo.length > 14) {
          var filas = Array.prototype.slice.call(largo), pags = [];
          for (var q = 0; q < filas.length; q += 13) pags.push(filas.slice(q, q + 13));
          if (pags.length > 1 && pags[pags.length - 1].length === 1) { pags[pags.length - 2] = pags[pags.length - 2].concat(pags.pop()); }
          pags.forEach(function (pg, ix) {
            var tt = t.cloneNode(true), tb = tt.querySelector('tbody'), idx = filas.indexOf(pg[0]);
            Array.prototype.slice.call(tb.querySelectorAll('tr')).forEach(function (tr, k) { if (k < idx || k >= idx + pg.length) tr.remove(); });
            hojas.push(shHoja(tit + (pags.length > 1 ? ' (' + (ix + 1) + '/' + pags.length + ')' : ''), ctx, ix === 0 && que === 't' ? clave : '', tt, 0));
          });
        } else hojas.push(shHoja(tit, ctx, que === 't' ? clave : '', t, 0));
      }
      return hojas;
    }
    function shMandar(hojas, base) {
      busy(true, hojas.length > 1 ? 'Armando las ' + hojas.length + ' imágenes…' : 'Armando la imagen…');
      var blobs = [];
      return hojas.reduce(function (pr, w) { return pr.then(function () { return shImagen(w).then(function (b) { blobs.push(b); }); }); }, Promise.resolve()).then(function () {
        busy(false);
        var nom = (base + ' ' + (shNombre() ? (PERFIL.nombre || '') : '') + ' ' + (DB.fecha || today())).replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').trim();
        var files = []; try { files = blobs.map(function (b, i) { return new File([b], nom + (blobs.length > 1 ? ' ' + (i + 1) : '') + '.png', { type: 'image/png' }); }); } catch (e) { files = []; }
        var guardar = function () { blobs.forEach(function (b, i) { var u = URL.createObjectURL(b), el = document.createElement('a'); el.href = u; el.download = nom + (blobs.length > 1 ? ' ' + (i + 1) : '') + '.png'; document.body.appendChild(el); el.click(); el.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 4000); }); toast(blobs.length > 1 ? 'Imágenes guardadas en Descargas' : 'Imagen guardada en Descargas'); };
        if (files.length && navigator.canShare && navigator.canShare({ files: files })) navigator.share({ files: files }).catch(function (e) { if (!e || e.name !== 'AbortError') guardar(); });
        else guardar();
      }).catch(function (e) { busy(false); toast(e && e.message === 'sin conexión' ? 'Para armar la imagen la primera vez hace falta internet.' : 'No se pudo armar la imagen.'); });
    }
    function shDesdeSheet(que) {
      var ck = $('#shNom'); if (ck) try { localStorage.setItem('libreta:shnom', ck.checked ? '1' : '0'); } catch (e) {}
      $('#sheetX').hidden = true;
      var sec = state.shSec; if (!sec || !document.body.contains(sec)) { toast('Volvé a tocar Compartir.'); return; }
      var tit = sec.querySelector('h2').textContent.split(' · ')[0].trim();
      shMandar(shArmar(sec, que), tit);
    }
    // ficha de una vaca como imagen: encabezado (caravana, estado, sellos) + datos; con historial suma control lechero e historial reproductivo
    function compartirFicha() {
      $('#sheetXTitle').textContent = 'Compartir · Ficha';
      $('#xopts').innerHTML = '<label class="shopt"><input type="checkbox" id="shNom"' + (shNombre() ? ' checked' : '') + '> Con el nombre del tambo</label>' +
        '<p class="cap" style="margin:0 0 6px">Sin nombre sale como "Tambo" (para mandar a colegas).</p>';
      $('#xbtns').innerHTML = '<button class="btn primary big" data-a="fichaimg1">Solo la ficha</button><button class="btn big" data-a="fichaimg2">Ficha con historial</button><button class="btn" data-a="xcancel">Cancelar</button>';
      $('#sheetX').hidden = false;
    }
    function fichaImagen(conHist) {
      var ck = $('#shNom'); if (ck) try { localStorage.setItem('libreta:shnom', ck.checked ? '1' : '0'); } catch (e) {}
      $('#sheetX').hidden = true;
      var main = $('#main'), fh = main && main.querySelector('header.fh'), fe = main && main.querySelector('section.fest'), dat = main && main.querySelector('section.card.datos'); if (!fh) return;
      var d = document.createElement('div'), h = fh.cloneNode(true);
      Array.prototype.forEach.call(h.querySelectorAll('.shic'), function (x) { x.remove(); });
      h.classList.remove('fhsh'); h.style.margin = '0 0 12px';
      // en la imagen el índice va debajo de los sellos, para que el nombre y el estado no queden apretados
      var med = h.querySelector('.medalla'), inf = h.querySelector('.fhinfo');
      if (med && inf) { med.style.cssText = 'display:inline-flex;flex-direction:row;align-items:center;gap:8px;margin-top:10px'; inf.appendChild(med); }
      d.appendChild(h);
      if (fe) { var cf = fe.cloneNode(true); cf.style.marginTop = '0'; d.appendChild(cf); }
      if (dat) { var c = dat.cloneNode(true); c.style.cssText = 'margin:0;box-shadow:none'; d.appendChild(c); }
      if (conHist) Array.prototype.forEach.call(main.querySelectorAll('.glist section.card'), function (sec) {
        var t = (sec.querySelector('h2') || {}).textContent || ''; if (!/^(Control lechero|Historial reproductivo)/.test(t)) return;
        var c = sec.cloneNode(true); c.classList.add('open');
        Array.prototype.forEach.call(c.querySelectorAll('.shic,.chev,.pdesc,details.nota,.despbtn,button.lnk,details:not([open])'), function (x) { x.remove(); });
        if (/^Control lechero/.test(t)) {
          // solo el gráfico: sin tablas ni la leyenda de células somáticas
          Array.prototype.forEach.call(c.querySelectorAll('table,.scroll,details,p.cap'), function (x) { x.remove(); });
          Array.prototype.forEach.call(c.querySelectorAll('.clegend span'), function (x) { if (/CS/.test(x.textContent)) x.remove(); });
          Array.prototype.forEach.call(c.querySelectorAll('svg.bars .cs, svg.bars .csd, svg.bars line[stroke-dasharray], svg.bars .cs200'), function (x) { x.remove(); });
          Array.prototype.forEach.call(c.querySelectorAll('svg.bars text.lbl'), function (x) { if (x.textContent.trim() === '200') x.remove(); });
        } else {
          // historial reproductivo: solo la última lactancia
          var lacs = c.querySelectorAll('details.lac'); Array.prototype.forEach.call(lacs, function (x, k) { if (k > 0) x.remove(); else x.setAttribute('open', ''); });
        }
        c.style.cssText = 'margin:12px 0 0;border:1px solid #D9DDE0;border-radius:14px;padding:12px 14px;background:#fff'; d.appendChild(c);
      });
      var rp = state.rp || '', w = shHoja('Vaca ' + rp, '', '', d, 0);
      var tt = w.querySelector('.shcard > div'); if (tt) tt.remove(); // el encabezado de la ficha ya muestra la caravana
      shMandar([w], 'Ficha ' + rp);
    }
    // resumen de visita: los cuatro cuadros del Panel con su semáforo y los avisos
    function compartirPanel() {
      var main = $('#main') || document.querySelector('main'), pan = main && main.querySelector('.panel'); if (!pan) return;
      var d = document.createElement('div'), pres = main.querySelector('.pres');
      if (pres) d.appendChild(pres.cloneNode(true));
      var pc = pan.cloneNode(true); pc.style.marginTop = '10px'; d.appendChild(pc);
      shMandar([shHoja('Resumen de visita', 'Visita del ' + A.fmt(today()), '', d, 500)], 'Resumen de visita');
    }
    // marca de lo que solo ve el veterinario (opción A, nov 2026): etiqueta VET al lado del título; no sale en las imágenes
    var VTAG = '<span class="vtag">VET</span>';
    function soloVetCard(k) { return k === 'Lectura del tambo' || k === 'Proyección de guachera' || k === 'Tactos de la zafra' || k === 'Celos perdidos'; }
    // qué hay adentro de cada tarjeta o lista: una línea gris debajo del título
    var DESC = {
      'Partos': 'Vacas y vaquillonas, mes a mes', 'Salidas tempranas': 'Vendidas o muertas antes de los 60 días de paridas', 'Celos perdidos': 'Ciclo normal y celos no detectados entre servicios', 'Vacas por año': 'Ordeñe y vaca masa promedio, año a año', 'Calendario sanitario': 'El plan del año, mes a mes', 'sancal': 'El plan del año, mes a mes', 'Producción': 'Litros por vaca y días en leche del último control', 'Por rodeo': 'Animales y preñadas en cada rodeo', 'Reproducción de vaquillonas': 'Concepción, preñez y servicios por zafra', 'Ordeñe y secas': 'Cómo vinieron los últimos 12 meses',
      'Lectura del tambo': 'Lo que dicen los números, en palabras', 'Proyección de guachera': 'Terneras en la guachera, semana a semana', 'Partos por mes': 'Los partos que se vienen', 'Rodeo por mes': 'Ordeñe, secas y preparto que se vienen',
      'Tasas cada 21 días': 'Servicio y concepción de cada ciclo', 'Reproducción por lactancia': 'Servidas, concepción y preñez de 1ª a 4ª+', 'Evolución': 'La zafra en curso y las cerradas, lado a lado', 'Tactos de la zafra': 'Preñez de cada tacto de la temporada',
      'Índice del tambo': 'Las mejores y las peores vacas', 'Condición corporal': 'Al secado, al parto, a los 30 días y en la lactancia',
      'Últimos 12 meses': 'Litros y sólidos por vaca, mes a mes', 'Por lote': 'Litros y días en leche de cada lote', 'Mastitis': 'Casos, repetidos y cuándo aparecen', 'Curva de lactancia': 'Primíparas y multíparas según días en leche',
      'Top 5 del control': 'Las que más litros dieron', 'Cayeron más': 'Las que bajaron 20% o más', 'Por lactancia y por tercio': 'Litros según lactancia y días en leche',
      'tactarvq': 'Servidas sin tacto posterior', 'secar': 'Preñadas cerca del parto', 'partos': 'Partos probables de las próximas semanas', 'atrasados': 'Preñadas con el parto vencido hace más de 30 días',
      'venta': 'Las que cumplen tu criterio de venta', 'insem': 'Liquidación por número de servicio'
    };
    // en la ficha de la vaca las tarjetas tienen su propia descripción
    var DESC_FICHA = {
      'Control lechero': 'Litros de los últimos controles', 'Lactancias': 'Litros y sólidos de cada lactancia',
      'Historial reproductivo': 'Partos, servicios y tactos', 'Tactos de la zafra': 'Preñez de cada tacto de la temporada', 'Índice del tambo': 'Su lugar entre las vacas del tambo',
      'Identificación': 'Caravana, nacimiento y origen', 'Condición corporal': 'Cómo fue cambiando, con los partos marcados'
    };
    function descDe(k, ficha) {
      if (ficha) return DESC_FICHA[k] || '';
      if (k === 'tactar' || k === 'tactarvq') return 'Servidas hace ' + A.DX_MIN + ' días o más, sin tacto';
      if (/^Preñez de la zafra/.test(k)) return 'Preñez acumulada contra la zafra anterior';
      if (/^La vaca /.test(k)) return 'La línea de vida del tambo';
      return DESC[k] || '';
    }
    function plegarFicha(main, ficha) {
      Array.prototype.forEach.call(main.querySelectorAll('section.card'), function (sec) {
        if (sec.classList.contains('datos') || sec.classList.contains('fijo')) return;
        var h2 = sec.querySelector('h2'); if (!h2) return;
        var head = h2.parentNode === sec ? h2 : h2.closest('.ixhead') || h2;
        if (head.parentNode !== sec) return;
        var key = h2.textContent.split(' · ')[0].trim(), ds = descDe(key, ficha);
        // título + descripción en un bloque: el título sigue siendo el h2 de siempre
        if (head === h2) { var w = document.createElement('div'); sec.insertBefore(w, h2); var tb = document.createElement('div'); tb.className = 'pttl'; tb.appendChild(h2); w.appendChild(tb); head = w; }
        // índice: el título y la descripción quedan juntos, a la izquierda del número
        if (head !== h2 && !head.querySelector('.pttl')) { var tb2 = document.createElement('div'); tb2.className = 'pttl'; head.insertBefore(tb2, h2); tb2.appendChild(h2); }
        if (!ficha && esVet() && soloVetCard(key)) h2.insertAdjacentHTML('beforeend', ' ' + VTAG);
        if (ds) head.querySelector('.pttl').insertAdjacentHTML('beforeend', '<small class="pdesc">' + esc(ds) + '</small>');
        sec.classList.add('plg'); if (FICHA_AB[key]) sec.classList.add('open');
        head.classList.add('plgh'); head.setAttribute('role', 'button'); head.setAttribute('tabindex', '0'); head.setAttribute('aria-expanded', !!FICHA_AB[key]); head.dataset.plg = key;
        head.insertAdjacentHTML('beforeend', '<svg class="chev" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>');
      });
    }

    // las explicaciones largas (cómo se calcula cada cosa) quedan plegadas detrás de un botón
    function agruparPlegadas(main) {
      var cards = Array.prototype.filter.call(main.children, function (c) { return c.matches && c.matches('section.card.plg'); });
      var grupo = null, prev = null;
      cards.forEach(function (c) {
        if (!grupo || c.previousElementSibling !== prev) { grupo = document.createElement('div'); grupo.className = 'glist'; c.parentNode.insertBefore(grupo, c); }
        grupo.appendChild(c); prev = grupo;
      });
    }
    function plegarNotas(main) {
      Array.prototype.forEach.call(main.querySelectorAll('p.cap'), function (p) {
        if (p.closest('details.nota') || p.textContent.length < 160) return;
        var d = document.createElement('details'); d.className = 'nota';
        d.innerHTML = '<summary>Cómo se calcula</summary>';
        p.parentNode.insertBefore(d, p); d.appendChild(p);
      });
    }
    var LOGO_LIBRETA = '<svg viewBox="0 0 48 48" width="34" height="34" aria-hidden="true"><rect x="11" y="6" width="28" height="36" rx="3" fill="#F4D823"/><rect x="11" y="6" width="6" height="36" rx="2" fill="#C9A227"/><path d="M8 12h6M8 19h6M8 26h6M8 33h6" fill="none" stroke="#FFFFFF" stroke-width="2.2" stroke-linecap="round"/><rect x="21" y="14" width="13" height="3" rx="1.5" fill="#12274A"/><rect x="21" y="21" width="10" height="3" rx="1.5" fill="#12274A" opacity=".6"/><rect x="21" y="28" width="12" height="3" rx="1.5" fill="#12274A" opacity=".6"/></svg>';
    /* ----- pestaña Leche: último control lechero ----- */
    function solidos(c) { return c[2] >= 2 && c[2] <= 7 && c[3] >= 2 && c[3] <= 5.5 ? c[1] * (c[2] + c[3]) / 100 : null; }
    function controlLechero() {
      /* qué control mostrar (2/12/2026): se cuentan las vacas de cada fecha de control y las fechas separadas por hasta 7 días
         forman una ronda (en "todo el tambo" cada unidad puede controlar otro día). Una ronda vale si tiene al menos la mitad de
         las vacas de la ronda más grande del último año: así un control suelto o unas pocas vacas (p.ej. caravanas repetidas en
         otra unidad) no pasan a ser "el último control". Se usa la última ronda válida y se compara con la anterior válida. */
      var H = DB.hist || {}, cnt = {};
      DB.animales.forEach(function (a) { var h = H[a.rp]; if (h) h.ct.forEach(function (x) { if (x[1] > 0) cnt[x[0]] = (cnt[x[0]] || 0) + 1; }); });
      var fs = Object.keys(cnt).sort().reverse(), R = [], cur = null;
      // una fecha con muy pocas vacas al lado de un control grande (menos del 10%) no cuenta: son vacas sueltas
      fs = fs.filter(function (f) { var m = 0; fs.forEach(function (g) { if (Math.abs(A.diffDays(f, g)) <= 7 && cnt[g] > m) m = cnt[g]; }); return cnt[f] >= m * 0.1; });
      fs.forEach(function (f) {
        if (!cur || A.diffDays(cur.fin, f) > 7) { cur = { fin: f, ini: f, n: 0 }; R.push(cur); }
        cur.ini = f; cur.n += cnt[f];
      });
      var V = [];
      if (R.length) {
        var tope = 0; R.forEach(function (r) { if (A.diffDays(R[0].fin, r.fin) <= 365 && r.n > tope) tope = r.n; });
        var val = R.filter(function (r) { return r.n >= tope * 0.5; });
        var RL = val[0], RP = val[1] || null;
        var enR = function (x, r) { return r && x[0] >= r.ini && x[0] <= r.fin; };
        DB.animales.forEach(function (a) {
          var h = H[a.rp]; if (!h) return;
          var c = null, cp = null;
          h.ct.forEach(function (x) { if (enR(x, RL)) c = x; if (enR(x, RP)) cp = x; });
          if (!c || !(c[1] > 0)) return;
          var parto = null; h.pa.forEach(function (p) { if (p[0] <= c[0]) parto = p; });
          if (!parto) return;
          if (cp && cp[0] < parto[0]) cp = null; // el control anterior era de otra lactancia
          V.push({ a: a, del: A.diffDays(c[0], parto[0]), n: parto[1], lt: c[1], g: c[2], p: c[3], cs: c[4], sol: solidos(c), prev: cp });
        });
        return { fecha: RL.fin, ini: RL.ini, ant: RP ? RP.fin : null, antIni: RP ? RP.ini : null, V: V };
      }
      // libreta en Excel: último control de cada vaca, sin fechas
      DB.animales.forEach(function (a) { if ((a.cat === 'vaca' || !a.cat) && a.dLac != null && typeof (a.pr || [])[0] === 'number' && a.pr[0] > 0) V.push({ a: a, del: a.dLac, n: a.pN || 2, lt: a.pr[0], g: null, p: null, cs: null, sol: null, prev: null }); });
      return { fecha: null, ant: null, V: V };
    }
    /* rondas de control: en un tambo con varias unidades, cada unidad puede controlar en un día distinto (T1 el 15, T2 el 16).
       Los controles de unidades distintas separados por hasta 7 días forman una sola ronda: se suman vacas, litros y días en leche,
       y la ronda lleva la fecha de su último control. Devuelve { fecha: { v, l, d, nd } } como si fuera un control por fecha. */
    function rondasCtrl(C) {
      var L = C.slice().sort(function (x, y) { return x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0; }), R = [], cur = null;
      L.forEach(function (c) {
        if (!(c[2] > 0)) return;
        var u = c[1] == null ? 0 : c[1];
        if (!cur || A.diffDays(c[0], cur.ini) > 7 || cur.us[u]) { cur = { ini: c[0], f: c[0], us: {}, v: 0, l: 0, d: 0, nd: 0 }; R.push(cur); }
        cur.us[u] = 1; cur.f = c[0]; cur.v += c[2]; cur.l += c[3] || 0; if (c[4]) { cur.d += c[4] * c[2]; cur.nd += c[2]; }
      });
      var out = {}; R.forEach(function (r) { var x = out[r.f]; if (x) { x.v += r.v; x.l += r.l; x.d += r.d; x.nd += r.nd; } else out[r.f] = { v: r.v, l: r.l, d: r.d, nd: r.nd }; });
      return out;
    }
    function prom(l, f) { var s = 0, n = 0; l.forEach(function (x) { var v = f(x); if (v != null && !isNaN(v)) { s += v; n++; } }); return n ? s / n : null; }
    // evolución mensual del control lechero: últimos 12 meses vs año anterior vs promedio histórico del mismo mes
    function evolucion(med) {
      var C = (DB.ctrls || []).filter(function (c) { return !DB.sel || !DB.sel.length || DB.sel.indexOf(c[1]) >= 0; });
      if (C.length < 3) return null;
      var porFecha = rondasCtrl(C);
      var mes = {};
      Object.keys(porFecha).forEach(function (f) {
        var x = porFecha[f], k = f.slice(0, 7), m = mes[k] || (mes[k] = { s: 0, n: 0, v: 0, d: 0, nd: 0 });
        m.s += med === 'lv' ? x.l / x.v : med === 'lt' ? x.l : x.v; m.n++; m.v += x.v; m.d += x.d; m.nd += x.nd;
      });
      // el primer mes con registros suele estar incompleto: si tiene muchas menos vacas que el siguiente, no se usa
      var ks = Object.keys(mes).sort();
      if (ks.length > 1 && mes[ks[0]].v / mes[ks[0]].n < 0.7 * mes[ks[1]].v / mes[ks[1]].n) delete mes[ks[0]];
      var val = function (k) { return mes[k] ? mes[k].s / mes[k].n : null; };
      var delm = function (k) { return mes[k] && mes[k].nd ? mes[k].d / mes[k].nd : null; };
      var ult = Object.keys(mes).sort().pop(), y = +ult.slice(0, 4), m0 = +ult.slice(5, 7);
      var out = [], primer = null;
      for (var i = 11; i >= 0; i--) {
        var mm = m0 - i, yy = y; while (mm < 1) { mm += 12; yy--; }
        var k = yy + '-' + pad2(mm), ka = (yy - 1) + '-' + pad2(mm);
        // histórico: promedio del mismo mes en los años anteriores al año pasado, solo si hay 2 años o más (un año suelto no es un histórico)
        var hs = [], hk = []; Object.keys(mes).forEach(function (kk) { if (kk.slice(5) === pad2(mm) && kk < ka) { hs.push(val(kk)); hk.push(kk); } });
        if (hs.length >= 2) hk.forEach(function (kk) { if (!primer || kk < primer) primer = kk; });
        out.push({ label: A.MESES[mm - 1], anio: yy, cur: val(k), prev: val(ka), del: delm(k), hist: hs.length >= 2 ? hs.reduce(function (s, x) { return s + x; }, 0) / hs.length : null });
      }
      return { meses: out, desde: primer ? primer.slice(0, 4) : null };
    }
    function pad2(n) { return (n < 10 ? '0' : '') + n; }
    function evolChart(E, med) {
      var M = E.meses, W = 340, H = 210, ml = 36, mr = 8, mt = 12, mb = 30;
      var all = []; M.forEach(function (m) { [m.cur, m.prev, m.hist].forEach(function (v) { if (v != null) all.push(v); }); });
      var lo = Math.min.apply(null, all), hi = Math.max.apply(null, all), pad = (hi - lo) * 0.15 || hi * 0.1 || 1; lo = Math.max(0, lo - pad); hi += pad;
      var X = function (i) { return ml + i * (W - ml - mr) / 11; }, Y = function (v) { return H - mb - (v - lo) / (hi - lo) * (H - mt - mb); };
      var fmtY = function (v) { return med === 'lv' ? nf(v, 0) : med === 'lt' ? (v >= 1000 ? nf(v / 1000, 0) + ' mil' : nf(v)) : nf(v); };
      var s = '';
      for (var t = 0; t <= 4; t++) { var v = lo + (hi - lo) * t / 4; s += '<line class="lgrid" x1="' + ml + '" x2="' + (W - mr) + '" y1="' + Y(v).toFixed(1) + '" y2="' + Y(v).toFixed(1) + '"/><text class="mlbl" x="' + (ml - 5) + '" y="' + (Y(v) + 4).toFixed(1) + '" text-anchor="end">' + fmtY(v) + '</text>'; }
      M.forEach(function (m, i) { s += '<text class="mlbl" x="' + X(i).toFixed(1) + '" y="' + (H - mb + 15) + '" text-anchor="middle">' + m.label + '</text>'; if (m.label === 'ene' || i === 0) s += '<text class="myear" x="' + X(i).toFixed(1) + '" y="' + (H - 2) + '" text-anchor="middle">' + String(m.anio).slice(2) + '</text>'; });
      ['hist', 'prev', 'cur'].forEach(function (k) {
        var seg = [], segs = [];
        M.forEach(function (m, i) { if (m[k] != null) seg.push(X(i).toFixed(1) + ',' + Y(m[k]).toFixed(1)); else if (seg.length) { segs.push(seg); seg = []; } });
        if (seg.length) segs.push(seg);
        segs.forEach(function (sg) { s += sg.length > 1 ? '<polyline class="ev ' + k + '" points="' + sg.join(' ') + '"/>' : ''; if (k !== 'hist') sg.forEach(function (pt) { var c = pt.split(','); s += '<circle class="evp ' + k + '" cx="' + c[0] + '" cy="' + c[1] + '" r="' + (k === 'cur' ? 3.5 : 2.5) + '"/>'; }); });
      });
      var u = M[M.length - 1]; if (u.cur != null) s += '<text class="evv" x="' + (X(11) - 4) + '" y="' + (Y(u.cur) - 8).toFixed(1) + '" text-anchor="end">' + fmtY(u.cur) + '</text>';
      return '<svg class="mchart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Control lechero, últimos 12 meses comparados con el año anterior y el promedio histórico">' + s + '</svg>';
    }
    function evolHTML() {
      var med = state.evMed || 'lv', E = evolucion(med);
      if (!E) return DB.fuente === 'syscaw' ? '<section class="card"><h2>Últimos 12 meses</h2><p class="cap" style="margin:0">Para ver la evolución, volvé a cargar ' + (DB.origen === 'sigea' ? 'el respaldo de SIGEA' : DB.origen === 'dhm' ? 'el respaldo de DHM' : DB.origen === 'delpro' ? 'el respaldo de DelPro' : DB.origen === 'fosapp' ? 'el respaldo de FOSAPP' : 'el respaldo de SysCaw') + ' (Ajustes → Actualizar este tambo).</p></section>' : '';
      var nombre = { lv: 'Litros por vaca', lt: 'Litros totales del tambo', vo: 'Vacas en ordeñe' };
      var chips = '<div class="filters" role="group" aria-label="Medida">' + [['lv', 'L/vaca'], ['lt', 'Litros totales'], ['vo', 'Vacas']].map(function (c) { return '<button class="fchip" data-ev="' + c[0] + '" data-ctx="' + nombre[c[0]] + '" aria-pressed="' + (med === c[0]) + '">' + c[1] + '</button>'; }).join('') + '</div>';
      var hayH = E.meses.some(function (m) { return m.hist != null; }), hayD = E.meses.some(function (m) { return m.del != null; });
      var d = function (v) { return v == null ? '–' : med === 'lv' ? nf(v, 1) : nf(v); };
      var dif = function (a, b) { if (a == null || b == null || !b) return ''; var p = Math.round((a - b) / b * 100); return ' <small class="' + (p >= 0 ? 'up' : 'dn') + '">' + (p > 0 ? '+' : p < 0 ? '−' : '') + nf(Math.abs(p), 0) + '%</small>'; };
      var filas = E.meses.slice().reverse().map(function (m) { return '<tr><td>' + m.label + ' ' + String(m.anio).slice(2) + '</td><td>' + d(m.cur) + dif(m.cur, m.prev) + '</td>' + (hayD ? '<td>' + (m.del != null ? nf(m.del) : '–') + '</td>' : '') + '<td>' + d(m.prev) + '</td>' + (hayH ? '<td>' + d(m.hist) + '</td>' : '') + '</tr>'; }).join('');
      (function () {
        var uu = null; E.meses.forEach(function (m) { if (m.cur != null) uu = m; });
        if (!uu) { CLAVE['Últimos 12 meses'] = ''; return; }
        var pp = uu.prev != null && uu.prev ? (uu.cur - uu.prev) / uu.prev * 100 : null;
        CLAVE['Últimos 12 meses'] = uu.label.replace(/^./, function (c) { return c.toUpperCase(); }) + ' ' + uu.anio + ': ' + d(uu.cur) + (med === 'lv' ? ' L' : '') + (pp != null ? ' (' + (pp >= 0 ? '+' : '−') + nf(Math.abs(pp), 0) + '% vs año anterior)' : '');
      })();
      return '<section class="card"><h2>Últimos 12 meses</h2>' + chips +
        '<div class="mleg"><span><i class="ecur"></i>Últimos 12 meses</span><span><i class="eprev"></i>Año anterior</span>' + (hayH ? '<span><i class="ehist"></i>Promedio histórico' + (E.desde ? ' (desde ' + E.desde + ')' : '') + '</span>' : '') + '</div>' +
        evolChart(E, med) +
        '<table class="tbl ptbl"><thead><tr><th>Mes</th><th>Este año</th>' + (hayD ? '<th>DEL</th>' : '') + '<th>Año ant.</th>' + (hayH ? '<th>Histórico</th>' : '') + '</tr></thead><tbody>' + filas + '</tbody></table>' +
        '<p class="cap">' + nombre[med] + (DB.origen === 'delpro' ? ' según la producción diaria de cada vaca en DelPro (medidores), resumida por semana; el mes es el promedio de sus semanas.' : ' según el control lechero de ' + SRC() + '; si hay más de un control en el mes, se promedian.') + ' El % compara con el mismo mes del año anterior.' + (hayD ? ' DEL: días en leche promedio de las vacas en ordeñe en el control de este año.' : '') + ' Histórico: promedio del mismo mes en los años anteriores al año pasado; aparece cuando hay 2 años o más para promediar.</p></section>';
    }
    /* ----- curvas de lactancia por mes de parto (primíparas y multíparas) ----- */
    var CLC = { k: null, r: null };
    // SysCaw trae los promedios armados con todo el historial; las otras bases (o respaldos viejos) se arman con los controles de la libreta
    function curvasTambo() {
      var k = (DB.guardada || 0) + '|' + (DB.sel ? DB.sel.join(',') : '');
      if (CLC.k === k) return CLC.r;
      // promedios armados al leer el respaldo; los de una versión anterior (sin 'v|4') no se usan: se vuelve a la libreta
      var C = DB.curvas && DB.curvas['v|4'] ? DB.curvas : null, desdeLib = false, viejos = !!(DB.curvas && !C);
      if (!C || !Object.keys(C).length) {
        C = {}; desdeLib = true;
        if (root.SysCaw && root.SysCaw.curvaLact) {
          var pend = [], ref = DB.fecha || today();
          infLista().forEach(function (x) {
            var la = {}; (x.h.la || []).forEach(function (l) { la[l[0]] = l; });
            var pa = x.h.pa.filter(function (p) { return p[1] > 0; }).map(function (p) {
              var l = la[p[1]], L = l && l[1] > 0 ? l[1] : null, ok = l && l[3] >= 2 && l[3] <= 7 && l[4] >= 2 && l[4] <= 5.5;
              return { f: p[0], n: p[1], cierre: p[5] || null, baja: x.a.bFecha || null, pp: x.a.partoProb && x.a.partoProb > p[0] ? x.a.partoProb : null, sec: (DB.config && DB.config.secado) || A.SECADO, L: L, L305: l && l[2] > 0 ? l[2] : null, sol: ok && L ? L * (l[3] + l[4]) / 100 : null };
            });
            var ct = (x.h.ct || []).map(function (c) { return [c[0], c[1], 0, c[2] || null, c[3] || null]; });
            if (pa.length && ct.length) root.SysCaw.curvaLact(C, pa, ct, function (f) { var u = unidadEn(x, f); return u == null ? 0 : u; }, ref, pend);
          });
          root.SysCaw.curvaProy(C, pend);
        }
      }
      var L = Object.keys(C).filter(function (key) { if (!/^\d{4}-\d{2}\|/.test(key)) return false; var u = key.split('|')[2]; return enSel(+u) || enSel(u); }).map(function (key) { var q = key.split('|'); return { m: q[0], g: +q[1], d: C[key] }; });
      CLC = { k: k, r: { L: L, desdeLib: desdeLib, desde: L.reduce(function (a, x) { return !a || x.m < a ? x.m : a; }, '') } };
      return CLC.r;
    }
    function clSuma(lista) {
      var r = { n: 0, pk: 0, pn: 0, pd: 0, s: [], c: [], t: 0, tn: 0, gs: 0, gn: 0, e: 0, en: 0, es: 0, esn: 0, cs: 0, cn: 0 };
      lista.forEach(function (x) { var d = x.d; r.n += d.n; r.pk += d.pk; r.pn += d.pn; r.pd += d.pd; ['t', 'tn', 'gs', 'gn', 'e', 'en', 'es', 'esn', 'cs', 'cn'].forEach(function (q) { r[q] += d[q] || 0; }); for (var b = 0; b < 12; b++) { if (d.c[b]) { r.s[b] = (r.s[b] || 0) + d.s[b]; r.c[b] = (r.c[b] || 0) + d.c[b]; } } });
      return r;
    }
    function clTramo(r, b0, b1) { var s = 0, c = 0; for (var b = b0; b <= b1; b++) { if (r.c[b]) { s += r.s[b]; c += r.c[b]; } } return c >= 5 ? s / c : null; }
    function clChart(series) {
      var W = 340, H = 200, ml = 30, mr = 8, mt = 10, mb = 28, all = [];
      series.forEach(function (S) { for (var b = 0; b < 12; b++) if (S.r.c[b] >= 5) all.push(S.r.s[b] / S.r.c[b]); });
      if (!all.length) return '';
      var lo = Math.max(0, Math.floor(Math.min.apply(null, all) / 5) * 5), hi = Math.ceil(Math.max.apply(null, all) / 5) * 5; if (hi - lo < 10) lo = Math.max(0, hi - 10);
      var paso = hi - lo > 30 ? 10 : 5;
      var X = function (b) { return ml + b * (W - ml - mr) / 11; }, Y = function (v) { return H - mb - (v - lo) / (hi - lo) * (H - mt - mb); }, s = '';
      for (var v = lo; v <= hi; v += paso) s += '<line class="lgrid" x1="' + ml + '" x2="' + (W - mr) + '" y1="' + Y(v).toFixed(1) + '" y2="' + Y(v).toFixed(1) + '"/><text class="mlbl" x="' + (ml - 5) + '" y="' + (Y(v) + 4).toFixed(1) + '" text-anchor="end">' + v + '</text>';
      for (var b = 1; b < 12; b += 2) s += '<text class="mlbl" x="' + (b === 11 ? W - mr : X(b)).toFixed(1) + '" y="' + (H - mb + 15) + '" text-anchor="' + (b === 11 ? 'end' : 'middle') + '">' + ((b + 1) * 25) + '</text>';
      s += '<text class="myear" x="' + (W - mr) + '" y="' + (H - 2) + '" text-anchor="end">días en leche</text>';
      series.forEach(function (S) {
        var seg = [], segs = [];
        for (var b = 0; b < 12; b++) { if (S.r.c[b] >= 5) seg.push([X(b), Y(S.r.s[b] / S.r.c[b]), S.r.s[b] / S.r.c[b], S.r.c[b], b]); else if (seg.length) { segs.push(seg); seg = []; } }
        if (seg.length) segs.push(seg);
        segs.forEach(function (sg) {
          if (sg.length > 1) s += '<polyline class="clp" style="stroke:' + S.col + (S.dash ? ';stroke-dasharray:5 4' : '') + '" points="' + sg.map(function (p) { return p[0].toFixed(1) + ',' + p[1].toFixed(1); }).join(' ') + '"/>';
          sg.forEach(function (p) { s += '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="' + (S.dash ? 2.5 : 3) + '" style="fill:' + S.col + '"><title>' + S.nom + ', ' + (p[4] * 25 + 1) + ' a ' + ((p[4] + 1) * 25) + ' días: ' + nf(p[2], 1) + ' L (' + p[3] + ' lact.)</title></circle>'; });
        });
      });
      return '<svg class="mchart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Curva de lactancia: litros por día según días en leche">' + s + '</svg>';
    }
    var CL_PER = [['12', 'Este año'], ['24', 'Año anterior'], ['h', 'Histórico']];
    function curvasHTML() {
      if (!document.getElementById('clCss')) { var st = document.createElement('style'); st.id = 'clCss'; st.textContent = ':root{--cl1:#C9A227;--cl2:#12274A;--clm:#0E7C86}@media (prefers-color-scheme:dark){:root{--cl1:#E3B84A;--cl2:#7FA8EE;--clm:#5FD0D8}}.clp{fill:none;stroke-width:2.5;stroke-linejoin:round;stroke-linecap:round}.cltbl{font-size:14px}.cltbl th,.cltbl td{padding-left:4px;padding-right:4px}.cltbl td small{color:var(--muted);font-weight:600}.cltbl tr[data-clmes]{cursor:pointer}.cltbl tr.on td{background:color-mix(in srgb,var(--clm) 16%,transparent)}.clclave{margin:6px 0 0;font-size:14px;color:var(--ink);line-height:1.45}.cltbl td:first-child{white-space:nowrap}.cltbl td:first-child small{font-size:11px}.cltbl tr.clvac td,.cltbl tr.clpoco td{color:var(--muted)}.cltbl tr.clpoco td b{color:var(--muted)}.cltbl th small{font-weight:600}'; document.head.appendChild(st); }
      var T = curvasTambo(); if (!T.L.length) return '';
      var per = state.clPer || '12', g = state.clG || 2, ref = (DB.fecha || today()).slice(0, 7);
      var mesesAtras = function (n) { var y = +ref.slice(0, 4), m = +ref.slice(5, 7) - n; while (m < 1) { m += 12; y--; } return y + '-' + pad2(m); };
      // Este año: partos de los últimos 12 meses (en curso, estimadas); Año anterior: de 13 a 24 meses atrás (terminadas); Histórico: todo
      var desde = per === 'h' ? '0000' : per === '24' ? mesesAtras(23) : mesesAtras(11), hasta = per === '24' ? mesesAtras(12) : ref;
      var L = T.L.filter(function (x) { return x.m >= desde && x.m <= hasta; });
      var P1 = clSuma(L.filter(function (x) { return x.g === 1; })), P2 = clSuma(L.filter(function (x) { return x.g === 2; }));
      var col1 = 'var(--cl1)', col2 = 'var(--cl2)', colM = 'var(--clm)';
      var ser = [{ r: P2, col: col2, nom: 'Multíparas' }, { r: P1, col: col1, nom: 'Primíparas' }], mesSel = state.clMes || null;
      var Lg = L.filter(function (x) { return x.g === g; });
      var porMes = []; for (var m = 1; m <= 12; m++) { var mm = pad2(m); porMes.push({ m: m, r: clSuma(Lg.filter(function (x) { return x.m.slice(5, 7) === mm; })) }); }
      // 12 meses: en orden, del mes más viejo al más nuevo, con el año
      var filasMes = porMes;
      if (per !== 'h') { filasMes = []; for (var q = 11; q >= 0; q--) { var km = mesesAtras(q + (per === '24' ? 12 : 0)); filasMes.push({ m: +km.slice(5, 7), y: km.slice(2, 4), r: porMes[+km.slice(5, 7) - 1].r }); } }
      if (mesSel) { var rs = porMes[mesSel - 1].r; if (rs.n) ser.push({ r: rs, col: colM, nom: 'Partos de ' + A.MESES[mesSel - 1] + ' (' + (g === 1 ? 'prim.' : 'mult.') + ')', dash: true }); }
      var clG = function (nom, r) { return r.pn >= 3 ? nom + ': pico promedio por vaca ' + (r.pk / r.pn).toFixed(1).replace('.', ',') + ' L a los ' + nf(r.pd / r.pn, 0) + ' días' : ''; };
      CLAVE['Curva de lactancia'] = [clG('Multíparas', P2), clG('Primíparas', P1)].filter(Boolean).join('\n');
      var h = '<section class="card"><h2>Curva de lactancia</h2>' +
        '<div class="filters" role="group" aria-label="Período de partos">' + CL_PER.map(function (c) { return '<button class="fchip" data-clper="' + c[0] + '" aria-pressed="' + (per === c[0]) + '">' + c[1] + '</button>'; }).join('') + '</div>' +
        '<div class="mleg"><span><i style="background:' + col2 + '"></i>Multíparas · ' + nf(P2.n) + '</span><span><i style="background:' + col1 + '"></i>Primíparas · ' + nf(P1.n) + '</span>' + (mesSel && porMes[mesSel - 1].r.n ? '<span><i style="background:transparent;border-top:2px dashed ' + colM + ';border-radius:0;height:0;margin-top:5px"></i>Partos de ' + A.MESES[mesSel - 1] + '</span>' : '') + '</div>' +
        clChart(ser) + (CLAVE['Curva de lactancia'] ? '<p class="clclave">' + CLAVE['Curva de lactancia'].split('\n').map(esc).join('<br>') + '</p>' : '');
      var pico = function (r) { return r.pn >= 3 ? (r.pk / r.pn).toFixed(1).replace('.', ',') : '–'; };
      var tot = clSuma(Lg), est = per === '12';
      // sólidos: solo si la mayoría de las lactancias con total tienen análisis regulares (4 controles o más con grasa y proteína)
      var conSol = est ? tot.tn + tot.en >= 5 && (tot.gn + tot.esn) / (tot.tn + tot.en) >= 0.5 : tot.tn >= 5 && tot.gn / tot.tn >= 0.5;
      // Lact. = lactancias con las que se calculan litros y sólidos; con menos de 10 la fila va en gris
      var nL = function (r) { return r.tn + (est ? r.en : 0); };
      var litros = function (r) { var n = nL(r); return n ? nf((r.t + (est ? r.e : 0)) / n) : '–'; };
      var solidos = function (r) { var n = r.gn + (est ? r.esn : 0); return n >= 3 ? nf((r.gs + (est ? r.es : 0)) / n) : '–'; };
      h += '<h3 class="vh3">Por mes de parto</h3><div class="filters" role="group" aria-label="Lactancia">' + [[2, 'Multíparas'], [1, 'Primíparas']].map(function (c) { return '<button class="fchip" data-clg="' + c[0] + '" aria-pressed="' + (g === c[0]) + '">' + c[1] + '</button>'; }).join('') + '</div>' +
        '<table class="tbl cltbl"><thead><tr><th>Parto</th><th>Lact.</th><th>Pico</th><th>Litros 305 d' + (est ? ' <small>(est.)</small>' : '') + '</th>' + (conSol ? '<th>Kg sólidos' + (est ? ' <small>(est.)</small>' : '') + '</th>' : '') + '</tr></thead><tbody>' +
        filasMes.map(function (x) {
          var nomM = A.MESES[x.m - 1] + (x.y ? ' <small>' + x.y + '</small>' : '');
          if (!x.r.n) return '<tr class="clvac"><td>' + nomM + '</td><td>0</td><td colspan="' + (conSol ? 3 : 2) + '"></td></tr>';
          var cls = [mesSel === x.m ? 'on' : '', nL(x.r) < 10 ? 'clpoco' : ''].filter(Boolean).join(' ');
          return '<tr data-clmes="' + x.m + '"' + (cls ? ' class="' + cls + '"' : '') + '><td><b>' + nomM + '</b></td><td>' + nf(nL(x.r)) + '</td><td>' + pico(x.r) + '</td><td>' + litros(x.r) + '</td>' + (conSol ? '<td>' + solidos(x.r) + '</td>' : '') + '</tr>';
        }).join('') +
        '<tr class="sep tot"><td><b>Total</b></td><td><b>' + nf(nL(tot)) + '</b></td><td>' + pico(tot) + '</td><td><b>' + litros(tot) + '</b></td>' + (conSol ? '<td><b>' + solidos(tot) + '</b></td>' : '') + '</tr></tbody></table>';
      h += '<p class="cap">Lactancias de las vacas que parieron ' + (function () { var mn = function (k) { return A.MESES[+k.slice(5, 7) - 1] + ' ' + k.slice(0, 4); }; return per === 'h' ? 'desde ' + mn(T.desde) : per === '24' ? 'entre ' + mn(desde) + ' y ' + mn(hasta) + ' (el año anterior: lactancias que ya terminaron)' : 'en los últimos 12 meses, de ' + mn(desde) + ' a ' + mn(ref) + ' (este año: lactancias en curso)'; })() +
        ', con al menos un control lechero. Lact.: las lactancias con las que se calculan los litros y los sólidos (las que llegaron a 305 días o se secaron antes' + (est ? ', y las que están en curso, estimadas' : '') + '); en gris, los meses con menos de 10. Primíparas: 1ª lactancia; multíparas: 2ª o más. La curva es el promedio de litros por día en los controles, cada 25 días en leche; un punto se muestra con 5 lactancias o más. ' +
        'Pico: el promedio del pico de cada vaca (su control más alto hasta los 120 días; los días al pico están debajo del gráfico), como en el control lechero. Por eso es más alto que el punto más alto de la curva: cada vaca pica en un día distinto y al promediar por tramo la curva se achata. Cuentan las vacas con controles antes de los 60 días y después de los 90 (las recién paridas todavía no llegaron al pico). ' +
        'Litros 305 d: como en el control lechero (ICAR), los primeros 305 días según ' + SRC() + ', o el total real si la vaca se secó antes' + (est ? '; este año casi ninguna terminó, así que las que están en curso se <b>estiman</b> con la curva del propio tambo (su nivel en los controles que ya tiene, con la forma de la curva promedio) hasta su secado probable: las preñadas, hasta el parto probable menos los días de secado; las vacías, hasta los 305 días' : '') + '. ' +
        (tot.cn ? '<b>' + nf(tot.cn) + ' lactancias terminaron antes de los 305 días por venta o muerte</b>, con ' + nf(tot.cs / tot.cn) + ' L de promedio: no entran en la columna, porque reflejan el descarte y no la producción. ' : '') +
        'Kg sólidos: litros a 305 días × el % de grasa + proteína de los controles de cada vaca, en lactancias con 4 análisis o más' + (est ? ' (las en curso, con los que ya tienen)' : '') + (conSol ? '' : ' (en este tambo hay pocos, por eso no se muestra la columna)') + '. Debajo de cada valor, cuántas lactancias entran. Tocá un mes para ver su curva.' +
        (T.desdeLib && (DB.origen || 'syscaw') === 'syscaw' ? ' <b>Para el histórico completo, volvé a cargar el respaldo de SysCaw</b>: ahora solo están los controles de la lactancia actual y la anterior de cada vaca.' : T.desdeLib ? ' Con esta base solo están los controles de la lactancia actual y la anterior de cada vaca.' : '') + '</p>';
      return h + '</section>';
    }
    /* Control: curva del tambo (promedio de litros cada 30 días en leche, primíparas y multíparas, con la franja de 20 a 60 días)
       y la lista de las vacas que dan 25% o más por debajo de lo esperado. Tocar un punto de la curva muestra las vacas de ese tramo */
    var CTL_PASO = 30;
    function ctlGrupo(v) { return v.n === 1 ? 1 : 2; }
    function ctlTramos(V) {
      var R = { 1: [], 2: [] };
      [1, 2].forEach(function (g) {
        for (var d0 = 0; d0 < 900; d0 += CTL_PASO) {
          var w = V.filter(function (v) { return ctlGrupo(v) === g && v.del >= d0 && v.del < d0 + CTL_PASO; });
          if (w.length >= 5) R[g].push({ d0: d0, lt: prom(w, function (v) { return v.lt; }), n: w.length });
        }
      });
      return R;
    }
    // lo esperado para una vaca: la mediana de las de su misma lactancia (1ª, 2ª o 3ª y más) con ±30 días en leche.
    // Si ahí hay menos de 8 vacas, se compara con todas las multíparas (2ª y más); con menos de 8, no se calcula
    function ctlLac(v) { return v.n === 1 ? 1 : v.n === 2 ? 2 : 3; }
    function ctlEsperado(V, v) {
      var med = function (f) {
        var w = V.filter(function (x) { return f(x) && Math.abs(x.del - v.del) <= 30; }).map(function (x) { return x.lt; }).sort(function (a, b) { return a - b; });
        return w.length >= 8 ? w[Math.floor(w.length / 2)] : null;
      };
      var e = med(function (x) { return ctlLac(x) === ctlLac(v); });
      if (e == null && v.n > 1) e = med(function (x) { return x.n > 1; });
      return e;
    }
    // límite de días en leche para la curva y la lista (se guarda por tambo): las pocas vacas con muchos días no estiran el gráfico
    var CTL_MAXS = [100, 200, 305, 0];
    function ctlMax() { var m = +(getP('ctlmax') || 305); return CTL_MAXS.indexOf(m) >= 0 ? m : 305; }
    function ctlGrafHTML(V0) {
      if (!V0 || V0.length < 10 || V0.some(function (v) { return v.del == null; })) return '';
      var MX = ctlMax(), V = MX ? V0.filter(function (v) { return v.del <= MX; }) : V0, fuera = V0.length - V.length;
      var chips = '<div class="secsel" aria-label="Días en leche"><span>Hasta</span>' + CTL_MAXS.map(function (n) { return '<button class="fchip plain" data-ctlmax="' + n + '" data-ctx="' + (n ? 'Hasta ' + n + ' días en leche' : 'Todos los días en leche') + '" aria-pressed="' + (MX === n) + '">' + (n || 'Todos') + '</button>'; }).join('') + '</div>';
      if (V.length < 10) return '<section class="card fijo ctlgraf"><h2>Curva del tambo</h2>' + chips + '<p class="hint" style="margin:0">Hay menos de 10 vacas hasta ' + MX + ' días en leche.</p></section>';
      var R = ctlTramos(V); if (R[1].length + R[2].length < 2) return '<section class="card fijo ctlgraf"><h2>Curva del tambo</h2>' + chips + '<p class="hint" style="margin:0">No hay tramos con 5 vacas o más.</p></section>';
      var W = 340, H = 240, L = 34, R_ = 10, T = 24, B = 32;
      var ult = Math.max.apply(null, R[1].concat(R[2]).map(function (t) { return t.d0 + CTL_PASO; }));
      var xm = MX || Math.max(300, Math.ceil(ult / 100) * 100);
      var ym = Math.max(30, Math.ceil((Math.max.apply(null, R[1].concat(R[2]).map(function (t) { return t.lt; })) + 3) / 10) * 10);
      var X = function (d) { return (L + (W - L - R_) * d / xm).toFixed(1); }, Y = function (l) { return (T + (H - T - B) * (1 - l / ym)).toFixed(1); };
      var g = '<rect x="' + X(20) + '" y="' + T + '" width="' + (X(60) - X(20)).toFixed(1) + '" height="' + (H - T - B) + '" fill="#2EC4B6" fill-opacity=".12"/>' +
        '<text x="' + ((+X(20) + +X(60)) / 2).toFixed(1) + '" y="' + (H - B - 6) + '" text-anchor="middle" fill="#13877C" font-weight="700">20–60</text>', l, d;
      for (l = 0; l <= ym; l += 10) g += '<line x1="' + L + '" x2="' + (W - R_) + '" y1="' + Y(l) + '" y2="' + Y(l) + '" stroke="var(--line)" stroke-width="1"/><text x="' + (L - 6) + '" y="' + (+Y(l) + 4) + '" text-anchor="end">' + l + '</text>';
      for (d = 0; d <= xm; d += (xm <= 200 ? 50 : 100)) g += '<text x="' + X(d) + '" y="' + (H - 14) + '" text-anchor="middle">' + d + '</text>';
      g += '<text x="' + (L - 6) + '" y="12" text-anchor="end" dx="22">litros</text><text x="' + (W - R_) + '" y="' + (H - 1) + '" text-anchor="end">días en leche</text>';
      var COL = { 1: '#C9A227', 2: '#12274A' };
      [1, 2].forEach(function (gr) {
        var P = R[gr]; if (!P.length) return;
        // la línea se corta donde faltan tramos (por ejemplo, entre dos pariciones)
        var dd = ''; P.forEach(function (t, i) { dd += (i && t.d0 - P[i - 1].d0 === CTL_PASO ? 'L' : 'M') + X(t.d0 + CTL_PASO / 2) + ' ' + Y(t.lt) + ' '; });
        g += '<path d="' + dd + '" fill="none" stroke="' + COL[gr] + '" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>';
      });
      [1, 2].forEach(function (gr) {
        R[gr].forEach(function (t) { g += '<circle class="pt" data-ctlb="' + gr + '|' + t.d0 + '" cx="' + X(t.d0 + CTL_PASO / 2) + '" cy="' + Y(t.lt) + '" r="3.6" fill="' + COL[gr] + '"/>'; });
      });
      var leg = (R[1].length ? '<span><i style="background:' + COL[1] + '"></i>Primíparas</span>' : '') + (R[2].length ? '<span><i style="background:' + COL[2] + '"></i>Multíparas</span>' : '');
      var curva = '<section class="card fijo ctlgraf"><h2>Curva del tambo</h2><div class="ctlleg">' + leg + '</div>' + chips +
        '<svg class="ctlsvg" data-ctlsvg="1" viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="Promedio de litros cada 30 días en leche, primíparas y multíparas">' + g + '<circle class="ctlmark" r="9" cx="-20" cy="-20"/></svg>' +
        '<p class="cap" style="margin-top:6px">Promedio de litros cada 30 días en leche, en el último control. Tocá un punto para ver esas vacas.' + (fuera ? ' Quedan afuera ' + nf(fuera) + (fuera === 1 ? ' vaca' : ' vacas') + ' con más de ' + MX + ' días.' : '') + '</p></section><div class="ctlsel"></div>';
      // por debajo de lo esperado
      var bajo = [];
      V.forEach(function (v) { var e = ctlEsperado(V, v); if (e && v.lt < e * 0.75) bajo.push({ v: v, e: e, f: 1 - v.lt / e }); });
      bajo.sort(function (a, b) { return b.f - a.f; });
      var fila = function (x) { return rowHTML(x.v.a, { right: '<span class="when late">' + nf(x.v.lt, 1) + ' L</span>', sub: esc(x.v.del + ' días · ' + (x.v.n === 1 ? '1ª' : x.v.n + 'ª') + ' lactancia · esperado ' + nf(x.e, 0) + ' L') }); };
      var lista = '<section class="card fijo"><h2>Por debajo de lo esperado · ' + nf(bajo.length) + (bajo.length === 1 ? ' vaca' : ' vacas') + '</h2>' +
        '<p class="cap" style="margin:0 0 8px">Dan 25% o más menos que la vaca del medio de su misma lactancia (1ª, 2ª o 3ª y más) con días en leche parecidos (30 días antes o después)' + (MX ? ', hasta ' + MX + ' días en leche' : '') + '. Ordenadas por cuánto les falta en %: primero la que está más lejos de lo esperado.</p>' +
        (bajo.length ? bajo.slice(0, 10).map(fila).join('') + (bajo.length > 10 ? '<div class="ctlmas" hidden>' + bajo.slice(10).map(fila).join('') + '</div><button class="lnk" data-ctlmas="1" style="display:block;margin:10px 0 0">Ver las ' + nf(bajo.length) + '</button>' : '') : '<p class="hint">Ninguna vaca está tan por debajo.</p>') + '</section>';
      return curva + lista + '<style>.ctlleg{display:flex;flex-wrap:wrap;gap:6px 14px;margin:2px 0 8px;font-size:13px;color:var(--muted)}.ctlleg span{display:inline-flex;align-items:center;gap:6px}.ctlleg i{width:14px;height:3px;border-radius:2px;display:inline-block}' +
        '.ctlsvg{display:block;font-size:11px;fill:var(--muted);cursor:pointer;-webkit-tap-highlight-color:transparent;touch-action:manipulation}.ctlmark{fill:none;stroke:#2EC4B6;stroke-width:2.5;pointer-events:none}.ctlsel>.card{border-color:#2EC4B6}</style>';
    }
    // el toque elige el punto más cercano de la curva
    function ctlToque(svg, e) {
      var ctm = svg.getScreenCTM(); if (!ctm) return;
      var pt = svg.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY; pt = pt.matrixTransform(ctm.inverse());
      var lim = 40 * 340 / (svg.getBoundingClientRect().width || 340), mejor = null, md = lim * lim;
      Array.prototype.forEach.call(svg.querySelectorAll('[data-ctlb]'), function (c) {
        var dx = c.cx.baseVal.value - pt.x, dy = c.cy.baseVal.value - pt.y, d = dx * dx + dy * dy;
        if (d < md) { md = d; mejor = c; }
      });
      if (!mejor) return;
      var m = svg.querySelector('.ctlmark'); m.setAttribute('cx', mejor.getAttribute('cx')); m.setAttribute('cy', mejor.getAttribute('cy'));
      var q = mejor.getAttribute('data-ctlb').split('|'), gr = +q[0], d0 = +q[1];
      var V = controlLechero().V.filter(function (v) { return ctlGrupo(v) === gr && v.del >= d0 && v.del < d0 + CTL_PASO; }).sort(function (a, b) { return a.lt - b.lt; });
      var box = svg.closest('.ctlgraf').nextElementSibling; if (!box || !box.classList.contains('ctlsel')) return;
      box.innerHTML = '<section class="card"><h2>' + (gr === 1 ? 'Primíparas' : 'Multíparas') + ' de ' + d0 + ' a ' + (d0 + CTL_PASO) + ' días · ' + V.length + ' vacas</h2>' +
        '<p class="cap" style="margin:0 0 8px">Promedio ' + nf(prom(V, function (v) { return v.lt; }), 1) + ' L. De menos a más litros.</p>' +
        (function () { var f = function (v) { return rowHTML(v.a, { right: '<span class="when">' + nf(v.lt, 1) + ' L</span>', sub: esc(v.del + ' días · ' + (v.n === 1 ? '1ª' : v.n + 'ª') + ' lactancia') }); };
          return V.slice(0, 10).map(f).join('') + (V.length > 10 ? '<div class="ctlmas" hidden>' + V.slice(10).map(f).join('') + '</div><button class="lnk" data-ctlmas="1" style="display:block;margin:10px 0 0">Ver las ' + V.length + '</button>' : ''); })() + '</section>';
      box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    function lecheHTML() {
      var C = controlLechero(), V = C.V;
      if (!V.length) { var ev0 = evolHTML() + curvasHTML(); return '<h1 class="ptitle">Leche</h1>' + (evolHTML() ? '<p class="grp">Evolución</p><div class="glist">' + ev0 + '</div>' : curvasHTML() + '<section class="card"><p class="hint" style="margin:0">Este respaldo no trae controles lecheros.</p></section>'); }
      var lt = prom(V, function (v) { return v.lt; }), sol = prom(V, function (v) { return v.sol; });
      var conPrev = V.filter(function (v) { return v.prev && v.prev[1] > 0; });
      var dif = conPrev.length ? prom(conPrev, function (v) { return v.lt - v.prev[1]; }) : null;
      var cuadro = function (n, l, x) { return '<div><b>' + n + '</b><span>' + l + '</span>' + (x ? '<small>' + x + '</small>' : '') + '</div>'; };
      var res = '<section class="card fijo ctl"><h2>' + (C.fecha ? (C.ini && C.ini !== C.fecha ? 'Controles del ' + A.fmt(C.ini).slice(0, 5) + ' al ' + A.fmt(C.fecha) : 'Control del ' + A.fmt(C.fecha)) : 'Último control') + '</h2>' +
        (C.ant ? '<p class="ctlsub">' + (C.antIni && C.antIni !== C.ant ? 'Comparado con los del ' + A.fmt(C.antIni).slice(0, 5) + ' al ' : 'Comparado con el del ') + A.fmt(C.ant).slice(0, 5) + '</p>' : '') + '<div class="ctlg">' +
        cuadro(nf(lt, 1) + ' L', 'litros por vaca', dif != null ? '<em class="' + (dif >= 0 ? 'up' : 'dn') + '">' + (dif >= 0 ? '+' : '−') + nf(Math.abs(dif), 1) + ' L</em>' : '') +
        (sol != null ? cuadro(nf(sol, 2) + ' kg', 'sólidos por vaca', nf(prom(V, function (v) { return v.sol != null ? v.g : null; }), 2) + '% G · ' + nf(prom(V, function (v) { return v.sol != null ? v.p : null; }), 2) + '% P') : '') +
        cuadro(nf(prom(V, function (v) { return v.del; })), 'días en leche, prom.') + cuadro(nf(V.length), 'vacas controladas') + '</div></section>';
      var grupo = function (l) { return '<td>' + nf(l.length) + '</td><td>' + nf(prom(l, function (v) { return v.lt; }), 1) + '</td><td>' + (sol != null ? nf(prom(l, function (v) { return v.sol; }), 2) : '–') + '</td>'; };
      var filas = [['1ª lactancia', function (v) { return v.n === 1; }], ['2ª lactancia', function (v) { return v.n === 2; }], ['3ª o más', function (v) { return v.n >= 3; }], ['0 a 100 días', function (v) { return v.del <= 100; }], ['101 a 200 días', function (v) { return v.del > 100 && v.del <= 200; }], ['Más de 200 días', function (v) { return v.del > 200; }]].map(function (f, i) {
        var l = V.filter(f[1]); return l.length ? '<tr' + (i === 3 ? ' class="sep"' : '') + '><td>' + f[0] + '</td>' + grupo(l) + '</tr>' : '';
      }).join('');
      var tabla = '<section class="card"><h2>Por lactancia y por tercio</h2><table class="tbl"><thead><tr><th></th><th>Vacas</th><th>L/vaca</th><th>Kg sól.</th></tr></thead><tbody>' + filas + '</tbody></table></section>';
      // por lote: el lote (rodeo) de cada vaca según el respaldo, con el último control
      var LT = {}; V.forEach(function (v) { var k = v.a.rod || 'Sin lote'; (LT[k] = LT[k] || []).push(v); });
      var lks = Object.keys(LT).sort(function (x, y) { return x === 'Sin lote' ? 1 : y === 'Sin lote' ? -1 : x.localeCompare(y, 'es', { numeric: true }); });
      var porLote = lks.length > 1 ? (function () {
        var fl = function (nom, l, cls) {
          var cp = l.filter(function (v) { return v.prev && v.prev[1] > 0; }), d = cp.length ? prom(cp, function (v) { return v.lt - v.prev[1]; }) : null;
          return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><td>' + esc(nom) + '</td><td>' + nf(l.length) + '</td><td><b>' + nf(prom(l, function (v) { return v.lt; }), 1) + '</b>' + (d != null ? ' <small class="' + (d >= 0 ? 'up' : 'dn') + '">' + (d >= 0 ? '+' : '−') + nf(Math.abs(d), 1) + '</small>' : '') + '</td><td>' + nf(prom(l, function (v) { return v.del; })) + '</td><td>' + Math.round(l.filter(function (v) { return v.n === 1; }).length * 100 / l.length) + '%</td></tr>';
        };
        CLAVE['Por lote'] = lks.length + ' lotes';
        return '<section class="card"><h2>Por lote</h2><p class="cap" style="margin:0 0 8px">Último control' + (C.fecha ? ' (' + A.fmt(C.fecha) + ')' : '') + ' según el lote en que está hoy cada vaca. Al lado de los litros, en verde o rojo, cuánto cambió cada lote desde el control anterior (mismas vacas).</p>' +
          '<div class="tblw"><table class="tbl lotes"><thead><tr><th>Lote</th><th>Vacas</th><th>L/vaca</th><th>DEL</th><th>1ª lact.</th></tr></thead><tbody>' +
          lks.map(function (k) { return fl(k, LT[k]); }).join('') + fl('Total', V, 'sep') + '</tbody></table></div></section>';
      })() : '';
      var caen = conPrev.filter(function (v) { var d = v.prev[1] - v.lt; return d >= 4 && d / v.prev[1] >= 0.2; }).sort(function (x, y) { return (y.prev[1] - y.lt) / y.prev[1] - (x.prev[1] - x.lt) / x.prev[1]; });
      var caida = C.ant ? '<section class="card"><h2>Cayeron más · ' + caen.length + ' vacas</h2><p class="cap" style="margin:0 0 8px">Bajaron 20% o más (y al menos 4 L) respecto del control del ' + A.fmt(C.ant) + '.</p>' +
        (caen.length ? caen.slice(0, 40).map(function (v) { var pc = Math.round((v.prev[1] - v.lt) / v.prev[1] * 100); return rowHTML(v.a, { right: '<span class="when late">−' + pc + '%</span>', sub: nf(v.prev[1], 1) + ' → ' + nf(v.lt, 1) + ' L · ' + v.del + ' días en leche' }); }).join('') : '<p class="hint">Ninguna vaca cayó tanto.</p>') + '</section>' : '';
      var top = V.slice().sort(function (x, y) { return y.lt - x.lt; }).slice(0, 5);
      var top5 = '<section class="card"><h2>Top 5 del control</h2><p class="cap" style="margin:0 0 8px">Las 5 vacas con más litros' + (C.fecha ? ' el ' + A.fmt(C.fecha) : '') + ', comparadas con el control anterior.</p>' +
        top.map(function (v, i) {
          var pv = v.prev && v.prev[1] > 0 ? v.prev[1] : null, d = pv != null ? v.lt - pv : null;
          return rowHTML(v.a, { right: '<span class="when ' + (d != null && d < 0 ? 'late' : 'ok') + '">' + nf(v.lt, 1) + ' L</span>',
            sub: (i + 1) + 'º · ' + (pv != null ? 'antes ' + nf(pv, 1) + ' L (' + (d >= 0 ? '+' : '−') + nf(Math.abs(d), 1) + ')' : 'sin control anterior') + ' · ' + v.del + ' días en leche · ' + (v.n === 1 ? '1ª lactancia' : v.n + 'ª lactancia') });
        }).join('') + '</section>';
      var grp = function (t, html) { return html ? '<p class="grp">' + t + '</p><div class="glist">' + html + '</div>' : ''; };
      return '<h1 class="ptitle">Leche</h1>' + mosaicoHTML('leche', [['Control', res + ctlGrafHTML(V)], ['Evolución', evolHTML() + curvasHTML()], ['Las vacas', porLote + top5 + caida + tabla], ['Mastitis', mastitisHTML()], (function () { var vh = state.rindVer ? rindVisorHTML() : null; return vh ? ['Siempre abajo', vh, true, '<button class="rvolver" data-rindver=""><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M15 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>Volver al listado</button>'] : ['Siempre abajo', rindListaHTML()]; })()]);
    }

    /* ----- activación por tambo: links firmados por el Dr. Mauro Torterolo ----- */
    var PUBKEY = {"kty":"EC","crv":"P-256","x":"-zikzRKxDR2Iml5AuWh6PgDIipwqr1fpHjwct7moAoQ","y":"eWwwwoCwgfWupZrAebMISU7Yx3aUlhEYOoAJ79GFda0"};
    var ACT = []; try { ACT = JSON.parse(localStorage.getItem('libreta:act')) || []; } catch (e) { ACT = []; }
    // modo veterinario: no alcanza con que haya algo guardado; tiene que ser la clave privada que corresponde a PUBKEY
    // (control rápido acá; la firma real se comprueba al guardarla y cada vez que abre la app, ver vetRevisar)
    var _vetK = null, _vetOK = false;
    function esVet() {
      var k = null; try { k = localStorage.getItem('libreta:vet'); } catch (e) { return false; }
      if (!k) return false;
      if (k === _vetK) return _vetOK;
      _vetK = k; _vetOK = false;
      try { var j = JSON.parse(new TextDecoder().decode(unb64u(k.replace(/^MTV1\./, '')))); _vetOK = !!(j && j.d && j.x === '-zikzRKxDR2Iml5AuWh6PgDIipwqr1fpHjwct7moAoQ' && j.y === 'eWwwwoCwgfWupZrAebMISU7Yx3aUlhEYOoAJ79GFda0'); } catch (e) { _vetOK = false; }
      return _vetOK;
    }
    // comprueba de verdad una clave (firma y verifica); nunca tira error: devuelve true o false
    function vetClaveOK(k) {
      try {
        var jwk = JSON.parse(new TextDecoder().decode(unb64u(String(k).replace(/^MTV1\./, ''))));
        var datos = new TextEncoder().encode('{"t":1}');
        return crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign'])
          .then(function (key) { return crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, datos); })
          .then(function (sig) { return crypto.subtle.importKey('jwk', PUBKEY, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']).then(function (pk) { return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pk, sig, datos); }); })
          .then(function (ok) { return !!ok; }, function () { return false; });
      } catch (e) { return Promise.resolve(false); }
    }
    // al abrir: si en este teléfono quedó guardada una clave que no es la real (p.ej. por el error de antes), se borra
    (function vetRevisar() {
      var k = null; try { k = localStorage.getItem('libreta:vet'); } catch (e) {}
      if (!k) return;
      vetClaveOK(k).then(function (ok) { if (!ok) { try { localStorage.removeItem('libreta:vet'); } catch (e) {} location.reload(); } });
    })();
    /* productores bloqueados: lista en bloqueos.json (raíz del sitio, sirve para la oficial y la de prueba). Se revisa al abrir la
       app y al volver la conexión; la última lista leída queda guardada, así que un productor bloqueado sigue bloqueado sin internet.
       No borra nada: si se lo saca de la lista, vuelve a ver todo con su misma activación. */
    var BLOQ = []; try { BLOQ = JSON.parse(localStorage.getItem('libreta:bloq')) || []; } catch (e) { BLOQ = []; }
    function esBloq(p) { return BLOQ.indexOf(String(p)) >= 0; }
    BLOQ = BLOQ.map(String);
    // links bloqueados uno por uno (bloqueos.json → "links"): cada link con datos tiene su id (el comienzo de su firma), que el
    // teléfono guarda al abrirlo. Así se corta un link puntual (un operario que se fue, un link reenviado) sin tocar al productor
    var BLOQL = []; try { BLOQL = JSON.parse(localStorage.getItem('libreta:bloqL')) || []; } catch (e) { BLOQL = []; }
    function linkId(token) { var q = String(token || '').split('.'); return q.length > 1 ? q[1].slice(0, 12) : null; }
    function actOK(x) { return !(x.p || []).some(esBloq) && !(x.lid && BLOQL.indexOf(x.lid) >= 0); }
    // activaciones de antes de esta versión: si el último link abierto es de ese tambo, se le agrega su id
    (function () {
      var u = ''; try { u = localStorage.getItem('libreta:ultLink') || ''; } catch (e) {}
      var mm = /#libreta=[a-f0-9]+\.[A-Za-z0-9_\-]+\.([A-Za-z0-9_\-]+)\.([A-Za-z0-9_\-]+)/.exec(u); if (!mm) return;
      var pl = null; try { pl = JSON.parse(new TextDecoder().decode(unb64u(mm[1]))); } catch (e) { return; }
      var cambio = false;
      ACT.forEach(function (x) { if (!x.lid && pl && JSON.stringify(x.p) === JSON.stringify(pl.p) && x.f === pl.f && (x.r || '') === (pl.r || '')) { x.lid = mm[2].slice(0, 12); cambio = true; } });
      if (cambio) try { localStorage.setItem('libreta:act', JSON.stringify(ACT)); } catch (e) {}
    })();
    function suspendido() {
      if (esVet()) return false;
      if (DB && DB.idProd && DB.idProd.some(esBloq)) return true;
      return ACT.length > 0 && !ACT.some(actOK);
    }
    /* ===== Plan sanitario por tambo =====
       Lo arma el veterinario (modo veterinario) y se guarda en sanidad.json (raíz del sitio, con el permiso de GitHub de los links).
       Cada tambo lo toma al abrir la app con internet y queda guardado para usarlo sin conexión. La app no registra lo aplicado:
       según la etapa de cada animal (días al parto, días de parida, edad) o una fecha fija, lista quiénes están en fecha. */
    var SANT = { mes: 'Por mes', tac: 'En el tacto (preñez confirmada)', pre: 'Antes del parto (secado, preparto)', pos: 'Después del parto', edad: 'Por edad (desleche, recría)', fecha: 'Fecha fija' };
    var MESL = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'setiembre', 'octubre', 'noviembre', 'diciembre'];
    var SANG = { vaca: 'Vacas', vaquillona: 'Vaquillonas', ternera: 'Terneras' };
    var SANJ = null; try { SANJ = JSON.parse(localStorage.getItem('libreta:sanj') || 'null'); } catch (e) { SANJ = null; }
    function sanKey() { return DB.idProd && DB.idProd.length ? DB.idProd.join('+') + (DB.sel && DB.sel.length ? '/' + DB.sel.slice().sort().join(',') : '') : null; }
    function sanPlan() {
      var k = sanKey(), P = SANJ && SANJ.planes; if (!k || !P) return null;
      var p = P[k] || P[DB.idProd.join('+')] || null;
      return p && p.items && p.items.length ? p : null;
    }
    function sanFetch() {
      if (!root.fetch) return;
      fetch(baseApp().replace(/prueba\/$/, '') + 'sanidad.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (o) {
        if (!o || !o.planes) return;
        var antes = JSON.stringify(SANJ); SANJ = o;
        try { localStorage.setItem('libreta:sanj', JSON.stringify(o)); } catch (e) {}
        if (antes !== JSON.stringify(o)) { state.sanc = null; render(); }
      }).catch(function () {});
    }
    // plantilla base (plan de Pérez, unidad 164/1): punto de partida para editar en cada tambo (revisar productos, dosis y días)
    function sanBase() {
      return [
        { n: 'Sanidad', t: 'mes', m: [2], g: ['vaca'] },
        { n: 'Aftosa', t: 'mes', m: [4], g: ['vaca'] },
        { n: 'Querato', t: 'mes', m: [9], g: ['vaca'] },
        { n: 'Confirmación de preñez: Gestavac', t: 'tac', g: ['vaca', 'vaquillona'] },
        { n: 'Secas: Ultrachoice + Saguaypicida + Diar 7', t: 'pre', d1: 65, d2: 55, g: ['vaca', 'vaquillona'], x: 'Al secar' },
        { n: 'Preparto: Diar 7', t: 'pre', d1: 30, d2: 21, g: ['vaca', 'vaquillona'], x: 'Al entrar al preparto' },
        { n: 'Vaquillonas: Sanidad', t: 'mes', m: [2], g: ['vaquillona'] },
        { n: 'Vaquillonas: Antiparasitario + Saguaypicida', t: 'mes', m: [3, 9], g: ['vaquillona'] },
        { n: 'Vaquillonas: Ultrachoice + Reproductiva', t: 'mes', m: [4, 5], g: ['vaquillona'] },
        { n: 'Recría: Aftosa', t: 'mes', m: [11], g: ['ternera'], x: 'Según campaña' },
        { n: 'Recría: Antiparasitario + Saguaypicida', t: 'mes', m: [9], g: ['ternera'] },
        { n: 'Recría: Querato', t: 'mes', m: [9], g: ['ternera'] },
        { n: 'Desleche: Neumosan + Ultrachoice', t: 'edad', d1: 2, d2: 3, g: ['ternera'], x: 'Al deslechar' },
        { n: 'Caravana Mosca', t: 'mes', m: [11], g: ['vaca', 'vaquillona', 'ternera'] },
        { n: 'Reproductiva', t: 'mes', m: [5, 10], g: ['vaca'] },
        { n: 'Querato', t: 'mes', m: [9], g: ['vaquillona'] },
        { n: 'Ultrachoice', t: 'mes', m: [8], g: ['ternera'] },
        { n: 'Rb51 Gen año anterior', t: 'mes', m: [1, 4], g: ['vaquillona'] }
      ];
    }
    var addM = function (f, m) { return A.addDays(f, Math.round(m * 30.44)); };
    function sanDdmm(s) { var m = /^(\d{1,2})\/(\d{1,2})$/.exec(String(s || '').trim()); if (!m) return null; var d = +m[1], mm = +m[2]; return d >= 1 && d <= 31 && mm >= 1 && mm <= 12 ? [d, mm] : null; }
    function sanProxFecha(dm, hoy) { var y = +hoy.slice(0, 4), f = function (yy) { return yy + '-' + pad2(dm[1]) + '-' + pad2(dm[0]); }, a = f(y); return A.diffDays(a, hoy) < -7 ? f(y + 1) : a; }
    function sanGrupo(a) { var c = a.cat || 'vaca'; return c === 'seca' ? 'vaca' : c; }
    // para cada ítem: animales con la ventana abierta hoy o en los próximos 7 días; "entran" = la ventana se abre entre hace 7 días y dentro de 7
    function sanCalc(P) {
      var hoy = today(), h7 = A.addDays(hoy, 7), hm7 = A.addDays(hoy, -7);
      if (state.sanc && state.sanc.db === DB && state.sanc.p === P && state.sanc.hoy === hoy) return state.sanc.r;
      var r = P.items.map(function (it) {
        var g = it.g && it.g.length ? it.g : ['vaca'], o = { it: it, L: [], nEnt: 0, nG: 0 };
        var en = DB.animales.filter(function (a) { return g.indexOf(sanGrupo(a)) >= 0; }); o.nG = en.length;
        if (it.t === 'tac') { o.enTacto = true; o.semana = false; o.nServ = en.filter(function (a) { return a.estado === 'servida'; }).length; return o; }
        if (it.t === 'mes') {
          var M = (it.m || []).map(Number).filter(function (x) { return x >= 1 && x <= 12; }).sort(function (a, b) { return a - b; });
          var mh = +hoy.slice(5, 7), yh = +hoy.slice(0, 4);
          o.act = M.indexOf(mh) >= 0;
          if (o.act) o.prox = hoy.slice(0, 8) + '01';
          else { var sig = M.filter(function (x) { return x > mh; })[0], yy = yh; if (sig == null && M.length) { sig = M[0]; yy++; } o.prox = sig ? yy + '-' + pad2(sig) + '-01' : null; }
          o.dias = o.prox ? A.diffDays(o.prox, hoy) : null;
          o.semana = o.act ? +hoy.slice(8, 10) <= 7 : (o.dias != null && o.dias <= 7);
          return o;
        }
        if (it.t === 'fecha') {
          var fs = (it.f || []).map(sanDdmm).filter(Boolean).map(function (dm) { return sanProxFecha(dm, hoy); }).sort();
          o.prox = fs[0] || null; o.dias = o.prox ? A.diffDays(o.prox, hoy) : null; o.semana = o.dias != null && o.dias <= 7;
          return o;
        }
        var lo = Math.min(+it.d1 || 0, +it.d2 || 0), hi = Math.max(+it.d1 || 0, +it.d2 || 0);
        en.forEach(function (a) {
          var fi = null, ff = null;
          if (it.t === 'pre') { if (a.estado !== 'prenada') return; var d = A.derive(a, hoy); if (!d.partoProb || d.partoEstimado) return; fi = A.addDays(d.partoProb, -hi); ff = A.addDays(d.partoProb, -lo); }
          else if (it.t === 'pos') { if (!a.pFecha || (a.cat && a.cat !== 'vaca')) return; fi = A.addDays(a.pFecha, lo); ff = A.addDays(a.pFecha, hi); }
          else if (it.t === 'edad') { var fn = DB.hist && DB.hist[a.rp] && DB.hist[a.rp].fn; if (!fn) return; fi = addM(fn, lo); ff = addM(fn, hi); }
          if (!fi || ff < hoy || fi > h7) return;
          var ent = fi >= hm7; if (ent) o.nEnt++;
          o.L.push({ a: a, fi: fi, ff: ff, ent: ent });
        });
        o.L.sort(function (x, y) { return x.fi < y.fi ? -1 : x.fi > y.fi ? 1 : numRp(x.a, y.a); });
        o.semana = o.nEnt > 0;
        return o;
      });
      state.sanc = { db: DB, p: P, hoy: hoy, r: r };
      return r;
    }
    // fecha del primer tacto positivo de la preñez actual (después del último parto)
    function sanTactoPos(a) {
      if (a.estado !== 'prenada') return null;
      var h = DB.hist && DB.hist[a.rp], desde = a.pFecha || '0000';
      if (!h || !h.ta) return a.tFecha || null;
      var t = h.ta.filter(function (x) { return x[0] > desde && esPren(x[1]); });
      return t.length ? t[0][0] : (a.tFecha || null);
    }
    function sanVentTxt(it) {
      var lo = Math.min(+it.d1 || 0, +it.d2 || 0), hi = Math.max(+it.d1 || 0, +it.d2 || 0);
      if (it.t === 'pre') return 'De ' + hi + ' a ' + lo + ' días antes del parto';
      if (it.t === 'tac') return 'En el tacto, a las que den preñadas';
      if (it.t === 'pos') return 'De ' + lo + ' a ' + hi + ' días de paridas';
      if (it.t === 'edad') return 'De ' + lo + ' a ' + hi + ' meses de edad';
      if (it.t === 'mes') return (it.m || []).slice().sort(function (a, b) { return a - b; }).map(function (x) { return MESL[x - 1]; }).join(', ').replace(/, ([^,]*)$/, ' y $1').replace(/^./, function (c) { return c.toUpperCase(); });
      return (it.f || []).filter(sanDdmm).join(' y ');
    }
    function sanQuien(it) { return (it.g && it.g.length ? it.g : ['vaca']).map(function (k) { return SANG[k].toLowerCase(); }).join(', ').replace(/, ([^,]*)$/, ' y $1').replace(/^./, function (c) { return c.toUpperCase(); }); }
    // resumen para el Panel: ítems con algo para esta semana
    function sanSemana() {
      if (esOperario()) return null;
      var P = sanPlan(); if (!P) return null;
      var R = sanCalc(P).filter(function (o) { return o.semana; });
      return R.length ? R : null;
    }
    // calendario del plan: meses en filas; Tambo, Vaquillonas y Recría en columnas (ítems por mes o fecha fija);
    // los eventos (secado, preparto, desleche, tacto…) como franjas verticales todo el año, como la planilla del Dr. Torterolo
    function sanColor(n) {
      var t = String(n || '').toLowerCase().replace(/^[^:]*:\s*/, '');
      return /antiparasit|saguay/.test(t) ? 'cb' : /clostrid/.test(t) ? 'cg' : /querato/.test(t) ? 'co' : /lepto/.test(t) ? 'cy' : /aftosa|sanidad/.test(t) ? 'cl' : 'cx';
    }
    function sanEtq(n) { return String(n || '').replace(/^(vaquillonas|recr[ií]a|tambo|vacas)\s*:\s*/i, ''); }
    // cortes fijos de las palabras largas (la imagen para compartir no hace guiones solos)
    function sanCorte(t) {
      var C = { leptospirosis: 'Lepto-|spirosis', antiparasitario: 'Antipara-|sitario', saguaypicida: 'Saguay-|picida', clostridiales: 'Clostri-|diales', reproductivas: 'Reproduc-|tivas', respiratorias: 'Respira-|torias' };
      return t.replace(/[A-Za-zÁÉÍÓÚáéíóúñÑ]{12,}/g, function (w) { var c = C[w.toLowerCase()]; if (!c) return w; var p = c.split('|'); return (w.charAt(0) === w.charAt(0).toUpperCase() ? p[0] : p[0].toLowerCase()) + '<br>' + p[1]; });
    }
    function sanCalHTML(P) {
      var MC = { vaca: 'TAMBO', vaquillona: 'VAQUILLONAS', ternera: 'RECRÍA' }, celdas = {}, bandas = {}, ordenB = [], usadas = {};
      P.items.forEach(function (it, ix) {
        var g = it.g && it.g.length ? it.g : ['vaca'], meses = [];
        if (it.t === 'mes') meses = (it.m || []).map(function (m) { return [m, '']; });
        else if (it.t === 'fecha') meses = (it.f || []).map(sanDdmm).filter(Boolean).map(function (dm) { return [dm[1], dm[0] + '/' + pad2(dm[1]) + ' ']; });
        else {
          var m = /^([^:]+):\s*(.+)$/.exec(it.n || ''), tit = m ? m[1] : (it.t === 'tac' ? 'Tacto' : it.t === 'pre' ? 'Preparto' : it.t === 'pos' ? 'Posparto' : 'Por edad');
          if (it.t === 'tac' && /confirmaci/i.test(tit)) tit = 'Tacto';
          tit = tit.toUpperCase();
          if (!bandas[tit]) { bandas[tit] = { t: tit, i: ix, v: [], fin: g.length === 1 && g[0] === 'ternera' }; ordenB.push(tit); }
          bandas[tit].v.push((m ? m[2] : it.n).replace(/\s*\+\s*/g, ' – ').toUpperCase());
          return;
        }
        meses.forEach(function (x) { g.forEach(function (k) { var c = k === 'seca' ? 'vaca' : k, key = c + x[0]; usadas[c] = 1; (celdas[key] = celdas[key] || []).push('<span class="' + sanColor(it.n) + '" data-a="sanver" data-i="' + ix + '" role="button">' + sanCorte(esc(x[1] + sanEtq(it.n))).split(/\s*\+\s*/).join('/<br>') + '</span>'); }); });
      });
      // orden de la planilla: TAMBO, eventos de las vacas, VAQUILLONAS, RECRÍA, eventos de la recría
      var B = ordenB.map(function (k) { return bandas[k]; }), cols = [];
      if (usadas.vaca) cols.push({ k: 'vaca' });
      B.filter(function (b) { return !b.fin; }).forEach(function (b) { cols.push({ b: b }); });
      if (usadas.vaquillona) cols.push({ k: 'vaquillona' });
      if (usadas.ternera) cols.push({ k: 'ternera' });
      B.filter(function (b) { return b.fin; }).forEach(function (b) { cols.push({ b: b }); });
      if (!cols.length) return '';
      // texto vertical en SVG (de abajo hacia arriba, como la planilla): sale igual en la pantalla y en la imagen para compartir
      var vert = function (t, fs) { return '<svg class="bsvg" xmlns="http://www.w3.org/2000/svg"><text x="50%" y="50%" text-anchor="middle" dominant-baseline="central" fill="currentColor" font-family="Inter, system-ui, sans-serif" font-size="' + fs + '" font-weight="800" letter-spacing=".4" style="transform-box:fill-box;transform-origin:center;transform:rotate(-90deg)">' + esc(t) + '</text></svg>'; };
      var mh = +today().slice(5, 7), vet = esVet();
      var head = '<tr><th class="mcol"></th>' + cols.map(function (c) { return c.b ? '<th class="bcol">' + vert(c.b.t, 10) + '</th>' : '<th>' + MC[c.k] + '</th>'; }).join('') + '</tr>';
      var filas = '';
      for (var i = 1; i <= 12; i++) {
        filas += '<tr' + (i === mh ? ' class="hoy"' : '') + '><th>' + A.MESES[i - 1].replace(/^./, function (c) { return c.toUpperCase(); }) + '</th>' + cols.map(function (c) {
          if (c.b) return i === 1 ? '<td class="band" rowspan="12" data-a="sanver" data-i="' + c.b.i + '" role="button">' + vert(c.b.v.join(' · '), 11) + '</td>' : '';
          var v = celdas[c.k + i]; return '<td' + (vet ? ' class="sadd" data-a="sannuevo" data-m="' + i + '" data-g="' + c.k + '"' : '') + '>' + (v ? v.join('') : '') + '</td>';
        }).join('') + '</tr>';
      }
      var cont = '<div class="calwrap"><h2 class="sr">Calendario sanitario</h2><div class="scal"><table><thead>' + head + '</thead><tbody>' + filas + '</tbody></table></div>' +
        '<p class="cap">El mes actual va marcado. Las franjas se dan en cada evento. ' + (vet ? 'Tocá un evento para editarlo o borrarlo, o una casilla vacía para agregar uno.' : 'Tocá una vacuna para ver los animales.') + '</p></div>';
      if (vet) cont = '<button class="shic" data-a="sancalimg" aria-label="Compartir como imagen" title="Compartir"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 3v12M7 8l5-5 5 5M5 14v5h14v-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' + cont;
      return secTareas('sancal', 'Calendario sanitario', cont, [], null, '', '').replace('<section class="sec', '<section class="sec sancalsec');
    }
    // lo que el calendario tiene en el mes actual (por mes o fecha fija), por columna
    /* ----- vacunas del mes confirmadas por el productor (solo eventos por mes o por fecha: tambo, vaquillonas y recría).
       Quedan guardadas en este teléfono, por tambo; no se mandan a ningún lado. Arranca a contar desde el mes en que el
       plan apareció en este teléfono. */
    function sanOkLeer() { var k = 'libreta:sanok:' + sanKey(), o = null; try { o = JSON.parse(localStorage.getItem(k)); } catch (e) {} o = o || {}; o.v = o.v || {}; if (!o.ini) { o.ini = today().slice(0, 7); try { localStorage.setItem(k, JSON.stringify(o)); } catch (e) {} } return o; }
    function sanOkGuardar(o) { try { localStorage.setItem('libreta:sanok:' + sanKey(), JSON.stringify(o)); } catch (e) {} }
    function sanMesesDe(it) { return it.t === 'mes' ? (it.m || []).slice() : it.t === 'fecha' ? (it.f || []).map(sanDdmm).filter(Boolean).map(function (dm) { return dm[1]; }) : []; }
    // ocurrencias a confirmar desde el inicio hasta este mes: { it, k, ym, ok (fecha o null), act (es este mes), tarde }
    function sanConf(P) {
      P = P || sanPlan(); if (!P) return [];
      var O = sanOkLeer(), ym = today().slice(0, 7), L = [];
      var y0 = +O.ini.slice(0, 4), y1 = +ym.slice(0, 4);
      P.items.forEach(function (it) {
        var ms = sanMesesDe(it); if (!ms.length) return;
        for (var y = y0; y <= y1; y++) ms.forEach(function (m) {
          var e = y + '-' + (m < 10 ? '0' : '') + m; if (e < O.ini || e > ym) return;
          var k = it.n + '|' + e, ok = O.v[k] || null;
          if (L.some(function (x) { return x.k === k; })) return;
          L.push({ it: it, k: k, ym: e, ok: ok, act: e === ym, tarde: !!ok && ok.slice(0, 7) > e });
        });
      });
      return L.sort(function (a, b) { return a.ym < b.ym ? -1 : a.ym > b.ym ? 1 : 0; });
    }
    function sanYmTxt(e) { return MESL[+e.slice(5, 7) - 1] + (e.slice(0, 4) !== today().slice(0, 4) ? ' ' + e.slice(0, 4) : ''); }
    // tarjeta del Panel: lo de este mes y lo atrasado sin marcar, con su botón «Hecho»
    function sanPanelHTML() {
      if (esOperario() || !sanPlan()) return '';
      var SM = sanMes(), d2 = new Date(), lim; d2.setDate(1); d2.setMonth(d2.getMonth() - 2); lim = A.ymd(d2).slice(0, 7);
      // lo atrasado se muestra hasta 2 meses; lo más viejo queda en el resumen de cumplimiento como «sin hacer»
      var L = sanConf().filter(function (x) { return x.act || (!x.ok && x.ym >= lim); });
      var btn = SM ? '<button class="voyent" data-a="sanir"><span><b>Sanidad de ' + SM.mes + '</b><small>' + esc(SM.txt) + '</small></span><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' : '';
      if (!L.length) return btn;
      var pend = L.filter(function (x) { return !x.ok; }).length;
      var rows = L.map(function (x) {
        var sub = sanQuien(x.it) + (x.act ? '' : ' · era de ' + sanYmTxt(x.ym));
        var der = x.ok ? '<span class="sanhecho">✓ Hecho ' + A.fmt(x.ok).slice(0, 5) + '</span>' : '<button class="btn sm sanok' + (x.act ? '' : ' tarde') + '" data-a="sanhecho" data-sk="' + esc(x.k) + '">Hecho</button>';
        return '<div class="sanrow' + (x.ok ? ' ok' : '') + '"><span><b>' + esc(sanEtq(x.it.n)) + '</b><small>' + esc(sub) + '</small></span>' + der + '</div>';
      }).join('');
      var ab = !!(state.desp && state.desp.sanpen);
      return btn + '<div class="sanpen' + (ab ? ' open' : '') + '"><button class="sanpt" data-desp="sanpen" aria-expanded="' + ab + '"><span>' + (pend ? (pend === 1 ? '1 vacuna para marcar' : pend + ' vacunas para marcar') : 'Vacunas del mes: todo hecho') + '</span><svg class="chev" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' + (ab ? rows + '<p class="cap">Tocá «Hecho» cuando la hayan dado. Queda guardado en este teléfono.</p>' : '') + '</div>';
    }
    // resumen del cumplimiento, para verlo junto con el productor
    function sanCumpHTML(P) {
      var L = sanConf(P), O = sanOkLeer();
      if (!L.length) return secTareas('sancump', 'Cumplimiento sanitario', '<p class="secnote">Cuenta desde ' + sanYmTxt(O.ini) + ', cuando el plan llegó a este teléfono. Todavía no hubo vacunas del mes para marcar.</p>', [], null, '', '');
      var venc = L.filter(function (x) { return !x.act || x.ok; }), hechas = venc.filter(function (x) { return x.ok; }), enf = hechas.filter(function (x) { return !x.tarde; });
      var sin = venc.length - hechas.length, pct = venc.length ? Math.round(enf.length * 100 / venc.length) : null;
      var kp = '<div class="kpis"><div class="' + (pct == null ? '' : pct >= 90 ? 'ok' : pct >= 70 ? 'at' : 'mal') + '"><b>' + (pct == null ? '–' : pct + '%') + '</b><span>en fecha</span></div><div><b>' + (hechas.length - enf.length) + '</b><span>con atraso</span></div><div' + (sin ? ' class="mal"' : '') + '><b>' + sin + '</b><span>sin hacer</span></div></div>';
      var rows = L.slice().reverse().map(function (x) {
        var est = x.ok ? (x.tarde ? '<span class="sant at">Tarde · ' + A.fmt(x.ok).slice(0, 5) + '</span>' : '<span class="sant ok">Hecho · ' + A.fmt(x.ok).slice(0, 5) + '</span>') : x.act ? '<span class="sant">Este mes</span>' : '<span class="sant mal">Sin hacer</span>';
        var acc = x.ok ? '<button class="lnk" data-a="sandeshacer" data-sk="' + esc(x.k) + '">deshacer</button>' : '<button class="lnk" data-a="sanhecho" data-sk="' + esc(x.k) + '">marcar</button>';
        return '<tr><td>' + esc(sanYmTxt(x.ym)) + '</td><td><b>' + esc(sanEtq(x.it.n)) + '</b><br><small>' + esc(sanQuien(x.it)) + '</small></td><td>' + est + '<br>' + acc + '</td></tr>';
      }).join('');
      // por producto y grupo: última dosis dada y qué meses no se dio (para cruzarlo con un problema sanitario)
      var GN = { vaca: 'Tambo', seca: 'Tambo', vaquillona: 'Vaquillonas', ternera: 'Recría' }, PR = {};
      L.forEach(function (x) {
        sanEtq(x.it.n).split(/\s*\+\s*/).filter(Boolean).forEach(function (pn) {
          pn = /^leptosp/i.test(pn) ? 'Leptospirosis' : pn.charAt(0).toUpperCase() + pn.slice(1);
          (x.it.g && x.it.g.length ? x.it.g : ['vaca']).forEach(function (g) {
            var k = pn + '|' + GN[g], r = PR[k] = PR[k] || { p: pn, g: GN[g], ult: null, sin: [], n: 0 };
            if (x.ok) { r.n++; if (!r.ult || x.ok > r.ult) r.ult = x.ok; } else if (!x.act && r.sin.indexOf(x.ym) < 0) r.sin.push(x.ym);
          });
        });
      });
      var PRL = Object.keys(PR).map(function (k) { return PR[k]; }).sort(function (a, b) { return (b.sin.length > 0) - (a.sin.length > 0) || a.p.localeCompare(b.p) || a.g.localeCompare(b.g); });
      var prod = PRL.length ? '<h3 class="sanh3">Por producto</h3><div class="tblw"><table class="tbl sancump"><thead><tr><th>Producto</th><th>Última dada</th><th>No se dio</th></tr></thead><tbody>' + PRL.map(function (r) {
        return '<tr' + (r.sin.length ? ' class="sinp"' : '') + '><td><b>' + esc(r.p) + '</b><br><small>' + esc(r.g) + '</small></td><td>' + (r.ult ? A.fmt(r.ult) : r.sin.length ? '<span class="sant mal">ninguna</span>' : '<span class="sant">–</span>') + '</td><td>' + (r.sin.length ? '<span class="sant mal">' + r.sin.map(sanYmTxt).join(', ') + '</span>' : '<span class="sant ok">–</span>') + '</td></tr>';
      }).join('') + '</tbody></table></div><h3 class="sanh3">Mes por mes</h3>' : '';
      var nota = '<p class="secnote">Vacunas y antiparasitarios del mes (tambo, vaquillonas y recría), desde ' + sanYmTxt(O.ini) + '. «En fecha» = marcadas dentro de su mes. Lo de secado, preparto, tacto y desleche no entra.</p>' + kp + prod +
        '<div class="tblw"><table class="tbl sancump"><thead><tr><th>Mes</th><th>Vacuna</th><th>Estado</th></tr></thead><tbody>' + rows + '</tbody></table></div>';
      return secTareas('sancump', 'Cumplimiento sanitario', nota, [], null, '', pct == null ? '' : pct + '%');
    }
    function sanMes() {
      if (esOperario()) return null;
      var P = sanPlan(); if (!P) return null;
      var hoy = today(), mh = +hoy.slice(5, 7), C = { vaca: 'Tambo', vaquillona: 'Vaquillonas', ternera: 'Recría' }, por = {};
      P.items.forEach(function (it) {
        var ok = it.t === 'mes' ? (it.m || []).indexOf(mh) >= 0 : it.t === 'fecha' ? (it.f || []).map(sanDdmm).filter(Boolean).some(function (dm) { return dm[1] === mh; }) : false;
        if (!ok) return;
        (it.g && it.g.length ? it.g : ['vaca']).forEach(function (g) { var c = C[g === 'seca' ? 'vaca' : g]; (por[c] = por[c] || []).push(sanEtq(it.n)); });
      });
      var L = ['Tambo', 'Vaquillonas', 'Recría'].filter(function (c) { return por[c]; }).map(function (c) { return c + ': ' + por[c].join(', '); });
      return L.length ? { mes: MESL[mh - 1], txt: L.join(' · ') } : null;
    }
    function sanTareasHTML() {
      var P = sanPlan(), vet = esVet();
      if (!P) return vet ? '<p class="grp">Sanidad</p><div class="glist"><button class="lrow" data-a="saned"><span class="lico"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></span><span class="pttl"><h2>Armar plan sanitario</h2><small class="pdesc">Vacunas por etapa o por fecha, para este tambo</small></span><svg class="chev rt" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div>' : '';
      var hoy = today();
      var orden = function (o) { return o.L && o.L.length ? -1000 + (o.nEnt ? -100 : 0) : o.dias != null ? Math.max(o.dias, 0) : 9999; };
      // toda la lista en un solo desplegable; adentro, cada evento con su detalle y sus animales (sin plegar uno por uno)
      var CF = sanConf(P);
      var R = sanCalc(P), blk = R.map(function (o, i) { return { o: o, i: i }; }).sort(function (x, y) { return orden(x.o) - orden(y.o) || x.i - y.i; }).map(function (z) {
        var o = z.o, i = z.i, it = o.it, key = 'san' + i, badge = '', extra = '', rows = '';
        var nota = '<p class="secnote"><b>' + esc(sanQuien(it)) + '</b> · ' + esc(sanVentTxt(it)) + (it.x ? '<br>' + esc(it.x) : '') + '</p>';
        if (it.t === 'tac') { badge = 'tacto'; extra = '<p class="secnote">Se da en la visita de tacto. Hoy hay ' + nf(o.nServ) + ' servidas para confirmar.</p>'; }
        else if (it.t === 'mes') {
          badge = o.prox ? (o.act ? 'este mes' : A.MESES[+o.prox.slice(5, 7) - 1]) : '–';
          extra = '<p class="secnote">' + (o.prox ? (o.act ? 'Este mes (' + MESL[+o.prox.slice(5, 7) - 1] + ')' : 'Próximo: ' + MESL[+o.prox.slice(5, 7) - 1] + ' · faltan ' + o.dias + ' días') : 'Sin meses') + ' · ' + nf(o.nG) + ' animales.</p>';
        } else if (it.t === 'fecha') {
          badge = o.prox ? (o.dias <= 0 ? (o.dias === 0 ? 'hoy' : 'pasó') : o.dias + ' d') : '–';
          extra = '<p class="secnote">' + (o.prox ? (o.dias < 0 ? 'Fue el ' + A.fmt(o.prox) + ' (hace ' + (-o.dias) + ' días)' : o.dias === 0 ? 'Es hoy' : 'El ' + A.fmt(o.prox) + ' · faltan ' + o.dias + ' días') : 'Sin fecha') + ' · ' + nf(o.nG) + ' animales.</p>';
        } else {
          badge = String(o.L.length);
          if (o.nEnt) extra = '<p class="secnote"><b>' + o.nEnt + '</b> ' + (o.nEnt === 1 ? 'entra' : 'entran') + ' en fecha esta semana (marcadas «nueva»).</p>';
          var ab = !!state.abiertas[key], lim = ab ? o.L.length : 6;
          rows = o.L.length ? o.L.slice(0, lim).map(function (x) {
            var d = A.diffDays(x.fi, hoy), dq = A.diffDays(x.ff, hoy);
            var r = d > 0 ? '<span class="when">en ' + d + (d === 1 ? ' día' : ' días') + '</span>' : '<span class="when' + (x.ent ? ' ok' : '') + '">' + (x.ent ? 'nueva · ' : '') + (dq === 0 ? 'último día' : dq === 1 ? 'queda 1 día' : 'quedan ' + dq + ' días') + '</span>';
            var sub = it.t === 'pre' ? 'Parto probable ' + A.fmt(A.derive(x.a, hoy).partoProb) : it.t === 'pos' ? 'Parió el ' + A.fmt(x.a.pFecha) : (function () { var fn = DB.hist[x.a.rp].fn; return nf(A.diffDays(hoy, fn) / 30.44, 1) + ' meses · nació el ' + A.fmt(fn); })();
            return rowHTML(x.a, { right: r, sub: sub });
          }).join('') + (o.L.length > 6 ? '<button class="btn more" data-a="ver" data-k="' + key + '">' + (ab ? 'Ver menos' : 'Ver las ' + o.L.length) + '</button>' : '') : '<p class="hint">Ningún animal en fecha esta semana.</p>';
        }
        if (it.t === 'mes' || it.t === 'fecha') { var cx = CF.filter(function (x) { return x.it === it && x.act; })[0]; if (cx) extra += cx.ok ? '<p class="secnote"><span class="sanhecho">✓ Hecho el ' + A.fmt(cx.ok) + '</span> <button class="lnk" data-a="sandeshacer" data-sk="' + esc(cx.k) + '">deshacer</button></p>' : '<p class="secnote"><button class="btn sm sanok" data-a="sanhecho" data-sk="' + esc(cx.k) + '">Hecho</button></p>'; }
        return '<div class="sanblk" id="sanb' + i + '"><div class="sanbh"><h3>' + esc(it.n) + '</h3><span class="count">' + badge + '</span></div>' + nota + extra + rows + '</div>';
      }).join('');
      var secs = secTareas('sanlista', 'Eventos del plan', blk, [], null, '', String(R.length));
      secs += sanCumpHTML(P);
      return '<p class="grp" id="sangrp">Sanidad</p><div class="glist">' + sanCalHTML(P) + secs + '</div>' +
        '<p class="cap" style="margin:6px 4px 0">Plan sanitario del Dr. Mauro Torterolo' + (P.f ? ', actualizado el ' + A.fmt(P.f) : '') + '. La lista muestra quiénes están en fecha según su etapa. Las vacunas del mes se marcan como hechas en el Panel y quedan guardadas en este teléfono.' + (vet ? ' <button class="lnk" data-a="saned">Editar plan</button>' : '') + '</p>';
    }
    /* ----- editor del plan (modo veterinario) ----- */
    // un evento solo (desde el calendario): i = índice en el plan; nuevo = evento a agregar
    function sanEditarUno(i, nuevo) {
      var P = sanPlan(); state.sanDraft = P ? JSON.parse(JSON.stringify(P.items)) : [];
      if (nuevo) { state.sanDraft.push(nuevo); i = state.sanDraft.length - 1; state.sanNuevo = true; } else state.sanNuevo = false;
      state.sanUno = i; sanEditor();
    }
    function sanEditor(nuevo) {
      if (nuevo) { var P = sanPlan(); state.sanDraft = P ? JSON.parse(JSON.stringify(P.items)) : []; state.sanUno = null; }
      var D = state.sanDraft, k = sanKey(), uno = state.sanUno != null;
      $('#sheetXTitle').textContent = uno ? (state.sanNuevo ? 'Nuevo evento' : 'Editar evento') : 'Plan sanitario';
      var num = function (i, f, v) { return '<input type="number" inputmode="numeric" min="0" max="999" data-sf="' + i + '.' + f + '" value="' + (v == null ? '' : v) + '">'; };
      $('#xopts').innerHTML = (k ? '' : '<p class="hint">Este tambo no tiene número de productor: no se le puede asignar un plan.</p>') +
        (uno ? '' : '<p class="cap" style="margin:0 0 8px">Para ' + esc(PERFIL.nombre || 'este tambo') + (DB.sel && DB.sel.length ? ' (solo las unidades elegidas)' : '') + '. Al guardar se sube y al productor le llega la próxima vez que abra la app con internet.</p>') +
        D.map(function (it, i) {
          if (uno && i !== state.sanUno) return '';
          var g = it.g || [], tipo = '<select data-sf="' + i + '.t">' + Object.keys(SANT).map(function (t) { return '<option value="' + t + '"' + (it.t === t ? ' selected' : '') + '>' + SANT[t] + '</option>'; }).join('') + '</select>';
          var vent = it.t === 'tac' ? '<p class="cap" style="margin:6px 0">Se da en el tacto, a las que den preñadas. Aparece como recordatorio en Voy mañana.</p>' : it.t === 'mes' ? '<div class="filters sanmes">' + A.MESES.map(function (x, k) { return '<button class="fchip" data-smo="' + i + '.' + (k + 1) + '" aria-pressed="' + ((it.m || []).indexOf(k + 1) >= 0) + '">' + x + '</button>'; }).join('') + '</div>' : it.t === 'fecha' ? '<label class="xnum">Fechas (dd/mm) <input type="text" data-sf="' + i + '.f" value="' + esc((it.f || []).join(' y ')) + '" placeholder="15/04 y 15/10"></label>'
            : '<label class="xnum">De ' + num(i, 'd1', it.d1) + ' a ' + num(i, 'd2', it.d2) + ' ' + (it.t === 'edad' ? 'meses de edad' : it.t === 'pre' ? 'días antes del parto' : it.t === 'tac' ? 'días después del tacto positivo' : 'días de paridas') + '</label>';
          var grs = (it.t === 'pos' ? ['vaca'] : it.t === 'pre' || it.t === 'tac' ? ['vaca', 'vaquillona'] : ['vaca', 'vaquillona', 'ternera']).map(function (x) { return '<button class="fchip" data-sgr="' + i + '.' + x + '" aria-pressed="' + (g.indexOf(x) >= 0) + '">' + SANG[x] + '</button>'; }).join('');
          return '<div class="sanit"><div class="sanhd"><input type="text" class="sann" data-sf="' + i + '.n" value="' + esc(it.n || '') + '" placeholder="Vacuna o tratamiento">' + (uno ? '' : '<button class="sandel" data-a="sandel" data-i="' + i + '" aria-label="Quitar">✕</button>') + '</div>' +
            '<label class="xnum">' + tipo + '</label>' + vent + '<div class="filters">' + grs + '</div>' +
            '<input type="text" class="sanx" data-sf="' + i + '.x" value="' + esc(it.x || '') + '" placeholder="Producto y dosis (opcional)"></div>';
        }).join('') +
        (uno ? '' : '<div class="filters" style="margin-top:10px"><button class="fchip plain" data-a="sanadd">+ Agregar</button>' + '<button class="fchip plain" data-a="sanbase">Cargar el plan base</button>' + '</div>');
      $('#xbtns').innerHTML = '<button class="btn primary big" data-a="sanok"' + (k ? '' : ' disabled') + '>Guardar y enviar</button>' + (uno && !state.sanNuevo ? '<button class="btn sanborrar" data-a="sanborrar">Borrar evento</button>' : '') + '<button class="btn" data-a="xcancel">Cancelar</button>';
      $('#sheetX').hidden = false;
    }
    function sanInput(el) {
      var p = el.dataset.sf.split('.'), it = state.sanDraft[+p[0]], f = p[1]; if (!it) return;
      if (f === 'f') it.f = el.value.split(/\s*(?:y|,|;)\s*|\s+/).filter(Boolean);
      else if (f === 'd1' || f === 'd2') { var v = parseInt(el.value, 10); it[f] = v >= 0 ? v : null; }
      else if (f === 't') { it.t = el.value; it.g = it.t === 'pos' ? ['vaca'] : it.t === 'edad' ? ['ternera'] : it.t === 'pre' || it.t === 'tac' ? ['vaca', 'vaquillona'] : ['vaca']; if (it.t === 'fecha') it.f = it.f || []; if (it.t === 'mes') it.m = it.m || []; sanEditor(); }
      else it[f] = el.value;
    }
    function sanGuardar() {
      var tok = ghToken(), k = sanKey(); if (!k) return;
      if (!tok) { toast('Falta el permiso de GitHub (Ajustes → permiso para links).'); return; }
      var items = state.sanDraft.filter(function (it) { return (it.n || '').trim(); }).map(function (it) {
        var o = { n: it.n.trim(), t: it.t, g: it.g && it.g.length ? it.g : ['vaca'] };
        if (it.t === 'tac') {} else if (it.t === 'mes') o.m = (it.m || []).slice().sort(function (a, b) { return a - b; }); else if (it.t === 'fecha') o.f = (it.f || []).filter(sanDdmm); else { o.d1 = +it.d1 || 0; o.d2 = +it.d2 || 0; }
        if ((it.x || '').trim()) o.x = it.x.trim();
        return o;
      });
      var mal = items.filter(function (o) { return o.t === 'tac' ? false : o.t === 'mes' ? !o.m.length : o.t === 'fecha' ? !o.f.length : (o.d1 === 0 && o.d2 === 0); });
      if (mal.length) { toast('Falta la ventana de: ' + mal.map(function (o) { return o.n; }).join(', ')); return; }
      var url = 'https://api.github.com/repos/' + GH_REPO + '/contents/sanidad.json', H = { Authorization: 'Bearer ' + tok, Accept: 'application/vnd.github+json' };
      busy(true, 'Guardando el plan sanitario…');
      fetch(url + '?t=' + Date.now(), { headers: H, cache: 'no-store' }).then(function (r) {
        if (r.status === 404) return { o: { planes: {} }, sha: null };
        if (!r.ok) throw new Error('No pude leer los planes (' + r.status + ').');
        return r.json().then(function (j) { return { o: JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(j.content.replace(/\s/g, '')), function (c) { return c.charCodeAt(0); }))), sha: j.sha }; });
      }).then(function (x) {
        var o = x.o; o.planes = o.planes || {};
        if (items.length) o.planes[k] = { t: PERFIL.nombre || '', f: today(), items: items }; else delete o.planes[k];
        var body = { message: 'Plan sanitario ' + (PERFIL.nombre || k), content: b64std(new TextEncoder().encode(JSON.stringify(o, null, 1) + '\n')) };
        if (x.sha) body.sha = x.sha;
        return fetch(url, { method: 'PUT', headers: H, body: JSON.stringify(body) }).then(function (r) {
          if (!r.ok) throw new Error('No pude guardar el plan (' + r.status + ').');
          SANJ = o; try { localStorage.setItem('libreta:sanj', JSON.stringify(o)); } catch (e) {}
          state.sanc = null; state.sanUno = null; busy(false); $('#sheetX').hidden = true; render();
          toast(items.length ? 'Plan guardado. Al productor le llega en 1 o 2 minutos.' : 'Plan quitado.');
        });
      }).catch(function (e) { busy(false); toast(e && e.message || 'No se pudo.'); });
    }
    function revisarBloqueos() {
      if (esVet() || !root.fetch) return;
      fetch(baseApp().replace(/prueba\/$/, '') + 'bloqueos.json?t=' + Date.now(), { cache: 'no-store' })
        .then(function (r) { if (!r.ok) throw new Error(); return r.json(); })
        .then(function (o) {
          var L = ((o && o.productores) || []).map(function (x) { return String(x && typeof x === 'object' ? x.p : x).trim(); }).filter(function (n) { return n && n !== 'undefined' && n !== 'null'; }).sort();
          var LL = ((o && o.links) || []).map(function (x) { return String(x && typeof x === 'object' ? x.l : x).trim(); }).filter(Boolean).sort();
          if (JSON.stringify(L) === JSON.stringify(BLOQ) && JSON.stringify(LL) === JSON.stringify(BLOQL)) return;
          BLOQ = L; BLOQL = LL; try { localStorage.setItem('libreta:bloq', JSON.stringify(BLOQ)); localStorage.setItem('libreta:bloqL', JSON.stringify(BLOQL)); } catch (e) {}
          render();
        }).catch(function () {});
    }
    function habilitado(ids) {
      if (esVet()) return true;
      ids = ids || [];
      if (ids.some(esBloq)) return false;
      if (!ids.length) return ACT.some(actOK);
      return ACT.some(function (x) { return actOK(x) && (x.p || []).some(function (q) { return ids.indexOf(q) >= 0; }); });
    }
    function bloqueado(nombre) {
      if (suspendido()) { render(); return; }
      state.error = 'Este tambo' + (nombre ? ' (' + nombre + ')' : '') + ' no está activado en este teléfono. Pedile el link de activación al Dr. Mauro Torterolo.';
      render(); toast('Tambo sin activar');
    }
    function b64u(bytes) { var s = ''; bytes.forEach(function (b) { s += String.fromCharCode(b); }); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
    function unb64u(t) { t = t.replace(/-/g, '+').replace(/_/g, '/'); while (t.length % 4) t += '='; var s = atob(t), u = new Uint8Array(s.length); for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
    function verificar(token) {
      try {
        var parts = token.split('.'), datos = unb64u(parts[0]), firma = unb64u(parts[1]);
        return crypto.subtle.importKey('jwk', PUBKEY, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']).then(function (k) {
          return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, k, firma, datos);
        }).then(function (ok) { return ok ? JSON.parse(new TextDecoder().decode(datos)) : null; }).catch(function () { return null; });
      } catch (e) { return Promise.resolve(null); }
    }
    function firmar(payload) {
      var jwk = JSON.parse(new TextDecoder().decode(unb64u(localStorage.getItem('libreta:vet').replace(/^MTV1\./, ''))));
      var datos = new TextEncoder().encode(JSON.stringify(payload));
      return crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']).then(function (k) {
        return crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k, datos);
      }).then(function (sig) { return b64u(datos) + '.' + b64u(new Uint8Array(sig)); });
    }
    // código corto de activación: número de productor de SysCaw + 6 dígitos de control (distintos para productor y operario)
    var ACT_K = 'gBCSBOVpmL8OCCBwM2XqdlG8';
    function digitos6(msg) {
      return crypto.subtle.importKey('raw', new TextEncoder().encode(ACT_K), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
        .then(function (key) { return crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg)); })
        .then(function (s) { var d = new DataView(s); return ('000000' + (d.getUint32(0) % 1000000)).slice(-6); });
    }
    function codigoPara(p, rol) { return digitos6((rol === 'op' ? 'op' : 'prod') + '|' + p).then(function (c) { return p + ' ' + c; }); }
    function activarCodigo(texto) {
      var s = String(texto || ''), m = s.match(/\*([\d\s]+)\*/); s = m ? m[1] : s.split(/c[oó]digo:?/i).pop(); var d = s.replace(/\D/g, '');
      if (d.length < 7) { toast('Revisá el código: tiene que tener al menos 7 números.'); return Promise.resolve(false); }
      var p = +d.slice(0, -6), c = d.slice(-6);
      return Promise.all([digitos6('prod|' + p), digitos6('op|' + p)]).then(function (r) {
        var rol = r[0] === c ? 'prod' : r[1] === c ? 'op' : null;
        if (!rol) { toast('Ese código no es válido. Revisalo o pedíselo de nuevo al Dr. Torterolo.'); return false; }
        var pl = { p: [p], n: PERFIL.nombre || '', f: today() }; if (rol === 'op') pl.r = 'op';
        ACT = ACT.filter(function (x) { return JSON.stringify(x.p) !== JSON.stringify(pl.p); }).concat([pl]);
        try { localStorage.setItem('libreta:act', JSON.stringify(ACT)); } catch (e) {}
        state.error = ''; render(); toast('¡Listo! Libreta activada' + (rol === 'op' ? ' (operario)' : ''));
        return true;
      });
    }
    /* tambo precargado por link (solo veterinario): los datos están cifrados en el sitio y la clave viaja solo en el link
       (#cargar=<archivo>.<clave>), que el navegador nunca manda al servidor */
    function leerPrecarga(texto) {
      var m = texto != null ? /#cargar=([a-z0-9]+)\.([A-Za-z0-9_\-]+)/.exec(texto) : /^#cargar=([a-z0-9]+)\.([A-Za-z0-9_\-]+)$/.exec(location.hash || '');
      if (!m) { if (texto != null) toast('No encontré un link de tambo en lo que pegaste.'); return; }
      if (texto == null) { try { localStorage.setItem('libreta:ultLink', location.href); } catch (e) {} try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { location.hash = ''; } }
      if (!esVet()) { toast('Este link es solo para el modo veterinario.'); return; }
      state.inicio = false;
      if (!root.crypto || !crypto.subtle || !root.DecompressionStream) { toast('Este teléfono no puede abrir el tambo precargado.'); return; }
      var b64u = function (t) { t = t.replace(/-/g, '+').replace(/_/g, '/'); while (t.length % 4) t += '='; var bin = atob(t), u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; };
      var datos = fetch('datos/' + m[1] + '.bin', { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error('No encontré el tambo precargado (quizás ya se quitó).'); return r.arrayBuffer(); })
        .then(function (buf) {
          return crypto.subtle.importKey('raw', b64u(m[2]), 'AES-GCM', false, ['decrypt']).then(function (k) { return crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(buf, 0, 12) }, k, new Uint8Array(buf, 12)); });
        })
        .then(function (plano) { return new Response(new Blob([plano]).stream().pipeThrough(new DecompressionStream('gzip'))).text(); })
        .then(function (t) { var d = JSON.parse(t); d.unidades = d.unidades || []; d.sel = null; d.unidadesSel = []; return d; });
      datos.catch(function () {});
      state.destino = 'nuevo';
      listo.then(function () { cargarRespaldo(datos, { name: 'tambo-precargado' }, 'pre'); });
    }
    /* ===== link con los datos (productor u operario) =====
       El veterinario sube el tambo cifrado al sitio (datos/<id>.bin, con su permiso de GitHub) y manda un link
       #libreta=<id>.<clave>.<activación firmada>. La clave viaja solo en el link: en el sitio queda cifrado.
       Quien abre el link queda activado (productor u operario) y con el tambo cargado; el link no cambia y, cuando el
       veterinario sube datos nuevos, la app los toma sola al abrirse con internet. */
    var GH_REPO = 'matorterolo-star/Libreta-Torterolo';
    function ghToken() { try { return localStorage.getItem('libreta:gh') || ''; } catch (e) { return ''; } }
    // los datos de los links van siempre a la carpeta de la app oficial (datos/), también si se suben o se abren desde /prueba/:
    // así el productor recibe los datos nuevos aunque el veterinario los actualice desde la versión de prueba
    function dirDatos() { return 'datos/'; }
    function urlDatos(id) { return baseApp().replace(/prueba\/$/, '') + 'datos/' + id + '.bin'; }
    function baseApp() { return location.href.split('#')[0].split('?')[0].replace(/index\.html$/, ''); }
    function lnkMeta(id) { try { return JSON.parse(localStorage.getItem('libreta:lnk:' + id) || 'null'); } catch (e) { return null; } }
    function pedirToken() {
      var t = (prompt('Pegá el permiso (token) de GitHub para subir los datos de los links. Empieza con "github_pat_".', '') || '').trim();
      if (!t) return;
      busy(true, 'Probando el permiso…');
      fetch('https://api.github.com/repos/' + GH_REPO, { headers: { Authorization: 'Bearer ' + t, Accept: 'application/vnd.github+json' } })
        .then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) {
          busy(false);
          if (!j || !j.permissions || !j.permissions.push) { toast('Ese permiso no sirve: tiene que poder escribir en la app (Contents: Read and write).'); return; }
          try { localStorage.setItem('libreta:gh', t); } catch (e) {}
          toast('Permiso guardado. Ya podés mandar links con los datos.'); render();
        }, function () { busy(false); toast('No pude probar el permiso (¿sin internet?).'); });
    }
    function b64std(u) { var s = '', i, n = 0x8000; for (i = 0; i < u.length; i += n) s += String.fromCharCode.apply(null, u.subarray(i, i + n)); return btoa(s); }
    // el tambo activo, completo (todas las unidades), con el formato de un respaldo recién leído
    // SysCaw: número de productor; FOSAPP: 'F' + ProductorId (es el número del productor en el servidor de FOSAPP, distinto en cada tambo);
    // sin número: el código del link
    function idsLink(meta) { return DB.idProd && DB.idProd.length ? DB.idProd : ['L' + meta.id]; }
    function paqueteTambo(meta) {
      var t = tamboAct();
      return leerDB(TAMBOS.activo).then(function (o) {
        if (!o || !o.hist) throw new Error('El tambo no tiene datos cargados.');
        return { animales: o.todos || o.animales || [], bajas: o.bajasT || o.bajas || [], vovsH: o.vovsH || null, ctrls: o.ctrls || [], curvas: o.curvas || null, config: o.config || {}, unidades: o.unidades || [], sel: null, unidadesSel: [], hist: o.hist, codes: o.codes, fecha: o.fecha, desdeHist: o.desdeHist, idProd: o.idProd && o.idProd.length ? o.idProd : ['L' + meta.id], tambo: (t && t.nombre) || PERFIL.nombre || '', origen: o.origen || 'syscaw', idsMano: o.idsMano || null, fotosZaf: o.fotosZaf || null };
      });
    }
    function subirDatos() {
      var tok = ghToken(), meta = lnkMeta(TAMBOS.activo), nuevo = !meta;
      if (nuevo) { var r = crypto.getRandomValues(new Uint8Array(8)), k = crypto.getRandomValues(new Uint8Array(32)); meta = { id: Array.prototype.map.call(r, function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''), k: b64u(k) }; }
      var url = 'https://api.github.com/repos/' + GH_REPO + '/contents/' + dirDatos() + meta.id + '.bin', H = { Authorization: 'Bearer ' + tok, Accept: 'application/vnd.github+json' };
      return paqueteTambo(meta).then(function (d) {
        var json = JSON.stringify({ v: 1, subido: new Date().toISOString(), d: d });
        return new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
      }).then(function (gz) {
        var iv = crypto.getRandomValues(new Uint8Array(12));
        return crypto.subtle.importKey('raw', unb64u(meta.k), 'AES-GCM', false, ['encrypt']).then(function (key) { return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, key, gz); })
          .then(function (ct) { var u = new Uint8Array(12 + ct.byteLength); u.set(iv, 0); u.set(new Uint8Array(ct), 12); return u; });
      }).then(function (u) {
        return (nuevo ? Promise.resolve(null) : fetch(url + '?ref=main', { headers: H, cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (j) { return j && j.sha; }, function () { return null; }))
          .then(function (sha) {
            var body = { message: 'Datos del tambo para link (' + today() + ')', content: b64std(u), branch: 'main' }; if (sha) body.sha = sha;
            return fetch(url, { method: 'PUT', headers: H, body: JSON.stringify(body) });
          }).then(function (r) {
            if (r.status === 401 || r.status === 403) throw new Error('el permiso de GitHub venció o no alcanza. Cargalo de nuevo en Ajustes.');
            if (!r.ok) return r.text().then(function (t) { throw new Error('GitHub respondió ' + r.status + (t ? ': ' + t.slice(0, 120) : '')); });
            try { localStorage.setItem('libreta:lnk:' + TAMBOS.activo, JSON.stringify(meta)); } catch (e) {}
            return meta;
          });
      });
    }
    function linkDatos() {
      var fos = soloLink(DB.origen);
      if (externo(DB.origen) && !fos) { toast('Los tambos de ' + SRC() + ' son solo para el modo veterinario.'); return; }
      if (!fos && (!DB.idProd || !DB.idProd.length)) { toast('Cargá el respaldo de SysCaw de este tambo para mandar el link.'); return; }
      if (!root.CompressionStream || !crypto.subtle) { toast('Este navegador no puede armar el link. Usá Chrome.'); return; }
      if (!ghToken()) { if (confirm('Para mandar links con los datos, primero hay que cargar el permiso de GitHub (se hace una sola vez). ¿Cargarlo ahora?')) { closeSheet(); pedirToken(); } return; }
      closeSheet();
      var m = lnkMeta(TAMBOS.activo);
      $('#sheetXTitle').textContent = 'Link con los datos';
      $('#xopts').innerHTML = '<p class="cap" style="margin:0 0 10px">' + esc(PERFIL.nombre || 'Este tambo') + ': se suben los datos de hoy (cifrados) y se arma el link. ' + (m ? 'Este tambo ya tiene link: quien lo tenga recibe los datos nuevos al abrir la app con internet.' + (soloLink(DB.origen) ? ' Número para bloquearlo: <b>' + esc(idsLink(m).join(', ')) + '</b>.' : '') : 'El link no cambia: cuando cargues un respaldo nuevo, tocá "Solo actualizar los datos".') + '</p>';
      $('#xbtns').innerHTML = '<button class="btn primary big" data-a="lnkprod">Mandar a productor · app completa</button><button class="btn big" data-a="lnkop">Mandar a operario · solo buscar y ficha</button>' + (m ? '<button class="btn big" data-a="lnkact">Solo actualizar los datos</button>' : '') + '<button class="btn" data-a="lnklista">Links mandados · bloquear uno</button><button class="btn" data-a="xcancel">Cancelar</button>';
      $('#sheetX').hidden = false;
    }
    // registro de los links con datos que se mandaron desde este teléfono (solo veterinario)
    function linksMandados(cambiar) { var L = []; try { L = JSON.parse(localStorage.getItem('libreta:links')) || []; } catch (e) {} if (cambiar) { cambiar(L); try { localStorage.setItem('libreta:links', JSON.stringify(L.slice(0, 300))); } catch (e) {} } return L; }
    // si a la misma persona se le mandó más de un link del mismo tambo, queda solo el último (por fecha y hora)
    function linksSinRepetidos(L) {
      var orden = L.map(function (x, i) { return { x: x, i: i }; }).sort(function (a, b) { var ka = (a.x.f || '') + ' ' + (a.x.h || ''), kb = (b.x.f || '') + ' ' + (b.x.h || ''); return ka < kb ? 1 : ka > kb ? -1 : a.i - b.i; });
      var vistos = {}, out = [];
      orden.forEach(function (o) {
        var p = String(o.x.para || '').trim().toLowerCase().replace(/\s+/g, ' ');
        if (p) { var c = p + '|' + String(o.x.n || '').trim().toLowerCase(); if (vistos[c]) return; vistos[c] = 1; }
        out.push(o.x);
      });
      L.length = 0; Array.prototype.push.apply(L, out);
    }
    function linksLista() {
      linksMandados(linksSinRepetidos);
      var L = linksMandados(), bl = state.bloqLinks || BLOQL;
      $('#sheetXTitle').textContent = 'Links mandados';
      $('#xopts').innerHTML = '<p class="cap" style="margin:0 0 10px">Bloquear un link corta a quien lo abrió con él: deja de ver la libreta y de recibir datos nuevos. El productor y los demás links del tambo siguen andando. Se puede desbloquear después.</p>' +
        (L.length ? L.map(function (x) {
          var b = bl.indexOf(x.l) >= 0;
          return '<div class="lnkrow' + (b ? ' bloq' : '') + '"><span><b>' + esc(x.n || 'Tambo') + '</b><small>' + (x.para ? 'Para ' + esc(x.para) + ' · ' : '') + (x.k === 'arch' ? 'Archivo · ' : '') + (x.r === 'op' ? 'Operario' : 'Productor') + ' · ' + A.fmt(x.f) + (x.h ? ' ' + x.h : '') + (b ? ' · <b>bloqueado</b>' : '') + '</small></span><button class="btn" data-a="lnkbloq" data-l="' + esc(x.l) + '">' + (b ? 'Desbloquear' : 'Bloquear') + '</button></div>';
        }).join('') : '<p class="hint">Todavía no hay links registrados en este teléfono (se registran desde esta versión).</p>') +
        '<button class="lnk" data-a="lnkpegbloq" style="display:block;margin:12px 0 0">Bloquear un link que no está en la lista (pegarlo)</button>' +
        '<style>.lnkrow{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 0;border-top:1px solid var(--line)}.lnkrow span{display:flex;flex-direction:column;min-width:0}.lnkrow small{color:var(--muted)}.lnkrow.bloq b{color:var(--vacia)}.lnkrow .btn{min-height:40px;padding:6px 12px}</style>';
      $('#xbtns').innerHTML = '<button class="btn" data-a="xcancel">Cerrar</button>';
      $('#sheetX').hidden = false;
    }
    // escribe bloqueos.json en GitHub (con el permiso de los links): agrega o saca el id del link
    function bloquearLink(lid, bloquear, nota) {
      var tok = ghToken(); if (!tok) { toast('Falta el permiso de GitHub (Ajustes → permiso para links).'); return; }
      if (bloquear && !confirm('¿Bloquear este link? Quien lo tenga deja de ver la libreta la próxima vez que abra la app con internet.')) return;
      var url = 'https://api.github.com/repos/' + GH_REPO + '/contents/bloqueos.json', H = { Authorization: 'Bearer ' + tok, Accept: 'application/vnd.github+json' };
      busy(true, bloquear ? 'Bloqueando el link…' : 'Desbloqueando el link…');
      fetch(url + '?t=' + Date.now(), { headers: H, cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error('No pude leer la lista de bloqueos (' + r.status + ').'); return r.json(); }).then(function (j) {
        var o = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(j.content.replace(/\s/g, '')), function (c) { return c.charCodeAt(0); })));
        o.links = (o.links || []).filter(function (x) { return (x && typeof x === 'object' ? x.l : x) !== lid; });
        if (bloquear) o.links.push({ l: lid, n: nota || '', f: today() });
        var txt = JSON.stringify(o, null, 2) + '\n';
        return fetch(url, { method: 'PUT', headers: H, body: JSON.stringify({ message: (bloquear ? 'Bloquear' : 'Desbloquear') + ' link ' + lid, content: b64std(new TextEncoder().encode(txt)), sha: j.sha }) });
      }).then(function (r) {
        if (!r.ok) throw new Error('No pude guardar la lista de bloqueos (' + r.status + ').');
        var bl = (state.bloqLinks || BLOQL).filter(function (x) { return x !== lid; }); if (bloquear) bl.push(lid); state.bloqLinks = bl;
        busy(false); toast(bloquear ? 'Link bloqueado. Se aplica en 1 o 2 minutos.' : 'Link desbloqueado.'); linksLista();
      }).catch(function (e) { busy(false); toast(e && e.message || 'No se pudo.'); });
    }
    // lista de bloqueos que ve el veterinario (para marcar los bloqueados en la lista)
    function leerBloqLinks() {
      fetch(baseApp().replace(/prueba\/$/, '') + 'bloqueos.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (o) {
        state.bloqLinks = ((o && o.links) || []).map(function (x) { return String(x && typeof x === 'object' ? x.l : x); });
        if (!$('#sheetX').hidden && $('#sheetXTitle').textContent === 'Links mandados') linksLista();
      }).catch(function () {});
    }
    function linkDatosRol(rol) {
      $('#sheetX').hidden = true;
      var para = rol === 'act' ? '' : (prompt('¿Para quién es este link? (opcional: sirve para reconocerlo si un día hay que bloquearlo)', '') || '').trim().slice(0, 60);
      busy(true, 'Subiendo los datos…<small>Quedan cifrados; la clave va solo en el link</small>');
      var nombre = PERFIL.nombre || 'tu tambo';
      subirDatos().then(function (meta) {
        if (rol === 'act') { busy(false); toast('Datos actualizados: en 1 o 2 minutos les llegan a quienes tienen el link.'); return; }
        var pl = { p: idsLink(meta), n: nombre, f: today() }; if (rol === 'op') pl.r = 'op';
        return firmar(pl).then(function (tok) {
          busy(false);
          var link = baseApp() + '#libreta=' + meta.id + '.' + meta.k + '.' + tok;
          linksMandados(function (L) { var hh = new Date(); L.unshift({ l: linkId(tok), n: nombre, r: rol === 'op' ? 'op' : 'prod', f: today(), h: pad2(hh.getHours()) + ':' + pad2(hh.getMinutes()), para: para }); });
          var txt = 'Hola. Este es el link de la *Libreta de vacas* de ' + nombre + (rol === 'op' ? ' (operario)' : '') + ', con los datos ya cargados:\n\n' + link +
            '\n\nTocalo y se abre lista para usar. Cuando haya datos nuevos, se actualiza sola al abrirla con internet.\n\nDr. Mauro Torterolo';
          // el teléfono solo deja abrir "Compartir" justo después de tocar un botón: como la subida tarda, el link se muestra
          // en una hoja con sus botones (compartir, WhatsApp, copiar) en vez de intentar compartirlo solo
          mostrarLinkListo(txt, link, rol);
        });
      }).catch(function (e) { busy(false); toast('No pude subir los datos: ' + (e && e.message || e)); });
    }
    function mostrarLinkListo(txt, link, rol) {
      state.linkTxt = txt; state.linkUrl = link;
      $('#sheetXTitle').textContent = 'Link listo · ' + (rol === 'op' ? 'operario' : 'productor');
      $('#xopts').innerHTML = '<p class="cap" style="margin:0 0 8px">Mandalo ahora. Empieza a funcionar en 1 o 2 minutos (lo que tarda en publicarse).</p><div class="xprev" style="white-space:pre-wrap;word-break:break-all;font-size:13px">' + esc(txt) + '</div>';
      $('#xbtns').innerHTML = (navigator.share ? '<button class="btn primary big" data-a="lnkshare">Compartir (WhatsApp, mail…)</button>' : '') +
        '<button class="btn' + (navigator.share ? '' : ' primary big') + '" data-a="lnkwa">Mandar por WhatsApp</button><button class="btn" data-a="lnkcopy">Copiar el link</button><button class="btn" data-a="xcancel">Cerrar</button>';
      $('#sheetX').hidden = false;
    }
    /* ===== archivo del tambo (sin GitHub) =====
       El veterinario arma un archivo de texto con el tambo (comprimido) y una activación firmada que incluye la huella
       SHA-256 de los datos, y lo manda por WhatsApp. Nada se sube al sitio. Quien lo carga queda activado (productor u
       operario) con el mismo sistema de bloqueo que los links; para datos nuevos se le manda otro archivo, que actualiza
       el mismo tambo (se reconoce por su id). Formato: línea 1 ARCH_MAGIA, línea 2 la activación firmada, línea 3 los datos en base64. */
    var ARCH_MAGIA = 'LIBRETA-TAMBO-1';
    function archMeta(id) { try { return JSON.parse(localStorage.getItem('libreta:arch:' + id) || 'null'); } catch (e) { return null; } }
    function hexAzar(n) { return Array.prototype.map.call(crypto.getRandomValues(new Uint8Array(n)), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
    function archDatos() {
      if (externo(DB.origen) && !soloLink(DB.origen)) { toast('Los tambos de ' + SRC() + ' son solo para el modo veterinario.'); return; }
      if (!soloLink(DB.origen) && (!DB.idProd || !DB.idProd.length)) { toast('Cargá el respaldo de SysCaw de este tambo para mandar el archivo.'); return; }
      if (!root.CompressionStream || !crypto.subtle) { toast('Este navegador no puede armar el archivo. Usá Chrome.'); return; }
      closeSheet();
      $('#sheetXTitle').textContent = 'Archivo del tambo';
      $('#xopts').innerHTML = '<p class="cap" style="margin:0 0 10px">' + esc(PERFIL.nombre || 'Este tambo') + ': se arma un archivo con los datos de hoy para mandar por WhatsApp. No se sube nada a GitHub. Para darle datos nuevos, mandale otro archivo: se actualiza el mismo tambo.</p>';
      $('#xbtns').innerHTML = '<button class="btn primary big" data-a="archprod">Archivo para productor · app completa</button><button class="btn big" data-a="archop">Archivo para operario · solo buscar y ficha</button><button class="btn" data-a="lnklista">Mandados · bloquear uno</button><button class="btn" data-a="xcancel">Cancelar</button>';
      $('#sheetX').hidden = false;
    }
    function archDatosRol(rol) {
      $('#sheetX').hidden = true;
      var para = (prompt('¿Para quién es este archivo? (opcional: sirve para reconocerlo si un día hay que bloquearlo)', '') || '').trim().slice(0, 60);
      var meta = archMeta(TAMBOS.activo); if (!meta) { meta = { id: hexAzar(8) }; try { localStorage.setItem('libreta:arch:' + TAMBOS.activo, JSON.stringify(meta)); } catch (e) {} }
      var nombre = PERFIL.nombre || 'tu tambo', subido = new Date().toISOString();
      busy(true, 'Armando el archivo…');
      var gz;
      paqueteTambo(meta).then(function (d) {
        return new Response(new Blob([JSON.stringify({ v: 1, subido: subido, d: d })]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
      }).then(function (b) { gz = new Uint8Array(b); return crypto.subtle.digest('SHA-256', gz); }).then(function (h) {
        var pl = { p: idsLink(meta), n: nombre, f: today(), a: meta.id, s: subido, h: b64u(new Uint8Array(h)) }; if (rol === 'op') pl.r = 'op';
        return firmar(pl);
      }).then(function (tok) {
        busy(false);
        linksMandados(function (L) { var hh = new Date(); L.unshift({ l: linkId(tok), n: nombre, r: rol === 'op' ? 'op' : 'prod', f: today(), h: pad2(hh.getHours()) + ':' + pad2(hh.getMinutes()), para: para, k: 'arch' }); });
        var f = today(), nomArch = 'Libreta ' + limpiarArchivo(nombre) + (rol === 'op' ? ' (operario)' : '') + ' ' + f.slice(8, 10) + '-' + f.slice(5, 7) + '-' + f.slice(0, 4) + '.txt';
        state.archFile = new File([ARCH_MAGIA + '\n' + tok + '\n' + b64std(gz) + '\n'], nomArch, { type: 'text/plain' });
        state.archTxt = 'Libreta de vacas de ' + nombre + (rol === 'op' ? ' (operario)' : '') + '. Guardá este archivo, abrí la libreta → Ajustes → "Actualizar este tambo" y elegilo.\n\nDr. Mauro Torterolo';
        var kb = Math.round(state.archFile.size / 1024);
        $('#sheetXTitle').textContent = 'Archivo listo · ' + (rol === 'op' ? 'operario' : 'productor');
        $('#xopts').innerHTML = '<p class="cap" style="margin:0 0 8px"><b>' + esc(nomArch) + '</b> · ' + (kb >= 1024 ? (kb / 1024).toFixed(1).replace('.', ',') + ' MB' : kb + ' KB') + '</p><p class="hint" style="margin:0">Mandalo por WhatsApp. En iPhone, el productor lo guarda con "Guardar en Archivos"; en Android queda en Descargas. Después: Ajustes → "Actualizar este tambo" y lo elige.</p>';
        var puede = false; try { puede = !!(navigator.canShare && navigator.canShare({ files: [state.archFile] })); } catch (e) {}
        $('#xbtns').innerHTML = (puede ? '<button class="btn primary big" data-a="archshare">Compartir (WhatsApp, mail…)</button>' : '') + '<button class="btn' + (puede ? '' : ' primary big') + '" data-a="archbajar">Descargar el archivo</button><button class="btn" data-a="xcancel">Cerrar</button>';
        $('#sheetX').hidden = false;
      }).catch(function (e) { busy(false); toast('No pude armar el archivo: ' + (e && e.message || e)); });
    }
    function limpiarArchivo(t) { return String(t || 'tambo').replace(/[\\/:*?"<>|#]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40) || 'tambo'; }
    function archBajar() {
      var f = state.archFile; if (!f) return;
      var u = URL.createObjectURL(f), a = document.createElement('a'); a.href = u; a.download = f.name; document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(u); a.remove(); }, 4000);
      toast('Descargado: mandalo por WhatsApp desde Descargas.');
    }
    function esArchTambo(buf) { if (!buf || buf.byteLength < 20) return false; return new TextDecoder().decode(new Uint8Array(buf, 0, ARCH_MAGIA.length)) === ARCH_MAGIA; }
    function leerArchTambo(buf) {
      if (!root.crypto || !crypto.subtle || !root.DecompressionStream) { state.destino = null; state.error = 'Este teléfono no puede abrir el archivo. Probá con Chrome o actualizá el teléfono.'; render(); return; }
      var L = new TextDecoder().decode(buf).split(/\r?\n/), tok = (L[1] || '').trim(), gz;
      busy(true, 'Abriendo el archivo…');
      verificar(tok).then(function (pl) {
        if (!pl || !pl.p || !pl.a || !pl.h) throw new Error('El archivo no es válido.');
        try { gz = Uint8Array.from(atob((L[2] || '').replace(/\s/g, '')), function (c) { return c.charCodeAt(0); }); } catch (e) { throw new Error('El archivo está incompleto. Pedile uno nuevo al Dr. Mauro Torterolo.'); }
        return crypto.subtle.digest('SHA-256', gz).then(function (h) {
          if (b64u(new Uint8Array(h)) !== pl.h) throw new Error('El archivo fue modificado o está incompleto. Pedile uno nuevo al Dr. Mauro Torterolo.');
          return pl;
        });
      }).then(function (pl) {
        if (!esVet()) {
          pl.lid = linkId(tok); if (BLOQL.indexOf(pl.lid) >= 0) throw new Error('Este archivo fue dado de baja. Pedile uno nuevo al Dr. Mauro Torterolo.');
          ACT = ACT.filter(function (x) { return JSON.stringify(x.p) !== JSON.stringify(pl.p); }).concat([pl]); try { localStorage.setItem('libreta:act', JSON.stringify(ACT)); } catch (e) {}
        }
        return new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).text().then(function (t) {
          var o = JSON.parse(t), d = o.d; d.unidades = d.unidades || []; d.sel = null; d.unidadesSel = [];
          return listo.then(function () {
            var ya = null; TAMBOS.lista.forEach(function (t) { if (t.arch && t.arch.id === pl.a) ya = t; });
            if (ya && ya.arch.subido && (o.subido || '') < ya.arch.subido) { busy(false); toast('Este archivo es más viejo que los datos que ya tenés (del ' + A.fmt(ya.arch.subido.slice(0, 10)) + ').'); state.destino = null; return; }
            if (ya) { TAMBOS.activo = ya.id; state.destino = null; } else state.destino = 'nuevo';
            state.inicio = false;
            state.archPend = { id: pl.a, subido: o.subido || '' };
            cargarRespaldo(Promise.resolve(d), { name: 'archivo' }, 'pre');
          });
        });
      }).catch(function (e) { busy(false); state.destino = null; state.error = 'No pude abrir el archivo: ' + (e && e.message || e); render(); });
    }
    // bajar y descifrar los datos de un link
    function bajarLibreta(id, k) {
      return fetch(urlDatos(id), { cache: 'no-cache' }).then(function (r) { if (!r.ok) { var e = new Error(r.status === 404 ? 'Los datos todavía no están publicados. Probá de nuevo en un par de minutos.' : 'No pude bajar los datos (' + r.status + ').'); e.noPublicado = r.status === 404; throw e; } return r.arrayBuffer(); })
        .then(function (buf) { return crypto.subtle.importKey('raw', unb64u(k), 'AES-GCM', false, ['decrypt']).then(function (key) { return crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(buf, 0, 12) }, key, new Uint8Array(buf, 12)); }); })
        .then(function (plano) { return new Response(new Blob([plano]).stream().pipeThrough(new DecompressionStream('gzip'))).text(); })
        .then(function (t) { var o = JSON.parse(t), d = o.d; d.unidades = d.unidades || []; d.sel = null; d.unidadesSel = []; return { subido: o.subido || '', d: d }; });
    }
    function leerLibreta(texto) {
      var re = /#libreta=([a-f0-9]+)\.([A-Za-z0-9_\-]+)\.([A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+)/;
      var m = re.exec(texto != null ? texto : (location.hash || ''));
      if (!m) { if (texto != null) toast('No encontré un link de libreta en lo que pegaste.'); return false; }
      if (texto == null) { try { localStorage.setItem('libreta:ultLink', location.href); } catch (e) {} try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { location.hash = ''; } }
      if (!root.crypto || !crypto.subtle || !root.DecompressionStream) { toast('Este teléfono no puede abrir el link. Probá con Chrome o actualizá el teléfono.'); return true; }
      state.inicio = false;
      busy(true, 'Abriendo la libreta…');
      verificar(m[3]).then(function (pl) {
        if (!pl || !pl.p) throw new Error('El link no es válido.');
        if (!esVet()) { pl.lid = linkId(m[3]); if (BLOQL.indexOf(pl.lid) >= 0) throw new Error('Este link fue dado de baja. Pedile uno nuevo al Dr. Mauro Torterolo.'); ACT = ACT.filter(function (x) { return JSON.stringify(x.p) !== JSON.stringify(pl.p); }).concat([pl]); try { localStorage.setItem('libreta:act', JSON.stringify(ACT)); } catch (e) {} }
        // recién generado, el link puede tardar 1 o 2 minutos en publicarse: se reintenta solo hasta 4 minutos
        var intento = 0;
        var probar = function () {
          return bajarLibreta(m[1], m[2]).catch(function (e) {
            if (!e || !e.noPublicado || ++intento > 12) throw e;
            busy(true, 'Esperando que se publiquen los datos…<small>Recién generado, el link tarda 1 o 2 minutos. No cierres la app.</small>');
            return new Promise(function (ok) { setTimeout(ok, 20000); }).then(probar);
          });
        };
        return probar();
      }).then(function (pk) {
        return listo.then(function () {
          var ya = null; TAMBOS.lista.forEach(function (t) { if (t.lnkIn && t.lnkIn.id === m[1]) ya = t; });
          if (ya) { TAMBOS.activo = ya.id; state.destino = null; } else state.destino = 'nuevo';
          state.lnkPend = { id: m[1], k: m[2], subido: pk.subido };
          cargarRespaldo(Promise.resolve(pk.d), { name: 'link' }, 'pre');
        });
      }).catch(function (e) { busy(false); state.error = 'No pude abrir el link: ' + (e && e.message || e); render(); });
      return true;
    }
    // al abrir la app con internet: si el tambo vino por link y hay datos más nuevos, se actualiza solo
    function actualizarDesdeLink(aviso) {
      if (suspendido()) return;
      var t = tamboAct(); if (!t || !t.lnkIn || !root.DecompressionStream) return;
      if (navigator.onLine === false) { if (aviso) toast('Sin internet: probá de nuevo cuando tengas conexión.'); return; }
      if (aviso) busy(true, 'Buscando datos nuevos…');
      bajarLibreta(t.lnkIn.id, t.lnkIn.k).then(function (pk) {
        if (aviso) busy(false);
        if (!pk.subido || pk.subido <= (t.lnkIn.subido || '')) { if (aviso) toast('Ya tenés los últimos datos' + (t.lnkIn.subido ? ' (del ' + A.fmt(t.lnkIn.subido.slice(0, 10)) + ')' : '') + '.'); return; }
        var ids = pk.d.idProd || [];
        if (ids.length && !habilitado(ids)) {
          var ya = ACT.filter(function (x) { return (x.p || []).indexOf('L' + t.lnkIn.id) >= 0; })[0];
          if (ya) { ids.forEach(function (q) { if (ya.p.indexOf(q) < 0) ya.p.push(q); }); try { localStorage.setItem('libreta:act', JSON.stringify(ACT)); } catch (e) {} }
        }
        state.destino = null; state.lnkPend = { id: t.lnkIn.id, k: t.lnkIn.k, subido: pk.subido };
        cargarRespaldo(Promise.resolve(pk.d), { name: 'link' }, 'pre');
      }).catch(function () { if (aviso) { busy(false); toast('No pude buscar datos nuevos. Probá de nuevo más tarde.'); } });
    }
    function pedirCodigo() { var t = prompt('Escribí el código de activación que te mandó el Dr. Mauro Torterolo'); if (t) activarCodigo(t); }
    function leerActivacion(texto) {
      var m = texto != null ? (/#act=([A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+)/.exec(texto) || /([A-Za-z0-9_\-]{20,}\.[A-Za-z0-9_\-]{40,})/.exec(texto)) : /^#act=([A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+)$/.exec(location.hash || '');
      if (!m) { if (texto != null) toast('No encontré un link de activación en lo que pegaste.'); return Promise.resolve(false); }
      if (texto == null) { try { localStorage.setItem('libreta:ultLink', location.href); } catch (e) {} try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { location.hash = ''; } }
      return verificar(m[1]).then(function (pl) {
        if (!pl || !pl.p) { toast('El link de activación no es válido.'); return false; }
        ACT = ACT.filter(function (x) { return JSON.stringify(x.p) !== JSON.stringify(pl.p); }).concat([pl]);
        try { localStorage.setItem('libreta:act', JSON.stringify(ACT)); } catch (e) {}
        toast('Libreta activada para ' + (pl.n || 'este tambo')); state.error = ''; render();
        return true;
      });
    }
    // pegar el link dentro de la app (sirve cuando el link se abrió en otro navegador, o en el ícono del escritorio del iPhone)
    function codigoHTML() {
      return '<input id="actCod" class="actcod" type="text" inputmode="numeric" autocomplete="off" placeholder="Código" aria-label="Código de activación">' +
        '<button class="btn primary big" data-a="actcod">Activar</button>' +
        '<button class="lnk" data-a="pegaract" style="display:block;margin:14px auto 0">¿Te mandaron un link? Pegalo acá</button>';
    }
    /* iPhone: la app anclada al inicio no comparte datos con Safari; se ofrece copiar el link para pegarlo en la app anclada */
    function esIOS() { return /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
    function esAnclada() { try { return !!navigator.standalone || matchMedia('(display-mode: standalone)').matches; } catch (e) { return false; } }
    function iosTipHTML() {
      var l = '', x = ''; try { l = localStorage.getItem('libreta:ultLink') || ''; x = localStorage.getItem('libreta:iostip') || ''; } catch (e) {}
      if (!l || x === '1' || !esIOS() || esAnclada()) return '';
      return '<style>.iostip{background:var(--surface);border:2px solid var(--gold);border-radius:14px;padding:12px 14px;margin:0 0 14px;font-size:15px;line-height:1.4}.iostip p{margin:4px 0}.iostip ol{margin:4px 0 10px;padding-left:22px}.iostip li{margin:2px 0}.iostipb{display:flex;gap:8px}.iostipb .btn{flex:1}</style><div class="iostip"><b>¿La vas a anclar al inicio del iPhone?</b><p>La app anclada no ve lo que abriste en Safari. Hacelo así:</p><ol><li>Tocá <b>Copiar link</b>.</li><li>En Safari: Compartir → <b>Agregar a inicio</b>.</li><li>Abrila desde el ícono y tocá <b>¿Te mandaron un link? Pegalo acá</b>.</li></ol>' +
        '<div class="iostipb"><button class="btn primary" data-a="ioscopy">Copiar link</button><button class="btn" data-a="iostipx">Listo</button></div></div>';
    }
    function iosCopiar() {
      var l = ''; try { l = localStorage.getItem('libreta:ultLink') || ''; } catch (e) {}
      if (!l) return;
      var manual = function () { prompt('Copiá el link (mantené apretado para seleccionarlo):', l); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(l).then(function () { toast('Link copiado. Ahora: Compartir → Agregar a inicio.'); }, manual); else manual();
    }
    function pegarActivacion() {
      var pedir = function (pre) { var t = prompt(esVet() ? 'Pegá acá el link del tambo' : 'Pegá acá el link que te mandó el Dr. Mauro Torterolo', pre || ''); if (t) { if (/#libreta=/.test(t)) leerLibreta(t); else if (/#cargar=/.test(t)) leerPrecarga(t); else leerActivacion(t); } };
      if (navigator.clipboard && navigator.clipboard.readText) navigator.clipboard.readText().then(function (t) { if (/#libreta=/.test(t || '')) leerLibreta(t); else if (/#cargar=/.test(t || '')) leerPrecarga(t); else if (/#act=/.test(t || '')) leerActivacion(t); else pedir(''); }, function () { pedir(''); });
      else pedir('');
    }
    /* copia de la clave de veterinario: para pasar el modo veterinario a otro teléfono (las activaciones de los productores dependen de esta clave) */
    function copiarClaveVet() {
      var k = ''; try { k = localStorage.getItem('libreta:vet') || ''; } catch (e) {}
      if (!esVet() || !k) { toast('El modo veterinario no está activo en este teléfono.'); return; }
      if (!confirm('Tu clave de veterinario da acceso a todo y firma las activaciones de los productores. Guardala en un lugar seguro y no se la pases a nadie. ¿Copiarla?')) return;
      closeSheet();
      var manual = function () { prompt('Copiá tu clave (mantené apretado el texto para seleccionarlo):', k); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(k).then(function () { toast('Clave copiada. Pegala en un lugar seguro.'); }, manual);
      else manual();
    }
    // entrada al modo veterinario en un teléfono nuevo: abrir la app con el link …/#vet (el botón de Ajustes ya no se ve fuera del modo veterinario)
    function vetDeHash() {
      if ((location.hash || '') !== '#vet') return false;
      try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { location.hash = ''; }
      if (!esVet()) setTimeout(modoVet, 400);
      return true;
    }
    function modoVet() {
      if (esVet()) { if (confirm('¿Salir del modo veterinario en este teléfono? Vas a necesitar tu clave para volver.')) { try { localStorage.removeItem('libreta:vet'); } catch (e) {} closeSheet(); toast('Modo veterinario desactivado'); } return; }
      var k = (prompt('Pegá tu clave de veterinario') || '').trim(); if (!k) return;
      // se guarda recién después de comprobarla (antes se guardaba primero y un texto cualquiera quedaba como clave)
      vetClaveOK(k).then(function (ok) {
        if (ok) { try { localStorage.setItem('libreta:vet', k); } catch (e) {} toast('Modo veterinario activo'); openSheet('Ajustes'); }
        else { try { localStorage.removeItem('libreta:vet'); } catch (e) {} toast('Esa clave no es válida.'); }
      });
    }
    // operario: solo Buscar y la ficha. El tipo de acceso va dentro de la firma.
    function esOperario() { return !esVet() && ACT.length > 0 && !ACT.some(function (x) { return x.r !== 'op'; }); }
    function enviarActivacion() {
      if (externo(DB.origen)) { toast('Los tambos de ' + SRC() + ' son solo para el modo veterinario: no se activan para productores.'); return; }
      if (!DB.idProd || !DB.idProd.length) { toast('Cargá el respaldo de SysCaw de este tambo para generar la activación.'); return; }
      closeSheet();
      $('#sheetXTitle').textContent = '¿Para quién es la activación?';
      $('#xopts').innerHTML = '<p class="cap" style="margin:0 0 10px">' + esc(PERFIL.nombre || 'Este tambo') + '</p>';
      $('#xbtns').innerHTML = '<button class="btn primary big" data-a="actprod">Productor · app completa</button><button class="btn big" data-a="actop">Operario · solo buscar y ficha</button><button class="btn" data-a="xcancel">Cancelar</button>';
      $('#sheetX').hidden = false;
    }
    function enviarActivacionRol(rol) {
      if (externo(DB.origen)) { toast('Los tambos de ' + SRC() + ' son solo para el modo veterinario: no se activan para productores.'); return; }
      $('#sheetX').hidden = true;
      var base = location.href.split('#')[0].split('?')[0].replace(/prueba\/(index\.html)?$/, '').replace(/index\.html$/, '');
      codigoPara(DB.idProd[0], rol).then(function (cod) {
        var txt = 'Hola. Para usar la *Libreta de vacas* de ' + (PERFIL.nombre || 'tu tambo') + (rol === 'op' ? ' (operario)' : '') + ':\n\n' +
          '1. Entrá acá: ' + base + '\n' +
          '2. Escribí este código: *' + cod + '*\n\nDr. Mauro Torterolo';
        if (navigator.share) navigator.share({ text: txt }).catch(function () {}); else window.open('https://wa.me/?text=' + encodeURIComponent(txt), '_blank');
        toast('Código: ' + cod);
      }, function () { toast('No pude generar el código.'); });
    }


    /* ----- informe anual (solo modo veterinario), con el formato de los informes del Dr. Torterolo; se guarda como PDF desde Imprimir ----- */
    function infMeses(modo) {
      var ref = DB.fecha || today(), y = +ref.slice(0, 4), m = +ref.slice(5, 7);
      if (modo === 'ej') { y--; m = 12; } // el último año cerrado (enero a diciembre); el julio–junio no va más (1/12/2026)
      var out = [];
      for (var i = 11; i >= 0; i--) { var mm = m - i, yy = y; while (mm < 1) { mm += 12; yy--; } out.push({ key: yy + '-' + pad2(mm), label: A.MESES[mm - 1], anio: yy, mid: yy + '-' + pad2(mm) + '-15' }); }
      return out;
    }
    // todos los animales de todas las unidades; cada cálculo usa la unidad en la que estaba el animal en esa fecha
    function infLista() {
      var H = DB.hist || {};
      return (DB.todos || DB.animales).map(function (a) { return { a: a, h: H[a.rp] }; }).concat((DB.bajasT || DB.bajas || []).map(function (b) { return { a: b, h: H[b.key] }; })).filter(function (x) { return x.h; });
    }
    function unidadEn(x, D) {
      var mv = x.h.mv; if (!mv || !mv.length) return x.a.u;
      var u = null; mv.forEach(function (m) { if (m[0] <= D) u = m[1]; });
      return u != null && u >= 0 ? u : (u == null ? mv[0][2] : -1);
    }
    function enSel(u) { return !DB.sel || !DB.sel.length || DB.sel.indexOf(u) >= 0; }
    // fecha de concepción de la lactancia que empieza en el parto i
    function concLac(h, i) {
      var p = h.pa[i], np = h.pa[i + 1], hasta = np ? np[0] : '9999';
      var sv = h.ev.filter(function (e) { return e[1] === 'S' && e[0] > p[0] && e[0] < hasta; });
      if (np) { var est = A.addDays(np[0], -A.GEST), best = null; sv.forEach(function (e) { var d = Math.abs(A.diffDays(e[0], est)); if (d <= 20 && (!best || d < best[1])) best = [e[0], d]; }); return { sv: sv, conc: best ? best[0] : null }; }
      var pos = h.ta.filter(function (t) { return t[0] > p[0] && esPren(t[1]); });
      if (pos.length) { var T = pos[pos.length - 1][0], antes = sv.filter(function (e) { return e[0] <= T; }); return { sv: sv, conc: antes.length ? antes[antes.length - 1][0] : null }; }
      return { sv: sv, conc: null };
    }
    // VO y VS: promedio de todos los días de cada mes, reconstruido con partos, secados (cierre de lactancia) y bajas de SysCaw.
    // VM = VO + VS (+ las vacas dadas de baja de las que no hay fecha de secado guardada)
    function vovsMeses(M, L) {
      L = L || infLista();
      var estado = function (x, D) {
        if (x.a.bTipo && x.a.bFecha && x.a.bFecha <= D) return null;
        var pa = x.h.pa, k = -1; for (var q = 0; q < pa.length; q++) if (pa[q][0] <= D) k = q;
        // sin parto anotado todavía: cuenta como vaca solo si su PRIMER parto anotado es de 2ª lactancia o más (ya era vaca antes
        // de la historia). Antes miraba cualquier parto y contaba como vacas a las vaquillonas antes de su primer parto (1/12/2026)
        if (k < 0) { var p0 = pa[0]; return p0 && p0[1] >= 2 && A.diffDays(p0[0], D) <= 400 * (p0[1] - 1) ? 'M' : null; }
        var p = pa[k], np = pa[k + 1], seco = p[5] || (np ? A.addDays(np[0], -A.SECADO) : null);
        return seco && seco <= D ? 'S' : 'O';
      };
      var vo = [], vs = [], vm = [], ref = DB.fecha || today();
      M.forEach(function (m) {
        var y = +m.key.slice(0, 4), mm = +m.key.slice(5, 7), dias = new Date(y, mm, 0).getDate(), o = 0, s = 0, x0 = 0, n = 0;
        for (var dd = 1; dd <= dias; dd++) {
          var D = m.key + '-' + pad2(dd); if (D > ref) break; n++;
          L.forEach(function (x) { if (!x.h.pa.length || !enSel(unidadEn(x, D))) return; var e = estado(x, D); if (e === 'O') o++; else if (e === 'S') s++; else if (e === 'M') x0++; });
        }
        vo.push(n ? o / n : null); vs.push(n ? s / n : null); vm.push(n ? (o + s + x0) / n : null);
      });
      return { vo: vo, vs: vs, vm: vm };
    }
    function infDatos(modo) {
      var M = infMeses(modo), desde = M[0].key + '-01', hasta = M[11].key + '-31', L = infLista();
      var R = vovsMeses(M, L), vo = R.vo, vs = R.vs, vm = R.vm;
      var av = function (l) { var v = l.filter(function (x) { return x != null; }); return v.length ? v.reduce(function (s, x) { return s + x; }, 0) / v.length : null; };
      // partos ocurridos (sin abortos)
      var pv = M.map(function () { return 0; }), pq = pv.slice(), ab = 0;
      L.forEach(function (x) { x.h.pa.forEach(function (p) {
        if (p[0] < desde || p[0] > hasta) return;
        if (!enSel(unidadEn(x, p[0]))) return;
        if (/^A/.test(p[2] || '')) { ab++; return; }
        var k = M.map(function (m) { return m.key; }).indexOf(p[0].slice(0, 7)); if (k < 0) return;
        if (p[1] === 1) pq[k]++; else pv[k]++;
      }); });
      // concentración: los 6 meses seguidos con más partos
      var best = null; for (var i = 0; i <= 6; i++) { var s = 0; for (var j = i; j < i + 6; j++) s += pv[j] + pq[j]; if (!best || s > best.s) best = { i: i, s: s }; }
      // indicadores de la temporada de servicios (vacas): desde el inicio elegido hasta el último servicio
      var ini = inicio21(), ref = DB.fecha || today(), fin = null;
      var finT = finZaf(ini) < ref ? finZaf(ini) : ref; // la temporada no pasa del fin de la zafra (si no, en un ejercicio cerrado se mete la zafra siguiente)
      L.forEach(function (x) { x.h.ev.forEach(function (e) { if (e[1] === 'S' && e[0] >= ini && e[0] <= finT && (!fin || e[0] > fin) && enSel(unidadEn(x, e[0]))) fin = e[0]; }); });
      var ips = [], ipp = [], nServ = 0, nPren = 0, apt = 0, pre = 0, srv = 0;
      // servicios por preñez: como la concepción de los ciclos cerrados, solo servicios hechos al menos 28 días antes del
      // último tacto (si no, las que repiten se conocen antes que las preñadas y la cuenta se infla)
      var ultT = null; L.forEach(function (x) { x.h.ta.forEach(function (t) { if (t[0] <= (POBCORTE ? POBCORTE.tacto : ref) && (!ultT || t[0] > ultT) && enSel(unidadEn(x, t[0]))) ultT = t[0]; }); });
      var finS = ultT ? A.addDays(ultT, -28) : null; if (finS && fin && finS > fin) finS = fin;
      var nServS = 0, nPrenS = 0;
      if (fin) L.forEach(function (x) {
        var h = x.h;
        h.pa.forEach(function (p, i) {
          if (!enSel(unidadEn(x, p[0]))) return;
          var c = concLac(h, i);
          var s1 = c.sv[0];
          if (s1 && s1[0] >= ini && s1[0] <= fin) ips.push(A.diffDays(s1[0], p[0]));
          // servicios por preñez: solo servicios con resultado conocido (igual que la concepción): el que preñó, o uno que
          // repitió (hubo otro servicio después o tacto vacía 25 días o más después). No cuentan los servicios todavía sin
          // resultado (servidas sin tacto) ni los hechos después de la concepción
          var vac = h.ta.filter(function (t) { return t[0] > p[0] && !esPren(t[1]); }).map(function (t) { return t[0]; });
          c.sv.forEach(function (e, j) {
            if (e[0] < ini || !finS || e[0] > finS) return;
            if (c.conc) { if (e[0] <= c.conc) nServS++; return; }
            var luego = c.sv[j + 1] || vac.some(function (d) { return d > e[0] && A.diffDays(d, e[0]) >= 25; });
            if (luego) nServS++;
          });
          if (c.conc && finS && c.conc >= ini && c.conc <= finS) nPrenS++;
          c.sv.forEach(function (e) { if (e[0] >= ini && e[0] <= fin) nServ++; });
          if (c.conc && c.conc >= ini && c.conc <= fin) { nPren++; ipp.push(A.diffDays(c.conc, p[0])); }
        });
      });
      // % de vacas servidas y % preñez general (30/11/2026): sobre las vacas que hay que servir, las mismas de la zafra.
      // Entran las del rodeo al inicio que no estaban preñadas y las que paren durante la temporada, si cumplen la espera
      // voluntaria antes del último servicio. No entran los descartes ni las que se van antes de cumplir la espera.
      if (fin) A.zafraPren(zafAn(), esPren, esVacia, ini, fin, pevActual(), ref).forEach(function (z) { if (z.excl) return; apt++; if (z.conc) pre++; if (z.sz) srv++; });
      var an = DB.animales.map(function (a) { return { h: DB.hist[a.rp], salida: null, desc: a.dFecha || (a.rech ? '0000' : null) }; })
        .concat((DB.bajas || []).map(function (b) { return { h: DB.hist[b.key], salida: b.bFecha, desc: b.dFecha || null }; }));
      var CY = fin ? A.ciclos21(an, esPren, ini, pevActual(), ref) : [], Tc = { aptas: 0, serv: 0, pren: 0, sOk: 0, sMal: 0 };
      CY.forEach(function (c) { if (c.cerrado) ['aptas', 'serv', 'pren', 'sOk', 'sMal'].forEach(function (k) { Tc[k] += c[k]; }); });
      return { M: M, vo: vo, vs: vs, vm: vm, avo: av(vo), avs: av(vs), avm: av(vm), pv: pv, pq: pq, ab: ab, best: best, ini: ini, fin: fin,
        ips: av(ips), spp: nPrenS ? nServS / nPrenS : null, sppN: nServS, sppP: nPrenS, sppHasta: finS, ipp: av(ipp), pg: apt ? pre / apt * 100 : null, ps: apt ? srv / apt * 100 : null, apt: apt, pre: pre, srv: srv,
        det: Tc.aptas ? Tc.serv / Tc.aptas * 100 : null, con: Tc.sOk + Tc.sMal ? Tc.sOk / (Tc.sOk + Tc.sMal) * 100 : null, tp: Tc.aptas ? Tc.pren / Tc.aptas * 100 : null };
    }
    function infBarras(M, series, H, opt) {
      // barras agrupadas (series lado a lado) con el valor escrito en cada barra
      opt = opt || {}; var W = 520, ml = 34, mr = 6, mt = 14, mb = 22, ns = series.length;
      var max = 0; series.forEach(function (s) { s.v.forEach(function (v) { if (v > max) max = v; }); }); max = max ? max * 1.1 : 1;
      var paso = Math.pow(10, Math.floor(Math.log10(max / 4))); [1, 2, 2.5, 5, 10].some(function (k) { if (k * paso * 4 >= max) { paso *= k; return true; } }); max = paso * 4;
      var gw = (W - ml - mr) / M.length, bw = Math.min(16, (gw - 8) / ns), Y = function (v) { return H - mb - v / max * (H - mt - mb); };
      var s = '';
      for (var t = 0; t <= 4; t++) { var v = max * t / 4; s += '<line class="lgrid" x1="' + ml + '" x2="' + (W - mr) + '" y1="' + Y(v).toFixed(1) + '" y2="' + Y(v).toFixed(1) + '"/><text class="ilbl" x="' + (ml - 4) + '" y="' + (Y(v) + 3).toFixed(1) + '" text-anchor="end">' + nf(v) + '</text>'; }
      if (opt.marco) s += '<rect class="imarco" x="' + (ml + opt.marco.i * gw + 1) + '" y="' + (mt - 10) + '" width="' + (6 * gw - 2) + '" height="' + (H - mb - mt + 10) + '"/><text class="ival" x="' + (ml + opt.marco.i * gw + 6) + '" y="' + (mt + 2) + '">' + opt.marco.t + '</text>';
      M.forEach(function (m, i) {
        var x0 = ml + i * gw + (gw - bw * ns) / 2;
        series.forEach(function (sr, k) {
          var v = sr.v[i]; if (v == null) return;
          var x = x0 + k * bw, y = Y(v);
          s += '<rect class="ib ' + sr.c + '" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + (bw - 1.5).toFixed(1) + '" height="' + (H - mb - y).toFixed(1) + '"/>';
          if (opt.valores !== false && v) s += '<text class="ival" x="' + (x + bw / 2 - 0.7).toFixed(1) + '" y="' + (y - 3).toFixed(1) + '" text-anchor="middle">' + nf(v) + '</text>';
        });
        s += '<text class="ilbl" x="' + (ml + i * gw + gw / 2).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle">' + (m.lbl || (m.label.charAt(0).toUpperCase() + m.label.slice(1) + String(m.anio).slice(2))) + '</text>';
      });
      return '<svg class="ichart" viewBox="0 0 ' + W + ' ' + H + '">' + s + '</svg>';
    }
    function infDisp(V, porRod) {
      var W = 520, H = 210, ml = 30, mr = 70, mt = 8, mb = 26;
      var xmax = Math.max(400, Math.ceil(Math.max.apply(null, V.map(function (v) { return v.del; })) / 100) * 100), ymax = Math.max(40, Math.ceil(Math.max.apply(null, V.map(function (v) { return v.lt; })) / 10) * 10);
      var X = function (d) { return ml + d / xmax * (W - ml - mr); }, Y = function (l) { return H - mb - l / ymax * (H - mt - mb); }, s = '';
      for (var t = 0; t <= ymax; t += 10) s += '<line class="lgrid" x1="' + ml + '" x2="' + (W - mr) + '" y1="' + Y(t) + '" y2="' + Y(t) + '"/><text class="ilbl" x="' + (ml - 4) + '" y="' + (Y(t) + 3) + '" text-anchor="end">' + t + '</text>';
      for (t = 0; t <= xmax; t += 100) s += '<text class="ilbl" x="' + X(t) + '" y="' + (H - 12) + '" text-anchor="middle">' + t + '</text>';
      s += '<text class="ilbl" x="' + ((ml + W - mr) / 2) + '" y="' + (H - 1) + '" text-anchor="middle">DEL</text><text class="ilbl" transform="translate(9 ' + (H / 2) + ') rotate(-90)" text-anchor="middle">Leche</text>';
      var forma = ['dot1', 'sq2', 'dot3', 'sq4'];
      V.forEach(function (v) {
        var k = porRod.indexOf(v.a.rod || '—'), c = forma[k % 4], x = X(Math.min(v.del, xmax)).toFixed(1), y = Y(v.lt).toFixed(1);
        s += c.indexOf('sq') === 0 ? '<rect class="ip ' + c + '" x="' + (x - 3) + '" y="' + (y - 3) + '" width="6" height="6"/>' : '<circle class="ip ' + c + '" cx="' + x + '" cy="' + y + '" r="3.2"/>';
      });
      porRod.forEach(function (r, k) { var c = forma[k % 4], y = mt + 20 + k * 16, x = W - mr + 12; s += (c.indexOf('sq') === 0 ? '<rect class="ip ' + c + '" x="' + (x - 3) + '" y="' + (y - 3) + '" width="6" height="6"/>' : '<circle class="ip ' + c + '" cx="' + x + '" cy="' + y + '" r="3.2"/>') + '<text class="ilbl" x="' + (x + 8) + '" y="' + (y + 3) + '">' + esc(r) + '</text>'; });
      return '<svg class="ichart" viewBox="0 0 ' + W + ' ' + H + '">' + s + '</svg>';
    }
    function informeHTML() {
      var modo = state.infModo || '12', D = infDatos(modo), f1 = function (v, d) { return v == null ? '–' : nf(v, d || 0); };
      var tv = D.pv.reduce(function (s, x) { return s + x; }, 0), tq = D.pq.reduce(function (s, x) { return s + x; }, 0), tt = tv + tq;
      var titulo = DB.unidad || PERFIL.nombre || 'Tambo', mmaa = function (f) { return f ? f.slice(5, 7) + '/' + f.slice(2, 4) : ''; };
      var sec = function (t, x) { return '<h3 class="ish">' + t + '</h3>' + x; };
      var lado = function (h) { return '<div class="iside">' + h + '</div>'; };
      // página 1
      var p1 = '<div class="ipag"><p class="iprod">' + esc(PERFIL.nombre || '') + '</p><h2 class="ititle">' + esc(titulo) + '</h2>' +
        sec('Relación VO/VM', '<div class="irow"><div class="ibox">' + infBarras(D.M, [{ v: D.vo.map(function (v) { return v == null ? null : Math.round(v); }), c: 'b1' }, { v: D.vm.map(function (v) { return v == null ? null : Math.round(v); }), c: 'b2' }], 190) +
          '<div class="ileg"><span><i class="b1"></i>VO</span><span><i class="b2"></i>VM</span></div></div>' +
          lado('<small>REL VO/VM</small><b>' + (D.avo != null && D.avm ? nf(D.avo / D.avm, 2) : '–') + '</b><span>' + f1(D.avo) + ' VO<br>' + f1(D.avs) + ' VS<br>' + f1(D.avm) + ' VM</span>') + '</div>' +
          '<p class="inote">Promedio diario de cada mes, calculado con los partos, secados y bajas de ' + SRC() + '. VM = vacas en ordeñe + secas.</p>') +
        sec('Partos ocurridos', '<div class="irow">' + lado('<small>PARTOS VACA</small><b>' + tv + '</b><span>' + (D.avm ? nf(tv / D.avm * 100, 0) + '% VM' : '') + '</span>') +
          '<div class="ibox">' + infBarras(D.M, [{ v: D.pv, c: 'b1' }, { v: D.pq, c: 'b3' }], 170, { valores: false, marco: tt && D.best.s ? { i: D.best.i, t: nf(D.best.s / tt * 100, 0) + ' %' } : null }) +
          '<table class="itbl"><tr><th></th>' + D.M.map(function (m) { return '<th>' + m.label.charAt(0).toUpperCase() + m.label.slice(1) + String(m.anio).slice(2) + '</th>'; }).join('') + '</tr>' +
          '<tr><td><i class="b3"></i>Vaq</td>' + D.pq.map(function (v) { return '<td>' + v + '</td>'; }).join('') + '</tr><tr><td><i class="b1"></i>Vacas</td>' + D.pv.map(function (v) { return '<td>' + v + '</td>'; }).join('') + '</tr></table></div>' +
          lado('<small>PARTOS VAQ</small><b>' + tq + '</b><span>' + (D.avm ? nf(tq / D.avm * 100, 0) + '% VM' : '') + '</span>') + '</div>' +
          (D.ab ? '<p class="inote">Además, ' + D.ab + (D.ab === 1 ? ' aborto' : ' abortos') + ' en el período. El recuadro marca los 6 meses seguidos con más partos.</p>' : '<p class="inote">El recuadro marca los 6 meses seguidos con más partos.</p>')) +
        sec('Indicadores reproductivos' + (D.fin ? ' <small>(' + mmaa(D.ini) + ' – ' + mmaa(D.fin) + ')</small>' : ''), D.fin ? '<table class="iind">' +
          '<tr><td>Intervalo parto servicio</td><td>' + f1(D.ips) + '</td></tr><tr><td>Servicios por preñez</td><td>' + f1(D.spp, 1) + '</td></tr><tr><td>Intervalo parto preñez</td><td>' + f1(D.ipp) + '</td></tr><tr><td>% Preñez general</td><td>' + f1(D.pg) + '</td></tr>' +
          '<tr class="isep"><td></td><td></td></tr><tr><td>Detección de celo (%)</td><td>' + f1(D.det, 1) + '</td></tr><tr><td>% Concepción</td><td>' + f1(D.con) + '</td></tr><tr><td>Tasa de preñez (%)</td><td>' + f1(D.tp) + '</td></tr></table>' : '<p class="inote">Sin servicios desde el inicio de la temporada elegido en Rodeo.</p>') +
        '</div>';
      // página 2
      var C = controlLechero(), V = C.V, rods = [];
      DB.animales.forEach(function (a) { if ((a.cat === 'vaca' || !a.cat) && rods.indexOf(a.rod || '—') < 0) rods.push(a.rod || '—'); });
      rods.sort();
      var vByRp = {}; V.forEach(function (v) { vByRp[v.a.rp] = v; });
      var st = function (l) { return l.length ? [l.reduce(function (s, x) { return s + x; }, 0) / l.length, Math.max.apply(null, l), Math.min.apply(null, l)] : [null, null, null]; };
      var fila = function (nom, A_) {
        var lt = [], del = [], ec = [], sdL = 0, sdE = 0, g = { pr: 0, nr: 0, va: 0, sd: 0 }, la = [0, 0, 0], ref = DB.fecha || today();
        A_.forEach(function (a) {
          var v = vByRp[a.rp]; if (v) lt.push(v.lt); else sdL++;
          if (a.pFecha) del.push(A.diffDays(ref, a.pFecha));
          var h = DB.hist[a.rp]; if (h && h.ec) ec.push(h.ec[1]); else sdE++;
          if (a.estado === 'prenada') g.pr++; else if (a.estado === 'servida') g.nr++; else if (a.estado === 'sin' && !a.sFecha && !a.tFecha) g.sd++; else g.va++;
          la[Math.min(2, Math.max(0, (a.pN || 1) - 1))]++;
        });
        var a1 = st(lt), a2 = st(del), a3 = st(ec);
        return '<tr><td><b>' + esc(nom) + '</b></td><td>' + A_.length + '</td><td>' + f1(a1[0], 1) + '</td><td>' + f1(a1[1], 1) + '</td><td>' + f1(a1[2], 1) + '</td><td>' + (sdL || '') + '</td>' +
          '<td>' + f1(a2[0]) + '</td><td>' + f1(a2[1]) + '</td><td>' + f1(a2[2]) + '</td>' +
          '<td>' + f1(a3[0], 1) + '</td><td>' + f1(a3[1], 1) + '</td><td>' + f1(a3[2], 1) + '</td><td>' + (sdE || '') + '</td>' +
          '<td>' + g.pr + '</td><td>' + g.nr + '</td><td>' + g.va + '</td><td>' + (g.sd || '') + '</td><td>' + la[0] + '</td><td>' + la[1] + '</td><td>' + la[2] + '</td></tr>';
      };
      var enProd = DB.animales.filter(function (a) { return a.cat === 'vaca' || !a.cat; });
      var tabla = '<table class="iest"><thead><tr><th></th><th></th><th colspan="4">Producción (L)</th><th colspan="3">Días lactancia</th><th colspan="4">Estado corporal</th><th colspan="4">Est. gestacional</th><th colspan="3">Anim. x lact.</th></tr>' +
        '<tr><th></th><th>Anim</th><th>Prom</th><th>Max</th><th>Min</th><th>S/D</th><th>Prom</th><th>Max</th><th>Min</th><th>Prom</th><th>Max</th><th>Min</th><th>S/D</th><th>Preñ</th><th>N.R.</th><th>Vac</th><th>S/D</th><th>1</th><th>2</th><th>3+</th></tr></thead><tbody>' +
        rods.map(function (r) { return fila(r, enProd.filter(function (a) { return (a.rod || '—') === r; })); }).join('') + (rods.length > 1 ? fila('Total', enProd).replace('<tr>', '<tr class="itot">') : '') + '</tbody></table>';
      var lim = limReal(), P = A.proyeccion(DB.animales, today(), 8, lim).filter(function (r) { return r.okSec; }).slice(0, 6);
      var pm = P.map(function (r) { return { label: r.label, anio: r.anio, lbl: r.label.charAt(0).toUpperCase() + r.label.slice(1) + ' ' + String(r.anio).slice(2) }; });
      // proyección de partos: por unidad (vacas) y vaquillonas, solo meses con preñeces confirmadas
      var ms = {}; DB.animales.forEach(function (a) { if (a.estado === 'prenada') { var d = A.derive(a, today()); if (d.partoProb && d.partoProb >= today() && d.partoProb <= lim) ms[d.partoProb.slice(0, 7)] = 1; } });
      var meses = Object.keys(ms).sort(), us = DB.unidades ? DB.unidades.filter(function (u) { return !DB.sel || DB.sel.indexOf(u.id) >= 0; }) : [{ id: null, nombre: '' }];
      var cuenta = function (fl) { return meses.map(function (k) { return DB.animales.filter(function (a) { if (a.estado !== 'prenada' || !fl(a)) return false; var d = A.derive(a, today()); return d.partoProb && d.partoProb.slice(0, 7) === k; }).length; }); };
      var filasP = us.map(function (u) { return { n: 'Vacas' + (u.nombre && us.length > 1 ? ' ' + u.nombre : ''), v: cuenta(function (a) { return a.cat !== 'vaquillona' && (u.id == null || a.u === u.id); }) }; })
        .concat([{ n: 'Vaq', v: cuenta(function (a) { return a.cat === 'vaquillona'; }) }]);
      var tot = meses.map(function (k, i) { return filasP.reduce(function (s, f) { return s + f.v[i]; }, 0); });
      var mlbl = function (k) { return A.MESES[+k.slice(5, 7) - 1].charAt(0).toUpperCase() + A.MESES[+k.slice(5, 7) - 1].slice(1) + '-' + k.slice(2, 4); };
      var p2 = '<div class="ipag"><p class="iprod">' + esc(PERFIL.nombre || '') + '</p>' +
        sec('Estado productivo y reproductivo actual', (V.length ? '<p class="inote" style="margin-top:0"><i>Control lechero ' + (C.fecha ? C.fecha.slice(5, 7) + '/' + C.fecha.slice(0, 4) : '') + '</i></p><div class="ibox">' + infDisp(V, rods) + '</div>' : '') +
          '<p class="isub">Estado productivo al ' + A.fmt(DB.fecha || today()) + ' · En producción</p>' + tabla +
          '<p class="inote">N.R.: servidas sin diagnóstico (no retorno). S/D: sin dato.</p>') +
        sec('Proyección del rodeo', P.length ? '<div class="ibox inarrow"><p class="icap">Promedio VO</p>' + infBarras(pm, [{ v: P.map(function (r) { return r.ord; }), c: 'b1' }], 200) + '</div>' : '<p class="inote">Sin preñeces confirmadas para proyectar.</p>') +
        sec('Proyección de partos totales', meses.length ? '<table class="iproy"><tr><th></th>' + meses.map(function (k) { return '<th>' + mlbl(k) + '</th>'; }).join('') + '<th></th></tr>' +
          filasP.map(function (f) { return '<tr><td><b>' + esc(f.n) + '</b></td>' + f.v.map(function (v) { return '<td>' + (v || '') + '</td>'; }).join('') + '<td></td></tr>'; }).join('') +
          '<tr class="itot"><td><b>Total</b></td>' + tot.map(function (v) { return '<td><b>' + v + '</b></td>'; }).join('') + '<td><b>' + tot.reduce(function (s, x) { return s + x; }, 0) + '</b></td></tr></table><p class="inote">Solo preñeces confirmadas por tacto.</p>' : '<p class="inote">Sin partos confirmados.</p>') +
        '<p class="ifirma">Dr. Mauro Torterolo</p></div>';
      var bar = '<div class="infbar"><button class="btn" data-a="infcerrar">Volver</button><div class="filters">' + [['12', 'Últimos 12 meses'], ['ej', 'Año ' + (+(DB.fecha || today()).slice(0, 4) - 1)]].map(function (c) { return '<button class="fchip" data-im="' + c[0] + '" aria-pressed="' + (modo === c[0]) + '">' + c[1] + '</button>'; }).join('') + '</div><button class="btn primary" data-a="infpdf">Guardar PDF</button></div>';
      return '<div class="inf">' + bar + p1 + p2 + '</div>';
    }
    function abrirInforme() {
      if (!esVet() || !DB.hist) { toast('El informe anual necesita el respaldo de SysCaw y el modo veterinario.'); return; }
      closeSheet(); state.informe = true; render(); window.scrollTo(0, 0);
    }
    function pdfInforme() {
      var t = document.title; document.title = 'Informe ' + (DB.unidad || PERFIL.nombre || '') + ' ' + (DB.fecha || today());
      setTimeout(function () { window.print(); setTimeout(function () { document.title = t; }, 500); }, 50);
    }

    /* ----- Población (solo veterinario): todos los tambos guardados en este equipo ----- */
    var POB = null;
    // resumen de un tambo: usa las mismas cuentas que la app, poniendo ese tambo como activo un momento
    // u: una unidad del tambo (cada unidad con vacas es una fila aparte: mismo dueño, manejos distintos)
    function pobResumen(t, o, u) {
      var g = { DB: DB, act: TAMBOS.activo, ini21: state.ini21, pev: state.pev }, r = { id: t.id, nombre: (t.nombre || 'Sin nombre') + (u ? ' · ' + u.corto : ''), unidad: u ? u.id : null, origen: o && externo(o.origen) ? o.origen : 'syscaw' };
      if (!o || o.fuente !== 'syscaw' || !o.hist) { r.sin = true; return r; }
      var selAntes = o.sel, fechaAntes = o.fecha;
      try {
        POBCALC = true; TAMBOS.activo = t.id; DB = o; DB.sel = u ? [u.id] : null; aplicarUnidad(); state.ini21 = null; state.pev = null;
        // informe de ejercicio: el tambo se calcula como si el respaldo fuera del día del cierre
        if (POBCORTE) { POBCORTE.resp = fechaAntes; DB.fecha = POBCORTE.ref; A.setTactoHasta(POBCORTE.tacto); state.ini21 = iniCorte(POBCORTE.y0); }
        var ini = inicio21(), pev = pevActual(), ref = DB.fecha || today();
        var an = DB.animales.map(function (a) { return { h: DB.hist[a.rp], salida: null, desc: a.dFecha || (a.rech ? '0000' : null) }; })
          .concat((DB.bajas || []).map(function (b) { return { h: DB.hist[b.key], salida: b.bFecha, desc: b.dFecha || null }; }));
        var suma = function (C) { var T = { aptas: 0, serv: 0, pren: 0, sOk: 0, sMal: 0, n: 0 }; C.forEach(function (c) { if (!c.cerrado) return; T.n++; ['aptas', 'serv', 'pren', 'sOk', 'sMal'].forEach(function (k) { T[k] += c[k]; }); }); return T; };
        // temporada de un tambo estacional: termina en el último ciclo en que se sirvió. Los ciclos del final en que ya no se
        // sirve (menos del 10% de las aptas: el tambo cortó los servicios) no cuentan, porque las vacías que quedan como aptas
        // sin servir bajan la tasa de servicio y la de preñez sin que sea un problema de manejo
        var sumaT = function (C) { var j = -1; C.forEach(function (c, i) { if (c.aptas && c.serv / c.aptas >= 0.10) j = i; }); var T = suma(C.slice(0, j + 1)); T.hasta = j >= 0 && j < C.length - 1 ? C[j].fin : null; return T; };
        // temporada de servicios: 9 meses desde el inicio (ej. 1/5 a 31/1); lo de afuera no cuenta
        var finTemp = function (d) { var y = +d.slice(0, 4), m = +d.slice(5, 7) + 9; if (m > 12) { y++; m -= 12; } return A.addDays(y + '-' + (m < 10 ? '0' : '') + m + '-01', +d.slice(8, 10) - 2); };
        var finAct = finTemp(ini), C = ini <= ref ? A.ciclos21(an, esPren, ini, pev, finAct < ref ? finAct : ref) : [];
        r.ini = ini; r.ref = ref; r.T = sumaT(C);
        // primeros 3 ciclos de la temporada (concentran los partos de otoño): la tasa de servicio no necesita tacto,
        // alcanza con que el ciclo 3 haya terminado
        if (C.length >= 3 && C[2].fin <= ref) { r.T3 = { aptas: 0, serv: 0 }; C.slice(0, 3).forEach(function (c) { r.T3.aptas += c.aptas; r.T3.serv += c.serv; }); }
        var iniAnt = (+ini.slice(0, 4) - 1) + ini.slice(4), finAnt = finTemp(iniAnt);
        if (finAnt >= ini) finAnt = A.addDays(ini, -1);
        r.iniAnt = iniAnt; r.finAnt = finAnt;
        if (iniAnt >= (DB.desdeHist != null ? DB.desdeHist : A.addDays(ref, -730))) r.TA = sumaT(A.ciclos21(an, esPren, iniAnt, pev, finAnt));
        if (iniAnt >= (DB.desdeHist != null ? DB.desdeHist : A.addDays(ref, -730))) { try { r.TP = prenPartos(an, iniAnt, finAnt, pev, ref); } catch (eP) {} }
        // servicio estacional (meses seguidos sin servicios) o todo el año, por los servicios de los últimos 12 meses
        var sm = {}, ts = 0, d12s = A.addDays(ref, -365);
        infLista().forEach(function (x) { (x.h.ev || []).forEach(function (e) { if (e[1] === 'S' && e[0] > d12s && e[0] <= ref && enSel(unidadEn(x, e[0]))) { var mm = +e[0].slice(5, 7); sm[mm] = (sm[mm] || 0) + 1; ts++; } }); });
        if (ts >= 30) {
          var limS = Math.max(2, ts * 0.02), sin = [], run = { n: 0, i: 0 };
          for (var mi = 1; mi <= 12; mi++) sin[mi] = (sm[mi] || 0) < limS;
          for (var m0 = 1; m0 <= 12; m0++) { if (!sin[m0] || sin[(m0 + 10) % 12 + 1]) continue; var kk = 0; while (kk < 12 && sin[(m0 - 1 + kk) % 12 + 1]) kk++; if (kk > run.n) run = { n: kk, i: m0 }; }
          var MSs = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic'];
          r.sTodo = run.n < 2; r.sCorte = run.n ? MSs[run.i - 1] + (run.n > 1 ? '–' + MSs[(run.i + run.n - 2) % 12] : '') : '';
        }
        // tasas de 21 días de los últimos 12 meses (ciclos cerrados), para los tambos que sirven todo el año
        r.T12 = suma(A.ciclos21(an, esPren, A.addDays(ref, -364), pev, ref));
        if (A.addDays(ref, -729) >= (DB.desdeHist != null ? DB.desdeHist : A.addDays(ref, -730))) r.T12A = suma(A.ciclos21(an, esPren, A.addDays(ref, -729), pev, A.addDays(ref, -365)));
        // informe anual: en los tambos de parición continua la reproducción es la de enero a diciembre del mismo año (su "zafra")
        if (POBCORTE && POBCORTE.anual) {
          var a0 = POBCORTE.yA + '-01-01', a1 = POBCORTE.yA + '-12-31';
          r.T12 = a0 >= (DB.desdeHist || '0000') ? suma(A.ciclos21(an, esPren, a0, pev, a1)) : null; r.T12A = null;
        }
        // concepción de más de 65%: casi seguro toro sin anotar; sale de los indicadores de servicios como los marcados con toro
        var Tq = r.sTodo ? r.T12 : r.T; if (Tq && Tq.sOk + Tq.sMal >= 20 && Tq.sOk / (Tq.sOk + Tq.sMal) > 0.65) { r.toroAuto = true; r.toroConc = Tq.sOk / (Tq.sOk + Tq.sMal) * 100; }
        r.vacas = DB.animales.filter(function (a) { return !a.cat || a.cat === 'vaca' || a.cat === 'seca'; }).length;
        // informe anual, corte de la zafra: en los de parición continua la zafra es de enero a diciembre del año (no de mayo a febrero)
        if (POBCORTE && POBCORTE.rep && r.sTodo) { POBCORTE.cont = true; state.ini21 = POBCORTE.yA + '-01-01'; }
        var D = infDatos('12'); r.ips = D.ips; r.ipp = D.ipp; r.spp = D.spp; r.pg = D.pg; r.ps = D.apt >= 30 ? D.ps : null; r.vo = D.avo; r.vs = D.avs; r.vm = D.avm;
        r.mk = D.M.map(function (m) { return m.key; }); r.pv = D.pv; r.pq = D.pq; r.best = D.best;
        // leche: último control y promedio de los últimos 12 meses (litros por vaca en ordeñe)
        var porF = rondasCtrl((DB.ctrls || []).filter(function (c) { return !DB.sel || !DB.sel.length || DB.sel.indexOf(c[1]) >= 0; }));
        var fs = Object.keys(porF).filter(function (f) { return porF[f].v > 0; }).sort();
        if (fs.length) {
          var u = porF[fs[fs.length - 1]]; r.lFecha = fs[fs.length - 1]; r.lv = u.l / u.v; r.del = u.nd ? u.d / u.nd : null;
          var d12 = A.addDays(r.lFecha, -365), l12 = fs.filter(function (f) { return f > d12; }).map(function (f) { return porF[f].l / porF[f].v; });
          r.lv12 = l12.reduce(function (s, x) { return s + x; }, 0) / l12.length;
        }
        pobExtra(r);
      } catch (e) { r.error = String(e && e.message || e); }
      finally { POBCALC = false; if (POBCORTE) POBCORTE.cont = false; o.sel = selAntes; o.fecha = fechaAntes; A.setTactoHasta(null); DB = g.DB; TAMBOS.activo = g.act; state.ini21 = g.ini21; state.pev = g.pev; }
      if (POBCORTE) { r.ref = POBCORTE.ref; r.resp = fechaAntes; delete r.zw; delete r.zDif; delete r.oto; delete r.proy; delete r.est0; }
      return r;
    }
    // informe de ejercicio: el corte activo mientras se calcula ({ ref: cierre, tacto: cierre + 90, y0: año en que empieza el período })
    var POBCORTE = null;
    // inicio de servicios de la temporada que empieza en el año y0: el día guardado para el tambo (si es de otoño-invierno)
    // o el primer servicio a una vaca desde el 1 de mayo de ese año
    function iniCorte(y0) {
      var g = getP('ini21');
      if (g && /^\d{4}-(0[4-8])-\d\d$/.test(g)) return y0 + g.slice(4);
      var d0 = y0 + '-05-01', d1 = (y0 + 1) + '-01-31', best = null;
      if (DB.hist) infLista().forEach(function (x) {
        var h = x.h; if (!h.pa || !h.pa.length || !h.ev) return; var p0 = h.pa[0][0];
        h.ev.forEach(function (e) { if (e[1] === 'S' && e[0] >= d0 && e[0] <= d1 && e[0] > p0 && (!best || e[0] < best)) best = e[0]; });
      });
      return best || y0 + '-05-22';
    }
    // indicadores que salen de las tarjetas de cada tambo (mismas cuentas): cierre de zafra, recría, rodeo, vaquillonas y mastitis.
    // Corre con el tambo puesto como activo (dentro de pobResumen); cada bloque por separado para que un error no tire los demás.
    function pobExtra(r) {
      var ref = DB.fecha || today();
      // cierre de zafra: la última zafra terminada (si la actual está en curso, la anterior), como en Comparar zafras
      try {
        PZC.k = null; var PD = prenDatos(), Zs = PD.Zs, zc = Zs[0] && Zs[0].estado === 'En curso' ? Zs[1] : Zs[0];
        // informe anual: la zafra que empezó en el año del informe, ya cerrada
        if (POBCORTE && POBCORTE.anual) zc = Zs.filter(function (z) { return z.ini && +z.ini.slice(0, 4) === POBCORTE.yA && z.estado !== 'En curso'; })[0] || null;
        // con muchos servicios sin tacto la preñez total queda corta: no entra
        if (zc && zc.R && zc.R.n >= 30 && (zc.R.pend || 0) <= zc.R.n * 0.1) r.zc = { lbl: zc.lbl, estado: zc.estado, R: zc.R };
        // cascada de la preñez (informe de ejercicio): de las vacas de la zafra a las que parieron. Cada preñada de la zafra:
        // parió (parto entre 240 y 320 días de la concepción), salió preñada (vendida o muerta antes de parir), todavía por parir
        // (parto esperado después de la fecha del respaldo) o se perdió (aborto, vacía después o sin parto registrado)
        // cada tambo con su ventana (1/12/2026): estacionales, la zafra (1 de mayo al 1 de febrero); parición continua, los servicios
        // de enero a diciembre del año anterior (en el informe anual), con las mismas cuentas de la zafra
        var cZ = r.zc && zc.Z ? { Z: zc.Z, R: zc.R, lbl: zc.lbl } : null;
        if (r.sTodo && POBCORTE && POBCORTE.anual) {
          cZ = null;
          try {
            var ca0 = POBCORTE.yA + '-01-01', ca1 = POBCORTE.yA + '-12-31';
            if (ca0 >= (DB.desdeHist || '0000')) { var cZz = A.zafraPren(zafAn(), esPren, esVacia, ca0, ca1, pevActual(), ref); var cR = zafResumen(cZz, ca0, []); if (cR.n >= 30) cZ = { Z: cZz, R: cR, lbl: 'Servicios ' + POBCORTE.yA, cont: true }; }
          } catch (eC) {}
        }
        if (cZ && POBCORTE) {
          var HM = {}; infLista().forEach(function (x) { HM[x.a.rp] = x; });
          var K = { n0: cZ.R.n0, n: cZ.R.n, desc: cZ.R.desc, antes: cZ.R.antes + (cZ.R.pase || 0), serv: cZ.Z.filter(function (z) { return !z.excl && z.sz; }).length, pren: 0, par: 0, sal: 0, porP: 0, perd: 0, lbl: cZ.lbl, cont: !!cZ.cont }, hoyR = POBCORTE.resp || ref;
          cZ.Z.forEach(function (z) {
            if (z.excl || !z.conc) return; K.pren++;
            var x = HM[z.rp], pa = x ? (x.h.pa || []) : [], b = x ? x.a.bFecha : null;
            if (pa.some(function (p) { var d = A.diffDays(p[0], z.conc); return !/^A/.test(p[2] || '') && d >= 240 && d <= 320; })) { K.par++; return; }
            if (b && b > z.conc && A.diffDays(b, z.conc) < 320) { K.sal++; return; }
            if (A.addDays(z.conc, 300) > hoyR) { K.porP++; return; }
            K.perd++;
          });
          r.casc = K;
        }
        // zafra en curso contra la anterior en el mismo momento (semanas desde el inicio de servicios)
        var cur = Zs[0], prev = Zs[1] && !Zs[1].foto ? Zs[1] : null;
        if (cur && cur.Z && cur.estado === 'En curso' && prev && prev.Z) {
          var dC = cur.fin < PD.ref ? cur.fin : PD.ref, off = A.diffDays(dC, cur.ini), dP = A.addDays(prev.ini, off); if (dP > prev.fin) dP = prev.fin;
          var h1 = zafEn(cur.Z, dC), h0 = zafEn(prev.Z, dP);
          // si faltan tactar servicios (más de 5 puntos entre lo confirmado y el máximo) la comparación no es justa
          if (h1.v != null && h0.v != null && h1.den >= 30 && h1.mx - h1.v <= 5) r.zDif = { d: h1.v - h0.v, cur: h1.v, ant: h0.v, sem: Math.floor(off / 7) };
        }
        // curva de la zafra en curso, semana a semana desde el inicio de servicios (confirmadas y con las servidas sin tacto),
        // y la zafra anterior entera, para el panel de la población
        if (cur && cur.Z && cur.estado === 'En curso') {
          var dC2 = cur.fin < PD.ref ? cur.fin : PD.ref, zc2 = [], zp2 = null;
          for (var w = 0; A.addDays(cur.ini, 7 * w) <= dC2; w++) { var e1 = zafEn(cur.Z, A.addDays(cur.ini, 7 * w)); zc2.push(e1.den >= 20 ? [e1.v, e1.mx] : null); }
          if (prev && prev.Z) { zp2 = []; for (var w2 = 0; A.addDays(prev.ini, 7 * w2) <= prev.fin; w2++) { var e0 = zafEn(prev.Z, A.addDays(prev.ini, 7 * w2)); zp2.push(e0.den >= 20 ? e0.v : null); } }
          r.zw = { cur: zc2, prev: zp2, lbl: cur.lbl, plbl: prev ? prev.lbl : '' };
        }
        // preñadas a 150 días en leche de los últimos 12 meses: no depende de la época de servicio
        var an0 = POBCORTE && POBCORTE.anual, q0 = an0 ? POBCORTE.yA + '-01-01' : A.addDays(ref, -365), q1 = an0 ? POBCORTE.yA + '-12-01' : A.addDays(ref, -30), Q12 = A.pren150(PD.an, esPren, esVacia, q0, q1, PD.pev, ref).filter(function (q) { return !q.excl; });
        if (Q12.length >= 30) r.p150 = Q12.filter(function (q) { return q.ok; }).length / Q12.length * 100;
        // la misma cuenta a los 200 días en leche (vacas que cumplieron 200 días en los 12 meses)
        var Q2 = A.pren150(PD.an, esPren, esVacia, q0, q1, PD.pev, ref, 200).filter(function (q) { return !q.excl; });
        if (Q2.length >= 30) r.p200 = Q2.filter(function (q) { return q.ok; }).length / Q2.length * 100;
      } catch (e) {} finally { PZC.k = null; }
      // recría, intervalos, seca y salida del tambo (Línea de vida)
      try {
        var L = DB.animales.map(function (a) { return { h: DB.hist[a.rp], baja: null }; }).concat((DB.bajas || []).map(function (b) { return { h: DB.hist[b.key], baja: b.bFecha || null }; }));
        var V = A.lineaVida(L, esPren, ref), sd = V.secaD || [], nsd = sd.reduce(function (t, v) { return t + v; }, 0);
        r.vida = { e1s: V.nE1s >= 10 ? V.e1s : null, e1p: V.nE1p >= 10 ? V.e1p : null, iep: V.nIep >= 20 ? V.iep : null, seca: V.nSeca >= 20 ? V.seca : null,
          secaOk: nsd >= 20 ? sd[2] / nsd * 100 : null, salEdad: V.nSal >= 10 ? V.salEdad : null, salLac: V.nSal >= 10 ? V.salLac : null };
      } catch (e) {}
      // salidas tempranas: partos de los 12 meses con 60 días de seguimiento
      try { var hs = A.addDays(ref, -SALT.dias), ST = salTempDatos(A.addDays(hs, -365), hs); if (ST.n >= 20) r.salT = ST.pct; } catch (e) {}
      // vaquillonas: la última zafra completa (1/5 al 30/4)
      try {
        var y = +ref.slice(0, 4); if (ref.slice(5) < '05-01') y--;
        var VZ = vaqZafra(y - 1, ref);
        if (VZ.nVaq >= 10) r.vaq = { c1: VZ.s1ok + VZ.s1mal >= 10 ? VZ.s1ok / (VZ.s1ok + VZ.s1mal) * 100 : null, pren: VZ.nVaq - VZ.baja ? VZ.pren / (VZ.nVaq - VZ.baja) * 100 : null, e1s: VZ.edadMed };
      } catch (e) {}
      // partos de multíparas (y de primíparas) sobre la vaca masa promedio, por ejercicio julio–junio cerrado: este y el anterior
      try { r.ej = [pobEjer(0), pobEjer(1)]; } catch (e) {}
      // qué registra el tambo en los últimos 12 meses: control lechero, análisis de leche, mastitis, tactos, celos, recría
      try {
        var d12 = A.addDays(ref, -365), Lr = infLista(), G = { cm: {}, comp: {}, rcs: {}, nCt: 0, nComp: 0, nRcs: 0, mast: 0, san: 0, celos: 0, serv: 0, tac: {} };
        Lr.forEach(function (x) {
          var h = x.h;
          (h.ct || []).forEach(function (c) { if (c[0] <= d12 || c[0] > ref || !(c[1] > 0)) return; var m = c[0].slice(0, 7); G.nCt++; G.cm[m] = 1; if (c[2] > 0 || c[3] > 0) { G.nComp++; G.comp[m] = 1; } if (c[4] > 0) { G.nRcs++; G.rcs[m] = 1; } });
          (h.sa || []).forEach(function (e) { if (e[0] <= d12 || e[0] > ref) return; if (e[1] === 'M') G.mast++; else G.san++; });
          (h.ev || []).forEach(function (e) { if (e[0] <= d12 || e[0] > ref) return; if (e[1] === 'C') G.celos++; else if (e[1] === 'S') G.serv++; });
          (h.ta || []).forEach(function (t) { if (t[0] > d12 && t[0] <= ref && enSel(unidadEn(x, t[0]))) G.tac[t[0]] = (G.tac[t[0]] || 0) + 1; });
        });
        // meses con control: también las rondas del tambo (DB.ctrls), por si la vaca no trae el control en su historia
        var porF2 = rondasCtrl((DB.ctrls || []).filter(function (c) { return !DB.sel || !DB.sel.length || DB.sel.indexOf(c[1]) >= 0; }));
        Object.keys(porF2).forEach(function (f2) { if (f2 > d12 && f2 <= ref && porF2[f2].v > 0) G.cm[f2.slice(0, 7)] = 1; });
        // tactos: días con 5 vacas tactadas o más (una visita); intervalo mediano entre visitas
        var vis = Object.keys(G.tac).filter(function (d) { return G.tac[d] >= 5; }).sort(), iv = [];
        // visitas de dos días seguidos cuentan como una
        var vis2 = []; vis.forEach(function (d) { if (!vis2.length || A.diffDays(d, vis2[vis2.length - 1]) > 3) vis2.push(d); });
        for (var q = 1; q < vis2.length; q++) iv.push(A.diffDays(vis2[q], vis2[q - 1]));
        iv.sort(function (a, b) { return a - b; });
        r.reg = { meses: Math.min(12, Object.keys(G.cm).length), mComp: Object.keys(G.comp).length, mRcs: Object.keys(G.rcs).length, pComp: G.nCt ? G.nComp / G.nCt * 100 : null, pRcs: G.nCt ? G.nRcs / G.nCt * 100 : null,
          mast: G.mast, san: G.san, celos: G.celos, serv: G.serv, tactos: vis2.length, tInt: iv.length ? iv[Math.floor(iv.length / 2)] : null,
          ultT: vis2.length ? A.diffDays(ref, vis2[vis2.length - 1]) : null,
          vaq: DB.animales.filter(function (a) { return a.cat === 'vaquillona' || a.cat === 'ternera'; }).length };
      } catch (e) {}
      // bajas de vacas (muertes, ventas) de los últimos 12 meses, abortos, y terneras nacidas (con 90 días de seguimiento) y muertas
      try {
        var dB = A.addDays(ref, -365), hs3 = A.addDays(ref, -90), hd3 = A.addDays(hs3, -365), B = { mu: 0, ve: 0, ot: 0, ab: {}, pa: 0, nac: 0, nacM: 0, nacH: 0 };
        infLista().forEach(function (x) {
          var a = x.a, h = x.h, pa = h.pa || [], b = a.bFecha;
          if (b && b > dB && b <= ref && pa.length && pa[0][0] < b && enSel(unidadEn(x, b))) { if (a.bTipo === 'muerte') B.mu++; else if (a.bTipo === 'venta') B.ve++; else B.ot++; }
          pa.forEach(function (p) {
            if (p[0] > dB && p[0] <= ref && enSel(unidadEn(x, p[0]))) { if (/^A/.test(p[2] || '')) B.ab[x.a.rp + p[0].slice(0, 7)] = 1; else B.pa++; }
            if (p[0] > hd3 && p[0] <= hs3 && !/^A/.test(p[2] || '') && enSel(unidadEn(x, p[0]))) B.nacH += (String(p[2] || '').match(/H/g) || []).length;
          });
          (h.ab || []).forEach(function (f2) { if (f2 > dB && f2 <= ref && enSel(unidadEn(x, f2))) B.ab[x.a.rp + f2.slice(0, 7)] = 1; });
          if (h.fn && h.fn > hd3 && h.fn <= hs3 && (!pa.length || pa[0][0] > h.fn) && enSel(unidadEn(x, h.fn))) { B.nac++; if (b && a.bTipo === 'muerte' && A.diffDays(b, h.fn) <= 90) B.nacM++; }
        });
        B.nAb = Object.keys(B.ab).length; delete B.ab; r.baj = B;
      } catch (e) {}
      // más indicadores (nov 2026): vacías con más de 150 días, causas de baja, primer parto a los 24 meses, lactancias del rodeo,
      // pico y persistencia de la lactancia, partos de otoño confirmados y días desde el último tacto
      try {
        var VV = POBCORTE ? [] : DB.animales.filter(function (a) { return a.cat === 'vaca' || a.cat === 'seca'; });
        // informe de ejercicio: el rodeo de vacas tal como estaba el día del cierre (partos, tactos y bajas hasta esa fecha)
        if (POBCORTE) {
          var nV = 0, n150 = 0, nL = 0, n3 = 0, n1 = 0;
          infLista().forEach(function (x) {
            var a = x.a, h = x.h; if (a.bFecha && a.bFecha <= ref) return;
            var pa = (h.pa || []).filter(function (p) { return p[0] <= ref && !/^A/.test(p[2] || ''); }); if (!pa.length) return;
            var p = pa[pa.length - 1]; if (!enSel(unidadEn(x, ref))) return;
            nV++; if (p[1] > 0 && p[1] <= 20) { nL++; if (p[1] >= 3) n3++; if (p[1] === 1) n1++; }
            if (A.diffDays(ref, p[0]) <= 150 || (a.dFecha && a.dFecha <= ref)) return;
            var ts = (h.ta || []).filter(function (t) { return t[0] > p[0] && t[0] <= ref; }), ut = ts[ts.length - 1];
            if (!ut || !esPren(ut[1])) n150++;
          });
          r.vacas = nV;
          if (nV >= 20) { r.vac150 = n150 / nV * 100; if (nL >= 20) { r.l3 = n3 / nL * 100; r.l1 = n1 / nL * 100; } }
        }
        if (VV.length >= 20) {
          r.vac150 = VV.filter(function (a) { return a.estado !== 'prenada' && !a.rech && a.pFecha && A.diffDays(ref, a.pFecha) > 150; }).length / VV.length * 100;
          var conN = VV.filter(function (a) { return a.pN > 0 && a.pN <= 20; });
          if (conN.length >= 20) { r.l3 = conN.filter(function (a) { return a.pN >= 3; }).length / conN.length * 100; r.l1 = conN.filter(function (a) { return a.pN === 1; }).length / conN.length * 100; }
          r.lacMal = VV.filter(function (a) { return a.pN > 20; }).length;
        }
        // causas de las bajas de vacas (12 meses), por palabras de la causa anotada
        var dC3 = A.addDays(ref, -365), CZ = { n: 0, con: 0, rep: 0, mas: 0, pat: 0, pro: 0 };
        infLista().forEach(function (x) {
          var a = x.a, b = a.bFecha; if (!b || b <= dC3 || b > ref || !(x.h.pa || []).length || !enSel(unidadEn(x, b))) return;
          CZ.n++; var c = String(a.bCausa || '').toLowerCase(); if (!c) return; CZ.con++;
          if (/repro|vac[ií]a|infert|preñ|pren|abort|celo|quist/.test(c)) CZ.rep++;
          else if (/mast|ubre|pez[oó]n|c[eé]lul|rcs|cuarto/.test(c)) CZ.mas++;
          else if (/pata|cojer|renqu|podal|pezu|casco|locomo|aplom/.test(c)) CZ.pat++;
          else if (/produc|leche|litro/.test(c)) CZ.pro++;
        });
        r.cz = CZ;
        // primer parto a los 24 meses o menos: vaquillonas que parieron en los últimos 2 años
        var d24b = A.addDays(ref, -730), e1 = [];
        infLista().forEach(function (x) { var h = x.h, p1 = (h.pa || [])[0]; if (!p1 || p1[1] !== 1 || p1[0] < d24b || !h.fn || !enSel(unidadEn(x, p1[0]))) return; var m = A.diffDays(p1[0], h.fn) / 30.44; if (m > 17 && m < 50) e1.push(m); });
        if (e1.length >= 10) r.p24 = e1.filter(function (m) { return m <= 24.5; }).length / e1.length * 100;
        // pico (máximo de 30 a 100 días en leche) y persistencia (promedio de 150 a 250 días ÷ pico) de las lactancias con controles
        var pk = { p: [], m: [], per: [] }, d15 = A.addDays(ref, -540);
        infLista().forEach(function (x) {
          var h = x.h, pa = h.pa || [], ct = h.ct || []; if (!ct.length) return;
          pa.forEach(function (p, i) {
            if (p[0] < d15 || /^A/.test(p[2] || '') || !enSel(unidadEn(x, p[0]))) return;
            var hasta = pa[i + 1] ? pa[i + 1][0] : '9999', c = ct.filter(function (q) { return q[0] > p[0] && q[0] < hasta && q[1] > 0; }).map(function (q) { return [A.diffDays(q[0], p[0]), q[1]]; });
            var a1 = c.filter(function (q) { return q[0] >= 30 && q[0] <= 100; }); if (!a1.length) return;
            var pico = Math.max.apply(null, a1.map(function (q) { return q[1]; })); (p[1] === 1 ? pk.p : pk.m).push(pico);
            var b1 = c.filter(function (q) { return q[0] >= 150 && q[0] <= 250; }); if (b1.length) pk.per.push(b1.reduce(function (t, q) { return t + q[1]; }, 0) / b1.length / pico * 100);
          });
        });
        var av = function (v) { return v.length >= 10 ? v.reduce(function (t, x2) { return t + x2; }, 0) / v.length : null; };
        r.picoP = av(pk.p); r.picoM = av(pk.m); r.pers = av(pk.per);
        // partos de otoño (febrero a mayo) confirmados por tacto para el año que viene, contra los partos del otoño pasado
        var yO = +ref.slice(0, 4) + (ref.slice(5, 7) > '05' ? 1 : 0), oA = (yO - 1) + '-02-01', oB = (yO - 1) + '-05-31', nA = yO + '-02-01', nB = yO + '-05-31', pasO = 0, conf = 0;
        infLista().forEach(function (x) { (x.h.pa || []).forEach(function (p) { if (p[0] >= oA && p[0] <= oB && !/^A/.test(p[2] || '') && enSel(unidadEn(x, p[0]))) pasO++; }); });
        DB.animales.forEach(function (a) { if (a.estado === 'prenada' && a.partoProb && a.partoProb >= nA && a.partoProb <= nB) conf++; });
        if (pasO >= 20) r.oto = { pas: pasO, conf: conf, y: yO };
        // partos confirmados de los próximos 12 meses, por mes del año (vacas y vaquillonas)
        var pyV = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], pyQ = pyV.slice(), lim12 = A.addDays(ref, 365);
        DB.animales.forEach(function (a) { if (a.estado !== 'prenada' || !a.partoProb || a.partoProb <= ref || a.partoProb > lim12) return; var mi = +a.partoProb.slice(5, 7) - 1; if (a.cat === 'vaquillona' || !a.pN) pyQ[mi]++; else pyV[mi]++; });
        r.proy = { v: pyV, q: pyQ };
        // estructura del rodeo en ordeñe por tercios de lactancia (0–100, 101–200, más de 200 días) y días en leche promedio,
        // el día 15 de cada uno de los últimos 12 meses, con los partos, secados y bajas (no depende del control lechero)
        var LE = infLista(), est = [];
        for (var q = 11; q >= 0; q--) {
          var yq = +ref.slice(0, 4), mq = +ref.slice(5, 7) - q; while (mq < 1) { mq += 12; yq--; }
          var D = yq + '-' + pad2(mq) + '-15'; if (D > ref) D = ref;
          var E = { k: D.slice(0, 7), n: 0, t1: 0, t2: 0, t3: 0, del: 0 };
          LE.forEach(function (x) {
            var a = x.a, pa = x.h.pa || []; if (a.bFecha && a.bFecha <= D) return;
            var k2 = -1; for (var z = 0; z < pa.length; z++) if (pa[z][0] <= D && !/^A/.test(pa[z][2] || '')) k2 = z; if (k2 < 0) return;
            var p = pa[k2], np = pa[k2 + 1], seco = p[5] || (np ? A.addDays(np[0], -A.SECADO) : null);
            if (seco && seco <= D) return;
            var dl = A.diffDays(D, p[0]); if (dl > 600 || !enSel(unidadEn(x, D))) return;
            E.n++; E.del += dl; if (dl <= 100) E.t1++; else if (dl <= 200) E.t2++; else E.t3++;
          });
          est.push(E);
        }
        if (est.some(function (e) { return e.n >= 20; })) r.est = est;
        // días desde la última visita de tacto, a la fecha del respaldo y a hoy
        if (r.reg && r.reg.ultT != null) r.ultTacto = r.reg.ultT;
        r.diasResp = A.diffDays(today(), ref);
      } catch (e) {}
      // de la preñez al parto: preñeces confirmadas por tacto con parto esperado (concepción + 283 días) en el último ejercicio
      // cerrado (julio a junio, el mismo de "Partos de multíparas"), y qué pasó con cada una
      try {
        var yP = +ref.slice(0, 4) - (ref.slice(5) < '12-31' ? 1 : 0), e0 = yP + '-01-01', e1x = yP + '-12-31';
        var PP = { n: 0, par: 0, parQ: 0, ab: 0, perd: 0, ven: 0, mue: 0, sin: 0, nQ: 0, lbl: 'Año ' + yP }, vis = {};
        if (POBCORTE && POBCORTE.anual) { e0 = ref.slice(0, 4) + '-01-01'; e1x = ref.slice(0, 4) + '-12-31'; PP.lbl = 'Año ' + ref.slice(0, 4); }
        infLista().forEach(function (x) {
          var h = x.h, a = x.a, pa = (h.pa || []).filter(function (p) { return p[0]; }), sv = (h.ev || []).filter(function (e) { return e[1] === 'S'; }), ta = h.ta || [];
          var abs = pa.filter(function (p) { return /^A/.test(p[2] || ''); }).map(function (p) { return p[0]; }).concat(h.ab || []);
          ta.forEach(function (t) {
            if (!esPren(t[1])) return;
            var T = t[0], pAnt = pa.filter(function (p) { return p[0] < T && !/^A/.test(p[2] || ''); }).pop(), desde = pAnt ? pAnt[0] : '0000';
            var ss = sv.filter(function (e) { return e[0] > desde && A.diffDays(T, e[0]) >= 28; }); if (!ss.length) return;
            var conc = ss[ss.length - 1][0], esp = A.addDays(conc, 283); if (esp < e0 || esp > e1x) return;
            var k = (a.key || a.rp) + '|' + conc; if (vis[k]) return; vis[k] = 1;
            if (!enSel(unidadEn(x, T))) return;
            var vaq = !pAnt; PP.n++; if (vaq) PP.nQ++;
            var parto = pa.filter(function (p) { var d = A.diffDays(p[0], conc); return !/^A/.test(p[2] || '') && d >= 240 && d <= 320; })[0];
            if (parto) { PP.par++; if (vaq) PP.parQ++; return; }
            if (abs.some(function (f2) { var d = A.diffDays(f2, conc); return d >= 35 && d < 260; })) { PP.ab++; return; }
            var b = a.bFecha;
            if (b && b > T && A.diffDays(b, conc) < 320) { if (a.bTipo === 'muerte') PP.mue++; else PP.ven++; return; }
            var lim = A.addDays(conc, 300);
            if (ta.some(function (t2) { return t2[0] > T && t2[0] < lim && esVacia(t2[1]); }) || sv.some(function (e) { return e[0] > T && e[0] < lim; })) { PP.perd++; return; }
            PP.sin++;
          });
        });
        if (PP.n >= 30) r.pp = PP;
      } catch (e) {}
      // mastitis: la misma cuenta que la tarjeta de Leche (casos y vacas tratadas en los últimos 12 meses)
      try { POBX = {}; mastitisHTML(); if (POBX.mast) r.mast = POBX.mast; } catch (e) {} finally { POBX = null; }
    }
    var POBX = null;
    // vaca masa (ordeñe + secas) promedio de un mes: historia larga del respaldo (vovsH) si está; si no, partos, secados y bajas
    function vmMes(key) {
      var H = DB.vovsH;
      if (H && H.u && H.desde) {
        var i = (+key.slice(0, 4) - +H.desde.slice(0, 4)) * 12 + (+key.slice(5, 7) - +H.desde.slice(5, 7)), s = null;
        if (i >= 0) Object.keys(H.u).forEach(function (u) {
          if (DB.sel && DB.sel.length && DB.sel.indexOf(+u) < 0 && DB.sel.indexOf(u) < 0) return;
          var x = H.u[u][i]; if (x && x[0] != null) s = (s || 0) + x[0] + (x[1] || 0);
        });
        if (s) return s;
      }
      if (DB.desdeHist && key + '-01' < DB.desdeHist) return null; // sin historia para ese mes
      return vovsMeses([{ key: key }]).vm[0];
    }
    // ejercicio julio–junio cerrado (atras = 0 el último, 1 el anterior): partos sin abortos de multíparas y primíparas
    // en % de la vaca masa promedio del ejercicio (la misma base que la tarjeta Partos)
    function pobEjer(atras) {
      var ref = DB.fecha || today(), yF = +ref.slice(0, 4) - (ref.slice(5) < '06-30' ? 1 : 0) - atras, M = [];
      for (var i = 0; i < 12; i++) { var m = 7 + i, y = yF - 1; if (m > 12) { m -= 12; y++; } M.push(y + '-' + pad2(m)); }
      var d0 = M[0] + '-01', d1 = M[11] + '-30';
      var vm = M.map(vmMes); if (vm.some(function (x) { return !x; })) return null;
      var prom = vm.reduce(function (a, b) { return a + b; }, 0) / 12, nM = 0, nP = 0;
      infLista().forEach(function (x) { (x.h.pa || []).forEach(function (p) {
        if (p[0] < d0 || p[0] > d1 || /^A/.test(p[2] || '') || !enSel(unidadEn(x, p[0]))) return;
        if (p[1] === 1) nP++; else nM++;
      }); });
      if (prom < 20) return null;
      return { lbl: String(yF - 1).slice(2) + '/' + String(yF).slice(2), vm: prom, nM: nM, nP: nP, pm: nM / prom * 100, pp: nP / prom * 100 };
    }
    // unidades del tambo con al menos 20 vacas (en ordeñe y secas): cada una va como fila propia en la población.
    // Las unidades sin vacas (recría, campo) no tienen fila; un tambo de una sola unidad sigue siendo una fila.
    function pobUnidades(t, o) {
      if (!o || !o.unidades || o.unidades.length < 2 || !o.todos) return null;
      var n = {}; o.todos.forEach(function (a) { if (a.cat === 'vaca' || a.cat === 'seca') n[a.u] = (n[a.u] || 0) + 1; });
      var us = o.unidades.filter(function (u) { return (n[u.id] || 0) >= 20; });
      if (us.length < 2) return null;
      var base = (t.nombre || '').toLowerCase();
      return us.map(function (u) {
        var nm = String(u.nombre || ('Unidad ' + u.id)), c = nm;
        // "El Teson (MFajardo) T1" en el tambo "El Teson (MFajardo)" → "T1"
        if (base && nm.toLowerCase().indexOf(base) === 0 && nm.length > base.length) c = nm.slice(base.length).replace(/^[\s\-·,:]+/, '');
        return { id: u.id, corto: c || nm };
      });
    }
    function pobCalc(fin) {
      POB = { cargando: true }; render();
      var L = TAMBOS.lista.slice(), F = [], i = 0;
      var paso = function () {
        if (i >= L.length) {
          POB = { filas: F, hecho: Date.now() }; render(); if (fin) fin(); return;
        }
        var t = L[i++]; POB.prog = i + ' de ' + L.length + ': ' + (t.nombre || ''); render();
        leerDB(t.id).then(function (o) {
          var us = pobUnidades(t, o);
          if (us) us.forEach(function (u) { F.push(pobResumen(t, o, u)); }); else F.push(pobResumen(t, o));
          setTimeout(paso, 30);
        }, function () { setTimeout(paso, 30); });
      };
      setTimeout(paso, 30);
    }
    function abrirPoblacion() {
      if (!esVet()) return;
      closeSheet(); state.pobIni = !!state.inicio; state.inicio = false; state.pobl = true; state.informe = false; POB = { cargando: true }; render(); window.scrollTo(0, 0);
      // primero los informes guardados; después los tambos de hoy y, al final, el ejercicio cerrado (el guardado si está al día)
      var ir = function () { pobCalc(ejAuto); }; ejCargar().then(ir, ir);
    }
    /* ===== indicadores de la población: ranking por indicador e informe general con rangos ===== */
    // cada indicador: valor de una fila (tambo o unidad), si más alto es mejor, unidad y decimales.
    // mín: lo que hace falta para que la fila entre (evita porcentajes con pocos datos)
    var POB_IND = [
      // tasas de 21 días separadas por tipo de tambo (1/12/2026): los estacionales con su temporada, los de parición continua con los últimos 12 meses
      { k: 'servE', sinToro: true, g: 'Reproducción', t: 'Tasa de servicio · estacionales', u: '%', alto: true, d: 0, val: function (f) { return f.sTodo === false && f.T && f.T.aptas >= 30 ? f.T.serv / f.T.aptas * 100 : null; }, nota: 'Solo tambos con servicio estacional: aptas servidas / aptas, ciclos de 21 días cerrados de la temporada.' },
      { k: 'servC', sinToro: true, g: 'Reproducción', t: 'Tasa de servicio · parición continua', u: '%', alto: true, d: 0, val: function (f) { return f.sTodo === true && f.T12 && f.T12.aptas >= 30 ? f.T12.serv / f.T12.aptas * 100 : null; }, nota: 'Solo tambos que sirven todo el año: aptas servidas / aptas, ciclos de 21 días cerrados de los últimos 12 meses.' },
      { k: 'concE', sinToro: true, g: 'Reproducción', t: 'Concepción · estacionales', u: '%', alto: true, d: 0, val: function (f) { var T = f.sTodo === false ? f.T : null; return T && T.sOk + T.sMal >= 20 ? T.sOk / (T.sOk + T.sMal) * 100 : null; }, nota: 'Solo tambos con servicio estacional, temporada.' },
      { k: 'concC', sinToro: true, g: 'Reproducción', t: 'Concepción · parición continua', u: '%', alto: true, d: 0, val: function (f) { var T = f.sTodo === true ? f.T12 : null; return T && T.sOk + T.sMal >= 20 ? T.sOk / (T.sOk + T.sMal) * 100 : null; }, nota: 'Solo tambos que sirven todo el año, últimos 12 meses.' },
      { k: 'prenE', sinToro: true, g: 'Reproducción', t: 'Tasa de preñez (21 días) · estacionales', u: '%', alto: true, d: 0, val: function (f) { return f.sTodo === false && f.T && f.T.aptas >= 30 ? f.T.pren / f.T.aptas * 100 : null; }, nota: 'Solo tambos con servicio estacional, temporada.' },
      { k: 'prenC', sinToro: true, g: 'Reproducción', t: 'Tasa de preñez (21 días) · parición continua', u: '%', alto: true, d: 0, val: function (f) { return f.sTodo === true && f.T12 && f.T12.aptas >= 30 ? f.T12.pren / f.T12.aptas * 100 : null; }, nota: 'Solo tambos que sirven todo el año, últimos 12 meses.' },
      { k: 'serv', sinToro: true, g: 'Reproducción', t: 'Tasa de servicio', u: '%', alto: true, d: 0, val: function (f) { var T = pobT(f); return T && T.aptas >= 30 ? T.serv / T.aptas * 100 : null; }, nota: 'Aptas servidas / aptas, ciclos de 21 días cerrados. Servicio estacional: la temporada actual (desde el inicio de servicios); servicio todo el año: los últimos 12 meses.' },
      { k: 'serv3', sinToro: true, g: 'Reproducción', t: 'Tasa de servicio, primeros 3 ciclos', u: '%', alto: true, d: 0, val: function (f) { return !f.sTodo && f.T3 && f.T3.aptas >= 30 ? f.T3.serv / f.T3.aptas * 100 : null; }, nota: 'Solo servicio estacional: aptas servidas / aptas en los 3 primeros ciclos de 21 días de la temporada, los que concentran los partos de otoño.' },
      { k: 'conc', sinToro: true, g: 'Reproducción', t: 'Tasa de concepción', u: '%', alto: true, d: 0, val: function (f) { var T = pobT(f); return T && T.sOk + T.sMal >= 20 ? T.sOk / (T.sOk + T.sMal) * 100 : null; }, nota: 'Servicios que preñaron / servicios con resultado, ciclos cerrados (temporada o últimos 12 meses, según el tipo de servicio).' },
      { k: 'pren', sinToro: true, g: 'Reproducción', t: 'Tasa de preñez (21 días)', u: '%', alto: true, d: 0, val: function (f) { var T = pobT(f); return T && T.aptas >= 30 ? T.pren / T.aptas * 100 : null; }, nota: 'Aptas que se preñan en el ciclo / aptas, ciclos cerrados (temporada o últimos 12 meses, según el tipo de servicio).' },
      { k: 'prenA', sinToro: true, g: 'Reproducción', t: 'Tasa de preñez año anterior', u: '%', alto: true, d: 0, val: function (f) { var T = f.sTodo ? f.T12A : f.TA; return T && T.aptas >= 30 ? T.pren / T.aptas * 100 : null; }, nota: 'La misma cuenta un año antes: la temporada pasada o los 12 meses anteriores.' },
      { k: 'prenP', sinToro: true, g: 'Reproducción', t: 'Preñez que llegó a parto, temporada anterior', u: '%', alto: true, d: 0, val: function (f) { var T = f.TP; return T && T.aptas >= 30 && T.n >= 3 ? T.pren / T.aptas * 100 : null; }, nota: 'La temporada anterior armada sin tactos: la concepción sale del parto siguiente. Las preñeces perdidas y las vacas vendidas preñadas cuentan como no preñadas, así que da unos puntos menos que la tasa con tacto (entre 4 y 5 puntos de mediana en la población). Sirve para los tambos que tactan poco y cargan bien los partos.' },
      { k: 'vac150', cero: true, g: 'Reproducción', t: 'Vacas vacías con más de 150 días en leche', u: '%', alto: false, d: 0, val: function (f) { return f.vac150; }, nota: 'Vacas (en ordeñe y secas) sin preñez confirmada, sin descarte programado y con más de 150 días de paridas, en % de todas las vacas, a la fecha del respaldo. El problema reproductivo acumulado.' },
      { k: 'p12V', g: 'De la preñez al parto', t: 'Partos de vacas, últimos 12 meses', u: '%', alto: true, d: 0, sub: function (f) { return f.pv ? f.pv.reduce(function (a, b) { return a + b; }, 0) + ' partos · vaca masa ' + Math.round(f.vm) : ''; }, val: function (f) { return f.pv && f.vm >= 20 ? f.pv.reduce(function (a, b) { return a + b; }, 0) / f.vm * 100 : null; }, nota: 'Partos de vacas (2ª lactancia o más, sin abortos) de los últimos 12 meses en % de la vaca masa promedio (ordeñe + secas) de esos meses: la misma cuenta que la tarjeta Partos de cada tambo. En los tambos estacionales es la cosecha de la zafra pasada.' },
      { k: 'p12Q', g: 'De la preñez al parto', t: 'Partos de vaquillonas, últimos 12 meses', u: '%', alto: null, neutro: true, d: 0, sub: function (f) { return f.pq ? f.pq.reduce(function (a, b) { return a + b; }, 0) + ' partos' : ''; }, val: function (f) { return f.pq && f.vm >= 20 ? f.pq.reduce(function (a, b) { return a + b; }, 0) / f.vm * 100 : null; }, nota: 'Partos de vaquillonas (primer parto) de los últimos 12 meses en % de la vaca masa promedio: la reposición que entró.' },
      { k: 'p12T', g: 'De la preñez al parto', t: 'Partos totales, últimos 12 meses', u: '%', alto: true, d: 0, val: function (f) { return f.pv && f.pq && f.vm >= 20 ? (f.pv.reduce(function (a, b) { return a + b; }, 0) + f.pq.reduce(function (a, b) { return a + b; }, 0)) / f.vm * 100 : null; }, nota: 'Vacas más vaquillonas paridas en los últimos 12 meses en % de la vaca masa promedio.' },
      { k: 'ppPar', todos: true, perPropio: true, cero: true, g: 'De la preñez al parto', t: 'Preñeces que terminaron en parto', u: '%', alto: true, d: 0, sub: function (f) { return f.pp ? f.pp.par + ' partos de ' + f.pp.n + ' preñeces confirmadas' : ''; }, val: function (f) { return f.pp ? f.pp.par / f.pp.n * 100 : null; }, nota: 'Preñeces confirmadas por tacto (vacas y vaquillonas) con parto esperado (concepción + 283 días) en el año (enero a diciembre): cuántas parieron (parto entre 240 y 320 días de la concepción).' },
      { k: 'ppPer', todos: true, perPropio: true, cero: true, g: 'De la preñez al parto', t: 'Preñeces perdidas', u: '%', alto: false, d: 1, val: function (f) { return f.pp ? (f.pp.ab + f.pp.perd) / f.pp.n * 100 : null; }, nota: 'De esas preñeces: abortos anotados más las que quedaron vacías después del tacto (tacto vacía o un servicio nuevo antes del parto).' },
      { k: 'ppAb', todos: true, perPropio: true, cero: true, g: 'De la preñez al parto', t: 'Abortos anotados', u: '%', alto: false, d: 1, val: function (f) { return f.pp ? f.pp.ab / f.pp.n * 100 : null; }, nota: 'De esas preñeces, las que tienen un aborto anotado.' },
      { k: 'ppBaj', todos: true, perPropio: true, cero: true, g: 'De la preñez al parto', t: 'Vendidas o muertas preñadas', u: '%', alto: false, d: 1, sub: function (f) { return f.pp ? f.pp.ven + ' vendidas · ' + f.pp.mue + ' muertas' : ''; }, val: function (f) { return f.pp ? (f.pp.ven + f.pp.mue) / f.pp.n * 100 : null; }, nota: 'De esas preñeces, las vacas o vaquillonas que salieron del tambo preñadas, antes de parir.' },
      { k: 'ppSin', todos: true, perPropio: true, cero: true, g: 'De la preñez al parto', t: 'Sin registro del parto', u: '%', alto: false, d: 1, val: function (f) { return f.pp ? f.pp.sin / f.pp.n * 100 : null; }, nota: 'De esas preñeces, las que siguen en el tambo sin parto, aborto ni tacto vacía anotados: casi siempre un parto que no se cargó.' },
      { k: 'oto', g: 'Reproducción', t: 'Partos de otoño confirmados, contra el otoño pasado', u: '%', alto: true, d: 0, sub: function (f) { return f.oto ? f.oto.conf + ' preñeces confirmadas · ' + f.oto.pas + ' partos el otoño pasado' : ''; }, val: function (f) { return f.oto ? f.oto.conf / f.oto.pas * 100 : null; }, nota: 'Preñadas por tacto (vacas y vaquillonas) con parto probable de febrero a mayo del año que viene, en % de los partos de febrero a mayo de este año. Solo lo confirmado: sube a medida que se tacta.' },
      { k: 'p150', g: 'Reproducción', t: 'Preñadas a 150 días en leche, últimos 12 meses', u: '%', alto: true, d: 0, val: function (f) { return f.p150; }, nota: 'Vacas que cumplieron 150 días en leche en los últimos 12 meses y se preñaron antes. No depende de la época de servicio.' },
      { k: 'p200', g: 'Reproducción', t: 'Preñadas a 200 días en leche, últimos 12 meses', u: '%', alto: true, d: 0, val: function (f) { return f.p200; }, nota: 'Vacas que cumplieron 200 días en leche en los últimos 12 meses y se preñaron antes. La misma cuenta que a los 150 días, con más margen: muestra cuántas quedan vacías tarde en la lactancia.' },
      { k: 'ps', g: 'Reproducción', t: '% de vacas servidas', u: '%', alto: true, d: 0, val: function (f) { return f.ps; }, nota: 'Vacas servidas al menos una vez en la temporada / vacas que había que servir: las del rodeo al inicio que no estaban preñadas y las que parieron durante la temporada, que cumplieron la espera voluntaria antes del último servicio. No entran los descartes ni las que se fueron antes de cumplir la espera. No depende de los ciclos de 21 días.' },
      { k: 'pg', g: 'Reproducción', t: '% preñez general', u: '%', alto: true, d: 0, val: function (f) { return f.pg; }, nota: 'Vacas preñadas en la temporada / las mismas vacas que había que servir del % de vacas servidas (como el informe anual).' },
      { k: 'ips', sinToro: true, g: 'Reproducción', t: 'Intervalo parto – 1er servicio', u: 'días', alto: false, d: 0, val: function (f) { return f.ips; }, nota: 'Días promedio, temporada actual.' },
      { k: 'ipp', g: 'Reproducción', t: 'Intervalo parto – preñez', u: 'días', alto: false, d: 0, val: function (f) { return f.ipp; }, nota: 'Días promedio, temporada actual.' },
      { k: 'spp', sinToro: true, g: 'Reproducción', t: 'Servicios por preñez', u: '', alto: false, d: 1, val: function (f) { return f.spp; }, nota: 'Servicios de la temporada / preñeces de la temporada. Sube si falta tactar.' },
      { k: 'lv', g: 'Leche', t: 'Litros por vaca, último control', u: 'L', alto: true, d: 1, val: function (f) { return f.lv; }, nota: 'Litros por vaca en ordeñe en el último control (ronda de todas las unidades).' },
      { k: 'picoP', g: 'Leche', t: 'Pico de lactancia, primíparas', u: 'L', alto: true, d: 1, val: function (f) { return f.picoP; }, nota: 'Promedio del control más alto entre 30 y 100 días en leche, lactancias de los últimos 18 meses. Mínimo 10 lactancias.' },
      { k: 'picoM', g: 'Leche', t: 'Pico de lactancia, multíparas', u: 'L', alto: true, d: 1, val: function (f) { return f.picoM; }, nota: 'La misma cuenta en vacas de 2ª lactancia o más.' },
      { k: 'pers', g: 'Leche', t: 'Persistencia de la lactancia', u: '%', alto: true, d: 0, val: function (f) { return f.pers; }, nota: 'Litros promedio de los controles de 150 a 250 días en leche ÷ pico de la misma lactancia × 100.' },
      { k: 'lv12', g: 'Leche', t: 'Litros por vaca, últimos 12 meses', u: 'L', alto: true, d: 1, sub: function (f) { return f.reg ? f.reg.meses + ' meses con control' : ''; }, val: function (f) { return f.reg && f.reg.meses >= 10 ? f.lv12 : null; }, nota: 'Promedio de los litros por vaca de cada control de los últimos 12 meses. Solo tambos con control lechero en 10 meses o más de los 12, para que el promedio no dependa de la época del año.' },
      { k: 'l3', g: 'Rodeo', t: 'Vacas de 3ª lactancia o más', u: '%', alto: true, d: 0, val: function (f) { return f.l3; }, nota: 'Vacas en ordeñe y secas de 3ª lactancia o más, en % de las vacas: la vida productiva del rodeo.' },
      { k: 'l1', g: 'Rodeo', t: 'Primíparas en el rodeo', u: '%', alto: null, neutro: true, d: 0, val: function (f) { return f.l1; }, nota: 'Vacas de 1ª lactancia en % de las vacas en ordeñe y secas.' },
      { k: 'delP', g: 'Rodeo', t: 'Días en leche promedio', u: 'días', alto: null, neutro: true, d: 0, val: function (f) { var E = (f.est || []).filter(function (e) { return e.n >= 20; }); return E.length >= 6 ? E.reduce(function (t, e) { return t + e.del / e.n; }, 0) / E.length : null; }, nota: 'Días en leche promedio de las vacas en ordeñe, el día 15 de cada mes, promedio de los últimos 12 meses. Sale de los partos, secados y bajas, no del control.' },
      { k: 'ter1', g: 'Rodeo', t: 'Vacas en el primer tercio (0 a 100 días)', u: '%', alto: null, neutro: true, d: 0, val: function (f) { var E = (f.est || []).filter(function (e) { return e.n >= 20; }); return E.length >= 6 ? E.reduce(function (t, e) { return t + e.t1 / e.n * 100; }, 0) / E.length : null; }, nota: '% de las vacas en ordeñe con 100 días en leche o menos, promedio de los últimos 12 meses.' },
      { k: 'ter3', g: 'Rodeo', t: 'Vacas en el último tercio (más de 200 días)', u: '%', alto: null, neutro: true, d: 0, val: function (f) { var E = (f.est || []).filter(function (e) { return e.n >= 20; }); return E.length >= 6 ? E.reduce(function (t, e) { return t + e.t3 / e.n * 100; }, 0) / E.length : null; }, nota: '% de las vacas en ordeñe con más de 200 días en leche, promedio de los últimos 12 meses.' },
      { k: 'po', g: 'Rodeo', t: '% de vacas en ordeñe', u: '%', alto: true, d: 0, val: function (f) { return f.vo != null && f.vo + f.vs ? f.vo / (f.vo + f.vs) * 100 : null; }, nota: 'Vacas en ordeñe / (en ordeñe + secas), promedio de los últimos 12 meses.' },
      { k: 'vacas', g: 'Rodeo', t: 'Vacas (en ordeñe y secas)', u: '', alto: true, d: 0, neutro: true, val: function (f) { return f.vacas || null; }, nota: 'Tamaño del rodeo de vacas a la fecha del respaldo.' },
      { k: 'iep', g: 'Rodeo', t: 'Intervalo entre partos', u: 'días', alto: false, d: 0, val: function (f) { return f.vida && f.vida.iep; }, nota: 'Días entre partos de los partos de los últimos 2 años (Línea de vida).' },
      { k: 'seca', g: 'Rodeo', t: 'Días de seca', u: 'días', alto: null, d: 0, neutro: true, val: function (f) { return f.vida && f.vida.seca; }, nota: 'Promedio del cierre de la lactancia al parto siguiente, partos de los últimos 2 años. Lo ideal es 50 a 60.' },
      { k: 'secaOk', g: 'Rodeo', t: 'Secas con 50 a 60 días', u: '%', alto: true, d: 0, val: function (f) { return f.vida && f.vida.secaOk; }, nota: '% de los períodos secos en el óptimo (50 a 60 días).' },
      { k: 'muV', cero: true, g: 'Bajas', t: 'Mortandad de vacas', u: '%', alto: false, d: 1, val: function (f) { return f.baj && f.vm >= 20 ? f.baj.mu / f.vm * 100 : null; }, nota: 'Vacas (con al menos un parto) muertas en los últimos 12 meses en % de la vaca masa promedio (ordeñe + secas).' },
      { k: 'veV', g: 'Bajas', t: 'Vacas vendidas', u: '%', alto: null, neutro: true, d: 0, val: function (f) { return f.baj && f.vm >= 20 ? f.baj.ve / f.vm * 100 : null; }, nota: 'Vacas vendidas en los últimos 12 meses en % de la vaca masa promedio.' },
      { k: 'repo', g: 'Bajas', t: 'Salidas de vacas (reposición necesaria)', u: '%', alto: null, neutro: true, d: 0, val: function (f) { return f.baj && f.vm >= 20 ? (f.baj.mu + f.baj.ve + f.baj.ot) / f.vm * 100 : null; }, nota: 'Todas las vacas que salieron (muertas, vendidas u otras bajas) en los últimos 12 meses en % de la vaca masa: las vaquillonas que hacen falta para mantener el rodeo.' },
      { k: 'czRep', cero: true, g: 'Bajas', t: 'Salidas por reproducción', u: '%', alto: false, d: 0, val: function (f) { return f.cz && f.cz.con >= 10 && f.cz.con >= f.cz.n * 0.5 ? f.cz.rep / f.cz.con * 100 : null; }, nota: 'Bajas de vacas de los últimos 12 meses con causa de reproducción (vacía, infértil, aborto, quistes), en % de las bajas con causa anotada. Solo tambos que anotan la causa en al menos la mitad de las bajas.' },
      { k: 'czMas', cero: true, g: 'Bajas', t: 'Salidas por mastitis o ubre', u: '%', alto: false, d: 0, val: function (f) { return f.cz && f.cz.con >= 10 && f.cz.con >= f.cz.n * 0.5 ? f.cz.mas / f.cz.con * 100 : null; }, nota: 'Bajas con causa de mastitis, ubre o células, en % de las bajas con causa.' },
      { k: 'czPat', cero: true, g: 'Bajas', t: 'Salidas por patas', u: '%', alto: false, d: 0, val: function (f) { return f.cz && f.cz.con >= 10 && f.cz.con >= f.cz.n * 0.5 ? f.cz.pat / f.cz.con * 100 : null; }, nota: 'Bajas con causa de patas o cojeras, en % de las bajas con causa.' },
      { k: 'czPro', cero: true, g: 'Bajas', t: 'Salidas por producción', u: '%', alto: null, neutro: true, d: 0, val: function (f) { return f.cz && f.cz.con >= 10 && f.cz.con >= f.cz.n * 0.5 ? f.cz.pro / f.cz.con * 100 : null; }, nota: 'Bajas por baja producción, en % de las bajas con causa (descarte voluntario).' },
      { k: 'abo', g: 'Bajas', t: 'Abortos', u: '%', alto: false, d: 1, val: function (f) { return f.baj && f.baj.pa + f.baj.nAb >= 30 ? f.baj.nAb / (f.baj.pa + f.baj.nAb) * 100 : null; }, nota: 'Abortos anotados en los últimos 12 meses / (partos + abortos). Depende de que se anoten.' },
      { k: 'mTer', g: 'Bajas', t: 'Mortandad de terneras hasta 90 días', u: '%', alto: false, d: 1, sub: function (f) { return f.baj ? f.baj.nac + ' terneras registradas de ' + f.baj.nacH + ' partos de hembra' : ''; }, val: function (f) { var B = f.baj; return B && B.nacH >= 10 && B.nac >= 10 && B.nac >= B.nacH * 0.5 ? B.nacM / B.nac * 100 : null; }, nota: 'Terneras nacidas entre 15 y 3 meses atrás (con 90 días de seguimiento) que murieron antes de los 90 días / terneras nacidas registradas. Solo tambos que registran al nacer al menos la mitad de las hembras paridas.' },
      { k: 'ejM', g: 'Rodeo', t: 'Partos de multíparas, último ejercicio', u: '%', alto: true, d: 0, sub: function (f) { return f.ej && f.ej[0] ? 'Ejercicio ' + f.ej[0].lbl + ' · ' + f.ej[0].nM + ' partos' : ''; }, val: function (f) { return f.ej && f.ej[0] ? f.ej[0].pm : null; }, nota: 'Partos de vacas (2ª lactancia o más, sin abortos) del último ejercicio cerrado (julio a junio) en % de la vaca masa promedio (ordeñe + secas) de ese ejercicio.' },
      { k: 'ejMA', g: 'Rodeo', t: 'Partos de multíparas, ejercicio anterior', u: '%', alto: true, d: 0, sub: function (f) { return f.ej && f.ej[1] ? 'Ejercicio ' + f.ej[1].lbl + ' · ' + f.ej[1].nM + ' partos' : ''; }, val: function (f) { return f.ej && f.ej[1] ? f.ej[1].pm : null; }, nota: 'La misma cuenta en el ejercicio anterior.' },
      { k: 'ejMD', cero: true, g: 'Rodeo', t: 'Partos de multíparas, evolución', u: 'puntos', alto: true, d: 0, val: function (f) { return f.ej && f.ej[0] && f.ej[1] ? f.ej[0].pm - f.ej[1].pm : null; }, nota: 'Último ejercicio menos el anterior, en puntos de % de la vaca masa.' },
      { k: 'ejP', cero: true, g: 'Rodeo', t: 'Partos de primíparas, último ejercicio', u: '%', alto: null, neutro: true, d: 0, val: function (f) { return f.ej && f.ej[0] ? f.ej[0].pp : null; }, nota: 'Partos de vaquillonas del último ejercicio en % de la vaca masa promedio: la reposición que entró.' },
      { k: 'salT', cero: true, g: 'Rodeo', t: 'Salidas tempranas', u: '%', alto: false, d: 1, val: function (f) { return f.salT; }, nota: 'Partos de los últimos 12 meses (con 60 días de seguimiento) de vacas vendidas o muertas antes de los 60 días de paridas. Hasta 5% bien, más de 8% problema.' },
      { k: 'salEdad', g: 'Rodeo', t: 'Edad a la salida del tambo', u: 'años', alto: true, d: 1, val: function (f) { return f.vida && f.vida.salEdad; }, nota: 'Edad promedio de las vacas vendidas o muertas en los últimos 2 años.' },
      { k: 'salLac', g: 'Rodeo', t: 'Lactancias a la salida', u: '', alto: true, d: 1, val: function (f) { return f.vida && f.vida.salLac; }, nota: 'Lactancias promedio de las vacas que salieron del tambo en los últimos 2 años.' },
      { k: 'zPren', g: 'Cierre de zafra', t: 'Preñez total de la zafra', u: '%', alto: true, d: 0, val: function (f) { var R = !f.sTodo && f.zc && f.zc.R; return R && R.n ? R.pren / R.n * 100 : null; }, nota: 'Solo tambos de servicio estacional. Última zafra terminada (Comparar zafras): vacas preñadas / vacas de la zafra. Las vendidas o muertas vacías cuentan como no preñadas.' },
      { k: 'z150', g: 'Cierre de zafra', t: 'Preñadas a 150 días en leche', u: '%', alto: true, d: 0, val: function (f) { var R = !f.sTodo && f.zc && f.zc.R; return R && R.n150 >= 30 ? R.ok150 / R.n150 * 100 : null; }, nota: 'Vacas que cumplieron 150 días en leche en la zafra y se preñaron antes.' },
      { k: 'zConc', sinToro: true, g: 'Cierre de zafra', t: 'Concepción de la zafra', u: '%', alto: true, d: 0, val: function (f) { var R = !f.sTodo && f.zc && f.zc.R; return R && R.sRes >= 30 ? R.sOk / R.sRes * 100 : null; }, nota: 'Servicios que preñaron / servicios con resultado en la zafra.' },
      { k: 'zIpc', g: 'Cierre de zafra', t: 'Parto – concepción en la zafra', u: 'días', alto: false, d: 0, val: function (f) { var R = !f.sTodo && f.zc && f.zc.R; return R && R.pren >= 20 ? R.ipc : null; }, nota: 'Días promedio de las vacas preñadas en la zafra; leelo junto con la preñez total.' },
      { k: 'zPerd', cero: true, g: 'Cierre de zafra', t: 'Pérdida de preñez', u: '%', alto: false, d: 1, val: function (f) { var R = !f.sTodo && f.zc && f.zc.R; return R && R.conf >= 20 ? R.perd / R.conf * 100 : null; }, nota: 'Preñeces confirmadas por tacto que se perdieron después (aborto o tacto vacía).' },
      { k: 'zExc', cero: true, g: 'Cierre de zafra', t: 'Excluidas de la zafra', u: '%', alto: false, d: 0, neutro: true, val: function (f) { var R = !f.sTodo && f.zc && f.zc.R; return R && R.n0 ? (R.desc + R.antes + (R.pase || 0)) / R.n0 * 100 : null; }, nota: 'Descartes programados y vacas que se fueron antes de la espera voluntaria, sobre todas las vacas de la zafra.' },
      { k: 'zDif', cero: true, g: 'Cierre de zafra', t: 'Zafra actual contra la anterior', u: 'puntos', alto: true, d: 0, val: function (f) { return !f.sTodo && f.zDif ? f.zDif.d : null; }, nota: 'Preñez acumulada de la zafra en curso menos la de la zafra anterior en la misma semana de servicios. No entra si faltan tactar servicios (más de 5 puntos entre lo confirmado y lo posible).' },
      { k: 'p24', g: 'Recría y vaquillonas', t: 'Primer parto a los 24 meses o menos', u: '%', alto: true, d: 0, val: function (f) { return f.p24; }, nota: 'Vaquillonas que parieron en los últimos 2 años con 24 meses o menos de edad, en % de las que tienen fecha de nacimiento.' },
      { k: 'e1s', g: 'Recría y vaquillonas', t: 'Edad al primer servicio', u: 'meses', alto: false, d: 1, val: function (f) { return f.vida && f.vida.e1s; }, nota: 'Vaquillonas que parieron en los últimos 2 años (Línea de vida).' },
      { k: 'e1p', g: 'Recría y vaquillonas', t: 'Edad al primer parto', u: 'meses', alto: false, d: 1, val: function (f) { return f.vida && f.vida.e1p; }, nota: 'Vaquillonas que parieron en los últimos 2 años. Si el tambo no tiene las vaquillonas cargadas, no hay dato.' },
      { k: 'vC1', g: 'Recría y vaquillonas', t: 'Concepción 1er servicio vaquillonas', u: '%', alto: true, d: 0, val: function (f) { return f.vaq && f.vaq.c1; }, nota: 'Última zafra completa de vaquillonas (1 de mayo al 30 de abril).' },
      { k: 'vPren', g: 'Recría y vaquillonas', t: 'Preñez de vaquillonas servidas', u: '%', alto: true, d: 0, val: function (f) { return f.vaq && f.vaq.pren; }, nota: 'Vaquillonas preñadas / servidas en la última zafra completa (sin las que se fueron).' },
      { k: 'mInc', cero: true, g: 'Mastitis', t: 'Casos cada 100 vacas por año', u: '', alto: false, d: 0, val: function (f) { return f.mast && f.mast.inc; }, nota: 'Casos de mastitis en los últimos 12 meses cada 100 vacas en ordeñe. Meta menos de 24 (Michigan); alerta desde 35 (AHDB). Solo tambos que anotan mastitis: uno que anota poco sale mejor de lo que es.' },
      { k: 'mPv', cero: true, g: 'Mastitis', t: 'Vacas tratadas', u: '%', alto: false, d: 0, val: function (f) { return f.mast && f.mast.pv; }, nota: 'Vacas con al menos un caso / todas las vacas que pasaron por el ordeñe en los últimos 12 meses.' },
      { k: 'mRep', cero: true, g: 'Mastitis', t: 'Casos repetidos', u: '%', alto: false, d: 0, val: function (f) { return f.mast && f.mast.rep; }, nota: 'Casos en una vaca que ya tuvo mastitis en esa lactancia. Meta menos de 20% (Michigan).' }
    ];
    // ===== orden de Población (30/11/2026): bloques en orden cronológico y secciones que siguen el ciclo de la vaca =====
    // Bloque A: el último ejercicio cerrado (julio–junio o año calendario), cada tambo cortado al cierre con las mismas cuentas.
    // Bloque B: la temporada en curso, a la fecha de cada respaldo. Bloque C: lo que viene (solo lo confirmado por tacto).
    // Cada indicador va en una sola sección, la misma en el Panel, el Ranking, Tambo y la tabla de indicadores. Los que no están
    // en ninguna quedan en el anexo (tabla y ranking), así no se pierde ninguno. p: los que van como cuadro en el Panel.
    // Los informes anuales (julio–junio y año calendario) van con indicadores de período cerrado; las tasas de servicio,
    // concepción y preñez cada 21 días son de seguimiento y quedan en la temporada en curso (decidido el 30/11/2026).
    var POB_SECS = [
      { t: 'Preñar', bl: 'A', c: ['#378ADD', '#185FA5', '#85B7EB'], k: ['ps', 'pg', 'p150', 'p200', 'ips', 'ipp', 'iep'], p: ['ps', 'pg', 'p150', 'p200', 'ips', 'ipp', 'iep'], d: 'Si las vacas se sirvieron y se preñaron a tiempo.' },
      { t: 'De la preñez al parto', bl: 'A', c: ['#BA7517', '#854F0B', '#EF9F27'], k: ['ppPer', 'ppBaj', 'ppPar', 'ppSin'], p: ['ppPer', 'ppBaj'], d: 'Lo que se cae entre el tacto y el parto: los cuadros, en % de las preñeces confirmadas; la cascada, de cada 100 vacas de la zafra.' },
      { t: 'Partos', bl: 'A', c: ['#BA7517', '#854F0B', '#EF9F27'], k: ['p12V', 'p12Q'], p: ['p12V', 'p12Q'], d: 'Los partos del período, en % de la vaca masa.' },
      { t: 'Rodeo y leche', bl: 'A', c: ['#1D9E75', '#0F6E56', '#5DCAA5'], k: ['po', 'delP', 'l3', 'secaOk', 'lv12', 'picoP', 'picoM', 'pers'], p: ['po', 'secaOk', 'lv12'], d: 'Cómo quedó el rodeo en ordeñe y cuánto produjo.' },
      { t: 'Recría y reposición', bl: 'A', c: ['#7F77DD', '#534AB7', '#AFA9EC'], k: ['e1s', 'e1p', 'p24', 'vC1', 'vPren', 'repo'], p: ['e1p', 'repo'], d: 'Las vaquillonas que entran y las vacas que hay que reponer.' },
      { t: 'Bajas y salud', bl: 'A', c: ['#D85A30', '#993C1D', '#F0997B'], k: ['salT', 'muV', 'mTer', 'czRep', 'czMas', 'czPat', 'salLac', 'mInc', 'mPv', 'mRep'], p: ['salT', 'muV', 'mTer', 'mInc'], d: 'Por qué y cuándo salen las vacas, y la mastitis.' },
      { t: 'Temporada en curso', bl: 'B', c: ['#378ADD', '#185FA5', '#85B7EB'], k: ['servE', 'serv3', 'servC', 'concE', 'concC', 'prenE', 'prenC', 'vac150'], p: ['servE', 'serv3', 'servC', 'concE', 'concC', 'prenE', 'prenC', 'vac150'], d: 'Cómo viene la reproducción hoy, a la fecha de cada respaldo.' },
      { t: 'Lo que viene', bl: 'C', c: ['#1D9E75', '#0F6E56', '#5DCAA5'], k: ['oto'], p: ['oto'], d: 'Los partos confirmados por tacto.' }
    ];
    function pobInd(k) { for (var i = 0; i < POB_IND.length; i++) if (POB_IND[i].k === k) return POB_IND[i]; return null; }
    // secciones con sus indicadores para un tipo de informe ('jj' julio–junio o 'cal' año calendario), más las del anexo
    // control de calidad (1/12/2026): fuera del anexo los indicadores que repiten a otro con otra cuenta o que ya no se usan:
    // tasas mezclando estacionales y continuos (están separadas), "Cierre de zafra" (repite % preñez general, preñadas a 150 días,
    // concepción, parto–preñez y pérdidas), preñez que llegó a parto (eliminada), partos de multíparas/primíparas por ejercicio
    // julio–junio (repiten partos de vacas y vaquillonas) y abortos (está dentro de preñeces perdidas)
    var POB_FUERA = { serv: 1, conc: 1, pren: 1, prenA: 1, prenP: 1, ejM: 1, ejMA: 1, ejMD: 1, ejP: 1, zPren: 1, z150: 1, zConc: 1, zIpc: 1, zPerd: 1, zExc: 1, zDif: 1, abo: 1 };
    function pobSecciones(tipo) {
      var en = {};
      var L = POB_SECS.map(function (s) {
        var k = s.k.concat(tipo !== 'jj' ? s.kc || [] : []), p = s.p.concat(tipo !== 'jj' ? s.pc || [] : []);
        s.k.concat(s.kc || []).forEach(function (x) { en[x] = 1; });
        return { t: s.t, bl: s.bl, c: s.c, d: s.d, k: k.filter(pobInd), p: p.filter(pobInd) };
      });
      POB_IND.forEach(function (i) {
        if (en[i.k] || POB_FUERA[i.k]) return;
        var g = 'Anexo · ' + i.g, s = null; L.forEach(function (q) { if (q.t === g) s = q; });
        if (!s) { s = { t: g, bl: 'X', c: ['#888780', '#5F5E5A', '#B4B2A9'], d: '', k: [], p: [] }; L.push(s); }
        s.k.push(i.k);
      });
      return L;
    }
    function pobTipoEj() { return POBE && POBE.R ? POBE.R.tipo : 'an'; }
    // registro reproductivo confiable (criterios de la Radiografía de la población, 29/11/2026): 4 visitas de tacto o más en
    // 12 meses cada 60 días o menos, el 90% o más de las preñeces con su parto cargado y concepción entre 20 y 75%
    function pobConf(f) {
      var r = f.reg || {}, T = pobT(f), c = T && T.sOk + T.sMal >= 20 ? T.sOk / (T.sOk + T.sMal) * 100 : null;
      return r.tactos >= 4 && r.tInt != null && r.tInt <= 60 && !!f.pp && f.pp.n >= 20 && f.pp.sin / f.pp.n <= 0.1 && c != null && c >= 20 && c <= 75;
    }
    // filtro de tambos, el mismo para todas las vistas; se decide con la fila de hoy de cada tambo
    function pobFiltro(FL) {
      var tp = state.pobTipo || 'todos'; if (tp === 'todos') return function () { return true; };
      var MS = Fp0(), ok = {};
      FL.forEach(function (f) { if (tp === 'ms' ? MS.ok(f) : tp === 'est' ? f.sTodo === false : tp === 'ta' ? f.sTodo === true : tp === 'conf' ? pobConf(f) : true) ok[pobKey(f)] = 1; });
      return function (f) { return !!ok[pobKey(f)]; };
    }
    // los dos juegos de filas: L (hoy, a la fecha de cada respaldo) y A (el ejercicio cerrado que está abierto, si está armado)
    function pobSets() {
      var FT = POB && POB.filas ? POB.filas.filter(function (f) { return !f.sin && !f.error; }) : [], fil = pobFiltro(FT);
      var R = POBE && POBE.R && !POBE.cargando ? POBE.R : null;
      return { L: FT.filter(fil), A: R ? R.filas.filter(function (f) { return !f.sin && !f.error && fil(f); }) : null, R: R, todos: FT };
    }
    function pobFde(s, S) { return (s.bl === 'A' || s.bl === 'X') && S.A ? S.A : S.L; }
    // en el ejercicio cerrado el período lo dice el título del bloque: "Partos de vacas, últimos 12 meses" queda "Partos de vacas"
    function pobNomS(ind, s) { var t = pobNomZ(ind); return s && (s.bl === 'A' || (s.bl === 'X' && POBE && POBE.R)) ? t.replace(/, (últimos 12 meses|último ejercicio)$/, '') : t; }
    function pobTitS(ind, s) { return pobNomS(ind, s) + (ind.u ? ' (' + ind.u + ')' : ''); }
    // cuarto de un valor (25% mejor 'ok', 25% peor 'mal', en el medio ''), comparado como se ve (redondeado), para que
    // el número que se lee y su color nunca se contradigan; es el mismo corte en el Ranking y en Tambo
    function pobCuarto(x, ind, St) {
      if (ind.neutro || x == null || isNaN(x)) return '';
      var m = Math.pow(10, ind.d), r = function (v) { return Math.round(v * m) / m; }, mej = r(ind.alto ? St.p75 : St.p25), peo = r(ind.alto ? St.p25 : St.p75), v = r(x);
      return (ind.alto ? v >= mej : v <= mej) ? 'ok' : (ind.alto ? v <= peo : v >= peo) ? 'mal' : '';
    }
    // período de una sección, dicho una vez en su título
    function pobPerSec(s, S) {
      if (s.bl === 'A' || (s.bl === 'X' && S.R)) return S.R ? S.R.lbl + (S.R.tipo === 'an' ? ': enero a diciembre y la zafra ' + String(S.R.y).slice(2) : ' (' + A.fmt(ejPeriodo(S.R.tipo, S.R.y).d0) + ' al ' + A.fmt(S.R.cierre) + ')') : 'Informe anual sin armar: a la fecha de cada respaldo';
      if (s.bl === 'B') return 'Hoy, a la fecha de cada respaldo';
      if (s.bl === 'C') return 'Confirmado por tacto, a la fecha de cada respaldo';
      return 'Cada indicador con su período';
    }
    // chips de filtro (el mismo filtro para Panel, Ranking, Tambo y Mensajes)
    function pobChips(FT) {
      var MS = Fp0(), tp = state.pobTipo || 'todos', nMS = FT.filter(MS.ok).length, nC = FT.filter(pobConf).length;
      return '<div class="filters noprint" style="margin:0 0 10px">' + [['todos', 'Todos los tambos'], ['conf', 'Registro confiable (' + nC + ')'], ['est', 'Servicio estacional'], ['ta', 'Servicio todo el año'], ['ms', 'Vacas paren solo de marzo a setiembre (' + nMS + ')']].map(function (c) { return '<button class="fchip" data-a="pobtipo" data-pt="' + c[0] + '" aria-pressed="' + (tp === c[0]) + '">' + c[1] + '</button>'; }).join('') + '</div>' +
        // qué quiere decir cada grupo, escrito en la libreta (1/12/2026), plegado como todos los textos largos
        '<details class="nota noprint" style="margin:-4px 0 10px"><summary>Qué quiere decir cada grupo</summary>' +
        '<p><b>Registro confiable:</b> el tambo cumple las tres condiciones a la vez, en los 12 meses antes de su respaldo. 1) Tacta seguido: 4 visitas de tacto o más en el año y no más de 60 días entre visitas (mediana); una visita es un día con 5 vacas tactadas o más, y dos días seguidos cuentan como una. 2) Carga los partos: de las preñeces confirmadas que tenían que parir en el año (20 o más), al menos el 90% tiene el parto anotado. 3) Concepción creíble: entre 20 y 75%, con 20 servicios o más con resultado (más de 75% casi siempre es un toro sin anotar; menos de 20%, preñeces que no se registran). Así los indicadores de reproducción de ese tambo se pueden comparar con confianza.</p>' +
        '<p><b>Servicio estacional:</b> el tambo tiene 2 meses seguidos o más sin servicios en el año; la reproducción se mide en su temporada (zafra). <b>Servicio todo el año:</b> no tiene 2 meses seguidos sin servicios; la reproducción se mide en los últimos 12 meses (o de enero a diciembre en el informe anual).</p>' +
        '<p><b>Vacas paren solo de marzo a setiembre:</b> el 95% o más de los partos de vacas de los últimos 12 meses cayó de marzo a setiembre (con 20 partos o más).</p></details>';
    }
    function pobSecH(s, S, sub) {
      return '<h3 class="ppsec" style="--sc:' + s.c[0] + ';--st:' + s.c[1] + ';--sd:' + s.c[2] + '"><i></i>' + esc(s.t) + '<small>' + esc(sub != null ? sub : pobPerSec(s, S)) + '</small></h3>';
    }
    // tambos o unidades con toro suelto en el rodeo (los marca el veterinario): sus servicios no están todos anotados,
    // así que no entran en los indicadores que dependen de los servicios (sinToro)
    // ciclos que valen para el tambo: temporada si el servicio es estacional, últimos 12 meses si sirve todo el año
    function pobT(f) { return f.sTodo ? f.T12 : f.T; }
    function pobKey(f) { return f.id + (f.unidad != null ? '|' + f.unidad : ''); }
    function pobToro() { try { return JSON.parse(localStorage.getItem('libreta:pobtoro') || '{}') || {}; } catch (e) { return {}; } }
    function pobToroSet(k, on) { var T = pobToro(); if (on) T[k] = 1; else delete T[k]; try { localStorage.setItem('libreta:pobtoro', JSON.stringify(T)); } catch (e) {} }
    // percentil con interpolación (p entre 0 y 1) de una lista ordenada
    function pctl(o, p) { if (!o.length) return null; var i = (o.length - 1) * p, a = Math.floor(i), b = Math.ceil(i); return o[a] + (o[b] - o[a]) * (i - a); }
    // estadística de un indicador: quedan afuera (se listan aparte, no entran en promedio ni cuartiles)
    // - con toro: marcados por el veterinario o con concepción de más de 65% (casi seguro toro sin anotar), en los indicadores de servicios
    // - en cero, en los indicadores donde 0 no tiene sentido (falta de registro)
    // - atípicos (regla de Tukey): más de 1,5 veces el rango intercuartil por fuera del 25%–75%, con 8 tambos o más
    //   (salvo los de balance, todos: true, que se reparten el 100% de las preñeces y tienen que sumar)
    function pobStats(F, ind) {
      var TT = ind.sinToro ? pobToro() : {}, fuera = [], ex = [];
      var L = F.map(function (f) { return { f: f, x: ind.val(f) }; }).filter(function (z) {
        if (z.x == null || isNaN(z.x)) return false;
        if (ind.sinToro && (TT[pobKey(z.f)] || z.f.toroAuto)) { z.mot = TT[pobKey(z.f)] ? 'toro' : 'toro probable'; fuera.push(z); return false; }
        if (!ind.cero && Math.abs(z.x) < 0.05) { z.mot = 'en cero'; ex.push(z); return false; }
        return true;
      });
      var o = L.map(function (z) { return z.x; }).sort(function (a, b) { return a - b; });
      var q1 = pctl(o, .25), q3 = pctl(o, .75), iq = q3 - q1;
      if (o.length >= 8 && iq > 0 && !ind.todos) L = L.filter(function (z) { if (z.x < q1 - 1.5 * iq || z.x > q3 + 1.5 * iq) { z.atip = true; z.mot = 'atípico'; ex.push(z); return false; } return true; });
      o = L.map(function (z) { return z.x; }).sort(function (a, b) { return a - b; });
      var ord = function (a, b) { return ind.alto ? b.x - a.x : a.x - b.x; };
      return { L: L.sort(ord), fuera: fuera, ex: ex.sort(ord), n: o.length, prom: o.length ? o.reduce(function (s2, x) { return s2 + x; }, 0) / o.length : null, min: o[0], max: o[o.length - 1], p25: pctl(o, .25), med: pctl(o, .5), p75: pctl(o, .75) };
    }
    // sin la unidad (va en el nombre del indicador), para la tabla compacta del informe general
    function pobNum(x, ind) { return x == null || isNaN(x) ? '–' : nf(x, ind.d, ind.d); }
    function pobTit(ind) { return pobNomZ(ind) + (ind.u ? ' (' + ind.u + ')' : ''); }
    // los indicadores de cierre de zafra llevan la zafra en el nombre (p. ej. "Preñez total de la zafra 25")
    function pobNomZ(ind) { if (!/^z/.test(ind.k) || ind.k === 'zDif' || !POB || !POB.filas) return ind.t; var l = pobModa(POB.filas, function (f) { return f.zc && f.zc.lbl; }); return l ? ind.t.replace(/de la zafra|en la zafra/, function (x) { return x + ' ' + l.replace(/\D/g, ''); }) + (/zafra/.test(ind.t) ? '' : ' · ' + l) : ind.t; }
    function pobFmt(x, ind) { return x == null || isNaN(x) ? '–' : (ind.u === 'puntos' && x > 0.5 ? '+' : '') + nf(x, ind.d, ind.d) + (ind.u === '%' ? '%' : ind.u ? ' ' + ind.u : ''); }
    function pobToroHTML(F) {
      var T = pobToro(), n = F.filter(function (f) { return T[pobKey(f)] || f.toroAuto; }).length;
      return '<details class="nota"' + (state.pobToroAb ? ' open' : '') + '><summary>Tambos con toro en el rodeo' + (n ? ' (' + n + ')' : '') + '</summary>' +
        '<p class="cap">Marcá los que tienen toro suelto: no entran en tasa de servicio (de la temporada y de los primeros 3 ciclos), concepción, tasa de preñez (esta temporada y la anterior), servicios por preñez ni intervalo parto–1er servicio, porque los servicios del toro no se anotan. Sí entran en intervalo parto–preñez, % preñez general, leche y rodeo.</p>' +
        (F.some(function (f) { return f.toroAuto; }) ? '<p class="cap">Además quedan afuera solos, como toro probable, los que tienen concepción de más de 65%: ' + F.filter(function (f) { return f.toroAuto; }).map(function (f) { return esc(f.nombre) + ' (' + Math.round(f.toroConc) + '%)'; }).join(', ') + '.</p>' : '') +
        F.slice().sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es'); }).map(function (f) { var k = pobKey(f); return '<label class="uopt"><input type="checkbox" class="pobToro" data-toro="' + esc(k) + '"' + (T[k] ? ' checked' : '') + '><b>' + esc(f.nombre) + '</b>' + (f.toroAuto ? '<span>toro probable: concepción ' + Math.round(f.toroConc) + '%</span>' : '') + '</label>'; }).join('') + '</details>';
    }
    // chips de Ranking: el ranking por indicador o la tabla con todos los indicadores (incluido el anexo)
    function pobRkChips(v) { return '<div class="filters" style="margin:0 0 10px">' + [['rank', 'Ranking'], ['gen', 'Tabla de indicadores']].map(function (c) { return '<button class="fchip" data-a="pobvista" data-pv="' + c[0] + '" aria-pressed="' + (v === c[0]) + '">' + c[1] + '</button>'; }).join('') + '</div>'; }
    // ranking: modo 'anon' (sin nombres), 'nombres' (todos) o el id de un tambo (solo se ve ese nombre).
    // Rayas del 25% mejor, el promedio y el 25% peor (los mismos cortes que el semáforo de Tambo). Los que no entran en la
    // estadística (toro, en cero, atípicos) van aparte, plegados y ordenados por su valor, así la lista no pierde el orden.
    function pobRankHTML(S) {
      pobCss();
      var modo = state.pobModo || 'anon', tambos = {}; S.todos.forEach(function (f) { if (!tambos[f.id]) tambos[f.id] = (f.nombre || '').split(' · ')[0]; });
      var sel = modo !== 'anon' && modo !== 'nombres' ? modo : null;
      var SECS = pobSecciones(pobTipoEj()).filter(function (s) { return s.k.length; });
      var gr = SECS.some(function (s) { return s.t === state.pobGr; }) ? state.pobGr : '';
      var ctrl = '<section class="card noprint"><h2>Ranking por indicador</h2>' + pobRkChips('rank') + '<label class="secfecha">Mostrar <select id="pobSel"><option value="anon"' + (modo === 'anon' ? ' selected' : '') + '>Sin nombres (anónimo)</option><option value="nombres"' + (modo === 'nombres' ? ' selected' : '') + '>Con todos los nombres</option>' +
        Object.keys(tambos).sort(function (a, b) { return tambos[a].localeCompare(tambos[b], 'es'); }).map(function (id) { return '<option value="' + esc(id) + '"' + (sel === id ? ' selected' : '') + '>Solo ' + esc(tambos[id]) + '</option>'; }).join('') + '</select></label>' +
        '<label class="secfecha">Sección <select id="pobGr"><option value="">Todas</option>' + SECS.map(function (s) { return '<option' + (gr === s.t ? ' selected' : '') + '>' + esc(s.t) + '</option>'; }).join('') + '</select></label>' +
        '<p class="cap">Con "Solo …" se ve únicamente el nombre de ese tambo (y sus unidades); el resto queda como barras sin nombre. Cada indicador es una escalera con todos los tambos ordenados, del 1° (el mejor) al último; el tambo elegido va en naranja. Debajo de cada uno, "Ver la lista" con los puestos.' + (sel ? '</p><p><button class="btn" data-a="pobvertb" data-id="' + esc(sel) + '">Ver ' + esc(tambos[sel]) + ' contra la población</button>' : '') + '</p>' + pobToroHTML(S.todos) + '</section>';
      var nom = function (f) { return modo === 'nombres' || (sel && String(f.id) === String(sel)) ? esc(f.nombre) : ''; };
      var card = function (ind, F, s) {
        var St = pobStats(F, ind); if (!St.n) return '';
        // barras desde 0; si hay valores negativos (zafra actual contra la anterior), desde el mínimo
        var X = St.fuera.concat(St.ex), xs = St.L.concat(X).map(function (z) { return z.x; });
        var lo = Math.min(0, Math.min.apply(null, xs)), hi = Math.max.apply(null, xs), max = hi > lo ? hi : lo + 1, pos = function (x) { return Math.max(0, Math.min(100, (x - lo) / (max - lo) * 100)); };
        var mej = ind.alto ? St.p75 : St.p25, peo = ind.alto ? St.p25 : St.p75;
        var cls = function (x) { return pobCuarto(x, ind, St); };
        var sep = function (c, t) { return '<div class="rksep ' + c + '"><i></i><span>' + t + '</span><i></i></div>'; };
        var tM = '25% superior · ' + pobFmt(mej, ind) + (ind.alto ? ' o más' : ' o menos'), tP = '25% inferior · ' + pobFmt(peo, ind) + (ind.alto ? ' o menos' : ' o más'), tPr = 'Promedio · ' + pobFmt(St.prom, ind);
        var fila = function (z, pos1, c, extra) {
          var mio = sel && String(z.f.id) === String(sel);
          return '<div class="rkr' + (mio ? ' mio' : '') + '"><span class="rkp">' + pos1 + '</span><span class="rkn">' + nom(z.f) + '</span><span class="rkb"><i class="' + c + '" style="width:' + pos(z.x).toFixed(1) + '%"></i>' + (extra ? '' : '<em style="left:' + pos(St.prom).toFixed(1) + '%"></em>') + '</span><span class="rkv">' + (z.atip ? '<span class="rkat" title="Valor atípico">⚠</span>' : '') + pobFmt(z.x, ind) + (extra ? '<small style="display:block;font-size:10.5px;font-weight:500">' + extra + '</small>' : '') + '</span></div>';
        };
        var h = '', antOk = false, yaPr = false, yaMal = false;
        St.L.forEach(function (z, j) {
          var c = cls(z.x);
          if (antOk && c !== 'ok') { h += sep('ok', tM); antOk = false; }
          var rx = Math.round(z.x * Math.pow(10, ind.d)), rp = Math.round(St.prom * Math.pow(10, ind.d));
          if (!yaPr && (ind.alto ? rx < rp : rx > rp)) { h += sep('pr', tPr); yaPr = true; }
          if (!yaMal && c === 'mal') { h += sep('mal', tP); yaMal = true; }
          if (c === 'ok') antOk = true;
          h += fila(z, (j + 1) + '°', c);
        });
        if (!yaPr) h += sep('pr', tPr);
        var ord = function (a, b) { return ind.alto ? b.x - a.x : a.x - b.x; }, cnt = function (fn) { return X.filter(fn).length; };
        var mot = [[cnt(function (z) { return z.mot === 'toro'; }), 'con toro marcado'], [cnt(function (z) { return z.mot === 'toro probable'; }), 'con concepción de más de 65% (toro probable)'], [cnt(function (z) { return z.mot === 'en cero'; }), 'en cero (falta de registro)'], [cnt(function (z) { return z.atip; }), 'atípicos (muy lejos del resto)']].filter(function (q) { return q[0]; }).map(function (q) { return q[0] + ' ' + q[1]; }).join(', ');
        var no = X.length ? '<details class="rkno"><summary>No entran en el ranking (' + X.length + '): ' + mot + '</summary>' + X.slice().sort(ord).map(function (z) { return fila(z, '–', '', z.mot); }).join('') + '</details>' : '';
        return '<section class="card rkcard"><h3>' + esc(pobNomS(ind, s)) + '</h3><p class="cap"><b>' + esc(s.bl === 'A' && S.R ? S.R.lbl : pobPer(ind, F)) + '.</b> ' + esc(ind.nota) + (ind.neutro ? '' : ' ' + (ind.alto ? 'Más alto es mejor.' : 'Más bajo es mejor.')) + '</p><div class="rk">' + h + '</div>' + no +
          '<p class="cap rkpie"><span class="rkleg"></span> Promedio de la población: <b>' + pobFmt(St.prom, ind) + '</b> · mediana ' + pobFmt(St.med, ind) + ' · ' + St.n + ' tambos o unidades en la estadística</p></section>';
      };
      // Ranking (1/12/2026, opción D, para presentar la población): por indicador, una escalera con todos los tambos ordenados del
      // mejor al peor, una barra fina por tambo: 25% superior en turquesa, el medio en gris claro, 25% inferior en gris oscuro, la
      // mediana punteada; el tambo elegido en "Mostrar" en naranja con su nombre y su puesto. La lista con nombres queda debajo, plegada.
      var escalera = function (ind, F, s) {
        var St = pobStats(F, ind); if (!St.n) return '';
        var L = St.L, n = L.length, xs = L.map(function (z) { return z.x; }), lo = Math.min(0, Math.min.apply(null, xs)), hi = Math.max.apply(null, xs.concat([St.med]));
        var paso = (function () { var r = (hi - lo) / 4, e = Math.pow(10, Math.floor(Math.log10(r || 1))); return [1, 2, 2.5, 5, 10].map(function (k) { return k * e; }).filter(function (k) { return k >= r; })[0] || r; })();
        hi = Math.ceil(hi / paso) * paso; if (lo < 0) lo = Math.floor(lo / paso) * paso;
        var W = 680, H = 230, ml = 40, mr = 8, mt = 26, mb = 22, bw = (W - ml - mr) / n, Yv = function (x) { return H - mb - (x - lo) / (hi - lo) * (H - mt - mb); }, sv = '';
        for (var g = lo; g <= hi + 1e-9; g += paso) sv += '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + Yv(g).toFixed(1) + '" y2="' + Yv(g).toFixed(1) + '" stroke="currentColor" stroke-opacity=".12"/><text x="' + (ml - 5) + '" y="' + (Yv(g) + 4).toFixed(1) + '" font-size="11" text-anchor="end" fill="currentColor" fill-opacity=".6">' + nf(g, paso < 1 ? 1 : 0) + '</text>';
        var neu = ind.neutro || ind.alto == null, mio = null, pu = 0;
        L.forEach(function (z, j) {
          var es = sel && String(z.f.id) === String(sel); if (es && !mio) { mio = z; pu = j + 1; }
          var c = es ? '#E4632A' : neu ? '#B4B2A9' : pobCuarto(z.x, ind, St) === 'ok' ? '#1FB5A8' : pobCuarto(z.x, ind, St) === 'mal' ? '#4A5560' : '#D3D1C7';
          var x = ml + j * bw, y0 = Yv(Math.max(0, lo)), y1 = Yv(z.x), w = es ? Math.max(bw * 1.6, 3) : Math.max(bw * 0.78, 1);
          sv += '<rect x="' + (es ? x - (w - bw) / 2 : x).toFixed(2) + '" y="' + Math.min(y0, y1).toFixed(1) + '" width="' + w.toFixed(2) + '" height="' + Math.max(0.8, Math.abs(y0 - y1)).toFixed(1) + '" fill="' + c + '"/>';
        });
        var ym = Yv(St.med);
        sv += '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + ym.toFixed(1) + '" y2="' + ym.toFixed(1) + '" stroke="currentColor" stroke-dasharray="4 4" stroke-width="1.2"/><text x="' + (W - mr) + '" y="' + (ym - 5).toFixed(1) + '" font-size="11" text-anchor="end" fill="currentColor">mediana ' + esc(pobFmt(St.med, ind)) + '</text>';
        if (mio) { var xm = ml + (pu - 1) * bw + bw / 2, der = xm > W * 0.7; sv += '<line x1="' + xm.toFixed(1) + '" x2="' + xm.toFixed(1) + '" y1="' + (Yv(mio.x) - 4).toFixed(1) + '" y2="16" stroke="#E4632A"/><text x="' + (der ? xm - 5 : xm + 5).toFixed(1) + '" y="16" font-size="12" font-weight="700" text-anchor="' + (der ? 'end' : 'start') + '" fill="#E4632A">' + esc(nom(mio.f) || tambos[sel] || '') + ' · ' + pu + '°</text>'; }
        sv += '<text x="' + ml + '" y="' + (H - 5) + '" font-size="11" fill="currentColor" fill-opacity=".6">1° (mejor)</text><text x="' + (W - mr) + '" y="' + (H - 5) + '" font-size="11" text-anchor="end" fill="currentColor" fill-opacity=".6">' + n + '°</text>';
        var X = St.fuera.concat(St.ex);
        var sub = mio ? '<b style="color:#E4632A">' + esc(nom(mio.f) || tambos[sel] || '') + ': ' + esc(pobFmt(mio.x, ind)) + ', puesto ' + pu + ' de ' + n + '</b>' : 'Promedio ' + esc(pobFmt(St.prom, ind)) + ' · mediana ' + esc(pobFmt(St.med, ind)) + ' · ' + n + ' tambos';
        var leg = neu ? '' : '<div class="mleg" style="margin:6px 0 0"><span><i style="background:#1FB5A8"></i>25% superior</span><span><i style="background:#D3D1C7"></i>en el medio</span><span><i style="background:#4A5560"></i>25% inferior</span>' + (mio ? '<span><i style="background:#E4632A"></i>' + esc(nom(mio.f) || tambos[sel] || '') + '</span>' : '') + '</div>';
        return '<section class="card rkesc"><h3>' + esc(pobNomS(ind, s)) + '</h3><p class="cap" style="margin:-2px 0 4px">' + sub + (mio ? ' · mediana ' + esc(pobFmt(St.med, ind)) : '') + '. ' + (neu ? 'Ni mejor ni peor: ordenado de mayor a menor.' : ind.alto ? 'Más alto es mejor.' : 'Más bajo es mejor.') + '</p>' + leg +
          '<svg viewBox="0 0 ' + W + ' ' + H + '" width="100%" role="img" aria-label="' + esc(ind.t) + ': ' + n + ' tambos ordenados del mejor al peor">' + sv + '</svg>' +
          '<p class="cap" style="margin:2px 0 0">' + esc(s.bl === 'A' && S.R ? S.R.lbl : pobPer(ind, F)) + '. Una barra por tambo.' + (X.length ? ' No entran ' + X.length + ' (con toro, en cero o atípicos).' : '') + '</p>' +
          '<details class="noprint" style="margin-top:6px"><summary class="cap" style="cursor:pointer">Ver la lista</summary>' + card(ind, F, s) + '</details></section>';
      };
      var cards = SECS.filter(function (s) { return !gr || s.t === gr; }).map(function (s) {
        var F = pobFde(s, S), h = s.k.map(function (k) { return escalera(pobInd(k), F, s); }).join('');
        return h ? pobSecH(s, S) + h : '';
      }).join('');
      if (!document.getElementById('rkeCss')) { var stE = document.createElement('style'); stE.id = 'rkeCss'; stE.textContent = '.rkesc svg{display:block;margin-top:4px}.rkesc details .rkcard{box-shadow:none;border:0;padding:0;margin:6px 0 0}@media print{.rkesc{break-inside:avoid}}'; document.head.appendChild(stE); }
      return ctrl + '<section class="card rkhead"><h2>Población de tambos · ranking por indicador</h2><p class="cap">' + (gr ? esc(gr) + ' · ' : '') + S.L.length + ' tambos o unidades · ' + (sel ? 'se muestra solo ' + esc(tambos[sel]) : modo === 'nombres' ? 'con nombres' : 'anónimo') + ' · ' + A.fmt(today()) + '</p></section>' + cards + '<p class="ifirma">Dr. Mauro Torterolo</p>';
    }
    // tabla de indicadores: cada indicador con promedio y rangos de la población, sin nombres; al final, el anexo
    function pobGenHTML(S) {
      pobCss();
      var SECS = pobSecciones(pobTipoEj()).filter(function (s) { return s.k.length; });
      var vac = S.L.reduce(function (s, f) { return s + (f.vacas || 0); }, 0), ids = {}; S.L.forEach(function (f) { ids[f.id] = 1; });
      return '<section class="card noprint">' + pobRkChips('gen') + '</section><section class="card rkhead"><h2>Indicadores de la población</h2><p class="cap">' + Object.keys(ids).length + ' tambos (' + S.L.length + ' tambos o unidades) · ' + nf(vac) + ' vacas · ' + A.fmt(today()) + '</p></section>' +
        SECS.map(function (s) {
          var F = pobFde(s, S), INDS = s.k.map(pobInd);
          return '<section class="card genc"><h3>' + esc(s.t) + '</h3><p class="cap" style="margin:-2px 0 6px">' + esc(pobPerSec(s, S)) + '</p><div class="tblwrap"><table class="tbl gentbl"><thead><tr><th>Indicador</th><th>25% superior</th><th>Promedio</th><th>Mediana</th><th>25% inferior</th><th>Rango</th></tr></thead><tbody>' +
            INDS.map(function (ind) {
              var St = pobStats(F, ind); if (!St.n) return '<tr><td>' + esc(pobTitS(ind, s)) + '</td><td colspan="5">Sin datos</td></tr>';
              var mej = ind.alto ? St.p75 : St.p25, peo = ind.alto ? St.p25 : St.p75, nat = St.ex.length;
              return '<tr><td>' + esc(pobTitS(ind, s)) + '<small>' + St.n + ' en la estadística' + (St.fuera.length ? ' · ' + St.fuera.length + ' con toro' : '') + (nat ? ' · ⚠ ' + nat + ' atípico' + (nat === 1 ? '' : 's') + ' o en cero' : '') + ' (no entran)</small></td><td>' + (ind.neutro ? '–' : pobNum(mej, ind)) + '</td><td>' + pobNum(St.prom, ind) + '</td><td><b>' + pobNum(St.med, ind) + '</b></td><td>' + (ind.neutro ? '–' : pobNum(peo, ind)) + '</td><td class="nw">' + pobNum(St.min, ind) + '–' + pobNum(St.max, ind) + '</td></tr>';
            }).join('') + '</tbody></table></div>' +
            INDS.map(function (ind) {
              var St = pobStats(F, ind); if (!St.n || St.max === St.min) return '';
              // franja: rango completo, caja del 25% al 75%, raya en la mediana y punto en el promedio
              var a = St.min, b = St.max, w = function (x) { return ((x - a) / (b - a) * 100).toFixed(1); };
              return '<div class="genr"><span class="genl">' + esc(pobNomS(ind, s)) + '</span><span class="genb"><i class="r"></i><i class="q" style="left:' + w(St.p25) + '%;width:' + (w(St.p75) - w(St.p25)).toFixed(1) + '%"></i><i class="m" style="left:' + w(St.med) + '%"></i><i class="p" style="left:' + w(St.prom) + '%"></i></span><span class="genx">' + pobNum(a, ind) + '–' + pobNum(b, ind) + (ind.u ? ' ' + ind.u : '') + '</span></div>';
            }).join('') + '</section>';
        }).join('') +
        '<p class="cap">Prom.: promedio simple de los tambos o unidades (cada uno pesa igual). Med.: mediana (la mitad está por encima y la mitad por debajo). 25% superior: el valor a partir del cual está el cuarto de mejores resultados; 25% inferior: el límite del cuarto de peores. Debajo de cada indicador, cuántos tambos o unidades tienen dato, cuántos no entran por tener toro en el rodeo y cuántos tienen un valor atípico (muy alejado del resto) o están en cero (falta de registro). Las secciones del Anexo son los indicadores que no van en el Panel.</p><p class="ifirma">Dr. Mauro Torterolo</p>';
    }
    // un tambo (o unidad) frente a la población: cada indicador con su semáforo (25% superior, medio, 25% inferior) y las referencias,
    // por sección y con el mismo período que el Panel (el ejercicio cerrado sale de la fila del tambo cortada al cierre)
    function pobTamboHTML(S) {
      tvCss(); pobCss();
      var L = S.todos.slice().sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es'); });
      var k = state.pobTb, f0 = L.filter(function (x) { return pobKey(x) === k; })[0] || L[0];
      if (!f0) return '<section class="card"><h2>Tambo en la población</h2><p class="hint">No hay tambos con datos.</p></section>';
      var ctrl = '<section class="card noprint"><label class="secfecha">Tambo <select id="pobTb">' + L.map(function (x) { var q = pobKey(x); return '<option value="' + esc(q) + '"' + (x === f0 ? ' selected' : '') + '>' + esc(x.nombre) + '</option>'; }).join('') + '</select></label></section>';
      var key = pobKey(f0), toro = pobToro()[key], cuenta = { ok: 0, mal: 0 };
      var SECS = pobSecciones(pobTipoEj()).filter(function (s) { return s.k.length; });
      var sec = function (s, contar) {
        var F = pobFde(s, S), f = F.filter(function (x) { return pobKey(x) === key; })[0];
        var filas = s.k.map(function (kk) {
          var ind = pobInd(kk), St = pobStats(F, ind); if (St.n < 4) return '';
          var x = f ? ind.val(f) : null, sinT = ind.sinToro && (toro || f0.toroAuto), exz = St.ex.filter(function (z) { return z.f === f; })[0];
          var mej = ind.alto ? St.p75 : St.p25, peo = ind.alto ? St.p25 : St.p75, c = 'neu';
          if (x != null && !isNaN(x) && !ind.neutro && !sinT && !exz) {
            var q = pobCuarto(x, ind, St);
            c = q || 'med'; if (contar) { if (q === 'ok') cuenta.ok++; else if (q === 'mal') cuenta.mal++; }
          }
          var val = x == null || isNaN(x) ? '–' : '<span class="tvp ' + c + '">' + pobFmt(x, ind).replace(/ (días|meses|años|L|puntos)$/, '') + '</span>';
          var sub = ind.sub && f ? ind.sub(f) : '';
          return '<tr><td>' + esc(pobTitS(ind, s)) + (sub ? '<small>' + esc(sub) + '</small>' : '') + (sinT ? '<small>' + (toro ? 'con toro' : 'concepción de más de 65%: toro probable') + ', no se compara</small>' : exz ? '<small>' + exz.mot + ': no entra en la estadística</small>' : '') + '</td><td>' + val + '</td><td>' + (ind.neutro ? '–' : pobNum(mej, ind)) + '</td><td>' + pobNum(St.prom, ind) + '</td><td>' + pobNum(St.med, ind) + '</td><td>' + (ind.neutro ? '–' : pobNum(peo, ind)) + '</td></tr>';
        }).join('');
        if (!filas) return '';
        return '<section class="card tvcard"><h2>' + esc(s.t) + '</h2><p class="cap" style="margin:-6px 0 8px">' + esc(pobPerSec(s, S)) + ((s.bl === 'A' || s.bl === 'X') && S.A && !f ? ' · este tambo no está en el informe anual' : '') + '</p><table class="tvtbl"><colgroup><col style="width:32%"><col style="width:16%"><col style="width:13%"><col style="width:13%"><col style="width:13%"><col style="width:13%"></colgroup>' +
          '<thead><tr><th></th><th>Tambo</th><th>25% superior</th><th>Promedio</th><th>Mediana</th><th>25% inferior</th></tr></thead><tbody>' + filas + '</tbody></table>' +
          '<div class="tvleg"><span><span class="tvp ok">verde</span> 25% superior</span><span><span class="tvp med">amarillo</span> en el medio</span><span><span class="tvp mal">rojo</span> 25% inferior</span></div></section>';
      };
      var cards = SECS.filter(function (s) { return s.bl !== 'X'; }).map(function (s) { return sec(s, true); }).join('');
      var anexo = SECS.filter(function (s) { return s.bl === 'X'; }).map(function (s) { return sec(s, false); }).join('');
      var ids = {}; S.L.forEach(function (x) { ids[x.id] = 1; });
      return ctrl + '<section class="card rkhead"><h2>' + esc(f0.nombre) + ' en la población</h2><p class="cap">' + Object.keys(ids).length + ' tambos (' + S.L.length + ' tambos o unidades) · datos del tambo al ' + A.fmt(f0.ref || today()) + ' · ' + A.fmt(today()) + '</p>' +
        '<p class="cap" style="margin:4px 0 0">' + (f0.sTodo === true ? 'Servicio todo el año: tasas de 21 días de los últimos 12 meses' : f0.sTodo === false ? 'Servicio estacional (sin servicios ' + esc(f0.sCorte) + '): tasas de 21 días de la temporada' : '') + '</p>' +
        '<p style="margin:6px 0 0"><b>' + cuenta.ok + '</b> indicadores en el 25% superior y <b>' + cuenta.mal + '</b> en el 25% inferior.</p></section>' + cards +
        (anexo ? '<details class="nota"><summary>Anexo: otros indicadores</summary>' + anexo + '</details>' : '') +
        '<p class="cap">25% superior: el valor desde el cual está el cuarto de tambos con mejor resultado; 25% inferior: el límite del cuarto con peor resultado; Prom.: promedio simple de los tambos o unidades con dato (cada uno pesa igual). En los indicadores donde lo mejor es un número bajo (días, meses, mastitis, salidas), el 25% superior es el número más chico. En gris, indicadores sin "mejor" o "peor" (tamaño, días de seca promedio, primíparas). Solo indicadores con al menos 4 tambos con dato.</p><p class="ifirma">Dr. Mauro Torterolo</p>';
    }
    var SHX = null; // encabezado de la imagen compartida cuando el tambo no es el abierto
    function tvCss() {
      if (document.getElementById('tvCss')) return;
        var st = document.createElement('style'); st.id = 'tvCss';
        st.textContent = '.tvtbl{width:100%;table-layout:fixed;border-collapse:collapse;font-size:13.5px}.tvtbl th{font-size:11.5px;font-weight:600;color:var(--muted);text-align:right;padding:0 2px 6px;line-height:1.2}.tvtbl th:nth-child(2){text-align:center}.tvtbl td{border-top:1px solid var(--line);padding:8px 2px;text-align:right;vertical-align:middle}.tvtbl td:first-child{text-align:left;line-height:1.25}.tvtbl td:nth-child(2){text-align:center}.tvtbl td small{display:block;font-size:11px;color:var(--muted);font-weight:500}' +
          '.tvp{display:inline-block;padding:3px 9px;border-radius:99px;font-weight:700;white-space:nowrap}.tvp.ok{background:#E3F1E8;color:#16794A}.tvp.med{background:#FBF0D9;color:#8A6510}.tvp.mal{background:#F8E1DF;color:#B3261E}.tvp.neu{background:#ECEFF1;color:#3A4247}' +
          '@media (prefers-color-scheme:dark){.tvp.ok{background:#173A27;color:#8FD9AE}.tvp.med{background:#3D3014;color:#F0C66B}.tvp.mal{background:#45201D;color:#F2A49C}.tvp.neu{background:#2C3236;color:#C9D0D4}}' +
          '[data-shhoja] .tvp.ok{background:#E3F1E8;color:#16794A}[data-shhoja] .tvp.med{background:#FBF0D9;color:#8A6510}[data-shhoja] .tvp.mal{background:#F8E1DF;color:#B3261E}[data-shhoja] .tvp.neu{background:#ECEFF1;color:#3A4247}' +
          '.tvt3 th:first-child{width:60%}' +
          '.tvleg{display:flex;flex-wrap:wrap;gap:6px 12px;margin:10px 0 0;font-size:12px;color:var(--muted)}.tvleg .tvp{padding:1px 8px;font-size:11px}@media print{.tvcard{break-inside:avoid}.tvp{-webkit-print-color-adjust:exact;print-color-adjust:exact}}';
      document.head.appendChild(st);
    }

    // la muestra: cómo es la población y qué registra cada tambo (últimos 12 meses a la fecha de cada respaldo)
    // partos de los últimos 12 meses: todo el año o con corte (meses sin partos o casi sin partos, menos del 2% del año)
    function pobPartos(f) {
      if (!f.pv || !f.pq || !f.mk) return null;
      var m = f.pv.map(function (v, i) { return v + f.pq[i]; }), tot = m.reduce(function (a, b) { return a + b; }, 0); if (tot < 20) return null;
      var lim = Math.max(1, tot * 0.02), vac = m.map(function (v) { return v < lim; }), nV = vac.filter(Boolean).length;
      // el corte más largo (los meses son un ciclo: dic sigue en ene)
      var mejor = { n: 0, i: -1 };
      for (var i = 0; i < 12; i++) { if (!vac[i] || vac[(i + 11) % 12]) continue; var k = 0; while (k < 12 && vac[(i + k) % 12]) k++; if (k > mejor.n) mejor = { n: k, i: i }; }
      if (nV === 12) mejor = { n: 12, i: 0 };
      var MS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic'], mes = function (j) { return MS[+f.mk[j % 12].slice(5, 7) - 1]; };
      var b6 = 0; for (var a = 0; a < 12; a++) { var sm = 0; for (var q = 0; q < 6; q++) sm += m[(a + q) % 12]; if (sm > b6) b6 = sm; }
      return { tot: tot, nV: nV, corte: mejor.n, txt: !nV ? 'todo el año' : 'corta ' + (mejor.n === 1 ? mes(mejor.i) : mes(mejor.i) + '–' + mes(mejor.i + mejor.n - 1)) + (nV > mejor.n ? ' (y otros)' : ''), p6: b6 / tot * 100 };
    }
    function pobMuestraHTML(F) {
      tvCss();
      var n = F.length, pc = function (k) { return n ? Math.round(k / n * 100) + '%' : '–'; }, med = function (v) { v = v.filter(function (x) { return x != null; }).sort(function (a, b) { return a - b; }); return v.length ? v[Math.floor(v.length / 2)] : null; };
      var R = F.map(function (f) { return f.reg || {}; }), ids = {}; F.forEach(function (f) { ids[f.id] = 1; });
      var vac = F.map(function (f) { return f.vacas || 0; }), tot = vac.reduce(function (a, b) { return a + b; }, 0);
      var tam = [['Menos de 100', 0, 99], ['100 a 199', 100, 199], ['200 a 399', 200, 399], ['400 o más', 400, 1e9]].map(function (t) { return [t[0], vac.filter(function (v) { return v >= t[1] && v <= t[2]; }).length]; });
      var prog = {}; F.forEach(function (f) { var o = { fosapp: 'FOSAPP', sigea: 'SIGEA (Macoel)', dhm: 'DHM', delpro: 'DelPro', syscaw: 'SysCaw' }[f.origen] || 'SysCaw'; prog[o] = (prog[o] || 0) + 1; });
      var cnt = function (fn) { return R.filter(fn).length; };
      var fila = function (t, k, sub) { return '<tr><td>' + t + (sub ? '<small>' + sub + '</small>' : '') + '</td><td><b>' + pc(k) + '</b></td><td>' + k + '</td></tr>'; };
      var c1 = '<section class="card"><h2>La muestra</h2><div class="kpis"><div><b>' + Object.keys(ids).length + '</b><span>tambos' + (n !== Object.keys(ids).length ? ' · ' + n + ' unidades' : '') + '</span></div><div><b>' + nf(tot) + '</b><span>vacas (ordeñe y secas)</span></div><div><b>' + nf(med(vac)) + '</b><span>vacas por tambo (mediana)</span></div></div>' +
        '<table class="tbl tvtbl tvt3" style="margin-top:10px"><thead><tr><th style="text-align:left">Tamaño</th><th>Tambos</th><th>%</th></tr></thead><tbody>' + tam.map(function (t) { return '<tr><td>' + t[0] + ' vacas</td><td>' + t[1] + '</td><td>' + pc(t[1]) + '</td></tr>'; }).join('') + '</tbody></table>' +
        '<table class="tbl tvtbl tvt3" style="margin-top:10px"><thead><tr><th style="text-align:left">Programa</th><th>Tambos</th><th>%</th></tr></thead><tbody>' + Object.keys(prog).sort(function (a, b) { return prog[b] - prog[a]; }).map(function (k) { return '<tr><td>' + k + '</td><td>' + prog[k] + '</td><td>' + pc(prog[k]) + '</td></tr>'; }).join('') + '</tbody></table>' +
        '<p class="cap">Rango: ' + nf(Math.min.apply(null, vac)) + ' a ' + nf(Math.max.apply(null, vac)) + ' vacas. Cada unidad con vacas cuenta como un tambo aparte.</p></section>';
      var c2 = '<section class="card"><h2>Qué registran</h2><table class="tbl tvtbl"><colgroup><col style="width:60%"><col style="width:20%"><col style="width:20%"></colgroup><thead><tr><th style="text-align:left">Últimos 12 meses</th><th>%</th><th>Tambos</th></tr></thead><tbody>' +
        fila('Servicio estacional', F.filter(function (f) { return f.sTodo === false; }).length, 'dos meses seguidos o más sin servicios') +
        fila('Servicio todo el año', F.filter(function (f) { return f.sTodo === true; }).length) +
        fila('Control lechero todos los meses', cnt(function (r) { return r.meses >= 11; }), '11 o 12 meses con control') +
        fila('Control lechero algunos meses', cnt(function (r) { return r.meses >= 1 && r.meses < 11; })) +
        fila('Sin control lechero', cnt(function (r) { return !r.meses; })) +
        fila('Análisis de composición (grasa, proteína)', cnt(function (r) { return r.mComp >= 3; }), 'en 3 meses o más') +
        fila('Análisis de células', cnt(function (r) { return r.mRcs >= 3; }), 'en 3 meses o más') +
        fila('Tratamientos de mastitis', cnt(function (r) { return r.mast >= 5; }), '5 casos o más en el año') +
        fila('Otros eventos sanitarios', cnt(function (r) { return r.san >= 5; })) +
        fila('Celos', cnt(function (r) { return r.celos >= 10; }), '10 o más en el año') +
        fila('Vaquillonas y terneras cargadas', cnt(function (r) { return r.vaq >= 10; })) +
        fila('Terneras registradas al nacer', F.filter(function (f) { return f.baj && f.baj.nacH >= 10 && f.baj.nac >= f.baj.nacH * 0.5; }).length, 'al menos la mitad de las hembras paridas') +
        fila('Muertes de terneras anotadas', F.filter(function (f) { return f.baj && f.baj.nacM > 0; }).length) +
        fila('Vacas con número de lactancia sin sentido', F.filter(function (f) { return f.lacMal > 0; }).length, F.some(function (f) { return f.lacMal > 0; }) ? 'más de 20: ' + F.filter(function (f) { return f.lacMal > 0; }).map(function (f) { return esc(f.nombre) + ' (' + f.lacMal + ')'; }).join(', ') + '. Volver a cargar el respaldo.' : 'más de 20 lactancias') +
        fila('Partos sin cargar (más del 10% de las preñeces sin registro del parto)', F.filter(function (f) { return f.pp && f.pp.sin / f.pp.n > 0.1; }).length, F.some(function (f) { return f.pp && f.pp.sin / f.pp.n > 0.1; }) ? F.filter(function (f) { return f.pp && f.pp.sin / f.pp.n > 0.1; }).map(function (f) { return esc(f.nombre) + ' (' + Math.round(f.pp.sin / f.pp.n * 100) + '%)'; }).join(', ') : '') +
        fila('Causa de baja anotada', F.filter(function (f) { return f.cz && f.cz.n >= 5 && f.cz.con >= f.cz.n * 0.5; }).length, 'en al menos la mitad de las bajas de vacas') +
        fila('Último tacto hace más de 30 días', F.filter(function (f) { return f.ultTacto != null && f.ultTacto > 30; }).length, 'a la fecha del respaldo') +
        fila('Respaldo de hace más de 60 días', F.filter(function (f) { return f.diasResp > 60; }).length) +
        fila('Abortos anotados', F.filter(function (f) { return f.baj && f.baj.nAb > 0; }).length) +
        fila('Registro reproductivo confiable', F.filter(pobConf).length, '4 visitas de tacto o más en el año, cada 60 días o menos; el 90% o más de las preñeces con su parto cargado; concepción de 20 a 75%. Es el filtro "Registro confiable" de las otras vistas.') +
        '</tbody></table><p class="cap">Lo que se cuenta es lo que está en la base, no lo que se hace en el tambo: un tambo puede tratar mastitis y no anotarlo.</p></section>';
      var PT = F.map(pobPartos), PTo = PT.filter(Boolean), cP = function (fn) { return PTo.filter(fn).length; }, pcP = function (k) { return PTo.length ? Math.round(k / PTo.length * 100) + '%' : '–'; };
      var c2b = '<section class="card"><h2>Partos</h2><div class="kpis kpis2"><div><b>' + pcP(cP(function (x) { return !x.nV; })) + '</b><span>paren todo el año</span></div><div><b>' + (PTo.length ? nf(med(PTo.map(function (x) { return x.p6; }))) + '%' : '–') + '</b><span>de los partos en sus 6 meses más fuertes (mediana)</span></div></div>' +
        '<table class="tbl tvtbl tvt3" style="margin-top:10px"><thead><tr><th style="text-align:left">Últimos 12 meses</th><th>Tambos</th><th>%</th></tr></thead><tbody>' +
        [['Partos todo el año', function (x) { return !x.nV; }], ['Cortan 1 o 2 meses', function (x) { return x.corte >= 1 && x.corte <= 2; }], ['Cortan 3 a 4 meses', function (x) { return x.corte >= 3 && x.corte <= 4; }], ['Cortan 5 meses o más', function (x) { return x.corte >= 5; }]]
          .map(function (t) { var k = cP(t[1]); return '<tr><td>' + t[0] + '</td><td>' + k + '</td><td>' + pcP(k) + '</td></tr>'; }).join('') +
        '</tbody></table><p class="cap">Un mes "sin partos" es uno con menos del 2% de los partos del año (vacas y vaquillonas, sin abortos). El corte es la racha más larga de meses seguidos sin partos. ' + PTo.length + ' tambos con 20 partos o más en el año.</p></section>';
      c2 += c2b;
      var tI = R.map(function (r) { return r.tInt; }), nT = R.map(function (r) { return r.tactos || null; });
      var tb = [['Cada 3 semanas o menos', 0, 21], ['Cada 22 a 35 días', 22, 35], ['Cada 36 a 60 días', 36, 60], ['Más de 60 días', 61, 1e9]].map(function (t) { return [t[0], tI.filter(function (v) { return v != null && v >= t[1] && v <= t[2]; }).length]; });
      var c3 = '<section class="card"><h2>Tacto</h2><div class="kpis kpis2"><div><b>' + (med(nT) != null ? nf(med(nT)) : '–') + '</b><span>visitas de tacto por año (mediana)</span></div><div><b>' + (med(tI) != null ? nf(med(tI)) + ' días' : '–') + '</b><span>entre visitas (mediana)</span></div></div>' +
        '<table class="tbl tvtbl tvt3" style="margin-top:10px"><thead><tr><th style="text-align:left">Frecuencia de tacto</th><th>Tambos</th><th>%</th></tr></thead><tbody>' + tb.map(function (t) { return '<tr><td>' + t[0] + '</td><td>' + t[1] + '</td><td>' + pc(t[1]) + '</td></tr>'; }).join('') +
        '<tr><td>Sin tactos anotados</td><td>' + cnt(function (r) { return !r.tactos; }) + '</td><td>' + pc(cnt(function (r) { return !r.tactos; })) + '</td></tr></tbody></table>' +
        '<p class="cap">Una visita es un día con 5 vacas tactadas o más (dos días seguidos cuentan como una). La frecuencia es la mediana de los días entre visitas de cada tambo.</p></section>';
      var S = F.slice().sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es'); });
      var si = function (b) { return b ? '✓' : '–'; };
      var c4 = '<section class="card"><h2>Cada tambo</h2><div style="overflow-x:auto;max-width:100%"><table class="tbl tvtbl" style="table-layout:auto;font-size:12.5px;min-width:520px"><thead><tr><th style="text-align:left">Tambo</th><th>Vacas</th><th>Meses con control</th><th>Comp.</th><th>Cél.</th><th>Mastitis (casos)</th><th>Tactos al año</th><th>Cada (días)</th><th>Último tacto (días)</th><th>Partos</th></tr></thead><tbody>' +
        S.map(function (f) { var r = f.reg || {}, pt = pobPartos(f); return '<tr><td>' + esc(f.nombre) + '</td><td>' + nf(f.vacas || 0) + '</td><td>' + (r.meses != null ? r.meses : '–') + '</td><td>' + si(r.mComp >= 3) + '</td><td>' + si(r.mRcs >= 3) + '</td><td>' + (r.mast != null ? nf(r.mast) : '–') + '</td><td>' + (r.tactos != null ? r.tactos : '–') + '</td><td>' + (r.tInt != null ? r.tInt : '–') + '</td><td>' + (f.ultTacto != null ? f.ultTacto + (f.diasResp > 7 ? '<small>+' + f.diasResp + ' hasta hoy</small>' : '') : '–') + '</td><td style="text-align:left">' + (pt ? pt.txt : '–') + '</td></tr>'; }).join('') +
        '</tbody></table></div><p class="cap">Últimos 12 meses hasta la fecha del respaldo de cada tambo.</p></section>';
      return '<section class="card rkhead"><h2>Población de tambos · la muestra</h2><p class="cap">Cómo son los tambos y qué registran · ' + A.fmt(today()) + '</p><p class="noprint" style="margin:8px 0 0"><button class="btn xbtn" data-a="pobexcel">' + xlsIco(24) + 'Excel con todos los indicadores por tambo</button></p></section>' + c1 + c2 + c3 + c4 + '<p class="ifirma">Dr. Mauro Torterolo</p>';
    }
    // período de cada indicador, dicho para la población (cada tambo a la fecha de su respaldo)
    function pobModa(F, fn) { var c = {}, b = null; F.forEach(function (f) { var v = fn(f); if (v) { c[v] = (c[v] || 0) + 1; if (!b || c[v] > c[b]) b = v; } }); return b; }
    function pobPer(ind, F) {
      var MS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic'];
      var zl = pobModa(F, function (f) { return f.zc && f.zc.lbl; }), zy = zl ? 2000 + +zl.replace(/\D/g, '') : null;
      var zaf = zl ? zl + ' (may ' + String(zy).slice(2) + ' a feb ' + String(zy + 1).slice(2) + ')' : 'última zafra terminada';
      var zc = pobModa(F, function (f) { return f.zw && f.zw.lbl; });
      var ejl = function (i) { var l = pobModa(F, function (f) { return f.ej && f.ej[i] && f.ej[i].lbl; }); return l ? 'Ejercicio ' + l + ' (jul ' + l.slice(0, 2) + ' a jun ' + l.slice(3) + ')' : 'ejercicio julio a junio'; };
      var ref = pobModa(F, function (f) { return f.ref; }) || today(), y = +ref.slice(0, 4), m = +ref.slice(5, 7);
      // temporada: la del inicio de servicios de los tambos (en el informe de ejercicio no es la de la fecha de corte)
      var ppL = pobModa(F, function (f) { return f.pp && f.pp.lbl; }), ppTx = ppL && /^Año/.test(ppL) ? 'Preñeces con parto esperado en el ' + ppL.toLowerCase() : null;
      var iniM = pobModa(F, function (f) { return f.ini; }), ty = iniM ? +iniM.slice(0, 4) : (m >= 5 ? y : y - 1), corte = F.some(function (f) { return f.resp; }), hoyL = corte ? 'Al cierre (' + A.fmt(ref) + ')' : 'Hoy (fecha de cada respaldo)';
      var u12 = 'Últimos 12 meses (' + MS[m - 1] + ' ' + String(y - 1).slice(2) + ' a ' + MS[m - 1] + ' ' + String(y).slice(2) + ')';
      var tempo = 'Temporada ' + String(ty).slice(2) + ' (estacionales) o últimos 12 meses';
      var P = { servE: 'Temporada ' + String(ty).slice(2), concE: 'Temporada ' + String(ty).slice(2), prenE: 'Temporada ' + String(ty).slice(2), servC: u12, concC: u12, prenC: u12, serv: tempo, conc: tempo, pren: tempo, serv3: 'Primeros 3 ciclos de la temporada ' + String(ty).slice(2), prenA: 'Temporada o 12 meses del año anterior', prenP: 'Temporada anterior, ciclos ya paridos',
        vac150: hoyL, l3: hoyL, l1: hoyL, vacas: hoyL, lv: 'Último control',
        oto: 'Otoño ' + String(m > 5 ? y + 1 : y).slice(2) + ' (feb a may) contra otoño ' + String(m > 5 ? y : y - 1).slice(2),
        pg: 'Temporada ' + String(ty).slice(2), ips: 'Temporada ' + String(ty).slice(2), ipp: 'Temporada ' + String(ty).slice(2), spp: 'Temporada ' + String(ty).slice(2),
        picoP: 'Lactancias de los últimos 18 meses', picoM: 'Lactancias de los últimos 18 meses', pers: 'Lactancias de los últimos 18 meses',
        iep: 'Partos de los últimos 2 años', seca: 'Partos de los últimos 2 años', secaOk: 'Partos de los últimos 2 años', salEdad: 'Salidas de los últimos 2 años', salLac: 'Salidas de los últimos 2 años',
        e1s: 'Vaquillonas paridas en los últimos 2 años', e1p: 'Vaquillonas paridas en los últimos 2 años', p24: 'Vaquillonas paridas en los últimos 2 años', vC1: 'Última zafra de vaquillonas completa (may a abr)', vPren: 'Última zafra de vaquillonas completa (may a abr)',
        ejM: ejl(0), ejP: ejl(0), ejMA: ejl(1), ejMD: ejl(0).split(' (')[0] + ' contra el anterior',
        salT: 'Partos de 12 meses, con 60 días de seguimiento',
        ppPar: ppTx || 'Preñeces con parto esperado en el último año cerrado', ppPer: ppTx || 'Preñeces con parto esperado en el último año cerrado', ppAb: ppTx || 'Preñeces con parto esperado en el último año cerrado', ppBaj: ppTx || 'Preñeces con parto esperado en el último año cerrado', ppSin: ppTx || 'Preñeces con parto esperado en el último año cerrado', mTer: 'Nacidas hace 15 a 3 meses',
        zDif: (zc || 'Zafra en curso') + ', misma semana que la anterior' };
      if (/^z/.test(ind.k) && !P[ind.k]) return zaf;
      return P[ind.k] || u12;
    }
    // panel de la población: cuadros con los indicadores clave (promedio y franja) y gráficos de toda la población
    // partos de vacas de los últimos 12 meses que caen de marzo a setiembre (por tambo)
    function Fp0() {
      var n = function (f) { return f.pv ? f.pv.reduce(function (a, b) { return a + b; }, 0) : 0; };
      var pct = function (f) { var t = n(f); if (t < 20 || !f.mk) return null; var e = 0; f.mk.forEach(function (k, i) { var m = +k.slice(5, 7); if (m >= 3 && m <= 9) e += f.pv[i]; }); return e / t * 100; };
      return { n: n, pct: pct, ok: function (f) { var q = pct(f); return q != null && q >= 95; } };
    }
    // curva de partos: los de los últimos 12 meses (la cosecha de la zafra pasada) y los confirmados por tacto para los
    // próximos 12, por mes del año, vacas y vaquillonas, en % de la vaca masa de toda la población
    function pobCurvaPartos(F) {
      var vm = 0, pv = [], pq = [], fv = [], fq = [], nP = 0; for (var i = 0; i < 12; i++) { pv.push(0); pq.push(0); fv.push(0); fq.push(0); }
      // el tambo promedio: cada tambo en % de su vaca masa y promediado (los mismos tambos del indicador Partos totales)
      pobStats(F, pobInd('p12T')).L.forEach(function (z) { var f = z.f; if (!f.mk || !f.proy) return; nP++; vm += f.vm; f.mk.forEach(function (k, j) { var m = +k.slice(5, 7) - 1; pv[m] += f.pv[j] / f.vm * 100; pq[m] += f.pq[j] / f.vm * 100; }); f.proy.v.forEach(function (x, m) { fv[m] += x / f.vm * 100; fq[m] += f.proy.q[m] / f.vm * 100; }); });
      if (!nP) return '';
      var P = function (x) { return x / nP; }, orden = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 0], MS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic'];
      // año de cada barra: lo que parió (los 12 meses hasta el respaldo) y lo confirmado (los 12 que siguen), con el respaldo más común
      var refC = pobModa(F, function (f) { return f.ref; }) || today(), rY = +refC.slice(0, 4), rM = +refC.slice(5, 7), y2 = function (y) { return String(y).slice(2); };
      var mx = 0; orden.forEach(function (m) { mx = Math.max(mx, P(pv[m] + pq[m]), P(fv[m] + fq[m])); }); var paso = mx > 15 ? 5 : 2; mx = Math.ceil((mx || 1) / paso) * paso;
      var W = 680, H = 244, ml = 30, mb = 44, mt = 18, gw = (W - ml - 10) / 12, bw = gw * 0.36, Y = function (v) { return H - mb - v / mx * (H - mt - mb); }, sv = '';
      for (var g = 0; g <= mx; g += paso) sv += '<line class="lgrid" x1="' + ml + '" x2="' + (W - 10) + '" y1="' + Y(g).toFixed(1) + '" y2="' + Y(g).toFixed(1) + '"/><text class="mlbl" x="' + (ml - 5) + '" y="' + (Y(g) + 4).toFixed(1) + '" text-anchor="end">' + g + '</text>';
      var tv = 0, tq = 0, tfv = 0, tfq = 0;
      orden.forEach(function (m, i) {
        var x0 = ml + i * gw + gw * 0.12, x1 = x0 + bw + 2, a = P(pv[m]), b = P(pq[m]), c = P(fv[m]), d = P(fq[m]); tv += pv[m]; tq += pq[m]; tfv += fv[m]; tfq += fq[m];
        sv += '<rect x="' + x0.toFixed(1) + '" y="' + Y(a).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + (Y(0) - Y(a)).toFixed(1) + '" fill="#5F5E5A"/><rect x="' + x0.toFixed(1) + '" y="' + Y(a + b).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + (Y(a) - Y(a + b)).toFixed(1) + '" fill="#B4B2A9"/>';
        sv += '<rect x="' + x1.toFixed(1) + '" y="' + Y(c).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + (Y(0) - Y(c)).toFixed(1) + '" fill="#0F6E56"/><rect x="' + x1.toFixed(1) + '" y="' + Y(c + d).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + (Y(c) - Y(c + d)).toFixed(1) + '" fill="#5DCAA5"/>';
        sv += '<text class="mlbl" font-size="9" opacity=".7" x="' + (x0 + bw / 2).toFixed(1) + '" y="' + (H - mb + 12) + '" text-anchor="middle">' + y2(m + 1 <= rM ? rY : rY - 1) + '</text><text class="mlbl" font-size="9" opacity=".7" x="' + (x1 + bw / 2).toFixed(1) + '" y="' + (H - mb + 12) + '" text-anchor="middle">' + y2(m + 1 >= rM ? rY : rY + 1) + '</text>' +
          '<text class="mlbl" x="' + (x0 + bw + 1).toFixed(1) + '" y="' + (H - mb + 28) + '" text-anchor="middle">' + MS[m] + '</text>';
      });
      var defs = '<defs><pattern id="cpV" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill="#DDE4EF"/><line x1="0" y1="0" x2="0" y2="5" stroke="#9FB0CC" stroke-width="2.5"/></pattern><pattern id="cpQ" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill="#F3E7C2"/><line x1="0" y1="0" x2="0" y2="5" stroke="#C9A227" stroke-width="2.5"/></pattern></defs>';
      var pc = function (x) { return nf(P(x), 0) + '%'; };
      return '<section class="card ppcur"><h2>Curva de partos · lo que parió y lo confirmado</h2>' +
        '<div class="kpis kpis2" style="margin-bottom:8px"><div><b>' + pc(tv + tq) + '</b><span>Parieron, últimos 12 meses</span><small>vacas ' + pc(tv) + ' · vaquillonas ' + pc(tq) + '</small></div><div><b>' + pc(tfv + tfq) + '</b><span>Confirmados por tacto, próximos 12 meses</span><small>vacas ' + pc(tfv) + ' · vaquillonas ' + pc(tfq) + '</small></div></div>' +
        '<div class="mleg"><span><i style="background:#5F5E5A"></i>Vacas parieron</span><span><i style="background:#B4B2A9"></i>Vaquillonas parieron</span><span><i style="background:#0F6E56"></i>Vacas confirmadas</span><span><i style="background:#5DCAA5"></i>Vaquillonas confirmadas</span></div>' +
        '<svg class="mchart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Partos por mes: últimos 12 meses y confirmados para los próximos 12">' + sv + '</svg>' +
        '<p class="cap">En cada mes, a la izquierda lo que parió en los últimos 12 meses y a la derecha (en verde) las preñeces confirmadas por tacto con parto probable en los próximos 12. Debajo de cada barra, el año. Promedio de los ' + nP + ' tambos, cada uno en % de su vaca masa promedio (cada tambo pesa igual). Solo lo confirmado: lo servido sin tacto no está, así que los meses más lejanos se completan a medida que se tacta.</p></section>';
    }
    // curva de partos del informe anual (1/12/2026): solo lo que parió, de enero a diciembre del año, barras apiladas
    // (vacas abajo, vaquillonas arriba), los mismos colores de lo parido en Monitoreo; tambo promedio en % de su vaca masa
    function pobCurvaAnual(F, y) {
      var pv = [], pq = [], nP = 0; for (var i = 0; i < 12; i++) { pv.push(0); pq.push(0); }
      pobStats(F, pobInd('p12T')).L.forEach(function (z) { var f = z.f; if (!f.mk || !f.pv || !f.pq || !f.vm) return; nP++; f.mk.forEach(function (k, j) { var m = +k.slice(5, 7) - 1; pv[m] += f.pv[j] / f.vm * 100; pq[m] += f.pq[j] / f.vm * 100; }); });
      if (!nP) return '';
      var P = function (x) { return x / nP; }, MS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic'];
      var mx = 0; for (var m = 0; m < 12; m++) mx = Math.max(mx, P(pv[m] + pq[m])); var paso = mx > 15 ? 5 : 2; mx = Math.ceil((mx || 1) / paso) * paso;
      var W = 680, H = 230, ml = 30, mb = 28, mt = 18, gw = (W - ml - 10) / 12, bw = gw * 0.56, Yf = function (v) { return H - mb - v / mx * (H - mt - mb); }, sv = '', tv = 0, tq = 0;
      for (var g = 0; g <= mx; g += paso) sv += '<line class="lgrid" x1="' + ml + '" x2="' + (W - 10) + '" y1="' + Yf(g).toFixed(1) + '" y2="' + Yf(g).toFixed(1) + '"/><text class="mlbl" x="' + (ml - 5) + '" y="' + (Yf(g) + 4).toFixed(1) + '" text-anchor="end">' + g + '</text>';
      for (m = 0; m < 12; m++) {
        var x0 = ml + m * gw + (gw - bw) / 2, a = P(pv[m]), b = P(pq[m]); tv += pv[m]; tq += pq[m];
        sv += '<rect x="' + x0.toFixed(1) + '" y="' + Yf(a).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + (Yf(0) - Yf(a)).toFixed(1) + '" fill="#4A5560"/><rect x="' + x0.toFixed(1) + '" y="' + Yf(a + b).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + (Yf(a) - Yf(a + b)).toFixed(1) + '" fill="#1FB5A8"/>' +
          (a + b >= 0.5 ? '<text class="mlbl" font-size="10" x="' + (x0 + bw / 2).toFixed(1) + '" y="' + (Yf(a + b) - 4).toFixed(1) + '" text-anchor="middle">' + nf(a + b, 0) + '</text>' : '') +
          '<text class="mlbl" x="' + (x0 + bw / 2).toFixed(1) + '" y="' + (H - mb + 16) + '" text-anchor="middle">' + MS[m] + '</text>';
      }
      var pc = function (x) { return nf(P(x), 0) + '%'; };
      return '<section class="card ppcur"><h2>Curva de partos · ' + y + '</h2>' +
        '<div class="kpis kpis2" style="margin-bottom:8px"><div><b>' + pc(tv) + '</b><span>Partos de vacas</span></div><div><b>' + pc(tq) + '</b><span>Partos de vaquillonas</span></div></div>' +
        '<div class="mleg"><span><i style="background:#4A5560"></i>Vacas</span><span><i style="background:#1FB5A8"></i>Vaquillonas</span></div>' +
        '<svg class="mchart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Partos por mes del año ' + y + ', vacas y vaquillonas">' + sv + '</svg>' +
        '<p class="cap">Lo que parió cada mes de enero a diciembre de ' + y + ': vacas abajo y vaquillonas arriba, sin abortos. Promedio de los ' + nP + ' tambos, cada uno en % de su vaca masa promedio del año (cada tambo pesa igual): los mismos partos de la tabla de abajo.</p></section>';
    }
    // estructura del rodeo en ordeñe por tercios de lactancia, mes a mes (toda la población, sumando los tambos)
    function pobTercios(F, m0p) {
      var MS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'set', 'oct', 'nov', 'dic'], G = [], nT = 0;
      for (var i = 0; i < 12; i++) G.push({ n: 0, t1: 0, t2: 0, t3: 0, del: 0 });
      // el tambo promedio: los mismos tambos del indicador Días en leche promedio; cada mes, el promedio de las proporciones de cada tambo
      var iD = pobInd('delP'), SD = pobStats(F, iD), S1 = pobStats(F, pobInd('ter1')), S3 = pobStats(F, pobInd('ter3'));
      SD.L.forEach(function (z) { var f = z.f; nT++; f.est.forEach(function (e) { if (e.n < 20) return; var m = +e.k.slice(5, 7) - 1, g = G[m]; g.n++; g.yr = g.yr || {}; g.yr[e.k.slice(0, 4)] = (g.yr[e.k.slice(0, 4)] || 0) + 1; g.t1 += e.t1 / e.n; g.t2 += e.t2 / e.n; g.t3 += e.t3 / e.n; g.del += e.del / e.n; }); });
      if (!nT) return '';
      var m0 = m0p != null ? m0p : EJ_MES0 == null ? 1 : EJ_MES0, orden = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(function (k) { return (m0 + k) % 12; }), W = 680, H = 252, ml = 34, mr = 36, mt = 22, mb = 42, gw = (W - ml - mr) / 12, bw = gw * 0.62;
      var Y = function (p) { return H - mb - p / 100 * (H - mt - mb); }, dmax = 300, Yd = function (d) { return H - mb - d / dmax * (H - mt - mb); }, sv = '', pts = [];
      for (var g = 0; g <= 100; g += 25) sv += '<line class="lgrid" x1="' + ml + '" x2="' + (W - mr) + '" y1="' + Y(g).toFixed(1) + '" y2="' + Y(g).toFixed(1) + '"/><text class="mlbl" x="' + (ml - 5) + '" y="' + (Y(g) + 4).toFixed(1) + '" text-anchor="end">' + g + '%</text><text class="mlbl" x="' + (W - mr + 5) + '" y="' + (Y(g) + 4).toFixed(1) + '">' + Math.round(g / 100 * dmax) + '</text>';
      orden.forEach(function (m, i) {
        var e = G[m], x0 = ml + i * gw + (gw - bw) / 2; sv += '<text class="mlbl" x="' + (x0 + bw / 2).toFixed(1) + '" y="' + (H - mb + 15) + '" text-anchor="middle">' + MS[m] + '</text>';
        // el año de ese mes (el que tiene la mayoría de los tambos: los respaldos pueden ser de meses distintos)
        var yy = e.yr ? Object.keys(e.yr).sort(function (p, q) { return e.yr[q] - e.yr[p]; })[0] : null;
        if (yy) sv += '<text class="mlbl" font-size="9" opacity=".7" x="' + (x0 + bw / 2).toFixed(1) + '" y="' + (H - mb + 28) + '" text-anchor="middle">' + yy.slice(2) + '</text>';
        if (!e.n) return;
        var a = e.t1 / e.n * 100, b = e.t2 / e.n * 100, c = 100 - a - b;
        sv += '<rect x="' + x0.toFixed(1) + '" y="' + Y(a).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + (Y(0) - Y(a)).toFixed(1) + '" fill="#1D9E75"/>' +
          '<rect x="' + x0.toFixed(1) + '" y="' + Y(a + b).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + (Y(a) - Y(a + b)).toFixed(1) + '" fill="#5DCAA5"/>' +
          '<rect x="' + x0.toFixed(1) + '" y="' + Y(100).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + (Y(a + b) - Y(100)).toFixed(1) + '" fill="#C9E9DC"/>';
        pts.push([x0 + bw / 2, e.del / e.n]);
      });
      sv += '<polyline fill="none" stroke="#12274A" stroke-width="2.5" stroke-linejoin="round" points="' + pts.map(function (p) { return p[0].toFixed(1) + ',' + Yd(p[1]).toFixed(1); }).join(' ') + '"/>' +
        pts.map(function (p) { return '<circle cx="' + p[0].toFixed(1) + '" cy="' + Yd(p[1]).toFixed(1) + '" r="3" fill="#12274A"/><text class="mval" x="' + p[0].toFixed(1) + '" y="' + (Yd(p[1]) - 7).toFixed(1) + '" text-anchor="middle">' + Math.round(p[1]) + '</text>'; }).join('');
      return '<section class="card ppcur"><h2>Estructura del rodeo en ordeñe · tercios de lactancia</h2>' +
        '<div class="kpis" style="margin-bottom:8px"><div><b>' + pobNum(SD.prom, iD) + '</b><span>Días en leche promedio</span><small>del año</small></div><div><b>' + (S1.n ? Math.round(S1.prom) + '%' : '–') + '</b><span>En el primer tercio</span><small>0 a 100 días</small></div><div><b>' + (S3.n ? Math.round(S3.prom) + '%' : '–') + '</b><span>En el último tercio</span><small>más de 200 días</small></div></div>' +
        '<div class="mleg"><span><i style="background:#1D9E75"></i>0 a 100 días</span><span><i style="background:#5DCAA5"></i>101 a 200 días</span><span><i style="background:#C9E9DC"></i>más de 200 días</span><span><i style="background:#12274A;height:3px;margin-top:6px;border-radius:0"></i>días en leche promedio (escala derecha)</span></div>' +
        '<svg class="mchart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Vacas en ordeñe por tercio de lactancia y días en leche promedio, mes a mes">' + sv + '</svg>' +
        '<p class="cap">Vacas en ordeñe el día 15 de cada mes de los 12 meses del período; promedio de los ' + nT + ' tambos (cada uno pesa igual), según sus partos, secados y bajas (no hace falta control lechero). Sin secado anotado, la vaca se seca ' + A.SECADO + ' días antes del parto siguiente. Va de la mano con la curva de partos: después del pico de partos de otoño sube el primer tercio y bajan los días en leche.</p></section>';
    }
    // ===== Mensajes: ideas fuerza de la población para productores y técnicos (formato A: comparación de grupos con barras;
    // formato B: número grande). Son asociaciones en la población, no causas: se dice con cuántos tambos se calculó cada una.
    // control de calidad (1/12/2026): con el informe anual armado, los mensajes salen de ese año (los mismos números que el informe);
    // la preñez se compara con el % de preñez general y las preñadas a 150 días (nunca con tasas que mezclan estacionales y continuos)
    function pobMensajesHTML(F, lblP) {
      if (!document.getElementById('msjCss')) {
        var st = document.createElement('style'); st.id = 'msjCss';
        st.textContent = '.msj{padding:16px 18px}.msj .mf{padding-right:40px}.msj.b{padding-right:56px}.msj.b .mf{padding-right:0}.msj h2{font-size:12px;letter-spacing:.06em;text-transform:uppercase;margin:0 0 4px;color:var(--mc)}.msj .mf{font-size:18px;font-weight:800;line-height:1.35;margin:0 0 12px}.msj .mr{margin:0 0 9px;font-size:13px}.msj .mr div{display:flex;justify-content:space-between;gap:8px;margin-bottom:3px}.msj .mr span{color:var(--muted)}.msj .mb{height:13px;background:var(--bg);border-radius:7px;overflow:hidden}.msj .mb i{display:block;height:13px;border-radius:7px;background:var(--mc);-webkit-print-color-adjust:exact;print-color-adjust:exact}.msj .mb i.g{background:#B4B2A9}.msj .mki{margin:12px 0 4px;font-size:12.5px;font-weight:700}' +
          '.msj.b{display:grid;grid-template-columns:auto 1fr;gap:16px;align-items:center}.msj.b .mn{text-align:center;min-width:96px}.msj.b .mn b{display:block;font-size:44px;font-weight:800;line-height:1;color:var(--mc)}.msj.b .mn small{font-size:12px;color:var(--muted)}.msj.b .mf{font-size:17px;margin:0 0 4px}.msj.b .md{font-size:13px;color:var(--muted);margin:0}.msj .mp{grid-column:1/-1;font-size:11.5px;color:var(--muted);margin:10px 0 0}.msjg{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,420px),1fr));gap:12px}.msjg .card{margin:0}@media print{.msj{break-inside:avoid}}';
        document.head.appendChild(st);
      }
      var ind = function (k) { return POB_IND.filter(function (i) { return i.k === k; })[0]; };
      var TT = pobToro(), sinT = function (f) { return !TT[pobKey(f)] && !f.toroAuto; };
      var val = function (k, f) { var I = ind(k); var x = I ? I.val(f) : null; if (x == null || isNaN(x)) return null; if (I.sinToro && !sinT(f)) return null; if (!I.cero && Math.abs(x) < 0.05) return null; return x; };
      var avg = function (L, k) { var v = L.map(function (f) { return val(k, f); }).filter(function (x) { return x != null; }); return v.length >= 4 ? { m: v.reduce(function (a, b) { return a + b; }, 0) / v.length, n: v.length } : null; };
      var fm = function (x, k) { return pobFmt(x, ind(k)); }, nT = F.length, out = [], pie = function (t) { return '<p class="mp">' + t + (lblP ? ' · ' + lblP : '') + ' · ' + nT + ' tambos de la población · Dr. Mauro Torterolo</p>'; };
      var barras = function (k, g1, l1, g2, l2) {
        var a = avg(g1, k), b = avg(g2, k); if (!a || !b) return null;
        var mx = Math.max(a.m, b.m) || 1, I = ind(k);
        return { a: a, b: b, h: '<p class="mki">' + esc(I.t) + '</p><div class="mr"><div><span>' + l1 + ' · ' + a.n + ' tambos</span><b>' + fm(a.m, k) + '</b></div><div class="mb"><i style="width:' + (a.m / mx * 100).toFixed(1) + '%"></i></div></div><div class="mr"><div><span>' + l2 + ' · ' + b.n + ' tambos</span><b>' + fm(b.m, k) + '</b></div><div class="mb"><i class="g" style="width:' + (b.m / mx * 100).toFixed(1) + '%"></i></div></div>' };
      };
      var cardA = function (tag, col, frase, cuerpo, nota) { return '<section class="card msj" style="--mc:' + col + '"><h2>' + tag + '</h2><p class="mf">' + frase + '</p>' + cuerpo + pie(nota) + '</section>'; };
      var cardB = function (tag, col, num, sub, frase, det, nota) { return '<section class="card msj b" style="--mc:' + col + '"><div class="mn"><b>' + num + '</b><small>' + sub + '</small></div><div><h2>' + tag + '</h2><p class="mf">' + frase + '</p>' + (det ? '<p class="md">' + det + '</p>' : '') + '</div>' + pie(nota) + '</section>'; };
      var dif = function (a, b, d) { return nf(Math.abs(a - b), d || 0); };
      // 1) tactar seguido
      var t1 = F.filter(function (f) { return f.reg && f.reg.tInt != null && f.reg.tInt <= 35; }), t2 = F.filter(function (f) { return f.reg && f.reg.tInt != null && f.reg.tInt > 60; });
      var b1 = barras('pg', t1, 'Tactan cada 35 días o menos', t2, 'Tactan cada más de 60 días'), b1b = barras('p150', t1, 'Tactan cada 35 días o menos', t2, 'Tactan cada más de 60 días');
      if (b1) out.push(cardA('Tactar seguido', '#185FA5', 'Los tambos que tactan cada 35 días o menos tienen ' + (b1.a.m >= b1.b.m ? dif(b1.a.m, b1.b.m) + ' puntos más' : dif(b1.a.m, b1.b.m) + ' puntos menos') + ' de preñez general' + (b1b ? ' y ' + (b1b.a.m >= b1b.b.m ? dif(b1b.a.m, b1b.b.m) + ' puntos más' : dif(b1b.a.m, b1b.b.m) + ' puntos menos') + ' de vacas preñadas a los 150 días en leche' : '') + '.', b1.h + (b1b ? b1b.h : ''), 'Frecuencia de tacto: mediana de los días entre visitas de cada tambo' + (lblP ? '' : ', últimos 12 meses')));
      // 2) preñar temprano: 25% con mejor % de preñez general contra el 25% peor
      var S = pobStats(F, ind('pg'));
      if (S.n >= 12) {
        var q = Math.floor(S.n / 4), top = S.L.slice(0, q).map(function (z) { return z.f; }), bot = S.L.slice(-q).map(function (z) { return z.f; });
        var c = [['iep'], ['p12V'], ['delP'], ['lv12'], ['p150']].map(function (k) { return barras(k[0], top, '25% superior en preñez general', bot, '25% inferior en preñez general'); }).filter(Boolean);
        var ie = barras('iep', top, '', bot, '');
        if (c.length) out.push(cardA('Preñar temprano', '#185FA5', 'El 25% de los tambos que mejor preña tiene ' + (ie ? dif(ie.a.m, ie.b.m) + ' días menos de intervalo entre partos' : 'mejores resultados') + ' que el 25% que peor preña' + (function () { var pv2 = barras('p12V', top, '', bot, ''); return pv2 && pv2.a.m > pv2.b.m ? ', y ' + dif(pv2.a.m, pv2.b.m) + ' partos de vacas más cada 100 vacas en el año' : ''; })() + '.', c.map(function (x) { return x.h; }).join(''), 'Grupos de ' + q + ' tambos según el % de preñez general de la zafra'));
      }
      // 3) lo que se pierde en el camino
      // el tambo promedio, con los mismos tambos y las mismas cuentas que los indicadores de preñez al parto (anexo): suman 100
      var LPP = pobStats(F, ind('ppPar')).L.map(function (z) { return z.f; }), PT = { par: 0, ab: 0, perd: 0, bj: 0, sin: 0 }, nPP = 0, lbl = '';
      LPP.forEach(function (f) { var n = f.pp.n; nPP += n; lbl = f.pp.lbl; PT.par += f.pp.par / n * 100; PT.ab += f.pp.ab / n * 100; PT.perd += f.pp.perd / n * 100; PT.bj += (f.pp.ven + f.pp.mue) / n * 100; PT.sin += f.pp.sin / n * 100; });
      if (LPP.length >= 4 && nPP >= 100) { var c100 = function (x) { return nf(x / LPP.length, 0); };
        out.push(cardB('Lo que se pierde en el camino', '#993C1D', nf(100 - PT.par / LPP.length, 0), 'de cada 100', 'preñeces confirmadas por tacto no llegan a parir', c100(PT.ab) + ' abortos · ' + c100(PT.perd) + ' vacías después del tacto · ' + c100(PT.bj) + ' vendidas o muertas preñadas · ' + c100(PT.sin) + ' sin registro del parto', 'Preñeces con parto esperado en el ' + lbl.toLowerCase() + ', promedio de ' + LPP.length + ' tambos')); }
      // 4) recría
      var r1 = F.filter(function (f) { var x = val('e1p', f); return x != null && x <= 24.5; }), r2 = F.filter(function (f) { var x = val('e1p', f); return x != null && x > 30; });
      var be = barras('e1p', r1, 'Primer parto a los 24 meses o menos', r2, 'Primer parto con más de 30 meses');
      if (be) out.push(cardA('La recría cuesta tiempo', '#534AB7', 'En ' + be.b.n + ' tambos las vaquillonas paren con más de 30 meses: ' + dif(be.b.m, be.a.m, 1) + ' meses más de recría por vaquillona que en los que paren a los 24 meses, y ' + nf((be.b.m / be.a.m - 1) * 100, 0) + '% más vaquillonas en el campo para reponer lo mismo.', be.h, 'Vaquillonas que parieron en los últimos 2 años'));
      // 5) reposición
      var rep2 = F.filter(function (f) { return val('repo', f) != null && val('p12Q', f) != null; }), ach = rep2.filter(function (f) { return val('p12Q', f) < val('repo', f); });
      if (rep2.length >= 10) out.push(cardB('¿Alcanza la reposición?', '#993C1D', nf(ach.length / rep2.length * 100, 0) + '%', 'de los tambos', 'tuvieron menos vaquillonas paridas que vacas que salieron en el año', 'Promedio: salieron ' + fm(avg(rep2, 'repo').m, 'repo') + ' de la vaca masa y entraron ' + fm(avg(rep2, 'p12Q').m, 'p12Q') + ' como vaquillonas paridas.', (lblP ? '' : 'Últimos 12 meses, ') + rep2.length + ' tambos con dato'));
      // 6) salidas tempranas
      var sa = avg(F, 'salT'); if (sa) out.push(cardB('Salen al principio de la lactancia', '#993C1D', nf(sa.m, 1), 'de cada 100', 'vacas que paren se van del tambo antes de los 60 días', 'Referencia: hasta 5 está bien; más de 8 es un problema del período de transición.', 'Partos de 12 meses con 60 días de seguimiento, ' + sa.n + ' tambos'));
      // 7) registrar
      var c1 = F.filter(function (f) { return f.reg && f.reg.meses >= 10; }), c2 = F.filter(function (f) { return f.reg && f.reg.meses <= 3; });
      var bc = barras('p150', c1, 'Control lechero 10 meses o más', c2, 'Control lechero 3 meses o menos'), bc2 = barras('pg', c1, 'Control lechero 10 meses o más', c2, 'Control lechero 3 meses o menos');
      if (bc || bc2) out.push(cardA('Lo que se registra se puede mejorar', '#0F6E56', 'Los tambos que hacen control lechero todos los meses' + (bc2 ? ' tienen ' + (bc2.a.m >= bc2.b.m ? dif(bc2.a.m, bc2.b.m) + ' puntos más' : dif(bc2.a.m, bc2.b.m) + ' puntos menos') + ' de preñez general' : '') + (bc ? (bc2 ? ' y' : ' tienen') + ' ' + (bc.a.m >= bc.b.m ? dif(bc.a.m, bc.b.m) + ' puntos más' : dif(bc.a.m, bc.b.m) + ' puntos menos') + ' de vacas preñadas a los 150 días en leche' : '') + ' que los que casi no controlan.', (bc2 ? bc2.h : '') + (bc ? bc.h : ''), (lblP ? 'Meses con control en el año' : 'Meses con control en los últimos 12')));
      var sinReg = [['sin control lechero todos los meses', function (f) { return !(f.reg && f.reg.meses >= 10); }], ['sin la causa de las bajas anotada', function (f) { return !(f.cz && f.cz.n >= 5 && f.cz.con >= f.cz.n * 0.5); }], ['sin mastitis anotada', function (f) { return !(f.reg && f.reg.mast >= 5); }], ['sin las terneras registradas al nacer', function (f) { return !(f.baj && f.baj.nacH >= 10 && f.baj.nac >= f.baj.nacH * 0.5); }]];
      out.push(cardB('Lo que no se registra', '#0F6E56', nf(F.filter(function (f) { return sinReg.filter(function (q2) { return q2[1](f); }).length >= 2; }).length / nT * 100, 0) + '%', 'de los tambos', 'no registran dos o más de estas cosas', sinReg.map(function (q2) { return nf(F.filter(q2[1]).length / nT * 100, 0) + '% ' + q2[0]; }).join(' · '), (lblP ? 'Lo que está en el respaldo de cada tambo, en el año' : 'Lo que está en el respaldo de cada tambo, últimos 12 meses')));
      return '<section class="card rkhead"><h2>Mensajes de la población</h2><p class="cap">Ideas fuerza que salen de los datos de los tambos cargados, para productores y técnicos. ' + (lblP ? 'Salen del informe anual (' + esc(lblP) + '), con los mismos números.' : '<b>Armá el Informe anual</b> para que salgan del año cerrado, con los mismos números del informe; mientras tanto, son los últimos 12 meses a la fecha de cada respaldo.') + ' Las comparaciones entre grupos de tambos muestran una asociación, no prueban la causa. Cada mensaje se comparte como imagen con la flecha de arriba a la derecha.</p></section><div class="msjg">' + out.join('') + '</div><p class="ifirma">Dr. Mauro Torterolo</p>';
    }
    // secciones del panel (opción B elegida): un renglón por sección, cada una con su color (claro / oscuro)
    // estilos de Población (panel, secciones, ranking)
    function pobCss() {
      if (document.getElementById('ppCss')) return;
      var st = document.createElement('style'); st.id = 'ppCss';
      st.textContent = ('.pptb td.neu{color:var(--muted)}.ppg{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:10px;margin:0 0 6px}.ppk{background:var(--surface);border:1px solid var(--line);border-top:4px solid var(--sc,var(--line));border-radius:0 0 14px 14px;padding:10px 12px;text-align:left;cursor:pointer;font:inherit;color:inherit}.ppk:hover{border-color:var(--muted)}.ppk.on{border-color:var(--sc);box-shadow:0 0 0 1px var(--sc)}.ppq{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px;margin:8px 0 2px;text-align:center}.ppq span{background:var(--bg,rgba(0,0,0,.04));border-radius:7px;padding:4px 1px;font-size:10px;color:var(--muted);line-height:1.2}.ppq b{display:block;font-size:15px;font-weight:800;color:var(--ink)}.ppdist{margin:8px 0 12px}.pptb{border-top:4px solid var(--sc);border-radius:0 0 14px 14px;padding:8px 10px}.pptb table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:13.5px}.pptb th{font-size:11.5px;color:var(--muted);font-weight:600;text-align:right;padding:4px 3px;border-bottom:1.5px solid var(--line)}.pptb th:first-child{text-align:left}.pptb td{padding:7px 3px;border-bottom:1px solid var(--line);text-align:right;font-variant-numeric:tabular-nums}.pptb td:first-child{text-align:left}.pptb td.m{font-weight:800;font-size:14.5px}.pptb td small{display:block;font-size:11px;color:var(--muted)}.pptr{cursor:pointer}.pptr:hover td,.pptr.on td{background:rgba(127,127,127,.08)}@media print{.pptb{break-inside:avoid}.pptb .cap{display:none}}.ppdist .ppq{max-width:420px}.ppdh{display:flex;justify-content:space-between;align-items:center;gap:8px}.ppdh h3{margin:0;font-size:15px}.ppdist .mchart{max-width:720px;display:block;margin:6px auto 0}@media print{.ppdist rect{-webkit-print-color-adjust:exact;print-color-adjust:exact}}' +
          '.ppk span{display:block;font-size:12.5px;color:var(--muted);font-weight:600;line-height:1.25;min-height:2.5em}.ppk b{display:block;font-size:26px;font-weight:800;margin:2px 0 6px;line-height:1.1}.ppk small{display:block;font-size:11.5px;color:var(--muted);margin-top:5px}.ppk small.ppper{margin-top:2px;font-size:11px;font-style:italic}' +
          '.ppb{position:relative;height:10px}.ppb i{position:absolute;top:4px;left:0;right:0;height:2px;background:var(--line)}.ppb em{position:absolute;top:0;height:10px;border-radius:5px;background:var(--sc,#9FB0CC);opacity:.5}.ppb u{position:absolute;top:-2px;width:2.5px;height:14px;background:#12274A;border-radius:1px}' +
          '.ppk b em{font-style:normal;font-size:15px;font-weight:700;margin-left:3px;color:var(--muted)}.ppch .kpis small{display:block;font-size:11.5px;color:var(--muted);margin-top:3px;font-weight:500;line-height:1.3}.ppch .ppz{grid-column:1/-1}.ppz .ppzw{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,2fr);gap:16px;align-items:center}@media (max-width:760px){.ppz .ppzw{grid-template-columns:1fr}}' +
          '.ppsec{display:flex;align-items:center;gap:8px;margin:16px 0 8px;font-size:15px;font-weight:800;color:var(--st)}.ppsec i{width:12px;height:12px;border-radius:3px;background:var(--sc)}@media (prefers-color-scheme:dark){.ppsec{color:var(--sd)}}' +
          '.ppsum{display:flex;justify-content:space-between;align-items:center;gap:12px;background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:10px 14px;margin:0 0 4px}.ppsum span{display:block;font-size:12.5px;color:var(--muted);font-weight:600}.ppsum b{font-size:26px;font-weight:800}.ppsum small{font-size:12px;color:var(--muted);text-align:right;line-height:1.4}' +
          '@media (prefers-color-scheme:dark){.ppb u{background:#ECEFF1}}.ppch{margin-top:16px}.ppcur{margin:6px 0 4px}.ppcur .kpis small{display:block;font-size:11.5px;color:var(--muted);margin-top:3px;font-weight:500}.ppcur .mchart{max-width:900px;display:block;margin:0 auto}.ppz .mchart{max-width:560px;display:block;margin:0 auto}.ppch{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,380px),1fr));gap:12px}.ppch .card{margin:0}' +
          '.ppl{fill:none;stroke-width:2.5;stroke-linejoin:round;stroke-linecap:round}.ppl.c{stroke:#C9A227;stroke-width:3}.ppl.m{stroke:#C9A227;stroke-dasharray:5 4;stroke-width:2}.ppl.a{stroke:#12274A;opacity:.7}.ppbar{fill:#9FB0CC}.ppbar.q{fill:#C9A227}.ppd.e{fill:#2457A6}.ppd.t{fill:#C9A227}.ppax{stroke:var(--muted);stroke-width:1}.ppref{stroke:var(--muted);stroke-dasharray:3 3;stroke-width:1}' +
          '@media (prefers-color-scheme:dark){.ppl.a{stroke:#7FA8EE}.ppd.e{fill:#7FA8EE}}@media print{.ppk,.ppch .card{break-inside:avoid}.ppb em,.ppb u,.ppbar,.ppd{-webkit-print-color-adjust:exact;print-color-adjust:exact}}') +
        '.ppsec{flex-wrap:wrap}.ppsec small{flex-basis:100%;font-size:12px;font-weight:500;color:var(--muted);margin:-4px 0 0 20px}' +
        '.ppblk{display:flex;align-items:baseline;gap:10px;margin:22px 0 4px;font-size:19px;font-weight:800}.ppblk span{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:50%;background:var(--ink);color:var(--surface);font-size:14px;flex:none;-webkit-print-color-adjust:exact;print-color-adjust:exact}.ppblk small{display:block;font-size:12.5px;font-weight:500;color:var(--muted)}' +
        '.rksep{display:flex;align-items:center;gap:8px;margin:5px 0;font-size:11.5px;font-weight:700;color:var(--muted)}.rksep i{flex:1;border-top:1.5px solid currentColor;opacity:.75}.rksep.pr{color:var(--ink)}.rksep.pr i{border-top-style:dashed;opacity:.55}.rksep.ok{color:#16794A}.rksep.mal{color:#B3261E}' +
        '.rkb i.ok{background:#1D9E75}.rkb i.mal{background:#E24B4A}.rkno{margin-top:8px}.rkno summary{font-size:12.5px;color:var(--muted);cursor:pointer;padding:4px 0}.rkno .rkr{opacity:.6}' +
        '@media (prefers-color-scheme:dark){.rksep.ok{color:#8FD9AE}.rksep.mal{color:#F2A49C}}' +
        '@media print{.rksep,.rkb i.ok,.rkb i.mal{-webkit-print-color-adjust:exact;print-color-adjust:exact}body.soloA .pobB,body.soloA .pobC,body.soloA .ppsum{display:none!important}}';
      document.head.appendChild(st);
    }
    // cuadro del panel: promedio grande; franja del 25% al 75% dentro del rango (mín–máx), raya en la mediana
    // cuadro del panel (1/12/2026, cuadro 1): promedio grande y en fila 25% · mediana · 75% · promedio; al tocarlo, la distribución
    function pobTile(k, s, F) {
      var ind = pobInd(k); if (!ind || !F) return '';
      var S = pobStats(F, ind); if (!S.n) return '';
      var on = state.pobDist && state.pobDist.k === k && state.pobDist.g === s.t;
      var q = function (v, t) { return '<span><b>' + pobNum(v, ind) + '</b>' + t + '</span>'; };
      return '<button class="ppk' + (on ? ' on' : '') + '" style="--sc:' + s.c[0] + '" data-a="pobdist" data-dk="' + esc(k) + '" data-g="' + esc(s.t) + '"><span>' + esc(pobNomS(ind, s)) + '</span><b>' + pobFmt(S.prom, ind).replace(/ (días|meses|años|L|puntos)$/, '<em>$1</em>') + '</b>' +
        '<small>Promedio · ' + S.n + ' tambos</small><div class="ppq">' + q(ind.alto === false ? S.p25 : S.p75, '25% sup.') + q(S.prom, 'prom.') + q(S.med, 'med.') + q(ind.alto === false ? S.p75 : S.p25, '25% inf.') + '</div>' +
        (s.bl === 'A' && !ind.perPropio ? '' : '<small class="ppper">' + esc(pobPer(ind, F)) + '</small>') + '</button>';
    }
    // distribución de los tambos en un indicador (distribución A): barras por tramo, en fuerte el 50% del medio
    function pobDistHTML(k, s, F) {
      var ind = pobInd(k), S = pobStats(F, ind); if (!S.n) return '';
      var v = S.L.map(function (z) { return z.x; });
      var a = S.min, b = S.max, span = b - a || 1, raw = span / 10, p10 = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10)), st = [1, 2, 2.5, 5, 10].map(function (m) { return m * p10; }).filter(function (m) { return m >= raw; })[0] || raw;
      var a0 = Math.floor(a / st) * st, nb = Math.max(1, Math.ceil((b - a0) / st + 1e-9)), C = []; for (var i = 0; i < nb; i++) C.push(0);
      v.forEach(function (x) { var i = Math.min(nb - 1, Math.floor((x - a0) / st)); C[i]++; });
      var mx = Math.max.apply(null, C), W = 640, H = 200, ml = 8, mb = 34, bw = (W - ml * 2) / nb, sv = '';
      C.forEach(function (c, i) {
        var lo = a0 + i * st, hi = lo + st, mid = (lo + hi) / 2, h = mx ? c / mx * (H - mb - 22) : 0, x = ml + i * bw, y = H - mb - h, fuerte = hi > S.p25 && lo < S.p75;
        sv += '<rect x="' + (x + 2).toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + (bw - 4).toFixed(1) + '" height="' + h.toFixed(1) + '" rx="2" fill="' + (fuerte ? s.c[1] : s.c[2]) + '"/>';
        if (c) sv += '<text class="mlbl" x="' + (x + bw / 2).toFixed(1) + '" y="' + (y - 5).toFixed(1) + '" text-anchor="middle" font-weight="700">' + c + '</text>';
        sv += '<text class="mlbl" font-size="10" x="' + (x + bw / 2).toFixed(1) + '" y="' + (H - mb + 14) + '" text-anchor="middle">' + pobNum(lo, ind) + '–' + pobNum(hi, ind) + '</text>';
      });
      var mk = function (val, t, y) { var x = ml + (val - a0) / st * bw; return '<line x1="' + x.toFixed(1) + '" x2="' + x.toFixed(1) + '" y1="14" y2="' + (H - mb) + '" stroke="currentColor" stroke-width="1.5" stroke-dasharray="' + (t === 'mediana' ? '0' : '4 3') + '" opacity=".7"/><text class="mlbl" font-size="10" x="' + x.toFixed(1) + '" y="' + (t === 'mediana' ? H - mb + 28 : 10) + '" text-anchor="middle">' + t + '</text>'; };
      sv += mk(S.med, 'mediana') + mk(S.prom, 'promedio');
      return '<section class="card ppdist"><div class="ppdh"><h3>' + esc(pobTit(ind)) + ' · cómo se reparten los ' + S.n + ' tambos</h3><button class="btn" data-a="pobdist" data-dk="' + esc(k) + '" data-g="' + esc(s.t) + '">Cerrar</button></div>' +
        '<div class="ppq">' + ['25%:' + pobNum(S.p25, ind), 'mediana:' + pobNum(S.med, ind), '75%:' + pobNum(S.p75, ind), 'promedio:' + pobNum(S.prom, ind)].map(function (z) { var p = z.split(':'); return '<span><b>' + p[1] + '</b>' + p[0] + '</span>'; }).join('') + '</div>' +
        '<svg class="mchart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Distribución de los tambos">' + sv + '</svg>' +
        '<p class="cap">Cada barra: cuántos tambos caen en ese tramo' + (ind.u ? ' (' + ind.u + ')' : '') + '. En color fuerte, los tramos del 50% del medio (entre el 25% y el 75%). Rango ' + pobNum(a, ind) + ' a ' + pobNum(b, ind) + '.' + (S.fuera && S.fuera.length ? ' Sin los tambos con toro.' : '') + '</p>' +
        '<button class="btn" data-a="pobir" data-g="' + esc(s.t) + '">Ver el ranking</button></section>';
    }
    // informe anual en tablas (1/12/2026): un indicador por fila, 25% · mediana · 75% · promedio · tambos; al tocar la fila, la distribución
    function pobTabla(s, F) {
      var filas = s.k.map(function (k) {
        var ind = pobInd(k); if (!ind) return '';
        var S = pobStats(F, ind); if (S.n < 4) return '';
        var on = state.pobDist && state.pobDist.k === k && state.pobDist.g === s.t, u = ind.u && ind.u !== '%' ? ind.u : '';
        var per = s.bl === 'A' && !ind.perPropio ? '' : pobPer(ind, F);
        // columnas (1/12/2026, siempre en este orden): 25% superior · promedio · mediana · 25% inferior. Superior = el cuarto de tambos
        // con mejor resultado (en los que es mejor menos, como los intervalos, el de menos días); los que no son ni mejores ni peores:
        // superior = el valor alto, en gris
        var neuI = ind.alto == null || ind.neutro, sup = ind.alto === false ? S.p25 : S.p75, inf = ind.alto === false ? S.p75 : S.p25, neu = neuI ? ' class="neu" title="Sin mejor ni peor: superior = el valor alto"' : '';
        return '<tr class="pptr' + (on ? ' on' : '') + '" data-a="pobdist" data-dk="' + esc(k) + '" data-g="' + esc(s.t) + '"><td>' + esc(pobNomS(ind, s)) + (u || per ? '<small>' + esc([u, per].filter(Boolean).join(' · ')) + '</small>' : '') + '</td><td' + neu + '>' + pobNum(sup, ind) + '</td><td>' + pobNum(S.prom, ind) + '</td><td class="m">' + pobNum(S.med, ind) + '</td><td' + neu + '>' + pobNum(inf, ind) + '</td><td>' + S.n + '</td></tr>';
      }).join('');
      if (!filas) return '';
      var d = state.pobDist && state.pobDist.g === s.t && s.k.indexOf(state.pobDist.k) >= 0 ? pobDistHTML(state.pobDist.k, s, F) : '';
      return '<section class="card pptb" style="--sc:' + s.c[0] + '"><table><colgroup><col style="width:40%"><col style="width:12%"><col style="width:14%"><col style="width:12%"><col style="width:12%"><col style="width:10%"></colgroup>' +
        '<thead><tr><th></th><th>25% superior</th><th>Promedio</th><th>Mediana</th><th>25% inferior</th><th>Tambos</th></tr></thead><tbody>' + filas + '</tbody></table><p class="cap" style="margin:6px 0 0">25% superior: el valor a partir del cual está el cuarto de tambos con mejor resultado; 25% inferior: el del cuarto con peor resultado (en los días, mejor es menos). En gris, los que no son ni mejores ni peores: superior es el valor alto. Tocá una fila para ver cómo se reparten los tambos.</p></section>' + d;
    }
    function pobTiles(s, F) { var h = s.p.map(function (k) { return pobTile(k, s, F); }).join(''); if (!h) return ''; var d = state.pobDist && state.pobDist.g === s.t && s.p.indexOf(state.pobDist.k) >= 0 ? pobDistHTML(state.pobDist.k, s, F) : ''; return '<div class="ppg">' + h + '</div>' + d; }
    function pobBlk(n, t, sub) { return '<h2 class="ppblk"><span>' + n + '</span><div>' + esc(t) + '<small>' + sub + '</small></div></h2>'; }
    // ===== Panel de la población: 1) el último ejercicio cerrado, 2) la temporada en curso, 3) lo que viene =====
    // parte: 'anual' (lo que pasó: el informe anual) o 'mon' (monitoreo: la temporada en curso y lo que viene)
    function pobPanelHTML(S, parte) {
      pobCss(); tvCss();
      var FL = S.L, ids = {}, vac = 0, nTodo = 0, nEst = 0; FL.forEach(function (f) { ids[f.id] = 1; vac += f.vacas || 0; if (f.sTodo === true) nTodo++; else if (f.sTodo === false) nEst++; });
      var SECS = pobSecciones(pobTipoEj()), sec = function (t) { return SECS.filter(function (s) { return s.t === t; })[0]; };
      var sum = '<div class="ppsum"><div><span>Tambos · vacas en ordeñe y secas</span><b>' + Object.keys(ids).length + ' · ' + nf(vac) + '</b></div><small>' + nEst + ' con servicio estacional<br>' + nTodo + ' con servicio todo el año</small></div>';
      var hA = '<div class="pobA">' + pobBloqueA(S, SECS) + '</div>';
      // 2) la temporada en curso
      var F = FL, sB = sec('Temporada en curso');
      // zafra en curso: promedio de los tambos de servicio estacional, semana a semana desde el inicio de servicios
      var Z = F.filter(function (f) { return !f.sTodo && f.zw && f.zw.cur.length; }), zh = '';
      if (Z.length >= 3) {
        var mw = 0; Z.forEach(function (f) { if (f.zw.cur.length > mw) mw = f.zw.cur.length; });
        var serie = function (get, len) { var out = []; for (var w = 0; w < len; w++) { var v = [], tot = 0; Z.forEach(function (f) { var x = get(f, w); if (x !== undefined) tot++; if (x != null) v.push(x); }); out.push(v.length >= Math.max(3, tot * 0.5) && v.length >= Z.length * 0.5 ? v.reduce(function (s2, x) { return s2 + x; }, 0) / v.length : null); } return out; };
        var cV = serie(function (f, w) { var c = f.zw.cur[w]; return c === undefined ? undefined : c ? c[0] : null; }, mw);
        var cM = serie(function (f, w) { var c = f.zw.cur[w]; return c === undefined ? undefined : c ? c[1] : null; }, mw);
        var pl = 0; Z.forEach(function (f) { if (f.zw.prev && f.zw.prev.length > pl) pl = f.zw.prev.length; });
        var pV = serie(function (f, w) { return f.zw.prev ? (w < f.zw.prev.length ? f.zw.prev[w] : undefined) : undefined; }, pl);
        var sem = Math.max(mw, pl, 1), W = 340, H = 200, ml = 30, mr = 10, mt = 10, mb = 30;
        var X = function (w) { return ml + w * (W - ml - mr) / sem; }, Y = function (v) { return H - mb - v / 100 * (H - mt - mb); }, sv = '';
        for (var g = 0; g <= 100; g += 20) sv += '<line class="lgrid" x1="' + ml + '" x2="' + (W - mr) + '" y1="' + Y(g).toFixed(1) + '" y2="' + Y(g).toFixed(1) + '"/><text class="mlbl" x="' + (ml - 5) + '" y="' + (Y(g) + 4).toFixed(1) + '" text-anchor="end">' + g + '</text>';
        for (var t = 0; t <= sem; t += 6) sv += '<text class="mlbl" x="' + X(t).toFixed(1) + '" y="' + (H - mb + 15) + '" text-anchor="middle">' + t + '</text>';
        sv += '<text class="myear" x="' + (W - mr) + '" y="' + (H - 2) + '" text-anchor="end">semanas desde el inicio de servicios</text>';
        var lin = function (arr, cls) { var q = []; arr.forEach(function (v, w) { if (v != null) q.push(X(w).toFixed(1) + ',' + Y(v).toFixed(1)); }); return q.length > 1 ? '<polyline class="ppl ' + cls + '" points="' + q.join(' ') + '"/>' : ''; };
        sv += lin(pV, 'a') + lin(cM, 'm') + lin(cV, 'c');
        var ult = -1; cV.forEach(function (v, w) { if (v != null) ult = w; });
        var hoy = ult >= 0 ? cV[ult] : null, hoyM = ult >= 0 ? cM[ult] : null, ant = ult >= 0 && pV[ult] != null ? pV[ult] : null;
        var lblC = Z[0].zw.lbl, lblP = (Z.filter(function (f) { return f.zw.plbl; })[0] || { zw: {} }).zw.plbl;
        zh = '<section class="card ppz"><h2>Zafra en curso · la población</h2><div class="ppzw"><div class="kpis" style="grid-template-columns:1fr"><div class="tp"><b>' + (hoy != null ? Math.round(hoy) + '%' : '–') + '</b><span>Preñez confirmada</span><small>semana ' + ult + '</small></div><div><b>' + (hoyM != null ? Math.round(hoyM) + '%' : '–') + '</b><span>Hasta dónde llegaría</span><small>con las servidas sin tacto</small></div><div><b>' + (ant != null ? Math.round(ant) + '%' : '–') + '</b><span>Zafra anterior</span><small>en la misma semana</small></div></div>' +
          '<div><div class="mleg"><span><i style="background:#C9A227"></i>' + esc(lblC) + ' confirmada</span><span><i style="background:transparent;border-top:2px dashed #C9A227;border-radius:0;height:0;margin-top:5px"></i>con servidas sin tacto</span>' + (lblP ? '<span><i style="background:#12274A;opacity:.7"></i>' + esc(lblP) + '</span>' : '') + '</div>' +
          '<svg class="mchart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="Preñez acumulada de la zafra, promedio de la población">' + sv + '</svg></div></div>' +
          '<p class="cap">Promedio de ' + Z.length + ' tambos de servicio estacional, cada uno contado desde su propio inicio de servicios (la misma cuenta que Preñez de la zafra de cada tambo). Una semana se dibuja cuando la tiene al menos la mitad de los tambos.</p></section>';
      }
      // tasa de servicio contra concepción: un punto por tambo (los mismos tambos y promedios que los cuadros de servicio y concepción)
      var iS = pobInd('serv'), iC = pobInd('conc'), SS = pobStats(F, iS), SC = pobStats(F, iC), dh = '', enS = {}, enC = {};
      SS.L.forEach(function (z) { enS[pobKey(z.f)] = 1; }); SC.L.forEach(function (z) { enC[pobKey(z.f)] = 1; });
      var P = F.filter(function (f) { return enS[pobKey(f)] && enC[pobKey(f)]; }).map(function (f) { return { x: iS.val(f), y: iC.val(f), t: f.sTodo }; });
      if (P.length >= 3) {
        var W3 = 340, H3 = 230, l3 = 34, r3 = 10, t3 = 10, b3 = 34, x0s = 0, x1s = 100, y0s = 0, y1s = 80;
        P.forEach(function (q) { if (q.y > y1s) y1s = Math.min(100, Math.ceil(q.y / 10) * 10); });
        var XX = function (v) { return l3 + (v - x0s) / (x1s - x0s) * (W3 - l3 - r3); }, YY = function (v) { return H3 - b3 - (v - y0s) / (y1s - y0s) * (H3 - t3 - b3); }, sd = '';
        for (var gx = 0; gx <= 100; gx += 20) sd += '<text class="mlbl" x="' + XX(gx).toFixed(1) + '" y="' + (H3 - b3 + 14) + '" text-anchor="middle">' + gx + '</text>';
        for (var gy = 0; gy <= y1s; gy += 20) sd += '<line class="lgrid" x1="' + l3 + '" x2="' + (W3 - r3) + '" y1="' + YY(gy).toFixed(1) + '" y2="' + YY(gy).toFixed(1) + '"/><text class="mlbl" x="' + (l3 - 5) + '" y="' + (YY(gy) + 4).toFixed(1) + '" text-anchor="end">' + gy + '</text>';
        var mxs = SS.prom, mys = SC.prom;
        sd += '<line class="ppref" x1="' + XX(mxs).toFixed(1) + '" x2="' + XX(mxs).toFixed(1) + '" y1="' + t3 + '" y2="' + (H3 - b3) + '"/><line class="ppref" x1="' + l3 + '" x2="' + (W3 - r3) + '" y1="' + YY(mys).toFixed(1) + '" y2="' + YY(mys).toFixed(1) + '"/>';
        P.forEach(function (q) { sd += '<circle class="ppd ' + (q.t ? 't' : 'e') + '" cx="' + XX(q.x).toFixed(1) + '" cy="' + YY(q.y).toFixed(1) + '" r="4" opacity=".85"/>'; });
        sd += '<text class="myear" x="' + (W3 - r3) + '" y="' + (H3 - 4) + '" text-anchor="end">tasa de servicio (%)</text><text class="myear" x="' + (l3 + 2) + '" y="' + (t3 + 8) + '">concepción (%)</text>';
        dh = '<section class="card"><h2>Servicio contra concepción</h2><div class="mleg"><span><i style="background:#2457A6"></i>Servicio estacional</span><span><i style="background:#C9A227"></i>Todo el año</span></div><svg class="mchart" viewBox="0 0 ' + W3 + ' ' + H3 + '" role="img" aria-label="Tasa de servicio contra concepción, un punto por tambo">' + sd + '</svg>' +
          '<p class="cap">Un punto por tambo; las líneas punteadas son los promedios (servicio ' + Math.round(mxs) + '%, concepción ' + Math.round(mys) + '%). Abajo a la izquierda: problema de detección de celo y de concepción; arriba a la izquierda: se detecta poco; abajo a la derecha: concibe poco. Sin los tambos con toro en el rodeo.</p></section>';
      }
      var hB = '<div class="pobB">' + pobBlk(2, 'La temporada en curso', 'Hoy, a la fecha de cada respaldo') + pobTabla(sB, FL) + (zh || dh ? '<div class="ppch">' + zh + dh + '</div>' : '') + '</div>';
      // 3) lo que viene
      var sC = sec('Lo que viene');
      var hC = '<div class="pobC">' + pobBlk(3, 'Lo que viene', 'Partos confirmados por tacto, a la fecha de cada respaldo') + pobTabla(sC, FL) + pobCurvaPartos(FL) + '</div>';
      return (parte === 'mon' ? '<section class="card rkhead"><h2>Monitoreo de la población</h2><p class="cap">Lo que está pasando: la zafra en curso (tasas de servicio, concepción y preñez cada 21 días, preñez acumulada contra la zafra anterior) y lo que viene (partos confirmados por tacto), a la fecha de cada respaldo. Cada fila: el 25% superior, el promedio, la mediana y el 25% inferior de los tambos (cada uno pesa igual). Tocá una fila para ver cómo se reparten los tambos.</p></section>'
        : '<section class="card rkhead"><h2>Informe anual de la población</h2><p class="cap">Lo que pasó en un año ya cerrado, de enero a diciembre: los partos, las bajas, la leche y el rodeo, y la reproducción de la zafra de ese año. Cada fila: el 25% superior, el promedio, la mediana y el 25% inferior de los tambos (cada uno pesa igual). Tocá una fila para ver cómo se reparten los tambos.</p></section>') + sum + (parte === 'mon' ? hB.replace(pobBlk(2, 'La temporada en curso', 'Hoy, a la fecha de cada respaldo'), pobBlk(1, 'La zafra en curso', 'Hoy, a la fecha de cada respaldo')).replace(pobBlk(3, 'Lo que viene', 'Partos confirmados por tacto, a la fecha de cada respaldo'), '') + hC.replace(pobBlk(3, 'Lo que viene', 'Partos confirmados por tacto, a la fecha de cada respaldo'), pobBlk(2, 'Lo que viene', 'Partos confirmados por tacto, a la fecha de cada respaldo')) : hA) + '<p class="ifirma">Dr. Mauro Torterolo</p>';
    }
    /* ===== Informe de ejercicio (modo veterinario): la población cortada en un ejercicio cerrado =====
       Julio–junio o año calendario: dos informes por año. Entra cada tambo cuyo respaldo es de 90 días o más después del cierre
       (así los servicios del final ya están tactados). Cada tambo se calcula con las mismas cuentas de Población, como si el
       respaldo fuera del día del cierre, y los ciclos se cierran con los tactos hasta 90 días después.
       Móvil: el informe se vuelve a armar solo cuando cambian los tambos guardados (si se suman 100 tambos, sale con todos).
       Foto: "Cerrar informe" lo congela tal como está, con su fecha; las fotos no cambian y viajan en la copia de la base.
       Todo se guarda en el almacenamiento grande del equipo (IndexedDB), no en el chico (localStorage). */
    var POBE = null;
    // versión de las cuentas del informe: subirla cuando cambia un cálculo, así los informes móviles guardados se rearman solos
    var EJ_VER = 7; // 7: vaca masa sin las vaquillonas antes de su primer parto
    // 6: // 6: servidas y preñez general de las mismas vacas que la cascada
    // 5: la cascada cuenta las servidas // 4: en parición continua, servidas, preñez general e intervalos de enero a diciembre
    var EJ_MARGEN = 90, EJ_MES0 = null, EJ_SIN21 = false, EJ_FUERA21 = ['serv', 'serv3', 'pren', 'prenA', 'prenP'];
    var EJC = {}; // informes guardados: 'pobej:jj:2025' (el móvil, el último armado) y 'pobfoto:jj:2025:<hora>' (las fotos)
    // informe anual (1/12/2026, corregido): cuenta solo lo que pasó en el año calendario Y. La dinámica (partos, bajas, leche, rodeo)
    // de enero a diciembre de Y y la reproducción de la zafra Y (estacionales: primer servicio desde el 1 de mayo de Y al 1 de
    // febrero; parición continua: servicios de enero a diciembre de Y). Solo años cerrados: el año aparece cuando su zafra ya
    // está tactada (desde el 15 de marzo siguiente) y entran los tambos con respaldo de esa fecha en adelante. No hay año en curso:
    // la zafra en curso se sigue en Monitoreo.
    function ejPeriodo(tipo, y) {
      if (tipo === 'an') return { tipo: 'an', y: y, y0: y, d0: y + '-01-01', dh: y + '-01-01', cierre: y + '-12-31', lim: (y + 1) + '-03-15', refRep: (y + 1) + '-04-30', lbl: 'Año ' + y, corto: String(y) };
      return ejPeriodo('an', y); // el julio–junio y el año suelto no van más (1/12/2026): siempre el informe anual
    }
    // ejercicios ya cerrados, del más nuevo al más viejo
    function ejOpciones(tipo) {
      var hoy = today(), y = +hoy.slice(0, 4), L = [];
      for (var k = y; k >= y - 6 && L.length < 4; k--) { var P = ejPeriodo(tipo, k); if (P.cierre < hoy && (!P.lim || P.lim <= hoy)) L.push(P); }
      return L;
    }
    function ejSel() {
      var tipo = 'an', ops = ejOpciones(tipo), y = state.ejY && ops.some(function (p) { return p.y === state.ejY; }) ? state.ejY : (ops[0] && ops[0].y);
      return ops.filter(function (p) { return p.y === y; })[0] || null;
    }
    function ejClave(P) { return 'pobej:' + P.tipo + ':' + P.y; }
    function ejLeer(P) { return P ? EJC[ejClave(P)] || null : null; }
    function ejFotos(P) { var pre = 'pobfoto:' + P.tipo + ':' + P.y + ':'; return Object.keys(EJC).filter(function (k) { return k.indexOf(pre) === 0 && !(P.tipo === 'an' && (EJC[k].v || 0) < 3); }).sort().reverse().map(function (k) { return { k: k, R: EJC[k] }; }); }
    function ejGuardar(k, R) { EJC[k] = R; return idbSet(k, R).then(function () { return true; }, function () { return false; }); }
    function idbKeys() { return idb().then(function (db) { return new Promise(function (res) { var q = db.transaction('kv').objectStore('kv').getAllKeys(); q.onsuccess = function () { res(q.result || []); }; q.onerror = function () { res([]); }; }); }, function () { return []; }); }
    // trae a memoria los informes guardados; los que estaban en localStorage (antes del 30/11/2026) pasan a IndexedDB sin perderse
    function ejCargar() {
      var viejos = [];
      try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (/^libreta:pobej:/.test(k)) viejos.push(k); } } catch (e) {}
      return Promise.all(viejos.map(function (k) {
        var o = null; try { o = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) {}
        if (!o || !o.filas) return null;
        var nk = k.replace(/^libreta:/, '');
        return idbGet(nk).then(function (ya) { return ya && ya.hecho >= o.hecho ? null : idbSet(nk, o); }).then(function () { try { localStorage.removeItem(k); } catch (e) {} }, function () {});
      })).then(idbKeys).then(function (ks) {
        ks = ks.filter(function (k) { return typeof k === 'string' && /^pob(ej|foto):/.test(k); });
        return Promise.all(ks.map(function (k) { return idbGet(k).then(function (o) { if (o && o.filas) EJC[k] = o; }, function () {}); }));
      });
    }
    // el móvil está viejo si cambió algún tambo guardado (respaldo nuevo, tambo nuevo o borrado) desde que se armó
    function ejViejo(R) {
      if (!R || !R.tf) return true;
      if (R.v !== EJ_VER) return true; // cambiaron las cuentas del informe: el móvil se vuelve a armar (las fotos no se tocan)
      if (R.tipo === 'an' && !!R.encurso !== (R.cierre >= today())) return true; // el año en curso ya cerró (o al revés): se vuelve a armar
      var ids = {}, viejo = false;
      TAMBOS.lista.forEach(function (t) { ids[t.id] = 1; if ((R.tf[t.id] || '') !== (t.fecha || '')) viejo = true; });
      Object.keys(R.tf).forEach(function (id) { if (!ids[id]) viejo = true; });
      return viejo;
    }
    // abre el informe móvil del período elegido: el guardado si está al día; si no, lo vuelve a armar
    function ejAuto() {
      var P = ejSel(); if (!P) { POBE = null; render(); return; }
      var R = ejLeer(P);
      if (R && !ejViejo(R)) { POBE = { R: R, P: P }; render(); }
      else ejCalc(P);
    }
    function ejCalc(P) {
      // año en curso: entra el tambo con respaldo desde marzo (la zafra anterior ya tactada); cada tambo se corta en su respaldo
      var lim = ejLim(P);
      POBE = { cargando: true, P: P, prog: '' }; render();
      var L = TAMBOS.lista.slice(), F = [], fuera = [], tf = {}, i = 0;
      L.forEach(function (t) { tf[t.id] = t.fecha || ''; });
      var paso = function () {
        if (i >= L.length) {
          POBCORTE = null;
          var R = { v: EJ_VER, tipo: P.tipo, y: P.y, lbl: P.lbl, cierre: P.cierre, encurso: !!P.encurso, hecho: today(), filas: F, fuera: fuera, tf: tf };
          POBE = { R: R, P: P }; render();
          ejGuardar(ejClave(P), R).then(function (ok) { if (!ok) { R.guardado = false; render(); } });
          return;
        }
        var t = L[i++]; POBE.prog = i + ' de ' + L.length + ': ' + (t.nombre || ''); render();
        leerDB(t.id).then(function (o) {
          var nom = t.nombre || 'Sin nombre';
          if (!o || o.fuente !== 'syscaw' || !o.hist) fuera.push({ nombre: nom, motivo: 'sin historia de los animales' });
          else if (!o.fecha || o.fecha < lim) fuera.push({ nombre: nom, motivo: 'respaldo del ' + (o.fecha ? A.fmt(o.fecha) : '?') + ' (hace falta del ' + A.fmt(lim) + ' en adelante)' });
          else if (o.desdeHist && o.desdeHist > (P.dh || P.d0)) fuera.push({ nombre: nom, motivo: 'el respaldo no tiene la historia del período (empieza el ' + A.fmt(o.desdeHist) + ')' });
          else {
            try { var us = pobUnidades(t, o); if (us) us.forEach(function (u) { F.push(ejResumen(P, t, o, u, lim)); }); else F.push(ejResumen(P, t, o, null, lim)); }
            finally { POBCORTE = null; }
          }
          setTimeout(paso, 30);
        }, function () { fuera.push({ nombre: t.nombre || 'Sin nombre', motivo: 'no se pudo leer' }); setTimeout(paso, 30); });
      };
      setTimeout(paso, 30);
    }
    function ejLim(P) { return P.lim || A.addDays(P.cierre, P.margen != null ? P.margen : EJ_MARGEN); }
    // un tambo en el informe. Anual: dos pasadas con las mismas cuentas de siempre. La dinámica, cortada el 31/12 del año; la
    // reproducción (zafra del año), cortada al 30 de abril siguiente (o en el respaldo si es anterior), con los tactos hasta ahí.
    // De la segunda pasada se toman solo los indicadores de la zafra.
    var EJ_REP = ['T', 'T3', 'TA', 'TP', 'iniAnt', 'finAnt', 'ini', 'sTodo', 'sCorte', 'T12', 'T12A', 'toroAuto', 'toroConc', 'ips', 'ipp', 'spp', 'pg', 'ps', 'zc', 'casc', 'p150', 'p200', 'vaq'];
    function ejResumen(P, t, o, u, lim) {
      if (P.tipo !== 'an') {
        POBCORTE = { ref: P.cierre, tacto: lim, y0: P.y0, yA: P.y, anual: false, finMD: null };
        return pobResumen(t, o, u || undefined);
      }
      POBCORTE = { ref: P.cierre, tacto: A.addDays(P.cierre, 1), y0: P.y, yA: P.y, anual: true, finMD: '02-01' };
      var D = pobResumen(t, o, u || undefined);
      var refR = o.fecha < P.refRep ? o.fecha : P.refRep;
      POBCORTE = { ref: refR, tacto: refR, y0: P.y, yA: P.y, anual: true, rep: true, finMD: '02-01' };
      var Rr = pobResumen(t, o, u || undefined);
      if (D.sin || Rr.sin) return D;
      EJ_REP.forEach(function (k) { if (Rr[k] !== undefined) D[k] = Rr[k]; else delete D[k]; });
      if (Rr.error && !D.error) D.error = Rr.error;
      // control de calidad (1/12/2026): % de vacas servidas y % de preñez general salen de las mismas vacas que la cascada,
      // para que el número de la tabla y el de la cascada sean el mismo
      if (D.casc && D.casc.n >= 30 && D.casc.serv != null) { D.ps = D.casc.serv / D.casc.n * 100; D.pg = D.casc.pren / D.casc.n * 100; }
      D.refRep = refR;
      return D;
    }
    // cerrar el informe: una foto del móvil tal como está, con su fecha (no se pisa: cada cierre es una foto nueva)
    function ejFoto() {
      if (!POBE || !POBE.R || POBE.foto) return;
      var R0 = POBE.R, R = {}; Object.keys(R0).forEach(function (k) { R[k] = R0[k]; }); R.foto = today();
      var k = 'pobfoto:' + R.tipo + ':' + R.y + ':' + Date.now();
      ejGuardar(k, R).then(function (ok) { toast(ok ? R.lbl + ' cerrado: foto del ' + A.fmt(R.foto) + ' con ' + ejNT(R) + ' tambos.' : 'No se pudo guardar la foto (falta lugar en el equipo).'); render(); });
    }
    function ejNT(R) { var ids = {}; R.filas.forEach(function (f) { if (!f.sin && !f.error) ids[f.id] = 1; }); return Object.keys(ids).length; }
    // comparación con el período anterior del mismo tipo (su foto más nueva o, si no hay foto, el último armado),
    // solo con los tambos que están en los dos y solo los indicadores del ejercicio cerrado
    function ejCompHTML(R, fil, SECS) {
      var P0 = ejPeriodo(R.tipo, R.y - 1), fo = ejFotos(P0), A0 = fo.length ? fo[0].R : ejLeer(P0);
      if (!A0 || !A0.filas) return '<section class="card noprint"><h2>Contra ' + esc(P0.lbl.toLowerCase()) + '</h2><p class="hint">Todavía no está armado ' + esc(P0.lbl.toLowerCase()) + '. Elegilo arriba y queda guardado para comparar.</p></section>';
      var F1 = R.filas.filter(function (f) { return !f.sin && !f.error && fil(f); }), F0 = A0.filas.filter(function (f) { return !f.sin && !f.error; });
      var k0 = {}; F0.forEach(function (f) { k0[pobKey(f)] = f; });
      var P1 = F1.filter(function (f) { return k0[pobKey(f)]; }), Pv = P1.map(function (f) { return k0[pobKey(f)]; });
      if (P1.length < 4) return '<section class="card"><h2>Contra ' + esc(A0.lbl.toLowerCase()) + '</h2><p class="hint">Hay ' + P1.length + ' tambos en los dos informes: no alcanza para comparar.</p></section>';
      var filas = SECS.filter(function (s) { return s.bl === 'A'; }).map(function (s) {
        var h = s.k.map(function (k) {
          var ind = pobInd(k), S1 = pobStats(P1, ind), S0 = pobStats(Pv, ind); if (S1.n < 4 || S0.n < 4) return '';
          var rd = function (x) { var m = Math.pow(10, ind.d); return Math.round(x * m) / m; }, d = rd(S1.med) - rd(S0.med), mej = 0, peo = 0;
          P1.forEach(function (f, j) { var a = ind.val(Pv[j]), b = ind.val(f); if (a == null || b == null || isNaN(a) || isNaN(b)) return; var dd = ind.alto ? b - a : a - b; if (dd > 0.0001) mej++; else if (dd < -0.0001) peo++; });
          var igual = Math.abs(d) < Math.pow(10, -ind.d) / 2, tono = ind.neutro || igual ? '' : ((ind.alto ? d > 0 : d < 0) ? ' class="ejok"' : ' class="ejmal"');
          var uno = Math.abs(d) === 1, txt = igual ? 'igual' : (d > 0 ? '+' : '−') + nf(Math.abs(d), ind.d, ind.d) + (ind.u === '%' ? (uno ? ' punto' : ' puntos') : ind.u === 'días' && uno ? ' día' : ind.u === 'meses' && uno ? ' mes' : ind.u ? ' ' + ind.u : '') + (ind.neutro ? '' : (ind.alto ? d > 0 : d < 0) ? ', mejor' : ', peor');
          return '<tr><td>' + esc(pobTitS(ind, s)) + '<small>' + (ind.neutro ? '' : mej + (mej === 1 ? ' tambo mejoró · ' : ' tambos mejoraron · ') + peo + (peo === 1 ? ' empeoró' : ' empeoraron')) + '</small></td><td>' + pobNum(S0.med, ind) + '</td><td><b>' + pobNum(S1.med, ind) + '</b></td><td' + tono + '>' + txt + '</td></tr>';
        }).join('');
        return h ? '<tr class="ejsec"><td colspan="4">' + esc(s.t) + '</td></tr>' + h : '';
      }).join('');
      return '<section class="card ejcomp"><h2>Contra ' + esc(A0.lbl.toLowerCase()) + '</h2><p class="cap" style="margin-top:0">Medianas de los ' + P1.length + ' tambos o unidades que están en los dos informes, para que la diferencia sea del manejo y no de la muestra. ' + esc(A0.lbl) + ': ' + (A0.foto ? 'foto del ' + A.fmt(A0.foto) : 'armado el ' + A.fmt(A0.hecho)) + '.</p>' +
        '<div class="tblwrap"><table class="tbl gentbl"><thead><tr><th>Indicador</th><th>' + esc(A0.lbl.replace(/^Ejercicio |^Año /, '')) + '</th><th>' + esc(R.lbl.replace(/^Ejercicio |^Año /, '')) + '</th><th>Cambio</th></tr></thead><tbody>' + filas + '</tbody></table></div></section>';
    }
    // cascada de la preñez: de la vaca masa a las vacas que parieron (tambos estacionales con la zafra cerrada).
    // Como todo en Población, es el tambo promedio: cada tambo llevado a 100 vacas de vaca masa y promediado (cada uno pesa igual)
    // cascada de la preñez (1/12/2026, rehecha): arranca en 100 = las vacas que estuvieron en el tambo y cumplieron la espera
    // voluntaria dentro de la zafra; aptas (sin descartes ni las que salieron antes), servidas, preñadas y parieron. Cada paso en %
    // de esas 100. Al final, los partos de la zafra expresados sobre la vaca masa promedio. Cada tambo pesa igual.
    function ejCascHTML(F) {
      var C = F.filter(function (f) { return f.casc && f.vm && f.casc.n0 && f.casc.n >= 30 && f.casc.serv != null; }); if (C.length < 3) return '<p class="hint">No hay tambos con la zafra cerrada en este período.</p>';
      var K = ['n', 'desc', 'antes', 'serv', 'pren', 'par', 'sal', 'porP', 'perd'], M = {}, vmT = 0, pVM = 0;
      K.forEach(function (k) { M[k] = 0; });
      C.forEach(function (f) { vmT += f.vm; K.forEach(function (k) { M[k] += (f.casc[k] || 0) / f.casc.n0 * 100 / C.length; }); pVM += f.casc.par / f.vm * 100 / C.length; });
      // cada paso contra el anterior: promedio de los tambos (cada uno pesa igual), igual que % de vacas servidas y % preñez general
      var rq = function (a, b) { var v = C.filter(function (f) { return (typeof b === 'function' ? b(f.casc) : f.casc[b]) > 0; }).map(function (f) { return (typeof a === 'function' ? a(f.casc) : f.casc[a]) / (typeof b === 'function' ? b(f.casc) : f.casc[b]) * 100; }); return v.length ? Math.round(v.reduce(function (x, y) { return x + y; }, 0) / v.length) : 0; };
      var nCo = C.filter(function (f) { return f.casc.cont; }).length, lbl = pobModa(C.filter(function (f) { return !f.casc.cont; }), function (f) { return f.casc.lbl; }) || 'la zafra', lblT = nCo ? lbl + ' (estacionales) · ' + (pobModa(C.filter(function (f) { return f.casc.cont; }), function (f) { return f.casc.lbl; }) || '').toLowerCase() + ' (parición continua)' : lbl, r = function (x) { return Math.round(x); }, p = function (a, b) { return b ? Math.round(a / b * 100) : 0; };
      var fila = function (t, n, sub, col, de) {
        return '<div class="ejcf"><div class="ejct"><b>' + t + '</b><small>' + sub + '</small></div><div class="ejcb"><i style="width:' + Math.min(100, n).toFixed(1) + '%;background:' + col + '"></i></div><div class="ejcn"><b>' + r(n) + '%</b><small>' + (de || '') + '</small></div></div>';
      };
      var anual = POBE && POBE.R && POBE.R.tipo === 'an';
      return '<section class="card ejcasc"><h2>Cascada de la preñez · ' + esc(lblT) + '</h2><p class="cap" style="margin-top:0">De cada 100 vacas que estuvieron en el tambo y cumplieron la espera voluntaria dentro de la zafra, cuántas llegan a cada paso. Promedio de ' + C.length + ' tambos (cada tambo pesa igual)' + (nCo ? ': ' + (C.length - nCo) + ' estacionales con la zafra (del 1 de mayo al 1 de febrero) y ' + nCo + ' de parición continua con los servicios de enero a diciembre' : '') + '.</p>' +
        fila('Vacas de la zafra', 100, 'en el tambo y con la espera voluntaria cumplida dentro de la zafra', '#9AA5B1', '') +
        fila('Aptas para preñar', M.n, 'sin los descartes (' + nf(M.desc, 1) + '%) ni las que salieron antes (' + nf(M.antes, 1) + '%)', '#6B8FC2', '') +
        fila('Servidas', M.serv, 'con al menos un servicio en la zafra', '#378ADD', rq('serv', 'n') + '% de las aptas') +
        fila('Preñadas', M.pren, 'de la zafra', '#185FA5', rq('pren', 'n') + '% de las aptas') +
        fila('Parieron', M.par, 'parto entre 240 y 320 días de la concepción', '#BA7517', rq('par', function (c) { return c.pren - c.porP; }) + '% de las preñadas' + (M.porP >= 0.5 ? '*' : '')) +
        '<div class="mleg" style="margin-top:10px"><span><i style="background:#EF9F27"></i>Salieron preñadas <b>' + nf(M.sal, 1) + '%</b></span><span><i style="background:#E24B4A"></i>Se perdieron o sin parto anotado <b>' + nf(M.perd, 1) + '%</b></span>' + (M.porP >= 0.5 ? '<span><i style="background:#B4B2A9"></i>Todavía por parir <b>' + nf(M.porP, 1) + '%</b></span>' : '') + '<span style="color:var(--muted)">(de las vacas de la zafra)</span></div>' +
        '<div class="kpis" style="margin-top:14px"><div><b>' + r(M.par) + '%</b><span>Parieron de las que tuvieron chance de preñar</span></div><div><b>' + r(pVM) + '</b><span>Partos de la zafra ' + esc(String(lbl).replace(/\D/g, '')) + ' cada 100 de vaca masa</span></div></div>' +
        '<p class="cap">De cada 100 vacas de la zafra, ' + r(M.n) + ' estuvieron aptas para preñar, se sirvieron ' + r(M.serv) + ', se preñaron ' + r(M.pren) + ' y parieron ' + r(M.par) + '. Sobre la vaca masa promedio del año (vacas en ordeñe y secas: ' + nf(vmT) + ' en los ' + C.length + ' tambos), son ' + r(pVM) + ' partos cada 100 vacas. No es lo mismo que "Partos de vacas" de abajo: esos son todos los partos de vacas del año, que vienen de la zafra anterior y de servicios fuera de la zafra.' + (anual ? ' Las preñadas de la zafra paren al año siguiente: "Parieron" cuenta los partos anotados hasta la fecha de cada respaldo.' : '') + (M.porP >= 0.5 ? ' *Sin contar las que todavía no llegaron a la fecha de parto.' : '') + '</p></section>';
    }
    function ejCss() {
      if (document.getElementById('ejCss')) return;
      var st = document.createElement('style'); st.id = 'ejCss'; st.textContent = '.ejok{color:#16794A;font-weight:600}.ejmal{color:#B3261E;font-weight:600}.ejfuera li{margin:2px 0}.ejg{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}.ejcf,.ejch{display:grid;grid-template-columns:minmax(120px,38%) 1fr 64px;gap:10px;align-items:center;margin:8px 0}.ejch{margin:6px 0 0;font-size:11.5px;color:var(--muted);text-align:right}.ejch span:last-child{grid-column:3}.ejct b{display:block;font-size:14px}.ejct small,.ejcn small{display:block;font-size:11.5px;color:var(--muted);line-height:1.25}.ejcb{height:22px;background:var(--line);border-radius:5px;overflow:hidden}.ejcb i{display:block;height:22px;border-radius:5px;-webkit-print-color-adjust:exact;print-color-adjust:exact}.ejcn{text-align:right}.ejcn b{font-size:20px;font-weight:800}@media print{.ejcasc{break-inside:avoid}}' + '.ejsec td{font-weight:800;padding-top:12px!important;color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.04em}.ejest{display:flex;flex-wrap:wrap;gap:6px 14px;align-items:center;font-size:13px;margin:8px 0 0}.ejest b{font-weight:700}';
      document.head.appendChild(st);
    }
    // bloque 1 del panel: el último ejercicio cerrado (julio–junio o año calendario), móvil o una foto
    function pobBloqueA(S, SECS) {
      ejCss();
      var tipo = 'an', ops = ejOpciones(tipo), P = ejSel(), R = S.R && P && S.R.tipo === P.tipo && S.R.y === P.y ? S.R : null;
      var ctrl = '<div class="noprint"><div class="filters" style="margin:6px 0">' + [].map(function (c) { return '<button class="fchip" data-a="ejtipo" data-et="' + c[0] + '" aria-pressed="' + (tipo === c[0]) + '">' + c[1] + '</button>'; }).join('') + '</div>' +
        '<div class="filters" style="margin:0 0 6px">' + ops.map(function (p) { return '<button class="fchip" data-a="ejy" data-ey="' + p.y + '" aria-pressed="' + (P && p.y === P.y) + '">' + esc(p.corto) + (ejFotos(p).length ? ' · foto' : '') + '</button>'; }).join('') + '</div></div>';
      var tit = pobBlk(1, P ? P.lbl : 'El último año cerrado', P ? (P.tipo === 'an' ? 'Partos, bajas, leche y rodeo de enero a diciembre de ' + P.y + ' · reproducción de la zafra ' + String(P.y).slice(2) + ', la de los servicios de ' + P.y : 'Del ' + A.fmt(P.d0) + ' al ' + A.fmt(P.cierre) + ' · cada tambo cortado al cierre, con las mismas cuentas') : 'No hay períodos cerrados');
      if (!P) return tit + ctrl;
      if (POBE && POBE.cargando) return tit + ctrl + '<section class="card"><p class="hint">Armando ' + esc(POBE.P.lbl.toLowerCase()) + '… ' + esc(POBE.prog || '') + '</p><p class="cap">Entran los tambos con respaldo del ' + A.fmt(ejLim(POBE.P)) + ' en adelante. Mientras tanto, abajo están la temporada en curso y lo que viene.</p></section>';
      if (!R) return tit + ctrl + '<section class="card"><p class="hint">' + esc(P.lbl) + ' todavía no está armado.</p><div class="ejg"><button class="btn primary" data-a="ejcalc">Armar ' + esc(P.lbl.toLowerCase()) + '</button></div></section>';
      var F = S.A, err = R.filas.filter(function (f) { return f.sin || f.error; }), fo = ejFotos(P);
      var ids = {}; F.forEach(function (f) { ids[f.id] = 1; });
      var vm = F.reduce(function (s, f) { return s + (f.vm || 0); }, 0);
      var est = '<div class="ejest">' + (POBE.foto ? '<span><b>Foto del ' + A.fmt(R.foto) + '</b> · no cambia aunque se carguen más tambos</span><button class="btn noprint" data-a="ejmovil">Volver al informe móvil</button>'
          : '<span><b>Informe móvil</b> · armado el ' + A.fmt(R.hecho) + ' con todos los tambos guardados; se actualiza solo cuando cambian</span><button class="btn primary noprint" data-a="ejfoto">Cerrar informe (foto)</button>') +
        '<button class="btn noprint" data-a="ejpdf">PDF del informe</button></div>' +
        (fo.length ? '<p class="cap noprint" style="margin:8px 0 0">Fotos: ' + fo.map(function (q) { return '<button class="fchip" data-a="ejverfoto" data-fk="' + esc(q.k) + '" aria-pressed="' + (POBE.foto === q.k) + '">' + A.fmt(q.R.foto) + ' · ' + ejNT(q.R) + ' tambos</button>'; }).join(' ') + '</p>' : '') +
        (R.guardado === false ? '<p class="cap"><b>No se pudo guardar</b> (falta lugar en el equipo).</p>' : '');
      var head = '<section class="card rkhead">' +
        '<div class="kpis"><div><b>' + Object.keys(ids).length + '</b><span>Tambos</span></div><div><b>' + nf(vm) + '</b><span>Vaca masa promedio</span></div><div><b>' + R.fuera.length + '</b><span>Quedaron afuera</span></div></div>' + est +
        (R.tipo === 'an' ? '<p class="cap">Todo es del año ' + R.y + '. Los partos, las bajas, la leche y el rodeo van de enero a diciembre. La reproducción es la de la zafra ' + String(R.y).slice(2) + ': en los estacionales, del primer servicio desde el 1 de mayo hasta el 1 de febrero; en los de parición continua, los servicios de enero a diciembre. Donde un indicador dice "últimos 12 meses" es el año; donde dice "temporada", la zafra. Entran los tambos con respaldo del ' + A.fmt(ejLim(ejPeriodo('an', R.y))) + ' en adelante, con la zafra ya tactada.</p>' : '') + (R.tipo === 'an' ? '' : '<p class="cap">Donde un indicador dice "últimos 12 meses" o "temporada", acá es este período. La reproducción se mide con indicadores de período cerrado: % de vacas servidas, % de preñez general, preñadas antes de los 150 y de los 200 días en leche, e intervalos parto–1er servicio, parto–preñez y entre partos. Las tasas de servicio, concepción y preñez cada 21 días son para seguir la temporada: están en el bloque 2.</p>') +
        (R.fuera.length || err.length ? '<details class="nota"><summary>Quedaron afuera (' + (R.fuera.length + err.length) + ')</summary><ul class="ejfuera">' + R.fuera.concat(err.map(function (f) { return { nombre: f.nombre, motivo: f.error ? 'error al calcular' : 'sin datos' }; })).map(function (q) { return '<li><b>' + esc(q.nombre) + '</b>: ' + esc(q.motivo) + '</li>'; }).join('') + '</ul></details>' : '') + '</section>';
      if (!F.length) return tit + ctrl + head;
      var cuerpo = SECS.filter(function (s) { return s.bl === 'A'; }).map(function (s) {
        // Partos (1/12/2026): la curva del año debajo de la etiqueta, la tabla y la estructura del rodeo en ordeñe; después Rodeo y leche
        var t = pobTabla(s, F);
        if (s.t === 'Partos') { var cu = pobCurvaAnual(F, R.y), te = pobTercios(F, 0); return t || cu || te ? pobSecH(s, S, s.d) + cu + t + te : ''; }
        var extra = s.t === 'De la preñez al parto' ? ejCascHTML(F) : '';
        return t || extra ? pobSecH(s, S, s.d) + t + extra : '';
      }).join('');
      return tit + ctrl + head + cuerpo + ejCompHTML(R, pobFiltro(S.todos), SECS);
    }
    // Excel de la población: una fila por tambo o unidad, todos los indicadores (hoja "Hoy" y, si está armado, la del ejercicio)
    function pobExcel() {
      var S = pobSets(); if (!S.todos.length) return;
      toast('Preparando el Excel…');
      cargarXlsx().then(function (X) {
        var hoja = function (F) {
          var cab = ['Tambo', 'Programa', 'Respaldo', 'Registro confiable'].concat(POB_IND.map(function (i) { return i.t + (i.u ? ' (' + i.u + ')' : ''); }));
          var conf = {}; S.todos.forEach(function (f) { conf[pobKey(f)] = pobConf(f); });
          return X.utils.aoa_to_sheet([cab].concat(F.slice().sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es'); }).map(function (f) {
            return [f.nombre, f.origen || 'syscaw', f.ref || '', conf[pobKey(f)] ? 'Sí' : 'No'].concat(POB_IND.map(function (i) { var x = i.val(f); return x == null || isNaN(x) ? '' : Math.round(x * Math.pow(10, i.d)) / Math.pow(10, i.d); }));
          })));
        };
        var wb = X.utils.book_new();
        X.utils.book_append_sheet(wb, hoja(S.todos), 'Hoy');
        if (S.R) X.utils.book_append_sheet(wb, hoja(S.R.filas.filter(function (f) { return !f.sin && !f.error; })), S.R.lbl.replace('/', '-').slice(0, 31));
        X.writeFile(wb, 'Poblacion de tambos ' + today() + '.xlsx');
        toast('Excel guardado en Descargas.');
      }, function (e) { toast(e && e.message ? e.message : 'No se pudo armar el Excel.'); });
    }
    function pdfPob(soloA) {
      var t = document.title, v = state.pobVista;
      document.title = (soloA && POBE && POBE.R ? 'Informe ' + POBE.R.lbl.replace('/', '-') + ' ' : v === 'gen' ? 'Indicadores de la poblacion ' : v === 'tambo' ? 'Tambo en la poblacion ' : v === 'muestra' ? 'Muestra de la poblacion ' : v === 'msj' ? 'Mensajes de la poblacion ' : v === 'rank' ? 'Ranking de la poblacion ' : v === 'mon' ? 'Monitoreo de la poblacion ' : 'Informe anual de la poblacion ') + today();
      document.body.classList.toggle('soloA', !!soloA);
      setTimeout(function () { window.print(); setTimeout(function () { document.title = t; document.body.classList.remove('soloA'); }, 500); }, 50);
    }
    function pobHTML() {
      // orden (30/11/2026): Muestra (qué tambos y qué registran), Panel (ejercicio cerrado, temporada en curso, lo que viene),
      // Ranking (con la tabla de indicadores como anexo), Tambo y Mensajes. Tablas pasó a Excel (en Muestra) y el informe de
      // ejercicio es el bloque 1 del Panel.
      var vista = state.pobVista || 'panel'; if (vista === 'ejer' || vista === 'tabla') vista = state.pobVista = 'panel';
      var bar = '<div class="infbar"><button class="btn" data-a="pobcerrar">Volver</button><div class="filters">' + [['muestra', 'Muestra'], ['panel', 'Informe anual'], ['mon', 'Monitoreo'], ['rank', 'Ranking'], ['tambo', 'Tambo'], ['msj', 'Mensajes']].map(function (c) { return '<button class="fchip" data-a="pobvista" data-pv="' + c[0] + '" aria-pressed="' + (vista === c[0] || (c[0] === 'rank' && vista === 'gen')) + '">' + c[1] + '</button>'; }).join('') + '</div>' +
        '<button class="btn primary" data-a="pobpdf">PDF</button></div>';
      if (!POB || POB.cargando) return bar + '<section class="card"><h2>Población de tambos</h2><p class="hint">Calculando… ' + esc(POB && POB.prog || '') + '</p></section>';
      var S = pobSets(), F = S.L;
      if (vista === 'muestra') return '<div class="pob">' + bar + pobMuestraHTML(S.todos) + '</div>';
      var chips = pobChips(S.todos);
      if (vista === 'rank') return '<div class="pob">' + bar + chips + pobRankHTML(S) + '</div>';
      if (vista === 'gen') return '<div class="pob">' + bar + chips + pobGenHTML(S) + '</div>';
      if (vista === 'tambo') return '<div class="pob">' + bar + chips + pobTamboHTML(S) + '</div>';
      if (vista === 'msj') return '<div class="pob">' + bar + chips + pobMensajesHTML(S.A && S.A.length ? S.A : F, S.A && S.A.length ? S.R.lbl : null) + '</div>';
      if (vista === 'panel' || vista === 'mon') {
        var MS = Fp0(), tp = state.pobTipo || 'todos', nMS = S.todos.filter(MS.ok).length;
        F = S.todos;
        var lista = tp === 'ms' ? '<section class="card"><h2>Vacas que paren solo de marzo a setiembre</h2><p class="cap" style="margin-top:0">Tambos donde el 95% o más de los partos de vacas (2ª lactancia o más) de los últimos 12 meses cayó de marzo a setiembre: ' + nMS + ' de ' + F.filter(function (f) { return MS.pct(f) != null; }).length + ' tambos con 20 partos de vacas o más.</p>' +
          (nMS ? '<div class="tblwrap"><table class="tbl tvtbl tvt3"><thead><tr><th style="text-align:left">Tambo</th><th>Partos de vacas</th><th>De marzo a setiembre</th></tr></thead><tbody>' + F.filter(MS.ok).sort(function (a, b) { return MS.pct(b) - MS.pct(a) || a.nombre.localeCompare(b.nombre, 'es'); }).map(function (f) { return '<tr><td>' + esc(f.nombre) + '</td><td>' + nf(MS.n(f)) + '</td><td>' + nf(MS.pct(f)) + '%</td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="hint">Ningún tambo cumple esa condición.</p>') +
          '<p class="cap">Los que quedan cerca (90% a 95%): ' + (F.filter(function (f) { var q = MS.pct(f); return q != null && q >= 90 && q < 95; }).map(function (f) { return esc(f.nombre) + ' (' + nf(MS.pct(f)) + '%)'; }).join(', ') || 'ninguno') + '.</p></section>' : '';
        return '<div class="pob">' + bar + chips + lista + pobPanelHTML(S, vista === 'mon' ? 'mon' : 'anual') + '</div>';
      }
      var p = function (n, d) { return d ? Math.round(n / d * 100) + '%' : '–'; }, v = function (x, d) { return x == null || isNaN(x) ? '–' : nf(x, d || 0); };
      var hoy = today(), viejo = function (f) { return A.diffDays(hoy, f.ref) > 60; };
      var Tt = { aptas: 0, serv: 0, pren: 0, sOk: 0, sMal: 0 }, TAt = { aptas: 0, pren: 0 }, vac = 0;
      F.forEach(function (f) { ['aptas', 'serv', 'pren', 'sOk', 'sMal'].forEach(function (k) { Tt[k] += f.T[k]; }); if (f.TA) { TAt.aptas += f.TA.aptas; TAt.pren += f.TA.pren; } vac += f.vacas || 0; });
      var tp = function (f) { return f.T.aptas ? f.T.pren / f.T.aptas : -1; };
      var srt = state.pobSort || 'tp', key = { tp: tp, ts: function (f) { return f.T.aptas ? f.T.serv / f.T.aptas : -1; }, tc: function (f) { return f.T.sOk + f.T.sMal ? f.T.sOk / (f.T.sOk + f.T.sMal) : -1; }, vacas: function (f) { return f.vacas || 0; } }[srt] || tp;
      var R = F.slice().sort(function (a, b) { return key(b) - key(a); });
      var th = function (k, t) { return '<th><button class="psort" data-ps="' + k + '" aria-pressed="' + (srt === k) + '">' + t + (srt === k ? ' ▾' : '') + '</button></th>'; };
      var bajo = function (x, prom) { return x != null && prom != null && x < prom - 5 ? ' class="pbajo"' : ''; };
      var pTS = Tt.aptas ? Tt.serv / Tt.aptas * 100 : null, pTC = Tt.sOk + Tt.sMal ? Tt.sOk / (Tt.sOk + Tt.sMal) * 100 : null, pTP = Tt.aptas ? Tt.pren / Tt.aptas * 100 : null;
      var nom = function (f) { return '<td class="pnom">' + esc(f.nombre) + '<small' + (viejo(f) ? ' class="pbajo"' : '') + '>respaldo ' + A.fmt(f.ref) + '</small></td>'; };
      var rep = '<section class="card"><h2>Reproducción: temporada actual</h2>' +
        '<div class="kpis"><div><b>' + v(pTS) + '%</b><span>Tasa de servicio</span></div><div><b>' + v(pTC) + '%</b><span>Concepción</span></div><div class="tp"><b>' + v(pTP) + '%</b><span>Tasa de preñez</span></div></div>' +
        '<p class="cap">Promedio de la población: ' + F.length + ' ' + (F.some(function (f) { return f.unidad != null; }) ? 'tambos o unidades' : 'tambos') + ', ' + nf(vac) + ' vacas, ciclos de 21 días cerrados. Tocá un título para ordenar.</p>' +
        '<div class="pscroll"><table class="tbl ptbl"><thead><tr><th>Tambo</th>' + th('vacas', 'Vacas') + th('ts', 'Servicio') + th('tc', 'Concep.') + th('tp', 'Preñez') + '<th>Preñez temp. anterior</th></tr></thead><tbody>' +
        R.map(function (f) {
          var ts = f.T.aptas ? f.T.serv / f.T.aptas * 100 : null, tc = f.T.sOk + f.T.sMal ? f.T.sOk / (f.T.sOk + f.T.sMal) * 100 : null, tpp = f.T.aptas ? f.T.pren / f.T.aptas * 100 : null;
          return '<tr>' + nom(f) + '<td>' + v(f.vacas) + '</td><td' + bajo(ts, pTS) + '><b>' + p(f.T.serv, f.T.aptas) + '</b><small>' + f.T.n + ' ciclos</small></td><td' + bajo(tc, pTC) + '>' + p(f.T.sOk, f.T.sOk + f.T.sMal) + '</td><td' + bajo(tpp, pTP) + '><b>' + p(f.T.pren, f.T.aptas) + '</b></td><td>' + (f.TA ? p(f.TA.pren, f.TA.aptas) : '–') + '</td></tr>';
        }).join('') +
        '<tr class="ptot"><td>Población</td><td>' + nf(vac) + '</td><td><b>' + p(Tt.serv, Tt.aptas) + '</b></td><td>' + p(Tt.sOk, Tt.sOk + Tt.sMal) + '</td><td><b>' + p(Tt.pren, Tt.aptas) + '</b></td><td>' + p(TAt.pren, TAt.aptas) + '</td></tr></tbody></table></div>' +
        '<p class="cap">En <b class="pbajo">rojo</b>, más de 5 puntos por debajo del promedio de la población. Cada tambo usa su propio inicio de servicios y espera voluntaria (los de la pestaña Rodeo). Las temporadas cuentan 9 meses desde ese inicio (por ejemplo, de mayo a enero); <b>Preñez temp. anterior</b> es la misma cuenta (preñadas / aptas, sumando los ciclos cerrados) en la temporada del año pasado. Respaldo en rojo: tiene más de 60 días.</p></section>';
      var av = function (k) { var l = F.map(function (f) { return f[k]; }).filter(function (x) { return x != null && !isNaN(x); }); return l.length ? l.reduce(function (s, x) { return s + x; }, 0) / l.length : null; };
      var R2 = F.slice().sort(function (a, b) { return (a.ips || 999) - (b.ips || 999); });
      var inter = '<section class="card"><h2>Intervalos (últimos 12 meses)</h2><div class="pscroll"><table class="tbl ptbl"><thead><tr><th>Tambo</th><th>Parto a 1er servicio</th><th>Parto a preñez</th><th>Servicios por preñez</th><th>% preñez general</th></tr></thead><tbody>' +
        R2.map(function (f) { return '<tr>' + nom(f) + '<td>' + v(f.ips) + '</td><td>' + v(f.ipp) + '</td><td>' + v(f.spp, 1) + '</td><td>' + (f.pg == null ? '–' : v(f.pg) + '%') + '</td></tr>'; }).join('') +
        '<tr class="ptot"><td>Promedio</td><td>' + v(av('ips')) + '</td><td>' + v(av('ipp')) + '</td><td>' + v(av('spp'), 1) + '</td><td>' + (av('pg') == null ? '–' : v(av('pg')) + '%') + '</td></tr></tbody></table></div><p class="cap">Días promedio. Mismas cuentas que el informe anual.</p></section>';
      var R3 = F.slice().sort(function (a, b) { return (b.lv || 0) - (a.lv || 0); });
      var po = function (f) { return f.vo != null && f.vo + f.vs ? f.vo / (f.vo + f.vs) * 100 : null; };
      var lec = '<section class="card"><h2>Leche y rodeo</h2><div class="pscroll"><table class="tbl ptbl"><thead><tr><th>Tambo</th><th>Litros/vaca último control</th><th>Litros/vaca 12 meses</th><th>Días en leche</th><th>Vacas en ordeñe</th><th>% en ordeñe</th></tr></thead><tbody>' +
        R3.map(function (f) { return '<tr>' + nom(f) + '<td><b>' + v(f.lv, 1) + '</b><small>' + (f.lFecha ? A.fmt(f.lFecha) : '') + '</small></td><td>' + v(f.lv12, 1) + '</td><td>' + v(f.del) + '</td><td>' + v(f.vo) + '</td><td>' + (po(f) == null ? '–' : v(po(f)) + '%') + '</td></tr>'; }).join('') +
        '<tr class="ptot"><td>Promedio</td><td>' + v(av('lv'), 1) + '</td><td>' + v(av('lv12'), 1) + '</td><td>' + v(av('del')) + '</td><td>' + v(av('vo')) + '</td><td>–</td></tr></tbody></table></div><p class="cap">Vacas en ordeñe y % en ordeñe: promedio diario de los últimos 12 meses.</p></section>';
      // partos de los últimos 12 meses, en % de las vacas promedio (en ordeñe + secas) de cada tambo
      var fin = F.reduce(function (s, f) { return f.mk && f.mk[11] > s ? f.mk[11] : s; }, '');
      var par = '';
      if (fin) {
        var MK = []; for (var i = 11; i >= 0; i--) { var yy = +fin.slice(0, 4), mm = +fin.slice(5, 7) - i; while (mm < 1) { mm += 12; yy--; } MK.push({ key: yy + '-' + pad2(mm), label: A.MESES[mm - 1], anio: yy }); }
        var den = 0, sv = MK.map(function () { return 0; }), sq = sv.slice();
        // mismo denominador que la tarjeta Partos del tambo: vaca masa promedio (ordeñe + secas + vacas con historia incompleta)
        var vmf = function (f) { return f.vm != null ? f.vm : (f.vo || 0) + (f.vs || 0); };
        F.forEach(function (f) { if (!f.mk || !vmf(f)) return; den += vmf(f); f.mk.forEach(function (k, j) { var ix = -1; MK.forEach(function (m, q) { if (m.key === k) ix = q; }); if (ix >= 0) { sv[ix] += f.pv[j]; sq[ix] += f.pq[j]; } }); });
        var pv = sv.map(function (x) { return den ? x / den * 100 : null; }), pq = sq.map(function (x) { return den ? x / den * 100 : null; });
        var tv = sv.reduce(function (s, x) { return s + x; }, 0), tq = sq.reduce(function (s, x) { return s + x; }, 0);
        var sum = function (l) { return l.reduce(function (s, x) { return s + x; }, 0); };
        var R4 = F.filter(function (f) { return f.mk && vmf(f); }).sort(function (x, y) { return (sum(y.pv) + sum(y.pq)) / vmf(y) - (sum(x.pv) + sum(x.pq)) / vmf(x); });
        par = '<section class="card"><h2>Partos de los últimos 12 meses</h2>' +
          '<div class="kpis"><div><b>' + v(den ? tv / den * 100 : null) + '%</b><span>Vacas</span></div><div><b>' + v(den ? tq / den * 100 : null) + '%</b><span>Vaquillonas</span></div><div class="tp"><b>' + v(den ? (tv + tq) / den * 100 : null) + '%</b><span>Total</span></div></div>' +
          '<div class="mleg"><span><i class="pv1"></i>Vacas</span><span><i class="pv3"></i>Vaquillonas</span></div>' +
          '<div class="pchart">' + infBarras(MK, [{ v: pv.map(function (x) { return x == null ? null : Math.round(x * 10) / 10; }), c: 'b1' }, { v: pq.map(function (x) { return x == null ? null : Math.round(x * 10) / 10; }), c: 'b3' }], 190, { valores: false }) + '</div>' +
          '<p class="cap">Partos de cada mes en % de la vaca masa promedio (en ordeñe + secas) de la población, la misma cuenta que la tarjeta Partos de cada tambo. Sin abortos. El último mes puede estar incompleto según la fecha del respaldo.</p>' +
          '<div class="pscroll"><table class="tbl ptbl"><thead><tr><th>Tambo</th><th>Vacas</th><th>Vaquillonas</th><th>Total</th><th>Mes con más partos</th><th>Mejores 6 meses seguidos</th></tr></thead><tbody>' +
          R4.map(function (f) {
            var d = vmf(f), a1 = sum(f.pv), a2 = sum(f.pq), tt = a1 + a2, pk = 0;
            f.mk.forEach(function (k, j) { if (f.pv[j] + f.pq[j] > f.pv[pk] + f.pq[pk]) pk = j; });
            var b6 = f.best && tt ? f.best.s / tt * 100 : null, m6 = f.best ? A.MESES[+f.mk[f.best.i].slice(5, 7) - 1] + '–' + A.MESES[+f.mk[f.best.i + 5].slice(5, 7) - 1] : '';
            return '<tr>' + nom(f) + '<td>' + v(a1 / d * 100) + '%</td><td>' + v(a2 / d * 100) + '%</td><td><b>' + v(tt / d * 100) + '%</b></td><td>' + (tt ? A.MESES[+f.mk[pk].slice(5, 7) - 1] + ' ' + f.mk[pk].slice(2, 4) + '<small>' + v((f.pv[pk] + f.pq[pk]) / d * 100, 1) + '% de las vacas</small>' : '–') + '</td><td>' + (b6 == null ? '–' : v(b6) + '%<small>' + m6 + '</small>') + '</td></tr>';
          }).join('') +
          '<tr class="ptot"><td>Población</td><td>' + v(den ? tv / den * 100 : null) + '%</td><td>' + v(den ? tq / den * 100 : null) + '%</td><td>' + v(den ? (tv + tq) / den * 100 : null) + '%</td><td></td><td></td></tr></tbody></table></div>' +
          '<p class="cap">Mejores 6 meses seguidos: qué parte de los partos del año cayó en los 6 meses seguidos con más partos (más alto = partos más concentrados).</p></section>';
      }
      return '<div class="pob">' + bar +
        '<section class="card"><h2>Población de tambos</h2><p>' + (function () { var ids = {}; F.forEach(function (f) { ids[f.id] = 1; }); var nt = Object.keys(ids).length, nu = F.filter(function (f) { return f.unidad != null; }).length; return nt + ' tambos en este equipo' + (nu ? ' (' + F.length + ' filas: ' + (function () { var g = {}; F.forEach(function (f) { if (f.unidad != null) g[f.id] = (g[f.id] || 0) + 1; }); return Object.keys(g).length; })() + ' con varias unidades van una fila por unidad)' : '') + ': '; })() + (function () { var ids2 = {}, Fu = F.filter(function (f) { if (ids2[f.id]) return false; ids2[f.id] = 1; return true; }); var nf2 = Fu.filter(function (f) { return f.origen === 'fosapp'; }).length, nm = Fu.filter(function (f) { return f.origen === 'sigea'; }).length, nd = Fu.filter(function (f) { return f.origen === 'dhm'; }).length, ndp = Fu.filter(function (f) { return f.origen === 'delpro'; }).length, ns = Fu.length - nf2 - nm - nd - ndp; var p = [ns ? ns + ' con respaldo de SysCaw' : '', nf2 ? nf2 + ' con respaldo de FOSAPP' : '', nm ? nm + ' con respaldo de SIGEA' : '', nd ? nd + ' con respaldo de DHM' : '', ndp ? ndp + ' con respaldo de DelPro' : ''].filter(Boolean); return p.length > 1 ? p.slice(0, -1).join(', ') + ' y ' + p[p.length - 1] : p.join(''); })() + (sin.length ? ' · sin respaldo: ' + sin.map(function (f) { return esc(f.nombre); }).join(', ') : '') + '.</p>' +
        '<p class="cap">Para sumar un tambo, cargá su respaldo (Ajustes → Agregar otro tambo). Para usar la población en la computadora: Ajustes → Guardar copia de la base, y en la computadora, Cargar copia de la base.</p></section>' +
        '<div class="pobgrid">' + rep + par + inter + lec + '</div></div>';
    }
    /* copia de la base: todos los tambos de este equipo en un solo archivo (para pasar a la computadora o guardar) */
    function exportarBase() {
      closeSheet(); toast('Preparando la copia…');
      var leer = function () { return Promise.all(TAMBOS.lista.map(function (t) { return leerDB(t.id); })); };
      ejCargar().then(leer, leer).then(function (dbs) {
        var obj = { tipo: 'libreta-base', v: 1, fecha: today(), tambos: TAMBOS.lista, dbs: {}, ps: {} };
        TAMBOS.lista.forEach(function (t, i) { if (dbs[i]) obj.dbs[t.id] = dbs[i]; });
        try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (/^libreta:[a-z0-9]+:t[a-z0-9]+$/i.test(k)) obj.ps[k] = localStorage.getItem(k); } } catch (e) {}
        // marcas de la población (tambos con toro en el rodeo)
        obj.toro = pobToro();
        // informes de la población (el móvil y las fotos de cada ejercicio), para que no se pierdan al pasar de equipo
        obj.ej = EJC;
        var blob = new Blob([JSON.stringify(obj)], { type: 'application/json' }), nombre = 'base-tambos-' + today();
        var fin = function (b, ext) {
          var file = null; try { file = new File([b], nombre + ext, { type: ext === '.gz' ? 'application/gzip' : 'application/json' }); } catch (e) {}
          var bajar = function () { var u = URL.createObjectURL(b), a = document.createElement('a'); a.href = u; a.download = nombre + ext; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 4000); toast('Guardada en Descargas: ' + nombre + ext); };
          if (file && navigator.canShare && navigator.canShare({ files: [file] })) navigator.share({ files: [file], title: nombre }).catch(function (e) { if (!e || e.name !== 'AbortError') bajar(); });
          else bajar();
        };
        if (root.CompressionStream) new Response(blob.stream().pipeThrough(new CompressionStream('gzip'))).blob().then(function (b) { fin(b, '.gz'); }, function () { fin(blob, '.json'); });
        else fin(blob, '.json');
      }, function () { toast('No pude preparar la copia.'); });
    }
    function importarBase(file) {
      if (!file) return;
      file.arrayBuffer().then(function (buf) {
        var b = new Uint8Array(buf);
        if (b[0] === 0x1f && b[1] === 0x8b) {
          if (!root.DecompressionStream) throw new Error('Este navegador no puede abrir el archivo. Usá Chrome.');
          return new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).text();
        }
        return new TextDecoder().decode(b);
      }).then(function (txt) {
        var o = JSON.parse(txt);
        if (!o || o.tipo !== 'libreta-base' || !Array.isArray(o.tambos)) throw new Error('Ese archivo no es una copia de la base de tambos.');
        var nuevos = 0, act = 0, igual = 0, tareas = [];
        // las marcas de "toro en el rodeo" se suman a las que ya hay en este equipo
        if (o.toro) Object.keys(o.toro).forEach(function (k) { pobToroSet(k, true); });
        // informes de la población: las fotos que no están se suman; del móvil queda el más nuevo
        var nEj = 0;
        if (o.ej) tareas.push(ejCargar().then(function () { return Promise.all(Object.keys(o.ej).map(function (k) { var R = o.ej[k]; if (!/^pob(ej|foto):/.test(k) || !R || !R.filas) return null; var ya = EJC[k]; if (ya && (/^pobfoto:/.test(k) || ya.hecho >= R.hecho)) return null; EJC[k] = R; nEj++; return idbSet(k, R); })); }));
        o.tambos.forEach(function (t) {
          var db = o.dbs && o.dbs[t.id]; if (!db) return;
          var ex = null; TAMBOS.lista.forEach(function (x) { if (x.id === t.id) ex = x; }); if (!ex) ex = tamboPorNombre(t.nombre);
          if (ex && ex.fecha && t.fecha && ex.fecha >= t.fecha) { igual++; return; }
          if (!ex) { ex = { id: t.id, nombre: t.nombre, logo: t.logo || '' }; TAMBOS.lista.push(ex); nuevos++; } else act++;
          ex.n = t.n; ex.fuente = t.fuente; ex.fecha = t.fecha; if (!ex.logo && t.logo) ex.logo = t.logo;
          tareas.push(idbSet(dbKey(ex.id), db));
          Object.keys(o.ps || {}).forEach(function (k) { if (k.slice(-(t.id.length + 1)) === ':' + t.id) { var nk = k.slice(0, -t.id.length) + ex.id; try { if (localStorage.getItem(nk) == null) localStorage.setItem(nk, o.ps[k]); } catch (e) {} } });
        });
        return Promise.all(tareas).then(function () {
          saveTambos();
          var ir = tamboAct() && DB.animales.length ? Promise.resolve() : abrirTambo((tamboAct() || TAMBOS.lista[0]).id);
          return ir.then(function () { closeSheet(); render(); toast('Copia cargada: ' + nuevos + ' tambos nuevos, ' + act + ' actualizados' + (igual ? ', ' + igual + ' ya estaban al día' : '') + (nEj ? ', ' + nEj + ' informes de la población' : '') + '.'); if (state.pobl) pobCalc(ejAuto); });
        });
      }).catch(function (e) { toast(e && e.message ? e.message : 'No pude leer el archivo.'); });
    }

    /* ----- exportar a Excel: lista de tacto con filtro previo ----- */
    // criterios: se toma cada uno que esté completo; un animal entra si cumple cualquiera de ellos
    // listado de parches: servidas entre smin y smax días sin diagnóstico, paridas hace más de psv días sin servicio y vacías al tacto
    function xMotivosParches(a, f, hoy) {
      var m = [], cat = a.cat || 'vaca';
      if (!((cat === 'vaca' && f.ord) || (cat === 'seca' && f.sec) || (cat === 'vaquillona' && f.vaq))) return m;
      if (f.sinDesc && a.rech) return m;
      if (a.estado === 'prenada') return m;
      var serv = a.sFecha && !/^celo/i.test(a.toro || '');
      if ((f.smin > 0 || f.smax > 0) && serv && (!a.tFecha || a.tFecha < a.sFecha)) {
        var d = A.diffDays(hoy, a.sFecha);
        if ((!(f.smin > 0) || d >= f.smin) && (!(f.smax > 0) || d <= f.smax)) m.push('Servida hace ' + d + ' días' + (a.sN ? ' (' + a.sN + '° servicio)' : ''));
      }
      if (f.psv > 0 && a.pFecha && (!a.sFecha || a.sFecha <= a.pFecha)) { var p = A.diffDays(hoy, a.pFecha); if (p >= f.psv) m.push('Parida hace ' + p + ' días sin servicio'); }
      if (f.vac && (a.estado === 'vacia' || a.estado === 'ciclando' || a.estado === 'apta')) m.push('Vacía al tacto' + (a.tFecha ? ' del ' + A.fmt(a.tFecha).slice(0, 5) : '') + (a.result && !/^vac/i.test(a.result) ? ' (' + a.result + ')' : ''));
      return m;
    }
    // listado de animales: todos los de las categorías elegidas, con sus datos principales
    function tCat(a) { return enPreparto(a) ? 'Preparto' : ({ vaca: 'Ordeñe', seca: 'Seca', vaquillona: 'Vaquillona', ternera: 'Ternera' }[a.cat || 'vaca'] || ''); }
    function tServN(a) { return a.sN && a.sFecha && (!a.pFecha || a.sFecha > a.pFecha) ? a.sN : ''; }
    function tLeche(a) { return typeof (a.pr || [])[0] === 'number' ? a.pr[0] : ''; }
    function xMotivosTodos(a, f) {
      var cat = a.cat || 'vaca';
      if (!((cat === 'vaca' && f.ord) || (cat === 'seca' && f.sec) || (cat === 'vaquillona' && f.vaq) || (cat === 'ternera' && f.ter))) return [];
      if (f.soloDesc && !a.rech) return [];
      var del = delDe(a), sn = tServN(a), l = tLeche(a), m = [tCat(a)];
      if (labelOf(a) !== tCat(a)) m.push(labelOf(a));
      if (del != null) m.push(nf(del) + ' días en leche');
      if (sn) m.push(sn + '° servicio');
      if (l !== '') m.push(nf(l, 1) + ' L');
      if (a.rech) m.push('DESCARTE');
      return m;
    }
    function xMotivos(a, f, hoy, secar) {
      if (state.xmode === 'parches') return xMotivosParches(a, f, hoy);
      if (state.xmode === 'todos') return xMotivosTodos(a, f);
      var m = [], cat = a.cat || 'vaca';
      if (!((cat === 'vaca' && f.ord) || (cat === 'seca' && f.sec) || (cat === 'vaquillona' && f.vaq))) return m;
      // para venta: se toma aunque esté marcado "Excluir descartes" (la venta es justamente de descartes)
      if (f.venta && paraVenta(a)) m.push('Para venta' + (a.rech ? ': ' + (a.rechDet || a.rech) : '') + (typeof (a.pr || [])[0] === 'number' ? ', ' + nf(a.pr[0], 1) + ' L' : '') + (delDe(a) != null ? ', ' + nf(delDe(a)) + ' días en leche' : ''));
      if (f.sinDesc && a.rech) return m;
      var serv = a.sFecha && !/^celo/i.test(a.toro || '');
      if (f.sdx > 0 && a.estado !== 'prenada' && serv && (!a.tFecha || a.tFecha < a.sFecha)) { var d = A.diffDays(hoy, a.sFecha); if (d >= f.sdx) m.push('Servida hace ' + d + ' días sin diagnóstico'); }
      if (f.psv > 0 && a.pFecha && a.estado !== 'prenada' && (!a.sFecha || a.sFecha <= a.pFecha)) { var p = A.diffDays(hoy, a.pFecha); if (p >= f.psv) m.push('Parida hace ' + p + ' días sin servicio'); }
      if (f.celo && celoDe(a)) m.push('Preñada con celo posterior');
      if (f.secar && secar[a.rp]) m.push('Para secar: ' + secar[a.rp].dp + ' días al parto');
      return m;
    }
    function xFiltradas() {
      var f = state.xf, hoy = today(), secar = {};
      if (f.secar && state.xmode === 'lista') listaSecado(fechaSecado()).forEach(function (x) { secar[x.a.rp] = x; });
      var out = [];
      DB.animales.forEach(function (a) { var m = xMotivos(a, f, hoy, secar); if (m.length) out.push({ a: a, m: m }); });
      return out;
    }
    function xOpts() {
      var f = state.xf, n = xFiltradas().length;
      var chk = function (k, t) { return '<button class="fchip" data-xk="' + k + '" aria-pressed="' + !!f[k] + '">' + t + '</button>'; };
      var num = function (k, a, b) { return '<label class="xnum">' + a + ' <input type="number" inputmode="numeric" min="1" max="999" data-xn="' + k + '" value="' + (f[k] || '') + '" placeholder="–"> ' + b + '</label>'; };
      var inp = function (k) { return '<input type="number" inputmode="numeric" min="1" max="999" data-xn="' + k + '" value="' + (f[k] || '') + '" placeholder="–">'; };
      if (state.xmode === 'todos') {
        $('#xopts').innerHTML = '<p class="xlbl">Categoría</p><div class="filters">' + chk('ord', 'Vacas en ordeñe') + chk('sec', 'Secas') + chk('vaq', 'Vaquillonas') + chk('ter', 'Terneras') + '</div>' +
          '<div class="filters" style="margin-top:8px">' + chk('soloDesc', 'Solo descartes') + '</div>' +
          '<p class="cap">Columnas: caravana, trazabilidad, ubicación, categoría, último parto, días de lactancia, estado reproductivo, días desde el servicio y parto probable (preñadas y servidas), lactancia, nº de servicio, leche al último control y descarte. Ordenado por caravana.</p>' +
          '<p class="xcount"><b>' + n + '</b> ' + (n === 1 ? 'animal' : 'animales') + '</p>';
        $('#btnXok').disabled = !n; return;
      }
      if (state.xmode === 'parches') {
        $('#xopts').innerHTML = '<p class="xlbl">Categoría</p><div class="filters">' + chk('ord', 'Vacas en ordeñe') + chk('sec', 'Secas') + chk('vaq', 'Vaquillonas') + '</div>' +
          '<div class="filters" style="margin-top:8px">' + chk('sinDesc', 'Excluir descartes') + '</div>' +
          '<p class="xlbl">Incluir (lo que quede vacío no se toma)</p>' +
          '<label class="xnum">Servidas entre ' + inp('smin') + ' y ' + inp('smax') + ' días</label>' +
          num('psv', 'Paridas con más de', 'días sin servicio') +
          '<div class="filters" style="margin-top:8px">' + chk('vac', 'Vacías al tacto') + '</div>' +
          '<p class="cap">Servidas: sin tacto después del servicio. Nunca entran las preñadas.</p>' +
          '<p class="xcount"><b>' + n + '</b> ' + (n === 1 ? 'animal' : 'animales') + '</p>';
        $('#btnXok').disabled = !n; return;
      }
      $('#xopts').innerHTML = '<p class="xlbl">Categoría</p><div class="filters">' + chk('ord', 'Vacas en ordeñe') + chk('sec', 'Secas') + chk('vaq', 'Vaquillonas') + '</div>' +
        '<div class="filters" style="margin-top:8px">' + chk('sinDesc', 'Excluir descartes') + '</div>' +
        '<p class="xlbl">Incluir (lo que quede vacío no se toma)</p>' +
        num('sdx', 'Servidas con más de', 'días sin diagnóstico') +
        num('psv', 'Paridas con más de', 'días sin servicio') +
        '<div class="filters" style="margin-top:8px">' + chk('celo', 'Preñadas con celo') + chk('secar', 'Para secar por preñez') + chk('venta', 'Para venta') + '</div>' +
        (f.venta ? '<p class="cap">Para venta: ' + esc(vtaTxt()) + ' (se cambia en Tareas → Para venta).</p>' : '') +
        (f.secar ? '<p class="cap">Para secar: preñadas a ' + A.SECADO + ' días o menos del parto el ' + A.fmt(fechaSecado()) + ' (fecha de Tareas → Para secar).</p>' : '') +
        '<p class="xcount"><b>' + n + '</b> ' + (n === 1 ? 'animal' : 'animales') + '</p>';
      $('#btnXok').disabled = !n;
    }
    function xActualizarCuenta() { var n = xFiltradas().length; var c = $('#xopts .xcount'); if (c) c.innerHTML = '<b>' + n + '</b> ' + (n === 1 ? 'animal' : 'animales'); $('#btnXok').disabled = !n; }
    function xKey() { return state.xmode === 'todos' ? 'libreta:xft' : state.xmode === 'parches' ? 'libreta:xfp' : 'libreta:xf'; }
    function abrirExport(modo) {
      state.xmode = modo === 'parches' || modo === 'todos' ? modo : 'lista';
      var g = null; try { g = JSON.parse(localStorage.getItem(xKey())); } catch (e) {}
      state.xf = g || (state.xmode === 'todos' ? { ord: true, sec: true, vaq: true, ter: false, soloDesc: false } : state.xmode === 'parches' ? { ord: true, sec: false, vaq: true, sinDesc: true, smin: 18, smax: 24, psv: 45, vac: true }
        : { ord: true, sec: false, vaq: true, sinDesc: true, sdx: A.DX_MIN, psv: null, celo: false, secar: false });
      $('#sheetXTitle').textContent = state.xmode === 'todos' ? 'Listado de animales' : state.xmode === 'parches' ? 'Listado de parches' : 'Lista para revisación';
      $('#xbtns').innerHTML = '<button class="btn primary big" id="btnXok" data-a="xok">Ver lista y exportar</button><button class="btn" data-a="xcancel">Cancelar</button>';
      xOpts(); $('#sheetX').hidden = false;
    }
    function exportarTactar() {
      var parches = state.xmode === 'parches', todos = state.xmode === 'todos', etq = todos ? 'Animales' : parches ? 'Parches' : 'Lista';
      try { localStorage.setItem(xKey(), JSON.stringify(state.xf)); } catch (e) {}
      var L = xFiltradas().sort(function (x, y) { return numRp(x.a, y.a); }), ref = today();
      var fila = function (x) {
        var a = x.a, h = DB.hist ? DB.hist[a.rp] : null, ins = null, serv = a.sFecha && !/^celo/i.test(a.toro || '');
        if (h) h.ev.forEach(function (e) { if (e[1] === 'S' && e[0] === a.sFecha) ins = e[3] || null; });
        return [a.rp, a.nombre || '', a.cat === 'vaquillona' ? 'Vaquillona' : a.cat === 'seca' ? 'Seca' : 'En ordeñe', a.rod || '', x.m.join(' · '), a.pN || '', a.pFecha ? A.fmt(a.pFecha) : '',
          a.pFecha ? A.diffDays(ref, a.pFecha) : '', a.sFecha ? A.fmt(a.sFecha) : '', a.sFecha ? A.diffDays(ref, a.sFecha) : '', a.sN || '', serv ? (a.toro || '') : (a.sFecha ? 'Celo' : ''), ins || '',
          a.tFecha ? A.fmt(a.tFecha) : '', a.result || '', a.rech ? (a.rechDet || a.rech) : '', typeof (a.pr || [])[0] === 'number' ? a.pr[0] : ''];
      };
      var head = ['Caravana', 'Nombre', 'Categoría', 'Rodeo', 'Motivo', 'Lactancia', 'Último parto', 'Días en leche', 'Último servicio', 'Días desde servicio', 'Nº servicio', 'Toro', 'Inseminador', 'Último tacto', 'Resultado', 'Descarte', 'Litros último control'];
      var enc = null;
      if (todos) {
        // días desde el último servicio: en las preñadas, del servicio que la preñó (parto probable − gestación); en las servidas, del último servicio
        head = ['Caravana', 'Trazabilidad', 'Ubicación', 'Categoría', 'Último parto', 'Días de lactancia', 'Estado reproductivo', 'Días desde servicio', 'Parto probable', 'Lactancia', 'Nº servicio', 'Litros último control', 'Descarte'];
        fila = function (x) {
          var a = x.a, del = delDe(a), d = A.derive(a, ref), dS = '';
          if (a.estado === 'prenada' && d.partoProb) dS = A.diffDays(ref, A.addDays(d.partoProb, -A.GEST));
          else if (a.estado === 'servida' && a.sFecha) dS = A.diffDays(ref, a.sFecha);
          return [/^\d+$/.test(a.rp) ? +a.rp : a.rp, a.idElec || '', a.rod || '', tCat(a), a.pFecha ? A.fmt(a.pFecha) : '', del != null ? del : '', labelOf(a), dS, a.estado === 'prenada' && d.partoProb ? A.fmt(d.partoProb) : '', a.pN || '', tServN(a), tLeche(a), a.rech ? 'Sí' + ((a.rechDet || a.rech) ? ': ' + (a.rechDet || a.rech) : '') : ''];
        };
        enc = { hoja: 'Animales', titulo: 'Listado de animales', horizontal: true, anchos: [9, 17, 11, 10, 11, 10, 15, 10, 11, 9, 9, 10, 22],
          crit: [state.xf.ord && 'en ordeñe', state.xf.sec && 'secas', state.xf.vaq && 'vaquillonas', state.xf.ter && 'terneras'].filter(Boolean).join(', ').replace(/^./, function (c) { return c.toUpperCase(); }) + (state.xf.soloDesc ? ' · solo descartes' : '') };
        // la ubicación sale cuando no agrega nada (vacía o igual a la categoría en todos, como en FOSAPP: Ordeñe / Ordeñe)
        if (L.every(function (x) { var u = normNom(x.a.rod); return !u || u === normNom(tCat(x.a)); })) {
          var fila0 = fila; fila = function (x) { var r = fila0(x); r.splice(2, 1); return r; };
          head.splice(2, 1); enc.anchos.splice(2, 1);
        }
      } else if (parches) {
        // parches: solo caravana (de menor a mayor) y fecha del último servicio de la lactancia; encabezado en la fila 1
        head = ['Caravana', 'Fecha último servicio'];
        fila = function (x) { var a = x.a; return [/^\d+$/.test(a.rp) ? +a.rp : a.rp, a.sFecha && (!a.pFecha || a.sFecha > a.pFecha) ? A.fmt(a.sFecha) : '']; };
        var fp = state.xf, cp = [];
        if (fp.smin > 0 || fp.smax > 0) cp.push('Servidas ' + (fp.smin > 0 && fp.smax > 0 ? 'entre ' + fp.smin + ' y ' + fp.smax : fp.smin > 0 ? '+' + fp.smin : 'hasta ' + fp.smax) + ' días');
        if (fp.psv > 0) cp.push('Paridas +' + fp.psv + ' días sin servicio');
        if (fp.vac) cp.push('Vacías al tacto');
        // opción C (29/11/2026): solo caravanas, por grupo, 4 por renglón con una casilla para marcar el parche puesto
        enc = { hoja: 'Parches', titulo: 'Listado de parches', anchos: [3.3, 10, 4, 3.3, 10, 4, 3.3, 10, 4, 3.3, 10], crit: cp.join(' · ') + (fp.sinDesc ? ' · sin descartes' : ''),
          // un solo listado (29/11/2026), sin separar por motivo, de menor a mayor bajando por columnas
          grupos: [{ titulo: null, items: L.map(function (x) { return x.a.rp; }) }], porColumna: true };
      } else {
        // lista para revisación (opción A, 29/11/2026): una sola tabla compacta para imprimir, con encabezado y una columna en blanco para anotar el tacto
        head = ['Caravana', 'Lact', 'DEL', 'Estado', 'Servicio', 'Tacto'];
        fila = function (x) {
          var a = x.a, del = delDe(a), serv = a.sFecha && (!a.pFecha || a.sFecha > a.pFecha);
          return [/^\d+$/.test(a.rp) ? +a.rp : a.rp, a.pN || '', del != null ? del : '', estadoCorto(x.m), serv ? A.fmt(a.sFecha).slice(0, 5) : '', ''];
        };
        enc = { hoja: 'Lista', titulo: 'Lista para revisación', crit: criteriosLista(state.xf), anchos: [11, 6, 7, 26, 10, 22], anotar: 5 };
      }
      var nombre = (etq + ' ' + (PERFIL.nombre || '') + ' ' + ref).replace(/[\\/:*?"<>|]+/g, '').trim() + '.xlsx', wb = null, buf;
      enc.tambo = PERFIL.nombre || 'Tambo'; enc.fecha = A.fmt(ref); enc.n = L.length; enc.head = head; enc.filas = L.map(fila);
      buf = xlsxConEncabezado(enc);
      var file = null; try { file = new File([buf], nombre, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }); } catch (e) {}
      // CSV separado por comas (como lo lee Excel en el celular) para los teléfonos que no dejan compartir .xlsx
      var csv = '\ufeff' + [head].concat(L.map(fila)).map(function (r) { return r.map(function (v) { v = v == null ? '' : String(v); return /[,;"\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }).join(','); }).join('\r\n');
      var fcsv = null; try { fcsv = new File([csv], nombre.replace(/\.xlsx$/, '.csv'), { type: 'text/csv' }); } catch (e) {}
      state.xout = { wb: wb, blob: wb ? null : new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), file: file, csv: fcsv, nombre: nombre };
      // la lista queda a la vista y después se elige compartir o guardar
      var puedeComp = !!(navigator.share && (file || fcsv));
      $('#sheetXTitle').textContent = etq + ' · ' + L.length + (L.length === 1 ? ' animal' : ' animales');
      $('#xopts').innerHTML = '<div class="xprev">' + L.map(function (x) { return '<div><b>' + esc(x.a.rp) + '</b><span>' + esc(x.m.join(' · ')) + '</span></div>'; }).join('') + '</div>' +
        '<p class="cap">Archivo: ' + esc(nombre) + '</p>';
      $('#xbtns').innerHTML = (puedeComp ? '<button class="btn primary big" data-a="xshare">Compartir Excel (WhatsApp, mail…)</button><button class="btn" data-a="xsharecsv">Compartir como CSV (se abre con Excel)</button>' : '') +
        '<button class="btn' + (puedeComp ? '' : ' primary big') + '" data-a="xsave">Guardar Excel en el teléfono</button><button class="btn" data-a="xcancel">Cerrar</button>';
    }
    function xCompartir() {
      var o = state.xout; if (!o) return;
      var falla = function () { if (o.blob) bajarBlob(o.blob, o.nombre); else root.XLSX.writeFile(o.wb, o.nombre); toast('Este teléfono no deja compartir Excel: quedó guardado en Descargas. Podés mandarlo desde ahí o usar "Compartir como CSV".'); };
      if (!o.file || !(navigator.canShare && navigator.canShare({ files: [o.file] }))) { falla(); return; }
      navigator.share({ files: [o.file], title: o.nombre }).catch(function (e) { if (!e || e.name !== 'AbortError') falla(); });
    }
    function xCompartirCSV() {
      var o = state.xout; if (!o || !o.csv) return;
      if (navigator.canShare && navigator.canShare({ files: [o.csv] })) navigator.share({ files: [o.csv], title: o.csv.name }).catch(function (e) { if (!e || e.name !== 'AbortError') toast('No se pudo compartir. Usá "Guardar Excel en el teléfono".'); });
      else toast('Este teléfono no deja compartir archivos. Usá "Guardar Excel en el teléfono".');
    }
    function bajarBlob(blob, nombre) { var u = URL.createObjectURL(blob), l = document.createElement('a'); l.href = u; l.download = nombre; document.body.appendChild(l); l.click(); setTimeout(function () { URL.revokeObjectURL(u); l.remove(); }, 4000); }
    function xGuardar() { var o = state.xout; if (!o) return; if (o.blob) bajarBlob(o.blob, o.nombre); else root.XLSX.writeFile(o.wb, o.nombre); toast('Guardado en Descargas: ' + o.nombre); }
    /* ----- planilla de tacto (modo veterinario): las vacas en ordeñe por caravana, en tres columnas para imprimir y anotar en el corral.
       Preñada: fecha probable de parto · servida: PARCHE (menos de 35 días) o REVISAR (35 o más) con los días de servida ·
       con tacto sin preñez y sin servicio después: el resultado con los días de parida · sin servicio ni tacto: PARIDA con los días de parida ·
       descarte programado: DESCARTE. Se arma un .xlsx a mano (con formato: caravana en negrita, anchos, saltos de página). ----- */
    var PLT_FILAS = 45, PLT_LTS = 14, PLT_PARIDA = 30;
    // preñada con celo o servicio después del tacto que la dio preñada: alerta (en las dos planillas)
    function prenConEvento(a) {
      if (a.estado !== 'prenada' || !a.tFecha) return null;
      var h = DB.hist ? DB.hist[a.rp] : null, ult = null; if (!h) return null;
      h.ev.forEach(function (e) { if (e[0] > a.tFecha && (e[1] === 'S' || e[1] === 'C')) ult = e; });
      return ult;
    }
    /* devuelve [texto, número, alerta] o null si la vaca no va (planilla simple: sin preñadas, descartes ni paridas de menos de 30 días;
       de las preñadas solo las que tienen celo o servicio después del tacto y las que hay que secar, por fecha o con menos de 14 litros) */
    function planillaFila(a, ref, simple, secar) {
      var dl = a.pFecha ? A.diffDays(ref, a.pFecha) : '';
      var ev = prenConEvento(a);
      if (ev && simple && !a.rech) { var lt0 = (a.pr || [])[0]; if ((secar && secar[a.rp]) || (typeof lt0 === 'number' && lt0 < secLts())) return [ev[1] === 'S' ? 'SECAR+SERV' : 'SECAR+CELO', A.diffDays(ref, ev[0]), true]; }
      if (ev && !(simple && a.rech)) return [ev[1] === 'S' ? 'PREÑ+SERV' : 'PREÑ+CELO', A.diffDays(ref, ev[0]), true];
      if (a.rech) return simple ? null : ['DESCARTE', ''];
      if (a.estado === 'prenada') {
        var pp = A.derive(a, ref).partoProb || a.partoProb;
        if (simple) {
          if (secar && secar[a.rp]) return ['SECAR', secar[a.rp].dp];
          var lt = (a.pr || [])[0]; if (typeof lt === 'number' && lt < secLts()) return ['SECAR LTS', Math.round(lt * 10) / 10];
          return null;
        }
        return [pp ? pp.slice(8, 10) + '-' + pp.slice(5, 7) + '-' + pp.slice(2, 4) : 'Preñada', ''];
      }
      if (/^a/i.test(a.r1 || '') && dl !== '' && dl <= 30) return ['ABORTO', dl];
      if (a.estado === 'servida' && a.sFecha) { var ds = A.diffDays(ref, a.sFecha); return [ds >= A.DX_MIN ? 'REVISAR' : 'PARCHE', ds]; }
      if (a.result && a.tFecha && (!a.pFecha || a.tFecha >= a.pFecha)) return [a.result, dl];
      if (simple && dl !== '' && dl < PLT_PARIDA) return null;
      return ['PARIDA', dl];
    }
    /* Último tacto de vacas (el mismo para el Panel y Voy mañana): último día con al menos 5 vacas en ordeñe tactadas
       (no cuentan vaquillonas, secas ni diagnósticos sueltos como un aborto cargado en la tabla de tactos). */
    function ultTactoVacas(ref) {
      var TMIN = 5, porDia = {}, ut = null;
      DB.animales.forEach(function (a) {
        var h = DB.hist[a.rp]; if (!h || !h.ta) return;
        h.ta.forEach(function (t) {
          if (t[0] > ref) return;
          var lp = null; (h.pa || []).forEach(function (p) { if (p[0] < t[0]) lp = p; });
          if (!lp || (lp[5] && lp[5] <= t[0])) return; // sin parto (vaquillona) o ya secada
          porDia[t[0]] = (porDia[t[0]] || 0) + 1;
        });
      });
      Object.keys(porDia).forEach(function (d) { if (porDia[d] >= TMIN && (!ut || d > ut)) ut = d; });
      return { f: ut, n: ut ? porDia[ut] : null };
    }
    /* ----- Yo te ayudo: arma el trabajo con lo que ya está en la base. Dos ayudas:
       · Programar secados / Entradas a preparto: el productor toca en el almanaque los días; la app reparte las preñadas cuyo día
         ideal (parto probable − días de seca o de preparto) cae en el mes: cada una va al último día marcado que todavía le deja
         esos días antes del parto; si ninguno se los deja, va al primero (en rojo). Amarillo: más de 15 (secado) o 7 (preparto) días de más.
       Los días marcados quedan guardados por tambo y mes. ----- */
    var AYU_DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
    var AYU = {
      secar: { t: 'Programar secados', s: 'Repartí los secados del mes en los días que elijas', lead: function () { return ayuSecR()[1]; }, min: function () { return ayuSecR()[0]; }, max: function () { return ayuSecR()[1]; }, rango: true, sug: true, u: 'de seca', vb: 'al secado', k: 'ayusec',
        ok: function (a) { return a.cat === 'vaca' || !a.cat; } },
      pre: { t: 'Entradas a preparto', s: 'Qué vacas y vaquillonas entran al preparto cada día', lead: function () { return A.PREPARTO; }, min: function () { return 20; }, max: function () { return A.PREPARTO; }, antes: true, sug: true, u: 'de preparto', vb: 'al preparto', k: 'ayupre',
        ok: function (a) { return a.cat === 'vaca' || a.cat === 'seca' || a.cat === 'vaquillona' || !a.cat; } }
    };
    var AYU_ALTA = 22, AYU_MAXSECA = 90, AYU_CTRL = 45;
    // reglas propias de Programar secados (no dependen de Para secar): seca óptima y litros para adelantar, guardadas por tambo
    var AYU_RANGOS = { '45': [45, 50], '50': [50, 60], '60': [60, 70] }, AYU_LITROS = [8, 10, 12, 14, 15];
    function ayuSecR() { return AYU_RANGOS[getP('ayusecr')] || AYU_RANGOS['50']; }
    function ayuBaja() { var v = parseInt(getP('ayubaja'), 10); return AYU_LITROS.indexOf(v) >= 0 ? v : 14; }
    function ayuReglasHTML() {
      var R = ayuSecR(), B = ayuBaja();
      return '<div class="ayreg"><p class="cap">Seca óptima</p><div class="rcut">' + ['45', '50', '60'].map(function (k) { var x = AYU_RANGOS[k]; return '<button class="fchip" data-ayur="' + k + '" aria-pressed="' + (x === R) + '">' + x[0] + ' a ' + x[1] + ' d</button>'; }).join('') + '</div>' +
        '<p class="cap">Adelantar las de menos de</p><div class="rcut">' + AYU_LITROS.map(function (v) { return '<button class="fchip" data-ayul="' + v + '" aria-pressed="' + (v === B) + '">' + v + ' L</button>'; }).join('') + '</div></div>';
    }
    function ayuDia(f) { var d = AYU_DIAS[new Date(f + 'T12:00:00').getDay()]; return d.charAt(0).toUpperCase() + d.slice(1) + ' ' + A.fmt(f).slice(0, 5); }
    function ayuMesN(o) { var d = new Date(today().slice(0, 7) + '-15T12:00:00'); d.setMonth(d.getMonth() + o); return d.getFullYear() + '-' + (d.getMonth() < 9 ? '0' : '') + (d.getMonth() + 1); }
    function ayuMes() {
      var hoy = today(), o = state.ayuOff || 0, m = ayuMesN(o);
      var ult = new Date(+m.slice(0, 4), +m.slice(5, 7), 0).getDate();
      return { m: m, ini: o ? m + '-01' : hoy, fin: m + '-' + (ult < 10 ? '0' : '') + ult, ult: ult };
    }
    function ayuFechas(k, m) { var v = []; try { v = JSON.parse(getP(k + ':' + m) || '[]'); } catch (e) {} return (v || []).filter(function (d) { return typeof d === 'string' && d.slice(0, 7) === m; }).sort(); }
    // el reparto se hace con los días marcados de todos los meses juntos (de dos meses atrás a dos adelante): una vaca que se secó
    // (o entró al preparto) en una tanda de diciembre ya no aparece en enero, y una de principios de enero puede ir a la última
    // tanda de diciembre si ahí le quedan los días justos. Los días ya pasados cuentan como hechos.
    function ayuDatos(C) {
      var M = ayuMes(), hoy = today(), L = C.lead(), mn = C.min(), mx = C.max(), F = [], vacas = [];
      [-2, -1, 0, 1, 2].forEach(function (o) { F = F.concat(ayuFechas(C.k, ayuMesN(o))); });
      F.sort();
      var fin2 = ayuMesN(2) + '-31';
      DB.animales.forEach(function (a) {
        // los descartes preñados también entran (mientras estén en el tambo hay que secarlos y llevarlos al preparto)
        if (a.estado !== 'prenada' || !C.ok(a)) return;
        // las que ya están secas no se vuelven a secar
        if (C === AYU.secar && a.cat === 'seca') return;
        var P = A.derive(a, hoy).partoProb; if (!P || A.diffDays(P, hoy) < 0) return;
        var ideal = A.addDays(P, -L), x = { a: a, P: P, ideal: ideal };
        // secado con la leche del último control (si es de los últimos 45 días): menos de 14 litros → se puede adelantar hasta
        // 90 días antes del parto (su mes pasa a ser el del primer día posible); más de 22 litros → lo más tarde dentro del rango
        if (C.rango) {
          var c = ctLac(a), u = c.length ? c[c.length - 1] : null;
          if (u && A.diffDays(hoy, u[0]) <= AYU_CTRL) {
            x.lt = u[1];
            if (u[1] < ayuBaja()) { x.baja = true; var e = A.addDays(P, -AYU_MAXSECA); x.ideal = e < hoy ? hoy : e; if (x.ideal > ideal) x.ideal = ideal; }
            else if (u[1] > AYU_ALTA) x.alta = true;
          }
        }
        if (x.ideal > fin2) return;
        vacas.push(x);
      });
      var T = {}; F.forEach(function (d) { T[d] = { d: d, v: [] }; });
      vacas.forEach(function (x) {
        var t = null, im = x.ideal.slice(0, 7);
        // -1) un día ya pasado que le dejaba los días (o hasta 15 de más; leche baja hasta 90): ese día ya se secó, queda ahí
        if (C === AYU.secar) F.forEach(function (d) { var n = A.diffDays(x.P, d); if (d < hoy && n >= mn && n <= (x.baja ? AYU_MAXSECA : mx + 15)) t = d; });
        // 0) leche baja: el primer día desde que puede secarse que le deje entre el mínimo y 90 días
        if (x.baja) F.forEach(function (d) { var n = A.diffDays(x.P, d); if (!t && d >= x.ideal && n >= mn && n <= AYU_MAXSECA) t = d; });
        // 1) un día que le deje los días justos (en cualquier mes). Secado: el que la deja más cerca del medio del rango (p.ej. 55 días en 50 a 60); preparto: el primero (entra antes)
        var mid = (mn + mx) / 2;
        if (!t) F.forEach(function (d) { var n = A.diffDays(x.P, d); if (n >= mn && n <= mx && (!t || (!C.antes && Math.abs(n - mid) <= Math.abs(A.diffDays(x.P, t) - mid)))) t = d; });
        // 2) si ningún día le deja el rango: va al primer día marcado (desde hoy) que ya le queda corto, en rojo, para que se vea y
        //    se pueda marcar un día antes que la traiga. Si todos los días marcados le quedan largos, queda sin día (con sugerido)
        if (!t) F.forEach(function (d) { if (!t && d >= hoy && A.diffDays(x.P, d) < mn) t = d; });
        if (!t) return;
        x.d = t; x.n = A.diffDays(x.P, t); T[t].v.push(x);
      });
      var TM = F.filter(function (d) { return d.slice(0, 7) === M.m; }).map(function (d) { T[d].v.sort(function (x, y) { return numRp(x.a, y.a); }); return T[d]; });
      // las del mes: día ideal en el mes (el mes en curso suma las atrasadas); sin día todavía: las que no quedaron en ninguna tanda
      var delMes = vacas.filter(function (x) { return x.ideal <= M.fin && (state.ayuOff ? x.ideal >= M.m + '-01' : true); });
      var sinDia = delMes.filter(function (x) { return !x.d; }).length;
      var otroMes = delMes.filter(function (x) { return x.d && x.d.slice(0, 7) !== M.m; }).length;
      // días sugeridos (solo secado): la menor cantidad de días del mes con los que todas las vacas del mes que todavía no tienen
      // un día dentro del rango queden secadas entre el mínimo y el máximo (p.ej. 50 a 60 días antes del parto)
      var sug = [], difer = 0;
      if (C.sug) {
        var hoyM = M.ini, W = [];
        var bajas = [];
        // también las que quedaron en rojo en una tanda de este mes aunque su día ideal sea del mes anterior: se les sugiere un día
        delMes.concat(vacas.filter(function (x) { return delMes.indexOf(x) < 0 && x.d && x.d.slice(0, 7) === M.m && x.n < mn; })).forEach(function (x) {
          // ya tiene un día elegido que no la deja corta (aunque quede con algunos días de más, en amarillo): no se le sugiere otro
          if (x.d && x.n >= mn) return;
          if (x.baja && C.rango) { bajas.push(x); return; }
          var a0 = A.addDays(x.P, -mx), b0 = A.addDays(x.P, -mn);
          if (a0 < hoyM) a0 = hoyM; if (b0 > M.fin) b0 = M.fin;
          // atrasada (ya no llega al mínimo) sin ningún día marcado por delante: se le sugiere un día lo antes posible
          if (a0 > b0 && A.addDays(x.P, -mn) < hoyM) { b0 = A.addDays(hoyM, 7); if (b0 > M.fin) b0 = M.fin; }
          if (a0 > b0) return;
          W.push([a0, b0]);
        });
        W.sort(function (u, v) { return u[1] < v[1] ? -1 : u[1] > v[1] ? 1 : 0; });
        var cur = null;
        W.forEach(function (w) {
          if (cur && w[0] <= cur.d) { cur.n++; if (w[0] > cur.ini) cur.ini = w[0]; return; }
          cur = { d: w[1], n: 1, ini: w[0] }; sug.push(cur);
        });
        // secado: cada día sugerido va al medio del tramo que sirve a todo su grupo (una vaca sola queda con 55 días en 50 a 60)
        if (!C.antes) sug.forEach(function (g) { g.d = A.addDays(g.ini, Math.floor(A.diffDays(g.d, g.ini) / 2)); });
        // preparto: cada día sugerido se corre lo más temprano posible sin dejar afuera a ninguna (entran con más días)
        if (C.antes) sug.forEach(function (g) { g.d = g.ini; });
        // las de leche baja: el día más temprano (sugerido o ya elegido) que les sirva; si no hay, un día nuevo lo antes posible
        // (también las de leche baja de meses anteriores que quedaron sin día y todavía pueden secarse en este mes)
        if (C.rango) vacas.forEach(function (x) { if (x.baja && !x.d && x.ideal < M.m + '-01' && A.addDays(x.P, -mn) >= M.ini) bajas.push(x); });
        var nuevos = [];
        bajas.sort(function (u, v) { return u.ideal < v.ideal ? -1 : u.ideal > v.ideal ? 1 : 0; }).forEach(function (x) {
          var a0 = x.ideal < M.ini ? M.ini : x.ideal, bR = A.addDays(x.P, -mn), b0 = bR > M.fin ? M.fin : bR; if (a0 > b0) return;
          var g = sug.filter(function (y) { return y.d >= a0 && y.d <= b0; }).sort(function (u, v) { return u.d < v.d ? -1 : 1; })[0];
          if (g) { g.n++; if (g.v) g.v.push(x); return; }
          g = { d: a0, n: 1, v: [x], sigue: bR > M.fin }; sug.push(g); nuevos.push(g); sug.sort(function (u, v) { return u.d < v.d ? -1 : 1; });
        });
        // un día nuevo para una sola vaca de leche baja que también puede secarse el mes que viene: no se propone; pasa al mes siguiente
        nuevos.forEach(function (g) { if (g.n === 1 && g.sigue) { difer++; sug.splice(sug.indexOf(g), 1); } });
        sug = sug.filter(function (g) { return F.indexOf(g.d) < 0; });
      }
      return { M: M, T: TM, vacas: delMes, sinDia: Math.max(0, sinDia - difer), otroMes: otroMes, difer: difer, L: L, sug: sug };
    }
    function ayuMesesHTML() {
      return '<div class="ayums">' + [0, 1, 2].map(function (o) { var n = MESL[+ayuMesN(o).slice(5, 7) - 1]; return '<button class="fchip plain" data-ayum="' + o + '" aria-pressed="' + ((state.ayuOff || 0) === o) + '">' + n.charAt(0).toUpperCase() + n.slice(1) + '</button>'; }).join('') + '</div>';
    }
    // almanaque del mes: lab(f) devuelve null (día común) o { c: clase, s: texto chico }
    function ayuCalHTML(M, lab) {
      var hoy = today(), mesN = MESL[+M.m.slice(5, 7) - 1], off = (new Date(M.m + '-01T12:00:00').getDay() + 6) % 7;
      var cal = '<div class="aycal">' + ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map(function (x) { return '<span class="dw">' + x + '</span>'; }).join('');
      for (var i = 0; i < off; i++) cal += '<span></span>';
      for (var d = 1; d <= M.ult; d++) {
        var f = M.m + '-' + (d < 10 ? '0' : '') + d, l = lab(f);
        if (f < M.ini) cal += '<span class="pas' + (l && l.c ? ' ' + l.c : '') + '">' + d + (l && l.s != null ? '<small>' + l.s + '</small>' : '') + '</span>';
        else cal += '<button class="ayd' + (l ? ' ' + l.c : '') + (f === hoy ? ' hoy' : '') + '" data-ayud="' + f + '">' + d + (l && l.s != null ? '<small>' + l.s + '</small>' : '') + '</button>';
      }
      return '<section class="card aycard"><h2 class="aymt">' + mesN.charAt(0).toUpperCase() + mesN.slice(1) + ' ' + M.m.slice(0, 4) + '</h2>' + cal + '</div></section>';
    }
    var AYU_FLECHA = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    var AYU_ENV = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 4v11M7.5 8.5L12 4l4.5 4.5M5 14v5h14v-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    function ayuHTML() {
      var volver = '<button class="backbtn" data-a="ayucerrar"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>Volver</button>';
      var k = state.ayu;
      if (!AYU[k]) return '<div class="ayu">' + volver + '<h1 class="ptitle">Yo te ayudo</h1><p class="secnote">La app arma el trabajo con los datos del tambo.</p>' +
        ['secar', 'pre'].map(function (x) { return '<button class="ayuop" data-ayuk="' + x + '"><span><b>' + AYU[x].t + '</b><small>' + AYU[x].s + '</small></span>' + AYU_FLECHA + '</button>'; }).join('') + '</div>';
      var C = AYU[k], D = ayuDatos(C), M = D.M, L = D.L, mesN = MESL[+M.m.slice(5, 7) - 1], cnt = {};
      D.T.forEach(function (t) { cnt[t.d] = t.v.length; });
      var MN = C.min(), MX = C.max(), col = function (n) { return n < MN ? 'r' : n > MX ? 'a' : 'v'; };
      var h = '<div class="ayu">' + volver + '<h1 class="ptitle">' + C.t + '</h1>' + ayuMesesHTML() + (k === 'secar' ? ayuReglasHTML() : '') +
        '<p class="secnote">' + D.vacas.length + (D.vacas.length === 1 ? ' preñada llega ' : ' preñadas llegan ') + C.vb + ' en ' + mesN + ' (de ' + C.min() + ' a ' + C.max() + ' días del parto). Tocá en el almanaque los días; tocá de nuevo para sacarlo.</p>' +
        ayuCalHTML(M, function (f) { if (cnt[f] != null) return { c: 'on', s: cnt[f] + ' v' }; var g = D.sug.filter(function (y) { return y.d === f; })[0]; return g ? { c: 'sug', s: g.n + ' v' } : null; });
      if (D.sug.length) h += '<p class="cap aysugl"><i></i>Sugerido: con estos días todas quedan de ' + MN + ' a ' + MX + ' días ' + C.u + (C.rango ? '; las de menos de ' + ayuBaja() + ' litros, lo antes posible (hasta ' + AYU_MAXSECA + ' días); las de más de ' + AYU_ALTA + ' litros, lo más tarde' : '') + '</p><button class="btn ayusug" data-a="ayusug">Usar los días sugeridos</button>';
      if (D.otroMes || D.sinDia || D.difer) h += '<p class="cap ayinfo">' + [D.otroMes ? D.otroMes + ' ya ' + (D.otroMes === 1 ? 'quedó' : 'quedaron') + ' en una tanda de otro mes' : '', D.difer ? D.difer + ' de leche baja ' + (D.difer === 1 ? 'pasa' : 'pasan') + ' a la primera tanda del mes que viene' : '', D.sinDia ? '<b>' + D.sinDia + ' sin día todavía</b>' : ''].filter(Boolean).join(' · ') + '</p>';
      if (!D.T.length) h += '<p class="hint">' + (D.vacas.length ? 'Marcá en el almanaque los días y la app reparte las vacas.' : 'No hay preñadas que lleguen ' + C.vb + ' en ' + mesN + '.') + '</p>';
      D.T.forEach(function (t) {
        var ns = t.v.map(function (x) { return x.n; }), mn = Math.min.apply(null, ns), mx = Math.max.apply(null, ns), nr = ns.filter(function (n) { return n < MN; }).length;
        h += '<section class="card aytan' + (t.d < today() ? ' hecha' : '') + '">' + (t.v.length ? '<button class="shic" data-a="ayuenv" data-d="' + t.d + '" aria-label="Enviar por WhatsApp" title="Enviar por WhatsApp"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 3v12M7 8l5-5 5 5M5 14v5h14v-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' : '') + '<div class="ayth"><h2>' + ayuDia(t.d) + (t.d < today() ? ' <small class="ayhecha">ya pasó</small>' : '') + '</h2><span class="count">' + t.v.length + (t.v.length === 1 ? ' animal' : ' animales') + '</span></div>' +
          (t.v.length ? '<p class="cap">' + (mn === mx ? mn : mn + ' a ' + mx) + ' días ' + C.u + (nr ? ' · <b class="ayr">' + nr + ' con menos de ' + MN + '</b>' : '') + '</p><div class="aychips">' +
            t.v.map(function (x) { var pt = k === 'secar' && postTacto(x.a), cl = x.baja && x.n >= MN && x.n <= AYU_MAXSECA ? 'lb' : col(x.n); return '<button class="aych ' + cl + (pt ? ' alr' : '') + '" data-rp="' + esc(x.a.rp) + '"><b>' + esc(x.a.rp) + '</b><small>' + (x.a.cat === 'vaquillona' ? 'vaq · ' : '') + (x.a.rech ? 'desc · ' : '') + x.n + ' d' + (x.lt != null ? ' · ' + nf(x.lt, 0) + ' L' : '') + '</small></button>'; }).join('') + '</div>'
            : '<p class="cap">Ningún animal para este día.</p>') + '</section>';
      });
      if (D.T.length) h += '<p class="cap ayley"><i class="v"></i>' + MN + ' a ' + MX + ' días <i class="a"></i>más de ' + MX + ' <i class="r"></i>menos de ' + MN + (k === 'secar' ? ' <i class="lb"></i>menos de ' + ayuBaja() + ' L (se adelanta) <i class="x"></i>preñada + celo o servicio' : '') + '</p>';
      return h + '</div>';
    }
    function ayuToggle(f) {
      var C = AYU[state.ayu]; if (!C) return;
      var M = ayuMes(), F = ayuFechas(C.k, M.m), i = F.indexOf(f);
      if (i >= 0) F.splice(i, 1); else F.push(f);
      setP(C.k + ':' + M.m, JSON.stringify(F.sort())); render();
    }
    function ayuUsarSug() {
      var C = AYU[state.ayu]; if (!C) return;
      var M = ayuMes(), F = ayuFechas(C.k, M.m);
      ayuDatos(C).sug.forEach(function (g) { if (F.indexOf(g.d) < 0) F.push(g.d); });
      setP(C.k + ':' + M.m, JSON.stringify(F.sort())); render();
    }
    function ayuEnviar(dia) {
      var k = state.ayu, txt;
      {
        var C = AYU[k]; if (!C) return; var D = ayuDatos(C);
        txt = '*' + C.t + (PERFIL.nombre ? ' — ' + PERFIL.nombre : '') + '*\n' + 'De ' + C.min() + ' a ' + C.max() + ' días del parto\n' +
          D.T.filter(function (t) { return !dia || t.d === dia; }).map(function (t) {
            return '\n*' + ayuDia(t.d) + '* · ' + t.v.length + (t.v.length === 1 ? ' animal' : ' animales') + '\n' +
              t.v.map(function (x) { var pt = k === 'secar' && postTacto(x.a); return x.a.rp + (x.a.cat === 'vaquillona' ? ' (vaq.)' : '') + (x.a.rech ? ' (desc.)' : '') + ' · ' + x.n + ' días ' + C.u + (x.lt != null ? ' · ' + nf(x.lt, 0) + ' L' : '') + (x.n < C.min() ? ' ⚠' : '') + (pt ? ' · ⚠ ' + (pt[1] === 'S' ? 'preñada + servicio' : 'preñada + celo') : ''); }).join('\n');
          }).join('\n');
      }
      txt += '\n\nDr. Mauro Torterolo';
      if (navigator.share) navigator.share({ text: txt }).catch(function () {});
      else window.open('https://wa.me/?text=' + encodeURIComponent(txt), '_blank');
    }
    /* ----- Voy mañana (modo veterinario): lo que hay que ver en la visita de mañana, en cuatro cuadros + leche y próximos 30 días.
       Todo calculado a la fecha de la visita (mañana). Sin descartes. A tocar: vacas en ordeñe servidas hace 35 días o más,
       vacías o con tacto sin preñez sin servicio después, y preñadas con celo o servicio después del tacto.
       A liberar: vacas en ordeñe paridas hace 30 días o más, sin servicio ni tacto. ----- */
    function voyDatos() {
      var ref = A.addDays(today(), 1), L = DB.animales, R = { ref: ref, tocar: [], liberar: [], vaq: [], atras: [], repe: [], secar: [], partos: [] };
      L.forEach(function (a) {
        var dl = a.pFecha ? A.diffDays(ref, a.pFecha) : null;
        // partos atrasados: también las de descarte (es un dato a corregir en el programa)
        var pa = partoAtrasado(a); if (pa) R.atras.push({ a: a, t: 'Parto atrasado', d: pa.d, u: 'días' });
        if (a.rech) return;
        if (a.cat === 'vaca') {
          var ev = prenConEvento(a);
          if (ev) R.tocar.push({ a: a, k: 'pren', t: ev[1] === 'S' ? 'Preñada + servicio' : 'Preñada + celo', d: A.diffDays(ref, ev[0]), u: 'días', al: true });
          else if (a.estado === 'servida' && a.sFecha) { var ds = A.diffDays(ref, a.sFecha); if (ds >= A.DX_MIN) R.tocar.push({ a: a, k: 'serv', t: 'Servida · diagnóstico de preñez', d: ds, u: 'días de servida' }); }
          else if (a.estado !== 'prenada' && a.result && a.tFecha && (!a.pFecha || a.tFecha >= a.pFecha)) R.tocar.push({ a: a, k: 'vac', t: a.result + ' · sin servicio', d: dl, u: 'días de parida' });
          else if (a.estado !== 'prenada' && dl != null && dl >= PLT_PARIDA) R.liberar.push({ a: a, t: 'Parida', d: dl, u: 'días de parida' });
        }
        if (a.cat === 'vaquillona' && a.estado === 'servida' && a.sFecha) { var dv = A.diffDays(ref, a.sFecha); if (dv >= A.DX_MIN) R.vaq.push({ a: a, t: 'Servida', d: dv, u: 'días de servida' }); }
        if (repetidora(a) && a.cat === 'vaca') R.repe.push({ a: a, t: 'Repetidora', d: a.sN, u: 'servicios' });
        if (a.estado === 'prenada') {
          var pp = A.derive(a, ref).partoProb || a.partoProb; if (!pp) return;
          var dp = A.diffDays(pp, ref);
          if (dp >= 0 && dp <= 30) R.partos.push({ a: a, t: 'Parto probable ' + A.fmt(pp), d: dp, u: 'días' });
          if (a.cat === 'vaca') { var dsec = dp - A.SECADO; if (dsec >= 0 && dsec <= 30) R.secar.push({ a: a, t: 'Secar el ' + A.fmt(A.addDays(ref, dsec)), d: dsec, u: 'días' }); }
        }
      });
      var ord = function (x, y) { return y.d - x.d; };
      ['tocar', 'liberar', 'vaq', 'atras', 'repe'].forEach(function (k) { R[k].sort(ord); });
      // a tocar: primero las servidas (diagnóstico de preñez), después las vacías sin servicio, al final preñadas con celo o servicio
      var KO = { serv: 0, vac: 1, pren: 2 }; R.tocar.sort(function (x, y) { return KO[x.k] - KO[y.k] || y.d - x.d; });
      R.nServ = R.tocar.filter(function (x) { return x.k === 'serv'; }).length; R.nVac = R.tocar.filter(function (x) { return x.k === 'vac'; }).length; R.nPren = R.tocar.length - R.nServ - R.nVac;
      R.secar.sort(function (x, y) { return x.d - y.d; }); R.partos.sort(function (x, y) { return x.d - y.d; });
      return R;
    }
    var VOY_T = { tocar: 'Vacas a tocar', liberar: 'Vacas a liberar', vaq: 'Vaquillonas a tocar', alertas: 'Alertas', prox: 'Próximos 30 días' };
    function voyHTML() {
      var R = voyDatos(), DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
      var dsem = DIAS[new Date(R.ref + 'T12:00:00').getDay()];
      var ult = ultTactoVacas(today()).f || '0000';
      var volver = '<button class="backbtn" data-a="voycerrar"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>Volver</button>';
      if (state.voyLista) {
        var k = state.voyLista, items = k === 'alertas' ? R.atras.concat(R.repe) : k === 'prox' ? R.secar.concat(R.partos) : R[k];
        return '<div class="voy">' + volver + '<h1 class="ptitle">' + VOY_T[k] + '</h1><p class="voysub">' + items.length + (items.length === 1 ? ' animal' : ' animales') + ' · a la fecha de la visita, ' + A.fmt(R.ref) + '</p>' +
          (items.length ? '<div class="list">' + items.map(function (x) { return rowHTML(x.a, { right: '<span class="when' + (x.al ? ' late' : '') + '">' + (x.d != null ? x.d + ' ' + (x.u || '') : '') + '</span>', sub: esc(x.t) }); }).join('') + '</div>' : '<p class="hint">No hay animales en esta lista.</p>') + '</div>';
      }
      var c = function (cls, k, n, l, s) { return '<button class="vt ' + cls + '" data-voy="' + k + '"><svg class="vch" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg><b>' + n + '</b><span><em>' + l + '</em><small>' + s + '</small></span></button>'; };
      var nAl = R.atras.length + R.repe.length;
      var al = [R.atras.length ? R.atras.length + (R.atras.length === 1 ? ' parto atrasado' : ' partos atrasados') : '', R.repe.length ? R.repe.length + (R.repe.length === 1 ? ' repetidora' : ' repetidoras') : ''].filter(Boolean).join(' · ') || 'Sin alertas';
      var P = panelOK() ? panelDatos() : null, le = P && P.le, d4 = le && le.prev ? (le.v / le.prev - 1) * 100 : null;
      return '<div class="voy">' + volver + '<h1 class="ptitle">Voy mañana</h1><p class="voysub">' + dsem.replace(/^./, function (x) { return x.toUpperCase(); }) + ' ' + A.fmt(R.ref).slice(0, 5) + (ult > '0000' ? ' · último tacto hace ' + A.diffDays(R.ref, ult) + ' días' : '') + '</p>' +
        // cuadro principal a lo ancho: el número grande es a tocar por preñez; a la derecha, sin servicio, preñadas con celo y total
        '<button class="vhero" data-voy="tocar"><span class="vh1"><b>' + R.nServ + '</b><em>A tocar por preñez</em><small>servidas +' + A.DX_MIN + ' días</small></span><span class="vh2">' +
          '<span><b>' + R.nVac + '</b> sin servicio</span>' + (R.nPren ? '<span><b>' + R.nPren + '</b> preñ. con celo</span>' : '') + '<span class="vtot"><b>' + R.tocar.length + '</b> en total</span></span>' +
          '<svg class="vch" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' +
        '<div class="vg">' + c('b', 'liberar', R.liberar.length, 'A liberar', 'paridas +' + PLT_PARIDA + ' días') + c('c', 'vaq', R.vaq.length, 'Vaquillonas', 'a tocar') + '</div>' +
        '<button class="valert' + (nAl ? '' : ' ok') + '" data-voy="alertas"><b>' + nAl + '</b><span><em>Alertas</em><small>' + al + '</small></span><svg class="vch" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg></button>' +
        (le ? '<button class="vf" data-a="voyleche"><span>Leche por vaca <b>' + nf(le.v, 1) + ' L</b></span>' + (d4 != null ? '<span class="' + (d4 < 0 ? 'dn' : 'up') + '">' + (d4 < 0 ? '▼ ' : '▲ +') + nf(Math.abs(d4), 0) + '% vs ' + le.mes + ' ' + (le.anio - 1) + '</span>' : '') + '</button>' : '') +
        '<button class="vf" data-voy="prox"><span>Próximos 30 días</span><span><b>' + R.secar.length + '</b> ' + (R.secar.length === 1 ? 'secado' : 'secados') + ' · <b>' + R.partos.length + '</b> ' + (R.partos.length === 1 ? 'parto' : 'partos') + '</span></button>' +
        (function () { var P = sanPlan(), T = P ? P.items.filter(function (it) { return it.t === 'tac'; }) : []; return T.length ? '<div class="vf vsan"><span>En el tacto, a las que den preñadas</span><span><b>' + esc(T.map(function (it) { return it.n.replace(/^Confirmaci[oó]n de preñez:\s*/i, ''); }).join(' · ')) + '</b></span></div>' : ''; })() +
        '<button class="btn primary big vbtn xbtn" data-a="voyplanilla">' + xlsIco(26) + 'Planilla de tacto para mañana</button></div>';
    }
    // refV: fecha a la que se calcula (Voy mañana la pide para mañana; desde Tareas, hoy)
    function planillaElegir(refV) {
      state.pltRef = refV || null;
      $('#sheetXTitle').textContent = 'Planilla de tacto' + (refV ? ' para el ' + A.fmt(refV) : '');
      $('#xopts').innerHTML = '<p class="cap" style="margin:0 0 6px">Vacas en ordeñe por caravana, en tres columnas para imprimir y anotar en el corral.</p>' +
        '<p class="cap"><b>Completa:</b> todas las vacas en ordeñe. <b>Para bastón:</b> ID de trazabilidad (858 0000 + los 8 números del ID electrónico), caravana y lo que dice la planilla completa, para cargar en el lector. <b>Simple:</b> sin preñadas, descartes ni paridas de menos de ' + PLT_PARIDA + ' días; de las preñadas solo van las que hay que secar (a ' + A.SECADO + ' días o menos del parto el día del tacto, o con menos de ' + secLts() + ' litros) y las que tienen celo o servicio después del tacto, que salen marcadas en rojo.</p>';
      $('#xbtns').innerHTML = '<button class="btn primary big" data-a="plt" data-m="simple">Planilla simple</button><button class="btn big" data-a="plt" data-m="completa">Planilla completa</button><button class="btn big" data-a="plt" data-m="baston">Planilla para bastón</button><button class="btn" data-a="xcancel">Cancelar</button>';
      $('#sheetX').hidden = false;
    }
    function crc32(u) { var c, t = crc32.t; if (!t) { t = crc32.t = []; for (var n = 0; n < 256; n++) { c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } } c = 0xFFFFFFFF; for (var i = 0; i < u.length; i++) c = t[(c ^ u[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
    // zip sin comprimir (alcanza para un .xlsx chico)
    function zipStore(files) {
      var enc = new TextEncoder(), partes = [], cd = [], off = 0;
      var le = function (n, b) { var a = []; for (var i = 0; i < b; i++) a.push((n >>> (8 * i)) & 255); return a; };
      files.forEach(function (f) {
        var nm = enc.encode(f[0]), d = enc.encode(f[1]), crc = crc32(d);
        var h = [].concat([0x50, 0x4b, 3, 4], le(20, 2), le(0, 2), le(0, 2), le(0, 4), le(crc, 4), le(d.length, 4), le(d.length, 4), le(nm.length, 2), le(0, 2));
        partes.push(new Uint8Array(h), nm, d);
        cd.push(new Uint8Array([].concat([0x50, 0x4b, 1, 2], le(20, 2), le(20, 2), le(0, 2), le(0, 2), le(0, 4), le(crc, 4), le(d.length, 4), le(d.length, 4), le(nm.length, 2), le(0, 2), le(0, 2), le(0, 2), le(0, 2), le(0, 4), le(off, 4))), nm);
        off += h.length + nm.length + d.length;
      });
      var cdl = 0; cd.forEach(function (x) { cdl += x.length; });
      var fin = new Uint8Array([].concat([0x50, 0x4b, 5, 6], le(0, 2), le(0, 2), le(files.length, 2), le(files.length, 2), le(cdl, 4), le(off, 4), le(0, 2)));
      return new Blob(partes.concat(cd, [fin]), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    }
    // .xlsx de una hoja (encabezado en negrita); los números van como número y el resto como texto
    // estado corto para la lista impresa: los días ya van en DEL o en el servicio
    function estadoCorto(m) {
      return m.map(function (t) {
        var q;
        if ((q = /^Servida hace (\d+) días sin diagnóstico/.exec(t))) return 'Servida ' + q[1] + ' d';
        if (/^Parida hace \d+ días sin servicio/.test(t)) return 'Sin servicio';
        if (/^Preñada con celo/.test(t)) return 'Preñada + celo';
        if ((q = /^Para secar: (\d+) días al parto/.exec(t))) return 'Secar (' + q[1] + ' d al parto)';
        if (/^Para venta/.test(t)) return 'Venta';
        return t;
      }).join(' · ');
    }
    function criteriosLista(f) {
      var c = [];
      if (f.sdx > 0) c.push('Servidas +' + f.sdx + ' días sin diagnóstico');
      if (f.psv > 0) c.push('Paridas +' + f.psv + ' días sin servicio');
      if (f.celo) c.push('Preñadas con celo');
      if (f.secar) c.push('Para secar al ' + A.fmt(fechaSecado()));
      if (f.venta) c.push('Para venta');
      var cat = [f.ord && 'en ordeñe', f.sec && 'secas', f.vaq && 'vaquillonas'].filter(Boolean);
      return c.join(' · ') + (cat.length ? ' · ' + cat.join(', ') : '') + (f.sinDesc ? ' · sin descartes' : '');
    }
    // Excel con encabezado (Dr. Mauro Torterolo · Libreta, título, tambo, fecha, cantidad y criterios) y listo para imprimir:
    // A4 vertical, ancho ajustado a la hoja, encabezado de columnas repetido en cada página y número de página abajo
    function xlsxConEncabezado(o) {
      var X = function (v) { return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
      var col = function (i) { return String.fromCharCode(65 + i); }, nc = o.head.length, H = 6, alto = Math.max.apply(null, o.head.map(function (h, i) { return Math.ceil(String(h).length / Math.max(4, (o.anchos[i] || 10) - 1)); })) * 15 + 4; if (alto < 18) alto = 18;
      var celda = function (v, r, c, st) {
        var ref = col(c) + r, s = st ? ' s="' + st + '"' : '';
        if (v === '' || v == null) return st ? '<c r="' + ref + '"' + s + '/>' : '';
        return typeof v === 'number' ? '<c r="' + ref + '"' + s + '><v>' + v + '</v></c>' : '<c r="' + ref + '"' + s + ' t="inlineStr"><is><t>' + X(v) + '</t></is></c>';
      };
      var linea = function (r, v, st, todo) { var t = celda(v, r, 0, st); for (var c = 1; todo && c < nc; c++) t += celda('', r, c, st); return '<row r="' + r + '">' + t + '</row>'; };
      var rows = [
        linea(1, 'Dr. Mauro Torterolo · Libreta', 2),
        '<row r="2" ht="22" customHeight="1">' + celda(o.titulo, 2, 0, 3) + '</row>',
        linea(3, o.tambo + ' · ' + o.fecha + ' · ' + o.n + (o.n === 1 ? ' animal' : ' animales'), 4),
        linea(4, o.crit || '', 8, true),
        '<row r="5"/>',
        '<row r="' + H + '" ht="' + alto + '" customHeight="1">' + o.head.map(function (h, c) { return celda(h, H, c, 5); }).join('') + '</row>'
      ].concat(o.filas.map(function (f, i) { var r = H + 1 + i; return '<row r="' + r + '" ht="18" customHeight="1">' + f.map(function (v, c) { return celda(v, r, c, c === o.anotar ? 7 : 6); }).join('') + '</row>'; }));
      if (o.grupos) {
        // grupos de caravanas en 4 columnas (casilla + caravana), sin encabezado de columnas
        nc = o.anchos.length; rows = rows.slice(0, 5); rows[3] = linea(4, o.crit || '', 8, true);
        var r = 6, cortes = [];
        o.grupos.forEach(function (g) {
          if (g.titulo) { r++; rows.push('<row r="' + r + '" ht="20" customHeight="1">' + celda(g.titulo, r, 0, 1) + '</row>'); }
          r++;
          // porColumna: de a bloques de una hoja (30 renglones en la primera, 36 en las siguientes); en cada bloque se baja por la columna y se sigue en la de al lado
          var B = [], i = 0, R = 30;
          if (o.porColumna) { while (i < g.items.length) { var tb = g.items.slice(i, i + 4 * R), n = Math.ceil(tb.length / 4); B.push([]); for (var k = 0; k < n; k++) B[B.length - 1].push([0, 1, 2, 3].map(function (j) { return tb[j * n + k]; }).filter(function (v) { return v != null; })); i += 4 * R; R = 36; } }
          else { B.push([]); for (; i < g.items.length; i += 4) B[0].push(g.items.slice(i, i + 4)); }
          B.forEach(function (bl, bi) {
            if (bi) cortes.push(r - 1);
            bl.forEach(function (fila) {
              var t = '';
              fila.forEach(function (rp, j) { var c0 = j * 3; t += celda('', r, c0, 9) + celda(/^\d+$/.test(rp) ? +rp : rp, r, c0 + 1, 10); });
              rows.push('<row r="' + r + '" ht="17" customHeight="1">' + t + '</row>'); r++; rows.push('<row r="' + r + '" ht="4" customHeight="1"/>'); r++;
            });
          });
        });
        o.cortes = cortes;
        o.filas = new Array(r - H);
      }
      var ult = col(nc - 1) + (H + o.filas.length);
      var hoja = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:' + ult + '"/>' +
        '<sheetViews><sheetView workbookViewId="0" showGridLines="0">' + (o.grupos ? '' : '<pane ySplit="' + H + '" topLeftCell="A' + (H + 1) + '" activePane="bottomLeft" state="frozen"/>') + '</sheetView></sheetViews>' +
        '<cols>' + o.anchos.map(function (w, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>'; }).join('') + '</cols>' +
        '<sheetData>' + rows.join('') + '</sheetData>' +
        '<printOptions horizontalCentered="1"/><pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>' +
        '<pageSetup paperSize="9" orientation="' + (o.horizontal ? 'landscape' : 'portrait') + '" fitToWidth="1" fitToHeight="0"/>' +
        '<headerFooter><oddFooter>&amp;L&amp;8' + X(o.titulo + ' · ' + o.tambo + ' · ' + o.fecha) + '&amp;R&amp;8Página &amp;P de &amp;N</oddFooter></headerFooter>' +
        (o.cortes && o.cortes.length ? '<rowBreaks count="' + o.cortes.length + '" manualBreakCount="' + o.cortes.length + '">' + o.cortes.map(function (x) { return '<brk id="' + x + '" max="16383" man="1"/>'; }).join('') + '</rowBreaks>' : '') + '</worksheet>';
      var estilos = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        '<fonts count="7"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><sz val="9"/><color rgb="FF888780"/><name val="Calibri"/></font><font><b/><sz val="15"/><color rgb="FF3A3F47"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><sz val="11"/><color rgb="FF5F5E5A"/><name val="Calibri"/></font><font><sz val="12"/><name val="Calibri"/></font></fonts>' +
        '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF3A3F47"/><bgColor indexed="64"/></patternFill></fill></fills>' +
        '<borders count="5"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFD3D1C7"/></bottom><diagonal/></border><border><left/><right/><top/><bottom style="medium"><color rgb="FF2EC4B6"/></bottom><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FF5F5E5A"/></bottom><diagonal/></border><border><left style="thin"><color rgb="FF5F5E5A"/></left><right style="thin"><color rgb="FF5F5E5A"/></right><top style="thin"><color rgb="FF5F5E5A"/></top><bottom style="thin"><color rgb="FF5F5E5A"/></bottom><diagonal/></border></borders>' +
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="11">' +
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
        '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
        '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
        '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
        '<xf numFmtId="0" fontId="5" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
        '<xf numFmtId="0" fontId="4" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>' +
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>' +
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="3" xfId="0" applyBorder="1"/>' +
        '<xf numFmtId="0" fontId="2" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1"/>' +
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="4" xfId="0" applyBorder="1"/>' +
        '<xf numFmtId="0" fontId="6" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>' +
        '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
      var hn = X(o.hoja);
      return zipStore([
        ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
        ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
        ['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="' + hn + '" sheetId="1" r:id="rId1"/></sheets>' + (o.grupos ? '' : '<definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">\'' + hn + '\'!$' + H + ':$' + H + '</definedName></definedNames>') + '</workbook>'],
        ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
        ['xl/styles.xml', estilos], ['xl/worksheets/sheet1.xml', hoja]
      ]);
    }
    function xlsxSimple(nombreHoja, head, filas, anchos) {
      var X = function (v) { return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
      var col = function (i) { return String.fromCharCode(65 + i); };
      var celda = function (v, r, c, st) { return v === '' || v == null ? '' : typeof v === 'number' ? '<c r="' + col(c) + r + '"' + (st ? ' s="' + st + '"' : '') + '><v>' + v + '</v></c>' : '<c r="' + col(c) + r + '"' + (st ? ' s="' + st + '"' : '') + ' t="inlineStr"><is><t>' + X(v) + '</t></is></c>'; };
      var rows = ['<row r="1">' + head.map(function (h, c) { return celda(h, 1, c, 1); }).join('') + '</row>'].concat(filas.map(function (f, i) { return '<row r="' + (i + 2) + '">' + f.map(function (v, c) { return celda(v, i + 2, c, 0); }).join('') + '</row>'; }));
      var hoja = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>' + anchos.map(function (w, i) { return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>'; }).join('') + '</cols><sheetData>' + rows.join('') + '</sheetData></worksheet>';
      var estilos = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
      return zipStore([
        ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
        ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
        ['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="' + X(nombreHoja) + '" sheetId="1" r:id="rId1"/></sheets></workbook>'],
        ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
        ['xl/styles.xml', estilos], ['xl/worksheets/sheet1.xml', hoja]
      ]);
    }
    // listado de mastitis por lactancia (nov 2026): vacas activas con mastitis en la lactancia actual, con el último tratamiento
    function filasMastitis(ref) {
      var H = DB.hist || {}, F = [];
      DB.animales.forEach(function (a) {
        if (a.cat && a.cat !== 'vaca' && a.cat !== 'seca') return;
        var h = H[a.rp]; if (!h || !h.sa || !h.pa || !h.pa.length) return;
        var lp = h.pa[h.pa.length - 1], M = h.sa.filter(function (e) { return e[1] === 'M' && e[0] >= lp[0]; });
        if (!M.length) return;
        var n = 0, ult = null; M.forEach(function (e) { if (!ult || A.diffDays(e[0], ult) > 14) n++; ult = e[0]; });
        var u = M[M.length - 1];
        F.push({ a: a, parto: lp[0], del: A.diffDays(ref, lp[0]), casos: n, f: u[0], cuarto: (function (t) { var q = /\b([ap])\.?\s?([id])\b\.?/i.exec(t || ''); return q ? (q[1] + '.' + q[2] + '.').toUpperCase() : t || ''; })(u[2]), droga: u[3] || '', delT: A.diffDays(u[0], lp[0]) });
      });
      return F.sort(function (x, y) { return numRp(x.a, y.a); });
    }
    function listadoMastitis() {
      var ref = today(), F = filasMastitis(ref);
      if (!F.length) { toast('No hay vacas con mastitis en la lactancia actual.'); return; }
      var fx = function (d) { return d ? A.fmt(d) : ''; };
      var filas = F.map(function (r) { return [/^\d+$/.test(r.a.rp) ? +r.a.rp : r.a.rp, r.a.cat === 'seca' ? 'Seca' : 'Ordeñe', fx(r.parto), r.del, r.casos, fx(r.f), r.cuarto, r.droga, r.delT]; });
      var blob = new Blob([xlsxConEncabezado({ hoja: 'Mastitis', titulo: 'Mastitis en la lactancia', tambo: PERFIL.nombre || 'Tambo', fecha: A.fmt(ref), n: filas.length, crit: 'Vacas activas con mastitis en la lactancia actual, con el último tratamiento', horizontal: true,
        head: ['Caravana', 'Estado', 'Último parto', 'Días de lactancia', 'Casos en la lactancia', 'Último tratamiento', 'Cuarto', 'Droga', 'Días de lactancia al tratarse'], filas: filas, anchos: [11, 9, 13, 11, 11, 13, 10, 30, 13] })], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      var nombre = ('Mastitis ' + (PERFIL.nombre || '') + ' ' + ref).replace(/[\\/:*?"<>|]+/g, '').trim() + '.xlsx', file = null;
      try { file = new File([blob], nombre, { type: blob.type }); } catch (e) {}
      state.xout = { blob: blob, file: file, csv: null, nombre: nombre };
      $('#sheetXTitle').textContent = 'Mastitis por lactancia · ' + F.length + (F.length === 1 ? ' vaca' : ' vacas');
      $('#xopts').innerHTML = '<p class="cap" style="margin:0 0 6px">Vacas activas con mastitis en la lactancia actual: último parto, días de lactancia hoy, casos en la lactancia (registros dentro de 14 días son el mismo caso) y el último tratamiento con su fecha, cuarto, droga y días de lactancia en que se trató.</p>' +
        '<div class="xprev">' + F.map(function (r) { return '<div><b>' + esc(r.a.rp) + '</b><span>' + esc(A.fmt(r.f) + ' · ' + r.delT + ' días' + (r.droga ? ' · ' + r.droga : '') + (r.casos > 1 ? ' · ' + r.casos + ' casos' : '')) + '</span></div>'; }).join('') + '</div><p class="cap">Archivo: ' + esc(nombre) + '</p>';
      var puede = !!(navigator.share && file);
      $('#xbtns').innerHTML = (puede ? '<button class="btn primary big" data-a="xshare">Compartir Excel (WhatsApp, mail…)</button>' : '') + '<button class="btn' + (puede ? '' : ' primary big') + '" data-a="xsave">Guardar Excel en el teléfono</button><button class="btn" data-a="xcancel">Cerrar</button>';
      $('#sheetX').hidden = false;
    }
    function elegirIdsExcel() {
      if (esOperario()) return;
      if (!DB.animales.length) { toast('Primero cargá el respaldo del tambo.'); return; }
      var inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.xls,.xlsx,.csv,.txt';
      inp.onchange = function () { var f = inp.files && inp.files[0]; if (f) cargarIdsExcel(f); };
      inp.click();
    }
    function cargarIdsExcel(f) {
      busy(true, 'Leyendo los IDs…');
      Promise.all([cargarXlsx(), f.arrayBuffer()]).then(function (r) {
        var X = r[0], wb = X.read(new Uint8Array(r[1]), { type: 'array' }), ws = wb.Sheets[wb.SheetNames[0]];
        var F = X.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' }).map(function (fl) { return fl.map(function (x) { return typeof x === 'number' ? String(Math.round(x)) : String(x == null ? '' : x); }); }); // números enteros: así un ID de 15 cifras no se corta
        // columnas: si hay encabezado con "caravana"/"RP" e "ID"/"electrónico"/"trazabilidad" se usan esas; si no, A = caravana y B = ID
        var cC = 0, cI = 1, desde = 0;
        for (var i = 0; i < Math.min(F.length, 10); i++) {
          var fila = F[i].map(function (x) { return normNom(x); }), ic = -1, ii = -1;
          fila.forEach(function (x, j) { if (ic < 0 && /^(caravana|rp|vaca|numero|nro)/.test(x)) ic = j; else if (ii < 0 && /(id|electr|traz|snig|rfid|chip)/.test(x)) ii = j; });
          if (ic >= 0 && ii >= 0) { cC = ic; cI = ii; desde = i + 1; break; }
        }
        var M = {}, n = 0, malos = 0;
        F.slice(desde).forEach(function (fl) {
          var c = rpClave(fl[cC]), v = normIdElec(fl[cI]);
          if (!c && !String(fl[cI] || '').trim()) return;
          if (!c || !v) { malos++; return; }
          if (!M[c]) n++; M[c] = v;
        });
        if (!n) throw new Error('No encontré caravanas con su ID. La columna A tiene que ser la caravana y la B el ID electrónico (8, 9 o 15 números).');
        var vivos = {}; (DB.todos || DB.animales).forEach(function (a) { vivos[rpClave(a.rp)] = 1; });
        var fuera = Object.keys(M).filter(function (k) { return !vivos[k]; }).length;
        DB.idsMano = Object.assign({}, DB.idsMano || {}, M);
        aplicarIdsMano(DB); aplicarUnidad();
        busy(false); saveDB();
        var sinId = DB.animales.filter(function (a) { return a.cat === 'vaca' && !idTraz(a); }).length;
        toast(n + ' IDs cargados' + (fuera ? ' · ' + fuera + ' caravanas no están en el tambo' : '') + (malos ? ' · ' + malos + ' renglones sin leer' : '') + (sinId ? ' · ' + sinId + ' vacas en ordeñe siguen sin ID' : ' · todas las vacas en ordeñe tienen ID'));
      }).catch(function (e) { busy(false); toast('No pude leer el Excel: ' + (e && e.message || e)); });
    }
    function borrarIdsMano() {
      if (!DB.idsMano || !confirm('¿Borrar los IDs electrónicos que cargaste con Excel en este tambo? Vuelven los que trae el respaldo (en FOSAPP, ninguno) cuando cargues el próximo.')) return;
      delete DB.idsMano; saveDB(); toast('IDs del Excel borrados. Cargá el respaldo de nuevo para volver a los del programa.');
    }
    // ID de trazabilidad para el bastón: 858 0000 + los últimos 8 números del ID electrónico
    function idTraz(a) { var d = String(a.idElec || '').replace(/\D/g, ''); return d.length >= 8 ? '8580000' + d.slice(-8) : ''; }
    function planillaBaston(refV) {
      var ref = refV || today(), L = DB.animales.filter(function (a) { return a.cat === 'vaca'; }).sort(numRp);
      if (!L.length) { toast('No hay vacas en ordeñe en este tambo.'); return; }
      var desc = function (a) { var f = planillaFila(a, ref, false, {}); return (/^\d\d-\d\d-\d\d$/.test(f[0]) ? 'PARTO ' : '') + f[0] + (f[1] !== '' ? ' ' + String(f[1]).replace('.', ',') : ''); };
      var filas = L.map(function (a) { return [idTraz(a), /^\d+$/.test(a.rp) ? +a.rp : a.rp, desc(a)]; }), sinId = filas.filter(function (f) { return !f[0]; }).length;
      var blob = xlsxSimple('Baston', ['ID', 'Caravana', 'Tacto'], filas, [20, 11, 18]);
      var nombre = ('Baston ' + (PERFIL.nombre || '') + ' ' + ref).replace(/[\\/:*?"<>|]+/g, '').trim() + '.xlsx', file = null;
      try { file = new File([blob], nombre, { type: blob.type }); } catch (e) {}
      state.xout = { blob: blob, file: file, csv: null, nombre: nombre };
      $('#sheetXTitle').textContent = 'Planilla para bastón · ' + L.length + ' vacas';
      $('#xopts').innerHTML = '<p class="cap" style="margin:0 0 6px">Columna A: ID de trazabilidad (858 0000 + los 8 números del ID electrónico) · B: caravana · C: lo que dice la planilla completa (parto de las preñadas, REVISAR, PARCHE, PARIDA, DESCARTE…).</p>' +
        (sinId ? '<p class="ralerta">⚠ ' + sinId + (sinId === 1 ? ' vaca no tiene' : ' vacas no tienen') + ' ID electrónico en el respaldo: van sin ID y el bastón no las va a reconocer.' + (!esOperario() ? ' <button class="btn" data-a="idsxls" style="margin-top:6px">Cargar IDs desde Excel (caravana + ID)</button>' : '') + '</p>' : '') +
        '<div class="xprev">' + filas.map(function (f) { return '<div><b>' + esc(String(f[1])) + '</b><span>' + esc((f[0] || 'sin ID') + ' · ' + f[2]) + '</span></div>'; }).join('') + '</div><p class="cap">Archivo: ' + esc(nombre) + '</p>';
      var puede = !!(navigator.share && file);
      $('#xbtns').innerHTML = (puede ? '<button class="btn primary big" data-a="xshare">Compartir Excel (WhatsApp, mail…)</button>' : '') + '<button class="btn' + (puede ? '' : ' primary big') + '" data-a="xsave">Guardar Excel en el teléfono</button><button class="btn" data-a="xcancel">Cerrar</button>';
      $('#sheetX').hidden = false;
    }
    function planillaTacto(modo, refV) {
      if (modo === 'baston') { planillaBaston(refV); return; }
      var simple = modo === 'simple', ref = refV || today(), secar = {};
      if (simple) listaSecado(ref).forEach(function (x) { secar[x.a.rp] = x; });
      var F = {}, L = DB.animales.filter(function (a) { if (a.cat !== 'vaca') return false; var f = planillaFila(a, ref, simple, secar); if (!f) return false; F[a.rp] = f; return true; }).sort(numRp);
      if (!L.length) { toast('No hay vacas para la planilla.'); return; }
      var X = function (v) { return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
      var col = function (i) { return String.fromCharCode(65 + i); };
      // 45 vacas por columna, 135 por hoja; la hoja se escala al papel (alto y ancho)
      var FP = PLT_FILAS;
      var pags = Math.ceil(L.length / (FP * 3)), filas = [];
      for (var pg = 0; pg < pags; pg++) for (var r = 0; r < FP; r++) {
        var celdas = [], hay = false;
        for (var c = 0; c < 3; c++) {
          var a = L[pg * FP * 3 + c * FP + r]; if (!a) continue; hay = true;
          var f = F[a.rp], fila = pg * FP + r + 1, b = c * 4;
          celdas.push(/^\d+$/.test(a.rp) ? '<c r="' + col(b) + fila + '" s="1"><v>' + (+a.rp) + '</v></c>' : '<c r="' + col(b) + fila + '" s="1" t="inlineStr"><is><t>' + X(a.rp) + '</t></is></c>');
          celdas.push('<c r="' + col(b + 1) + fila + '" s="' + (f[2] ? 5 : 2) + '" t="inlineStr"><is><t>' + X(f[0]) + '</t></is></c>');
          if (f[1] !== '') celdas.push('<c r="' + col(b + 2) + fila + '" s="' + (f[2] ? 6 : 3) + '"><v>' + f[1] + '</v></c>');
          celdas.push('<c r="' + col(b + 3) + fila + '" s="4"/>');
        }
        if (hay) filas.push('<row r="' + (pg * FP + r + 1) + '" ht="@HT@" customHeight="1">' + celdas.join('') + '</row>');
      }
      // ancho de la caravana según el largo (4 cifras como SysCaw; 5 o más en DelPro)
      var lmax = 0; L.forEach(function (a) { if (a.rp.length > lmax) lmax = a.rp.length; });
      var ws = [Math.max(6.33, lmax * 1.45 + 0.6), 12, 4.5, 12], cols = '';
      for (var k = 0; k < 12; k++) cols += '<col min="' + (k + 1) + '" max="' + (k + 1) + '" width="' + ws[k % 4] + '" customWidth="1"/>';
      /* Escala fija (no "ajustar a página"): con ajustar a página Excel ignora los saltos manuales y rellena cada hoja con
         filas de la tanda siguiente. La escala sale del ancho de las 3 columnas en A4 y el alto de fila se calcula para que
         las 45 filas llenen la hoja, con un poco de margen. */
      var anchoIn = (ws[0] + ws[1] + ws[2] + ws[3]) * 3 * 7.4 / 96 * 1.03;
      var ESC = Math.max(40, Math.min(100, Math.floor(7.5 / anchoIn * 100)));
      // alto útil de A4 con márgenes mínimos (arriba 0,5" y abajo 0,3"): las filas llenan el 98,5 %
      var HT = Math.max(14, Math.min(26, Math.floor((11.69 - 0.5 - 0.3) * 72 * 0.985 / (FP * ESC / 100) * 2) / 2));
      var cortes = ''; for (pg = 1; pg < pags; pg++) cortes += '<brk id="' + pg * FP + '" max="16383" man="1"/>';
      var tit = (simple ? 'Tacto simple · ' : 'Tacto · ') + (PERFIL.nombre || 'Tambo') + ' · ' + A.fmt(ref);
      var hoja = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols>' + cols + '</cols><sheetData>' + filas.join('').split('@HT@').join(String(HT)) + '</sheetData>' +
        '<pageMargins left="0.4" right="0.3" top="0.5" bottom="0.3" header="0.2" footer="0.1"/><pageSetup paperSize="9" orientation="portrait" scale="' + ESC + '"/>' +
        '<headerFooter><oddHeader>' + X('&C&"-,Bold"' + tit) + '</oddHeader><oddFooter>' + X('&CPágina &P de &N') + '</oddFooter></headerFooter>' +
        (cortes ? '<rowBreaks count="' + (pags - 1) + '" manualBreakCount="' + (pags - 1) + '">' + cortes + '</rowBreaks>' : '') + '</worksheet>';
      var estilos = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        '<fonts count="4"><font><sz val="10"/><name val="Calibri"/></font><font><b/><sz val="14"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFC00000"/><name val="Calibri"/></font><font><sz val="11"/><name val="Calibri"/></font></fonts>' +
        '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
        '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left/><right/><top/><bottom style="thin"><color rgb="FFB0B0B0"/></bottom><diagonal/></border></borders>' +
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
        '<cellXfs count="7"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
        '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"><alignment vertical="center"/></xf>' +
        '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"><alignment vertical="center"/></xf>' +
        '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"><alignment horizontal="center" vertical="center"/></xf>' +
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/>' +
        '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"><alignment vertical="center"/></xf>' +
        '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"><alignment horizontal="center" vertical="center"/></xf></cellXfs>' +
        '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
      var blob = zipStore([
        ['[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
        ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
        ['xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Tacto" sheetId="1" r:id="rId1"/></sheets></workbook>'],
        ['xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
        ['xl/styles.xml', estilos],
        ['xl/worksheets/sheet1.xml', hoja]
      ]);
      var nombre = ((simple ? 'Tacto simple ' : 'Tacto ') + (PERFIL.nombre || '') + ' ' + ref).replace(/[\\/:*?"<>|]+/g, '').trim() + '.xlsx', file = null;
      try { file = new File([blob], nombre, { type: blob.type }); } catch (e) {}
      state.xout = { blob: blob, file: file, csv: null, nombre: nombre };
      var cu = {}, nAl = 0; L.forEach(function (a) { var f = F[a.rp][0]; if (F[a.rp][2]) nAl++; var k = /^\d\d-/.test(f) ? 'Preñadas' : f === 'PARCHE' ? 'Parche' : f === 'REVISAR' ? 'Revisar' : f === 'PARIDA' ? 'Paridas' : f === 'DESCARTE' ? 'Descarte' : f === 'SECAR' || f === 'SECAR LTS' || /^SECAR\+/.test(f) ? 'Para secar' : /^PREÑ\+/.test(f) ? 'Preñadas con celo o servicio' : 'Con tacto sin preñez'; cu[k] = (cu[k] || 0) + 1; });
      $('#sheetXTitle').textContent = (simple ? 'Planilla simple · ' : 'Planilla completa · ') + L.length + ' vacas';
      $('#xopts').innerHTML = '<p class="cap" style="margin:0 0 6px">Vacas en ordeñe por caravana, en tres columnas para imprimir (' + pags + (pags === 1 ? ' hoja' : ' hojas') + ').' + (simple ? ' Sin preñadas, descartes ni paridas de menos de ' + PLT_PARIDA + ' días.' : '') + '</p>' +
        (nAl ? '<p class="ralerta">⚠ ' + nAl + (nAl === 1 ? ' vaca preñada tiene' : ' vacas preñadas tienen') + ' celo o servicio después del tacto (en rojo en la planilla).</p>' : '') +
        '<details class="nota"><summary>Qué dice cada vaca</summary><p class="cap">' + (simple ? '' : 'Preñada: fecha probable de parto · ') + 'REVISAR: servida hace ' + A.DX_MIN + ' días o más · PARCHE: servida hace menos de ' + A.DX_MIN + ' días (el número son los días de servida) · PARIDA: sin servicio ni tacto, con los días de parida · con tacto sin preñez: el resultado y los días de parida · ' + (simple ? 'SECAR: preñada a ' + A.SECADO + ' días o menos del parto el ' + A.fmt(ref) + ', día del tacto (días al parto) · SECAR LTS: preñada con menos de ' + secLts() + ' litros en el último control · ' : 'DESCARTE · ') + 'PREÑ+CELO / PREÑ+SERV: preñada con celo o servicio después del tacto (días desde ese celo o servicio)' + (simple ? ' · SECAR+CELO / SECAR+SERV: lo mismo, en una vaca que hay que secar' : '') + '. Al lado de cada vaca queda una columna en blanco para anotar.</p></details>' +
        '<p class="cap">' + ['Revisar', 'Parche', 'Paridas', 'Con tacto sin preñez', 'Para secar', 'Preñadas con celo o servicio', 'Preñadas', 'Descarte'].filter(function (k) { return cu[k]; }).map(function (k) { return '<b>' + cu[k] + '</b> ' + k.toLowerCase(); }).join(' · ') + '</p>' +
        '<div class="xprev">' + L.map(function (a) { var f = F[a.rp]; return '<div><b>' + esc(a.rp) + '</b><span' + (f[2] ? ' style="color:var(--vacia);font-weight:700"' : '') + '>' + esc(f[0] + (f[1] !== '' ? ' ' + String(f[1]).replace('.', ',') : '')) + '</span></div>'; }).join('') + '</div><p class="cap">Archivo: ' + esc(nombre) + '</p>';
      var puede = !!(navigator.share && file);
      $('#xbtns').innerHTML = (puede ? '<button class="btn primary big" data-a="xshare">Compartir Excel (WhatsApp, mail…)</button>' : '') + '<button class="btn' + (puede ? '' : ' primary big') + '" data-a="xsave">Guardar Excel en el teléfono</button><button class="btn" data-a="xcancel">Cerrar</button>';
      $('#sheetX').hidden = false;
    }

    /* ----- render ----- */
    var NAVS = [
      ['panel', 'Panel', '<rect x="3.5" y="3.5" width="7" height="7" rx="1.6" fill="none" stroke="currentColor" stroke-width="2.1"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.6" fill="none" stroke="currentColor" stroke-width="2.1"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.6" fill="none" stroke="currentColor" stroke-width="2.1"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.6" fill="none" stroke="currentColor" stroke-width="2.1"/>'],
      ['buscar', 'Buscar', '<circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M15.5 15.5L21 21" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>'],
      ['tareas', 'Tareas', '<path d="M5 6.5l2 2 3.5-4M5 14.5l2 2 3.5-4M14 7h6M14 15h6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>'],
      ['leche', 'Leche', '<path d="M12 3.5s-6 6.6-6 10.8a6 6 0 0 0 12 0c0-4.2-6-10.8-6-10.8z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/>'],
      ['rodeo', 'Rodeo', '<path d="M5 20V11M12 20V4M19 20v-6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>']
    ];
    // criterio ICAR (Sección 2, 8.1.1): un control hecho el día del parto o dentro de los 4 días siguientes no cuenta.
    // Se aparta una vez por tambo cargado (queda en h.ct4) y no entra en ningún cálculo ni gráfico.
    var ICAR_DIAS = 4, ICAR_OK = typeof WeakSet === 'function' ? new WeakSet() : null;
    function icarCt() {
      if (!DB.hist || (ICAR_OK && ICAR_OK.has(DB.hist))) return;
      Object.keys(DB.hist).forEach(function (k) {
        var h = DB.hist[k]; if (!h || !h.ct || !h.ct.length || !h.pa || !h.pa.length) return;
        var fuera = [];
        h.ct = h.ct.filter(function (c) {
          var p = null; h.pa.forEach(function (q) { if (q[0] <= c[0]) p = q[0]; });
          if (p && A.diffDays(c[0], p) <= ICAR_DIAS) { fuera.push(c); return false; }
          return true;
        });
        if (fuera.length) h.ct4 = (h.ct4 || []).concat(fuera);
      });
      if (ICAR_OK) ICAR_OK.add(DB.hist);
    }
    function render() {
      icarCt();
      try { var tv = esVet(); document.documentElement.classList.toggle('tvet', tv); var mt = document.querySelector('meta[name=theme-color]'); if (mt) mt.content = tv ? '#2B3034' : '#12274A'; } catch (e) {}
      if (suspendido()) {
        var nv = $('#nav'); if (nv) nv.hidden = true; $('#ubtn').hidden = true; $('#tbtn').hidden = true; $('#meta').textContent = 'Acceso suspendido';
        $('#main').innerHTML = '<section class="empty"><div class="emptytag">' + LOGO_LIBRETA.replace('width="34" height="34"', 'width="72" height="72"') + '</div><h2>Acceso suspendido</h2></section>';
        return;
      }
      var main = $('#main'), nav = $('#nav'), nombre = PERFIL.nombre || 'Libreta';
      $('#nombre').textContent = nombre;
      document.title = PERFIL.nombre ? 'Libreta ' + PERFIL.nombre : 'Libreta de vacas';
      $('#logo').innerHTML = PERFIL.logo ? '<img alt="" src="' + PERFIL.logo + '">' : LOGO_LIBRETA;
      $('#logo').className = 'logo' + (PERFIL.logo ? ' has' : '');
      $('#tbtn').hidden = TAMBOS.lista.length < 2;
      if (TAMBOS.lista.length > 1) $('#tbtnTxt').textContent = TAMBOS.lista.length + ' tambos · cambiar';
      $('#nTambos').textContent = TAMBOS.lista.length > 1 ? (esVet() ? 'Cambiar o agregar tambo (' : 'Tambos (') + TAMBOS.lista.length + ')' : 'Agregar otro tambo';
      // modo veterinario: el botón del encabezado vuelve al inicio
      var vet = esVet();
      $('#tbtn').dataset.a = vet ? 'inicio' : 'tambos';
      if (vet && TAMBOS.lista.length) { $('#tbtn').hidden = false; $('#tbtnTxt').textContent = 'Inicio · ' + TAMBOS.lista.length + (TAMBOS.lista.length === 1 ? ' tambo' : ' tambos'); }
      if (state.inicio && vet && TAMBOS.lista.length) {
        $('#nombre').textContent = 'Inicio'; document.title = 'Libreta · inicio';
        $('#logo').innerHTML = LOGO_LIBRETA; $('#logo').className = 'logo';
        $('#meta').textContent = 'Modo veterinario'; nav.hidden = true; $('#ubtn').hidden = true; $('#tbtn').hidden = true;
        document.body.classList.remove('ancho');
        main.innerHTML = inicioHTML(); return;
      }
      state.inicio = false;
      if (!DB.animales.length) {
        $('#meta').textContent = 'Sin respaldo cargado'; nav.hidden = true; $('#ubtn').hidden = true;
        main.innerHTML = emptyHTML(); return;
      }
      // sin activación no se muestra ninguna libreta, aunque ya esté cargada en el teléfono
      if (!habilitado(DB.idProd)) {
        $('#meta').textContent = 'Libreta sin activar'; nav.hidden = true; $('#ubtn').hidden = true;
        main.innerHTML = '<section class="empty"><div class="emptytag">' + LOGO_LIBRETA.replace('width="34" height="34"', 'width="72" height="72"') + '</div><h2>Activá tu libreta</h2>' +
          '<p>Escribí el código de activación que te mandó el Dr. Mauro Torterolo.</p>' +
          codigoHTML() + '</section>';
        return;
      }
      var op = esOperario();
      if (op) { state.tab = 'buscar'; state.informe = false; }
      nav.hidden = op;
      $('#ubtn').hidden = !DB.unidades;
      if (DB.unidades) $('#ubtnTxt').textContent = nombreSel(DB.sel) + ' · cambiar';
      $('#meta').textContent = DB.animales.length + ' animales · ' + (DB.fuente === 'syscaw' ? SRCbase() + ' del ' + A.fmt(DB.fecha) : 'respaldo del ' + A.fmt(DB.cargada)) + (state.persisted ? '' : ' (no se guarda en este navegador)') + (esOperario() ? ' · operario' : '');
      if (state.tab === 'panel' && !panelOK()) state.tab = 'buscar';
      nav.innerHTML = '<div class="navin">' + NAVS.filter(function (n) { return n[0] !== 'panel' || panelOK(); }).map(function (n) {
        return '<button class="nb" data-t="' + n[0] + '" aria-current="' + (!state.rp && state.tab === n[0] ? 'page' : 'false') + '"><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">' + n[2] + '</svg><span>' + n[1] + '</span></button>';
      }).join('') + '</div>';
      document.body.classList.toggle('ancho', !!(state.pobl && esVet()));
      SHX = null;
      if (state.pobl && esVet()) {
        // encabezado de la población: ningún tambo elegido, el resumen de toda la base
        var Fh = POB && POB.filas ? POB.filas.filter(function (x) { return !x.sin && !x.error; }) : [], idh = {}, vh = 0;
        Fh.forEach(function (x) { idh[x.id] = 1; vh += x.vacas || 0; });
        $('#nombre').textContent = 'Población de tambos'; document.title = 'Libreta · población';
        $('#logo').innerHTML = LOGO_LIBRETA; $('#logo').className = 'logo'; $('#ubtn').hidden = true;
        $('#meta').textContent = POB && POB.cargando ? 'Calculando…' : Object.keys(idh).length + ' tambos · ' + nf(vh) + ' vacas en ordeñe y secas · ' + A.fmt(today());
        if (nav) nav.hidden = true;
        main.innerHTML = pobHTML();
        // el tambo en la población: cada tarjeta se comparte como imagen, con el nombre del tambo elegido
        if (state.pobVista === 'msj') { SHX = { nombre: 'Población de tambos', fecha: today() }; vetCompartir(main); }
        if (state.pobVista === 'tambo' && POB && POB.filas) { var fx = POB.filas.filter(function (x) { return pobKey(x) === state.pobTb; })[0] || POB.filas.filter(function (x) { return !x.sin && !x.error; }).sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es'); })[0]; if (fx) SHX = { nombre: fx.nombre, fecha: fx.ref }; vetCompartir(main); }
        return;
      }
      if (state.informe && esVet()) { main.innerHTML = informeHTML(); return; }
      if (state.rp) {
        var a = byRp(state.rp);
        if (a) { main.innerHTML = fichaHTML(a); plegarFicha(main, true); agruparPlegadas(main); var gl = main.querySelector('.glist'); if (gl) gl.insertAdjacentHTML('beforebegin', '<p class="grp">Historial</p>'); plegarNotas(main);
          // compartir la ficha como imagen (modo veterinario): flecha arriba a la derecha, como en las tarjetas
          var fh = main.querySelector('header.fh'); if (fh && esVet()) { fh.classList.add('fhsh'); fh.insertAdjacentHTML('beforeend', '<button class="shic" data-a="fichaimg" aria-label="Compartir la ficha como imagen" title="Compartir"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M12 3v12M7 8l5-5 5 5M5 14v5h14v-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>'); }
          return; }
        state.rp = null;
      }
      // Voy mañana va después de la ficha: tocar una vaca de sus listas abre su ficha, y Volver vuelve a la lista
      if (state.voy && esVet() && DB.animales.length) { main.innerHTML = voyHTML(); return; }
      if (state.ayu && DB.animales.length && !esOperario()) { main.innerHTML = ayuHTML(); return; }
      var err = iosTipHTML() + (state.error ? '<p class="error" role="alert">' + esc(state.error) + '</p>' : '');
      if (state.tab === 'tareas') main.innerHTML = err + tareasHTML();
      else if (state.tab === 'rodeo') { main.innerHTML = err + rodeoHTML(); plegarFicha(main); vetCompartir(main); }
      else if (state.tab === 'leche') { main.innerHTML = err + lecheHTML(); plegarFicha(main); vetCompartir(main); }
      else if (state.tab === 'panel' && panelOK()) { main.innerHTML = err + panelHTML(); vetCompartir(main); }
      else { main.innerHTML = err + buscarHTML(); updateResults(); }
      plegarNotas(main);
    }

    /* ----- eventos ----- */
    document.addEventListener('click', function (e) {
      if (e.target.closest && e.target.closest('#kbtog')) { e.preventDefault(); cambiarTeclado(); return; }
      var tb = e.target.closest('[data-tambo]');
      if (tb) { elegirTambo(tb.dataset.tambo); return; }
      if ((tb = e.target.closest('[data-tdel]'))) { quitarTambo(tb.dataset.tdel); return; }
      var cpt = e.target.closest('[data-ctlsvg]');
      if (cpt) { ctlToque(cpt, e); return; }
      if ((cpt = e.target.closest('[data-ctlmax]'))) { setP('ctlmax', cpt.dataset.ctlmax); render(); return; }
      if ((cpt = e.target.closest('[data-ctlmas]'))) { var mm = cpt.previousElementSibling; if (mm) mm.hidden = false; cpt.remove(); return; }
      if ((cpt = e.target.closest('[data-rtip]'))) { var rsec = cpt.closest('section'), rt = rsec && rsec.querySelector('.rtip'); if (rt) { var ya = cpt.classList.contains('sel'); Array.prototype.forEach.call(rsec.querySelectorAll('.rdot.sel'), function (x) { x.classList.remove('sel'); }); if (ya) rt.hidden = true; else { cpt.classList.add('sel'); rt.textContent = cpt.dataset.rtip; rt.hidden = false; } } return; }
      if ((cpt = e.target.closest('[data-rindficha]'))) { var rrp = cpt.dataset.rindficha; state.msec = state.msec || {}; state.msec.leche = 'Siempre abajo'; setTab('leche'); state.rindVer = rrp; state.rindLac = null; render(); return; }
      if ((cpt = e.target.closest('[data-rindver]'))) { state.rindVer = cpt.dataset.rindver || null; state.rindLac = null; render(); window.scrollTo(0, 0); return; }
      if ((cpt = e.target.closest('[data-rindnav]'))) { var rl = rindLista(), ri = -1; rl.forEach(function (x, j) { if (x.a.rp === state.rindVer) ri = j; }); if (rl.length) { state.rindVer = rl[(ri + +cpt.dataset.rindnav + rl.length) % rl.length].a.rp; state.rindLac = null; render(); } return; }
      if ((cpt = e.target.closest('[data-rindcut]'))) { setP('rindcorte', cpt.dataset.rindcut); render(); return; }
      if ((cpt = e.target.closest('[data-rindlac]'))) { state.rindLac = +cpt.dataset.rindlac; render(); return; }
      if ((cpt = e.target.closest('[data-secck]'))) { secToggle(cpt); return; }
      if ((cpt = e.target.closest('[data-ayud]'))) { ayuToggle(cpt.dataset.ayud); return; }
      if ((cpt = e.target.closest('[data-ayuk]'))) { state.ayu = cpt.dataset.ayuk; render(); window.scrollTo(0, 0); return; }
      if ((cpt = e.target.closest('[data-ayur]'))) { setP('ayusecr', cpt.dataset.ayur); render(); return; }
      if ((cpt = e.target.closest('[data-ayul]'))) { setP('ayubaja', cpt.dataset.ayul); render(); return; }
      if ((cpt = e.target.closest('[data-ayum]'))) { state.ayuOff = +cpt.dataset.ayum; render(); return; }
      if ((cpt = e.target.closest('[data-evo]'))) { state.evoInd = state.evoInd === cpt.dataset.evo ? null : cpt.dataset.evo; render(); return; }
      if ((cpt = e.target.closest('[data-lz]'))) { state.lzAb = state.lzAb === cpt.dataset.lz ? null : cpt.dataset.lz; render(); return; }
      var row = e.target.closest('[data-rp]');
      if (row) { openFicha(row.getAttribute('data-rp')); return; }
      var el;
      if ((el = e.target.closest('[data-vmes]'))) { state.vaqMes = state.vaqMes === el.dataset.vmes ? null : el.dataset.vmes; render(); return; }
      if ((el = e.target.closest('[data-cal]'))) { var nc = +el.dataset.cal; state.cicloAl = state.cicloAl === nc ? null : nc; render(); return; }
      if ((el = e.target.closest('[data-sg]'))) { el.parentNode.classList.toggle('abierto'); return; }
      if ((el = e.target.closest('[data-lvge]'))) { var lc = el.closest('.lvcard'); if (lc) lc.classList.toggle('gexp'); return; }
      if ((el = e.target.closest('[data-ps]'))) { state.pobSort = el.dataset.ps; render(); return; }
      if ((el = e.target.closest('[data-t]'))) { setTab(el.dataset.t); return; }
      if ((el = e.target.closest('[data-voy]'))) { state.voyLista = el.dataset.voy; render(); window.scrollTo(0, 0); return; }
      if ((el = e.target.closest('[data-pan]'))) {
        var pa = el.dataset.pan;
        if (pa === 'leche') { setTab('leche'); return; }
        if (pa === 'tactar') { state.desp = state.desp || {}; state.desp.tactar = true; state.desp.tactarvq = true; setTab('tareas'); return; }
        if (pa === 'ptvac') { state.cat = 'todas'; state.filtro = 'ptvac'; state.q = ''; state.n = 60; setTab('buscar'); return; }
        var tit = pa === 'rep' ? 'Tasas cada 21 días' : 'Ordeñe y secas';
        FICHA_AB[tit] = true; state.cat = 'todas'; setTab('rodeo');
        var rs = Array.prototype.filter.call(document.querySelectorAll('section.card h2'), function (h) { return h.textContent.indexOf(tit) === 0; })[0];
        if (rs) rs.closest('section').scrollIntoView({ block: 'start' });
        return;
      }
      if ((el = e.target.closest('[data-cat]'))) { state.cat = el.dataset.cat; state.filtro = 'todas'; state.n = 60; render(); return; }
      if ((el = e.target.closest('[data-f]'))) { state.filtro = el.dataset.f; state.n = 60; render(); return; }
      if ((el = e.target.closest('[data-msec]'))) { var mp = el.dataset.msec.split('|'); state.msec = state.msec || {}; state.msec[mp[0]] = mp[1] || null; state.rindVer = null; render(); window.scrollTo(0, 0); return; }
      if ((el = e.target.closest('[data-pev]'))) { state.pev = +el.dataset.pev; setP('pev', state.pev); render(); return; }
      if ((el = e.target.closest('[data-clper]'))) { state.clPer = el.dataset.clper; render(); return; }
      if ((el = e.target.closest('[data-clg]'))) { state.clG = +el.dataset.clg; render(); return; }
      if ((el = e.target.closest('[data-clmes]'))) { var cm = +el.dataset.clmes; state.clMes = state.clMes === cm ? null : cm; render(); return; }
      if ((el = e.target.closest('[data-icf]'))) { var kf = el.dataset.icf; state.insCal = state.insCal === kf ? null : kf; var Fq = insFechas(); state.insCalM = (kf === 'd0' ? Fq[0] : Fq[1]).slice(0, 7); render(); return; }
      if ((el = e.target.closest('[data-icm]'))) { var mm = (state.insCalM || insFechas()[1].slice(0, 7)).split('-').map(Number), dt = new Date(mm[0], mm[1] - 1 + (+el.dataset.icm), 1, 12); state.insCalM = A.ymd(dt).slice(0, 7); render(); return; }
      if ((el = e.target.closest('[data-icd]'))) { var kd = state.insCal === 'd0' ? 'insD0' : 'insD1'; state[kd] = el.dataset.icd; setP(kd.toLowerCase(), el.dataset.icd); if (state.insCal === 'd0') { state.insCal = 'd1'; state.insCalM = insFechas()[1].slice(0, 7); } else state.insCal = null; render(); return; }
      if ((e.target.id === 'evd0' || e.target.id === 'evd1') && e.target.showPicker) { try { e.target.showPicker(); } catch (x) {} return; }
      if ((el = e.target.closest('[data-evt]'))) { state.evTipo = el.dataset.evt; setP('evtipo', state.evTipo); state.evVer = false; render(); return; }
      if ((el = e.target.closest('[data-evr]'))) { var er = DB.fecha || today(); state.evD1 = er; state.evD0 = A.addDays(er, -(+el.dataset.evr)); setP('evd0', state.evD0); setP('evd1', state.evD1); render(); return; }
      if ((el = e.target.closest('[data-insel]'))) { state.insSel = el.dataset.insel; render(); return; }
      if ((el = e.target.closest('[data-gcr]'))) { state.gCr = +el.dataset.gcr; setP('gcr', el.dataset.gcr); render(); return; }
      if ((el = e.target.closest('[data-gtoro]'))) { var gT = gToros(), gt = el.dataset.gt, gn = el.dataset.gtoro; if (gt === (gAutoTipo(gn) || 'n')) delete gT[gn]; else gT[gn] = gt; setP('gtoros', JSON.stringify(gT)); render(); return; }
      if ((el = e.target.closest('[data-secrng]'))) { var rn = +el.dataset.secrng; A.setSecado(rn); try { localStorage.setItem('libreta:secado', String(rn)); } catch (x) {} render(); return; }
      if ((el = e.target.closest('[data-seclts]'))) { state.secLts = +el.dataset.seclts; try { localStorage.setItem('libreta:seclts', el.dataset.seclts); } catch (x) {} render(); return; }
      if ((el = e.target.closest('[data-sec]'))) { A.setSecado(+el.dataset.sec); try { localStorage.setItem('libreta:secado', el.dataset.sec); } catch (x) {} render(); return; }
      if ((el = e.target.closest('[data-plg]'))) { var sec = el.parentNode, ab = !sec.classList.contains('open'); sec.classList.toggle('open', ab); el.setAttribute('aria-expanded', ab); if (ab) FICHA_AB[el.dataset.plg] = 1; else delete FICHA_AB[el.dataset.plg]; return; }
      if ((el = e.target.closest('[data-desp]'))) { state.desp = state.desp || {}; state.desp[el.dataset.desp] = !state.desp[el.dataset.desp]; render(); return; }
      if ((el = e.target.closest('[data-im]'))) { state.infModo = el.dataset.im; render(); return; }
      if ((el = e.target.closest('[data-ev]'))) { state.evMed = el.dataset.ev; render(); return; }
      if ((el = e.target.closest('[data-iv]'))) { state.idxVer = el.dataset.iv; state.idxN = 40; state.idxToro = null; render(); return; }
      if ((el = e.target.closest('[data-v]'))) { state.ventana = +el.dataset.v; render(); return; }
      if ((el = e.target.closest('[data-go]'))) { state.filtro = el.dataset.go; state.q = ''; state.n = 60; setTab('buscar'); return; }
      if ((el = e.target.closest('[data-k]'))) { state.abiertas[el.dataset.k] = !state.abiertas[el.dataset.k]; render(); return; }
      if ((el = e.target.closest('[data-vk]'))) { state.vtaDraft[el.dataset.vk] = !state.vtaDraft[el.dataset.vk]; el.setAttribute('aria-pressed', !!state.vtaDraft[el.dataset.vk]); vtaCuenta(); return; }
      if ((el = e.target.closest('[data-cpv]'))) { state.cpVista = el.dataset.cpv; render(); return; }
      if ((el = e.target.closest('[data-smo]'))) { var sm = el.dataset.smo.split('.'), itm = state.sanDraft[+sm[0]]; if (itm) { itm.m = itm.m || []; var im = itm.m.indexOf(+sm[1]); if (im >= 0) itm.m.splice(im, 1); else itm.m.push(+sm[1]); el.setAttribute('aria-pressed', im < 0); } return; }
      if ((el = e.target.closest('[data-sgr]'))) { var sg = el.dataset.sgr.split('.'), it = state.sanDraft[+sg[0]]; if (it) { it.g = it.g || []; var ix = it.g.indexOf(sg[1]); if (ix >= 0) it.g.splice(ix, 1); else it.g.push(sg[1]); el.setAttribute('aria-pressed', ix < 0); } return; }
      if ((el = e.target.closest('[data-xk]'))) { state.xf[el.dataset.xk] = !state.xf[el.dataset.xk]; xOpts(); return; }
      var b = e.target.closest('[data-a]'); if (!b) return;
      var a = b.dataset.a;
      if (a === 'load') { state.destino = tamboAct() ? null : 'nuevo'; $('#file').multiple = esVet(); $('#file').click(); }
      else if (a === 'back') back();
      else if (a === 'mas') { state.n += 60; updateResults(); }
      else if (a === 'idxmas') { state.idxN = (state.idxN || 40) + 60; render(); }
      else if (a === 'ixtoro') { state.idxToro = b.dataset.tor; render(); }
      else if (a === 'ixtoros') { state.idxToro = null; render(); }
      else if (a === 'mastv') { state.mastVista = b.dataset.mv; render(); }
      else if (a === 'mastc') { state.mastCont = b.dataset.mc; render(); }
      else if (a === 'mastxls') listadoMastitis();
      else if (a === 'tzsel') { state.tzSel = state.tzSel === b.dataset.tzf ? null : b.dataset.tzf; render(); }
      else if (a === 'ajustes') openSheet('Ajustes');
      else if (a === 'cerrar') closeSheet();
      else if (a === 'guardar') guardarSheet();
      else if (a === 'logo') $('#logoFile').click();
      else if (a === 'quitarlogo') { state.draft.logo = ''; paintLogoPreview(); }
      else if (a === 'cambiar') { closeSheet(); state.destino = null; $('#file').multiple = false; $('#file').click(); }
      else if (a === 'tambos') tambosSheet();
      else if (a === 'inicio') irInicio();
      else if (a === 'toroal') { state.toroAb = !state.toroAb; render(); }
      else if (a === 'lnkbuscar') { closeSheet(); actualizarDesdeLink(true); }
      else if (a === 'simlista') { state.simLista = !state.simLista; render(); }
      else if (a === 'gaj') { state.gAj = !state.gAj; render(); }
      else if (a === 'repti') { state.repTI = !state.repTI; render(); }
      else if (a === 'infr') { state.infR = b.dataset.rinf; render(); }
      else if (a === 'infz') { state.infZ = b.dataset.rinf === 'evo' ? 'evo' : +b.dataset.rinf; render(); }
      else if (a === 'infc') { state.infC = b.dataset.rinf; render(); }
      else if (a === 'infins') { var il = state.infInsL || []; state.infIns = b.dataset.rinf === '' ? null : il[+b.dataset.rinf] || null; render(); }
      else if (a === 'c21') { var nc2 = +b.dataset.n; state.cicloPq = state.cicloPq === nc2 ? null : nc2; render(); }
      else if (a === 'ini21def') ini21Default();
      else if (a === 'pzab') { state.pzAb = !state.pzAb; render(); }
      else if (a === 'pzfec') { state.pzFec = !state.pzFec; render(); }
      else if (a === 'finzafdef') { try { localStorage.removeItem('libreta:finzaf:' + TAMBOS.activo); if (TAMBOS.lista.length < 2) localStorage.removeItem('libreta:finzaf'); } catch (e) {} render(); }
      else if (a === 'enviaract') enviarActivacion();
      else if (a === 'lnkdatos') linkDatos();
      else if (a === 'archdatos') archDatos();
      else if (a === 'idsxls') { closeSheet(); $('#sheetX').hidden = true; elegirIdsExcel(); }
      else if (a === 'idsborrar') { closeSheet(); borrarIdsMano(); }
      else if (a === 'archprod') archDatosRol('prod');
      else if (a === 'archop') archDatosRol('op');
      else if (a === 'archbajar') archBajar();
      else if (a === 'archshare') { navigator.share({ files: [state.archFile], text: state.archTxt }).catch(function (e) { if (!e || e.name !== 'AbortError') archBajar(); }); }
      else if (a === 'lnkprod') linkDatosRol('prod');
      else if (a === 'lnkop') linkDatosRol('op');
      else if (a === 'lnkact') linkDatosRol('act');
      else if (a === 'ghtoken') { closeSheet(); pedirToken(); }
      else if (a === 'actprod') enviarActivacionRol('prod');
      else if (a === 'actop') enviarActivacionRol('op');
      else if (a === 'vet') modoVet();
      else if (a === 'pegaract') { closeSheet(); pegarActivacion(); }
      else if (a === 'ioscopy') iosCopiar();
      else if (a === 'iostipx') { try { localStorage.setItem('libreta:iostip', '1'); } catch (e) {} render(); }
      else if (a === 'actcod') { var ic = $('#actCod'); activarCodigo(ic ? ic.value : ''); }
      else if (a === 'pedircod') { closeSheet(); pedirCodigo(); }
      else if (a === 'exptactar') abrirExport();
      else if (a === 'expparches') abrirExport('parches');
      else if (a === 'exptodos') abrirExport('todos');
      else if (a === 'expplanilla') planillaElegir();
      else if (a === 'plt') planillaTacto(b.dataset.m, state.pltRef);
      else if (a === 'xok') { busy(true, 'Armando el Excel…'); cargarXlsx().then(function () { busy(false); exportarTactar(); }, function (er) { busy(false); toast(er.message); }); }
      else if (a === 'xshare') xCompartir();
      else if (a === 'vtacfg') vtaSheet();
      else if (a === 'vtaok') { setP('vta', JSON.stringify(state.vtaDraft)); $('#sheetX').hidden = true; render(); toast('Criterio de venta guardado'); }
      else if (a === 'xsharecsv') xCompartirCSV();
      else if (a === 'xsave') xGuardar();
      else if (a === 'lnkshare') { navigator.share({ text: state.linkTxt }).catch(function () {}); }
      else if (a === 'lnkwa') { window.open('https://wa.me/?text=' + encodeURIComponent(state.linkTxt || ''), '_blank'); }
      else if (a === 'lnkcopy') { (navigator.clipboard ? navigator.clipboard.writeText(state.linkTxt || '') : Promise.reject()).then(function () { toast('Copiado. Pegalo en WhatsApp.'); }, function () { prompt('Copiá el mensaje:', state.linkTxt || ''); }); }
      else if (a === 'xcancel') $('#sheetX').hidden = true;
      else if (a === 'saned') { state.sanUno = null; sanEditor(true); }
      else if (a === 'sanadd' && state.sanUno == null) { state.sanDraft.push({ n: '', t: 'mes', m: [], g: ['vaca'] }); sanEditor(); }
      else if (a === 'sanbase') { if (state.sanDraft.length && !confirm('¿Reemplazar lo que hay por el plan base?')) return; state.sanDraft = sanBase(); sanEditor(); }
      else if (a === 'sandel') { state.sanDraft.splice(+b.dataset.i, 1); sanEditor(); }
      else if (a === 'sanok') sanGuardar();
      else if (a === 'sancalimg') { var cw = document.querySelector('.calwrap'); if (cw) compartirCard(cw); }
      else if (a === 'sanver' && esVet()) sanEditarUno(+b.dataset.i);
      else if (a === 'sannuevo') { var gk = b.dataset.g; sanEditarUno(null, { n: '', t: 'mes', m: [+b.dataset.m], g: [gk] }); }
      else if (a === 'sanborrar') { if (state.sanUno != null && confirm('¿Borrar este evento del plan?')) { state.sanDraft.splice(state.sanUno, 1); state.sanUno = null; sanGuardar(); } }
      else if (a === 'sanver') { state.desp = state.desp || {}; state.desp.sanlista = true; render(); setTimeout(function () { var h = document.getElementById('sanb' + b.dataset.i); if (h) { h.scrollIntoView({ block: 'start' }); window.scrollBy(0, -12); h.classList.add('sanflash'); } }, 30); }
      else if (a === 'sanhecho' || a === 'sandeshacer') {
        var SO = sanOkLeer(), sk = b.dataset.sk;
        if (a === 'sanhecho') { SO.v[sk] = today(); toast('Marcada como hecha'); }
        else if (confirm('¿Desmarcar esta vacuna?')) delete SO.v[sk]; else return;
        sanOkGuardar(SO); render();
      }
      else if (a === 'sanir') { state.desp = state.desp || {}; state.desp.sancal = true; state.msec = state.msec || {}; state.msec.tareas = 'Sanidad'; setTab('tareas'); setTimeout(function () { var g = $('#sangrp'); if (g) g.scrollIntoView(); }, 50); }
      else if (a === 'informe') abrirInforme();
      else if (a === 'poblacion') abrirPoblacion();
      else if (a === 'pobvista') { state.pobVista = b.dataset.pv; render(); window.scrollTo(0, 0); }
      else if (a === 'pobpdf') pdfPob(false);
      else if (a === 'ejtipo') { if (POBE && POBE.cargando) return; state.ejTipo = b.dataset.et; state.ejY = null; ejAuto(); }
      else if (a === 'ejy') { if (POBE && POBE.cargando) return; state.ejY = +b.dataset.ey; ejAuto(); }
      else if (a === 'ejcalc') { var PE = ejSel(); if (PE && !(POBE && POBE.cargando)) ejCalc(PE); }
      else if (a === 'ejfoto') ejFoto();
      else if (a === 'ejmovil') { if (!(POBE && POBE.cargando)) ejAuto(); }
      else if (a === 'ejverfoto') { var RF = EJC[b.dataset.fk]; if (RF && !(POBE && POBE.cargando)) { POBE = { R: RF, P: ejPeriodo(RF.tipo, RF.y), foto: b.dataset.fk }; render(); } }
      else if (a === 'ejpdf') pdfPob(true);
      else if (a === 'pobexcel') pobExcel();
      else if (a === 'pobvertb') { var fz = (POB && POB.filas || []).filter(function (x) { return String(x.id) === b.dataset.id && !x.sin && !x.error; })[0]; if (fz) state.pobTb = pobKey(fz); state.pobVista = 'tambo'; render(); window.scrollTo(0, 0); }
      else if (a === 'pobcerrar') { state.pobl = false; if (state.pobIni) { state.pobIni = false; state.inicio = true; } render(); window.scrollTo(0, 0); }
      else if (a === 'pobcalc') pobCalc(ejAuto);
      else if (a === 'pobtipo') { state.pobTipo = b.dataset.pt; render(); }
      else if (a === 'pobdist') { var dk = b.dataset.dk, dg = b.dataset.g || ''; state.pobDist = state.pobDist && state.pobDist.k === dk && state.pobDist.g === dg ? null : { k: dk, g: dg }; render(); }
      else if (a === 'pobir') { state.pobVista = 'rank'; state.pobGr = b.dataset.g || ''; render(); window.scrollTo(0, 0); }
      else if (a === 'base') exportarBase();
      else if (a === 'vetclave') copiarClaveVet();
      else if (a === 'basein') { closeSheet(); $('#baseFile').click(); }
      else if (a === 'ayu') { state.ayu = 'menu'; render(); window.scrollTo(0, 0); }
      else if (a === 'ayucerrar') { state.ayu = state.ayu && state.ayu !== 'menu' ? 'menu' : false; render(); window.scrollTo(0, 0); }
      else if (a === 'ayuenv') ayuEnviar(b.dataset.d);
      else if (a === 'ayusug') ayuUsarSug();
      else if (a === 'voy') { state.voy = true; state.voyLista = null; render(); window.scrollTo(0, 0); }
      else if (a === 'voycerrar') { if (state.voyLista) state.voyLista = null; else state.voy = false; render(); window.scrollTo(0, 0); }
      else if (a === 'voyleche') { state.voy = false; state.voyLista = null; setTab('leche'); }
      else if (a === 'voyplanilla') planillaElegir(A.addDays(today(), 1));
      else if (a === 'infcerrar') { state.informe = false; render(); window.scrollTo(0, 0); }
      else if (a === 'infpdf') pdfInforme();
      else if (a === 'tnuevo') { closeSheetT(); state.destino = 'nuevo'; $('#file').multiple = esVet(); $('#file').click(); }
      else if (a === 'tcerrar') closeSheetT();
      else if (a === 'unidad') cambiarUnidad();
      else if (a === 'compsecar') compartirSecar();
      else if (a === 'lnklista') { linksLista(); leerBloqLinks(); }
      else if (a === 'lnkbloq') { var lidb = b.dataset.l, ya = (state.bloqLinks || BLOQL).indexOf(lidb) >= 0, xr = linksMandados().filter(function (q) { return q.l === lidb; })[0]; bloquearLink(lidb, !ya, xr ? xr.n + (xr.r === 'op' ? ' (operario)' : '') + (xr.para ? ' · para ' + xr.para : '') + ' · ' + xr.f : ''); }
      else if (a === 'lnkpegbloq') { var tx = prompt('Pegá el link que querés bloquear'); var mt = tx && /#libreta=[a-f0-9]+\.[A-Za-z0-9_\-]+\.([A-Za-z0-9_\-]+\.[A-Za-z0-9_\-]+)/.exec(tx); if (tx && !mt) toast('Eso no es un link de libreta.'); else if (mt) { var pj = null; try { pj = JSON.parse(new TextDecoder().decode(unb64u(mt[1].split('.')[0]))); } catch (e) {} bloquearLink(linkId(mt[1]), true, (pj && pj.n ? pj.n + (pj.r === 'op' ? ' (operario)' : '') + ' · ' + pj.f : 'pegado')); } }
      else if (a === 'cardimg') { var scd = b.closest('section.card'); if (scd) compartirCard(scd); }
      else if (a === 'shdos') shDesdeSheet('gt');
      else if (a === 'shgraf') shDesdeSheet('g');
      else if (a === 'shtab') shDesdeSheet('t');
      else if (a === 'shtodo') shDesdeSheet('todo');
      else if (a === 'fichaimg') compartirFicha();
      else if (a === 'fichaimg1') fichaImagen(false);
      else if (a === 'fichaimg2') fichaImagen(true);
      else if (a === 'panelimg') compartirPanel();
      else if (a === 'evver') { state.evVer = !state.evVer; render(); }
      else if (a === 'evxls') evExcel();
      else if (a === 'inscalc') { var F = insFechas(); if (F[0] > F[1]) { toast('La fecha "del" tiene que ser anterior a la fecha "al".'); return; } state.insR = insCalc(F[0], F[1]); state.insR.d0 = F[0]; state.insR.d1 = F[1]; render(); }
      else if (a === 'inswa') insComprobanteWA();
      else if (a === 'instk') insTicket();
      else if (a === 'insver') { state.insVer = !state.insVer; render(); }
      else if (a === 'uok') cerrarUnidad(idsMarcados());
      else if (a === 'ucancel') cerrarUnidad(null);
    });
    document.addEventListener('change', function (e) {
      if (e.target.dataset && e.target.dataset.infdd) { var iv = e.target.value, ik = e.target.dataset.infdd; if (ik === 'z') state.infZ = iv === 'evo' ? 'evo' : +iv; else if (ik === 'c') state.infC = iv; else state.infIns = iv === '' ? null : (state.infInsL || [])[+iv] || null; render(); return; }
      if (e.target.id === 'rindr') { setP('rindcorte', String(Math.round(e.target.value))); render(); return; }
      if ((e.target.id === 'vomes' || e.target.id === 'pomes') && e.target.value) { state.vomes = e.target.value; render(); return; }
      if (e.target.dataset && e.target.dataset.gp) { var gP = gParams(), gv = String(e.target.value).trim(); gP[e.target.dataset.gp] = gv === '' ? '' : gv; setP('guach', JSON.stringify(gP)); render(); return; }
      if (e.target.id === 'simDesc') { state.simDesc = e.target.checked; setP('simdesc', state.simDesc ? '1' : ''); render(); return; }
      if (e.target.id === 'pobSel') { state.pobModo = e.target.value; render(); return; }
      if (e.target.id === 'pobGr') { state.pobGr = e.target.value; render(); return; }
      if (e.target.id === 'pobTb') { state.pobTb = e.target.value; render(); return; }
      if (e.target.classList && e.target.classList.contains('pobToro')) { pobToroSet(e.target.dataset.toro, e.target.checked); state.pobToroAb = true; render(); return; }
      if (e.target.id === 'finZaf' && e.target.value) { setP('finzaf', e.target.value.slice(5)); render(); return; }
      if ((e.target.id === 'cpmin' || e.target.id === 'cpmax') && e.target.value) { var cv = parseInt(e.target.value, 10); if (cv > 0) { setP(e.target.id, String(cv)); render(); } }
      if (e.target.id === 'ini21' && e.target.value) { state.ini21 = e.target.value; setP('ini21', state.ini21); render(); }
      if ((e.target.id === 'insd0' || e.target.id === 'insd1') && e.target.value) { var k = e.target.id === 'insd0' ? 'insD0' : 'insD1'; state[k] = e.target.value; setP(k.toLowerCase(), e.target.value); render(); return; }
      if (e.target.dataset && e.target.dataset.ip) { var Pp = insPrecios(), v = parseFloat(String(e.target.value).replace(',', '.')); Pp[e.target.dataset.ip] = isFinite(v) && v >= 0 ? v : null; setP('insprec', JSON.stringify(Pp)); if (state.insR) render(); return; }
      if (e.target.dataset && e.target.dataset.sf && e.target.tagName === 'SELECT') { sanInput(e.target); return; }
      if (e.target.id === 'seclr') { var ln = Math.round(e.target.value); if (SECLTS.indexOf(ln) >= 0) { state.secLts = ln; try { localStorage.setItem('libreta:seclts', String(ln)); } catch (x) {} render(); } return; }
      if (e.target.id === 'rindr') { var rv = document.getElementById('rindv'); if (rv) rv.textContent = Math.round(e.target.value) + '%'; return; }
      if (e.target.id === 'secr') { var sn = Math.round(e.target.value); if (SECS.indexOf(sn) >= 0) { A.setSecado(sn); try { localStorage.setItem('libreta:secado', String(sn)); } catch (x) {} render(); } return; }
      if ((e.target.id === 'evd0' || e.target.id === 'evd1') && e.target.value) { var ek = e.target.id === 'evd0' ? 'evD0' : 'evD1'; state[ek] = e.target.value; setP(e.target.id, e.target.value); if (state.evD0 > state.evD1) { if (ek === 'evD0') state.evD1 = state.evD0; else state.evD0 = state.evD1; setP('evd0', state.evD0); setP('evd1', state.evD1); } render(); return; }
      if (e.target.id === 'fsec' && e.target.value) { state.fsec = e.target.value; setP('fsec', state.fsec); render(); }
    });
    document.addEventListener('input', function (e) {
      if (e.target.id === 'seclr') { var lv = document.getElementById('seclv'); if (lv) lv.textContent = Math.round(e.target.value); return; }
      if (e.target.id === 'secr') { var sv = document.getElementById('secv'); if (sv) sv.textContent = Math.round(e.target.value); return; }
      if (e.target.dataset && e.target.dataset.sf && e.target.tagName !== 'SELECT') { sanInput(e.target); return; }
      if (e.target.dataset && e.target.dataset.vn) { var w = parseInt(e.target.value, 10); state.vtaDraft[e.target.dataset.vn] = w > 0 ? w : null; vtaCuenta(); return; }
      if (e.target.dataset && e.target.dataset.xn) { var v = parseInt(e.target.value, 10); state.xf[e.target.dataset.xn] = v > 0 ? v : null; xActualizarCuenta(); return; }
      if (e.target.id === 'q') { state.q = e.target.value; updateResults(); }
      if (e.target.id === 'qTambo') { var k = normNom(e.target.value), vis = 0; document.querySelectorAll('#ilist .itambo').forEach(function (b) { b.hidden = !!k && b.dataset.nom.indexOf(k) < 0; if (!b.hidden) vis++; }); var nd = $('#inada'); if (nd) nd.hidden = vis > 0; var il = $('#ilist'); if (il) il.hidden = !vis; }
    });
    document.addEventListener('keydown', function (e) {
      if (e.target.id === 'q' && e.key === 'Enter') {
        var res = A.search(lista(), state.q).filter(function (a) { return matchFiltro(a, state.filtro); });
        if (!res.length) res = A.search(DB.animales, state.q);
        if (!res.length) res = A.search(DB.bajas || [], state.q);
        if (res.length) { e.target.blur(); openFicha(res[0].rp); }
      }
      if (e.target.id === 'inNombre' && e.key === 'Enter') guardarSheet();
      if (e.target.id === 'actCod' && e.key === 'Enter') activarCodigo(e.target.value);
      if (e.key === 'Escape' && !$('#sheet').hidden) closeSheet();
      if (e.key === 'Escape' && !$('#sheetT').hidden) closeSheetT();
      if (e.key === 'Escape' && !$('#sheetU').hidden) cerrarUnidad(null);
    });
    $('#file').addEventListener('change', function (e) { var L = Array.prototype.slice.call(e.target.files || []); if (L[0]) state.inicio = false; if (L.length > 1) handleFiles(L); else handleFile(L[0]); e.target.value = ''; });
    $('#logoFile').addEventListener('change', function (e) { procesarLogo(e.target.files[0]); e.target.value = ''; });
    $('#baseFile').addEventListener('change', function (e) { importarBase(e.target.files[0]); e.target.value = ''; });
    $('#sheet').addEventListener('click', function (e) { if (e.target.id === 'sheet') closeSheet(); });
    $('#sheetT').addEventListener('click', function (e) { if (e.target.id === 'sheetT') closeSheetT(); });

    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(function () {});
    var listo = loadAll();
    state.inicio = esVet() && TAMBOS.lista.length > 0 && !/^#ficha-/.test(location.hash);
    // arreglo: nombres de tambo que quedaron con un link pegado
    listo.then(function () {
      var cambio = false;
      TAMBOS.lista.forEach(function (t) { var n = limpiarNombre(t.nombre); if (n !== (t.nombre || '')) { t.nombre = n; cambio = true; } });
      var n2 = limpiarNombre(PERFIL.nombre); if (n2 !== (PERFIL.nombre || '')) { PERFIL.nombre = n2; cambio = true; }
      if (cambio) { saveTambos(); savePerfil(); render(); }
    });
    vetDeHash();
    if (!leerLibreta()) { leerActivacion(); leerPrecarga(); listo.then(function () { setTimeout(actualizarDesdeLink, 800); }); }
    listo.then(function () { setTimeout(revisarBloqueos, 400); });
    listo.then(function () { setTimeout(sanFetch, 600); });
    root.addEventListener('online', sanFetch);
    root.addEventListener('online', revisarBloqueos);
    // al volver a la app (el iPhone deja la página abierta y no la recarga): si pasaron más de 10 minutos, se buscan datos nuevos del link
    var ultBusca = Date.now();
    function buscarAlVolver() { if (Date.now() - ultBusca < 600000) return; ultBusca = Date.now(); actualizarDesdeLink(); }
    document.addEventListener('visibilitychange', function () { if (!document.hidden) { revisarBloqueos(); buscarAlVolver(); } });
    root.addEventListener('pageshow', function (e) { if (e.persisted) buscarAlVolver(); });
    var desdeHash = function () { var r = rpDeHash(); if (r) state.rp = r; };
    desdeHash(); render();
    listo.then(function (cambio) { if (cambio) { desdeHash(); render(); } });
  }
})(typeof window !== 'undefined' ? window : this);
