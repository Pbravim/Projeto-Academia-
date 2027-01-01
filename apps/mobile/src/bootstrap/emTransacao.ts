import type { SessaoTreino } from '../domain/sessoes/entities/SessaoTreino';
import type { SessaoTreinoRepository } from '../domain/sessoes/repositories/SessaoTreinoRepository';
import type { TransactionPort } from '../domain/shared/ports/TransactionPort';

interface ComExecute {
  execute: (...args: never[]) => Promise<unknown>;
}

/**
 * Faz o caso de uso ler e gravar numa transação dele. Um comando solto entraria na transação que estivesse aberta
 * (a do sync) e sumiria se ela fosse desfeita. Só para quem não abre transação por conta própria nem espera a rede.
 */
export function emTransacao<U extends ComExecute>(database: TransactionPort, useCase: U): U {
  const executar = useCase.execute.bind(useCase);
  useCase.execute = ((...args: never[]) => database.withTransaction(() => executar(...args))) as U['execute'];
  return useCase;
}

/** O repositório de sessões com o `save` numa transação própria. */
export function salvandoEmTransacao(database: TransactionPort, repositorio: SessaoTreinoRepository): SessaoTreinoRepository {
  return Object.create(repositorio, {
    save: { value: (sessao: SessaoTreino) => database.withTransaction(() => repositorio.save(sessao)) },
  }) as SessaoTreinoRepository;
}
