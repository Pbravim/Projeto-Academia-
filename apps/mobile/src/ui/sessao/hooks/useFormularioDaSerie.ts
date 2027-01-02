import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { TextInput } from 'react-native';

import type { SerieComSegmentos } from '../../../application/sessoes/use-cases/GetSessaoDetalheUseCase';
import { cargaDeReferencia, repsDeReferencia } from '../../../domain/progressao/sessoesAnteriores';
import type { SessaoExercicioPrimitives } from '../../../domain/sessoes/entities/SessaoExercicio';
import type { AppLocale } from '../../shared/i18n/core';
import { ModoDeEntradaContext } from '../components/ModoDeEntradaContext';
import { SessaoProgressaoContext } from '../components/SessaoProgressaoContext';
import * as form from '../estadoDoFormulario';
import type { TipoDeRegistro } from '../formularioDaSerie';
import { aplicarPasso, type CampoDoPasso, paraPassos, paraSeletor } from '../passosDoFormulario';
import { aceitaCargaOpcional } from '../valoresDoFormulario';

type Mudanca = (estado: form.EstadoDoFormulario) => form.EstadoDoFormulario;

/** As ações da tela sobre o estado; estáveis entre renderizações (o seletor rolante depende disso). */
function criarAcoes(aplicar: (mudanca: Mudanca) => void, soRepeticoes: boolean) {
  /** Os botões "±kg" do seletor (um número) ou o − e + de um campo, no modo "passos". */
  function passo(delta: number): void;
  function passo(campo: CampoDoPasso, direcao: 1 | -1): void;
  function passo(alvo: number | CampoDoPasso, direcao: 1 | -1 = 1): void {
    aplicar((e) => (typeof alvo === 'number' ? form.passo(e, alvo) : aplicarPasso(e, soRepeticoes && alvo === 'reps' ? 'repsSo' : alvo, direcao)));
  }
  return {
    passo,
    mudar: (campo: form.CampoDigitavel, texto: string) => aplicar((e) => form.mudar(e, campo, texto)),
    rolarCarga: (indice: number) => aplicar((e) => form.rolarCarga(e, indice)),
    rolarReps: (indice: number) => aplicar((e) => form.rolarReps(e, indice)),
    usarTexto: (campo: form.CampoComSeletor) => aplicar((e) => form.usarTexto(e, campo)),
    usarSeletor: (campo: form.CampoComSeletor) => aplicar((e) => form.usarSeletor(e, campo)),
    usar: (sugestao: form.SugestaoUsada) => aplicar((e) => form.usar(e, sugestao)),
    marcarCargaEnviada: (registradas: number) => aplicar((e) => form.marcarCargaEnviada(e, registradas)),
    envioFalhou: () => aplicar(form.envioFalhou),
  };
}

/** O estado do formulário de série de um exercício, mais o que o histórico preenche nele. */
export function useFormularioDaSerie(
  exercicio: SessaoExercicioPrimitives, series: SerieComSegmentos[], locale: AppLocale,
) {
  const tipo = exercicio.trackingTypeSnapshot as TipoDeRegistro;
  const cargaEhOpcional = aceitaCargaOpcional(exercicio);
  const historicoDoExercicio = useContext(SessaoProgressaoContext)?.get(exercicio.id);
  const historico = historicoDoExercicio ?? [];
  const cargaProposta = form.cargaPropostaDe(exercicio, series, historico);
  const modo = useContext(ModoDeEntradaContext);
  const noModo = (e: form.EstadoDoFormulario) =>
    (modo === 'passos' ? paraPassos(e, { locale, cargaOpcional: cargaEhOpcional }) : paraSeletor(e));
  const inicial = () => noModo(form.iniciar(exercicio, series, historico, locale));

  const [estado, setEstado] = useState(inicial);
  // "Só repetições" tem um campo próprio, e o − e + dele chega como `reps`.
  const acoes = useMemo(() => criarAcoes(setEstado, tipo === 'reps_only'), [tipo]);
  const campoCargaRef = useRef<TextInput>(null);

  // A ordem dos efeitos importa: primeiro reinicia, depois o histórico preenche.
  useEffect(() => {
    setEstado(inicial());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só a troca de exercício reinicia; série nova ou histórico não apagam o digitado
  }, [exercicio.id]);

  useEffect(() => {
    setEstado(noModo);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `noModo` só depende do que está listado
  }, [modo, locale, cargaEhOpcional, exercicio.id]);

  const cargaReferencia = useMemo(
    () => (tipo === 'reps_load' && exercicio.cargaPadrao == null && historicoDoExercicio
      ? cargaDeReferencia(historicoDoExercicio, series.length)
      : null),
    [tipo, exercicio.cargaPadrao, historicoDoExercicio, series.length],
  );
  useEffect(() => {
    setEstado((e) => form.aoChegarCargaDoHistorico(e, cargaReferencia));
  }, [cargaReferencia, exercicio.id]);

  useEffect(() => {
    if (cargaEhOpcional) setEstado((e) => form.aoMudarSeries(e, cargaProposta, series.length, locale));
  }, [cargaEhOpcional, cargaProposta, series.length, exercicio.id, locale]);

  const repsReferencia = useMemo(
    () => (tipo === 'reps_load' && historicoDoExercicio ? repsDeReferencia(historicoDoExercicio, series.length) : null),
    [tipo, historicoDoExercicio, series.length],
  );
  useEffect(() => {
    setEstado((e) => form.aoChegarRepsDoHistorico(e, repsReferencia));
  }, [repsReferencia, exercicio.id]);

  return {
    ...acoes,
    estado,
    cargaEhOpcional,
    historico,
    campoCargaRef,
    /** Carga que não vale: mostra o erro no campo e leva o foco até ele, que pode estar fora da tela. */
    mostrarCargaInvalida: (mensagem: string) => {
      setEstado((e) => form.comErroDeCarga(e, mensagem));
      campoCargaRef.current?.focus();
    },
    valoresDigitados: () => form.valoresDigitados(estado, tipo, cargaEhOpcional),
  };
}
