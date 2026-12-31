import type { RegistroVinculoAcompanhamento } from '@academia/contracts';

import type { ApiDeAlunos } from '../../api/alunos';

import { BlocoAvaliacoes } from './BlocoAvaliacoes';
import { BlocoPlano } from './BlocoPlano';
import { BlocoRelatorio } from './BlocoRelatorio';
import { BlocoSessoes } from './BlocoSessoes';
import { formatarData, nomeDoAluno } from './formato';

/** Cada bloco consulta por conta própria: a recusa ou a falha de um não derruba os outros. */
export function ResumoDoAluno({ api, vinculo, onVoltar }: { api: ApiDeAlunos; vinculo: RegistroVinculoAcompanhamento; onVoltar: () => void }) {
  return (
    <div className="resumo">
      <button type="button" className="discreto" onClick={onVoltar}>← Alunos</button>
      <div>
        <h2>{nomeDoAluno(vinculo)}</h2>
        <p className="apoio">Início · {formatarData(vinculo.iniciadoEm)}. Somente leitura.</p>
      </div>
      <BlocoSessoes api={api} vinculoId={vinculo.id} />
      <BlocoRelatorio api={api} vinculoId={vinculo.id} />
      <BlocoAvaliacoes api={api} vinculoId={vinculo.id} />
      <BlocoPlano api={api} vinculoId={vinculo.id} />
    </div>
  );
}
