import { useEffect, useRef, useSyncExternalStore } from 'react';

import { type FonteDaSituacaoDoPersonal, SEM_PERSONAL } from '../../application/prescricoes/SituacaoDoPersonal';

const semFonte = () => () => undefined;
const semPersonal = () => SEM_PERSONAL;

/**
 * Situação do personal para a tela aberta. Confere de novo ao entrar na Sessão ou nos Treinos;
 * vindo do Perfil, sem esperar o intervalo: é lá que um vínculo é encerrado.
 */
export function useSituacaoDoPersonal(fonte: FonteDaSituacaoDoPersonal | undefined, modulo: string) {
  const situacao = useSyncExternalStore(fonte?.acompanhar ?? semFonte, fonte?.atual ?? semPersonal);
  const anterior = useRef(modulo);
  useEffect(() => {
    const veioDoPerfil = anterior.current === 'perfil';
    anterior.current = modulo;
    if (modulo === 'sessao' || modulo === 'treinos') void fonte?.atualizar(veioDoPerfil);
  }, [fonte, modulo]);
  return situacao;
}
