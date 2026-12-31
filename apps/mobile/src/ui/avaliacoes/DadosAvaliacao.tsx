import type { GorduraAvaliacao, SalvarAvaliacao } from '@academia/contracts';
import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useLocale } from '../shared/i18n';
import { formatNumber } from '../shared/i18n/formatters';
import { useTheme } from '../shared/theme';

import { camposMedida, camposTexto, dobras } from './avaliacaoFormulario';
import { avaliacaoText } from './translations';

/** Dados de uma revisão de avaliação, sem buscar nada; mídia opcional entra como filhos. */
export function DadosAvaliacao({ avaliacao, children }: {
  avaliacao: Omit<SalvarAvaliacao, 'data'> & { gordura?: GorduraAvaliacao }; children?: ReactNode;
}) {
  const locale = useLocale();
  const text = avaliacaoText[locale];
  const styles = estilos(useTheme());
  const itens: ReactNode[] = [];
  for (const campo of camposTexto) {
    const valor = avaliacao[campo];
    if (valor) itens.push(<Dado key={campo} label={text[campo]} valor={valor} />);
  }
  for (const campo of camposMedida) {
    const valor = avaliacao[campo];
    if (valor !== undefined) {
      const unidade = campo === 'pesoKg' ? 'kg' : 'cm';
      itens.push(<Dado key={campo} label={text[campo]} valor={`${formatNumber(valor, locale)} ${unidade}`} />);
    }
  }
  avaliacao.circunferencias?.forEach(({ nome, valorCm }, i) => {
    itens.push(<Dado key={`circunferencia-${i}`} label={nome} valor={`${formatNumber(valorCm, locale)} cm`} />);
  });
  if (avaliacao.gordura) {
    itens.push(<Dado key="gordura" label={text.gordura}
      valor={`${formatNumber(avaliacao.gordura.percentual, locale)} % · ${text.protocolo[avaliacao.gordura.protocolo]}`} />);
  }
  for (const dobra of dobras) {
    const valor = avaliacao.composicao?.dobrasMm?.[dobra];
    if (valor !== undefined) itens.push(<Dado key={`dobra-${dobra}`} label={`${text.dobraDe} ${text.dobra[dobra].toLowerCase()}`} valor={`${formatNumber(valor, locale)} mm`} />);
  }
  avaliacao.testes?.forEach(({ nome, resultado, unidade }, i) => {
    itens.push(<Dado key={`teste-${i}`} label={nome} valor={`${resultado} ${unidade}`} />);
  });
  return (
    <View style={styles.detalhes}>
      {itens.length ? itens : <Text style={styles.texto}>{text.dadosVazios}</Text>}
      {children}
    </View>
  );
}

function Dado({ label, valor }: { label: string; valor: string }) {
  const styles = estilos(useTheme());
  return (
    <View>
      <Text style={styles.status}>{label}</Text>
      <Text style={styles.texto}>{valor}</Text>
    </View>
  );
}

function estilos(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    detalhes: { gap: 8, padding: 12, backgroundColor: c.card, borderRadius: 12 },
    texto: { color: c.textPrimary, fontSize: 15 },
    status: { color: c.textPrimary, fontSize: 15, fontWeight: '700' },
  });
}
