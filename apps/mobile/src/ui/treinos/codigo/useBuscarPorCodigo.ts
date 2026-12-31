import { useCallback, useEffect, useRef, useState } from 'react';

import { formatarCodigo, normalizarCodigo } from '../../../domain/treinos/codigo/codigoTreino';

import { chaveDoErroDeCodigo } from './mensagemDoErro';
import type { CodigosTreinoDaTela } from './tipos';
import { useContaConectada } from './useContaConectada';

const exibir = (codigo: string) => {
  const normalizado = normalizarCodigo(codigo);
  return normalizado ? formatarCodigo(normalizado) : codigo;
};

/** Campo "Tenho um código": busca o documento e o entrega à importação. */
export function useBuscarPorCodigo(
  deps: CodigosTreinoDaTela,
  onDocumento: (conteudo: string) => unknown,
  codigoInicial?: string,
) {
  const contaId = useContaConectada(deps);
  const [codigo, setCodigo] = useState(() => (codigoInicial ? exibir(codigoInicial) : ''));
  const [erro, setErro] = useState<string | null>(null);
  const [buscando, setBuscando] = useState(false);
  const emCurso = useRef(false);
  const buscouDoLink = useRef(false);

  const onChangeCodigo = (texto: string) => {
    setCodigo(texto);
    setErro(null);
  };

  const buscarTexto = useCallback(async (texto: string) => {
    if (emCurso.current) return;
    emCurso.current = true;
    setBuscando(true);
    setErro(null);
    try {
      await onDocumento(await deps.codigos.buscar(texto));
    } catch (falha) {
      setErro(chaveDoErroDeCodigo(falha));
    } finally {
      emCurso.current = false;
      setBuscando(false);
    }
  }, [deps.codigos, onDocumento]);

  // Link aberto: busca assim que há conta, uma vez só.
  useEffect(() => {
    if (!codigoInicial || !contaId || buscouDoLink.current) return;
    buscouDoLink.current = true;
    // O que está no campo, que pode ter sido corrigido enquanto se entrava na conta.
    if (codigo.trim()) void buscarTexto(codigo);
  }, [codigoInicial, contaId, codigo, buscarTexto]);

  return { codigo, erro, buscando, conectado: contaId !== null, onChangeCodigo, buscar: () => buscarTexto(codigo) };
}
