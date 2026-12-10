/**
 * Configuração da fonte SENATRAN (iMonitore + SERPRO).
 *
 * DESLIGADA por padrão: a consulta só usa esta fonte com CONSULTA_FONTE=senatran.
 * Não há URL padrão de propósito — apontar para produção gera cobrança por
 * transação e precisa ser uma escolha explícita.
 *
 * Variáveis (no .env do servidor, nunca no repositório):
 *   CONSULTA_FONTE=senatran
 *   IMONITORE_BASE_URL        homologação: https://hapi-openconsent.imonitore.com.br
 *   IMONITORE_SECRET          secret gerado pela OpenConsent (um por ambiente)
 *   SERPRO_BASE_URL           URL base do PGCC, incluindo /pgcc
 *   SENATRAN_CNPJ             CNPJ da Consulta Placa Brasil (só dígitos)
 *   SENATRAN_CASO_USO         ex.: 50252026-00001
 *   SENATRAN_ANUENTE_CNPJ     CNPJ do anuente (modalidade indireta)
 *   Autenticação no SERPRO (SERPRO_AUTH, padrão "certificado"):
 *   - certificado: e-CNPJ A1 de máquina (TLS mútuo), fora da pasta do projeto:
 *       SERPRO_CERT_PFX_PATH + SERPRO_CERT_SENHA
 *       SERPRO_CERT_PEM_PATH + SERPRO_KEY_PEM_PATH (+ SERPRO_CERT_SENHA se cifrada)
 *   - chaves: Consumer Key/Secret da Área do Cliente (OAuth2, como no API Center):
 *       SERPRO_CONSUMER_KEY + SERPRO_CONSUMER_SECRET
 *       SERPRO_TOKEN_URL (opcional; padrão https://gateway.apiserpro.serpro.gov.br/token)
 */

export interface ConfigSenatran {
  imonitoreUrl: string;
  imonitoreSecret: string;
  serproUrl: string;
  cnpj: string;
  casoDeUso: string;
  anuenteCnpj?: string;
  certificado?:
    | { tipo: "pfx"; pfxPath: string; senha?: string }
    | { tipo: "pem"; certPath: string; keyPath: string; senha?: string };
  serproChaves?: { key: string; secret: string; tokenUrl: string };
}

export function fonteSenatranAtiva(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.CONSULTA_FONTE === "senatran";
}

const soDigitos = (v: string) => v.replace(/\D/g, "");

export function lerConfigSenatran(env: NodeJS.ProcessEnv = process.env): ConfigSenatran {
  const faltando: string[] = [];
  const obrigatoria = (nome: string): string => {
    const valor = env[nome]?.trim();
    if (!valor) faltando.push(nome);
    return valor ?? "";
  };

  const imonitoreUrl = obrigatoria("IMONITORE_BASE_URL").replace(/\/+$/, "");
  const imonitoreSecret = obrigatoria("IMONITORE_SECRET");
  const serproUrl = obrigatoria("SERPRO_BASE_URL").replace(/\/+$/, "");
  const cnpj = soDigitos(obrigatoria("SENATRAN_CNPJ"));
  const casoDeUso = obrigatoria("SENATRAN_CASO_USO");

  let certificado: ConfigSenatran["certificado"] | undefined;
  let serproChaves: ConfigSenatran["serproChaves"] | undefined;
  const senha = env.SERPRO_CERT_SENHA;
  if (env.SERPRO_AUTH === "chaves") {
    const key = env.SERPRO_CONSUMER_KEY?.trim();
    const secret = env.SERPRO_CONSUMER_SECRET?.trim();
    if (!key) faltando.push("SERPRO_CONSUMER_KEY");
    if (!secret) faltando.push("SERPRO_CONSUMER_SECRET");
    serproChaves = {
      key: key ?? "",
      secret: secret ?? "",
      tokenUrl: env.SERPRO_TOKEN_URL?.trim() || "https://gateway.apiserpro.serpro.gov.br/token",
    };
  } else if (env.SERPRO_CERT_PFX_PATH) {
    certificado = { tipo: "pfx", pfxPath: env.SERPRO_CERT_PFX_PATH, senha };
  } else if (env.SERPRO_CERT_PEM_PATH && env.SERPRO_KEY_PEM_PATH) {
    certificado = {
      tipo: "pem",
      certPath: env.SERPRO_CERT_PEM_PATH,
      keyPath: env.SERPRO_KEY_PEM_PATH,
      senha,
    };
  } else {
    faltando.push("SERPRO_CERT_PFX_PATH (ou SERPRO_CERT_PEM_PATH + SERPRO_KEY_PEM_PATH)");
  }

  if (faltando.length > 0 || (!certificado && !serproChaves)) {
    throw new Error(`Configuração SENATRAN incompleta: ${faltando.join(", ")}`);
  }

  return {
    imonitoreUrl,
    imonitoreSecret,
    serproUrl,
    cnpj,
    casoDeUso,
    anuenteCnpj: env.SENATRAN_ANUENTE_CNPJ
      ? soDigitos(env.SENATRAN_ANUENTE_CNPJ)
      : undefined,
    certificado,
    serproChaves,
  };
}
