import { useEffect, useSyncExternalStore } from 'react';

import type { ApiDeAlunos } from './api/alunos';
import type { ApiDeCadastros } from './api/cadastros';
import type { ApiDoPiloto } from './api/piloto';
import type { Sessao } from './sessao/sessao';
import { Entrar } from './telas/Entrar';
import { Painel } from './telas/Painel';

export function App({ sessao, cadastros, piloto, alunos }: {
  sessao: Sessao; cadastros?: ApiDeCadastros; piloto?: ApiDoPiloto; alunos?: ApiDeAlunos;
}) {
  const estado = useSyncExternalStore(sessao.acompanhar, () => sessao.estado);
  useEffect(() => { void sessao.retomar(); }, [sessao]);

  if (estado.tipo === 'carregando') return <p className="carregando" aria-live="polite">Carregando…</p>;
  if (estado.tipo === 'fora') return <Entrar erro={estado.erro} onEntrar={(email, senha) => sessao.entrar(email, senha)} />;
  return <Painel conta={estado.conta} cadastros={cadastros} piloto={piloto} alunos={alunos} onSair={() => sessao.sair()} />;
}
