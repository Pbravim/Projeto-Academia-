import { Logger } from '@nestjs/common';

import { ClienteChatCompletions } from './cliente-chat-completions';
import { configuracaoIaDoAmbiente, configuracaoIaIgnoradaEmTeste } from './configuracao-provedor-ia';
import { CodigosDeExercicio, mensagensDaAvaliacao, mensagensDaGeracao } from './pedido-chat-ia';
import type {
  PedidoAvaliacaoTreinoIa, PedidoGeracaoTreinoIa, PropostaTreinoGerada, ProvedorIaTreino, RelatorioAvaliacaoGerado, RespostaIa,
} from './provedor-ia-treino';
import { lerAvaliacao, lerGeracao } from './resposta-chat-ia';

/**
 * Adaptador real da porta de IA, para qualquer provedor que aceite "chat completions" no formato da
 * OpenAI (o DeepSeek, entre outros). Trocar de provedor é trocar as variáveis `IA_TREINO_*`.
 */
export class ProvedorIaTreinoChat implements ProvedorIaTreino {
  constructor(private readonly cliente: ClienteChatCompletions) {}

  async gerarTreino(pedido: PedidoGeracaoTreinoIa): Promise<RespostaIa<PropostaTreinoGerada>> {
    const codigos = new CodigosDeExercicio();
    const { instrucoes, dados } = mensagensDaGeracao(pedido, codigos);
    return lerGeracao(await this.cliente.completar(instrucoes, dados), pedido.tipo, pedido.maximoPerguntas, codigos);
  }

  async avaliarTreino(pedido: PedidoAvaliacaoTreinoIa): Promise<RespostaIa<RelatorioAvaliacaoGerado>> {
    const codigos = new CodigosDeExercicio();
    const { instrucoes, dados } = mensagensDaAvaliacao(pedido, codigos);
    return lerAvaliacao(await this.cliente.completar(instrucoes, dados), pedido.maximoPerguntas, codigos);
  }
}

/** O adaptador real se o ambiente o configura por completo; senão `semProvedor`, que responde 503. */
export function provedorIaDoAmbiente(semProvedor: ProvedorIaTreino, ambiente: NodeJS.ProcessEnv = process.env): ProvedorIaTreino {
  const leitura = configuracaoIaDoAmbiente(ambiente);
  // Texto fixo: nenhum valor das variáveis vai para o log.
  if (configuracaoIaIgnoradaEmTeste(ambiente)) {
    new Logger(ProvedorIaTreinoChat.name).warn('IA de treinos: as variáveis IA_TREINO_* estão preenchidas e são ignoradas em ambiente de teste.');
  }
  if (leitura.estado === 'completa') return new ProvedorIaTreinoChat(new ClienteChatCompletions(leitura.configuracao));
  if (leitura.estado === 'invalida') {
    new Logger(ProvedorIaTreinoChat.name).error(`IA de treinos indisponível (ver docs/producao.md): ${leitura.problemas.join('; ')}.`);
  }
  return semProvedor;
}
