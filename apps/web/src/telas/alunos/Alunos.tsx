import type { RegistroVinculoAcompanhamento } from '@academia/contracts';
import { useCallback, useState } from 'react';

import type { ApiDeAlunos } from '../../api/alunos';
import type { Montagem } from '../fichas/montagem';

import { useConsulta } from './consulta';
import { ListaDeAlunos } from './ListaDeAlunos';
import { PlanoDoAluno } from './PlanoDoAluno';
import { ResumoDoAluno } from './ResumoDoAluno';

export function Alunos({ api, montagem }: { api: ApiDeAlunos; montagem?: Montagem }) {
  const ler = useCallback(() => api.vinculos(), [api]);
  const { estado, carregar } = useConsulta(ler);
  const [aberto, setAberto] = useState<RegistroVinculoAcompanhamento | null>(null);

  if (aberto) return <ResumoDoAluno key={aberto.id} api={api} vinculo={aberto} montagem={montagem} onVoltar={() => setAberto(null)} />;
  return (
    <ListaDeAlunos estado={estado} onAtualizar={() => void carregar()} onAbrir={setAberto}
      plano={(vinculoId) => <PlanoDoAluno api={api} vinculoId={vinculoId} />} />
  );
}
