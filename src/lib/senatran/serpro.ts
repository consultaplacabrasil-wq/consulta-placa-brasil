/**
 * Cliente da Consulta Online Senatran (PGCC / SERPRO).
 * Especificação: <base>/v3/api-docs/Consulta Dados.
 *
 * A autenticação da chamada é o certificado de máquina e-CNPJ A1 (TLS mútuo),
 * por isso usa node:https em vez de fetch.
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
  const tls =
    cert.tipo === "pfx"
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

export async function consultarVeiculo(
  config: ConfigSenatran,
  placa: string,
  hashJwt: string,
  transporte: Transporte = transporteComCertificado
): Promise<Record<string, unknown>> {
  const url = new URL(`${config.serproUrl}/api/v1/consultar/veiculo`);
  url.searchParams.set("placa", placa);
  url.searchParams.set("pagina", "1");

  let resposta: RespostaHttp;
  try {
    resposta = await transporte(
      url,
      { Accept: "application/json", "x-jwt": hashJwt, "x-cnpj-usuario": config.cnpj },
      config
    );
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
