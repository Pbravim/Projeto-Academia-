import { useCallback, useEffect, useRef, useState } from 'react';

import type { GetPlanoSemanalUseCase } from '../../../application/plano/use-cases/GetPlanoSemanalUseCase';
import type { SetDiaPlanoUseCase } from '../../../application/plano/use-cases/SetDiaPlanoUseCase';
import type { DiaSemana } from '../../../domain/plano/entities/DiaSemana';
import { DIAS_SEMANA } from '../../../domain/plano/entities/DiaSemana';
import type { DiasConectados, PlanoSemanal } from '../../../domain/plano/repositories/PlanoSemanalRepository';
import type { AcoesSubstituicaoPlano } from '../../prescricoes/SubstituirFichaPlanejada';
import { translate, useLocale } from '../../shared/i18n';

export interface PlanoControllerDependencies {
  getPlanoSemanal: GetPlanoSemanalUseCase;
  setDiaPlano: SetDiaPlanoUseCase;
  getDiasConectados?: () => Promise<DiasConectados>;
  acompanharDiasConectados?: (ouvinte: (contaMudou?: boolean) => void) => () => void;
  substituicoes?: AcoesSubstituicaoPlano;
}

export interface PlanoControllerState {
  plano: PlanoSemanal;
  diasConectados?: DiasConectados;
  substituicoes?: AcoesSubstituicaoPlano;
  diaSelecionado: DiaSemana | null;
  isLoading: boolean;
  errorMessage: string | null;
  onSelectDia: (dia: DiaSemana) => void;
  onSetTreino: (treinoId: string | null) => Promise<void>;
  onClosePicker: () => void;
  reload: () => Promise<void>;
}

const emptyPlano: PlanoSemanal = Object.fromEntries(DIAS_SEMANA.map((d) => [d, null])) as PlanoSemanal;

export function usePlanoController(deps: PlanoControllerDependencies): PlanoControllerState {
  const locale = useLocale();
  const [plano, setPlano] = useState<PlanoSemanal>(emptyPlano);
  const [diasConectados, setDiasConectados] = useState<DiasConectados>({});
  const [diaSelecionado, setDiaSelecionado] = useState<DiaSemana | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const carregamento = useRef(0);
  const { getPlanoSemanal, getDiasConectados, acompanharDiasConectados } = deps;
  const reload = useCallback(async () => {
    const atual = ++carregamento.current;
    setIsLoading(true);
    setErrorMessage(null); // erro antigo não pode ficar na tela para sempre (P3 rodada 3)
    try {
      const [result, conectados] = await Promise.all([getPlanoSemanal.execute(), getDiasConectados?.()]);
      if (atual !== carregamento.current) return;
      setPlano(result);
      setDiasConectados(conectados ?? {});
    } catch {
      if (atual === carregamento.current) setErrorMessage(translate(locale, 'treinos.plano.errors.load'));
    } finally {
      if (atual === carregamento.current) setIsLoading(false);
    }
  }, [getPlanoSemanal, getDiasConectados, locale]);

  useEffect(() => {
    void reload();
    const cancelar = acompanharDiasConectados?.((contaMudou) => {
      if (contaMudou) {
        setDiasConectados({});
        setDiaSelecionado(null);
      }
      void reload();
    });
    return () => { carregamento.current += 1; cancelar?.(); };
  }, [acompanharDiasConectados, reload]);

  const onSelectDia = (dia: DiaSemana) => setDiaSelecionado(dia);

  const onSetTreino = async (treinoId: string | null) => {
    if (!diaSelecionado) return;
    const prev = plano;
    setPlano((p) => ({ ...p, [diaSelecionado]: treinoId }));
    setDiaSelecionado(null);
    setErrorMessage(null);
    try {
      await deps.setDiaPlano.execute(diaSelecionado, treinoId);
      if (getDiasConectados) await reload();
    } catch {
      setPlano(prev);
      setErrorMessage(translate(locale, 'treinos.plano.errors.save'));
    }
  };

  const onClosePicker = () => setDiaSelecionado(null);

  return { plano, diasConectados, substituicoes: deps.substituicoes, diaSelecionado, isLoading, errorMessage, onSelectDia, onSetTreino, onClosePicker, reload };
}
