// Teste da integração com a iMonitore (OpenConsent), SEM chamar o SERPRO.
//
// Uso (no servidor, com o .env preenchido):
//   node scripts/testar-imonitore.mjs            verifica token e caso de uso
//   node scripts/testar-imonitore.mjs --hash     também gera um hash
//
// Verifica, nesta ordem:
//   1. se o token é aceito;
//   2. se o caso de uso (SENATRAN_CASO_USO) existe e se EXIGE CONSENTIMENTO
//      (a resposta que decide o desenho do produto);
//   3. com --hash, se o hash é gerado para o anuente informado.
//
// Segurança: o script nunca imprime a secret, o token nem o conteúdo do hash
// (só tamanho e validade). Gerar hash pode ser COBRADO em produção, então só roda
// em homologação (URL com "hapi") — para forçar em produção: --confirmar-producao.
//
// Variáveis lidas: IMONITORE_BASE_URL, IMONITORE_SECRET, SENATRAN_CNPJ,
// SENATRAN_CASO_USO, SENATRAN_ANUENTE_CNPJ (opcional).

import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const rootDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = new Set(process.argv.slice(2));

for (const file of [".env.local", ".env"]) {
  try {
    for (const line of readFileSync(join(rootDir, file), "utf-8").split("\n")) {
      const t = line.trim();
      if (!t || t.startsWith("#") || !t.includes("=")) continue;
      const i = t.indexOf("=");
      const k = t.slice(0, i).trim();
      if (!process.env[k]) process.env[k] = t.slice(i + 1).trim().replace(/^["']|["']$/g, "");
    }
    break;
  } catch {
    /* tenta o próximo */
  }
}

const env = process.env;
const faltando = ["IMONITORE_BASE_URL", "IMONITORE_SECRET", "SENATRAN_CNPJ", "SENATRAN_CASO_USO"].filter(
  (n) => !env[n]?.trim()
);
if (faltando.length) {
  console.error("Faltam variáveis no .env:", faltando.join(", "));
  process.exit(1);
}

const base = env.IMONITORE_BASE_URL.trim().replace(/\/+$/, "");
const cnpj = env.SENATRAN_CNPJ.replace(/\D/g, "");
const casoUso = env.SENATRAN_CASO_USO.trim();
const anuente = env.SENATRAN_ANUENTE_CNPJ?.replace(/\D/g, "") || undefined;
const homologacao = base.includes("hapi");

console.log(`Ambiente: ${homologacao ? "HOMOLOGAÇÃO" : "PRODUÇÃO"} (${base})`);

let falhou = false;
const ok = (m) => console.log(`  ✓ ${m}`);
const erro = (m) => {
  console.log(`  ✗ ${m}`);
  falhou = true;
};

async function chamar(caminho, { metodo = "GET", corpo, token } = {}) {
  const r = await fetch(base + caminho, {
    method: metodo,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: corpo ? JSON.stringify(corpo) : undefined,
    signal: AbortSignal.timeout(30_000),
  });
  const json = await r.json().catch(() => ({}));
  return { status: r.status, json };
}

console.log("\n1. Autenticação");
let token;
try {
  const r = await chamar("/identity/api/integration/auth", {
    metodo: "POST",
    corpo: { cnpj, secret: env.IMONITORE_SECRET },
  });
  if (r.status < 300 && typeof r.json.access_token === "string") {
    token = r.json.access_token;
    ok(`token obtido (validade ${r.json.expires_in ?? "?"}s)`);
  } else {
    erro(`recusado (HTTP ${r.status}). Confira o CNPJ e se a secret é a de ESTE ambiente.`);
  }
} catch (e) {
  erro(`sem resposta: ${e.message}`);
}
if (!token) process.exit(1);

console.log("\n2. Caso de uso");
try {
  const lista = await chamar("/external-integration/api/integration/casos-de-uso", { token });
  // A API devolve { casosUso: [...] } (a documentação mostra uma lista direta).
  const itens = Array.isArray(lista.json) ? lista.json : lista.json.casosUso;
  if (lista.status >= 300 || !Array.isArray(itens)) {
    erro(`não foi possível listar (HTTP ${lista.status})`);
  } else {
    ok(`${itens.length} caso(s) de uso para o cliente: ${itens.map((c) => c.id).join(", ") || "nenhum"}`);
    if (!itens.some((c) => c.id === casoUso)) {
      erro(`o caso de uso ${casoUso} NÃO está na lista. Peça à iMonitore para cadastrá-lo neste ambiente.`);
    }
  }
  const det = await chamar(`/external-integration/api/integration/casos-de-uso/${encodeURIComponent(casoUso)}`, { token });
  if (det.status < 300) {
    if (det.json.exigeConsentimento === false) {
      ok("NÃO exige consentimento (ciência de tratamento): o CPF do titular não é necessário");
    } else {
      erro("EXIGE CONSENTIMENTO: o produto, como desenhado, não funciona. Avise antes de seguir.");
    }
    const anuentes = Array.isArray(det.json.anuentes) ? det.json.anuentes : [];
    console.log(`    anuentes: ${anuentes.map((a) => `${a.cnpj} (${a.razaoSocial})`).join("; ") || "nenhum"}`);
    if (anuente && !anuentes.some((a) => String(a.cnpj).replace(/\D/g, "") === anuente)) {
      erro(`o anuente ${anuente} não consta no caso de uso`);
    }
  } else {
    erro(`não foi possível detalhar o caso de uso (HTTP ${det.status})`);
  }
} catch (e) {
  erro(`sem resposta: ${e.message}`);
}

if (args.has("--hash")) {
  console.log("\n3. Geração de hash");
  if (!homologacao && !args.has("--confirmar-producao")) {
    erro("recusado: em PRODUÇÃO a geração de hash pode ser cobrada. Use --confirmar-producao se for intencional.");
  } else {
    try {
      const r = await chamar("/external-integration/api/integration/hash/gerar/sync", {
        metodo: "POST",
        token,
        corpo: {
          externalReferenceId: `teste-${Date.now()}`,
          idCasoDeUso: casoUso,
          ...(anuente ? { anuente } : {}),
        },
      });
      const d = r.json.data;
      if (r.status < 300 && typeof d?.hash === "string") {
        ok(`hash gerado (${d.hash.length} caracteres), validade: ${d.expiresAt ?? "não informada"}`);
      } else {
        erro(`não gerou (HTTP ${r.status}): ${d?.mensagem ?? r.json.error ?? "sem detalhe"}`);
      }
    } catch (e) {
      erro(`sem resposta: ${e.message}`);
    }
  }
}

console.log(falhou ? "\nResultado: HÁ PROBLEMAS (ver ✗ acima)." : "\nResultado: tudo certo.");
process.exit(falhou ? 1 : 0);
