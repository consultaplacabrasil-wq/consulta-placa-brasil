/**
 * Consulta completa pela fonte SENATRAN: hash na iMonitore, chamada ao SERPRO
 * e filtro pela lista de permissão. Não grava nada — quem grava é a rota.
 */
import { lerConfigSenatran, type ConfigSenatran } from "./config";
import { ErroSenatran } from "./erros";
import { gerarHash } from "./imonitore";
import { consultarVeiculo, type Transporte } from "./serpro";
import { mapearVeiculo, type RelatorioSenatran } from "./mapear";

/** Tentativas com o mesmo hash em falha temporária (1 + 2 repetições). */
const TENTATIVAS_POR_HASH = 3;
const ESPERA_MS = 1500;

/**
 * O hash vale para UMA consulta bem-sucedida (informação da iMonitore, 10/12/2026):
 * se o SERPRO falhar de forma temporária, repete-se com o mesmo hash, sem gerar
 * (nem pagar) outro. Só se o PGCC recusar o hash é que se gera um novo, uma vez.
 */
export async function consultarSenatran(
  placa: string,
  referencia: string,
  deps: {
    config?: ConfigSenatran;
    buscar?: typeof fetch;
    transporte?: Transporte;
    esperar?: (ms: number) => Promise<void>;
  } = {}
): Promise<RelatorioSenatran> {
  const config = deps.config ?? lerConfigSenatran();
  const esperar = deps.esperar ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));

  let hash = await gerarHash(config, referencia, deps.buscar);
  let hashRenovado = false;

  for (let tentativa = 1; ; tentativa++) {
    try {
      const dto = await consultarVeiculo(config, placa, hash.jwt, deps.transporte, deps.buscar);
      return mapearVeiculo(dto);
    } catch (err) {
      if (!(err instanceof ErroSenatran)) throw err;
      if (err.hashRecusado && !hashRenovado) {
        hashRenovado = true;
        tentativa = 0;
        hash = await gerarHash(config, referencia, deps.buscar);
        continue;
      }
      if (err.retentavel && tentativa < TENTATIVAS_POR_HASH) {
        await esperar(ESPERA_MS * tentativa);
        continue;
      }
      throw err;
    }
  }
}
