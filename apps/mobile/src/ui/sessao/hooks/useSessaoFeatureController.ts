import { useCallback, useEffect, useRef, useState } from 'react';

import { SessaoJaAtivaError } from '../../../application/sessoes/errors/SessaoJaAtivaError';
import { TreinoSemExerciciosError } from '../../../application/sessoes/errors/TreinoSemExerciciosError';
import type { DecisaoFinalizacao } from '../../../application/sessoes/use-cases/GetDecisaoFinalizacaoUseCase';
import type { GetSessaoAtivaUseCase } from '../../../application/sessoes/use-cases/GetSessaoAtivaUseCase';
import type { SessaoDetalhe } from '../../../application/sessoes/use-cases/GetSessaoDetalheUseCase';
import type { IniciarSessaoLivreUseCase } from '../../../application/sessoes/use-cases/IniciarSessaoLivreUseCase';
import type { IniciarSessaoUseCase } from '../../../application/sessoes/use-cases/IniciarSessaoUseCase';
import type { SugerirTreinoUseCase, SugestaoTreino } from '../../../application/sessoes/use-cases/SugerirTreinoUseCase';
import type { ListTreinoExerciciosUseCase } from '../../../application/treinos/use-cases/ListTreinoExerciciosUseCase';
import type { ListTreinosUseCase } from '../../../application/treinos/use-cases/ListTreinosUseCase';
import type { SessaoTreinoPrimitives } from '../../../domain/sessoes/entities/SessaoTreino';
import type { TreinoPrimitives } from '../../../domain/treinos/entities/Treino';
import type { AppLogger } from '../../../infrastructure/logging/AppLogger';
import { translate, useLocale } from '../../shared/i18n';
import { formatShortDate } from '../../shared/i18n/formatters';
import { useTabActive } from '../../shared/tabActivity';

type SessaoView = 'loading' | 'inicio' | 'ativa' | 'resumo' | 'decisao';

export interface SessaoFeatureControllerDependencies {
  getSessaoAtiva: GetSessaoAtivaUseCase;
  iniciarSessao: IniciarSessaoUseCase;
  iniciarSessaoLivre: IniciarSessaoLivreUseCase;
  sugerirTreino: SugerirTreinoUseCase;
  listTreinos: ListTreinosUseCase;
  listTreinoExercicios: ListTreinoExerciciosUseCase;
  onTreinosSincronizados: (listener: () => void) => () => void;
  /** O treino em andamento é de quem está usando o app: avisa quando a conta muda, para conferir de novo. */
  aoMudarConta?: (ouvinte: () => void) => () => void;
  logger: AppLogger;
}

export interface SessaoFeatureControllerState {
  view: SessaoView;
  sessaoAtiva: SessaoTreinoPrimitives | null;
  sessaoResumo: SessaoDetalhe | null;
  decisaoPendente: DecisaoFinalizacao | null;
  treinos: TreinoPrimitives[];
  treinosComExercicios: Set<string>;
  sugestao: SugestaoTreino | null;
  errorMessage: string | null;
  isIniciando: boolean;
  onIniciarSessao: (treinoId: string) => Promise<void>;
  onIniciarLivre: () => Promise<void>;
  onSessaoFinalizada: (detalhe: SessaoDetalhe, decisao: DecisaoFinalizacao) => void;
  onSessaoCancelada: () => void;
  onFecharResumo: () => void;
  onDecisaoConcluida: () => void;
  /** Uma sessão começou por outro caminho (ficha do personal) com esta aba já aberta. */
  onSessaoIniciadaFora?: () => void;
}

