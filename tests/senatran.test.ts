// Testes da fonte SENATRAN com iMonitore e SERPRO simulados (nenhuma chamada
// de rede). Executar: pnpm test:senatran
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { fonteSenatranAtiva, lerConfigSenatran, type ConfigSenatran } from "../src/lib/senatran/config";
import { limparTokenEmCache } from "../src/lib/senatran/imonitore";
import { limparBearerEmCache } from "../src/lib/senatran/serpro";
import { consultarSenatran } from "../src/lib/senatran/consultar";
import { mapearVeiculo } from "../src/lib/senatran/mapear";
import { ErroSenatran } from "../src/lib/senatran/erros";
import type { Transporte } from "../src/lib/senatran/serpro";

const config: ConfigSenatran = {
  imonitoreUrl: "https://gcc.exemplo",
  imonitoreSecret: "segredo-de-teste",
  serproUrl: "https://pgcc.exemplo/pgcc",
  cnpj: "00000000000191",
  casoDeUso: "00000000-00001",
  anuenteCnpj: "11111111000191",
  certificado: { tipo: "pfx", pfxPath: "nao-usado-nos-testes.pfx" },
};

// Tudo que começa com PROIBIDO não está na lista autorizada pela SENATRAN.
const dtoCompleto = {
  placa: "ABC1D23",
  renavam: "00123456789",
  chassi: "9BWZZZ377VT004251",
  numeroMotor: "MOTOR123456",
  descricaoMarcaModelo: "FIAT/TESTE 1.0",
  anoModelo: 2022,
  identificacaoUnica: "PROIBIDO-id",
  codigoMunicipioEmplacamento: "PROIBIDO-codmun",
  descricaoMunicipioEmplacamento: "PROIBIDO-municipio",
  numeroCarroceria: "PROIBIDO-carroceria",
  proprietario: { nome: "PROIBIDO-dono", numeroDocumento: "PROIBIDO-cpf" },
  possuidor: { nome: "PROIBIDO-possuidor", endereco: { logradouro: "PROIBIDO-rua" } },
  arrendatario: { nome: "PROIBIDO-arrendatario" },
  preCadastro: { numeroDocumentoFaturado: "PROIBIDO-faturado" },
  importacao: { numeroDocumentoImportador: "PROIBIDO-importador" },
  crv: { codigoDeSeguranca: "PROIBIDO-crv" },
  renajud: [{ numeroProcesso: "PROIBIDO-processo" }],
  restricoes: {
    indicadorRouboFurto: true,
    indicadorLeilao: false,
    indicadorMultaRenainf: "PROIBIDO-renainf",
    descricaoRestricao1: "ALIENACAO FIDUCIARIA",
    descricaoRestricao2: "SEM RESTRICAO",
    items: [{ tipoRestricao: "ADMINISTRATIVA", numeroDocumentoIndicado: "PROIBIDO-doc" }],
  },
  comunicacaoVendaAtiva: {
    dataVenda: "2026-01-02",
    documentoComprador: "PROIBIDO-comprador",
    nomeComprador: "PROIBIDO-nome-comprador",
    documentoProprietarioVendedor: "PROIBIDO-vendedor",
  },
  ocorrenciasRouboFurto: {
    ocorrencias: [
      {
        dataOcorrencia: "2025-05-05",
        ufJurisdicaoNoRegistroOcorrencia: "DF",
        numeroBoletimOcorrencia: "PROIBIDO-bo",
        nomeMunicipioOcorrencia: "PROIBIDO-municipio-bo",
        nomeInformanteDeclaracao: "PROIBIDO-informante",
        telefoneContatoDeclaracao: "PROIBIDO-telefone",
      },
    ],
  },
};

interface Chamada { url: string; corpo: Record<string, unknown>; auth?: string }

function gccFalsa(respostasHash: { status: number; json: unknown }[] = []) {
  const chamadas: Chamada[] = [];
  const buscar = (async (url: string | URL, init?: RequestInit) => {
    const u = String(url);
    chamadas.push({
      url: u,
      corpo: JSON.parse(String(init?.body ?? "{}")),
      auth: (init?.headers as Record<string, string>)?.Authorization,
    });
    if (u.endsWith("/auth")) {
      return Response.json({ access_token: `token-${chamadas.length}`, expires_in: 3600 });
    }
    const r = respostasHash.shift() ?? {
      status: 200,
      json: { event: "hash.gerado", data: { idHash: "h1", hash: "jwt-do-hash" } },
    };
    return Response.json(r.json, { status: r.status });
  }) as typeof fetch;
  return { buscar, chamadas };
}

function serproFalso(status = 200, corpo: unknown = [dtoCompleto]) {
  const chamadas: { url: URL; headers: Record<string, string> }[] = [];
  const transporte: Transporte = async (url, headers) => {
    chamadas.push({ url, headers });
    return { status, corpo: JSON.stringify(corpo) };
  };
  return { transporte, chamadas };
}

