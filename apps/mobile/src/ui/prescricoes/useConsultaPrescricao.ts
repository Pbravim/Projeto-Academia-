import { useEffect, useState } from 'react';

type Resultado<T> = { estado: 'carregando' } | { estado: 'erro' } | { estado: 'pronto'; dados: T };

export function useConsultaPrescricao<T>(consultar: () => Promise<T>) {
  const [resultado, setResultado] = useState<Resultado<T>>({ estado: 'carregando' });
  const [tentativa, setTentativa] = useState(0);
  useEffect(() => {
    let atual = true;
    setResultado({ estado: 'carregando' });
    void consultar().then(
      (dados) => { if (atual) setResultado({ estado: 'pronto', dados }); },
      () => { if (atual) setResultado({ estado: 'erro' }); },
    );
    return () => { atual = false; };
  }, [consultar, tentativa]);
  return { resultado, recarregar: () => setTentativa((valor) => valor + 1) };
}
