import type { PlanoPrescritoRecebido } from '@academia/contracts';
import { useCallback } from 'react';

import type { ApiDeAlunos } from '../../api/alunos';

import { type EstadoDaConsulta, useConsulta } from './consulta';

/**
 * A API não sabe qual plano o aluno adotou no aparelho: vale o publicado mais recentemente, que é o
 * primeiro da lista.
 */
export function LinhaDoPlano({ estado, onTentar }: { estado: EstadoDaConsulta<PlanoPrescritoRecebido[]>; onTentar: () => void }) {
  if (estado.falha) {
    return (
      <span className="linha-apoio" role="alert">
        Não foi possível consultar o plano. <button type="button" className="discreto" onClick={onTentar}>Tentar novamente</button>
      </span>
    );
  }
  if (!estado.dados) return <span className="linha-apoio" aria-live="polite">Consultando o plano…</span>;
  const [plano] = estado.dados;
  return <span className="linha-apoio">{plano ? `Plano publicado: ${plano.nome} (versão ${plano.versao})` : 'Nenhum plano publicado.'}</span>;
}

export function PlanoDoAluno({ api, vinculoId }: { api: ApiDeAlunos; vinculoId: string }) {
  const ler = useCallback(() => api.planos(vinculoId), [api, vinculoId]);
  const { estado, carregar } = useConsulta(ler);
  return <LinhaDoPlano estado={estado} onTentar={() => void carregar()} />;
}
