import { useEffect, useState, useSyncExternalStore } from 'react';

import type { ApiDeAlunos } from './api/alunos';
import type { ApiDeAvaliacoes } from './api/avaliacoes';
import type { ApiDeCadastros } from './api/cadastros';
import type { ApiDoPiloto } from './api/piloto';
import type { ApiDePrescricoes } from './api/prescricoes';
import type { ApiDeSenha } from './api/senha';
import type { Sessao } from './sessao/sessao';
import { EdicoesGuardadas } from './telas/avaliacoes/guardadas';
import { SessaoInterrompida } from './telas/avaliacoes/SessaoInterrompida';
import { Entrar } from './telas/Entrar';
import type { Armazenamento } from './telas/fichas/rascunhos';
import { Painel } from './telas/Painel';

export function App({ sessao, cadastros, piloto, alunos, prescricoes, rascunhos, avaliacoes, senha }: {
  sessao: Sessao; cadastros?: ApiDeCadastros; piloto?: ApiDoPiloto; alunos?: ApiDeAlunos;
  prescricoes?: ApiDePrescricoes; rascunhos?: Armazenamento; avaliacoes?: ApiDeAvaliacoes; senha?: ApiDeSenha;
}) {
  const estado = useSyncExternalStore(sessao.acompanhar, () => sessao.estado);
  useEffect(() => { void sessao.retomar(); }, [sessao]);
  const [guardadas] = useState(() => new EdicoesGuardadas());

  if (estado.tipo === 'carregando') return <p className="carregando" aria-live="polite">Carregando…</p>;
  if (estado.tipo === 'fora') {
    return (
      <>
        <SessaoInterrompida alunos={guardadas.pendentes()} />
        <Entrar erro={estado.erro} senha={senha} onEntrar={(email, digitada) => sessao.entrar(email, digitada)}
          onRetomar={sessao.podeRetomar ? () => sessao.retomar() : undefined} onDescartar={() => sessao.sair()} />
      </>
    );
  }
  return <Painel conta={estado.conta} cadastros={cadastros} piloto={piloto} alunos={alunos}
    prescricoes={prescricoes} rascunhos={rascunhos} avaliacoes={avaliacoes} guardadas={guardadas} onSair={() => sessao.sair()} />;
}