export function useSessaoFeatureController(
  dependencies: SessaoFeatureControllerDependencies
): SessaoFeatureControllerState {
  const locale = useLocale();
  const [view, setView] = useState<SessaoView>('loading');
  const [sessaoAtiva, setSessaoAtiva] = useState<SessaoTreinoPrimitives | null>(null);
  const [sessaoResumo, setSessaoResumo] = useState<SessaoDetalhe | null>(null);
  const [decisaoPendente, setDecisaoPendente] = useState<DecisaoFinalizacao | null>(null);
  const [treinos, setTreinos] = useState<TreinoPrimitives[]>([]);
  const [treinosComExercicios, setTreinosComExercicios] = useState<Set<string>>(new Set());
  const [sugestao, setSugestao] = useState<SugestaoTreino | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isIniciando, setIsIniciando] = useState(false);
  const leitura = useRef(0);

  const carregarOpcoesTreino = useCallback(async () => {
    const atual = ++leitura.current;
    try {
      const [listaTreinos, sugestaoResult] = await Promise.all([
        dependencies.listTreinos.execute(),
        dependencies.sugerirTreino.execute(),
      ]);
      const treinosAtivos = listaTreinos.filter((treino) => !treino.arquivado);
      const exerciciosPorTreino = await Promise.all(
        treinosAtivos.map((treino) => dependencies.listTreinoExercicios.execute(treino.id))
      );
      if (atual !== leitura.current) return;
      setTreinos(treinosAtivos);
      setSugestao(sugestaoResult);
      setTreinosComExercicios(new Set(
        treinosAtivos.filter((_, i) => exerciciosPorTreino[i].length > 0).map((treino) => treino.id)
      ));
    } catch (error) {
      dependencies.logger.error('sessao_feature.check_failed', error);
    }
  }, [dependencies]);

  useEffect(() => dependencies.onTreinosSincronizados(() => { void carregarOpcoesTreino(); }),
    [dependencies, carregarOpcoesTreino]);

  useEffect(() => {
    void checkSessaoAtiva();
    // Troca de conta: o treino na tela era de outra pessoa (ou o desta conta acabou de voltar).
    return dependencies.aoMudarConta?.(() => { void checkSessaoAtiva(); });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- checkSessaoAtiva é recriada a cada render; este efeito é só de montagem (roda 1x)
  }, []);

  // Keep-alive: recarrega lista de treinos/sugestão ao reativar a aba (ex.:
  // treino criado em outra aba). Só na view 'inicio' — recarregar durante
  // sessão ativa ou resumo resetaria o estado em andamento.
  const tabActive = useTabActive();
  const firstActivationRef = useRef(true);
  useEffect(() => {
    if (!tabActive) return;
    if (firstActivationRef.current) {
      firstActivationRef.current = false; // load inicial do mount já cobre
      return;
    }
    if (view !== 'inicio') return;
    void checkSessaoAtiva();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 'view' é só guarda de leitura (não deve reexecutar ao mudar) e checkSessaoAtiva é recriada a cada render; o efeito deve rodar só ao (des)ativar a aba
  }, [tabActive]);

  const checkSessaoAtiva = async () => {
    try {
      const [sessao] = await Promise.all([
        dependencies.getSessaoAtiva.execute(),
        carregarOpcoesTreino(),
      ]);

      if (sessao) {
        setSessaoAtiva(sessao);
        setView('ativa');
      } else {
        setView('inicio');
      }
    } catch (error) {
      dependencies.logger.error('sessao_feature.check_failed', error);
      setView('inicio');
    }
  };

  const onIniciarSessao = async (treinoId: string) => {
    setIsIniciando(true);
    setErrorMessage(null);

    try {
      const sessao = await dependencies.iniciarSessao.execute(treinoId);
      setSessaoAtiva(sessao);
      setView('ativa');
    } catch (error) {
      dependencies.logger.error('sessao_feature.iniciar_failed', error);

      if (error instanceof SessaoJaAtivaError || error instanceof TreinoSemExerciciosError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage(translate(locale, 'sessao.errors.iniciar'));
      }
    } finally {
      setIsIniciando(false);
    }
  };

  const onIniciarLivre = async () => {
    setIsIniciando(true);
    setErrorMessage(null);

    try {
      const nome = translate(locale, 'sessao.livre.nomeSugerido', { data: formatShortDate(new Date(), locale) });
      const sessao = await dependencies.iniciarSessaoLivre.execute({ nome });
      setSessaoAtiva(sessao);
      setView('ativa');
    } catch (error) {
      dependencies.logger.error('sessao_feature.iniciar_livre_failed', error);

      if (error instanceof SessaoJaAtivaError) {
        setErrorMessage(error.message);
      } else {
        setErrorMessage(translate(locale, 'sessao.errors.iniciarLivre'));
      }
    } finally {
      setIsIniciando(false);
    }
  };

  const onSessaoFinalizada = (detalhe: SessaoDetalhe, decisao: DecisaoFinalizacao) => {
    setSessaoAtiva(null);
    setSessaoResumo(detalhe);
    if (decisao.tipo === 'nenhuma') {
      setView('resumo');
    } else {
      setDecisaoPendente(decisao);
      setView('decisao');
    }
  };

  const onDecisaoConcluida = () => {
    setDecisaoPendente(null);
    setView('resumo');
  };

  const onSessaoCancelada = () => {
    setSessaoAtiva(null);
    setView('inicio');
    void carregarOpcoesTreino();
  };

  const onFecharResumo = () => {
    setSessaoResumo(null);
    setView('inicio');
    void checkSessaoAtiva();
  };

  return {
    view,
    sessaoAtiva,
    sessaoResumo,
    decisaoPendente,
    treinos,
    treinosComExercicios,
    sugestao,
    errorMessage,
    isIniciando,
    onIniciarSessao,
    onIniciarLivre,
    onSessaoFinalizada,
    onSessaoCancelada,
    onFecharResumo,
    onDecisaoConcluida,
    onSessaoIniciadaFora: () => { void checkSessaoAtiva(); },
  };
}
