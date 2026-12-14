/* Lector del respaldo automático de DelPro (DeLaval), solo para el modo veterinario.
   El respaldo es un .zip con DelPro.bak (base de SQL Server sin comprimir, ~400 MB), DelPro.xml y logs.
   Se leen las páginas de la base directo del .bak, sin SQL Server, y se arman las mismas tablas que trae la exportación en CSV
   (las lee delpro.js). Para no tener 400 MB en memoria, DelPro.bak se descomprime de a pedazos dos veces:
   1ª pasada: catálogo de la base (tablas, columnas, páginas ocupadas); 2ª: solo las filas de las tablas que usa la libreta.
   Este archivo se baja recién la primera vez que se abre un respaldo así. */
(function (root) {
  'use strict';
  var PAGE = 8192;
  var TABLAS = ['BasicAnimal', 'AbstractAnimalEvent', 'XPObjectType', 'EventCalving', 'EventInsemination', 'EventPregCheck', 'EventExit',
    'EventCullDecision', 'EventAbortion', 'Semen', 'User', 'PermissionPolicyUser', 'TextLookupItem', 'AbstractGroup',
    'AnimalLactationSummary', 'HistoryAnimalDailyData', 'AnimalFarm', 'PedigreeInfo', 'EventBCS', 'DiagnosisTreatmentEvent', 'Diagnosis', 'Treatment'];
  var DIARIA = ['OID', 'DayDate', 'Animal', 'Group', 'LactationNumber', 'ReproStatus', 'DIM', 'DailyYield', 'Milkings', 'BasicAnimal'];
  // tablas del sistema de SQL Server (catálogo): unidades de asignación fijas
  var AU_ALLOC = '458752', AU_ROWSETS = '327680', AU_RSCOLS = '196608';

  function u16(u, i) { return u[i] | (u[i + 1] << 8); }
  function i16(u, i) { var v = u16(u, i); return v & 0x8000 ? v - 0x10000 : v; }
  function u32(u, i) { return (u[i] | (u[i + 1] << 8) | (u[i + 2] << 16) | (u[i + 3] << 24)) >>> 0; }
  function i32(u, i) { return u[i] | (u[i + 1] << 8) | (u[i + 2] << 16) | (u[i + 3] << 24); }
  function i64(u, i) { return (BigInt(i32(u, i + 4)) << 32n) | BigInt(u32(u, i)); }
  function uint(u, i, n) { var v = 0, m = 1; for (var k = 0; k < n; k++) { v += u[i + k] * m; m *= 256; } return v; }
  function ubig(u, i, n) { var v = 0n; for (var k = n - 1; k >= 0; k--) v = (v << 8n) | BigInt(u[i + k]); return v; }
  var DEC = {};
  function dec(enc, u) { var d = DEC[enc] || (DEC[enc] = new TextDecoder(enc)); return d.decode(u); }

  /* ---------- zip ---------- */
  function listaZip(buf) {
    var u = new Uint8Array(buf), e = -1;
    for (var i = u.length - 22; i >= Math.max(0, u.length - 65557); i--) if (u32(u, i) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('El .zip está dañado.');
    var n = u16(u, e + 10), p = u32(u, e + 16), L = {};
    if (p === 0xffffffff || n === 0xffff) { // zip64
      var l = e - 20; if (u32(u, l) === 0x07064b50) { var e64 = uint(u, l + 8, 8); n = uint(u, e64 + 32, 8); p = uint(u, e64 + 48, 8); }
    }
    for (var k = 0; k < n; k++) {
      if (u32(u, p) !== 0x02014b50) break;
      var met = u16(u, p + 10), cs = u32(u, p + 20), us = u32(u, p + 24), ln = u16(u, p + 28), lx = u16(u, p + 30), lc = u16(u, p + 32), off = u32(u, p + 42);
      if (cs === 0xffffffff || us === 0xffffffff || off === 0xffffffff) {
        var x = p + 46 + ln, fin = x + lx;
        while (x + 4 <= fin) { var id = u16(u, x), sz = u16(u, x + 2), q = x + 4;
          if (id === 1) { if (us === 0xffffffff) { us = uint(u, q, 8); q += 8; } if (cs === 0xffffffff) { cs = uint(u, q, 8); q += 8; } if (off === 0xffffffff) off = uint(u, q, 8); }
          x += 4 + sz; }
      }
      var nm = new TextDecoder().decode(u.subarray(p + 46, p + 46 + ln)).replace(/\\/g, '/');
      L[nm.replace(/^.*\//, '').toLowerCase()] = L[nm.replace(/^.*\//, '').toLowerCase()] || { met: met, cs: cs, us: us, off: off, nm: nm };
      p += 46 + ln + lx + lc;
    }
    return L;
  }
  function datosZip(buf, x) { var u = new Uint8Array(buf), o = x.off, ini = o + 30 + u16(u, o + 26) + u16(u, o + 28); return u.subarray(ini, ini + x.cs); }
  // devuelve un lector de los bytes descomprimidos, de a pedazos (de 1 MB comprimido por vez)
  function lector(buf, x) {
    var d = datosZip(buf, x), pos = 0;
    var src = new ReadableStream({ pull: function (c) { if (pos >= d.length) { c.close(); return; } var n = Math.min(1 << 20, d.length - pos); c.enqueue(d.slice(pos, pos + n)); pos += n; } });
    if (x.met === 0) return src.getReader();
    if (x.met !== 8) throw new Error('Compresión del .zip no soportada.');
    if (!root.DecompressionStream) throw new Error('Este navegador no puede abrir el .zip. Usá Chrome o Safari actualizados.');
    return src.pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  }
  function texto(buf, x) {
    var rd = lector(buf, x), partes = [];
    return (function sig() { return rd.read().then(function (r) { if (r.done) { var n = 0; partes.forEach(function (p) { n += p.length; }); var t = new Uint8Array(n), o = 0; partes.forEach(function (p) { t.set(p, o); o += p.length; }); return new TextDecoder().decode(t); } partes.push(r.value); return sig(); }); })();
  }

  // recorre DelPro.bak de a páginas de 8 KB: fn(página, posición en el .bak); avance(fracción) de vez en cuando
  // el desfase de las páginas dentro del .bak cambia según el respaldo (512 en Longley, 0 en Gobel): se elige el que más páginas encuentra
  function paginas(buf, x, ini, fn, avance) {
    var rd = lector(buf, x), total = x.us || 1, leido = 0, resto = null, base = 0, cab = [], ncab = 0, CAB = 2001 * PAGE, hecho = false, fijo = ini != null;
    function cuenta(u, i0) { var n = 0; for (var o = i0; o + PAGE <= u.length && o < i0 + 2000 * PAGE; o += PAGE) if (u[o] === 1 && u16(u, o + 36) === 1) n++; return n; }
    function recorrer(u, desde) { // u empieza en la posición 'base' del .bak
      var o = desde;
      for (; o + PAGE <= u.length; o += PAGE) fn(u.subarray(o, o + PAGE), base + o);
      resto = o < u.length ? u.slice(o) : null; base += o;
    }
    function pegar(a, b) { if (!a) return b; var t = new Uint8Array(a.length + b.length); t.set(a); t.set(b, a.length); return t; }
    var ultimo = 0;
    return (function sig() {
      return rd.read().then(function (r) {
        if (!r.done) { leido += r.value.length; if (avance && leido - ultimo > 8e6) { ultimo = leido; avance(Math.min(1, leido / total)); } }
        if (!hecho) {
          if (!r.done) { cab.push(r.value); ncab += r.value.length; }
          if (ncab < (fijo ? ini + PAGE : CAB) && !r.done) return sig();
          var u = new Uint8Array(ncab), q = 0; cab.forEach(function (c) { u.set(c, q); q += c.length; }); cab = null;
          if (!fijo) { var mejor = 0, mx = -1; for (var i0 = 0; i0 < PAGE; i0 += 512) { var c = cuenta(u, i0); if (c > mx) { mx = c; mejor = i0; } } ini = mejor; }
          hecho = true; base = 0; recorrer(u, ini);
          return r.done ? ini : sig();
        }
        if (r.done) return ini;
        recorrer(pegar(resto, r.value), 0);
        return sig();
      });
    })();
  }

  /* ---------- registros de una página ---------- */
  function registros(pg, fn) {
    var n = u16(pg, 22);
    for (var i = 0; i < n; i++) {
      var off = u16(pg, PAGE - 2 - 2 * i);
      if (!off || off >= PAGE) continue;
      var sa = pg[off]; if (((sa >> 1) & 7) > 1) continue; // solo filas de datos (no fantasmas, índices, etc.)
      var fend = u16(pg, off + 2), p = off + fend, ncol = u16(pg, p); p += 2;
      var nb = (ncol + 7) >> 3, nul = p; p += nb;
      var vs = [], ve = [], vx = [];
      if (sa & 0x20) {
        var nv = u16(pg, p); p += 2; var st = p + 2 * nv;
        for (var k = 0; k < nv; k++) { var e = u16(pg, p + 2 * k), cx = !!(e & 0x8000); e = off + (e & 0x7fff); vs.push(st); ve.push(e >= st ? e : st); vx.push(cx); st = e; }
      }
      fn({ pg: pg, off: off, fend: fend, ncol: ncol, nul: nul, vs: vs, ve: ve, vx: vx });
    }
  }
  function esNulo(r, i) { return i >= r.ncol || !!(r.pg[r.nul + (i >> 3)] & (1 << (i & 7))); }
  function vr(r, i) { return i < r.vs.length ? r.pg.subarray(r.vs[i], r.ve[i]) : new Uint8Array(0); }

  /* ---------- valores (con el mismo formato que la exportación en CSV) ---------- */
  var pad = function (n, w) { n = String(n); while (n.length < (w || 2)) n = '0' + n; return n; };
  var D2000 = Date.UTC(2000, 0, 1), DIAS0001 = 730119, D1900 = Date.UTC(1900, 0, 1);
  function fechaHora(ms, soloFecha) {
    var d = new Date(ms), s = pad(d.getUTCFullYear(), 4) + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
    if (soloFecha) return s;
    s += ' ' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ':' + pad(d.getUTCSeconds());
    var m = d.getUTCMilliseconds(); return m ? s + '.' + pad(m, 3) : s;
  }
  function num(v) { return Number.isInteger(v) && Math.abs(v) < 1e15 ? String(v) : String(v); }
  function decimal(v, scale) { var neg = v < 0n; if (neg) v = -v; var s = v.toString(); if (scale > 0) { while (s.length <= scale) s = '0' + s; s = s.slice(0, s.length - scale) + '.' + s.slice(s.length - scale); } return (neg ? '-' : '') + s; }
  function valor(xt, u, i, n, scale) {
    switch (xt) {
      case 56: return String(i32(u, i));
      case 127: return i64(u, i).toString();
      case 52: return String(i16(u, i));
      case 48: return String(u[i]);
      case 62: return num(new DataView(u.buffer, u.byteOffset + i, 8).getFloat64(0, true));
      case 59: return num(parseFloat(new DataView(u.buffer, u.byteOffset + i, 4).getFloat32(0, true).toPrecision(7)));
      case 61: return fechaHora(D1900 + i32(u, i + 4) * 864e5 + Math.round(u32(u, i) * 10 / 3));
      case 58: return fechaHora(D1900 + u16(u, i + 2) * 864e5 + u16(u, i) * 6e4);
      case 40: return fechaHora(D2000 + (uint(u, i, 3) - DIAS0001) * 864e5, true);
      case 42: case 43: {
        var tl = n - 3 - (xt === 43 ? 2 : 0), t = uint(u, i, tl), dd = uint(u, i + tl, 3);
        var ms = scale <= 3 ? t * Math.pow(10, 3 - scale) : Math.floor(t / Math.pow(10, scale - 3));
        return fechaHora(D2000 + (dd - DIAS0001) * 864e5 + ms);
      }
      case 41: { var tk = uint(u, i, n), sg = tk / Math.pow(10, scale), h = Math.floor(sg / 3600), mi = Math.floor(sg % 3600 / 60), se = Math.floor(sg % 60); return h + ':' + pad(mi) + ':' + pad(se); }
      case 106: case 108: { var m = ubig(u, i + 1, n - 1); return decimal(u[i] === 1 ? m : -m, scale); }
      case 60: return decimal(i64(u, i), 4);
      case 122: return decimal(BigInt(i32(u, i)), 4);
      case 36: { var h2 = function (a, b, rev) { var s = ''; if (rev) for (var k = b - 1; k >= a; k--) s += pad(u[i + k].toString(16)); else for (var k2 = a; k2 < b; k2++) s += pad(u[i + k2].toString(16)); return s; };
        return h2(0, 4, 1) + '-' + h2(4, 6, 1) + '-' + h2(6, 8, 1) + '-' + h2(8, 10) + '-' + h2(10, 16); }
      case 167: case 175: case 35: return dec('windows-1252', u.subarray(i, i + n));
      case 231: case 239: case 99: return dec('utf-16le', u.subarray(i, i + n));
    }
    var s = ''; for (var k3 = 0; k3 < n; k3++) s += pad(u[i + k3].toString(16)); return s;
  }
  var FIXLEN = { 56: 4, 127: 8, 52: 2, 48: 1, 62: 8, 59: 4, 61: 8, 58: 4, 40: 3, 36: 16, 60: 8, 122: 4 };

  /* ---------- catálogo ---------- */
  function catalogo(sis, alloc) {
    // sis: { au: [páginas ordenadas] } de las tablas del sistema
    function regs(au) { var R = []; (sis[au] || []).forEach(function (pg) { registros(pg, function (r) { R.push(r); }); }); return R; }
    var fx = function (r) { return r.off + 4; }, largo = function (r) { return r.fend - 4; };
    var AU = regs(AU_ALLOC).map(function (r) { var o = fx(r); return { auid: i64(r.pg, o).toString(), type: r.pg[o + 8], owner: i64(r.pg, o + 9).toString() }; });
    var RS = regs(AU_ROWSETS).map(function (r) { var o = fx(r); return { rs: i64(r.pg, o).toString(), maj: i32(r.pg, o + 9), min: i32(r.pg, o + 13), rows: largo(r) >= 35 ? Number(i64(r.pg, o + 27)) : 0 }; });
    var rowset = function (maj) { var x = RS.filter(function (r) { return r.maj === maj && r.min === 1; })[0]; if (!x) throw new Error('No encontré el catálogo de la base en el respaldo.'); return x.rs; };
    var OBJ = regs(rowset(34)).map(function (r) { var o = fx(r); return { id: i32(r.pg, o), nsclass: r.pg[o + 8], type: String.fromCharCode(r.pg[o + 13], r.pg[o + 14]), name: r.vs.length ? dec('utf-16le', vr(r, 0)) : '' }; });
    var COL = regs(rowset(41)).map(function (r) { var o = fx(r); return { id: i32(r.pg, o), number: i16(r.pg, o + 4), colid: i32(r.pg, o + 6), xt: r.pg[o + 10], len: i16(r.pg, o + 15), prec: r.pg[o + 17], scale: r.pg[o + 18], name: r.vs.length ? dec('utf-16le', vr(r, 0)) : null }; });
    var RSC = regs(AU_RSCOLS).map(function (r) { var o = fx(r); return { rs: i64(r.pg, o).toString(), colid: i32(r.pg, o + 8), offset: i32(r.pg, o + 40), nullbit: i32(r.pg, o + 44), bitpos: i16(r.pg, o + 48) }; });
    var T = {};
    OBJ.forEach(function (o) {
      if (o.type !== 'U ' || o.nsclass !== 0 || TABLAS.indexOf(o.name) < 0) return;
      var rs = RS.filter(function (r) { return r.maj === o.id && r.min <= 1; })[0]; if (!rs) return;
      var au = AU.filter(function (a) { return a.owner === rs.rs && a.type === 1; })[0]; if (!au) return;
      var meta = {}; COL.forEach(function (c) { if (c.id === o.id && c.number === 0) meta[c.colid] = c; });
      var cols = RSC.filter(function (c) { return c.rs === rs.rs; }).sort(function (a, b) { return a.colid - b.colid; }).map(function (c) {
        var m = meta[c.colid]; if (!m || !m.name) return null;
        var off = c.offset & 0xffff; if (off & 0x8000) off -= 0x10000;
        return { name: m.name, xt: m.xt, len: m.len, scale: m.scale, off: off, nb: (c.nullbit & 0xffff) - 1, bp: c.bitpos };
      }).filter(Boolean);
      T[o.name] = { au: au.auid, cols: cols, base: rs.rows };
    });
    return T;
  }

  function fila(r, cols, intern) {
    var row = new Array(cols.length);
    for (var j = 0; j < cols.length; j++) {
      var c = cols[j], v = '';
      if (!esNulo(r, c.nb)) {
        if (c.off < 0) {
          var i = -c.off - 1;
          if (i < r.vs.length && !r.vx[i]) { var n = r.ve[i] - r.vs[i]; v = n > 0 ? valor(c.xt, r.pg, r.vs[i], n, c.scale) : ''; } else v = null;
        } else if (c.xt === 104) v = r.pg[r.off + c.off] & (1 << c.bp) ? '1' : '0';
        else v = valor(c.xt, r.pg, r.off + c.off, FIXLEN[c.xt] || c.len, c.scale);
      } else v = null;
      if (intern && v) { var w = intern.get(v); if (w === undefined) intern.set(v, v); else v = w; }
      row[j] = v;
    }
    return row;
  }

  function tablas(buf, nombre, op) {
    op = op || {};
    var aviso = op.progreso || function () {};
    var L = listaZip(buf), X = L['delpro.bak'];
    if (!X) throw new Error('El .zip no trae DelPro.bak.');
    var info = '';
    var pXml = L['delpro.xml'] ? texto(buf, L['delpro.xml']).catch(function () { return ''; }) : Promise.resolve('');
    // 1ª pasada: última versión de cada página, mapas de páginas ocupadas (PFS) y páginas del catálogo
    var ult = new Map(), pfs = {}, sisP = {}, ini = null, hay = 0;
    return pXml.then(function (x) { info = x; aviso('Leyendo respaldo de DelPro… (1 de 2)'); return paginas(buf, X, null, function (pg, pos) {
      if (pg[0] !== 1) return;
      var pid = u32(pg, 32); if (u16(pg, 36) !== 1 || pid > 5e7) return;
      ult.set(pid, pos); hay++;
      if (pg[1] === 11) { pfs[pid] = pg.slice(100, 100 + 8088); return; }
      if (pg[1] === 1 && i32(pg, 24) < 256 && i16(pg, 6) >= 0) sisP[pid] = { pos: pos, pg: pg.slice() };
    }, function (f) { aviso('Leyendo respaldo de DelPro… ' + Math.round(f * 45) + '%'); }); }).then(function (i0) {
      ini = i0;
      if (hay < 100) throw new Error('No encontré la base dentro del respaldo: en DelPro hay que desactivar la compresión del respaldo.');
      function ocupada(pid) {
        var b = pid < 8088 ? 1 : Math.floor(pid / 8088) * 8088, d = pfs[b];
        if (!d) return true; var i = pid - (b === 1 ? 0 : b);
        return i < d.length ? !!(d[i] & 0x40) : true;
      }
      var sis = {};
      Object.keys(sisP).map(Number).sort(function (a, b) { return a - b; }).forEach(function (pid) {
        var s = sisP[pid]; if (ult.get(pid) !== s.pos || !ocupada(pid)) return;
        var au = ((BigInt(i16(s.pg, 6)) << 48n) | (BigInt(i32(s.pg, 24)) << 16n)).toString();
        (sis[au] = sis[au] || []).push(s.pg);
      });
      sisP = null;
      var C = catalogo(sis); sis = null;
      var falta = TABLAS.filter(function (t) { return !C[t]; });
      if (falta.length) throw new Error('El respaldo no trae las tablas de DelPro que hacen falta (' + falta.join(', ') + ').');
      // 2ª pasada: filas de las tablas que usa la libreta
      var porAU = {}, R = {};
      TABLAS.forEach(function (t) {
        var cols = C[t].cols;
        if (t === 'HistoryAnimalDailyData') cols = cols.filter(function (c) { return DIARIA.indexOf(c.name) >= 0; });
        var gc = -1; cols.forEach(function (c, j) { if (c.name === 'GCRecord') gc = j; });
        var y = -1; if (t === 'HistoryAnimalDailyData') cols.forEach(function (c, j) { if (c.name === 'DailyYield') y = j; });
        R[t] = { cols: cols, rows: [], gc: gc, y: y, intern: t === 'HistoryAnimalDailyData' || t === 'AbstractAnimalEvent' ? new Map() : null };
        porAU[C[t].au] = R[t];
      });
      aviso('Leyendo respaldo de DelPro… 45%');
      return paginas(buf, X, ini, function (pg, pos) {
        if (pg[0] !== 1 || pg[1] !== 1) return;
        var pid = u32(pg, 32); if (ult.get(pid) !== pos || !ocupada(pid)) return;
        var idx = i16(pg, 6); if (idx < 0) return;
        var au = ((BigInt(idx) << 48n) | (BigInt(i32(pg, 24)) << 16n)).toString(), t = porAU[au]; if (!t) return;
        registros(pg, function (r) {
          var row = fila(r, t.cols, t.intern);
          if (t.gc >= 0 && row[t.gc] != null) return; // registro borrado en DelPro
          if (t.y >= 0 && !(+row[t.y] > 0)) return;   // día sin leche: la libreta no lo usa
          t.rows.push(row);
        });
      }, function (f) { aviso('Leyendo respaldo de DelPro… ' + (45 + Math.round(f * 55)) + '%'); }).then(function () {
        var T = {};
        TABLAS.forEach(function (t) {
          var x = R[t], h = {}; x.cols.forEach(function (c, j) { h[c.name] = j; });
          T[t] = { h: h, r: x.rows, base: C[t].base, c: function (row, k) { var j = h[k]; return j == null ? '' : row[j] == null ? '' : row[j]; } };
          x.intern = null;
        });
        var m = /backupdate="(\d{4})(\d\d)(\d\d)/.exec(info || '');
        T['_info.txt'] = 'backup=' + (nombre || '') + '\nfecha_backup=' + (m ? m[1] + '-' + m[2] + '-' + m[3] : '') + '\norigen=respaldo DelPro .bak\n';
        return T;
      });
    });
  }
  // ¿es un .zip con el respaldo de DelPro (DelPro.bak)?
  function es(buf) { try { var u = new Uint8Array(buf, 0, 4); if (u[0] !== 0x50 || u[1] !== 0x4b) return false; return !!listaZip(buf)['delpro.bak']; } catch (e) { return false; } }

  var api = { tablas: tablas, es: es };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.DelproBak = api;
})(typeof window !== 'undefined' ? window : this);
