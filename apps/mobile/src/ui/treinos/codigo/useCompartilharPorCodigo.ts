import type { CodigoTreino } from '@academia/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';

import { CodigoTreinoError } from '../../../domain/treinos/codigo/CodigoTreinoError';

import { chaveDoErroDeCodigo } from './mensagemDoErro';
import type { CodigosTreinoDaTela } from './tipos';

/** Gerar um código para o treino e acompanhar os ativos da conta. */
export function useCompartilharPorCodigo(treinoId: string, codigos: CodigosTreinoDaTela['codigos']) {
  const [gerado, setGerado] = useState<CodigoTreino | null>(null);
  const [ativos, setAtivos] = useState<CodigoTreino[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const emCurso = useRef(false);

  const executar = useCallback(async (operacao: () => Promise<void>) => {
    if (emCurso.current) return;
    emCurso.current = true;
    setOcupado(true);
    setErro(null);
    try {
      await operacao();
    } catch (falha) {
      setErro(chaveDoErroDeCodigo(falha));
    } finally {
      emCurso.current = false;
      setOcupado(false);
    }
  }, []);

  const recarregar = useCallback(
    () => executar(async () => { setAtivos(await codigos.listar()); }),
    [codigos, executar],
  );

  useEffect(() => { void recarregar(); }, [recarregar]);

  const gerar = () => executar(async () => {
    const novo = await codigos.gerar(treinoId);
    setGerado(novo);
    setAtivos((atuais) => atuais && [novo, ...atuais]);
  });

  const retirar = (codigo: string) => {
    setAtivos((atuais) => atuais && atuais.filter((item) => item.codigo !== codigo));
    setGerado((atual) => (atual?.codigo === codigo ? null : atual));
  };

  const cancelar = (codigo: string) => executar(async () => {
    try {
      await codigos.cancelar(codigo);
    } catch (falha) {
      // Já vencido ou cancelado em outro aparelho: sai da lista do mesmo jeito.
      if (falha instanceof CodigoTreinoError && falha.motivo === 'nao_encontrado') retirar(codigo);
      throw falha;
    }
    retirar(codigo);
  });

  return { gerado, ativos, erro, ocupado, gerar, cancelar, recarregar };
}
