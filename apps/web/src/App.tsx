import { useEffect, useSyncExternalStore } from 'react';

import type { Sessao } from './sessao/sessao';
import { Entrar } from './telas/Entrar';
import { Painel } from './telas/Painel';

export function App({ sessao }: { sessao: Sessao }) {
  const estado = useSyncExternalStore(sessao.acompanhar, () => sessao.estado);
  useEffect(() => { void sessao.retomar(); }, [sessao]);

  if (estado.tipo === 'carregando') return <p className="carregando" aria-live="polite">Carregando…</p>;
  if (estado.tipo === 'fora') return <Entrar erro={estado.erro} onEntrar={(email, senha) => sessao.entrar(email, senha)} />;
  return <Painel conta={estado.conta} onSair={() => sessao.sair()} />;
}
