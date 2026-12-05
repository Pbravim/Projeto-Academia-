import { useCallback, useEffect, useRef, useState } from 'react';
import { Linking } from 'react-native';

import { convitePendenteStore, tokenDoLink } from '../../infrastructure/convites-acompanhamento/ConvitePendenteStore';

export function useConvitePendente() {
  const sequence = useRef(0);
  const storage = useRef(Promise.resolve());
  const [convite, setConvite] = useState<{ token: string; id: number } | null>(null);

  const persistir = useCallback((operacao: () => Promise<void>) => {
    storage.current = storage.current.then(operacao).catch(() => undefined);
  }, []);

  useEffect(() => {
    let ativo = true;
    let recebeuLink = false;
    const abrir = (token: string) => {
      sequence.current += 1;
      setConvite({ token, id: sequence.current });
    };
    const receber = (url: string | null) => {
      const token = tokenDoLink(url);
      if (!token) return;
      recebeuLink = true;
      persistir(() => convitePendenteStore.salvar(token));
      abrir(token);
    };
    const subscription = Linking.addEventListener('url', ({ url }) => receber(url));
    const carregar = async () => {
      const url = await Linking.getInitialURL().catch(() => null);
      if (!ativo || recebeuLink) return;
      receber(url);
      if (recebeuLink) return;
      persistir(async () => {
        const salvo = await convitePendenteStore.carregar();
        if (ativo && !recebeuLink && salvo) abrir(salvo);
      });
    };
    void carregar().catch(() => undefined);
    return () => { ativo = false; subscription.remove(); };
  }, [persistir]);

  const descartar = useCallback((id: number) => {
    if (sequence.current !== id) return;
    persistir(() => convitePendenteStore.descartar());
  }, [persistir]);

  const guardarEspera = useCallback((id: number, token: string, expiraEm: string) => {
    if (sequence.current !== id) return;
    persistir(() => convitePendenteStore.salvarEspera(token, expiraEm));
  }, [persistir]);

  const fechar = (id: number, preservar: boolean) => {
    if (sequence.current !== id) return;
    if (!preservar) descartar(id);
    sequence.current += 1;
    setConvite(null);
  };

  return { convite, descartar, fechar, guardarEspera };
}
