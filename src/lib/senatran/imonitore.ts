/**
 * Cliente da gestora de consentimento (iMonitore / OpenConsent).
 * Documentação: docs-openconsent.imonitore.com.br (acesso restrito).
 *
 * Usa o modelo SÍNCRONO de geração de hash porque o cliente aguarda o
 * relatório na tela. O token dura 1 hora e é reaproveitado em memória.
 */
import type { ConfigSenatran } from "./config";
import { ErroSenatran, MENSAGEM_INDISPONIVEL } from "./erros";

const TIMEOUT_MS = 30_000;
const FOLGA_TOKEN_MS = 60_000;

type Buscar = typeof fetch;

let tokenEmCache: { chave: string; token: string; expiraEm: number } | null = null;

export function limparTokenEmCache(): void {
  tokenEmCache = null;
}

async function postJson(
  buscar: Buscar,
  url: string,
  corpo: unknown,
  token?: string
): Promise<{ status: number; json: Record<string, unknown> }> {
  let resposta: Response;
  try {
    resposta = await buscar(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(corpo),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new ErroSenatran(
      `iMonitore sem resposta: ${err instanceof Error ? err.message : "erro de rede"}`,
      MENSAGEM_INDISPONIVEL
    );
  }
  const json = (await resposta.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: resposta.status, json };
}

async function obterToken(config: ConfigSenatran, buscar: Buscar): Promise<string> {
  const chave = `${config.imonitoreUrl}|${config.cnpj}`;
  if (tokenEmCache && tokenEmCache.chave === chave && Date.now() < tokenEmCache.expiraEm) {
    return tokenEmCache.token;
  }

  const { status, json } = await postJson(
    buscar,
    `${config.imonitoreUrl}/identity/api/integration/auth`,
    { cnpj: config.cnpj, secret: config.imonitoreSecret }
  );
  const token = json.access_token;
  if (status >= 300 || typeof token !== "string") {
    // Não registra o corpo: pode ecoar a credencial.
    throw new ErroSenatran(`iMonitore recusou a autenticação (HTTP ${status})`, MENSAGEM_INDISPONIVEL);
  }

  const duracaoS = typeof json.expires_in === "number" ? json.expires_in : 3600;
  tokenEmCache = {
    chave,
    token,
    expiraEm: Date.now() + duracaoS * 1000 - FOLGA_TOKEN_MS,
  };
  return token;
}

export interface HashConsulta {
  id: string;
  /** JWT assinado pela OpenConsent; vai no cabeçalho x-jwt do PGCC. */
  jwt: string;
}

export async function gerarHash(
  config: ConfigSenatran,
  referencia: string,
  buscar: Buscar = fetch
): Promise<HashConsulta> {
  const corpo = {
    externalReferenceId: referencia,
    idCasoDeUso: config.casoDeUso,
    // Sem `cpf`: o caso de uso é por legítimo interesse e o CPF do titular não
    // é conhecido nem coletado.
    ...(config.anuenteCnpj ? { anuente: config.anuenteCnpj } : {}),
  };
  const url = `${config.imonitoreUrl}/external-integration/api/integration/hash/gerar/sync`;

  let resposta = await postJson(buscar, url, corpo, await obterToken(config, buscar));
  if (resposta.status === 401) {
    // Token revogado antes do prazo: renova uma única vez.
    limparTokenEmCache();
    resposta = await postJson(buscar, url, corpo, await obterToken(config, buscar));
  }

  const dados = resposta.json.data as Record<string, unknown> | undefined;
  if (resposta.status >= 300 || resposta.json.event === "error" || typeof dados?.hash !== "string") {
    const detalhe = String(dados?.mensagem ?? resposta.json.error ?? "sem detalhe");
    throw new ErroSenatran(
      `iMonitore não gerou o hash (HTTP ${resposta.status}): ${detalhe}`,
      MENSAGEM_INDISPONIVEL
    );
  }

  return { id: String(dados.idHash ?? ""), jwt: dados.hash };
}
