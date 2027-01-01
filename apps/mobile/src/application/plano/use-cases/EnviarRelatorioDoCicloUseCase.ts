import type { CompartilhamentoRelatorioCiclo, EnviarRelatorioCiclo } from '@academia/contracts';

import type { RelatorioDoCiclo } from '../../../domain/plano/relatorioDoCiclo';
import { acompanhamentoSomenteLeitura } from '../../../infrastructure/vinculos-acompanhamento/recusaVinculoEmConsulta';
import { copiaDoRelatorioDoCiclo } from '../copiaDoRelatorioDoCiclo';
import type { RecusasDoEnvioDoRelatorio } from '../RecusasDoEnvioDoRelatorio';

export interface EnviarRelatorioDoCicloDependencies {
  relatorio: { execute(): Promise<RelatorioDoCiclo | null> };
  /** A conta que está usando o app; muda quando o aluno troca de conta. */
  conta: () => string | null;
  /** O plano do personal que está em uso nesta conta; `null` quando o plano em uso é do próprio aluno. */
  planoEmUso: () => Promise<{ prescritoId: string; versao: number } | null>;
  /** Os planos publicados para esta conta: dizem de qual vínculo é o plano em uso. */
  planosRecebidos: () => Promise<readonly { id: string; vinculoId: string }[]>;
  api: {
    compartilhamento(vinculoId: string): Promise<CompartilhamentoRelatorioCiclo>;
    enviar(vinculoId: string, copia: EnviarRelatorioCiclo): Promise<{ atualizadoEm: string }>;
  };
  /** Guarda se o vínculo está só para leitura, para o cartão dele avisar o aluno. */
  recusas?: Pick<RecusasDoEnvioDoRelatorio, 'registrar'>;
}

export type ResultadoDoEnvio = 'enviado' | 'sem-plano-do-personal' | 'desligado' | 'sem-relatorio' | 'nao-cabe' | 'mudou' | 'somente-leitura';

/**
 * Manda ao personal a cópia do relatório do ciclo em uso. Só vai o ciclo de um plano que esse
 * personal publicou, e só com o compartilhamento ligado pelo aluno naquele vínculo. Falha de rede
 * sobe para quem chamou, que decide ignorar (o envio se repete na próxima abertura do relatório).
 */
export class EnviarRelatorioDoCicloUseCase {
  constructor(private readonly deps: EnviarRelatorioDoCicloDependencies) {}

  async execute(): Promise<ResultadoDoEnvio> {
    const conta = this.deps.conta();
    const emUso = conta ? await this.deps.planoEmUso() : null;
    if (!emUso) return 'sem-plano-do-personal';
    const publicado = (await this.deps.planosRecebidos()).find((plano) => plano.id === emUso.prescritoId);
    if (!publicado) return 'sem-plano-do-personal';
    // Confere a escolha antes de montar a cópia: desligado, nada sai do aparelho.
    if (!(await this.deps.api.compartilhamento(publicado.vinculoId)).compartilhando) return 'desligado';
    const relatorio = await this.deps.relatorio.execute();
    // As consultas acima passam pela rede: se nesse meio o aluno trocou de plano ou de conta, o
    // relatório montado já é de outra coisa e não pode sair com o nome deste plano.
    const agora = await this.deps.planoEmUso();
    if (this.deps.conta() !== conta || agora?.prescritoId !== emUso.prescritoId || agora.versao !== emUso.versao) return 'mudou';
    if (!relatorio) return 'sem-relatorio';
    const copia = copiaDoRelatorioDoCiclo(relatorio, emUso.prescritoId, emUso.versao);
    if (!copia) return 'nao-cabe';
    try {
      await this.deps.api.enviar(publicado.vinculoId, copia);
    } catch (erro) {
      if (!acompanhamentoSomenteLeitura(erro)) throw erro;
      this.deps.recusas?.registrar(publicado.vinculoId, true);
      return 'somente-leitura';
    }
    this.deps.recusas?.registrar(publicado.vinculoId, false);
    return 'enviado';
  }
}
