/**
 * Lista de permissão dos atributos autorizados pela SENATRAN.
 *
 * Fonte: Nota Técnica nº 554/2026, itens 4.1.3 a 4.1.5 (grupo "Relatório
 * Veicular Completo", 52 atributos após as três exclusões). O que não for
 * copiado AQUI é descartado antes de gravar: proprietário, possuidor,
 * arrendatário, faturado, importador, CRV, comprador e vendedor da comunicação
 * de venda, dados do boletim de ocorrência e do informante, processos RENAJUD.
 *
 * Ampliar esta lista exige novo pedido no Credencia — não é decisão de código.
 *
 * Observação: a Nota Técnica cita "Indicador de Circulação", sem campo
 * correspondente identificado na especificação da API; confirmar na homologação.
 *
 * As chaves de saída seguem as que a tela do relatório já lê.
 */

type Obj = Record<string, unknown>;

const obj = (v: unknown): Obj => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {});
const lista = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj) : []);

/** Remove vazios para a tela não exibir linhas em branco. */
function compactar<T extends Obj>(o: T): Obj {
  return Object.fromEntries(
    Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== "")
  );
}

export interface IndicadoresSenatran {
  rouboFurto: boolean;
  alarme: boolean;
  leilao: boolean;
  restricaoRenajud: boolean;
  restricaoReceitaFederal: boolean;
  recall: boolean;
  comunicacaoVenda: boolean;
  pendenciaEmissao: boolean;
  siniav: boolean;
}

export interface RelatorioSenatran {
  fonte: "senatran";
  veiculo: Obj;
  indicadores: IndicadoresSenatran;
  restricoes: string[];
  licenciamento?: Obj;
  comunicacao_venda?: Obj;
  recall?: { campanhas: Obj[] };
  roubo_furto?: { ocorrencias: Obj[] };
}

export function mapearVeiculo(dto: Obj): RelatorioSenatran {
  const restr = obj(dto.restricoes);
  const sim = (v: unknown) => v === true || v === "true" || v === 1 || v === "1";

  const veiculo = compactar({
    placa: dto.placa,
    renavam: dto.renavam,
    chassi: dto.chassi, // mascarado na exibição
    numMotor: dto.numeroMotor, // mascarado na exibição
    situacao: dto.situacao,
    uf: dto.ufJurisdicao,
    marcaModelo: dto.descricaoMarcaModelo,
    corVeiculo: dto.descricaoCor,
    anoFabricacao: dto.anoFabricacao,
    anoModelo: dto.anoModelo,
    combustivel: dto.descricaoCombustivel,
    especie: dto.descricaoEspecie,
    tipoCarroceria: dto.descricaoTipoCarroceria,
    cilindradas: dto.cilindrada,
    potencia: dto.potencia,
    eixos: dto.quantidadeDeEixos,
    capacidadePassageiro: dto.lotacao,
    pbt: dto.pesoBruto,
    capacidadeCarga: dto.capacidadeMaximaDeCarga,
    capMaxTracao: dto.capacidadeMaximaDeTracao,
    procedencia: dto.procedencia,
  });

  const indicadores: IndicadoresSenatran = {
    rouboFurto: sim(restr.indicadorRouboFurto),
    alarme: sim(restr.indicadorAlarme),
    leilao: sim(restr.indicadorLeilao),
    restricaoRenajud: sim(restr.indicadorRestricaoRenajud),
    restricaoReceitaFederal: sim(restr.indicadorRestricaoRfb),
    recall: sim(restr.indicadorRecall),
    comunicacaoVenda: sim(restr.indicadorComunicacaoVenda),
    pendenciaEmissao: sim(restr.indicadorPendenciaEmissao),
    siniav: sim(restr.indicadorSiniav),
  };

  const restricoes = [
    restr.descricaoRestricao1,
    restr.descricaoRestricao2,
    restr.descricaoRestricao3,
    restr.descricaoRestricao4,
    restr.descricaoRestricaoRfb,
    ...lista(restr.items).map((i) =>
      [i.tipoRestricao, i.subTipoRestricao].filter(Boolean).join(" — ")
    ),
  ]
    .map((v) => String(v ?? "").trim())
    // A base preenche posições sem restrição com textos como "SEM RESTRICAO".
    .filter((v) => v && !/^(sem restri|nada consta)/i.test(v));

  const lic = obj(dto.ultimoLicenciamento);
  const licenciamento = compactar({
    exercicio: lic.anoLicenciamento,
    dataEmissaoCrlv: lic.dataHoraEmissao,
    validade: lic.mesAnoValidadeLicenciamento,
  });

  const venda = obj(dto.comunicacaoVendaAtiva);
  const comunicacao = compactar({
    dataVenda: venda.dataVenda,
    dataRegistro: venda.dataHoraRegistroComunicacaoVenda,
  });

  const campanhas = lista(dto.recalls).map((r) =>
    compactar({ nome: r.nomeRecall, descricao: r.descricaoRecall, dataRegistro: r.dataRegistro })
  );

  const ocorrencias = lista(obj(dto.ocorrenciasRouboFurto).ocorrencias).map((o) =>
    compactar({
      dataOcorrencia: o.dataOcorrencia,
      tipo: o.categoriaOcorrencia,
      descricao: o.tipoOcorrenciaDeclaracao,
      ufJurisdicao: o.ufJurisdicaoNoRegistroOcorrencia,
      cor: o.nomeCorNoRegistroOcorrencia,
      marcaModelo: o.nomeMarcaModeloNoRegistroOcorrencia,
    })
  );

  return {
    fonte: "senatran",
    veiculo,
    indicadores,
    restricoes: [...new Set(restricoes)],
    ...(Object.keys(licenciamento).length ? { licenciamento } : {}),
    ...(Object.keys(comunicacao).length ? { comunicacao_venda: comunicacao } : {}),
    ...(campanhas.length ? { recall: { campanhas } } : {}),
    ...(ocorrencias.length ? { roubo_furto: { ocorrencias } } : {}),
  };
}

/** Indicadores que pesam contra a compra, com rótulo para a tela. */
export const INDICADORES_DE_RISCO: [keyof IndicadoresSenatran, string][] = [
  ["rouboFurto", "Registro de roubo ou furto"],
  ["alarme", "Alarme ativo"],
  ["leilao", "Registro de leilão"],
  ["restricaoRenajud", "Restrição judicial (Renajud)"],
  ["restricaoReceitaFederal", "Restrição da Receita Federal"],
  ["recall", "Recall pendente"],
  ["pendenciaEmissao", "Pendência de emissão de documento"],
];

export const INDICADORES_INFORMATIVOS: [keyof IndicadoresSenatran, string][] = [
  ["comunicacaoVenda", "Comunicação de venda registrada"],
  ["siniav", "Placa eletrônica (Siniav)"],
];
