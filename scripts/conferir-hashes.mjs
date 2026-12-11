// Confere se a iMonitore gerou MAIS hashes do que o nosso sistema pediu.
//
// Cada hash gerado custa R$ 0,80. Se a secret vazar, alguém poderia gerar hashes em
// nome da empresa. Esta checagem compara:
//   A) hashes que a iMonitore registra para o nosso CNPJ no período
//        (GET /external-integration/api/integration/hash/quantity)
//   B) tentativas que o nosso sistema fez no mesmo período, na trilha de auditoria
//        (consultas "executed" + "failed")
// Cada hash legítimo corresponde a uma tentativa nossa, então A deve ser <= B (mais
// uma pequena margem). Se A passar de B + margem, há hashes que não foram nossos.
//
// Uso:  node scripts/conferir-hashes.mjs            (último dia)
//       node scripts/conferir-hashes.mjs --dias 7
// Saída: código 0 = normal; 2 = DIVERGÊNCIA (investigar e trocar a secret).
// Nunca imprime a secret nem o token.
//
// Requer .env: DATABASE_URL, IMONITORE_BASE_URL, IMONITORE_SECRET, SENATRAN_CNPJ.

import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import pkg from "pg";

const { Client } = pkg;
const rootDir = join(dirname(fileURLToPath(import.meta.url)), "..");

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
const faltando = ["DATABASE_URL", "IMONITORE_BASE_URL", "IMONITORE_SECRET", "SENATRAN_CNPJ"].filter((n) => !env[n]?.trim());
if (faltando.length) {
  console.error("Faltam variáveis no .env:", faltando.join(", "));
  process.exit(1);
}

const iDias = process.argv.indexOf("--dias");
const dias = iDias > -1 ? Math.max(1, Number.parseInt(process.argv[iDias + 1], 10) || 1) : 1;
// Margem: hashes gerados nos limites do período (fuso) ou ainda sem registro na trilha.
const MARGEM = Number.parseInt(env.CONFERIR_HASHES_MARGEM ?? "3", 10);

const base = env.IMONITORE_BASE_URL.trim().replace(/\/+$/, "");
const fim = new Date();
const ini = new Date(fim.getTime() - dias * 86_400_000);
const dia = (d) => d.toISOString().slice(0, 10);

async function hashesDaImonitore() {
  const a = await fetch(`${base}/identity/api/integration/auth`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cnpj: env.SENATRAN_CNPJ.replace(/\D/g, ""), secret: env.IMONITORE_SECRET }),
    signal: AbortSignal.timeout(30_000),
  });
  const token = (await a.json().catch(() => ({}))).access_token;
  if (!a.ok || !token) throw new Error(`iMonitore recusou a autenticação (HTTP ${a.status})`);
  const r = await fetch(
    `${base}/external-integration/api/integration/hash/quantity?StartDate=${dia(ini)}&EndDate=${dia(fim)}`,
    { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(30_000) }
  );
  const j = await r.json().catch(() => ({}));
  if (!r.ok || typeof j.total !== "number") throw new Error(`consulta de quantidade falhou (HTTP ${r.status})`);
  return j.total;
}

async function tentativasNossas() {
  const c = new Client({ connectionString: env.DATABASE_URL });
  await c.connect();
  try {
    const { rows } = await c.query(
      `SELECT count(*) FILTER (WHERE outcome = 'executed')::int AS executadas,
              count(*) FILTER (WHERE outcome = 'failed')::int   AS falhas
         FROM consulta_audit_log
        WHERE created_at >= $1`,
      // A janela de datas da iMonitore cobre dias inteiros: usa o início do primeiro dia.
      [new Date(`${dia(ini)}T00:00:00-03:00`)]
    );
    return rows[0];
  } finally {
    await c.end();
  }
}

try {
  const [hashes, nossas] = await Promise.all([hashesDaImonitore(), tentativasNossas()]);
  const esperadoMax = nossas.executadas + nossas.falhas;
  const excesso = hashes - esperadoMax;
  console.log(`Período: ${dia(ini)} a ${dia(fim)} (${dias} dia(s)) | ambiente: ${base.includes("hapi") ? "homologação" : "PRODUÇÃO"}`);
  console.log(`  hashes registrados pela iMonitore : ${hashes}`);
  console.log(`  nossas consultas executadas       : ${nossas.executadas}`);
  console.log(`  nossas tentativas com falha       : ${nossas.falhas}`);
  console.log(`  custo estimado dos hashes         : R$ ${(hashes * 0.8).toFixed(2).replace(".", ",")}`);
  if (excesso > MARGEM) {
    console.log(`\n!! DIVERGÊNCIA: ${excesso} hash(es) a mais do que o nosso sistema pediu (margem ${MARGEM}).`);
    console.log("   Possível uso indevido da secret. Peça à iMonitore para trocá-la e revise a fatura.");
    process.exit(2);
  }
  console.log("\nOK: os hashes da iMonitore batem com as nossas consultas.");
} catch (e) {
  console.error("Não foi possível conferir:", e.message);
  process.exit(1);
}
