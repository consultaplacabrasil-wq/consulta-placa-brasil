/**
 * Cliente da Consulta Online Senatran (PGCC / SERPRO).
 * Especificação: <base>/v3/api-docs/Consulta Dados.
 *
 * A autenticação é, por padrão, o certificado de máquina e-CNPJ A1 (TLS mútuo),
 * por isso usa node:https em vez de fetch. Alternativa, caso o SERPRO exija:
 * chaves de acesso (Consumer Key/Secret) trocadas por um Bearer de 1 hora.
 */
import { readFileSync } from "node:fs";
import { request } from "node:https";
import type { ConfigSenatran } from "./config";
import { ErroSenatran, MENSAGEM_INDISPONIVEL, erroDoPgcc } from "./erros";

const TIMEOUT_MS = 30_000;

export interface RespostaHttp {
  status: number;
  corpo: string;
}

export type Transporte = (
  url: URL,
  headers: Record<string, string>,
  config: ConfigSenatran
) => Promise<RespostaHttp>;

export const transporteComCertificado: Transporte = (url, headers, config) => {
  const cert = config.certificado;
  const tls = !cert
    ? {}
    : cert.tipo === "pfx"
      ? { pfx: readFileSync(cert.pfxPath), passphrase: cert.senha }
      : {
          cert: readFileSync(cert.certPath),
          key: readFileSync(cert.keyPath),
          passphrase: cert.senha,
        };

  return new Promise((resolve, reject) => {
    const req = request(url, { method: "GET", headers, ...tls }, (res) => {
      const partes: Buffer[] = [];
      res.on("data", (d: Buffer) => partes.push(d));
      res.on("end", () =>
        resolve({ status: res.statusCode ?? 0, corpo: Buffer.concat(partes).toString("utf8") })
      );
      res.on("error", reject);
    });
    req.setTimeout(TIMEOUT_MS, () => req.destroy(new Error("tempo esgotado")));
    req.on("error", reject);
    req.end();
  });
};

let bearerEmCache: { chave: string; token: string; expiraEm: number } | null = null;

export function limparBearerEmCache(): void {
  bearerEmCache = null;
}

async function obterBearer(config: ConfigSenatran, buscar: typeof fetch): Promise<string> {
  const chaves = config.serproChaves;
  if (!chaves) throw new Error("chaves do SERPRO não configuradas");
  const chave = `${chaves.tokenUrl}|${chaves.key}`;
  if (bearerEmCache && bearerEmCache.chave === chave && Date.now() < bearerEmCache.expiraEm) {
    return bearerEmCache.token;
  }
  let resposta: Response;
  try {
    resposta = await buscar(chaves.tokenUrl, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${chaves.key}:${chaves.secret}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: "grant_type=client_credentials",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    throw new ErroSenatran(
      `SERPRO sem resposta no token: ${err instanceof Error ? err.message : "erro de rede"}`,
      MENSAGEM_INDISPONIVEL
    );
  }
  const json = (await resposta.json().catch(() => ({}))) as { access_token?: string; expires_in?: number };
  if (!resposta.ok || typeof json.access_token !== "string") {
    // Sem corpo na mensagem: pode ecoar credencial.
    throw new ErroSenatran(`SERPRO recusou as chaves de acesso (HTTP ${resposta.status})`, MENSAGEM_INDISPONIVEL);
  }
  bearerEmCache = {
    chave,
    token: json.access_token,
    expiraEm: Date.now() + (json.expires_in ?? 3600) * 1000 - 60_000,
  };
  return json.access_token;
}

export async function consultarVeiculo(
  config: ConfigSenatran,
  placa: string,
  hashJwt: string,
  transporte: Transporte = transporteComCertificado,
  buscar: typeof fetch = fetch
): Promise<Record<string, unknown>> {
  const url = new URL(`${config.serproUrl}/api/v1/consultar/veiculo`);
  url.searchParams.set("placa", placa);
  url.searchParams.set("pagina", "1");

  const cabecalhos: Record<string, string> = {
    Accept: "application/json",
    "x-jwt": hashJwt,
    "x-cnpj-usuario": config.cnpj,
  };
  if (config.serproChaves) {
    cabecalhos.Authorization = `Bearer ${await obterBearer(config, buscar)}`;
  }

  let resposta: RespostaHttp;
  try {
    resposta = await transporte(url, cabecalhos, config);
  } catch (err) {
    throw new ErroSenatran(
      `PGCC sem resposta: ${err instanceof Error ? err.message : "erro de rede"}`,
      MENSAGEM_INDISPONIVEL
    );
  }

  let json: unknown;
  try {
    json = JSON.parse(resposta.corpo);
  } catch {
    json = null;
  }

  if (resposta.status !== 200) {
    throw erroDoPgcc(resposta.status, (json ?? {}) as { code?: string });
  }

  const veiculo = Array.isArray(json) ? json[0] : null;
  if (!veiculo || typeof veiculo !== "object") {
    throw erroDoPgcc(404, { code: "VEICULO_NAO_ENCONTRADO" });
  }
  return veiculo as Record<string, unknown>;
}
