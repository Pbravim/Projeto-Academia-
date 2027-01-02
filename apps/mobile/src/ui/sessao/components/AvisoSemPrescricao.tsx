import { type StyleProp, Text, type TextStyle } from 'react-native';

import { semSeriesNemRepeticoes } from '../../../application/prescricoes/semSeriesNemRepeticoes';
import { sessaoVeioDaFicha } from '../../../application/prescricoes/sessaoPrescritaNaSessaoNormal';
import type { SessaoExercicioPrimitives } from '../../../domain/sessoes/entities/SessaoExercicio';
import { prescricaoText } from '../../prescricoes/prescricaoText';
import { useLocale } from '../../shared/i18n';

/**
 * "Séries e repetições não informadas", decidido pelo que a linha da sessão tem
 * (em grupo, as séries valem para todos). Só em sessão que veio de uma ficha do
 * personal: no treino próprio a falta não é novidade.
 */
export function AvisoSemPrescricao({ sessaoExercicio, style }: { sessaoExercicio: SessaoExercicioPrimitives; style: StyleProp<TextStyle> }) {
  const locale = useLocale();
  const falta = Boolean(sessaoExercicio.id) && sessaoVeioDaFicha([sessaoExercicio]) && semSeriesNemRepeticoes({
    series: sessaoExercicio.seriesRecomendadas,
    repeticoes: sessaoExercicio.execucoesRecomendadas,
    duracaoSegundos: sessaoExercicio.duracaoRecomendadaSegundos,
  });
  return falta ? <Text style={style}>{prescricaoText[locale].semSeriesNemRepeticoes}</Text> : null;
}