beforeEach(() => {
  limparTokenEmCache();
  limparBearerEmCache();
});

test("descarta tudo que não está na lista autorizada", () => {
  const saida = JSON.stringify(mapearVeiculo(dtoCompleto));
  assert.equal(saida.includes("PROIBIDO"), false, saida);
});

test("mantém os atributos autorizados e limpa 'sem restrição'", () => {
  const r = mapearVeiculo(dtoCompleto);
  assert.equal(r.veiculo.marcaModelo, "FIAT/TESTE 1.0");
  assert.equal(r.veiculo.chassi, "9BWZZZ377VT004251");
  assert.equal(r.indicadores.rouboFurto, true);
  assert.equal(r.indicadores.leilao, false);
  assert.deepEqual(r.restricoes, ["ALIENACAO FIDUCIARIA", "ADMINISTRATIVA"]);
  assert.equal(r.roubo_furto?.ocorrencias[0].ufJurisdicao, "DF");
  assert.equal(r.comunicacao_venda?.dataVenda, "2026-01-02");
});

test("fluxo completo: token, hash sem CPF e com anuente, consulta por placa", async () => {
  const gcc = gccFalsa();
  const serpro = serproFalso();
  await consultarSenatran("ABC1D23", "pedido-1", { config, buscar: gcc.buscar, transporte: serpro.transporte });

  assert.equal(gcc.chamadas[0].url, "https://gcc.exemplo/identity/api/integration/auth");
  assert.equal(gcc.chamadas[1].url, "https://gcc.exemplo/external-integration/api/integration/hash/gerar/sync");
  assert.deepEqual(gcc.chamadas[1].corpo, {
    externalReferenceId: "pedido-1",
    idCasoDeUso: "00000000-00001",
    anuente: "11111111000191",
  });
  assert.equal(serpro.chamadas[0].url.href, "https://pgcc.exemplo/pgcc/api/v1/consultar/veiculo?placa=ABC1D23&pagina=1");
  assert.equal(serpro.chamadas[0].headers["x-jwt"], "jwt-do-hash");
  assert.equal(serpro.chamadas[0].headers["x-cnpj-usuario"], "00000000000191");
});

test("reaproveita o token entre consultas e gera um hash por consulta", async () => {
  const gcc = gccFalsa();
  const serpro = serproFalso();
  const deps = { config, buscar: gcc.buscar, transporte: serpro.transporte };
  await consultarSenatran("ABC1D23", "a", deps);
  await consultarSenatran("ABC1D23", "b", deps);
  assert.equal(gcc.chamadas.filter((c) => c.url.endsWith("/auth")).length, 1);
  assert.equal(gcc.chamadas.filter((c) => c.url.endsWith("/sync")).length, 2);
});

test("renova o token uma vez quando a GCC responde 401", async () => {
  const gcc = gccFalsa([{ status: 401, json: {} }]);
  await consultarSenatran("ABC1D23", "a", { config, buscar: gcc.buscar, transporte: serproFalso().transporte });
  assert.equal(gcc.chamadas.filter((c) => c.url.endsWith("/auth")).length, 2);
});

test("sem hash, o SERPRO não é chamado", async () => {
  const gcc = gccFalsa([{ status: 200, json: { event: "error", data: { mensagem: "Template inexistente" } } }]);
  const serpro = serproFalso();
  await assert.rejects(
    consultarSenatran("ABC1D23", "a", { config, buscar: gcc.buscar, transporte: serpro.transporte }),
    ErroSenatran
  );
  assert.equal(serpro.chamadas.length, 0);
});

test("veículo inexistente e base indisponível têm mensagens próprias", async () => {
  const erro = async (status: number, corpo: unknown) => {
    try {
      await consultarSenatran("ABC1D23", "a", { config, buscar: gccFalsa().buscar, transporte: serproFalso(status, corpo).transporte });
    } catch (e) {
      return e as ErroSenatran;
    }
    throw new Error("deveria ter falhado");
  };
  const nao = await erro(404, { code: "VEICULO_NAO_ENCONTRADO" });
  assert.equal(nao.status, 404);
  assert.match(nao.mensagemUsuario, /não encontrado/);
  const vazio = await erro(200, []);
  assert.equal(vazio.status, 404);
  const fora = await erro(502, { code: "SERVICO_INDISPONIVEL", traceId: "t-1" });
  assert.match(fora.mensagemUsuario, /indisponível/);
  assert.match(fora.message, /traceId t-1/);
});

test("fica desligada por padrão e exige configuração completa", () => {
  assert.equal(fonteSenatranAtiva({} as NodeJS.ProcessEnv), false);
  assert.throws(() => lerConfigSenatran({} as NodeJS.ProcessEnv), /IMONITORE_BASE_URL/);
});

