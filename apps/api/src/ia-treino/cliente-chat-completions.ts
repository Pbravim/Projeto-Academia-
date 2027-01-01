import { setTimeout as pausar } from 'node:timers/promises';

import type { ConfiguracaoProvedorIa } from './configuracao-provedor-ia';

const MENSAGENS = {
  'chave-recusada': 'o provedor de IA recusou a chave de acesso',
  'sem-saldo': 'a conta no provedor de IA está sem saldo',
  limite: 'o provedor de IA recusou por limite de uso',
  indisponivel: 'o provedor de IA está indisponível',
  redirecionado: 'o endereço do provedor de IA redireciona para outro; corrija IA_TREINO_API_URL',
  'pedido-recusado': 'o provedor de IA recusou o pedido',
  'tempo-esgotado': 'o provedor de IA não respondeu no prazo',
  'resposta-ilegivel': 'o provedor de IA devolveu uma resposta ilegível',
  'resposta-incompleta': 'o provedor de IA não terminou a resposta',
} as const;

export type MotivoFalhaIa = keyof typeof MENSAGENS;

/**
 * Falha do provedor. A mensagem vai para o log do servidor, então é sempre um texto fixo mais o
 * status HTTP: nunca a chave, o que foi enviado, o corpo da resposta ou o erro original do `fetch`.
 */
export class FalhaProvedorIaError extends Error {
  constructor(readonly motivo: MotivoFalhaIa, status?: number) {
    super(status === undefined ? MENSAGENS[motivo] : `${MENSAGENS[motivo]} (HTTP ${status})`);
  }
}

/** Passam sozinhas: só nelas vale repetir o pedido. */
const TRANSITORIAS: ReadonlySet<MotivoFalhaIa> = new Set<MotivoFalhaIa>(['limite', 'indisponivel']);
const MAXIMO_TENTATIVAS = 2;
const ESPERA_PADRAO_MS = 1_000;
/** Se o provedor pede para esperar mais que isto, o personal tenta de novo depois. */
const ESPERA_MAXIMA_MS = 10_000;
/** Uma proposta completa tem poucas dezenas de KB. */
const MAXIMO_BYTES_RESPOSTA = 1_000_000;

function motivoDoStatus(status: number): MotivoFalhaIa {
  if (status >= 300 && status < 400) return 'redirecionado';
  if (status === 401 || status === 403) return 'chave-recusada';
  if (status === 402) return 'sem-saldo';
  if (status === 429) return 'limite';
  return status >= 500 || status === 408 ? 'indisponivel' : 'pedido-recusado';
}

function esperaPedida(resposta: Response): number | undefined {
  const segundos = resposta.headers.get('retry-after')?.trim() ?? '';
  return /^\d+$/.test(segundos) ? Number(segundos) * 1_000 : undefined;
}

async function corpoLimitado(resposta: Response): Promise<string> {
  const leitor = resposta.body?.getReader();
  if (!leitor) return '';
  const decodificador = new TextDecoder();
  let texto = '';
  let bytes = 0;
  for (let parte = await leitor.read(); !parte.done; parte = await leitor.read()) {
    bytes += parte.value.byteLength;
    if (bytes > MAXIMO_BYTES_RESPOSTA) {
      await leitor.cancel().catch(() => undefined);
      throw new FalhaProvedorIaError('resposta-ilegivel');
    }
    texto += decodificador.decode(parte.value, { stream: true });
  }
  return texto + decodificador.decode();
}

/** O texto da única escolha, só se o modelo terminou de escrever. */
function conteudoDaEscolha(corpo: string): string {
  let lido: { choices?: { finish_reason?: unknown; message?: { content?: unknown } }[] } | null;
  try {
    lido = JSON.parse(corpo);
  } catch {
    throw new FalhaProvedorIaError('resposta-ilegivel');
  }
  const escolha = Array.isArray(lido?.choices) ? lido.choices[0] : undefined;
  const fim = escolha?.finish_reason ?? 'stop';
  // Interrupção por falta de recursos no DeepSeek: é sobrecarga, não defeito da resposta.
  if (fim === 'insufficient_system_resource') throw new FalhaProvedorIaError('indisponivel');
  if (fim !== 'stop') throw new FalhaProvedorIaError('resposta-incompleta');
  const conteudo = escolha?.message?.content;
  if (typeof conteudo !== 'string' || !conteudo.trim()) throw new FalhaProvedorIaError('resposta-ilegivel');
  return conteudo;
}

/** Cliente mínimo do protocolo "chat completions" da OpenAI, com saída pedida em JSON. */
export class ClienteChatCompletions {
  // Campo privado de verdade: não aparece se o objeto for serializado ou inspecionado num log.
  readonly #configuracao: ConfiguracaoProvedorIa;

  constructor(configuracao: ConfiguracaoProvedorIa, private readonly esperaMs = ESPERA_PADRAO_MS) {
    this.#configuracao = configuracao;
  }

  /** Devolve o texto escrito pelo modelo. Toda falha sai como `FalhaProvedorIaError`. */
  async completar(instrucoes: string, dados: string): Promise<string> {
    const { modelo, maximoTokens, esforcoRaciocinio, tempoLimiteMs } = this.#configuracao;
    const corpo = JSON.stringify({
      model: modelo,
      messages: [{ role: 'system', content: instrucoes }, { role: 'user', content: dados }],
      response_format: { type: 'json_object' },
      stream: false,
      ...(maximoTokens === undefined ? {} : { max_tokens: maximoTokens }),
      ...(esforcoRaciocinio === undefined ? {} : { reasoning_effort: esforcoRaciocinio }),
    });
    const prazo = AbortSignal.timeout(tempoLimiteMs);
    try {
      return await this.comNovaTentativa(corpo, prazo);
    } catch (falha) {
      if (prazo.aborted) throw new FalhaProvedorIaError('tempo-esgotado');
      // O erro original (de rede) pode citar o endereço ou os cabeçalhos: não segue adiante.
      throw falha instanceof FalhaProvedorIaError ? falha : new FalhaProvedorIaError('indisponivel');
    }
  }

  private async comNovaTentativa(corpo: string, prazo: AbortSignal): Promise<string> {
    for (let tentativa = 1; ; tentativa += 1) {
      let espera = this.esperaMs;
      try {
        const resposta = await this.enviar(corpo, prazo);
        if (resposta.ok) return conteudoDaEscolha(await corpoLimitado(resposta));
        espera = esperaPedida(resposta) ?? espera;
        await resposta.body?.cancel().catch(() => undefined);
        throw new FalhaProvedorIaError(motivoDoStatus(resposta.status), resposta.status);
      } catch (falha) {
        const transitoria = !(falha instanceof FalhaProvedorIaError) || TRANSITORIAS.has(falha.motivo);
        if (prazo.aborted || !transitoria || tentativa >= MAXIMO_TENTATIVAS || espera > ESPERA_MAXIMA_MS) throw falha;
      }
      await pausar(espera, undefined, { signal: prazo });
    }
  }

  private enviar(corpo: string, prazo: AbortSignal): Promise<Response> {
    const { url, chave } = this.#configuracao;
    return fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${chave}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: corpo,
      // Seguir levaria os dados do aluno para outro endereço: o 3xx volta como resposta e vira erro de configuração.
      redirect: 'manual',
      signal: prazo,
    });
  }
}
