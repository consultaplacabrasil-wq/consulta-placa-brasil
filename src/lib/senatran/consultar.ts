/**
 * Consulta completa pela fonte SENATRAN: hash na iMonitore, chamada ao SERPRO
 * e filtro pela lista de permissão. Não grava nada — quem grava é a rota.
 */
import { lerConfigSenatran, type ConfigSenatran } from "./config";
import { gerarHash } from "./imonitore";
import { consultarVeiculo, type Transporte } from "./serpro";
import { mapearVeiculo, type RelatorioSenatran } from "./mapear";

export async function consultarSenatran(
  placa: string,
  referencia: string,
  deps: { config?: ConfigSenatran; buscar?: typeof fetch; transporte?: Transporte } = {}
): Promise<RelatorioSenatran> {
  const config = deps.config ?? lerConfigSenatran();
  const hash = await gerarHash(config, referencia, deps.buscar);
  const dto = await consultarVeiculo(config, placa, hash.jwt, deps.transporte, deps.buscar);
  return mapearVeiculo(dto);
}