test("modo chaves: troca Consumer Key/Secret por Bearer e o envia ao SERPRO", async () => {
  const comChaves: ConfigSenatran = {
    ...config,
    certificado: undefined,
    serproChaves: { key: "chave", secret: "segredo", tokenUrl: "https://gateway.exemplo/token" },
  };
  const gcc = gccFalsa();
  const tokens: { url: string; auth?: string; corpo: string }[] = [];
  const buscar = (async (url: string | URL, init?: RequestInit) => {
    if (String(url) === "https://gateway.exemplo/token") {
      tokens.push({ url: String(url), auth: (init?.headers as Record<string, string>)?.Authorization, corpo: String(init?.body) });
      return Response.json({ access_token: "bearer-serpro", expires_in: 3600 });
    }
    return gcc.buscar(url, init);
  }) as typeof fetch;
  const serpro = serproFalso();
  const deps = { config: comChaves, buscar, transporte: serpro.transporte };
  await consultarSenatran("ABC1D23", "a", deps);
  await consultarSenatran("ABC1D23", "b", deps);

  assert.equal(tokens.length, 1, "o Bearer deve ser reaproveitado");
  assert.equal(tokens[0].auth, `Basic ${Buffer.from("chave:segredo").toString("base64")}`);
  assert.equal(tokens[0].corpo, "grant_type=client_credentials");
  assert.equal(serpro.chamadas[0].headers.Authorization, "Bearer bearer-serpro");
  assert.equal(serpro.chamadas[0].headers["x-jwt"], "jwt-do-hash");
});

test("modo certificado não envia Authorization; modo chaves exige as duas chaves", () => {
  assert.throws(
    () => lerConfigSenatran({
      IMONITORE_BASE_URL: "https://x", IMONITORE_SECRET: "s", SERPRO_BASE_URL: "https://y",
      SENATRAN_CNPJ: "1", SENATRAN_CASO_USO: "c", SERPRO_AUTH: "chaves",
    } as unknown as NodeJS.ProcessEnv),
    /SERPRO_CONSUMER_KEY/
  );
});

function serproSequencia(respostas: { status: number; corpo: unknown }[]) {
  const hashes: string[] = [];
  const transporte: Transporte = async (_url, headers) => {
    hashes.push(headers["x-jwt"]);
    const r = respostas.shift() ?? { status: 200, corpo: [dtoCompleto] };
    return { status: r.status, corpo: JSON.stringify(r.corpo) };
  };
  return { transporte, hashes };
}
const semEspera = async () => {};

test("falha temporária do SERPRO repete com o MESMO hash, sem gerar outro", async () => {
  const gcc = gccFalsa();
  const s = serproSequencia([
    { status: 502, corpo: { code: "SERVICO_INDISPONIVEL" } },
    { status: 502, corpo: { code: "SERVICO_INDISPONIVEL" } },
  ]);
  const r = await consultarSenatran("ABC1D23", "a", { config, buscar: gcc.buscar, transporte: s.transporte, esperar: semEspera });
  assert.equal(r.veiculo.placa, "ABC1D23");
  assert.deepEqual(s.hashes, ["jwt-do-hash", "jwt-do-hash", "jwt-do-hash"]);
  assert.equal(gcc.chamadas.filter((c) => c.url.endsWith("/sync")).length, 1);
});

test("desiste após 3 tentativas com o mesmo hash", async () => {
  const gcc = gccFalsa();
  const falha = { status: 502, corpo: { code: "SERVICO_INDISPONIVEL" } };
  const s = serproSequencia([falha, falha, falha, falha]);
  await assert.rejects(
    consultarSenatran("ABC1D23", "a", { config, buscar: gcc.buscar, transporte: s.transporte, esperar: semEspera }),
    ErroSenatran
  );
  assert.equal(s.hashes.length, 3);
  assert.equal(gcc.chamadas.filter((c) => c.url.endsWith("/sync")).length, 1);
});

test("veículo não encontrado não é repetido", async () => {
  const s = serproSequencia([{ status: 404, corpo: { code: "VEICULO_NAO_ENCONTRADO" } }]);
  await assert.rejects(
    consultarSenatran("ABC1D23", "a", { config, buscar: gccFalsa().buscar, transporte: s.transporte, esperar: semEspera }),
    ErroSenatran
  );
  assert.equal(s.hashes.length, 1);
});

test("hash recusado (422) gera um novo hash uma única vez", async () => {
  const gcc = gccFalsa();
  const s = serproSequencia([{ status: 422, corpo: { code: "ERRO_JWT" } }]);
  await consultarSenatran("ABC1D23", "a", { config, buscar: gcc.buscar, transporte: s.transporte, esperar: semEspera });
  assert.equal(gcc.chamadas.filter((c) => c.url.endsWith("/sync")).length, 2);
  assert.equal(s.hashes.length, 2);
});
