import type { TransactionPort } from '../../../domain/shared/ports/TransactionPort';
import { TreinoExercicio, type TreinoExercicioPrimitives } from '../../../domain/treinos/entities/TreinoExercicio';
import type { TreinoExercicioRepository } from '../../../domain/treinos/repositories/TreinoExercicioRepository';

interface Dependencies {
  treinoExercicioRepository: TreinoExercicioRepository;
  database: TransactionPort;
}

export interface DesfazerRemocaoInput {
  removidoId: string;
  /** Os exercícios do treino como estavam antes da remoção, o removido incluído. */
  antes: TreinoExercicioPrimitives[];
}

/** Devolve ao treino o exercício recém-removido, na posição, com a prescrição e no grupo em que estava. */
export class DesfazerRemocaoDoTreinoUseCase {
  constructor(private readonly dependencies: Dependencies) {}

  async execute({ removidoId, antes }: DesfazerRemocaoInput): Promise<void> {
    const removido = antes.find((item) => item.id === removidoId);
    if (!removido) return;
    const repositorio = this.dependencies.treinoExercicioRepository;

    await this.dependencies.database.withTransaction(async () => {
      // Já voltou por outro caminho (a pessoa o adicionou de novo): o que está lá vale.
      if (await repositorio.findByTreinoIdAndExercicioId(removido.treinoId, removido.exercicioId)) return;
      await repositorio.save(TreinoExercicio.restore(removido));

      const atuais = (await repositorio.listByTreinoId(removido.treinoId)).map((item) => item.toPrimitives());
      // Num bi-set, remover um desfez o grupo: o par volta a ele, se não entrou em outro nesse meio-tempo.
      const grupo = removido.grupoId ? antes.filter(({ grupoId }) => grupoId === removido.grupoId) : [];
      const par = grupo.length === 2 ? atuais.find(({ id }) => id !== removidoId && grupo.some((item) => item.id === id)) : undefined;
      if (par?.grupoId === null) await repositorio.updateMetodoGrupo(par.id, par.metodo, removido.grupoId);
      // Ninguém mais no grupo (o par entrou em outro): ele volta solto, não num grupo só dele.
      else if (removido.grupoId && !atuais.some(({ id, grupoId }) => id !== removidoId && grupoId === removido.grupoId)) {
        await repositorio.updateMetodoGrupo(removidoId, removido.metodo, null);
      }

      // Ele volta ao lugar em que estava; os outros ficam na ordem de agora.
      const ids = atuais.map(({ id }) => id).filter((id) => id !== removidoId);
      ids.splice(antes.filter(({ id, ordem }) => ordem < removido.ordem && ids.includes(id)).length, 0, removidoId);
      for (const [indice, id] of ids.entries()) await repositorio.updateOrdem(id, indice + 1);
    });
  }
}
