// Testes da leitura da consulta de GFIP/eSocial (assets/gfip.js). Rodar: node tests/gfip.test.js
const assert = require('node:assert/strict');
const G = require('../assets/gfip.js');
const l = (doc, comp, cnpj, envio, valor, ext) => `GFIP ${doc} 1.234.567.890-1 ${comp} ${cnpj} 515 11 115 ${envio} NORMAL ${valor} 0,00 ${ext}`;
const A = '11.111.111/0001-11', B = '22.222.222/0001-22';
const r = G.interpretar([
  'Identificação do Filiado', 'Fonte Número do Documento NIT Competência CNPJ/CPF/CEI',
  l(1, '03/2006', A, '18/02/2019', '300,00', 'Sim'), l(2, '04/2006', A, '18/02/2019', '350,00', 'Sim'), l(3, '05/2006', A, '10/06/2006', '350,00', 'Não'),
  l(4, '06/2006', A, '18/02/2019', '350,00', 'Sim'),
  l(5, '04/2006', B, '20/02/2019', '1.200,50', 'Sim'),
  l(1, '03/2006', A, '18/02/2019', '300,00', 'Sim'), // repetida em outro PDF
  'eSocial 99 1.234.567.890-1 01/2020 333.333.333-33 701 1 1 05/02/2020 13º SALARIO 500,00 40,00 Nao'
].join('\n'));
assert.equal(r.linhas.length, 6, 'linhas lidas, sem repetir');
assert.deepEqual(r.empresas.map((e) => e.empresa), [A, B, '333.333.333-33']);
const a = r.empresas[0];
assert.equal(G.faixas(Object.keys(a.ext).map(Number)), '03/2006 a 04/2006; 06/2006');
assert.equal(G.faixas(Object.keys(a.meses).map(Number)), '03/2006 a 06/2006');
assert.equal(Object.keys(r.empresas[1].ext).length, 1);
assert.deepEqual(r.concomitantes.map((c) => G.rotulo(c.mes) + ':' + c.empresas.length), ['04/2006:2'], 'duas empresas na mesma competência');
assert.equal(r.empresas[2].linhas[0].tipo, '13º SALARIO');
assert.equal(r.empresas[2].linhas[0].extemp, false);
console.log('gfip ok');
