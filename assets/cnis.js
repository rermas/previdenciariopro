/*
 * Análise de CNIS: tempo contado, competências, salários faltantes e pendências.
 * Todo o processamento acontece no navegador. Nada é enviado, gravado ou lembrado.
 *
 * Layout lido (extrato do Portal CNIS):
 *   - cada registro começa por "Seq. NIT ..." e pode ser vínculo, benefício ou evento previdenciário;
 *   - as remunerações vêm em grade de até 3 pares "competência valor [indicadores]" por linha;
 *   - "Remunerações Décimo Terceiro" é uma seção à parte e não entra na contagem de competências;
 *   - o fim do extrato traz a tabela de salários consolidados e a legenda, que são ignoradas.
 */
(function (root) {
  'use strict';

  var BASE = '';
  try { BASE = document.currentScript.src.replace(/[^\/]*$/, ''); } catch (e) { /* node */ }

  // Competências são contadas como índice de mês: ano * 12 + (mês - 1).
  var INICIO_PBC = 1994 * 12 + 6; // 07/1994: antes disso o CNIS costuma não trazer remunerações

  var MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

  // <indicadores> Gerado por tools/gerar-indicadores.js a partir de dados/indicadores.json. Não edite à mão.
  // Fonte: Portaria DIRBEN/INSS nº 990, de 28/03/2022, Anexo V (Relação dos indicadores disponibilizados no CNIS), alterada pela Portaria DIRBEN/INSS nº 1.316, de 24/11/2025. Conferido em 18/10/2026.
  // [gravidade, descrição oficial, efeito]. Efeito: vinculo/competencia = não computado até tratar; mandato = até 18/09/2004 não conta como empregado;
  // datas-* = trecho alterado por processo trabalhista precisa de prova; idade-minima; tc = só fora da aposentadoria por tempo sem complementação;
  // minimo = tratado pelo valor; atencao = sem exclusão automática; info = informativo.
  var INDICADORES = {
    "PDESFAZ-AJ-EC103": ["atencao", "pendência por desfazimento de agrupamento ou utilização", "atencao"],
    "PMOV-INCONSIST": ["atencao", "pendência de registro inconsistente de movimentação entre competências", "atencao"],
    "PREM-BLOQ-EC103": ["atencao", "pendência de bloqueio de remuneração/contribuição para ajuste entre competências", "atencao"],
    "PSC-MEN-SM-EC103": ["atencao", "pendência que sinaliza que a competência possui salário de contribuição menor do que o mínimo. Competência não tratada, passível de complementação, utilização ou agrupamento", "minimo"],
    "PREC-CDCONC": ["atencao", "recolhimento ou período atividade de contribuinte em dobro concomitante com outro TFV (Tipo de Filiado no Vínculo)", "competencia"],
    "PREC-COD1821": ["atencao", "recolhimento com código de pagamento 1821 - Mandato Eletivo", "competencia"],
    "PREC-CSE": ["atencao", "recolhimento de segurado especial pendente de comprovação da atividade", "competencia"],
    "PREC-FACULTCONC": ["atencao", "recolhimento ou período de contribuinte facultativo concomitante com outros vínculos", "competencia"],
    "PREC-FBR": ["atencao", "recolhimento de segurado Facultativo de Baixa Renda não validado", "competencia"],
    "FBR-AUT-BAT": ["atencao", "recolhimento de segurado Facultativo de Baixa Renda com atualização cadastral/elos no CNIS aguardando batimentos", "competencia"],
    "FBR-AUT-CONCBEN": ["atencao", "recolhimento de segurado Facultativo de Baixa Renda concomitante com benefício incompatível (previdenciário/BPC/PA)", "competencia"],
    "FBR-AUT-CONCQSA": ["atencao", "recolhimento de segurado Facultativo de Baixa Renda participante de quadro societário (QSA) de empresa", "competencia"],
    "FBR-AUT-CONCSD": ["atencao", "recolhimento de segurado Facultativo de Baixa Renda concomitante com período de Seguro Desemprego (SD/SDPA)", "competencia"],
    "FBR-AUT-DUPGRUPFAM": ["atencao", "recolhimento de segurado Facultativo de Baixa Renda com duplicidade de grupo familiar", "competencia"],
    "FBR-AUT-EXPCAD": ["atencao", "recolhimento de segurado Facultativo de Baixa Renda sem atualização bienal no CadÚnico", "competencia"],
    "FBR-AUT-FACULTCONC": ["atencao", "recolhimento de segurado Facultativo de Baixa Renda concomitante com filiação incompatível (segurado obrigatório)", "competencia"],
    "FBR-AUT-OBITO": ["atencao", "recolhimento de segurado Facultativo de Baixa Renda com óbito anterior à competência de referência ou à data do pagamento", "competencia"],
    "FBR-AUT-PENDCAD": ["atencao", "recolhimento de segurado Facultativo de Baixa Renda com indicação de invalidação por ausência de cadastro no CadÚnico", "competencia"],
    "FBR-AUT-PENDPROCES": ["atencao", "recolhimento de segurado Facultativo de Baixa Renda pendente de processamento no CadÚnico", "competencia"],
    "FBR-AUT-RENPES": ["atencao", "recolhimento de segurado Facultativo de Baixa Renda com renda pessoal informada no CadÚnico", "competencia"],
    "FBR-AUT-RENSUP": ["atencao", "recolhimento de segurado Facultativo de Baixa Renda com renda familiar superior a 2 salários mínimos", "competencia"],
    "PREC-FBR-ANT": ["atencao", "recolhimento de segurado Facultativo de Baixa Renda anterior a 09/2011 (inválido)", "competencia"],
    "PREC-LC150-DOM": ["atencao", "pagamento de doméstica em GPS em período de remuneração de fonte INSS/eSocial", "competencia"],
    "PREC-MENOR-MIN": ["atencao", "recolhimento abaixo do valor mínimo", "minimo"],
    "PREC-OBITO": ["atencao", "competência do recolhimento posterior ao mês do óbito", "competencia"],
    "PREC-PMIG-DOM": ["atencao", "recolhimento de empregado doméstico sem comprovação de vínculo", "competencia"],
    "PREM-EXT": ["atencao", "remuneração informada fora do prazo, passível de comprovação", "competencia"],
    "PREM-TSVE-PER-QUARENTENA": ["atencao", "remuneração informada após o término do TSVE referente ao período de Quarentena", "competencia"],
    "PREM-TSVE-PER-TERM-JUD": ["atencao", "pendência de Remuneração após o término do TSVE reconhecido judicialmente com data anterior a competências de remunerações já informadas no eSocial", "competencia"],
    "PREM-TSVE-POS-QUARENTENA": ["atencao", "pendência de Remuneração informada para TSVE após o período de Quarentena", "competencia"],
    "PREM-TSVE-POS-TERM-JUD": ["atencao", "pendência de Remuneração após o período entre o término do TSVE e o último dia trabalhado", "competencia"],
    "PREM-TSVE-PROC-TRAB": ["atencao", "pendência de Reconhecimento de Remuneração de Trabalhador sem Vínculo oriundo de Processo Trabalhista", "competencia"],
    "PDT-NASC-FIL-INV": ["atencao", "idade do filiado menor que a permitida pela legislação", "idade-minima"],
    "PDT-NASC-FIL-MENOR-INV": ["atencao", "idade do filiado menor aprendiz menor que a permitida pela legislação", "idade-minima"],
    "PREM-NASC": ["atencao", "remuneração antes da data de nascimento do Filiado", "competencia"],
    "PDARF-ALT-COMP-FORA-VIG": ["info", "indicador de Darf incluído por alteração de competência fora do período de vigência", "info"],
    "PDARF-ALT-CPF": ["info", "darf desassociado do CPF originário pela RFB", "info"],
    "PDARF-EVENTO-INCONSISTENTE": ["info", "evento inconsistente", "info"],
    "PDARF-INV-ALT-CODRECEITA": ["info", "indicador de Darf invalidado por alteração pela RFB para código de receita não tratado", "info"],
    "PDARF-RESTIT-PARCIAL": ["info", "indicador de Darf com Valor Restituído Parcial", "info"],
    "PDARF-RESTIT-TOTAL": ["info", "indicador de Darf com Valor Restituído Total", "info"],
    "PNIT-CRIT": ["atencao", "nIT em faixa crítica", "atencao"],
    "PNIT-IND": ["atencao", "nIT Indeterminado", "atencao"],
    "PNIT-O094": ["atencao", "nIT invalidado pertencente à faixa crítica do tipo Ofício INSS 094", "atencao"],
    "PNIT-SC": ["atencao", "nIT não encontrado cadastrado/inexistente", "atencao"],
    "PNIT-SUP": ["atencao", "nIT com indício de superposição de dados", "atencao"],
    "PSE-NEG": ["atencao", "período Segurado Especial Negativo", "vinculo"],
    "PSE-PEN": ["atencao", "período Segurado Especial Pendente", "vinculo"],
    "PSE-POS": ["atencao", "período Segurado Especial Positivo", "atencao"],
    "NDET": ["atencao", "data de início de atividade foi estimada na migração", "atencao"],
    "PADM-EMPR": ["atencao", "data de admissão anterior ao início da atividade do empregador", "atencao"],
    "PCEI-EQP-INV": ["atencao", "empregador com identificador inválido", "atencao"],
    "PDIV-DADOS-GFIP": ["atencao", "vínculo ou remuneração pendente por divergência de dado cadastral do trabalhador em GFIP", "vinculo"],
    "PEMP-CAD": ["atencao", "faltam dados cadastrais do empregador (CNPJ ou CEI)", "vinculo"],
    "PEMP-IDINV": ["atencao", "empregador com identificador inválido", "atencao"],
    "PEXT": ["atencao", "vínculo com informação extemporânea, passível de comprovação", "vinculo"],
    "PREC-COD1821_FORA_VIG": ["atencao", "recolhimento com código de pagamento 1821 - mandato eletivo, fora da vigência", "competencia"],
    "PREM-EMPR": ["atencao", "remunerações após a data de encerramento da atividade do empregador", "competencia"],
    "PREM-FORA-ATIV-INTERM": ["atencao", "remuneração de trabalho intermitente fora do período de atividade de intermitente", "competencia"],
    "PREM-FORA-CONVOC": ["atencao", "remuneração de trabalho intermitente não coberta por Convocatória", "competencia"],
    "PREM-FORA-REINTEG-ANISTIA": ["atencao", "pendência de Remuneração fora do período da Reintegração por Anistia Legal", "competencia"],
    "PREM-FORA-REINTEG-OUTROSTIPOS": ["atencao", "pendência de Remuneração fora do período da Reintegração por iniciativa do empregador ou por outros motivos", "competencia"],
    "PREM-FORA-REINTEG-PROC-TRAB": ["atencao", "pendência de Remuneração fora do período da Reintegração oriunda de Processo Trabalhista", "competencia"],
    "PREM-FVIN": ["atencao", "remuneração após o fim do vínculo", "competencia"],
    "PREM-IVIN": ["atencao", "remuneração antes do início do vínculo", "competencia"],
    "PREM-OBITO": ["atencao", "remuneração após óbito", "competencia"],
    "PREM-PER-DESLIG-APOSENT": ["atencao", "pendência de Remuneração após o desligamento por aposentadoria de servidor com data anterior à competência de remuneração já informada no eSocial", "competencia"],
    "PREM-PER-DESLIG-JUD": ["atencao", "pendência de Remuneração após o desligamento reconhecido judicialmente com data anterior à competência de remuneração já informada no eSocial", "competencia"],
    "PREM-POS-DESLIG-APOSENT": ["atencao", "pendência de Remuneração após o período entre o desligamento por aposentadoria de servidor e o último dia trabalhado", "competencia"],
    "PREM-POS-DESLIG-JUD": ["atencao", "pendência de Remuneração após o período entre o desligamento e o último dia trabalhado", "competencia"],
    "PREM-POSQRT": ["atencao", "remuneração posterior ao período de quarentena", "competencia"],
    "PREM-POS-QUARENTENA": ["atencao", "pendência de Remuneração informada após o período de Quarentena", "competencia"],
    "PREM-REINTEG-ANISTIA": ["atencao", "pendência em Remuneração de período de Anistia Legal", "competencia"],
    "PREM-REINTEG-OUTROSTIPOS": ["atencao", "pendência em Remuneração de período de Reintegração por iniciativa do empregador ou por outros motivos", "competencia"],
    "PREM-VINC-PROC-TRAB": ["atencao", "pendência de Reconhecimento de Remuneração no Vínculo oriunda de Processo Trabalhista", "competencia"],
    "PRES-EMPR": ["atencao", "data de rescisão posterior à data de encerramento da atividade do empregador", "atencao"],
    "PRPPS": ["atencao", "vínculo de empregado com informações de Regime Próprio (Servidor Público)", "atencao"],
    "PRPSE": ["atencao", "vínculo de empregado do Regime de Previdência no Exterior", "vinculo"],
    "PSUC-DIVERG-DT-ADM": ["info", "pendência que indica que o vínculo é sucessor e foram encontradas uma ou mais divergências envolvendo a data de admissão do vínculo sucedido e este sucessor", "info"],
    "PVIN-ADMISSAO-DESLIG-PROC-TRAB": ["atencao", "pendência por Alteração da Data de Admissão e Inclusão ou Alteração da Data de Desligamento, oriundas de Processo Trabalhista", "datas"],
    "PVIN-ADMISSAO-PROC-TRAB": ["atencao", "pendência por Alteração da Data de Admissão oriunda de Processo Trabalhista", "datas-inicio"],
    "PVIN-ADM-OBITO": ["atencao", "data de admissão posterior ao óbito", "vinculo"],
    "PVIN-AGRUP-INC": ["atencao", "pendência que sinaliza inconsistência em Vínculo agrupador quando não foi possível encontrar todos os seus vínculos agrupados relacionados", "vinculo"],
    "PVIN-CAGED": ["atencao", "vínculo Oriundo da fonte CAGED", "vinculo"],
    "PVIN-DESLIG-JUSTICA-TRAB": ["atencao", "pendência por Inclusão da Data de Desligamento feita pela Justiça do Trabalho por meio do Evento S-8299 – Baixa Judicial do Vínculo do eSocial", "datas-fim"],
    "PVIN-DESLIG-OBITO": ["atencao", "data do desligamento posterior à data do óbito", "vinculo"],
    "PVIN-DESLIG-PROC-TRAB": ["atencao", "pendência por Inclusão ou Alteração da Data de Desligamento oriunda de Processo Trabalhista", "datas-fim"],
    "PVIN-IRREG": ["atencao", "vínculo em situação de irregularidade", "vinculo"],
    "PVIN-MAND-ELETIVO-TOTAL": ["atencao", "vínculo totalmente caracterizado como mandato eletivo", "mandato"],
    "PVIN-ME": ["atencao", "vínculo de mandato eletivo, passível de comprovação", "mandato"],
    "PVIN-OBITO": ["atencao", "data de admissão posterior ao óbito", "vinculo"],
    "PVIN-RE": ["info", "causa de rescisão estimada por não ter sido informada pela fonte (RAIS/FGTS/GRE)", "info"],
    "PVIN-REC-PROC-TRAB": ["atencao", "pendência de Reconhecimento de Vínculo oriundo de Processo Trabalhista", "vinculo"],
    "PVIN-RESP-INDIRETO-PROC-TRAB": ["atencao", "pendência de Reconhecimento de Vínculo informado por Responsável Indireto em Processo Trabalhista", "vinculo"],
    "PVIN-SUBSTIT-INC": ["atencao", "pendência que sinaliza inconsistência em Vínculo prevalente quando não foi possível encontrar todos os seus vínculos relacionados", "atencao"],
    "PVIN-TRAB-INTERM": ["atencao", "pendência relaciona da a Vínculo que possui informações de trabalho intermitente", "atencao"],
    "PVIN-UNIC-CONTR-PROC-TRAB": ["atencao", "pendência de Vínculo que possui Unicidade Contratual oriunda de Processo Trabalhista", "datas"],
    "PVIN-UNIC-CONTR-TSVE-PROC-TRAB": ["atencao", "pendência de Vínculo que possui Unicidade Contratual do período de TSVE oriunda de Processo Trabalhista", "datas"],
    "IAGRUP-MN-SM-EC103": ["info", "indicador de competência objeto de agrupamento que recebeu de outra competência mas permaneceu abaixo do mínimo (favorecida)", "info"],
    "IAGRUP-SM-EC103": ["info", "indicador de competência objeto de agrupamento que resultou em salário de contribuição igual ao valor mínimo (favorecida)", "info"],
    "IAGRUP-VR-EC103": ["info", "indicador de competência objeto de agrupamento onde restou valor residual (desfavorecida)", "info"],
    "IAGRUP-ZER-EC103": ["info", "indicador de competência objeto de agrupamento que restou zerada (desfavorecida)", "info"],
    "ICOMPL-VR-SM-EC103": ["info", "indicador de competência que possui recolhimento de complementação para o valor mínimo", "info"],
    "IVLR-DARF-LIMITADO": ["info", "valor de DARF foi limitado de forma que o valor total da competência não ultrapasse o valor do Salário Mínimo na competência", "info"],
    "IREL-PREV-POSSUI-COMP-AJUST": ["info", "relação Previdenciária possui alguma competência que foi ajustada (favorecida/desfavorecida)", "info"],
    "ICED-VR-EXC-EC103": ["info", "indicador de competência que cedeu valor excedente para outra competência", "info"],
    "IUTILIZ-EXC-EC103": ["info", "indicador de competência que foi favorecida por valor de remuneração(-ões) excedente(s) de outra(s) competência(s)", "info"],
    "IUTILIZ-EXC-MN-SM-EC103": ["info", "indicador de competência que foi favorecida por valor de remuneração(-ões) excedente(s) de outra(s) competência(s), mas permaneceu inferior ao mínimo", "info"],
    "GFIP": ["info", "indica que remuneração da competência foi declarada em GFIP", "info"],
    "IREC-DESINDEXA": ["info", "indica que a contribuição da competência foi desindexada", "info"],
    "IREC-FBR": ["info", "recolhimento de segurado Facultativo de Baixa Renda (L 12470/2011)", "tc"],
    "IREC-FBR-DEF": ["info", "recolhimento de segurado Facultativo de Baixa Renda deferido/válido via Portal CNIS", "info"],
    "IREC-FBR-IND": ["atencao", "recolhimento de segurado Facultativo de Baixa Renda indeferido/inválido via Portal CNIS", "competencia"],
    "IREC-INDPEND": ["atencao", "recolhimentos com indicadores/pendências", "atencao"],
    "IREC-LC123": ["info", "recolhimento no Plano Simplificado de Previdência Social (LC 123/2006)", "tc"],
    "IREC-LC123-SUP": ["info", "recolhimento no Plano Simplificado de Previdência Social (LC 123/2006) superior ao salário mínimo", "info"],
    "IREC-LIM-SM": ["info", "indica que a contribuição da competência foi limitada ao salário mínimo", "info"],
    "IREC-MEI": ["info", "indica que a contribuição da competência foi recolhida com código MEI", "tc"],
    "IRECOL": ["info", "indica que a contribuição da competência é recolhimento", "info"],
    "ILEI123": ["info", "indica que a contribuição da competência foi recolhida com código da Lei Complementar 123", "tc"],
    "IMEI": ["info", "indica que a contribuição da competência foi recolhida com código MEI", "tc"],
    "IREM-TSVE-PER-QUARENTENA": ["info", "remuneração informada após o término do TSVE referente ao período de Quarentena", "info"],
    "ISALMIN": ["info", "indica que a contribuição da competência foi limitada ao salário mínimo", "info"],
    "IDARF-CPF-NAO-INF": ["info", "indicador de Darf para CPF não informado no evento", "info"],
    "IDARF-ESPECIE-CI-INVALIDA": ["info", "indicador de Darf para Espécie CI inválida na competência", "info"],
    "IDARF-EXT-SEM-ANO-CIV": ["info", "indicador de Darf para a inexistência de ano civil presente na Extrato", "info"],
    "IDARF-FIL-CAD-DIV": ["info", "indicador de DARF para filiado com dados cadastrais divergentes entre CNIS e RFB", "info"],
    "IDARF-FIL-NAO-ENC": ["info", "indicador de Darf para filiado não encontrado no cadastro de pessoas físicas", "info"],
    "IDARF-SEM-EMISS-ANT": ["info", "indicador de Darf sem emissão registrada anteriormente", "info"],
    "IDARF-TIPO-FILIADO-INVALIDO": ["info", "indicador de Darf para Tipo de Filiado inválido na competência", "info"],
    "IDARF-TIPO-FILIADO-NAO-INFORMADO": ["info", "indicador de Darf para Tipo de Filiado não informado na competência", "info"],
    "IDARF-ALT-CODRECEITA": ["info", "indicador de Darf incluído por alteração de código de receita aplicável pelo INSS por outro código também aplicável", "info"],
    "IDARF-ALT-COMPETENCIA": ["info", "indicador de Darf incluído por alteração de competência dentro do período de vigência", "info"],
    "IDARF-ALT-CPF": ["info", "indicador de Darf alterado pela RFB para o CPF do titular", "info"],
    "IDARF-ALT-DADOS": ["info", "indicador de Darf incluído por alteração de dados", "info"],
    "IDARF-DESFAZ-CANCEL": ["info", "indicador de Darf com Cancelamento Desfeito", "info"],
    "IDARF-DESFAZRESTIT-PARCIAL": ["info", "indicador de Darf com Valor Restituído Parcial Desfeito", "info"],
    "IDARF-DESFAZRESTIT-TOTAL": ["info", "indicador de Darf com Valor Restituído Total Desfeito", "info"],
    "PCTC-NTR": ["info", "certidão de Tempo de Contribuição pendente de análise do INSS", "info"],
    "ISE-CVU": ["atencao", "período de segurado especial concomitante com outro período urbano", "atencao"],
    "IDT": ["info", "indicador de Demanda de Natureza Trabalhista", "info"],
    "IEAN": ["info", "exposição a agente nocivo informada pelo empregador, passível de comprovação", "info"],
    "IREM-ACD": ["info", "remuneração possui parcela de Acordo, Convenção ou Dissídio Coletivo", "info"],
    "IREM-INDPEND": ["atencao", "remunerações com indicadores/pendência", "atencao"],
    "IREM-PARC-CEDIDO": ["info", "remuneração possui parcela de remuneração decorrente de Trabalhador Cedido", "info"],
    "IREM-PARC-DIR-SIND": ["info", "remuneração possui parcela de remuneração decorrente de Dirigente Sindical", "info"],
    "IREM-PERQRT": ["info", "remuneração em período de quarentena", "info"],
    "IREM-PER-QUARENTENA": ["info", "remuneração informada após o desligamento referente ao período de quarentena", "info"],
    "IREM-RECL-TRAB": ["info", "remuneração possui parcela de reclamatória trabalhista", "info"],
    "IREM-REINTEG-PARC-PROC-TRAB": ["info", "remuneração de período de Reintegração parcial oriunda de Processo Trabalhista", "info"],
    "IREM-REINTEG-TOT-PROC-TRAB": ["info", "remuneração de período de Reintegração total oriunda de Processo Trabalhista", "info"],
    "IREM-TRAB-INTERM": ["info", "remuneração relacionada a Trabalho Intermitente", "info"],
    "IREM-TRAB-VERDE-AMARELO": ["info", "indicador remunerações pertencentes aos Vínculo que possua algum período de categoria relacionada a carteira verde amarela", "info"],
    "IREM-VINC-PROC-TRAB": ["info", "remuneração no Vínculo oriunda de Processo Trabalhista", "info"],
    "IVIN-AGRUP-VINC": ["info", "indicador de Vínculo Trabalhista gerado pelo Serviço de agrupamento de vínculos", "info"],
    "IVIN-AGRUP-VINC-PART": ["info", "indicador que marca o vínculo que foi alvo do Serviço de agrupamento de vínculos", "info"],
    "IVIN-DESLIG-JUSTICA-TRAB": ["info", "inclusão da Data de Desligamento feita pela Justiça do Trabalho por meio do Evento S-8299 – Baixa Judicial do Vínculo do eSocial", "info"],
    "IVIN-JORN-DIFERENCIADA": ["info", "vínculo possui regime de jornada diferenciada", "info"],
    "IVIN-MAND-ELETIVO-PARCIAL": ["atencao", "vínculo parcialmente caracterizado como mandato eletivo", "atencao"],
    "IVIN-POSSUI-REG-PRELIM": ["info", "indicador que informa que a Relação Trabalhista possui um registro preliminar informado anteriormente em eSocial", "info"],
    "IVIN-POSSUI-REM-TRAB-INTERM": ["info", "relação Trabalhista possui Remunerações de Trabalho Intermitente", "info"],
    "IVIN-POSSUI-REM-TRANS": ["info", "vínculo possui remuneração que foi transferida para este por Cessionário de Dirigente Sindical ou Trabalhador Cedido", "info"],
    "IVIN-PROC-TRAB": ["info", "vínculo possui Processo Trabalhista", "info"],
    "IVIN-REG-PRELIM": ["atencao", "indicador que informa que a Relação Trabalhista é um registro preliminar de vínculo informado eSocial", "atencao"],
    "IVIN-REINTEG": ["info", "vínculo possui reintegração no último desligamento por 1- Reintegração por decisão judicial ou 3- Reversão de servidor público ou 4- Recondução de servidor público ou 5- Reinclusão de militar", "info"],
    "IVIN-REINTEG-ANISTIA": ["info", "indicador de Reintegração por Anistia Legal", "info"],
    "IVIN-REINTEG-OUTROSTIPOS": ["info", "vínculo possui reintegração no último desligamento por iniciativa do empregador ou por outros motivos", "info"],
    "IVIN-REINTEG-PARC": ["info", "sentença trabalhista determinando reintegração do trabalhador e pagamento de remunerações de período parcial", "info"],
    "IVIN-REINTEG-PARC-PROC-TRAB": ["info", "vínculo possui reintegração parcial oriunda de Processo Trabalhista", "info"],
    "IVIN-REINTEG-PROC-TRAB": ["info", "vínculo possui reintegração no último desligamento oriunda de Processo Trabalhista", "info"],
    "IVIN-REINTEG-TOT": ["info", "sentença trabalhista determinando reintegração e pagamento de remunerações retroativas do período total", "info"],
    "IVIN-REINTEG-TOT-PROC-TRAB": ["info", "vínculo possui reintegração total oriunda de Processo Trabalhista", "info"],
    "IVIN-TRAB-INTERM": ["info", "indicador de Vínculo que possui informações de trabalho intermitente", "info"],
    "IVIN-TRAB-VERDE-AMARELO": ["info", "indicador de Vínculo que possua algum período de categoria(eSocial ou GFIP) relacionada a carteira verde amarela", "info"],
    "IVIN-UNIC-CONTR-PROC-TRAB": ["info", "vínculo possui Unicidade Contratual oriunda de Processo Trabalhista", "info"],
    "IVIN-UNIC-CONTR-TSVE-PROC-TRAB": ["info", "vínculo possui Unicidade Contratual do período de TSVE oriunda de Processo Trabalhista", "info"],
    "ASE-DEF": ["info", "acerto Período Segurado Especial Deferido", "info"],
    "ASE-DEFJ": ["info", "acerto Período Segurado Especial Deferido Judicial", "info"],
    "ASE-DEFR": ["info", "acerto Período Segurado Especial Deferido Recursal", "info"],
    "ASEF-DEF": ["info", "acerto Período Segurado Especial FUNAI Deferido", "info"],
    "ASEF-DEFJ": ["info", "acerto Período Segurado Especial FUNAI Deferido Judicial", "info"],
    "ASE-IND": ["atencao", "acerto Período Segurado Especial Indeferido", "vinculo"],
    "ASE-INDR": ["atencao", "acerto Período Segurado Especial Indeferido Recursal", "atencao"],
    "ASE-NSE": ["atencao", "acerto Período Não Segurado Especial", "vinculo"],
    "ASE-RNEG": ["atencao", "acerto Período Segurado Especial Negativo Ratificado", "vinculo"],
    "ASE-RPOS": ["info", "acerto Período Segurado Especial Positivo Ratificado", "info"],
    "ACNISVR": ["info", "acerto realizado pelo INSS", "info"],
    "ADIV-DADOS-GFIP": ["info", "validação de vínculo ou remuneração com divergência de dado cadastral do trabalhador em GFIP", "info"],
    "AEXT-IND": ["atencao", "vínculo extemporâneo não confirmado pelo INSS", "vinculo"],
    "AEXT-INDJ": ["atencao", "vínculo extemporâneo não confirmado por decisão judicial", "vinculo"],
    "AEXT-INDR": ["atencao", "vínculo extemporâneo não confirmado por decisão recursal", "vinculo"],
    "AEXT-VP": ["atencao", "vínculo extemporâneo confirmado parcialmente pelo INSS", "atencao"],
    "AEXT-VPR": ["atencao", "vínculo extemporâneo confirmado parcialmente por decisão recursal", "atencao"],
    "AEXT-VPT": ["atencao", "vínculo extemporâneo confirmado parcialmente por decisão judicial", "atencao"],
    "AEXT-VT": ["info", "vínculo extemporâneo confirmado pelo INSS", "info"],
    "AEXT-VTJ": ["info", "vínculo extemporâneo confirmado por decisão judicial", "info"],
    "AEXT-VTR": ["info", "vínculo extemporâneo confirmado por decisão recursal", "info"],
    "AVRC-AGPVINC": ["info", "acerto de Agrupamento de Vínculos", "info"],
    "AVRC-DEF": ["info", "acerto confirmado pelo INSS", "info"],
    "AVRC-DEFJ": ["info", "acerto confirmado por decisão judicial", "info"],
    "AVRC-DEFR": ["info", "acerto confirmado por decisão recursal", "info"],
    "AVRC-DGPVINC": ["info", "acerto de Desagrupamento de Vínculos", "info"],
    "AVRC-IND": ["atencao", "acerto negado pelo INSS", "atencao"],
    "AVRC-INDJ": ["atencao", "acerto negado por decisão judicial", "atencao"],
    "AVRC-INDR": ["atencao", "acerto negado por decisão recursal", "atencao"]
  };
  var CANCELA_IND = {"PDIV-DADOS-GFIP":["ADIV-DADOS-GFIP"],"PEXT":["AEXT-VT","AEXT-VTJ","AEXT-VTR"]};
  // </indicadores>


  // Salário mínimo nacional por competência: [ano, mês de início da vigência, valor]. Conferir antes de usar em peça.
  var MINIMOS = [
    [1994, 7, 64.79], [1994, 9, 70], [1995, 5, 100], [1996, 5, 112], [1997, 5, 120], [1998, 5, 130], [1999, 5, 136],
    [2000, 4, 151], [2001, 4, 180], [2002, 4, 200], [2003, 4, 240], [2004, 5, 260], [2005, 5, 300], [2006, 4, 350],
    [2007, 4, 380], [2008, 3, 415], [2009, 2, 465], [2010, 1, 510], [2011, 1, 540], [2011, 3, 545], [2012, 1, 622],
    [2013, 1, 678], [2014, 1, 724], [2015, 1, 788], [2016, 1, 880], [2017, 1, 937], [2018, 1, 954], [2019, 1, 998],
    [2020, 1, 1039], [2020, 2, 1045], [2021, 1, 1100], [2022, 1, 1212], [2023, 1, 1302], [2023, 5, 1320],
    [2024, 1, 1412], [2025, 1, 1518], [2026, 1, 1621]
  ];
  var EC103 = 2019 * 12 + 10; // competência 11/2019: a EC 103/2019 passou a valer em 13/11/2019

  // Carência (Lei 8.213/91, art. 25), em número de contribuições mensais.
  var LACUNA_MINIMA = 7; // dias; intervalos menores são troca normal de emprego
  var CARENCIAS = [
    ['Auxílio por incapacidade temporária e aposentadoria por incapacidade permanente', 12],
    ['Salário-maternidade (contribuinte individual, facultativa e segurada especial)', 10],
    ['Aposentadoria por idade, por tempo de contribuição e especial', 180]
  ];

  // Códigos de indicadores: os do Anexo V (lista acima) e, por segurança, outros com os mesmos prefixos.
  var PADRAO_IND = (function () {
    var cods = Object.keys(INDICADORES).filter(function (c) { return c !== 'GFIP'; }).sort(function (a, b) { return b.length - a.length; })
      .map(function (c) { return c.replace(/[-_]/g, function (x) { return '\\' + x; }).replace('JUSTICA', 'JUSTI[CÇ]A'); });
    var generico = '(?:PREC|PREM|PVIN|PADM|PRES|PEMP|PSE|PSC|PDT|PNIT|PDARF|PCEI|PDIV|PSUC|PMOV|PDESFAZ|IREC|IREM|IVIN|ISE|IAGRUP|ICOMPL|IUTILIZ|ICED|IREL|IVLR|IDARF|AEXTV|AEXT|AVRC|ACNIS|ASEF|ASE|ADIV|FBR|IGFIP)(?:-[A-Z0-9_]+)+';
    return '(?:' + cods.join('|') + '|' + generico + ')(?![\\w-])';
  })();
  var RE_IND = new RegExp('\\b' + PADRAO_IND, 'g');
  var RE_SO_IND = new RegExp('^' + PADRAO_IND + '(?:[\\s,]+' + PADRAO_IND + ')*$');
  var RE_DATA = /\b\d{2}\/\d{2}\/\d{4}\b/g;
  var RE_VALOR = /(?:^|[^\d.,])((?:\d{1,3}(?:\.\d{3})+|\d+),\d{2})(?!\d)/;
  var NIT = '(?:\\d{1,3}(?:\\.\\d{3}){2,3}-\\d|\\d{3}\\.\\d{5}\\.\\d{2}-\\d)';
  var RE_CAB = new RegExp('^(\\d{1,3})\\s+' + NIT + '(?:\\s+(.*))?$');
  var RE_FIM = /Sal[áa]rios\s+de\s+Contribui[çc][ãa]o\s+Consolidados|Legenda\s+de\s+Indicadores/i;
  var RE_COLUNAS = /^(Seq\.|Matr[íi]cula|Trabalhador\b|Compet[êe]ncia\s+Remunera|Dt\.|Data\s+In[íi]cio|Compet\.|NIT\b)/i;
  var RE_TIPO = /\b(Empregado\s+Dom[ée]stico|Empregado|Contribuinte\s+Individual|Aut[ôo]nomo|Trabalhador\s+Avulso|Facultativo|Segurado\s+Especial|Servidor\s+P[úu]blico|Agente\s+P[úu]blico|Contribuinte\s+em\s+Dobro|Dom[ée]stico|Benefici[áa]rio)\b/i;
  var RE_CODIGO = /^[\d.\/-]{6,}$/;
  var RE_CONTINUACAO = /^[A-ZÀ-Ý0-9][A-ZÀ-Ý0-9 .,&'\/()\-]*$/;
  var PALAVRAS = [
    [/sem\s+informa[çc][aã]o/i, 'Registro marcado como "sem informação"'],
    [/n[ãa]o\s+confirmad/i, 'Registro marcado como não confirmado']
  ];

  // Extrato fictício, no formato do Portal CNIS. Vínculos fora de ordem de propósito.
  var EXEMPLO = [
    'CNIS - Cadastro Nacional de Informações Sociais',
    'Extrato Previdenciário - Portal CNIS (EXEMPLO FICTÍCIO)',
    'Identificação do Filiado',
    'Nit: 1.234.567.890-1 CPF: 000.000.000-00 Nome: PESSOA DE EXEMPLO',
    'Data de Nascimento: 10/05/1970 Nome da Mãe: MÃE DE EXEMPLO',
    'Relações Previdenciárias',
    'Matrícula do',
    'Seq. NIT Código Emp. Origem do Vínculo Trabalhador Tipo Filiado Dt. Início Dt. Fim',
    '1 1.234.567.890-1 12.345.678/0001-90 MERCADO EXEMPLO LTDA Empregado 01/04/1994 31/12/1994',
    'Indicadores:',
    'Remunerações',
    'Competência Remuneração Indicadores Competência Remuneração Indicadores Competência Remuneração',
    '07/1994 120,00 08/1994 120,00 09/1994 120,00',
    '10/1994 120,00 11/1994 120,00 12/1994 120,00',
    'O INSS poderá rever a qualquer tempo as informações constantes deste extrato.',
    'Matrícula do',
    'Seq. NIT Código Emp. Origem do Vínculo Trabalhador Tipo Filiado Dt. Início Dt. Fim',
    '2 1.234.567.890-1 11.222.333/0001-44 SERVIÇOS ALFA LTDA AB1234567 Empregado 01/03/2010 31/08/2010',
    'FILIAL SUL',
    'Indicadores:',
    'Remunerações',
    'Competência Remuneração Indicadores Competência Remuneração Indicadores Competência Remuneração',
    '03/2010 1.000,00 04/2010 1.000,00 06/2010 1.000,00 PREC-MENOR-MIN',
    '07/2010 1.000,00 08/2010 1.000,00',
    'Remunerações Décimo Terceiro',
    'Competência Remuneração Indicadores Competência Remuneração Indicadores Competência Remuneração',
    '08/2010 500,00',
    'Matrícula do',
    'Seq. NIT Código Emp. Origem do Vínculo Trabalhador Tipo Filiado Dt. Início Dt. Fim',
    '3 1.234.567.890-1 98.765.432/0001-10 OFICINA MODELO ME Empregado 02/01/2000 30/06/2001',
    'Indicadores:',
    'Remunerações',
    'Competência Remuneração Indicadores Competência Remuneração Indicadores Competência Remuneração',
    '01/2000 400,00 02/2000 400,00 03/2000 0,00',
    '04/2000 400,00 05/2000 400,00 06/2000 400,00 PREM-EXT',
    '06/2000 50,00 07/2000 400,00 09/2000 400,00',
    '10/2000 400,00 11/2000 400,00 12/2000 400,00',
    '01/2001 410,00 02/2001 410,00 03/2001 410,00',
    '04/2001 410,00 05/2001 410,00 06/2001 410,00',
    'Matrícula do',
    'Seq. NIT Código Emp. Origem do Vínculo Trabalhador Tipo Filiado Dt. Início Dt. Fim',
    '4 1.234.567.890-1 55.666.777/0001-88 COMERCIAL BETA S.A. Empregado 01/08/2010 31/10/2010',
    'Indicadores:',
    'Remunerações',
    'Competência Remuneração Indicadores Competência Remuneração Indicadores Competência Remuneração',
    '08/2010 600,00 09/2010 600,00 10/2010 600,00',
    'Matrícula do',
    'Seq. NIT Código Emp. Origem do Vínculo Trabalhador Tipo Filiado Dt. Início Dt. Fim',
    '5 1.234.567.890-1 33.444.555/0001-66 LOJA GAMA LTDA Empregado 01/02/2020 15/05/2020',
    'Indicadores: PEXT',
    'Remunerações',
    'Competência Remuneração Indicadores Competência Remuneração Indicadores Competência Remuneração',
    '02/2020 1.045,00 03/2020 1.045,00',
    'Seq. NIT NB Origem do Vínculo Espécie Data Início Data Fim',
    '6 1.234.567.890-1 1234567890 Benefício 31 - AUXILIO DOENCA PREVIDENCIARIO 15/04/2020 20/05/2020',
    'Seq. NIT NB Origem do Vínculo Espécie Data Início Data Fim',
    '7 1.234.567.890-1 0987654321 Benefício 31 - AUXILIO DOENCA PREVIDENCIARIO',
    'Seq. NIT Origem do Vínculo Tipo Filiado Vínculo Data Início Data Fim',
    '8 1.234.567.890-1 SEGURO DESEMPREGO/SINE Possuidor de evento previdenciário 01/11/2012 31/03/2013',
    'Indicadores: AVRC-DEF',
    'Matrícula do',
    'Seq. NIT Código Emp. Origem do Vínculo Trabalhador Tipo Filiado Dt. Início Dt. Fim',
    '9 1.234.567.890-1 24.162.618 EXEMPLO TECNOLOGIA LTDA Empregado 01/06/2023',
    'Indicadores:',
    'Remunerações',
    'Competência Remuneração Indicadores Competência Remuneração Indicadores Competência Remuneração',
    '06/2023 2.000,00 07/2023 2.000,00 08/2023 2.000,00',
    'Salários de Contribuição Consolidados por Ano Civil',
    'Ano Jan Fev Mar Abr Mai Jun Jul Ago Set Out Nov Dez',
    '2023 2.000,00 2.000,00 2.000,00',
    'Legenda de Indicadores',
    'Indicador Descrição',
    'AVRC-DEF Acerto confirmado pelo INSS'
  ].join('\n');

  // ---------- Gerador de extratos fictícios (um cenário diferente a cada clique) ----------
  var CENARIOS = [
    { nome: 'só vínculos de empregado', seg: ['emp', 'emp', 'emp'] },
    { nome: 'só contribuinte individual', seg: ['ci', 'ci'] },
    { nome: 'só facultativo', seg: ['fac'] },
    { nome: 'empregado e depois contribuinte individual', seg: ['emp', 'ci'] },
    { nome: 'contribuinte individual e depois empregado', seg: ['ci', 'emp'] },
    { nome: 'empregado e contribuinte individual ao mesmo tempo', seg: ['emp', 'ci'], concomitante: true },
    { nome: 'empregado e depois facultativo', seg: ['emp', 'fac'] },
    { nome: 'segurado especial (rural) e depois empregado', seg: ['esp', 'emp'] },
    { nome: 'vários vínculos de empregado, com seguro-desemprego', seg: ['emp', 'emp', 'emp'], desemprego: true },
    { nome: 'empregado com auxílio por incapacidade', seg: ['emp', 'emp'], beneficio: true },
    { nome: 'empregada com salário-maternidade', seg: ['emp', 'emp'], maternidade: true },
    { nome: 'misto: segurado especial, empregado, contribuinte individual e facultativo', seg: ['esp', 'emp', 'ci', 'fac'] },
    { nome: 'empregado, contribuinte individual simultâneo e vínculo antigo sem remunerações', seg: ['emp', 'ci'], concomitante: true, antigo: true },
    // Carreiras longas (mais de 30/35 anos de tempo), para simular as aposentadorias por tempo de contribuição.
    { nome: 'carreira longa: vários vínculos de empregado (mais de 35 anos)', seg: ['emp', 'emp', 'emp', 'emp'], longo: true },
    { nome: 'carreira longa: empregado, contribuinte individual e empregado (mais de 35 anos)', seg: ['emp', 'ci', 'emp'], longo: true },
    { nome: 'carreira longa: empregado, contribuinte individual e facultativo (mais de 35 anos)', seg: ['emp', 'emp', 'ci', 'fac'], longo: true },
    { nome: 'carreira longa: segurado especial no início e depois empregado (mais de 35 anos)', seg: ['esp', 'emp', 'emp', 'ci'], longo: true },
    { nome: 'carreira longa com auxílio por incapacidade no meio (mais de 35 anos)', seg: ['emp', 'emp', 'emp'], longo: true, beneficio: true }
  ];
  var NOMES_EMP = ['MERCADO ALVORADA LTDA', 'TRANSPORTES HORIZONTE S.A.', 'PADARIA TRIGO BOM ME', 'CONSTRUTORA PEDRA FIRME LTDA', 'INDÚSTRIA NOVA ERA S.A.', 'CLÍNICA VIDA PLENA LTDA', 'ESCOLA SABER MAIS LTDA', 'AUTO PEÇAS CENTRAL LTDA', 'RESTAURANTE SABOR CASEIRO ME', 'LOGÍSTICA RÁPIDA LTDA', 'FARMÁCIA POPULAR EXEMPLO LTDA', 'SERVIÇOS GERAIS UNIÃO LTDA'];
  var RURAL_NOME = /FAZENDA|S[IÍ]TIO|CH[ÁA]CARA|AGR[IÍ]COLA|AGROPEC|AGRO|AGRIC|RURAL|GRANJA|HARAS|LAVOURA|ESTÂNCIA|ESTANCIA|COLONO|PASTAGEM|PECU[ÁA]RIA/i;
  // Segurado especial, tipo rural ou empregado de empregador com nome de atividade rural.
  function ehRural(v) {
    if (typeof v.rural === 'boolean') return v.rural; // vínculo incluído manualmente: o tipo foi escolhido pela pessoa
    var t = v.tipo || '';
    return /especial|rural/i.test(t) || (/^empregado/i.test(t.trim()) && RURAL_NOME.test(v.nome || ''));
  }
  var NOMES_RURAL = ['SÍTIO BOA VISTA', 'FAZENDA TRÊS IRMÃOS', 'CHÁCARA SANTA LUZIA', 'SÍTIO RIO CLARO'];

  function gerarExemplo(rnd) {
    rnd = rnd || Math.random;
    var ri = function (a, b) { return a + Math.floor(rnd() * (b - a + 1)); };
    var pick = function (l) { return l[ri(0, l.length - 1)]; };
    var pad = function (n, t) { return String(n).padStart(t || 2, '0'); };
    var mi = function (y, m) { return y * 12 + (m - 1); };
    var yOf = function (k) { return Math.floor(k / 12); }, mOf = function (k) { return k % 12 + 1; };
    var comp = function (k) { return pad(mOf(k)) + '/' + yOf(k); };
    var dinheiro = function (n) { return n.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.'); };
    var agora = new Date(), kHoje = mi(agora.getFullYear(), agora.getMonth() + 1);
    var minimo = function (k) { return minimoDe(k) || 1000; };
    var longos = CENARIOS.filter(function (x) { return x.longo; });
    var cen = rnd() < 0.55 ? longos[ri(0, longos.length - 1)] : CENARIOS[ri(0, CENARIOS.length - 1)];
    if (gerarExemplo.ultimo === cen) cen = CENARIOS[(CENARIOS.indexOf(cen) + 1 + ri(0, CENARIOS.length - 2)) % CENARIOS.length];
    gerarExemplo.ultimo = cen;
    var TAM = cen.longo ? { emp: [84, 180], ci: [84, 180], fac: [36, 96], esp: [48, 120] } : { emp: [8, 60], ci: [12, 72], fac: [6, 48], esp: [24, 120] };
    var DESDE = cen.longo ? 1982 : 1996;

    // Linha do tempo, de trás para frente: o último segmento termina entre 0 e 24 meses atrás (ou fica aberto).
    var fimCursor = kHoje - 1 - (rnd() < 0.5 ? 0 : ri(1, 24));
    var segs = [];
    var cursor = fimCursor;
    for (var i = cen.seg.length - 1; i >= 0; i--) {
      var tipo = cen.seg[i], t = TAM[tipo], len = ri(t[0], t[1]);
      var fim = cursor, ini = fim - len + 1;
      if (yOf(ini) < DESDE) { ini = mi(DESDE, ri(1, 12)); if (ini > fim - 5) break; }
      segs.unshift({ tipo: tipo, ini: ini, fim: fim, aberto: false });
      cursor = ini - 1 - ri(0, 14);
      if (cen.concomitante && i === cen.seg.length - 1 && i > 0) cursor = ini + ri(2, 10); // o segmento anterior termina depois do início deste
    }
    if (cen.concomitante && segs.length === 2) {
      // Empregado dura mais; o CI começa dentro do vínculo e termina antes ou depois dele.
      var e = segs[0].tipo === 'emp' ? segs[0] : segs[1], c = segs[0].tipo === 'emp' ? segs[1] : segs[0];
      var lenE = ri(30, 80); e.fim = fimCursor - ri(0, 6); e.ini = e.fim - lenE + 1;
      c.ini = e.ini + ri(3, Math.max(4, Math.floor(lenE / 2))); c.fim = Math.min(e.fim + ri(-6, 12), fimCursor);
      if (c.fim < c.ini + 6) c.fim = Math.min(fimCursor, c.ini + ri(6, 24));
      segs = [e, c].sort(function (a, b) { return a.ini - b.ini; });
    }
    if (!segs.length) segs = [{ tipo: 'emp', ini: fimCursor - 24, fim: fimCursor }];
    if (cen.longo) {
      // Garante mais de 36 anos de calendário entre o primeiro e o último mês, para passar de 35 anos de tempo.
      var primeiro = segs[0], alvoIni = segs[segs.length - 1].fim - 36 * 12 - ri(0, 24);
      if (primeiro.ini > alvoIni) primeiro.ini = Math.max(alvoIni, mi(DESDE, 1));
    }
    var ultimo = segs.reduce(function (a, b) { return b.fim >= a.fim ? b : a; }, segs[0]);
    if (ultimo.fim >= kHoje - 1 - 1 && ultimo.tipo !== 'esp' && rnd() < 0.6) ultimo.aberto = true;
    if (ultimo.aberto) ultimo.fim = kHoje - 1;

    var seq = 0, nit = '1.234.567.890-1';
    var linhas = [
      'CNIS - Cadastro Nacional de Informações Sociais',
      'Extrato Previdenciário - Portal CNIS (EXEMPLO FICTÍCIO)',
      'Identificação do Filiado',
      'Nit: ' + nit + ' CPF: 000.000.000-00 Nome: PESSOA DE EXEMPLO',
      'Data de Nascimento: ' + pad(ri(1, 28)) + '/' + pad(ri(1, 12)) + '/' + (cen.longo ? Math.min(1996, yOf(segs[0].ini) - ri(16, 24)) : ri(1962, 1996)) + ' Nome da Mãe: MÃE DE EXEMPLO',
      'Relações Previdenciárias'
    ];
    var cabV = 'Seq. NIT Código Emp. Origem do Vínculo Trabalhador Tipo Filiado Dt. Início Dt. Fim';
    var data = function (k, dia) { return pad(dia) + '/' + pad(mOf(k)) + '/' + yOf(k); };
    var ultDia = function (k) { return new Date(yOf(k), mOf(k), 0).getDate(); };
    var linhasRem = function (ks, valorDe) {
      var out = [], cel = [];
      ks.forEach(function (k) { var v = valorDe(k); if (v === null) return; cel.push(comp(k) + ' ' + dinheiro(v)); });
      for (var j = 0; j < cel.length; j += 3) out.push(cel.slice(j, j + 3).join(' '));
      return out;
    };
    // Prefere meses depois de 11/2019, quando o empregado abaixo do mínimo deixa de contar a carência.
    var escolheMes = function (ks) {
      var apos = []; ks.forEach(function (k, i) { if (k >= mi(2019, 11)) apos.push(i); });
      return apos.length && rnd() < 0.8 ? apos[ri(0, apos.length - 1)] : ri(0, ks.length - 1);
    };
    var meses = function (a, b) { var r = []; for (var k = a; k <= b; k++) r.push(k); return r; };

    function emprego(sg) {
      var mult = 1 + Math.round(rnd() * 25) / 10, ind = [];
      var ks = meses(sg.ini, sg.fim).filter(function (k) { return k >= mi(1994, 7); }); // o CNIS só traz remunerações a partir de 07/1994
      var falha = rnd() < 0.45 ? ri(0, ks.length - 1) : -1; // às vezes falta uma competência
      var abaixo = rnd() < 0.3 ? escolheMes(ks) : -1; // às vezes um mês abaixo do mínimo
      seq++;
      var rural = false, dia1 = ri(1, 28);
      linhas.push(cabV);
      linhas.push(seq + ' ' + nit + ' ' + pad(ri(10, 99)) + '.' + pad(ri(100, 999), 3) + '.' + pad(ri(100, 999), 3) + '/0001-' + pad(ri(10, 99)) + ' ' + pick(NOMES_EMP) + ' Empregado ' + data(sg.ini, dia1) + (sg.aberto ? '' : ' ' + data(sg.fim, ri(1, ultDia(sg.fim)))));
      linhas.push('Indicadores:' + (abaixo >= 0 ? ' PREC-MENOR-MIN' : ''));
      linhas.push('Remunerações');
      linhas.push('Competência Remuneração Indicadores Competência Remuneração Indicadores Competência Remuneração');
      var idx = -1;
      linhasRem(ks, function (k) {
        idx++;
        if (idx === falha && ks.length > 6) return null;
        var base = Math.round(minimo(k) * mult * 100) / 100;
        if (idx === abaixo) base = Math.round(minimo(k) * 0.7 * 100) / 100;
        return Math.min(base, 7800);
      }).forEach(function (l) { linhas.push(l); });
    }
    function recolhimento(sg, rotulo) {
      seq++;
      var mult = sg.tipo === 'fac' ? 1 + Math.round(rnd() * 8) / 10 : 1 + Math.round(rnd() * 20) / 10;
      var simplificado = rnd() < 0.3;
      var baixos = {}; // meses abaixo do mínimo (contribuinte individual/facultativo, em qualquer época)
      if (rnd() < 0.6) { var nb = ri(1, 4), ksb = meses(Math.max(sg.ini, mi(1994, 7)), sg.fim); for (var b = 0; b < nb && ksb.length; b++) baixos[ksb[ri(0, ksb.length - 1)]] = true; }
      linhas.push(cabV);
      linhas.push(seq + ' ' + nit + ' RECOLHIMENTO ' + rotulo + ' ' + data(sg.ini, 1) + (sg.aberto ? '' : ' ' + data(sg.fim, ultDia(sg.fim))));
      linhas.push('Indicadores:');
      linhas.push('Contribuições');
      linhas.push('Compet. Data Pgto. Contribuição Salário Contrib. Indicadores Compet. Data Pgto. Contribuição Salário Contrib. Indicadores');
      var cel = [];
      meses(Math.max(sg.ini, mi(1994, 7)), sg.fim).forEach(function (k) {
        if (rnd() < 0.06) return; // competência não recolhida
        var sal = simplificado ? minimo(k) : Math.min(Math.round(minimo(k) * mult * 100) / 100, 7800);
        if (baixos[k]) sal = Math.round(minimo(k) * (0.4 + Math.round(rnd() * 5) / 10) * 100) / 100;
        var contr = Math.round(sal * (simplificado ? 0.11 : 0.2) * 100) / 100;
        var kp = k + 1 + (rnd() < 0.08 ? ri(2, 6) : 0);
        cel.push(comp(k) + ' ' + data(kp, ri(8, 15)) + ' ' + dinheiro(contr) + ' ' + dinheiro(sal));
      });
      for (var j = 0; j < cel.length; j += 2) linhas.push(cel.slice(j, j + 2).join(' '));
    }
    function rural(sg) {
      seq++;
      linhas.push(cabV);
      linhas.push(seq + ' ' + nit + ' ' + pick(NOMES_RURAL) + ' Segurado Especial ' + data(sg.ini, 1) + (sg.aberto ? '' : ' ' + data(sg.fim, ultDia(sg.fim))));
      linhas.push('Indicadores:');
    }

    if (cen.antigo) {
      seq++;
      var ka = mi(ri(1988, 1992), ri(1, 12));
      linhas.push(cabV);
      linhas.push(seq + ' ' + nit + ' 11.222.333/0001-44 COMÉRCIO ANTIGO LTDA Empregado ' + data(ka, ri(1, 28)) + ' ' + data(ka + ri(14, 40), ri(1, 28)));
      linhas.push('Indicadores:');
    }
    segs.forEach(function (sg) {
      if (sg.tipo === 'emp') emprego(sg);
      else if (sg.tipo === 'ci') recolhimento(sg, 'Contribuinte Individual');
      else if (sg.tipo === 'fac') recolhimento(sg, 'Facultativo');
      else rural(sg);
    });
    var ultimoFim = segs.reduce(function (m, x) { return Math.max(m, x.fim); }, 0);
    if (cen.beneficio) {
      var kb = ultimoFim - ri(8, 40), durm = ri(2, 9);
      seq++;
      linhas.push('Seq. NIT NB Origem do Vínculo Espécie Data Início Data Fim');
      linhas.push(seq + ' ' + nit + ' ' + ri(100000000, 999999999) + '0 Benefício 31 - AUXILIO DOENCA PREVIDENCIARIO ' + data(kb, ri(1, 28)) + ' ' + data(kb + durm, ri(1, 28)));
    }
    if (cen.maternidade) {
      var km = ultimoFim - ri(6, 36);
      seq++;
      linhas.push('Seq. NIT NB Origem do Vínculo Espécie Data Início Data Fim');
      linhas.push(seq + ' ' + nit + ' ' + ri(100000000, 999999999) + '0 Benefício 80 - SALARIO MATERNIDADE ' + data(km, ri(1, 28)) + ' ' + data(km + 4, ri(1, 28)));
    }
    if (cen.desemprego) {
      var kd = segs[1] ? segs[1].fim : segs[0].fim;
      seq++;
      linhas.push('Seq. NIT Origem do Vínculo Tipo Filiado Vínculo Data Início Data Fim');
      linhas.push(seq + ' ' + nit + ' SEGURO DESEMPREGO/SINE Possuidor de evento previdenciário ' + data(kd + 1, 1) + ' ' + data(kd + ri(3, 5), ri(1, 28)));
    }
    linhas.push('Legenda de Indicadores');
    linhas.push('Indicador Descrição');
    linhas.push('PREC-MENOR-MIN Remuneração abaixo do salário mínimo');
    return { texto: linhas.join('\n'), descricao: cen.nome };
  }

  // ---------- Utilidades de data e mês ----------

  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function ordemDe(y, m, d) { return Date.UTC(y, m - 1, d) / 86400000; }
  function mesDe(y, m) { return y * 12 + m - 1; }
  function rotuloMes(k) { return pad((k % 12) + 1) + '/' + Math.floor(k / 12); }
  function rotuloData(d) { return pad(d.d) + '/' + pad(d.m) + '/' + d.y; }
  function ultimoDiaDoMes(k) { return ordemDe(Math.floor(k / 12), (k % 12) + 2, 0); }
  function dataDeOrd(ord) {
    var t = new Date(ord * 86400000);
    return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), ord: ord };
  }

  // "dd/mm/aaaa" -> { y, m, d, ord } ou null se a data não existe.
  function dataDe(s) {
    var p = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s);
    if (!p) return null;
    var d = +p[1], m = +p[2], y = +p[3];
    var t = new Date(ordemDe(y, m, d) * 86400000);
    if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
    return { y: y, m: m, d: d, ord: ordemDe(y, m, d) };
  }

  // "1.234,56" -> 1234.56
  function valorDe(s) { return parseFloat(s.replace(/\./g, '').replace(',', '.')); }

  // Lista de meses -> faixas contínuas: [{ de: '01/2010', ate: '03/2010', qtd: 3 }]
  function agrupar(meses) {
    var faixas = [];
    meses.slice().sort(function (a, b) { return a - b; }).forEach(function (k) {
      var u = faixas[faixas.length - 1];
      if (u && k === u.fim + 1) { u.fim = k; u.qtd++; } else if (!u || k !== u.fim) { faixas.push({ ini: k, fim: k, qtd: 1 }); }
    });
    return faixas.map(function (f) { return { de: rotuloMes(f.ini), ate: rotuloMes(f.fim), qtd: f.qtd }; });
  }

  function textoFaixa(x) { return x.de === x.ate ? x.de : x.de + ' a ' + x.ate; }

  function textoFaixas(meses, limite) {
    var f = agrupar(meses);
    var partes = f.slice(0, limite || 6).map(textoFaixa);
    if (f.length > partes.length) partes.push('e mais ' + (f.length - partes.length) + ' faixa(s)');
    return partes.join(', ');
  }

  // Salário mínimo vigente na competência (índice de mês); null antes de 07/1994.
  function minimoDe(k) {
    var v = null;
    MINIMOS.forEach(function (m) { if (mesDe(m[0], m[1]) <= k) v = m[2]; });
    return v;
  }

  // 1234.5 -> "1.234,50"
  function formatarValor(n) {
    var p = (Math.round(n * 100) / 100).toFixed(2).split('.');
    return p[0].replace(/\B(?=(\d{3})+$)/g, '.') + ',' + p[1];
  }

  // Dias -> "1 ano, 2 meses e 3 dias" sem as partes zeradas (365 dias por ano, 30 por mês).
  function duracaoCurta(dias) {
    var a = Math.floor(dias / 365), r = dias % 365, m = Math.floor(r / 30), d = r % 30, p = [];
    if (m >= 12) { a++; m -= 12; } // 12 meses de 30 dias fecham um ano
    if (a) p.push(a + (a === 1 ? ' ano' : ' anos'));
    if (m) p.push(m + (m === 1 ? ' mês' : ' meses'));
    if (d || !p.length) p.push(d + (d === 1 ? ' dia' : ' dias'));
    return p.length > 1 ? p.slice(0, -1).join(', ') + ' e ' + p[p.length - 1] : p[0];
  }

  // Dias -> "1 ano, 1 mês e 3 dias" (365 dias por ano, 30 por mês).
  function formatarDuracao(dias) {
    var a = Math.floor(dias / 365), r = dias % 365, m = Math.floor(r / 30), d = r % 30;
    if (m >= 12) { a++; m -= 12; } // 12 meses de 30 dias fecham um ano
    return a + (a === 1 ? ' ano, ' : ' anos, ') + m + (m === 1 ? ' mês e ' : ' meses e ') + d + (d === 1 ? ' dia' : ' dias');
  }

  // ---------- Leitura do texto ----------

  function indicadoresDe(trecho) { return (trecho.match(RE_IND) || []).map(function (c) { return c.replace('Ç', 'C'); }); }

  // Pares "competência valor [indicadores]" de uma linha, até 3 por linha no CNIS.
  var RE_VALORES = /(?:^|[^\d.,])((?:\d{1,3}(?:\.\d{3})+|\d+),\d{2})(?!\d)/g;
  function lerGrade(linha, contrib) {
    var re = /(^|[^\d\/])(0[1-9]|1[0-2])\/(\d{4})(?![\d\/])/g;
    var achados = [], m;
    while ((m = re.exec(linha))) {
      var ini = m.index + m[1].length;
      achados.push({ ini: ini, fim: ini + 7, mes: mesDe(+m[3], +m[2]) });
      re.lastIndex = ini + 7;
    }
    var saida = [];
    achados.forEach(function (a, i) {
      var seg = linha.slice(a.fim, i + 1 < achados.length ? achados[i + 1].ini : linha.length);
      var v = RE_VALOR.exec(seg);
      if (contrib) {
        // Contribuições: competência, data de pagamento, contribuição e salário de contribuição (o último valor).
        var todos = [], mv;
        RE_VALORES.lastIndex = 0;
        while ((mv = RE_VALORES.exec(seg))) todos.push(mv[1]);
        v = todos.length ? [null, todos[todos.length - 1]] : null;
      }
      if (!v && a.ini !== 0) return;
      var g = { mes: a.mes, valor: v ? valorDe(v[1]) : null, indicadores: indicadoresDe(seg) };
      if (contrib) { var dp = (seg.match(RE_DATA) || [])[0]; if (dp) g.pagamento = dp; }
      saida.push(g);
    });
    return saida;
  }

  function limparNome(antes) {
    var t = antes.split(/\s+/).filter(Boolean);
    if (t.length && RE_CODIGO.test(t[0])) t.shift();
    // Matrícula do trabalhador: última palavra com dígitos, colada ao tipo de filiado.
    if (t.length > 1 && (/^\d+$/.test(t[t.length - 1]) || (/\d/.test(t[t.length - 1]) && t[t.length - 1].length >= 6))) t.pop();
    return t.join(' ');
  }

  function novoRegistro(tipoRegistro, seq, resto) {
    var datas = resto.match(RE_DATA) || [];
    var r = {
      tipoRegistro: tipoRegistro, seq: seq, nome: '', tipo: '', nb: '',
      datasBrutas: datas,
      inicio: datas[0] ? dataDe(datas[0]) : null,
      fim: datas[1] ? dataDe(datas[1]) : null,
      indicadores: [], remuneracoes: [], decimos: [], continuacoes: 0
    };
    var idx = resto.search(RE_DATA);
    var antes = (idx >= 0 ? resto.slice(0, idx) : resto).trim();

    var depois = '';
    if (datas.length) {
      var ultimaData = resto.lastIndexOf(datas[datas.length - 1]);
      depois = resto.slice(ultimaData + 10);
    }
    var mu = /(?:^|\s)(0[1-9]|1[0-2])\/(\d{4})(?=\s|$)/.exec(depois);
    if (mu) r.ultRemun = mesDe(+mu[2], +mu[1]);
    if (tipoRegistro === 'beneficio') {
      var nb = /\b(\d{10}|\d{3}\.\d{3}\.\d{3}-\d)\s+(?:Benef[ií]cio\b)?\s*(.*)$/i.exec(antes);
      if (nb) { r.nb = nb[1]; r.nome = nb[2].replace(/\bN[ãa]o\s+Informado\b/i, '').trim(); } else { r.nome = antes.replace(/\bNB\b/i, '').trim(); }
      r.situacao = depois.replace(RE_IND, '').replace(/\s+/g, ' ').trim();
    } else if (tipoRegistro === 'evento') {
      r.nome = antes.split(/Possuidor/i)[0].trim() || 'Evento previdenciário';
      r.tipo = 'evento previdenciário';
    } else {
      var t = RE_TIPO.exec(antes);
      if (t) { r.tipo = t[1]; antes = antes.slice(0, t.index); }
      r.nome = limparNome(antes) || 'Vínculo ' + seq;
    }
    r.indicadores = indicadoresDe(resto);
    return r;
  }

  function interpretar(texto) {
    var linhas = String(texto || '').split(/\r?\n/);
    var vinculos = [], beneficios = [], eventos = [], orfas = [], orfas13 = [], notas = [];
    var atual = null, modo = null, aceitaNome = false, ultimaCont = null;

    linhas.forEach(function (bruta) {
      var linha = bruta.replace(/\s+/g, ' ').trim();
      if (!linha) return;
      // Célula quebrada em duas linhas: a primeira pode vir acima da linha do registro seguinte (PDF com o texto centralizado na célula).
      var prevCont = ultimaCont; ultimaCont = null;

      if (RE_FIM.test(linha)) { modo = 'fim'; atual = null; aceitaNome = false; return; }

      var h = RE_CAB.exec(linha);
      if (h) {
        var resto = h[2] || '';
        var pre = null;
        if (prevCont && prevCont.rec === atual) {
          var mnb = /^(\d{10})\s+(.*)$/.exec(resto);
          if (mnb && /^\d{2}\s*-\s/.test(prevCont.txt)) { resto = mnb[1] + ' ' + prevCont.txt + ' ' + mnb[2]; pre = prevCont; }
          else pre = prevCont;
        }
        var tipoReg = /\b(?:\d{10}|\d{3}\.\d{3}\.\d{3}-\d)\s+Benef[ií]cio\b|\bNB\b|^(?:\d{10}|\d{3}\.\d{3}\.\d{3}-\d)\s+\d{2}\s*-\s/i.test(resto) ? 'beneficio'
          : /evento\s+previdenci/i.test(resto) ? 'evento' : 'vinculo';
        var antigo = atual;
        atual = novoRegistro(tipoReg, +h[1], resto);
        if (pre && antigo) {
          var usar = tipoReg === 'beneficio' || (tipoReg === 'vinculo' && atual.nome === 'Vínculo ' + atual.seq);
          if (usar) {
            antigo.nome = antigo.nome.slice(0, Math.max(0, antigo.nome.length - pre.txt.length - 1)).trim();
            antigo.continuacoes = Math.max(0, antigo.continuacoes - 1);
            antigo.indicadores = antigo.indicadores.filter(function (c) { return pre.ind.indexOf(c) < 0; });
            if (tipoReg === 'vinculo') atual.nome = pre.txt;
            atual.indicadores = atual.indicadores.concat(pre.ind);
          }
        }
        (tipoReg === 'beneficio' ? beneficios : tipoReg === 'evento' ? eventos : vinculos).push(atual);
        modo = 'rem';
        aceitaNome = tipoReg === 'vinculo';
        return;
      }
      if (modo === 'fim') return;

      if (/^Indicadores\b/i.test(linha)) {
        if (atual) atual.indicadores = atual.indicadores.concat(indicadoresDe(linha));
        aceitaNome = false;
        return;
      }
      if (/^Remunera[çc][õo]es\s+D[ée]cimo\s+Terceiro/i.test(linha)) { modo = '13'; aceitaNome = false; return; }
      if (/^Remunera[çc][õo]es\s*$/i.test(linha)) { modo = 'rem'; aceitaNome = false; return; }
      if (/^Contribui[çc][õo]es\s*$/i.test(linha)) { modo = 'contrib'; aceitaNome = false; return; }
      if (RE_COLUNAS.test(linha)) return;
      if (RE_SO_IND.test(linha)) {
        if (atual) atual.indicadores = atual.indicadores.concat(indicadoresDe(linha));
        return;
      }

      var grade = lerGrade(linha, modo === 'contrib');
      if (grade.length) {
        aceitaNome = false;
        grade.forEach(function (g) {
          if (atual) (modo === '13' ? atual.decimos : atual.remuneracoes).push(g);
          else (modo === '13' ? orfas13 : orfas).push(g);
        });
        return;
      }

      PALAVRAS.forEach(function (p) {
        if (p[0].test(linha)) notas.push({ sev: 'atencao', ref: atual ? rotuloDe(atual) : '', msg: p[1] });
      });

      // Nome do empregador que passou para a linha de baixo.
      if (aceitaNome && atual && atual.continuacoes < 2 && linha.length <= 60 && linha !== 'INSS' && RE_CONTINUACAO.test(linha) && /[A-ZÀ-Ý]{2}/.test(linha)) {
        var indC = indicadoresDe(linha), txtC = linha.replace(RE_IND, '').replace(/\s+/g, ' ').trim();
        if (txtC) {
          atual.nome += ' ' + txtC;
          atual.continuacoes++;
          atual.indicadores = atual.indicadores.concat(indC);
          ultimaCont = { rec: atual, txt: txtC, ind: indC };
        } else {
          atual.indicadores = atual.indicadores.concat(indC);
        }
      }
    });

    return { vinculos: vinculos, beneficios: beneficios, eventos: eventos, orfas: orfas, orfas13: orfas13, notas: notas };
  }

  function rangeMeses(a, b) { var l = []; for (var k = a; k <= b; k++) l.push(k); return l; }

  function rotuloDe(r) { return 'Seq. ' + r.seq + ' - ' + (r.nome || 'sem nome').slice(0, 60); }

  // ---------- Pendências que impedem o cômputo (Portaria DIRBEN/INSS 990/2022, Anexo V) ----------
  var EXCL_CELULA = { vinculo: 1, competencia: 1, 'idade-minima': 1 };
  var MANDATO_FIM = ordemDe(2004, 9, 18); // até aqui o mandato eletivo não conta como empregado (Lei 10.887/2004)
  function efeitoDe(c) { var d = INDICADORES[c]; return d ? d[2] : null; }
  function descDe(c) { var d = INDICADORES[c]; return d ? d[1] : 'indicador do INSS'; }
  // Tira os códigos cancelados por um acerto presente no mesmo registro (ex.: PEXT com AEXT-VT).
  function semCancelados(cods, contexto) {
    return cods.filter(function (c) { var can = CANCELA_IND[c]; return !(can && can.some(function (a) { return contexto.indexOf(a) >= 0; })); });
  }
  // Idade mínima para o trabalho na data: 14 (Constituição de 1946), 12 (de 15/03/1967), 14 ou 12 como aprendiz (de 05/10/1988), 16 ou 14 como aprendiz (EC 20/1998).
  function idadeMinimaEm(ord, aprendiz) {
    if (ord < ordemDe(1967, 3, 15)) return 14;
    if (ord < ordemDe(1988, 10, 5)) return 12;
    if (ord < ordemDe(1998, 12, 16)) return aprendiz ? 12 : 14;
    return aprendiz ? 14 : 16;
  }
  function primeiroDiaPermitido(ini, nasc, aprendiz) {
    if (!nasc) return null;
    var aniv = function (n) { return ordemDe(nasc.y + n, nasc.m, nasc.d); };
    var cands = [ini, aniv(12), aniv(14), aniv(16), ordemDe(1967, 3, 15), ordemDe(1988, 10, 5), ordemDe(1998, 12, 16)]
      .filter(function (c) { return c >= ini; }).sort(function (a, b) { return a - b; });
    for (var i = 0; i < cands.length; i++) {
      var d = dataDeOrd(cands[i]);
      var idade = d.y - nasc.y - ((d.m < nasc.m || (d.m === nasc.m && d.d < nasc.d)) ? 1 : 0);
      if (idade >= idadeMinimaEm(cands[i], aprendiz)) return cands[i];
    }
    return null;
  }
  // Para cada vínculo: códigos que tiram o vínculo inteiro, cortes de período e competências pendentes.
  function planejarPendencias(lido, nasc) {
    lido.vinculos.forEach(function (v) {
      var p = { inteiro: [], corteIni: null, corteFim: null, motivos: [], mesesPend: {}, mesesTC: {}, tcTodos: false };
      v.plano = p;
      if (!v.inicio) return;
      var cab = semCancelados(v.indicadores, v.indicadores);
      var rems = (v.remuneracoes || []).filter(function (r) { return r.valor > 0; }).map(function (r) { return r.mes; });
      var primeira = rems.length ? Math.min.apply(null, rems) : null, ultima = rems.length ? Math.max.apply(null, rems) : null;
      cab.forEach(function (c) {
        var ef = efeitoDe(c);
        if (ef === 'vinculo') p.inteiro.push(c);
        else if (ef === 'tc') p.tcTodos = true;
        else if (ef === 'mandato') { p.corteIni = Math.max(p.corteIni || 0, MANDATO_FIM + 1); p.motivos.push({ cod: c, tipo: ef }); }
        else if (ef === 'datas-inicio' || ef === 'datas' || ef === 'datas-fim') {
          if (primeira === null) { p.motivos.push({ cod: c, tipo: 'sem-remuneracao' }); return; }
          if (ef !== 'datas-fim') { var ci = ordemDe(Math.floor(primeira / 12), primeira % 12 + 1, 1); if (ci > v.inicio.ord) p.corteIni = Math.max(p.corteIni || 0, ci); }
          if (ef !== 'datas-inicio' && v.fim) { var cf = ultimoDiaDoMes(ultima); if (cf < v.fim.ord) p.corteFim = p.corteFim === null ? cf : Math.min(p.corteFim, cf); }
          p.motivos.push({ cod: c, tipo: ef });
        } else if (ef === 'idade-minima') {
          var pd = primeiroDiaPermitido(v.inicio.ord, nasc, c === 'PDT-NASC-FIL-MENOR-INV');
          if (pd === null) p.inteiro.push(c);
          else { if (pd > v.inicio.ord) p.corteIni = Math.max(p.corteIni || 0, pd); p.motivos.push({ cod: c, tipo: ef }); }
        }
      });
      if (!p.inteiro.length && p.corteIni !== null && v.fim && p.corteIni > v.fim.ord) p.inteiro = p.motivos.map(function (m) { return m.cod; });
      (v.remuneracoes || []).forEach(function (r) {
        var ri = r.indicadores || [];
        var cods = semCancelados(ri, ri.concat(v.indicadores)).filter(function (c) { return EXCL_CELULA[efeitoDe(c)]; });
        if (cods.length) p.mesesPend[r.mes] = (p.mesesPend[r.mes] || []).concat(cods.filter(function (c) { return (p.mesesPend[r.mes] || []).indexOf(c) < 0; }));
        if (ri.some(function (c) { return efeitoDe(c) === 'tc'; })) p.mesesTC[r.mes] = true;
      });
    });
  }
  function listaCodigos(cods) { return cods.map(function (c) { return c + ' (' + descDe(c) + ')'; }).join('; '); }

  // ---------- Análise ----------

  // hoje: { y, m, d }. Devolve resumo, vínculos (em ordem de início), faltantes, pendências,
  // benefícios, eventos e mapa de competências.
  // opcoes.incluirPendentes: conta vínculos e competências com pendência impeditiva, como se já estivessem regularizados.
  function analisar(texto, hoje, opcoes) {
    opcoes = opcoes || {};
    var excluir = !opcoes.incluirPendentes;
    var lido = interpretar(texto);
    var pend = lido.notas.slice();
    var hojeOrd = ordemDe(hoje.y, hoje.m, hoje.d);
    var hojeMes = mesDe(hoje.y, hoje.m);
    var mNasc = /Data\s+de\s+Nascimento:?\s*(\d{2}\/\d{2}\/\d{4})/i.exec(texto);
    var nascimento = mNasc ? dataDe(mNasc[1]) : null;
    var excluidos = { vinculos: [], competencias: [] }, mesesPend = {};
    // Quem causou a pendência de cada competência (nome, tipo e códigos), para o texto do mapa.
    var origemPend = {};
    function origem(k, v, cods) { (origemPend[k] = origemPend[k] || []).push({ seq: v.seq, nome: v.nome, tipo: v.tipo, codigos: cods }); }
    // O PDF do Portal CNIS corta a célula em "PREC-FBR(FBR-AUT" (sem o motivo). A legenda no fim do extrato lista os motivos que aparecem nele.
    var fbrCortado = /PREC-FBR\s*\(\s*FBR-AUT(?![-A-Z0-9_])/.test(texto);
    var fbrLegenda = [];
    var iLeg = texto.search(/Legenda\s+de\s+Indicadores/i);
    if (fbrCortado && iLeg >= 0) (texto.slice(iLeg).match(/FBR-AUT-[A-Z]+/g) || []).forEach(function (c) { if (INDICADORES[c] && fbrLegenda.indexOf(c) < 0) fbrLegenda.push(c); });
    function notaFbr(codigos) {
      if (!fbrCortado || codigos.some(function (c) { return /^FBR-AUT-/.test(c); })) return '';
      var guia = { 'FBR-AUT-EXPCAD': 'atualizar o CadÚnico (só contam os recolhimentos feitos depois da atualização) ou complementar para 11% ou 20%', 'FBR-AUT-PENDCAD': 'fazer o cadastro no CadÚnico (só contam os recolhimentos feitos depois dele) ou complementar para 11% ou 20%' };
      if (!fbrLegenda.length) return ' Veja o motivo na tela do CNIS (Meu INSS) ou peça o extrato completo.';
      var l = fbrLegenda.map(function (c) { return c + ' (' + descDe(c).replace(/^recolhimento de segurado Facultativo de Baixa Renda /, '') + (guia[c] ? '; para regularizar: ' + guia[c] : '') + ')'; });
      return (fbrLegenda.length === 1 ? ' A legenda do extrato traz apenas ' + l[0] + ', que é o motivo.' : ' A legenda do extrato traz ' + l.slice(0, -1).join(', ') + ' e ' + l[l.length - 1] + '; o extrato não diz qual vale para cada competência.');
    }
    planejarPendencias(lido, nascimento);
    var itens = [], validos = [], faltantes = [];
    var ok = {}, falta = {}, pre94 = {}, valores = {};
    var totalRem = lido.orfas.length;
    lido.vinculos.forEach(function (v) { totalRem += v.remuneracoes.length; });
    var semLeitura = lido.vinculos.length > 0 && totalRem === 0;

    function nova(sev, ref, msg) { pend.push({ sev: sev, ref: ref, msg: msg, n: pend.length }); }
    pend.forEach(function (p, i) { p.n = i; });

    if (semLeitura) {
      nova('atencao', '', 'O documento não traz remunerações nem recolhimentos (é o resumo "Relações Previdenciárias", ou o PDF tem outro layout). O tempo e as pendências foram analisados pelas datas e indicadores; os salários faltantes não foram avaliados. Para avaliá-los, use o Extrato Previdenciário completo.');
    }
    if (lido.orfas.length) {
      nova('atencao', '', lido.orfas.length + ' remuneração(ões) sem vínculo identificado acima delas (a partir de ' + rotuloMes(lido.orfas[0].mes) + ').');
      lido.orfas.forEach(function (r) { if (r.valor > 0) ok[r.mes] = true; });
    }

    // Benefícios e eventos, em ordem de início.
    function porInicio(a, b) {
      var x = a.inicio ? a.inicio.ord : Infinity, y = b.inicio ? b.inicio.ord : Infinity;
      return x - y || a.seq - b.seq;
    }
    var periodosBen = [];
    var bens = lido.beneficios.slice().sort(porInicio).map(function (b) {
      var semDatas = b.datasBrutas.length === 0;
      var indef = /indeferid/i.test(b.nome) || semDatas;
      if (b.inicio) {
        var fimBen = b.fim || dataDeOrd(hojeOrd);
        periodosBen.push({ nb: b.nb, de: mesDe(b.inicio.y, b.inicio.m), ate: mesDe(fimBen.y, fimBen.m) });
      }
      b.indicadores.forEach(function (c) { avisoIndicador(rotuloBen(b), c, []); });
      return {
        tipoRegistro: 'beneficio', seq: b.seq, nb: b.nb, texto: b.nome, inicio: b.inicio, fim: b.fim,
        nota: indef ? 'Benefício indeferido.' : semDatas ? 'Sem datas de início e fim: sem período informado.' : 'Fora da contagem desta análise.' + (b.situacao ? ' Situação: ' + b.situacao + '.' : ''),
        indeferido: indef
      };
    });
    var evs = lido.eventos.slice().sort(porInicio).map(function (e) {
      e.indicadores.forEach(function (c) { avisoIndicador('Seq. ' + e.seq + ' - ' + e.nome, c, []); });
      return {
        tipoRegistro: 'evento', seq: e.seq, nb: '', texto: e.nome, inicio: e.inicio, fim: e.fim,
        nota: 'Evento previdenciário: fora da contagem desta análise.', indeferido: false
      };
    });
    function rotuloBen(b) { return 'Seq. ' + b.seq + ' - benefício' + (b.nb ? ' ' + b.nb : ''); }

    function avisoIndicador(ref, c, meses) {
      var d = INDICADORES[c];
      var sev = d ? d[0] : 'info';
      var desc = d ? d[1] : 'indicador do INSS, confira o significado na legenda do próprio extrato';
      var onde = meses.length ? ' em ' + meses.length + ' competência(s): ' + textoFaixas(meses, 4) : '';
      var ef = d ? d[2] : null, extra = '';
      if (ef === 'tc') extra = ' Não conta na aposentadoria por tempo de contribuição nem na CTC sem complementação para 20%; para carência e aposentadoria por idade conta normalmente.';
      else if (EXCL_CELULA[ef] && !excluir) extra = ' É pendência que impede o cômputo: nesta conta foi considerada regularizada.';
      else if (ef === 'competencia' && !meses.length) extra = ' Impede o cômputo da competência, mas o extrato não indica qual: confira no detalhamento das remunerações.';
      nova(sev, ref, c + ': ' + desc + onde + '.' + extra);
    }

    // Vínculos em ordem cronológica de início (empate: ordem do extrato; datas inválidas no fim).
    var ordenados = lido.vinculos.slice().sort(porInicio);

    // Facultativo: a contribuição só vale em meses sem vínculo de empregado ou contribuinte individual e sem salário-maternidade,
    // auxílio por incapacidade ou aposentadoria, nem por um dia do mês. Nos demais meses o recolhimento é descartado de qualquer contagem.
    var bloqFac = {};
    (function () {
      var marca = function (ini, fim) { for (var kk = mesDe(ini.y, ini.m); kk <= mesDe(fim.y, fim.m); kk++) bloqFac[kk] = true; };
      lido.vinculos.forEach(function (v) {
        if (!v.inicio || /facultativ|especial/i.test(v.tipo || '') || v.inicio.ord > hojeOrd) return;
        if (excluir && v.plano && v.plano.inteiro.length) return;
        var fim = v.fim;
        if (!fim) {
          var ult = -1;
          (v.remuneracoes || []).forEach(function (r) { if (r.valor > 0 && r.mes > ult && r.mes <= hojeMes) ult = r.mes; });
          if (ult < 0 && semLeitura && v.ultRemun !== undefined && v.ultRemun <= hojeMes) ult = v.ultRemun;
          if (ult < 0) return;
          fim = dataDeOrd(Math.max(v.inicio.ord, Math.min(hojeOrd, ultimoDiaDoMes(ult))));
        }
        if (fim.ord >= v.inicio.ord) marca(v.inicio, fim);
      });
      lido.beneficios.forEach(function (b) {
        if (!b.inicio || b.datasBrutas.length === 0 || /indeferid/i.test(b.nome || '') || /AUX[IÍ]LIO[ -]ACIDENTE/i.test(b.nome || '')) return;
        if (!/MATERNIDADE|AUX[IÍ]LIO[ -]DOEN|INCAPACIDADE|INVALIDEZ|APOSENTADORIA/i.test(b.nome || '')) return;
        marca(b.inicio, b.fim || dataDeOrd(Math.max(hojeOrd, b.inicio.ord)));
      });
    })();

    ordenados.forEach(function (v) {
      var rotulo = rotuloDe(v);
      var item = {
        seq: v.seq, nome: v.nome, tipo: v.tipo, rotulo: rotulo, inicio: v.inicio, fim: v.fim, emAberto: false, valido: false,
        dias: 0, remuneracoes: v.remuneracoes.length, decimos: v.decimos.length, comRemuneracao: 0, faltantes: 0, anteriores94: 0
      };
      itens.push(item);

      if (!v.inicio) { nova('erro', rotulo, 'Data de início inválida ou não reconhecida.'); return; }
      if (v.datasBrutas.length > 1 && !v.fim) { nova('erro', rotulo, 'Data de fim inválida.'); return; }
      if (v.inicio.ord > hojeOrd || v.inicio.y < 1900) { nova('erro', rotulo, 'Data de início fora do intervalo esperado (' + rotuloData(v.inicio) + ').'); return; }
      if (v.fim && v.fim.ord < v.inicio.ord) { nova('erro', rotulo, 'Data de fim anterior à data de início.'); return; }

      // Pendência do Anexo V que tira o vínculo inteiro: fica fora do tempo e da carência até ser tratada.
      var pl = v.plano || { inteiro: [], motivos: [], mesesPend: {}, mesesTC: {} };
      if (excluir && pl.inteiro.length) {
        item.excluidoPendencia = pl.inteiro.slice();
        excluidos.vinculos.push({ seq: v.seq, rotulo: rotulo, codigos: pl.inteiro.slice(), tipo: 'inteiro', de: v.inicio, ate: v.fim });
        var remsX = v.remuneracoes.filter(function (r) { return r.valor > 0; }).map(function (r) { return r.mes; });
        var fimX = v.fim ? mesDe(v.fim.y, v.fim.m) : (remsX.length ? Math.max.apply(null, remsX) : (semLeitura && v.ultRemun !== undefined && v.ultRemun >= mesDe(v.inicio.y, v.inicio.m) ? v.ultRemun : mesDe(v.inicio.y, v.inicio.m)));
        for (var kx = mesDe(v.inicio.y, v.inicio.m); kx <= Math.min(fimX, hojeMes); kx++) { mesesPend[kx] = true; origem(kx, v, pl.inteiro); }
        nova('atencao', rotulo, 'Vínculo com pendência que impede o cômputo: ' + listaCodigos(pl.inteiro) + '. O INSS não computa o vínculo para reconhecimento de direitos enquanto a pendência não for tratada (Portaria DIRBEN/INSS 990/2022, Anexo V). Ele ficou fora do tempo contado e da carência; em "Verificar direito" dá para simular como regularizado.');
        return;
      }
      if (excluir && (pl.corteIni !== null || pl.corteFim !== null)) {
        var ni = pl.corteIni !== null && pl.corteIni > v.inicio.ord ? dataDeOrd(pl.corteIni) : v.inicio;
        var nf = v.fim && pl.corteFim !== null && pl.corteFim < v.fim.ord ? dataDeOrd(pl.corteFim) : v.fim;
        var partes = [];
        if (ni !== v.inicio) partes.push(rotuloData(v.inicio) + ' a ' + rotuloData(dataDeOrd(ni.ord - 1)));
        if (nf !== v.fim) partes.push(rotuloData(dataDeOrd(nf.ord + 1)) + ' a ' + rotuloData(v.fim));
        if (partes.length) {
          var codsC = pl.motivos.filter(function (m) { return m.tipo !== 'sem-remuneracao'; }).map(function (m) { return m.cod; });
          excluidos.vinculos.push({ seq: v.seq, rotulo: rotulo, codigos: codsC, tipo: 'corte', partes: partes });
          if (ni !== v.inicio) for (var kc1 = mesDe(v.inicio.y, v.inicio.m); kc1 < mesDe(ni.y, ni.m); kc1++) { mesesPend[kc1] = true; origem(kc1, v, codsC); }
          if (nf !== v.fim) for (var kc2 = mesDe(nf.y, nf.m) + 1; kc2 <= mesDe(v.fim.y, v.fim.m); kc2++) { mesesPend[kc2] = true; origem(kc2, v, codsC); }
          var porque = pl.motivos.some(function (m) { return m.tipo === 'mandato'; }) ? 'O mandato eletivo até 18/09/2004 não conta como segurado empregado; de 02/1998 a 09/2004 pode contar como facultativo, com opção e recolhimento.'
            : pl.motivos.some(function (m) { return m.tipo === 'idade-minima'; }) ? 'Períodos anteriores à idade mínima permitida na época não são considerados pelos sistemas de benefícios, salvo tratamento específico.'
            : 'O trecho alterado por processo trabalhista precisa ser comprovado (IN PRES/INSS 128/2022, arts. 172 e seguintes). Como o extrato não mostra as datas anteriores, foi deixado de fora o período sem remuneração no início ou no fim do vínculo.';
          nova('atencao', rotulo, 'Pendência ' + listaCodigos(codsC) + ': fora da contagem ' + partes.join(' e ') + '. ' + porque);
          var mI = mesDe(ni.y, ni.m), mF = nf ? mesDe(nf.y, nf.m) : Infinity;
          v = Object.assign({}, v, { inicio: ni, fim: nf, remuneracoes: v.remuneracoes.filter(function (r) { return r.mes >= mI && r.mes <= mF; }) });
          item.inicioCNIS = item.inicio; item.fimCNIS = item.fim;
          item.inicio = ni; item.fim = nf;
        }
      }
      pl.motivos.filter(function (m) { return m.tipo === 'sem-remuneracao'; }).forEach(function (m) {
        nova('atencao', rotulo, 'Pendência ' + m.cod + ' (' + descDe(m.cod) + '): o trecho do vínculo alterado por processo trabalhista precisa ser comprovado, mas o extrato não traz remunerações para localizá-lo. O vínculo foi contado inteiro: confira as datas.');
      });

      var mIni = mesDe(v.inicio.y, v.inicio.m);
      var excluidosFac = [];
      if (/facultativ/i.test(v.tipo || '')) {
        v.remuneracoes = v.remuneracoes.filter(function (r) { if (bloqFac[r.mes]) { if (excluidosFac.indexOf(r.mes) < 0) excluidosFac.push(r.mes); return false; } return true; });
        excluidosFac.sort(function (x, y) { return x - y; });
        item.excluidosFacultativo = excluidosFac;
        if (excluidosFac.length) nova('atencao', rotulo, 'Recolhimento de facultativo em ' + excluidosFac.length + ' competência(s) com vínculo de empregado ou contribuinte individual, ou benefício (salário-maternidade, incapacidade ou aposentadoria), concomitante: ' + textoFaixas(excluidosFac, 4) + '. A contribuição de facultativo não vale nesses meses e foi desconsiderada de todas as contagens.');
      }
      var excluidosPend = {};
      if (excluir) {
        v.remuneracoes = v.remuneracoes.filter(function (r) {
          var cp = pl.mesesPend[r.mes];
          if (cp && (r.indicadores || []).some(function (x) { return cp.indexOf(x) >= 0; })) { excluidosPend[r.mes] = cp; return false; }
          return true;
        });
      }
      var somas = {}, vistos = {}, repetidas = [], zeradas = [], semValor = [], indic = {};
      v.indicadores.forEach(function (c) { indic[c] = indic[c] || []; });
      v.remuneracoes.forEach(function (r) {
        if (vistos[r.mes]) repetidas.push(r.mes);
        vistos[r.mes] = true;
        if (r.valor === null) { semValor.push(r.mes); } else { somas[r.mes] = (somas[r.mes] || 0) + r.valor; }
        r.indicadores.forEach(function (c) { (indic[c] = indic[c] || []).push(r.mes); });
      });
      var presentes = {};
      Object.keys(somas).forEach(function (k) {
        if (somas[k] > 0) presentes[k] = true; else zeradas.push(+k);
      });
      Object.keys(presentes).forEach(function (k) {
        ok[k] = true;
        // Antes de 07/1994 o valor não entra no cálculo e não é mostrado.
        if (+k >= INICIO_PBC) (valores[k] = valores[k] || []).push({ seq: v.seq, nome: v.nome, tipo: v.tipo, valor: Math.round(somas[k] * 100) / 100 });
      });
      item.contribuicoes = {};
      Object.keys(presentes).forEach(function (k) { item.contribuicoes[k] = Math.round(somas[k] * 100) / 100; });
      item.pagamentos = {};
      v.remuneracoes.forEach(function (r) {
        var d = r.pagamento && dataDe(r.pagamento);
        if (d) (item.pagamentos[r.mes] = item.pagamentos[r.mes] || []).push(d.ord);
      });
      item.codigosIndicadores = Object.keys(indic).concat(Object.keys(excluidosPend).reduce(function (l, k) { return l.concat(excluidosPend[k]); }, [])).filter(function (c, i, a) { return a.indexOf(c) === i; });
      item.mesesPendentes = {};
      var perdidos = Object.keys(excluidosPend).map(Number).filter(function (k) { return !presentes[k]; }).sort(function (a, b) { return a - b; });
      perdidos.forEach(function (k) { item.mesesPendentes[k] = excluidosPend[k]; mesesPend[k] = true; origem(k, v, excluidosPend[k]); excluidos.competencias.push({ seq: v.seq, rotulo: rotulo, mes: k, codigos: excluidosPend[k] }); });
      if (perdidos.length) {
        var porCod = {};
        perdidos.forEach(function (k) { excluidosPend[k].forEach(function (c) { (porCod[c] = porCod[c] || []).push(k); }); });
        Object.keys(porCod).forEach(function (c) {
          nova('atencao', rotulo, c + ' (' + descDe(c) + ') em ' + porCod[c].length + ' competência(s): ' + textoFaixas(porCod[c], 4) + '. A competência não é computada para reconhecimento de direitos enquanto a pendência não for tratada (Portaria DIRBEN/INSS 990/2022, Anexo V); ficou fora do tempo e da carência.' + (c === 'PREC-FBR' ? notaFbr(Object.keys(porCod)) : ''));
        });
      }
      item.mesesTC = {};
      Object.keys(item.contribuicoes).forEach(function (k) { if (pl.tcTodos || pl.mesesTC[k]) item.mesesTC[k] = true; });
      item.ultRemun = v.ultRemun;
      item.comRemuneracao = Object.keys(presentes).length;

      // Fim contado. Sem data de fim, vale até o fim do mês da última remuneração (nunca depois de hoje).
      var fim = v.fim;
      if (!fim) {
        item.emAberto = true;
        var ultima = -1;
        Object.keys(presentes).forEach(function (k) { if (+k > ultima && +k <= hojeMes) ultima = +k; });
        if (ultima < 0 && semLeitura && v.ultRemun !== undefined && v.ultRemun <= hojeMes) ultima = v.ultRemun;
        if (ultima < 0 && /especial/i.test(v.tipo || '')) {
          // Segurado especial não tem remuneração no CNIS: conta até hoje, ou até o dia anterior ao início de aposentadoria concedida depois do início do período.
          var limiteSE = hojeOrd, motivoSE = 'hoje';
          lido.beneficios.forEach(function (b) {
            if (!b.inicio || b.datasBrutas.length === 0 || !/APOSENTADORIA/i.test(b.nome || '') || /indeferid/i.test(b.nome || '') || b.inicio.ord <= v.inicio.ord) return;
            if (b.inicio.ord - 1 < limiteSE) { limiteSE = b.inicio.ord - 1; motivoSE = 'o dia anterior ao início da aposentadoria (' + rotuloData(b.inicio) + ')'; }
          });
          fim = dataDeOrd(Math.max(v.inicio.ord, limiteSE));
          nova('atencao', rotulo, 'Período de segurado especial sem data de fim: contado até ' + rotuloData(fim) + ' (' + motivoSE + '). Confira a data de encerramento da atividade rural.');
        } else if (ultima < 0) {
          nova('atencao', rotulo, 'Vínculo sem data de fim e sem remuneração: não foi contado.');
          return;
        } else {
          fim = dataDeOrd(Math.max(v.inicio.ord, Math.min(hojeOrd, ultimoDiaDoMes(ultima))));
          nova('info', rotulo, 'Vínculo sem data de fim: contado até ' + rotuloData(fim) + ' (fim do mês da última remuneração, ' + rotuloMes(ultima) + '). Confira se ele continua ativo.');
        }
      }
      var mFim = mesDe(fim.y, fim.m);

      // No resumo (sem remunerações), a coluna "Últ. Remun." mostra até onde o vínculo tem remuneração.
      if (semLeitura && v.fim && v.ultRemun !== undefined) {
        var mFimInf = mesDe(v.fim.y, v.fim.m);
        if (mFimInf - v.ultRemun >= 1) {
          nova('atencao', rotulo, 'Última remuneração informada em ' + rotuloMes(v.ultRemun) + ', mas o vínculo vai até ' + rotuloData(v.fim) + ': ' + textoFaixas(rangeMeses(v.ultRemun + 1, mFimInf), 4) + ' pode(m) estar sem remuneração. Confira no Extrato completo.');
        }
      }

      item.valido = true;
      item.fimContado = fim;
      item.inicioOrd = v.inicio.ord;
      item.fimOrd = fim.ord;
      item.dias = fim.ord - v.inicio.ord + 1;
      item.segmentos = [[v.inicio.ord, fim.ord]];
      item.cobertura = item.segmentos;
      if (/facultativ/i.test(v.tipo || '')) {
        var segF = [], iniS = null;
        for (var kf = mIni; kf <= mFim; kf++) {
          var dIni = Math.max(v.inicio.ord, ordemDe(Math.floor(kf / 12), (kf % 12) + 1, 1)), dFim = Math.min(fim.ord, ultimoDiaDoMes(kf));
          if (bloqFac[kf]) { if (iniS !== null) { segF.push([iniS, dIni - 1]); iniS = null; } }
          else if (iniS === null) iniS = dIni;
          if (!bloqFac[kf] && kf === mFim) { segF.push([iniS, dFim]); iniS = null; }
        }
        if (iniS !== null) segF.push([iniS, fim.ord]);
        item.cobertura = segF.filter(function (x) { return x[0] <= x[1]; });
      }
      if (!semLeitura && /individual|aut[ôo]nomo|facultativ/i.test(v.tipo || '')) {
        // Contribuinte individual e facultativo: só conta a competência com recolhimento (mês sem recolhimento não entra no tempo).
        var segC = [], iniC = null;
        for (var kc = mIni; kc <= mFim; kc++) {
          var cIni = Math.max(v.inicio.ord, ordemDe(Math.floor(kc / 12), (kc % 12) + 1, 1)), cFim = Math.min(fim.ord, ultimoDiaDoMes(kc));
          if (presentes[kc]) {
            if (iniC === null) iniC = cIni;
            if (kc === mFim) { segC.push([iniC, cFim]); iniC = null; }
          } else if (iniC !== null) { segC.push([iniC, cIni - 1]); iniC = null; }
        }
        item.segmentos = segC.filter(function (x) { return x[0] <= x[1]; });
        item.semRecolhimento = 0;
        for (var kz = mIni; kz <= mFim; kz++) if (!presentes[kz]) item.semRecolhimento++;
      }
      item.dias = item.segmentos.reduce(function (t, x) { return t + x[1] - x[0] + 1; }, 0);
      validos.push(item);

      var fora = [];
      Object.keys(vistos).forEach(function (k) { if (+k < mIni || +k > mFim) fora.push(+k); });

      if (repetidas.length) nova('info', rotulo, 'Competência com mais de uma remuneração (valores somados): ' + textoFaixas(repetidas, 6) + '.');
      if (fora.length) nova('atencao', rotulo, 'Remuneração fora do período do vínculo: ' + textoFaixas(fora, 6) + '.');
      if (semValor.length) nova('atencao', rotulo, 'Competência sem valor lido: ' + textoFaixas(semValor, 6) + '.');
      Object.keys(indic).forEach(function (c) {
        if (excluir && pl.motivos.some(function (m) { return m.cod === c; })) return;
        avisoIndicador(rotulo, c, indic[c]);
      });

      // Valor muito diferente dos vizinhos. Os meses de início e fim do vínculo ficam de fora (podem ser proporcionais).
      var mesesVal = Object.keys(somas).map(Number).filter(function (k) { return somas[k] > 0 && k > mIni && k < mFim; }).sort(function (a, b) { return a - b; });
      var dif = [];
      mesesVal.forEach(function (k, i) {
        var viz = mesesVal.slice(Math.max(0, i - 3), i).concat(mesesVal.slice(i + 1, i + 4)).map(function (x) { return somas[x]; }).sort(function (a, b) { return a - b; });
        if (viz.length < 4) return;
        var med = (viz[(viz.length - 1) >> 1] + viz[viz.length >> 1]) / 2;
        if (somas[k] >= 2 * med || somas[k] <= 0.5 * med) dif.push({ k: k, v: somas[k], med: med });
      });
      if (dif.length) {
        nova('info', rotulo, 'Valor muito diferente dos meses vizinhos (pode ser erro de lançamento ou verba eventual): ' +
          dif.slice(0, 5).map(function (x) { return rotuloMes(x.k) + ' (' + formatarValor(x.v) + ' contra cerca de ' + formatarValor(x.med) + ')'; }).join('; ') +
          (dif.length > 5 ? ' e mais ' + (dif.length - 5) : '') + '.');
      }

      if (semLeitura) return;

      // Salários faltantes: meses do vínculo sem remuneração (ou com valor zero).
      var sem = [], ant = [];
      for (var k = mIni; k <= mFim; k++) {
        if (presentes[k] || item.mesesPendentes[k] || (excluidosFac.length && bloqFac[k] && /facultativ/i.test(v.tipo || ''))) continue;
        if (k < INICIO_PBC) { ant.push(k); pre94[k] = true; } else { sem.push(k); falta[k] = true; }
      }
      item.faltantes = sem.length;
      item.anteriores94 = ant.length;
      item.mesesFaltantes = sem;
      item.faixasFaltantes = agrupar(sem);
      item.zeradas = zeradas.filter(function (z) { return z >= INICIO_PBC && z >= mIni && z <= mFim; }).length;

      if (v.remuneracoes.length === 0 && sem.length) nova('atencao', rotulo, 'Vínculo sem nenhuma remuneração listada.');
    });

    // Faltantes: coincidência com benefício e com remuneração de outro vínculo.
    itens.forEach(function (item) {
      if (!item.mesesFaltantes || !item.mesesFaltantes.length) return;
      var emBen = item.mesesFaltantes.filter(function (k) {
        return periodosBen.some(function (p) { return k >= p.de && k <= p.ate; });
      });
      var outro = item.mesesFaltantes.filter(function (k) { return ok[k]; });
      item.emBeneficio = emBen.length;
      item.comOutroVinculo = outro.length;
      faltantes.push({
        seq: item.seq, rotulo: item.rotulo, meses: item.faltantes, faixas: item.faixasFaltantes,
        zeradas: item.zeradas, listadas: item.remuneracoes, emBeneficio: emBen.length, comOutroVinculo: outro.length
      });
    });

    // Concomitância: uma nota por vínculo, listando os que começam depois e se sobrepõem.
    validos.forEach(function (a, i) {
      var lista = [], dup = [];
      for (var j = i + 1; j < validos.length; j++) {
        var b = validos[j];
        var s = Math.max(a.inicioOrd, b.inicioOrd), e = Math.min(a.fimOrd, b.fimOrd);
        if (s <= e) {
          lista.push('Seq. ' + b.seq + ' (' + (e - s + 1) + ' dias)');
          if (a.nome && a.nome === b.nome) dup.push('Seq. ' + b.seq);
        }
      }
      if (dup.length) nova('atencao', a.rotulo, 'Mesmo empregador em vínculos concomitantes (' + dup.join(', ') + '): possível duplicidade de registro.');
      if (lista.length) nova('info', a.rotulo, 'Período concomitante com ' + lista.join(', ') + '. O tempo é contado uma vez.');
    });


    // ---- Salário mínimo, carência e lacunas ----
    var tipoPorSeq = {};
    itens.forEach(function (it) { tipoPorSeq[it.seq] = it.tipo || ''; });
    var totais = {}, extremos = {};
    Object.keys(valores).forEach(function (k) {
      totais[k] = Math.round(valores[k].reduce(function (t, x) { return t + x.valor; }, 0) * 100) / 100;
    });
    validos.forEach(function (v) {
      extremos[mesDe(v.inicio.y, v.inicio.m)] = true;
      extremos[mesDe(v.fimContado.y, v.fimContado.m)] = true;
    });
    // Meses em benefício por incapacidade (pago por inteiro) não contam como carência. Só conta o mês de início, se começou depois do dia 1,
    // e o mês de saída, se terminou antes do último dia (e, nos dois casos, só havendo recolhimento ou remuneração no mês).
    var exclBen = {};
    bens.forEach(function (b) {
      if (b.indeferido || !b.inicio || !/AUX[IÍ]LIO[ -]DOEN|INCAPACIDADE|INVALIDEZ/i.test(b.texto || '') || /AUX[IÍ]LIO[ -]ACIDENTE/i.test(b.texto || '')) return;
      var fimB = b.fim || dataDeOrd(hojeOrd);
      var a0 = mesDe(b.inicio.y, b.inicio.m), z0 = mesDe(fimB.y, fimB.m);
      for (var kb = a0; kb <= z0; kb++) {
        var parcialIni = kb === a0 && b.inicio.d > 1;
        var parcialFim = kb === z0 && !!b.fim && ordemDe(b.fim.y, b.fim.m, b.fim.d) < ultimoDiaDoMes(z0);
        if (!parcialIni && !parcialFim) exclBen[kb] = true;
      }
    });
    // Vínculos que cobrem cada competência (para o texto ao passar o mouse nos meses sem valor, como os anteriores a 07/1994).
    var vinculosPorMes = {};
    validos.forEach(function (v) {
      for (var kv = mesDe(v.inicio.y, v.inicio.m); kv <= mesDe(v.fimContado.y, v.fimContado.m); kv++) (vinculosPorMes[kv] = vinculosPorMes[kv] || []).push({ seq: v.seq, nome: v.nome });
    });
    var abaixo = [], validas = 0;
    Object.keys(totais).forEach(function (ks) {
      var k = +ks, min = minimoDe(k);
      if (min === null || exclBen[k]) return;
      if (totais[k] + 0.004 >= min) { validas++; return; }
      var ci = valores[k].every(function (x) { return /individual|aut[ôo]nomo|facultativ/i.test(tipoPorSeq[x.seq] || ''); });
      // Empregado: abaixo do mínimo só deixa de contar a partir da EC 103/2019; antes disso conta normalmente.
      if (!ci && k < EC103) { validas++; return; }
      abaixo.push({
        mes: k, total: totais[k], minimo: min, seqs: valores[k].map(function (x) { return x.seq; }),
        ci: ci, proporcional: !ci && !!extremos[k], posEC103: k >= EC103
      });
    });
    abaixo.sort(function (x, y) { return x.mes - y.mes; });
    function mesesDe(f) { return abaixo.filter(f).map(function (a) { return a.mes; }); }
    var gCI = mesesDe(function (a) { return a.ci; });
    var gPos = mesesDe(function (a) { return !a.ci && !a.proporcional && a.posEC103; });
    var gProp = mesesDe(function (a) { return a.proporcional; });
    if (gCI.length) nova('atencao', '', 'Contribuinte individual ou facultativo com salário de contribuição abaixo do salário mínimo em ' + gCI.length + ' competência(s): ' + textoFaixas(gCI, 4) + '. Em regra a competência não conta sem complementação até o mínimo.');
    if (gPos.length) nova('atencao', '', 'Valor total da competência abaixo do salário mínimo em ' + gPos.length + ' competência(s) a partir da EC 103/2019: ' + textoFaixas(gPos, 4) + '. Pode ser complementada, utilizada ou agrupada com outras competências.');
    if (gProp.length) nova('info', '', 'Valor abaixo do mínimo em mês de início ou fim de vínculo (' + gProp.length + '): ' + textoFaixas(gProp, 4) + '. Pode ser proporcional aos dias trabalhados.');

    // Competências abaixo do mínimo não entram no tempo: contribuinte individual/facultativo em qualquer época e empregado desde a EC 103/2019
    // (mês de início ou fim de vínculo, que pode ser proporcional, continua contando).
    var exclSeq = {};
    abaixo.forEach(function (a) {
      if (a.proporcional) return;
      a.seqs.forEach(function (sq) { (exclSeq[sq] = exclSeq[sq] || {})[a.mes] = true; });
    });
    validos.forEach(function (v) {
      var em = Object.assign({}, exclSeq[v.seq] || {}, v.mesesPendentes || {});
      if (!Object.keys(em).length) return;
      var novos = [], n = 0;
      v.segmentos.forEach(function (sg) {
        var ini = null;
        var dA = dataDeOrd(sg[0]), dB = dataDeOrd(sg[1]), mA = mesDe(dA.y, dA.m), mB = mesDe(dB.y, dB.m);
        for (var km = mA; km <= mB; km++) {
          var dI = Math.max(sg[0], ordemDe(Math.floor(km / 12), (km % 12) + 1, 1)), dF = Math.min(sg[1], ultimoDiaDoMes(km));
          if (em[km]) { if (ini !== null) { novos.push([ini, dI - 1]); ini = null; } n++; }
          else if (ini === null) ini = dI;
          if (!em[km] && km === mB) { novos.push([ini, dF]); ini = null; }
        }
        if (ini !== null) novos.push([ini, sg[1]]);
      });
      v.segmentos = novos.filter(function (x) { return x[0] <= x[1]; });
      v.dias = v.segmentos.reduce(function (t, x) { return t + x[1] - x[0] + 1; }, 0);
      v.abaixoExcluidos = n;
    });

    // Tempo contado: união dos períodos, sem somar duas vezes o que se sobrepõe.
    var segs = [];
    validos.forEach(function (v) { v.segmentos.forEach(function (x) { segs.push([x[0], x[1]]); }); });
    segs.sort(function (x, y) { return x[0] - y[0]; });
    var diasUnicos = 0, cI = null, cF = null;
    segs.forEach(function (sg) {
      if (cI === null) { cI = sg[0]; cF = sg[1]; }
      else if (sg[0] <= cF + 1) { cF = Math.max(cF, sg[1]); }
      else { diasUnicos += cF - cI + 1; cI = sg[0]; cF = sg[1]; }
    });
    if (cI !== null) diasUnicos += cF - cI + 1;
    var diasBrutos = validos.reduce(function (t, v) { return t + v.dias; }, 0);

    // Benefício por incapacidade intercalado com períodos de atividade conta como tempo de contribuição (art. 55, II, da Lei 8.213/91).
    // Não entra no "Tempo contado" acima: mostra-se à parte quanto ele soma, fora do que os vínculos já cobrem.
    var diasBenInc = 0;
    (function () {
      var uni = [];
      segs.forEach(function (sg) {
        if (uni.length && sg[0] <= uni[uni.length - 1][1] + 1) uni[uni.length - 1][1] = Math.max(uni[uni.length - 1][1], sg[1]);
        else uni.push([sg[0], sg[1]]);
      });
      var bi = [];
      lido.beneficios.forEach(function (b) {
        if (!b.inicio || !b.fim || b.datasBrutas.length === 0 || /indeferid/i.test(b.nome || '')) return;
        if (!/AUX[IÍ]LIO[ -]DOEN|INCAPACIDADE\s+TEMPOR/i.test(b.nome || '') || /AUX[IÍ]LIO[ -]ACIDENTE/i.test(b.nome || '')) return;
        var antes = uni.some(function (u) { return u[1] < b.inicio.ord; }), depois = uni.some(function (u) { return u[0] > b.fim.ord; });
        if (antes && depois) bi.push([b.inicio.ord, b.fim.ord]);
      });
      bi.sort(function (x, y) { return x[0] - y[0]; });
      var mb = [];
      bi.forEach(function (x) { if (mb.length && x[0] <= mb[mb.length - 1][1] + 1) mb[mb.length - 1][1] = Math.max(mb[mb.length - 1][1], x[1]); else mb.push([x[0], x[1]]); });
      mb.forEach(function (x) {
        var d = x[1] - x[0] + 1;
        uni.forEach(function (u) { var i = Math.max(x[0], u[0]), f = Math.min(x[1], u[1]); if (f >= i) d -= f - i + 1; });
        diasBenInc += Math.max(0, d);
      });
    })();
    if (diasBenInc > 0) {
      nova('info', '', 'Benefício por incapacidade (auxílio por incapacidade temporária) intercalado com atividade soma ' + formatarDuracao(diasBenInc) + ' (' + diasBenInc + ' dias) fora dos vínculos. Esse período está incluído no "Tempo contado" acima (só os vínculos somam ' + formatarDuracao(diasUnicos) + ') e conta como tempo de contribuição (Lei 8.213, art. 55, II). Como carência, depende do benefício e da data do requerimento.');
    }

    // Salário-maternidade: sobre ele incide contribuição (é salário de contribuição, Lei 8.212/91, art. 28, §2º), então conta como tempo e como carência.
    // Soma só o que os vínculos ainda não cobrem; na carência entram os meses em benefício que não têm remuneração nem recolhimento: o mês de saída sempre conta e o de entrada só se o benefício começou no dia 1 (se começou no meio do mês, só conta com recolhimento).
    var diasSalMat = 0, mesesSalMat = 0, qtdSalMat = 0;
    (function () {
      var uni = [];
      segs.forEach(function (sg) {
        if (uni.length && sg[0] <= uni[uni.length - 1][1] + 1) uni[uni.length - 1][1] = Math.max(uni[uni.length - 1][1], sg[1]);
        else uni.push([sg[0], sg[1]]);
      });
      var sm = [];
      bens.forEach(function (b) {
        if (b.indeferido || !b.inicio || !/MATERNIDADE/i.test(b.texto || '')) return;
        var f = b.fim ? b.fim.ord : Math.min(hojeOrd, b.inicio.ord + 119);
        if (f >= b.inicio.ord) sm.push([b.inicio.ord, f]);
      });
      qtdSalMat = sm.length;
      sm.sort(function (x, y) { return x[0] - y[0]; });
      var mu = [];
      sm.forEach(function (x) { if (mu.length && x[0] <= mu[mu.length - 1][1] + 1) mu[mu.length - 1][1] = Math.max(mu[mu.length - 1][1], x[1]); else mu.push([x[0], x[1]]); });
      var cont = {};
      mu.forEach(function (x) {
        var d = x[1] - x[0] + 1;
        uni.forEach(function (u) { var i = Math.max(x[0], u[0]), f = Math.min(x[1], u[1]); if (f >= i) d -= f - i + 1; });
        diasSalMat += Math.max(0, d);
        var a = mesDe(dataDeOrd(x[0]).y, dataDeOrd(x[0]).m), z = mesDe(dataDeOrd(x[1]).y, dataDeOrd(x[1]).m);
        for (var km = a; km <= z; km++) {
          // Mês de saída conta sempre; os demais precisam estar inteiros em benefício (o de entrada só se começou no dia 1).
          var inteiro = x[0] <= ordemDe(Math.floor(km / 12), (km % 12) + 1, 1) && x[1] >= ultimoDiaDoMes(km);
          if ((inteiro || (km === z && z > a)) && !ok[km] && !exclBen[km] && !cont[km]) { cont[km] = true; mesesSalMat++; }
        }
      });
    })();
    if (diasSalMat > 0) {
      nova('info', '', (qtdSalMat > 1 ? qtdSalMat + ' benefícios de salário-maternidade somam ' : 'Salário-maternidade soma ') + formatarDuracao(diasSalMat) + ' (' + diasSalMat + ' dias) fora dos períodos já contados pelos vínculos. Sobre ele há contribuição previdenciária (é salário de contribuição, Lei 8.212/91, art. 28, §2º), por isso está incluído no "Tempo contado" (' + formatarDuracao(diasUnicos + diasBenInc + diasSalMat) + ') e os meses em benefício entram na carência (o mês de saída sempre; o de entrada só se começou no dia 1).');
    }

    var carencia = null;
    if (!semLeitura) {
      var antes94 = {};
      validos.forEach(function (v) {
        var a = mesDe(v.inicio.y, v.inicio.m), b = Math.min(mesDe(v.fimContado.y, v.fimContado.m), INICIO_PBC - 1);
        for (var k = a; k <= b; k++) if (!exclBen[k]) antes94[k] = true;
      });
      var todas = Object.keys(ok).filter(function (k) { return !exclBen[k]; }).length;
      carencia = {
        validas: validas + mesesSalMat, todas: todas + mesesSalMat, mesesSalMat: mesesSalMat, excluidasBeneficio: Object.keys(totais).filter(function (k) { return exclBen[k]; }).length, mesesAntes94: Object.keys(antes94).length,
        linhas: CARENCIAS.map(function (c) {
          return { nome: c[0], exigido: c[1], faltamValidas: Math.max(0, c[1] - validas - mesesSalMat), faltamTodas: Math.max(0, c[1] - todas - mesesSalMat) };
        })
      };
    }

    // Lacunas: períodos sem vínculo, benefício nem evento, entre o primeiro registro e hoje.
    var cob = [];
    validos.forEach(function (v) { v.cobertura.forEach(function (x) { cob.push({ ini: x[0], fim: x[1], seq: v.seq }); }); });
    lido.beneficios.concat(lido.eventos).forEach(function (b) {
      if (!b.inicio) return;
      var f = b.fim ? Math.max(b.fim.ord, b.inicio.ord) : (b.tipoRegistro === 'beneficio' ? Math.max(hojeOrd, b.inicio.ord) : b.inicio.ord);
      cob.push({ ini: b.inicio.ord, fim: f, seq: b.seq });
    });
    cob.sort(function (x, y) { return x.ini - y.ini; });
    var lacunas = [];
    if (cob.length) {
      var cur = cob[0].fim, curSeq = cob[0].seq;
      cob.slice(1).forEach(function (c) {
        if (c.ini - 1 - cur >= LACUNA_MINIMA) lacunas.push({ ini: dataDeOrd(cur + 1), fim: dataDeOrd(c.ini - 1), dias: c.ini - 1 - cur, antes: curSeq, depois: c.seq, atual: false });
        if (c.fim > cur) { cur = c.fim; curSeq = c.seq; }
      });
      if (hojeOrd - cur >= LACUNA_MINIMA) lacunas.push({ ini: dataDeOrd(cur + 1), fim: dataDeOrd(hojeOrd), dias: hojeOrd - cur, antes: curSeq, depois: null, atual: true });
    }
    var longas = lacunas.filter(function (g) { return g.dias > 365; }).length;
    if (longas) nova('info', '', longas + ' período(s) com mais de 12 meses sem vínculo nem benefício (veja "Lacunas entre vínculos"). Pode haver perda da qualidade de segurado, salvo prorrogação do período de graça (art. 15 da Lei 8.213/91).');

    // Mapa de competências
    var mapa = {};
    var todos = {};
    [ok, falta, pre94].forEach(function (o) { Object.keys(o).forEach(function (k) { todos[k] = true; }); });
    Object.keys(todos).forEach(function (k) {
      if (ok[k]) mapa[k] = falta[k] ? 'parcial' : 'ok';
      else if (falta[k]) mapa[k] = 'falta';
      else mapa[k] = 'pre94';
    });
    // Competências com remuneração, mas com valor total abaixo do mínimo: empregado (desde 11/2019) e contribuinte individual/facultativo (desde 07/1994).
    abaixo.forEach(function (a) { if (mapa[a.mes] === 'ok') mapa[a.mes] = a.ci ? 'abaixoci' : 'abaixoemp'; });
    // Competência regular só com recolhimento de contribuinte individual ou facultativo: verde mais claro. Se houver empregado no mês, prevalece o verde normal.
    Object.keys(mapa).forEach(function (ks) {
      var k = +ks, vs = valores[k];
      if (mapa[k] !== 'ok' || !vs || !vs.length) return;
      var tp = function (x) { return tipoPorSeq[x.seq] || ''; };
      if (vs.every(function (x) { return /individual|aut[ôo]nomo|facultativ/i.test(tp(x)); })) mapa[k] = vs.some(function (x) { return /individual|aut[ôo]nomo/i.test(tp(x)); }) ? 'okci' : 'okfac';
    });
    // Vínculo de segurado especial ou de empregado rural: marrom claro nos meses do período, salvo se outra atividade tiver remuneração no mês.
    var seqRural = {};
    validos.forEach(function (v) { if (ehRural(v)) seqRural[v.seq] = true; });
    // Aviso sobre o tempo rural: o tempo contado aqui o inclui, mas cada benefício trata esse período de um jeito.
    (function () {
      var lim91 = ordemDe(1991, 10, 31), temSE = false, temEmpAntes = false, temEmpDepois = false;
      validos.forEach(function (v) {
        if (!seqRural[v.seq]) return;
        if (/especial/i.test(v.tipo || '')) temSE = true;
        else if (v.inicioOrd <= lim91) temEmpAntes = true;
        else temEmpDepois = true;
      });
      if (temSE || temEmpAntes) {
        nova('info', '', 'O tempo contado inclui tempo rural (' + [temSE ? 'segurado especial' : '', temEmpAntes ? 'empregado rural até 31/10/1991' : ''].filter(Boolean).join(' e ') + '). Conforme o benefício requerido, esse período pode ser desconsiderado, e há divergência sobre contá-lo como carência: na aposentadoria por tempo de contribuição, o segurado especial conta até 31/10/1991 sem indenização e, depois disso, só com indenização; na aposentadoria por idade urbana não conta como carência; na rural e na híbrida conta sem recolhimento. A conferência de cada benefício fica em "Verificar direito".');
      }
      if (temEmpDepois) nova('info', '', 'Empregado rural a partir de 01/11/1991 conta normalmente como tempo e carência, inclusive em benefício urbano.');
    })();
    // O período rural sem remuneração não é "falta" quando outra atividade tem remuneração no mês.
    var faltaNaoRural = {};
    itens.forEach(function (it) { if (!seqRural[it.seq]) (it.mesesFaltantes || []).forEach(function (kk) { faltaNaoRural[kk] = true; }); });
    Object.keys(mapa).forEach(function (ks) { if (mapa[ks] === 'parcial' && !faltaNaoRural[ks]) mapa[ks] = 'ok'; });
    validos.forEach(function (v) {
      if (!seqRural[v.seq]) return;
      for (var kr = mesDe(v.inicio.y, v.inicio.m); kr <= mesDe(v.fimContado.y, v.fimContado.m); kr++) {
        var est = mapa[kr], vsr = valores[kr];
        var soRural = !vsr || vsr.every(function (x) { return seqRural[x.seq]; });
        if ((est === undefined || est === 'falta' || est === 'pre94' || est === 'ok' || est === 'okci' || est === 'okfac' || est === 'parcial') && soRural) mapa[kr] = /especial/i.test(v.tipo || '') ? 'rural' : 'ruralemp';
      }
    });
    // Extrato sem remunerações (só o resumo "Relações Previdenciárias"): os meses dos vínculos contados aparecem com cor própria, pois não há valores para pintar.
    if (semLeitura) validos.forEach(function (v) {
      for (var ks = mesDe(v.inicio.y, v.inicio.m); ks <= mesDe(v.fimContado.y, v.fimContado.m); ks++) if (mapa[ks] === undefined) mapa[ks] = 'semrem';
    });
    // Meses em benefício por incapacidade temporária ou salário-maternidade: cor própria, com tom mais claro nos meses de entrada e de saída.
    var tipoBen = function (t) {
      if (/MATERNIDADE/i.test(t || '')) return 'bensm';
      if (/AUX[IÍ]LIO[ -]DOEN|INCAPACIDADE\s+TEMPOR/i.test(t || '')) return 'beninc';
      return null;
    };
    ['bensm', 'beninc'].forEach(function (tp) {
      bens.forEach(function (b) {
        if (b.indeferido || !b.inicio || tipoBen(b.texto) !== tp) return;
        var fimB = b.fim || dataDeOrd(hojeOrd);
        var a = mesDe(b.inicio.y, b.inicio.m), z = mesDe(fimB.y, fimB.m);
        for (var k = a; k <= z; k++) mapa[k] = tp + (k === a || k === z ? '-e' : '');
      });
    });
    // Período de seguro-desemprego/SINE sem remuneração nem recolhimento: mesmo cinza dos meses sem vínculo, em tom mais escuro.
    lido.eventos.forEach(function (e) {
      if (!e.inicio || !/SEGURO[- ]DESEMPREGO/i.test(e.nome || '')) return;
      var a = mesDe(e.inicio.y, e.inicio.m), z = e.fim ? mesDe(e.fim.y, e.fim.m) : a;
      for (var k = a; k <= z; k++) if (mapa[k] === undefined) mapa[k] = 'segdes';
    });
    // Meses que só tinham vínculo ou competência com pendência impeditiva.
    Object.keys(mesesPend).forEach(function (k) { var e = mapa[k]; if (e === undefined || e === 'falta' || e === 'pre94' || e === 'segdes') mapa[k] = 'pend'; });

    var mesesSem = faltantes.reduce(function (t, f) { return t + f.meses; }, 0);
    var mesesAnt = itens.reduce(function (t, v) { return t + v.anteriores94; }, 0);
    var rank = { erro: 0, atencao: 1, info: 2 };
    pend.sort(function (x, y) { return rank[x.sev] - rank[y.sev] || x.n - y.n; });
    var cont = { erro: 0, atencao: 0, info: 0 };
    pend.forEach(function (p) { cont[p.sev]++; });

    var res = {
      vinculos: itens,
      pendentesExcluidos: excluidos,
      nascimento: nascimento,
      incluiPendentes: !excluir,
      faltantes: faltantes,
      pendencias: pend,
      beneficios: bens,
      eventos: evs,
      mapa: mapa,
      valores: valores,
      abaixoMinimo: abaixo,
      carencia: carencia,
      mesesBenIncapacidade: exclBen,
      vinculosPorMes: vinculosPorMes,
      origemPend: origemPend,
      lacunas: lacunas,
      resumo: {
        totalVinculos: itens.length,
        validos: validos.length,
        competencias: Object.keys(ok).length,
        diasUnicos: diasUnicos,
        diasBenInc: diasBenInc,
        mesesSalMat: mesesSalMat,
        qtdSalMat: qtdSalMat,
        diasBrutos: diasBrutos,
        diasTotal: diasUnicos + diasBenInc + diasSalMat,
        diasSalMat: diasSalMat,
        duracao: formatarDuracao(diasUnicos + diasBenInc + diasSalMat),
        duracaoVinculos: formatarDuracao(diasUnicos),
        mesesSemRemuneracao: mesesSem,
        mesesAnteriores94: mesesAnt,
        erros: cont.erro,
        atencoes: cont.atencao,
        infos: cont.info,
        beneficios: bens.length,
        eventos: evs.length,
        abaixoMinimo: abaixo.length,
        lacunasLongas: longas,
        semRemuneracoes: semLeitura,
        vinculosExcluidos: excluidos.vinculos.filter(function (x) { return x.tipo === 'inteiro'; }).length,
        competenciasExcluidas: excluidos.competencias.length
      }
    };
    // Para a simulação poder considerar as pendências regularizadas, sem reler o extrato.
    if (excluir && (excluidos.vinculos.length || excluidos.competencias.length)) {
      res.semExclusao = analisar(texto, hoje, { incluirPendentes: true });
      // Quanto tempo as pendências deixaram de fora da contagem (diferença entre a conta com e sem a exclusão).
      var difDias = res.semExclusao.resumo.diasTotal - res.resumo.diasTotal;
      if (difDias > 0) res.resumo.foraPendencias = { dias: difDias, duracao: formatarDuracao(difDias), regularizado: res.semExclusao.resumo.duracao, diasRegularizado: res.semExclusao.resumo.diasTotal };
    }
    return res;
  }

  function fimDoItem(v) {
    if (v.emAberto) return v.valido ? 'sem data de fim (contado até ' + rotuloData(v.fimContado) + ')' : 'sem data de fim';
    return v.fim ? rotuloData(v.fim) : '-';
  }

  function resumoEmTexto(r) {
    var s = r.resumo, l = [];
    l.push('Análise do CNIS (pontos de atenção para conferência, não é parecer)');
    l.push('Vínculos: ' + s.totalVinculos + ' | Tempo contado: ' + s.duracao + ' (' + s.diasTotal + ' dias)');
    if (s.foraPendencias) l.push('Fora da contagem por pendências do Anexo V: ' + s.foraPendencias.duracao + ' (' + s.foraPendencias.dias + ' dias). Se forem regularizadas, o tempo contado passa a ' + s.foraPendencias.regularizado + ' (' + s.foraPendencias.diasRegularizado + ' dias)');
    if (s.mesesSalMat) l.push('Competências com remuneração: ' + s.competencias + ' + ' + s.mesesSalMat + ' mês(es) de salário-maternidade');
    if (s.diasSalMat) l.push('Inclui ' + (s.qtdSalMat > 1 ? s.qtdSalMat + ' benefícios de ' : '') + 'salário-maternidade fora dos vínculos: ' + formatarDuracao(s.diasSalMat) + ' (' + s.diasSalMat + ' dias)');
    if (s.diasBenInc) l.push('Inclui benefício por incapacidade intercalado com atividade: ' + formatarDuracao(s.diasBenInc) + ' (' + s.diasBenInc + ' dias). Só vínculos: ' + s.duracaoVinculos + ' (' + s.diasUnicos + ' dias)');
    l.push('Competências com remuneração: ' + s.competencias + ' | Meses sem remuneração: ' + s.mesesSemRemuneracao);
    if (r.vinculos.length) {
      l.push('', 'Vínculos em ordem de início:');
      r.vinculos.forEach(function (v) {
        l.push('- ' + v.rotulo + ': ' + (v.inicio ? rotuloData(v.inicio) : '?') + ' a ' + fimDoItem(v) +
          (v.valido ? ' | ' + v.dias + ' dias' : ' | não contado') + ' | ' + v.comRemuneracao + ' com remuneração | ' + v.faltantes + ' faltante(s)');
      });
    }
    if (r.faltantes.length) {
      l.push('', 'Salários faltantes:');
      r.faltantes.forEach(function (f) {
        var extra = [];
        if (f.emBeneficio) extra.push(f.emBeneficio + ' em período de benefício');
        if (f.comOutroVinculo) extra.push(f.comOutroVinculo + ' com remuneração em outro vínculo');
        l.push('- ' + f.rotulo + ': ' + f.meses + ' mês(es) - ' + f.faixas.map(textoFaixa).join(', ') + (extra.length ? ' (' + extra.join('; ') + ')' : ''));
      });
    }
    if (r.carencia) {
      l.push('', 'Carência: ' + r.carencia.validas + ' competência(s) com valor igual ou acima do mínimo; ' + r.carencia.todas + ' com qualquer remuneração' + (r.carencia.mesesSalMat ? ' (inclui ' + r.carencia.mesesSalMat + ' mês(es) de salário-maternidade)' : '') + '.');
      if (r.carencia.excluidasBeneficio) l.push('- ' + r.carencia.excluidasBeneficio + ' competência(s) com remuneração dentro de benefício por incapacidade pago por inteiro não foram contadas como carência (conta só o mês de início, se depois do dia 1, e o de saída, se antes do último dia).');
      r.carencia.linhas.forEach(function (c) { l.push('- ' + c.nome + ' (' + c.exigido + '): faltam ' + c.faltamValidas + ' (' + c.faltamTodas + ' contando todas)'); });
      if (r.vinculos.some(function (v) { return /especial/i.test(v.tipo || v.texto || v.nome || ''); })) l.push('- Observação: o tempo de segurado especial não entra nas contagens acima. Ele só soma como carência na aposentadoria por idade híbrida (art. 48, § 3º); nos demais benefícios conta apenas se o segurado especial for o último vínculo antes do fato gerador ou do requerimento.');
    }
    if (r.lacunas.length) {
      l.push('', 'Lacunas sem vínculo nem benefício:');
      r.lacunas.forEach(function (g) { l.push('- ' + rotuloData(g.ini) + ' a ' + rotuloData(g.fim) + ': ' + duracaoCurta(g.dias) + (g.atual ? ' (até hoje)' : '')); });
    }
    if (r.abaixoMinimo.length) l.push('', 'Competências abaixo do salário mínimo: ' + r.abaixoMinimo.length);
    if (r.pendencias.length) {
      l.push('', 'Pendências:');
      r.pendencias.forEach(function (p) { l.push('- [' + p.sev + '] ' + (p.ref ? p.ref + ': ' : '') + p.msg); });
    }
    return l.join('\n');
  }

  // ---------- Interface ----------

  function el(tag, cls, txt) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (txt !== undefined && txt !== null) n.textContent = txt;
    return n;
  }

  function sec(titulo, dica) {
    var s = el('section', 'bloco');
    s.appendChild(el('h2', null, titulo));
    if (dica) s.appendChild(el('p', 'dica', dica));
    return s;
  }

  var ROTULO_MAPA = { ok: 'com remuneração', okci: 'recolhimento de contribuinte individual', okfac: 'recolhimento de facultativo', rural: 'segurado especial (rural)', ruralemp: 'empregado rural', parcial: 'remuneração em um vínculo e faltando em outro', falta: 'sem remuneração', pre94: 'sem remuneração, anterior a 07/1994', abaixoemp: 'empregado: valor abaixo do salário mínimo (desde 11/2019)', abaixoci: 'contribuinte individual ou facultativo: valor abaixo do salário mínimo', beninc: 'em benefício por incapacidade temporária', 'beninc-e': 'benefício por incapacidade temporária: mês de entrada ou de saída', bensm: 'em salário-maternidade', 'bensm-e': 'salário-maternidade: mês de entrada ou de saída', segdes: 'seguro-desemprego/SINE, sem remuneração nem recolhimento', pend: 'pendência que impede o cômputo (Anexo V)', semrem: 'vínculo contado, sem remunerações no extrato (resumo)' };

  function desenharMapa(mapa, valores, vinculosPorMes, origemPend) {
    origemPend = origemPend || {};
    valores = valores || {};
    vinculosPorMes = vinculosPorMes || {};
    var ks = Object.keys(mapa).map(Number);
    if (!ks.length) return null;
    var ini = Math.floor(Math.min.apply(null, ks) / 12), fim = Math.floor(Math.max.apply(null, ks) / 12);
    var t = el('table', 'mapa mapa-valores');
    t.appendChild(el('caption', 'so-leitor', 'Mapa de competências por ano e mês'));
    var th = el('thead'), trh = el('tr');
    trh.appendChild(el('th', 'ano', ''));
    MESES.forEach(function (m) { trh.appendChild(el('th', null, m)); });
    th.appendChild(trh); t.appendChild(th);
    var tb = el('tbody');
    for (var y = ini; y <= fim; y++) {
      var tr = el('tr');
      tr.appendChild(el('th', 'ano', String(y)));
      for (var m = 0; m < 12; m++) {
        var k = y * 12 + m, est = mapa[k];
        var td = el('td', 'c-' + (est || 'vazio'));
        var vs = valores[k];
        td.title = pad(m + 1) + '/' + y + (est ? ': ' + (ROTULO_MAPA[est] || est) : '');
        if (vs && vs.length) {
          // Um valor por vínculo; o mesmo vínculo com várias remunerações na competência já vem somado.
          vs.forEach(function (x) { td.appendChild(el('span', 'valor', formatarValor(x.valor))); });
          td.title += ' - ' + vs.map(function (x) { return 'Seq. ' + x.seq + ' ' + x.nome + ': ' + formatarValor(x.valor); }).join('; ');
        } else if (est) {
          td.appendChild(el('span', 'so-leitor', ROTULO_MAPA[est]));
          var vm = vinculosPorMes[k];
          if (vm && vm.length) td.title += ' - ' + vm.map(function (x) { return 'Seq. ' + x.seq + ' ' + x.nome; }).join('; ') + (k < INICIO_PBC ? ' (valores anteriores a 07/1994 não são exibidos)' : '');
        }
        // Pendência do Anexo V: diz de qual vínculo ou recolhimento ela vem e o código.
        var op = est === 'pend' && origemPend[k];
        if (op && op.length) {
          var quem = op.map(function (x) { return 'Seq. ' + x.seq + ' ' + x.nome + (x.tipo ? ' (' + x.tipo + ')' : '') + ': ' + x.codigos.join(', '); }).join('; ');
          td.title = pad(m + 1) + '/' + y + ': ' + ROTULO_MAPA.pend + ' - ' + quem;
          var sl = td.querySelector('.so-leitor');
          if (sl) sl.textContent = ROTULO_MAPA.pend + ' - ' + quem;
        }
        tr.appendChild(td);
      }
      tb.appendChild(tr);
    }
    t.appendChild(tb);
    var box = el('div', 'mapa-box');
    box.appendChild(t);
    var leg = el('ul', 'legenda');
    var presentes = {}; Object.keys(mapa).forEach(function (k) { presentes[mapa[k]] = true; });
    [['ok', 'Com remuneração (empregado)'], ['okci', 'Recolhimento de contribuinte individual'], ['okfac', 'Recolhimento de facultativo'], ['rural', 'Segurado especial'], ['ruralemp', 'Empregado rural'], ['parcial', 'Falta em um dos vínculos'], ['falta', 'Sem remuneração'], ['pre94', 'Sem remuneração antes de 07/1994'], ['abaixoemp', 'Empregado abaixo do mínimo (desde 11/2019)'], ['abaixoci', 'Contribuinte individual ou facultativo abaixo do mínimo'], ['beninc', 'Benefício por incapacidade temporária'], ['beninc-e', 'Incapacidade: mês de entrada ou saída'], ['bensm', 'Salário-maternidade'], ['bensm-e', 'Salário-maternidade: mês de entrada ou saída'], ['segdes', 'Seguro-desemprego/SINE sem recolhimento'], ['pend', 'Pendência que impede o cômputo (Anexo V)'], ['semrem', 'Vínculo contado, extrato sem remunerações']].forEach(function (x) {
      if ((/^ben/.test(x[0]) || x[0] === 'segdes' || x[0] === 'okci' || x[0] === 'okfac' || x[0] === 'rural') && !presentes[x[0]]) return;
      var li = el('li'); li.appendChild(el('i', 'c-' + x[0])); li.appendChild(document.createTextNode(x[1])); leg.appendChild(li);
    });
    box.appendChild(leg);
    return box;
  }

  function tabela(cab, linhas) {
    var t = el('table', 'tabela'), th = el('thead'), tr = el('tr');
    cab.forEach(function (c) { tr.appendChild(el('th', null, c)); });
    th.appendChild(tr); t.appendChild(th);
    var tb = el('tbody');
    linhas.forEach(function (cols) {
      var r = el('tr');
      cols.forEach(function (c) { r.appendChild(el('td', null, c)); });
      tb.appendChild(r);
    });
    t.appendChild(tb);
    var w = el('div', 'tabela-box'); w.appendChild(t);
    return w;
  }

  var ROTULO_SEV = { erro: 'Erro', atencao: 'Atenção', info: 'Nota' };

  // Relatório em PDF: usa a impressão do navegador ("Salvar como PDF"), só com as seções do modo escolhido. Nada sai do navegador.
  function gerarRelatorio(modo) {
    var cls = 'rel-' + modo, corpo = document.body;
    var det = document.querySelector('#cnis-direito details');
    var estavaAberto = det ? det.open : false;
    if (modo === 'direito' && det) det.open = true;
    corpo.classList.add(cls);
    var limpar = function () {
      corpo.classList.remove(cls);
      if (det) det.open = estavaAberto;
      window.removeEventListener('afterprint', limpar);
    };
    window.addEventListener('afterprint', limpar);
    window.print();
  }

  function renderizar(saida, r) {
    saida.textContent = '';
    var s = r.resumo;

    var cab = el('div', 'so-impressao cab-relatorio');
    var hoje = new Date();
    cab.appendChild(el('h1', null, 'Análise do CNIS'));
    cab.appendChild(el('p', null, 'Gerado em ' + String(hoje.getDate()).padStart(2, '0') + '/' + String(hoje.getMonth() + 1).padStart(2, '0') + '/' + hoje.getFullYear() + '. Pontos de atenção para conferência, não é parecer jurídico. O extrato foi processado no navegador e não foi enviado a nenhum servidor.'));
    saida.appendChild(cab);

    var figs = el('dl', 'figuras');
    [
      [s.duracao, 'Tempo contado (' + s.diasTotal + ' dias)' + ((s.diasBenInc || s.diasSalMat) ? '. Inclui ' + [s.diasBenInc ? formatarDuracao(s.diasBenInc) + ' de benefício por incapacidade intercalado' : '', s.diasSalMat ? formatarDuracao(s.diasSalMat) + ' de salário-maternidade' : ''].filter(Boolean).join(' e ') + '; só vínculos: ' + s.duracaoVinculos : '')],
      [s.semRemuneracoes ? '-' : String(s.competencias) + (s.mesesSalMat ? ' + ' + s.mesesSalMat : ''), 'Competências com remuneração' + (s.mesesSalMat ? ' + meses de salário-maternidade' + (s.qtdSalMat > 1 ? ' (' + s.qtdSalMat + ' benefícios)' : '') : '')],
      [s.semRemuneracoes ? '-' : String(s.mesesSemRemuneracao), 'Meses sem remuneração nos vínculos'],
      [String(s.erros + s.atencoes), 'Pontos de atenção']
    ].forEach(function (f) {
      var d = el('div', 'figura');
      d.appendChild(el('dt', 'fig-rotulo', f[1]));
      d.appendChild(el('dd', 'fig-valor', f[0]));
      figs.appendChild(d);
    });
    saida.appendChild(figs);
    if (s.foraPendencias) {
      var fp = el('p', 'nota-pendencias');
      fp.appendChild(el('strong', null, 'Fora da contagem por pendências do Anexo V: ' + s.foraPendencias.duracao + ' (' + s.foraPendencias.dias + ' dias). '));
      fp.appendChild(document.createTextNode('Se forem regularizadas, o tempo contado passa a ' + s.foraPendencias.regularizado + ' (' + s.foraPendencias.diasRegularizado + ' dias). A diferença já desconta períodos que se sobrepõem a outros vínculos.'));
      saida.appendChild(fp);
    }

    var acoes = el('div', 'acoes sem-impressao');
    var bCopiar = el('button', 'btn btn-leve', 'Copiar resumo');
    bCopiar.type = 'button';
    bCopiar.addEventListener('click', function () {
      var t = resumoEmTexto(r);
      var fim = function () { bCopiar.textContent = 'Resumo copiado'; };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(fim, function () { bCopiar.textContent = 'Não foi possível copiar'; });
      else bCopiar.textContent = 'Não foi possível copiar';
    });
    var bImp = el('button', 'btn btn-leve', 'Imprimir');
    bImp.type = 'button';
    bImp.addEventListener('click', function () { window.print(); });
    var bRel = el('button', 'btn btn-leve', 'Gerar relatório (PDF)');
    bRel.type = 'button';
    bRel.title = 'Análise e pendências, sem o mapa de competências. Na janela de impressão, escolha "Salvar como PDF".';
    bRel.addEventListener('click', function () { gerarRelatorio('analise'); });
    acoes.appendChild(bCopiar); acoes.appendChild(bRel); acoes.appendChild(bImp);
    saida.appendChild(acoes);

    var mapa = desenharMapa(r.mapa, r.valores, r.vinculosPorMes, r.origemPend);
    if (mapa) {
      var sm = sec('Mapa de competências', 'Cada quadrado é um mês e mostra o valor lançado. Com mais de um vínculo na competência, aparece um valor por vínculo (passe o mouse para ver quais); no mesmo vínculo, os lançamentos são somados. Em recolhimentos, é o salário de contribuição.');
      sm.classList.add('sec-mapa');
      sm.appendChild(mapa);
      saida.appendChild(sm);
    }
    if (root.DIREITO) root.DIREITO.montar(saida, r);

    var sv = sec('Vínculos', 'Em ordem pela data de início do vínculo. "Seq." é o número do vínculo no extrato.');
    if (r.vinculos.length) {
      sv.appendChild(tabela(['Seq.', 'Empregador / origem', 'Início', 'Fim', 'Dias contados', 'Com remuneração', 'Faltantes'],
        r.vinculos.map(function (v) {
          return [
            String(v.seq),
            v.nome,
            v.inicio ? rotuloData(v.inicio) : '-',
            fimDoItem(v),
            v.valido ? String(v.dias) : 'não contado',
            s.semRemuneracoes ? '-' : String(v.comRemuneracao),
            s.semRemuneracoes ? '-' : String(v.faltantes)
          ];
        })));
    } else {
      sv.appendChild(el('p', 'vazio-msg', 'Nenhum vínculo reconhecido. Confira se o PDF tem texto selecionável ou cole o texto do extrato.'));
    }
    saida.appendChild(sv);

    var sf = sec('Salários faltantes', 'Meses dentro do vínculo sem remuneração lançada ou com valor zerado, a partir de 07/1994. O décimo terceiro não entra nesta conta.');
    if (s.semRemuneracoes) {
      sf.appendChild(el('p', 'vazio-msg', 'Não avaliado: o documento não traz remunerações nem recolhimentos. Use o Extrato Previdenciário completo.'));
    } else if (r.faltantes.length) {
      var ul = el('ul', 'lista-linhas');
      r.faltantes.forEach(function (f) {
        var li = el('li');
        li.appendChild(el('strong', null, f.rotulo + ': ' + f.meses + (f.meses === 1 ? ' mês' : ' meses')));
        li.appendChild(el('span', 'faixas', f.faixas.map(textoFaixa).join(', ')));
        if (f.zeradas) li.appendChild(el('span', 'faixas', 'Inclui ' + f.zeradas + ' competência(s) com valor zerado.'));
        if (f.emBeneficio) li.appendChild(el('span', 'faixas', f.emBeneficio + ' mês(es) dentro de período de benefício por incapacidade (veja a tabela de benefícios).'));
        if (f.comOutroVinculo) li.appendChild(el('span', 'faixas', f.comOutroVinculo + ' mês(es) com remuneração em outro vínculo.'));
        ul.appendChild(li);
      });
      sf.appendChild(ul);
    } else {
      sf.appendChild(el('p', 'vazio-msg', 'Nenhum mês sem remuneração encontrado.'));
    }
    if (s.mesesAnteriores94) {
      sf.appendChild(el('p', 'dica', s.mesesAnteriores94 + ' mês(es) anteriores a 07/1994 sem remuneração não entram na conta, porque o CNIS costuma não trazer salários desse período.'));
    }
    saida.appendChild(sf);

    var sa = sec('Abaixo do salário mínimo', 'Competências cujo valor total (somando os vínculos do mês) ficou abaixo do mínimo vigente. Para empregado, só a partir de 11/2019 (EC 103/2019); antes disso o valor conta normalmente. Contribuinte individual e facultativo, em qualquer época. Tabela de mínimos embutida; confira antes de usar em peça.');
    if (s.semRemuneracoes) {
      sa.appendChild(el('p', 'vazio-msg', 'Não avaliado: o documento não traz remunerações nem recolhimentos.'));
    } else if (r.abaixoMinimo.length) {
      sa.appendChild(tabela(['Competência', 'Valor total', 'Mínimo da época', 'Origem', 'Observação'], r.abaixoMinimo.slice(0, 80).map(function (a) {
        return [rotuloMes(a.mes), formatarValor(a.total), formatarValor(a.minimo), 'Seq. ' + a.seqs.join(', '),
          a.ci ? 'Contribuinte individual ou facultativo' : a.proporcional ? 'Início ou fim de vínculo: pode ser proporcional' : a.posEC103 ? 'Pode ser complementada ou agrupada (EC 103/2019)' : 'Antes da EC 103/2019'];
      })));
      if (r.abaixoMinimo.length > 80) sa.appendChild(el('p', 'dica', 'Mostrando 80 de ' + r.abaixoMinimo.length + ' competências.'));
    } else {
      sa.appendChild(el('p', 'vazio-msg', 'Nenhuma competência abaixo do salário mínimo.'));
    }
    saida.appendChild(sa);

    var sl = sec('Lacunas entre vínculos', 'Períodos de 7 dias ou mais sem vínculo, benefício nem evento, do primeiro registro até hoje. Benefícios sem data de início ficam fora.');
    if (r.lacunas.length) {
      sl.appendChild(tabela(['Período', 'Duração', 'Entre', 'Observação'], r.lacunas.map(function (g) {
        return [rotuloData(g.ini) + ' a ' + rotuloData(g.fim), duracaoCurta(g.dias),
          g.atual ? 'Seq. ' + g.antes + ' e hoje' : 'Seq. ' + g.antes + ' e Seq. ' + g.depois,
          (g.dias > 365 ? 'Mais de 12 meses: verifique a qualidade de segurado. ' : '') + (g.atual ? 'Até hoje.' : '')];
      })));
    } else {
      sl.appendChild(el('p', 'vazio-msg', 'Nenhuma lacuna encontrada.'));
    }
    saida.appendChild(sl);

    var sc = sec('Carência', 'Contagem de competências, não de tempo. Confira cada caso: não considera períodos anteriores a 07/1994, benefícios intercalados nem a regra de 1/3 após perda da qualidade de segurado (art. 27-A da Lei 8.213/91).');
    if (r.carencia) {
      sc.appendChild(tabela(['Benefício', 'Exigido', 'Faltam (valor ≥ mínimo)', 'Faltam (qualquer remuneração)'], r.carencia.linhas.map(function (c) {
        return [c.nome, String(c.exigido), String(c.faltamValidas), String(c.faltamTodas)];
      })));
      sc.appendChild(el('p', 'dica', r.carencia.validas + ' competência(s) com valor igual ou acima do mínimo e ' + r.carencia.todas + ' com qualquer remuneração.' +
        (r.carencia.mesesSalMat ? ' Os dois números incluem ' + r.carencia.mesesSalMat + ' mês(es) de salário-maternidade.' : '') +
        (r.carencia.mesesAntes94 ? ' Há ' + r.carencia.mesesAntes94 + ' mês(es) de vínculo antes de 07/1994 sem remuneração no CNIS, que podem contar se comprovados.' : '')));
    } else {
      sc.appendChild(el('p', 'vazio-msg', 'Não avaliada: o documento não traz remunerações nem recolhimentos.'));
    }
    saida.appendChild(sc);

    var sp = sec('Pendências');
    if (r.pendencias.length) {
      var lp = el('ul', 'lista-pend');
      r.pendencias.forEach(function (p) {
        var li = el('li', 'pend pend-' + p.sev);
        li.appendChild(el('span', 'selo', ROTULO_SEV[p.sev]));
        var corpo = el('span', 'pend-texto');
        if (p.ref) corpo.appendChild(el('strong', null, p.ref + ': '));
        corpo.appendChild(document.createTextNode(p.msg));
        li.appendChild(corpo);
        lp.appendChild(li);
      });
      sp.appendChild(lp);
    } else {
      sp.appendChild(el('p', 'vazio-msg', 'Nenhuma pendência encontrada.'));
    }
    saida.appendChild(sp);

    var outros = r.beneficios.concat(r.eventos).sort(function (a, b) {
      var x = a.inicio ? a.inicio.ord : Infinity, y = b.inicio ? b.inicio.ord : Infinity;
      return x - y || a.seq - b.seq;
    });
    if (outros.length) {
      var sb = sec('Benefícios e eventos', 'Listados em ordem de início. Ficam fora da contagem de tempo desta análise.');
      sb.appendChild(tabela(['Seq.', 'Tipo', 'Descrição', 'Início', 'Fim', 'Observação'], outros.map(function (b) {
        return [
          String(b.seq),
          b.tipoRegistro === 'beneficio' ? 'Benefício' : 'Evento',
          (b.nb ? 'NB ' + b.nb + (b.texto ? ' - ' : '') : '') + b.texto,
          b.inicio ? rotuloData(b.inicio) : '-',
          b.fim ? rotuloData(b.fim) : '-',
          b.nota
        ];
      })));
      saida.appendChild(sb);
    }

    saida.appendChild(el('p', 'aviso', 'Estes resultados apontam pontos para conferência com o documento original. Não são parecer jurídico nem previdenciário. Tempo calculado com 365 dias por ano e 30 por mês.'));
  }

  // Junta os itens de cada página por linha (tolerando pequenas diferenças de altura) e
  // ordena cada linha da esquerda para a direita. O CNIS tem 3 colunas de remuneração por linha.
  var TOLERANCIA_Y = 3;
  function textoDaPagina(conteudo) {
    var itens = conteudo.items.filter(function (it) { return it.str && it.str.trim(); }).map(function (it) {
      // Páginas giradas (extrato impresso em paisagem): o texto vem rotacionado, então converte para as coordenadas visuais (x para a direita, y para cima).
      var t = it.transform, a = t[0], b = t[1], c = t[2], e = t[4], f = t[5], x = e, y = f;
      if (Math.abs(b) > Math.abs(a)) { if (b > 0) { x = f; y = -e; } else { x = -f; y = e; } }
      else if (a < 0) { x = -e; y = -f; }
      return { x: x, y: y, w: it.width || 0, s: it.str };
    });
    itens.sort(function (a, b) { return b.y - a.y || a.x - b.x; });
    var linhas = [], cur = null;
    itens.forEach(function (it) {
      if (!cur || Math.abs(cur.y - it.y) > TOLERANCIA_Y) { cur = { y: it.y, itens: [] }; linhas.push(cur); }
      cur.itens.push(it);
    });
    var cabecalho = new RegExp('^\\d{1,3}\\s+' + NIT);
    linhas.forEach(function (l) {
      l.itens.sort(function (a, b) { return a.x - b.x; });
      l.texto = juntar(l.itens);
    });
    // Indicador sozinho, centralizado na célula entre duas linhas (resumo "Relações Previdenciárias"): vai para a linha do vínculo mais próxima.
    linhas.forEach(function (l) {
      if (!RE_SO_IND.test(l.texto)) return;
      var melhor = null;
      linhas.forEach(function (o) {
        if (o !== l && !o.removida && cabecalho.test(o.texto) && Math.abs(o.y - l.y) <= 6 && (!melhor || Math.abs(o.y - l.y) < Math.abs(melhor.y - l.y))) melhor = o;
      });
      if (melhor) { melhor.texto += ' ' + l.texto; l.removida = true; }
    });
    return linhas.filter(function (l) { return !l.removida; }).map(function (l) { return l.texto; }).join('\n');
  }

  function juntar(itens) {
    var out = '', prev = null;
    itens.forEach(function (it) {
      if (prev) out += (prev.w > 0 && it.x - (prev.x + prev.w) <= 1) ? '' : ' ';
      out += it.s.trim();
      prev = it;
    });
    return out;
  }
  // Alertas em vermelho para dado essencial que falta. `campos` são ids de campos a destacar.
  function marcarCampos(campos) {
    var primeiro = null;
    (campos || []).forEach(function (id) {
      var c = id && document.getElementById(id);
      if (!c) return;
      c.classList.add('campo-erro'); c.setAttribute('aria-invalid', 'true');
      if (!primeiro) primeiro = c;
      var limpa = function () { c.classList.remove('campo-erro'); c.removeAttribute('aria-invalid'); };
      c.addEventListener('input', limpa, { once: true }); c.addEventListener('change', limpa, { once: true });
    });
    if (primeiro && primeiro.focus) { try { primeiro.focus({ preventScroll: true }); } catch (e) { primeiro.focus(); } }
  }
  function alerta(texto, campos) {
    var p = el('p', 'alerta-erro', texto); p.setAttribute('role', 'alert');
    marcarCampos(campos);
    return p;
  }
  function erroEm(msgEl, texto, campos) {
    msgEl.textContent = texto; msgEl.classList.add('alerta-erro'); msgEl.setAttribute('role', 'alert');
    marcarCampos(campos);
  }
  function limpaErro(msgEl) { msgEl.classList.remove('alerta-erro'); msgEl.removeAttribute('role'); msgEl.textContent = ''; }

  // ---------- Lançamento manual ----------
  // Monta um extrato sintético a partir de períodos digitados (sem PDF). Toda remuneração ou contribuição é o salário mínimo
  // da competência. Cada período: { tipo, ini: {y,m,d}, fim: {y,m,d}|null, campoIni, campoFim } (fim vazio = em aberto até hoje).
  var TIPOS_MANUAIS = [
    ['Empregado', 'Empregado'], ['Empregado Doméstico', 'Empregado doméstico'], ['Contribuinte Individual', 'Contribuinte individual'],
    ['Facultativo', 'Facultativo'], ['Segurado Especial', 'Segurado especial (rural)']
  ];
  function gerarTextoManual(periodos, hojeD) {
    var pad = function (n, t) { return String(n).padStart(t || 2, '0'); };
    var dataOk = function (d) { return d && d.y >= 1950 && d.m >= 1 && d.m <= 12 && d.d >= 1 && d.d <= new Date(d.y, d.m, 0).getDate(); };
    var fmt = function (d) { return pad(d.d) + '/' + pad(d.m) + '/' + d.y; };
    var comp = function (k) { return pad(k % 12 + 1) + '/' + Math.floor(k / 12); };
    var hojeOrd = ordemDe(hojeD.y, hojeD.m, hojeD.d), hojeMes = mesDe(hojeD.y, hojeD.m);
    function erro(msg, campos) { var e = new Error(msg); e.campos = campos || []; return e; }
    if (!periodos || !periodos.length) throw erro('Falta lançar ao menos um período: escolha o tipo de vínculo e informe o início.', []);
    var linhas = ['CNIS - Cadastro Nacional de Informações Sociais', 'Extrato Previdenciário - Lançamento manual (simulação)', 'Identificação do Filiado',
      'Nit: 000.00000.00-0 CPF: 000.000.000-00 Nome: LANÇAMENTO MANUAL', 'Relações Previdenciárias'];
    var cabV = 'Seq. NIT Código Emp. Origem do Vínculo Trabalhador Tipo Filiado Dt. Início Dt. Fim';
    var dinheiro = function (n) { return n.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.'); };
    periodos.forEach(function (p, i) {
      var n = i + 1, rot = 'Período ' + n + ': ';
      if (!p.tipo) throw erro(rot + 'escolha o tipo de vínculo.', [p.campoTipo]);
      if (!p.ini) throw erro(rot + 'informe a data de início.', [p.campoIni]);
      if (!dataOk(p.ini)) throw erro(rot + 'a data de início é inválida.', [p.campoIni]);
      p.ini.ord = ordemDe(p.ini.y, p.ini.m, p.ini.d);
      if (p.ini.ord > hojeOrd) throw erro(rot + 'o início não pode ser no futuro.', [p.campoIni]);
      if (p.fim) {
        if (!dataOk(p.fim)) throw erro(rot + 'a data de fim é inválida.', [p.campoFim]);
        p.fim.ord = ordemDe(p.fim.y, p.fim.m, p.fim.d);
        if (p.fim.ord < p.ini.ord) throw erro(rot + 'o fim é anterior ao início.', [p.campoFim]);
        if (p.fim.ord > hojeOrd) throw erro(rot + 'o fim não pode ser no futuro. Deixe em branco se o vínculo continua.', [p.campoFim]);
      }
    });
    periodos.forEach(function (p, i) {
      var nome = 'LANÇAMENTO MANUAL ' + (i + 1);
      var ks = [], kIni = Math.max(mesDe(p.ini.y, p.ini.m), mesDe(1994, 7));
      var kFim = p.fim ? mesDe(p.fim.y, p.fim.m) : hojeMes - 1;
      for (var k = kIni; k <= kFim; k++) ks.push(k);
      var fimTxt = p.fim ? ' ' + fmt(p.fim) : '';
      linhas.push(cabV);
      if (p.tipo === 'Segurado Especial') {
        linhas.push((i + 1) + ' 000.00000.00-0 ' + nome + ' Segurado Especial ' + fmt(p.ini) + fimTxt);
        linhas.push('Indicadores:');
      } else if (p.tipo === 'Contribuinte Individual' || p.tipo === 'Facultativo') {
        linhas.push((i + 1) + ' 000.00000.00-0 RECOLHIMENTO ' + p.tipo + ' ' + fmt(p.ini) + fimTxt);
        linhas.push('Indicadores:');
        linhas.push('Contribuições');
        linhas.push('Compet. Data Pgto. Contribuição Salário Contrib. Indicadores Compet. Data Pgto. Contribuição Salário Contrib. Indicadores');
        var cel = [];
        ks.forEach(function (k) {
          var sal = minimoDe(k) || 0, kp = k + 1;
          cel.push(comp(k) + ' 15/' + comp(kp) + ' ' + dinheiro(Math.round(sal * 20) / 100) + ' ' + dinheiro(sal));
        });
        for (var j = 0; j < cel.length; j += 2) linhas.push(cel.slice(j, j + 2).join(' '));
      } else {
        linhas.push((i + 1) + ' 000.00000.00-0 00.000.000/0001-00 ' + nome + ' ' + p.tipo + ' ' + fmt(p.ini) + fimTxt);
        linhas.push('Indicadores:');
        linhas.push('Remunerações');
        linhas.push('Competência Remuneração Indicadores Competência Remuneração Indicadores Competência Remuneração');
        var c3 = [];
        ks.forEach(function (k) { c3.push(comp(k) + ' ' + dinheiro(minimoDe(k) || 0)); });
        for (var j3 = 0; j3 < c3.length; j3 += 3) linhas.push(c3.slice(j3, j3 + 3).join(' '));
      }
    });
    return linhas.join('\n');
  }

  function lerPdf(arquivo) {
    if (!root.pdfjsLib) return Promise.reject(new Error('O leitor de PDF não carregou. Recarregue a página ou cole o texto do extrato.'));
    root.pdfjsLib.GlobalWorkerOptions.workerSrc = root.PDF_WORKER_URL || (BASE + 'vendor/pdf.worker.min.js');
    return arquivo.arrayBuffer()
      .then(function (buf) { return root.pdfjsLib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, disableFontFace: true }).promise; })
      .then(function (pdf) {
        var jobs = [];
        for (var i = 1; i <= pdf.numPages; i++) {
          jobs.push(pdf.getPage(i).then(function (p) { return p.getTextContent(); }).then(textoDaPagina));
        }
        return Promise.all(jobs);
      })
      .then(function (paginas) { return paginas.join('\n'); });
  }

  function iniciar() {
    var form = document.getElementById('cnis-form');
    if (!form) return;
    var arquivo = document.getElementById('cnis-arquivo');
    var texto = document.getElementById('cnis-texto');
    var saida = document.getElementById('cnis-resultado');
    var msg = document.getElementById('cnis-msg');
    var bExemplo = document.getElementById('cnis-exemplo');
    var bLimpar = document.getElementById('cnis-limpar');

    function hoje() { var a = new Date(); return { y: a.getFullYear(), m: a.getMonth() + 1, d: a.getDate() }; }

    var limpar = function () {
      texto.value = ''; arquivo.value = ''; saida.textContent = ''; limpaErro(msg);
    };

    // Roda a análise sobre o texto de origem (PDF, texto colado ou lançamento manual) e mostra o resultado.
    function executar(origem, msgEl, aoConcluir, manual) {
      saida.textContent = '';
      limpaErro(msgEl);
      msgEl.textContent = manual ? 'Analisando os lançamentos...' : 'Lendo o extrato...';
      origem.then(function (conteudo) {
        if (!conteudo || !conteudo.trim()) { var vazio = new Error(origemVazia); vazio.campos = campoVazio; throw vazio; }
        var analise = analisar(conteudo, hoje());
        if (manual) {
          analise.pendencias.push({ sev: 'atencao', ref: '', n: -1, msg: 'Simulação por lançamento manual: todas as competências foram consideradas com o salário mínimo da época e não há extrato do INSS. O resultado só vale como estimativa. Confira com o CNIS real antes de qualquer conclusão.' });
          analise.resumo.atencoes++;
          var ordemSev = { erro: 0, atencao: 1, info: 2 };
          analise.pendencias.sort(function (x, y) { return ordemSev[x.sev] - ordemSev[y.sev] || x.n - y.n; });
        }
        renderizar(saida, analise);
        msgEl.textContent = '';
        if (aoConcluir) aoConcluir();
        var reduz = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        saida.scrollIntoView({ behavior: reduz ? 'auto' : 'smooth', block: 'start' });
      }).catch(function (err) {
        erroEm(msgEl, (err && err.message) || 'Não foi possível ler o arquivo.', err && err.campos);
      });
    }
    var origemVazia = '', campoVazio = [];

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var pdf = arquivo.files && arquivo.files[0];
      origemVazia = pdf ? 'Não encontrei texto no PDF. Se ele for uma imagem escaneada, copie o texto do extrato e cole no campo.' : 'Falta o extrato: escolha o PDF do CNIS ou cole o texto do extrato no campo. Sem o PDF, use "Lançar tempo manualmente".';
      campoVazio = pdf ? ['cnis-arquivo'] : ['cnis-texto'];
      executar(pdf ? lerPdf(pdf) : Promise.resolve(texto.value), msg, function () { texto.value = ''; arquivo.value = ''; }, false);
    });

    // ----- Lançamento manual -----
    var bManual = document.getElementById('cnis-manual');
    var painelMan = document.getElementById('man-painel');
    if (bManual && painelMan) {
      var lista = document.getElementById('man-lista');
      var msgMan = document.getElementById('man-msg');
      var contador = 0;
      var parteData = function (v) {
        var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || '');
        return m ? { y: +m[1], m: +m[2], d: +m[3] } : null;
      };
      var campoDe = function (rotulo, controle) {
        var l = el('label', 'campo', rotulo); l.appendChild(controle); return l;
      };
      var novaLinha = function () {
        var n = ++contador, linha = el('div', 'man-linha');
        var sel = el('select'); sel.id = 'man-tipo-' + n;
        var ph = el('option', null, 'Escolha o tipo'); ph.value = ''; sel.appendChild(ph);
        TIPOS_MANUAIS.forEach(function (t) { var o = el('option', null, t[1]); o.value = t[0]; sel.appendChild(o); });
        var ini = el('input'); ini.type = 'date'; ini.id = 'man-ini-' + n; ini.min = '1950-01-01';
        var fim = el('input'); fim.type = 'date'; fim.id = 'man-fim-' + n;
        var rem = el('button', 'btn btn-leve', 'Remover'); rem.type = 'button';
        rem.setAttribute('aria-label', 'Remover este período');
        rem.addEventListener('click', function () { linha.remove(); if (!lista.children.length) lista.appendChild(novaLinha()); });
        linha.appendChild(campoDe('Tipo de vínculo', sel));
        linha.appendChild(campoDe('Início', ini));
        linha.appendChild(campoDe('Fim (opcional)', fim));
        linha.appendChild(rem);
        return linha;
      };
      var reiniciar = function () { lista.textContent = ''; contador = 0; lista.appendChild(novaLinha()); limpaErro(msgMan); };
      reiniciar();
      bManual.addEventListener('click', function () {
        var abrir = painelMan.hidden;
        painelMan.hidden = !abrir;
        bManual.setAttribute('aria-expanded', abrir ? 'true' : 'false');
        if (abrir) { var s1 = lista.querySelector('select'); if (s1) s1.focus(); }
      });
      document.getElementById('man-add').addEventListener('click', function () {
        var l = novaLinha(); lista.appendChild(l); l.querySelector('select').focus();
      });
      document.getElementById('man-analisar').addEventListener('click', function () {
        var periodos = [];
        Array.prototype.forEach.call(lista.children, function (linha) {
          var sel = linha.querySelector('select'), ini = linha.querySelectorAll('input')[0], fim = linha.querySelectorAll('input')[1];
          if (!sel.value && !ini.value && !fim.value) return;
          periodos.push({ tipo: sel.value, ini: parteData(ini.value), fim: parteData(fim.value), campoTipo: sel.id, campoIni: ini.id, campoFim: fim.id });
        });
        origemVazia = ''; campoVazio = [];
        var texto2;
        try { texto2 = gerarTextoManual(periodos, hoje()); } catch (e) { saida.textContent = ''; erroEm(msgMan, e.message, e.campos); return; }
        executar(Promise.resolve(texto2), msgMan, null, true);
      });
      var limparBase = limpar;
      limpar = function () { limparBase(); reiniciar(); };
    }

    bExemplo.addEventListener('click', function () {
      limpaErro(msg); arquivo.value = ''; var ex = gerarExemplo(); texto.value = ex.texto; msg.textContent = 'Exemplo fictício carregado (' + ex.descricao + '). Clique em Analisar. Clique em Carregar exemplo de novo para gerar outro caso.';
    });
    bLimpar.addEventListener('click', function () { limpar(); });
  }

  var api = {
    analisar: analisar, interpretar: interpretar, dataDe: dataDe, valorDe: valorDe,
    alerta: alerta, erroEm: erroEm, limpaErro: limpaErro, gerarRelatorio: gerarRelatorio, formatarDuracao: formatarDuracao, formatarValor: formatarValor, minimoDe: minimoDe, duracaoCurta: duracaoCurta, agrupar: agrupar, rotuloMes: rotuloMes, mesDe: mesDe,
    lerPdf: lerPdf, gerarTextoManual: gerarTextoManual, TIPOS_MANUAIS: TIPOS_MANUAIS, resumoEmTexto: resumoEmTexto, textoDaPagina: textoDaPagina, EXEMPLO: EXEMPLO, gerarExemplo: gerarExemplo,
    el: el, sec: sec, tabela: tabela, ordemDe: ordemDe, dataDeOrd: dataDeOrd, rotuloData: rotuloData, ultimoDiaDoMes: ultimoDiaDoMes, ehRural: ehRural, INICIO_PBC: INICIO_PBC, INDICADORES: INDICADORES
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.CNIS = api;

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar); else iniciar();
  }
})(typeof window !== 'undefined' ? window : globalThis);
