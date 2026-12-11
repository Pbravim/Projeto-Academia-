import type { Avaliacao, SalvarAvaliacao } from '@academia/contracts';
import { useRef, useState } from 'react';

import { generateId } from '../../shared/utils/generateId';

import { buscarAvaliacao, type ControleAvaliacao, ehConflito } from './controleAvaliacao';

/**
 * Correção de avaliação publicada (#93): revisão de base, chave de idempotência da tentativa
 * e recuperação de conflito quando outra correção foi publicada antes.
 */
export function useCorrecaoAvaliacao(controle: ControleAvaliacao, { avaliacao, aoConflito }: {
  avaliacao?: Avaliacao;
  /** Chamado num 409: com a avaliação recarregada, ou sem ela se não foi possível recarregar. */
  aoConflito: (atualizada?: Avaliacao) => void;
}) {
  const [revisaoBase, setRevisaoBase] = useState(() => avaliacao?.revisao ?? 1);
  const tentativaId = useRef(generateId());

  /** Uma edição nova é outra tentativa: o servidor não pode confundi-la com um reenvio. */
  function renovarTentativa() {
    tentativaId.current = generateId();
  }

  async function corrigir(dados: SalvarAvaliacao) {
    const { data: _dataOriginal, ...camposEditaveis } = dados;
    const corrigida = await controle.api.corrigir(controle.vinculoId, controle.id, {
      ...camposEditaveis, revisaoBase, tentativaId: tentativaId.current,
    });
    controle.onPublicar(corrigida);
  }

  async function recarregarAposConflito() {
    try {
      const atualizada = await buscarAvaliacao(controle);
      if (atualizada) {
        setRevisaoBase(atualizada.revisao);
        renovarTentativa();
        aoConflito(atualizada);
        controle.setEstado('erroConflitoCorrigir');
        return;
      }
    } catch { /* Abaixo mantemos os dados e evitamos tratar o conflito como sucesso. */ }
    aoConflito();
    controle.setEstado('erroRecarregarConflito');
  }

  async function falhou(erro: unknown) {
    if (ehConflito(erro)) await recarregarAposConflito();
    else controle.setEstado('erroCorrigir');
  }

  return { renovarTentativa, corrigir, falhou };
}
