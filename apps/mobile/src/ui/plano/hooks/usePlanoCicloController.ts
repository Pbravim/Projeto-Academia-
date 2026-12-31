import { useCallback, useEffect, useRef, useState } from 'react';

import type { AplicarBlocoDoDiaUseCase } from '../../../application/plano/use-cases/AplicarBlocoDoDiaUseCase';
import type { GerarRelatorioDoCicloUseCase } from '../../../application/plano/use-cases/GerarRelatorioDoCicloUseCase';
import type { SalvarPlanoUseCase } from '../../../application/plano/use-cases/SalvarPlanoUseCase';
import type { SetDiaDoBlocoUseCase } from '../../../application/plano/use-cases/SetDiaDoBlocoUseCase';
import type { Plano, PosicaoNoPlano } from '../../../domain/plano/entities/Plano';
import type { PlanoRepository } from '../../../domain/plano/repositories/PlanoRepository';
import type { PlanoSemanal } from '../../../domain/plano/repositories/PlanoSemanalRepository';
import { diasParaGravar, paraEstrutura,type RascunhoPlano } from '../presenters/rascunhoPlano';

export interface PlanoCicloDependencies {
  planoRepository: Pick<PlanoRepository, 'getAtivo' | 'getSemanaDoBloco'>;
  aplicarBlocoDoDia: Pick<AplicarBlocoDoDiaUseCase, 'execute'>;
  salvarPlano: Pick<SalvarPlanoUseCase, 'execute'>;
  setDiaDoBloco: Pick<SetDiaDoBlocoUseCase, 'execute'>;
  /** Avisa quando o plano em uso muda por fora desta tela (plano do personal adotado, plano anterior de volta). */
  acompanharPlano?: (ouvinte: () => void) => () => void;
  /** Ausente = editor sem o relatório do ciclo. */
  relatorioDoCiclo?: Pick<GerarRelatorioDoCicloUseCase, 'execute'>;
}

export interface PlanoCicloState {
  plano: Plano | null;
  posicao: PosicaoNoPlano | null;
  reload: () => Promise<void>;
  /** Plano e a semana modelo de cada bloco, para abrir o editor. */
  carregarParaEdicao: () => Promise<{ plano: Plano; semanas: Record<string, PlanoSemanal> } | null>;
  salvar: (rascunho: RascunhoPlano) => Promise<void>;
}

/**
 * Estado do ciclo (bloco e semana de hoje) e as ações do editor de plano.
 * `onSemanaMudou` avisa quem mostra o Plano da Semana de que ele foi trocado
 * (virada de bloco ou plano salvo).
 */
export function usePlanoCicloController(deps: PlanoCicloDependencies, onSemanaMudou: () => void): PlanoCicloState {
  const [plano, setPlano] = useState<Plano | null>(null);
  const [posicao, setPosicao] = useState<PosicaoNoPlano | null>(null);
  const carga = useRef(0);
  const avisar = useRef(onSemanaMudou);
  useEffect(() => { avisar.current = onSemanaMudou; }, [onSemanaMudou]);

  const reload = useCallback(async () => {
    const atual = ++carga.current;
    try {
      const resultado = await deps.aplicarBlocoDoDia.execute();
      const salvo = await deps.planoRepository.getAtivo();
      if (atual !== carga.current) return;
      setPlano(salvo);
      setPosicao(resultado?.posicao ?? null);
      if (resultado?.trocouDeBloco) avisar.current();
    } catch {
      // Sem o ciclo, o Plano da Semana continua funcionando como sempre.
      if (atual === carga.current) { setPlano(null); setPosicao(null); }
    }
  }, [deps]);

  useEffect(() => {
    void reload();
    return () => { carga.current += 1; };
  }, [reload]);

  const acompanharPlano = (deps as PlanoCicloDependencies | undefined)?.acompanharPlano;
  useEffect(() => acompanharPlano?.(() => { void reload(); }), [acompanharPlano, reload]);

  const carregarParaEdicao = useCallback(async () => {
    const atual = await deps.planoRepository.getAtivo();
    if (!atual) return null;
    const semanas: Record<string, PlanoSemanal> = {};
    for (const bloco of atual.blocos) semanas[bloco.id] = await deps.planoRepository.getSemanaDoBloco(bloco.id);
    return { plano: atual, semanas };
  }, [deps]);

  const salvar = useCallback(async (rascunho: RascunhoPlano) => {
    const { plano: salvo } = await deps.salvarPlano.execute(paraEstrutura(rascunho));
    for (const { blocoId, dia, treinoId } of diasParaGravar(rascunho, salvo)) {
      await deps.setDiaDoBloco.execute(blocoId, dia, treinoId);
    }
    await reload();
    avisar.current();
  }, [deps, reload]);

  return { plano, posicao, reload, carregarParaEdicao, salvar };
}
