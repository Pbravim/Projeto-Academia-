import { useEffect, useRef, useState } from 'react';

import type { TreinoExercicioPrimitives } from '../../../domain/treinos/entities/TreinoExercicio';
import { DURACAO_AVISO_MS } from '../../sessao/hooks/useSeriesApagadas';

interface Remocao {
  id: string;
  nome: string;
  /** O treino como estava antes de o exercício sair. */
  antes: TreinoExercicioPrimitives[];
}

export type RemocaoPendente = Remocao & { falhou: boolean };

/** A última remoção de exercício, oferecida para desfazer por alguns segundos. Uma remoção nova toma o lugar da anterior. */
export function useRemocaoPendente(restaurar: (remocao: Remocao) => Promise<void>, onErro: (erro: unknown) => void) {
  const [pendente, setPendente] = useState<RemocaoPendente | null>(null);
  const relogio = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const restaurando = useRef(false);
  useEffect(() => () => clearTimeout(relogio.current), []);

  const mostrar = (remocao: RemocaoPendente) => {
    clearTimeout(relogio.current);
    setPendente(remocao);
    relogio.current = setTimeout(() => setPendente(null), DURACAO_AVISO_MS);
  };

  const desfazer = async () => {
    if (!pendente || restaurando.current) return;
    restaurando.current = true;
    clearTimeout(relogio.current);
    try {
      await restaurar(pendente);
      setPendente((atual) => (atual === pendente ? null : atual));
    } catch (erro) {
      onErro(erro);
      mostrar({ ...pendente, falhou: true });
    } finally {
      restaurando.current = false;
    }
  };

  return { pendente, registrar: (remocao: Remocao) => mostrar({ ...remocao, falhou: false }), desfazer };
}
