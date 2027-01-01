import { useEffect, useState } from 'react';
import { type StyleProp, Text, type TextStyle } from 'react-native';

import { useT } from '../../shared/i18n';

import { chaveProgresso, formatDecorrido, minutosDecorridos } from './tempoDecorrido';

interface Props {
  dataHoraInicio: string;
  concluidos: number;
  total: number;
  style?: StyleProp<TextStyle>;
}

/**
 * "42 min · 2 de 6 exercícios" no cartão da sessão em andamento. O tempo anda
 * sozinho, de meio em meio minuto, sem re-renderizar a tela inteira.
 */
export function SessaoAndamentoResumo({ dataHoraInicio, concluidos, total, style }: Props) {
  const t = useT();
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setAgora(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  const minutos = minutosDecorridos(dataHoraInicio, agora);
  const chave = chaveProgresso(total);
  const partes = [
    minutos == null ? null : formatDecorrido(minutos),
    chave ? t(chave, { feitos: concluidos, total }) : null,
  ].filter((p): p is string => p != null);
  return partes.length ? <Text style={style}>{partes.join(' · ')}</Text> : null;
}
