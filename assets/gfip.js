// Consulta de valores GFIP/eSocial (PDF do INSS): separa as competências extemporâneas por CNPJ. Só entra no arquivo único (tools/gerar-offline.js).
(function (root) {
  'use strict';
  // Linha da tabela: Fonte, nº do documento, NIT, competência, CNPJ/CPF/CEI, FPAS, categoria, código, envio, tipo, remuneração, valor retido, extemp.
  var RE_LINHA = /^(\S+)\s+(\d+)\s+\S+\s+(\d\d)\/(\d{4})\s+(\S+)\s+(?:\S+\s+){0,4}?(\d\d\/\d\d\/\d{4})\s+(.+?)\s+([\d.]+,\d{2})\s+([\d.]+,\d{2})\s+(Sim|Não|Nao)\s*$/i;

  function interpretar(texto) {
    var linhas = [], vistos = {};
    String(texto).split('\n').forEach(function (l) {
      var m = RE_LINHA.exec(l.trim());
      if (!m) return;
      var chave = m.slice(1).join('|');
      if (vistos[chave]) return; // mesma linha enviada em dois PDFs
      vistos[chave] = true;
      linhas.push({ fonte: m[1], doc: m[2], mes: (+m[4]) * 12 + (+m[3]) - 1, empresa: m[5], envio: m[6], tipo: m[7], valor: m[8], retido: m[9], extemp: /^s/i.test(m[10]) });
    });
    var porEmpresa = {}, porMes = {};
    linhas.forEach(function (r) {
      var e = porEmpresa[r.empresa] = porEmpresa[r.empresa] || { empresa: r.empresa, linhas: [], meses: {}, ext: {} };
      e.linhas.push(r); e.meses[r.mes] = true; if (r.extemp) e.ext[r.mes] = true;
      (porMes[r.mes] = porMes[r.mes] || {})[r.empresa] = true;
    });
    var empresas = Object.keys(porEmpresa).map(function (k) { return porEmpresa[k]; });
    empresas.forEach(function (e) { e.linhas.sort(function (a, b) { return a.mes - b.mes || a.envio.split('/').reverse().join('').localeCompare(b.envio.split('/').reverse().join('')); }); e.inicio = e.linhas[0].mes; });
    empresas.sort(function (a, b) { return a.inicio - b.inicio; });
    // Competências em que mais de uma empresa enviou informação.
    var concomitantes = Object.keys(porMes).map(Number).sort(function (a, b) { return a - b; }).filter(function (k) { return Object.keys(porMes[k]).length > 1; })
      .map(function (k) { return { mes: k, empresas: Object.keys(porMes[k]) }; });
    return { linhas: linhas, empresas: empresas, concomitantes: concomitantes };
  }

  function rotulo(k) { return ('0' + (k % 12 + 1)).slice(-2) + '/' + Math.floor(k / 12); }
  function faixas(meses) { // [3, 4, 5, 9] -> "03/2006 a 05/2006; 09/2006"
    var s = meses.slice().sort(function (a, b) { return a - b; }), g = [], a = null, b = null;
    s.forEach(function (k) { if (a !== null && k === b + 1) b = k; else { if (a !== null) g.push([a, b]); a = b = k; } });
    if (a !== null) g.push([a, b]);
    return g.map(function (x) { return x[0] === x[1] ? rotulo(x[0]) : rotulo(x[0]) + ' a ' + rotulo(x[1]); }).join('; ');
  }
  var api = { interpretar: interpretar, faixas: faixas, rotulo: rotulo };
  if (typeof module !== 'undefined' && module.exports) { module.exports = api; return; }
  root.GFIP = api;

  function iniciar() {
    var host = document.getElementById('gfip-painel'), C = root.CNIS;
    if (!host || !C) return;
    var arq = document.getElementById('gfip-arquivo'), msg = document.getElementById('gfip-msg'), saida = document.getElementById('gfip-resultado');
    var todas = document.getElementById('gfip-todas'), dados = null;
    function desenhar() {
      saida.textContent = '';
      if (!dados) return;
      var soExt = !todas.checked;
      var total = dados.empresas.reduce(function (t, e) { return t + Object.keys(e.ext).length; }, 0);
      saida.appendChild(C.el('p', 'nota-pendencias', total + ' competência(s) extemporânea(s) em ' + dados.empresas.length + ' empresa(s) (' + dados.linhas.length + ' registros lidos).'));
      dados.empresas.forEach(function (e) {
        var nExt = Object.keys(e.ext).length, nMes = Object.keys(e.meses).length;
        var box = C.el('section', 'gfip-empresa');
        box.appendChild(C.el('h3', null, e.empresa));
        box.appendChild(C.el('p', null, nExt + ' extemporânea(s) de ' + nMes + ' competência(s) informada(s).'));
        var lista = Object.keys(soExt ? e.ext : e.meses).map(Number);
        box.appendChild(C.el('p', 'gfip-faixas', lista.length ? (soExt ? 'Extemporâneas: ' : 'Competências: ') + faixas(lista) : 'Nenhuma competência extemporânea.'));
        var b = C.el('button', 'btn btn-leve', 'Ver valores'); b.type = 'button'; b.setAttribute('aria-expanded', 'false');
        var tab = C.el('div', 'gfip-tabela'); tab.hidden = true;
        var linhas = e.linhas.filter(function (r) { return !soExt || r.extemp; });
        tab.appendChild(C.tabela(['Competência', 'Remuneração', 'Valor retido', 'Envio', 'Tipo', 'Extemp.', 'Fonte'], linhas.map(function (r) { return [rotulo(r.mes), r.valor, r.retido, r.envio, r.tipo, r.extemp ? 'Sim' : 'Não', r.fonte]; })));
        b.addEventListener('click', function () { tab.hidden = !tab.hidden; b.setAttribute('aria-expanded', String(!tab.hidden)); b.textContent = tab.hidden ? 'Ver valores' : 'Ocultar valores'; });
        box.appendChild(b); box.appendChild(tab); saida.appendChild(box);
      });
      if (dados.concomitantes.length) {
        var c = C.el('section', 'gfip-empresa');
        c.appendChild(C.el('h3', null, 'Competências com informação de mais de uma empresa'));
        c.appendChild(C.el('p', 'gfip-faixas', dados.concomitantes.map(function (x) { return rotulo(x.mes) + ' (' + x.empresas.length + ' empresas)'; }).join('; ')));
        saida.appendChild(c);
      }
    }
    todas.addEventListener('change', desenhar);
    arq.addEventListener('change', function () {
      var fs = Array.prototype.slice.call(arq.files || []);
      if (!fs.length) return;
      msg.textContent = 'Lendo ' + fs.length + ' arquivo(s)…';
      Promise.all(fs.map(C.lerPdf)).then(function (t) {
        dados = interpretar(t.join('\n'));
        msg.textContent = dados.linhas.length ? '' : 'Não encontrei linhas de GFIP/eSocial. Use o PDF "Consulta valores CI GFIP/eSocial/INSS".';
        desenhar();
      }).catch(function (e) { msg.textContent = e.message; });
    });
  }
  if (typeof document !== 'undefined') { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar(); }
})(typeof window !== 'undefined' ? window : this);
