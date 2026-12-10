/**
 * Erro da consulta SENATRAN com mensagem segura para o usuário.
 *
 * `message` é o detalhe técnico (vai para a trilha de auditoria e o log);
 * `mensagemUsuario` é o que pode aparecer na tela. Nenhum dos dois deve conter
 * segredo, token ou hash.
 */
export class ErroSenatran extends Error {
  constructor(
    message: string,
    readonly mensagemUsuario: string,
    readonly status: number = 502,
    readonly codigo?: string,
    /** Falha temporária: vale tentar de novo com o MESMO hash (não foi consumido). */
    readonly retentavel: boolean = false,
    /** O PGCC recusou o hash (inválido, vencido ou já consumido): é preciso gerar outro. */
    readonly hashRecusado: boolean = false
  ) {
    super(message);
    this.name = "ErroSenatran";
  }
}

export const MENSAGEM_INDISPONIVEL =
  "A base oficial está temporariamente indisponível. Seu crédito não foi " +
  "utilizado. Tente novamente em alguns minutos.";

/** Falha de rede/temporária falando com a iMonitore ou o SERPRO. */
export function erroTemporario(detalhe: string): ErroSenatran {
  return new ErroSenatran(detalhe, MENSAGEM_INDISPONIVEL, 502, undefined, true);
}

/** Traduz o `code` do ProblemDetail (RFC 9457) do PGCC em mensagem de tela. */
export function erroDoPgcc(
  status: number,
  corpo: { code?: string; title?: string; detail?: string; traceId?: string }
): ErroSenatran {
  const codigo = corpo.code;
  const tecnico =
    `PGCC HTTP ${status}` +
    (codigo ? ` ${codigo}` : "") +
    (corpo.detail || corpo.title ? `: ${corpo.detail || corpo.title}` : "") +
    (corpo.traceId ? ` (traceId ${corpo.traceId})` : "");

  if (codigo === "VEICULO_NAO_ENCONTRADO" || status === 404) {
    return new ErroSenatran(
      tecnico,
      "Veículo não encontrado na base oficial. Confira a placa. Seu crédito não foi utilizado.",
      404,
      codigo
    );
  }
  if (codigo?.startsWith("CONSENTIMENTO_") || codigo === "ERRO_CPF_NAO_INFORMADO") {
    // Não deveria ocorrer: o caso de uso é por legítimo interesse.
    return new ErroSenatran(
      tecnico,
      "Não foi possível autorizar esta consulta. Seu crédito não foi utilizado. Fale com o suporte.",
      502,
      codigo
    );
  }
  // 422 = hash recusado pelo PGCC; 5xx = falha temporária da base.
  if (status === 422) {
    return new ErroSenatran(tecnico, MENSAGEM_INDISPONIVEL, 502, codigo, false, true);
  }
  return new ErroSenatran(tecnico, MENSAGEM_INDISPONIVEL, 502, codigo, status >= 500);
}
