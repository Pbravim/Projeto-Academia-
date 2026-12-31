import type { Avaliacao, PapelNoVinculo } from '@academia/contracts';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { AvaliacoesClient } from '../../infrastructure/avaliacoes/AvaliacoesApi';
import { SecondaryButton } from '../shared/components/SecondaryButton';
import { useLocale } from '../shared/i18n';
import { formatNumber } from '../shared/i18n/formatters';
import { useTheme } from '../shared/theme';

import { compararAvaliacoes, fotosPorPose, type LinhaComparada } from './comparacaoAvaliacoes';
import { FotoProtegida } from './FotoProtegida';
import { avaliacaoText } from './translations';

type Texto = (typeof avaliacaoText)[keyof typeof avaliacaoText];

function nomeDaMedida({ medida }: LinhaComparada, text: Texto) {
  if (medida.tipo === 'peso') return text.pesoKg;
  if (medida.tipo === 'altura') return text.alturaCm;
  if (medida.tipo === 'gordura') return text.gordura;
  if (medida.tipo === 'dobra') return `${text.dobraDe} ${text.dobra[medida.dobra].toLowerCase()}`;
  return medida.nome;
}

/**
 * Duas avaliações publicadas lado a lado: medidas com a diferença e as fotos da mesma pose.
 * `avaliacoes` vem da mais recente para a mais antiga; começa comparando as duas últimas.
 */
export function CompararAvaliacoes({ api, vinculoId, papel, avaliacoes }: {
  api: Pick<AvaliacoesClient, 'abrirFoto'>; vinculoId: string; papel: PapelNoVinculo; avaliacoes: Avaliacao[];
}) {
  const locale = useLocale();
  const text = avaliacaoText[locale];
  const styles = estilos(useTheme());
  const [idAntes, setIdAntes] = useState(avaliacoes[1]?.id);
  const [idDepois, setIdDepois] = useState(avaliacoes[0]?.id);
  // A lista pode mudar por baixo (nova consulta): a escolha que sumiu volta para o padrão.
  const antes = avaliacoes.find((item) => item.id === idAntes) ?? avaliacoes[1];
  const depois = avaliacoes.find((item) => item.id === idDepois) ?? avaliacoes[0];
  if (!antes || !depois) return null;

  const data = (avaliacao: Avaliacao) => new Date(avaliacao.data).toLocaleDateString(locale, {
    day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC',
  });
  /** A próxima avaliação da lista que não é a do outro lado. */
  const proxima = (atual: Avaliacao, outra: Avaliacao) => {
    const candidatas = avaliacoes.filter((item) => item.id !== outra.id);
    return candidatas[(candidatas.findIndex((item) => item.id === atual.id) + 1) % candidatas.length]?.id;
  };
  const numero = (valor: number | undefined, unidade: string) => (valor === undefined ? text.semValor : `${formatNumber(valor, locale)} ${unidade}`);
  const linhas = compararAvaliacoes(antes, depois);
  const fotos = fotosPorPose(antes, depois);
  const trocavel = avaliacoes.length > 2;

  return (
    <View style={styles.quadro}>
      <SecondaryButton disabled={!trocavel} onPress={() => setIdAntes(proxima(antes, depois))}
        label={`${text.compararAntes}: ${data(antes)}${trocavel ? ` · ${text.trocarAvaliacao}` : ''}`} />
      <SecondaryButton disabled={!trocavel} onPress={() => setIdDepois(proxima(depois, antes))}
        label={`${text.compararDepois}: ${data(depois)}${trocavel ? ` · ${text.trocarAvaliacao}` : ''}`} />
      {!linhas.length && !fotos.length ? <Text style={styles.texto}>{text.semDiferencas}</Text> : null}
      {linhas.map((linha) => (
        <View key={linha.chave}>
          <Text style={styles.rotulo}>{nomeDaMedida(linha, text)}</Text>
          <Text style={styles.texto}>
            {`${numero(linha.antes, linha.unidade)} → ${numero(linha.depois, linha.unidade)}`
              + (linha.diferenca === undefined ? '' : ` (${linha.diferenca > 0 ? '+' : ''}${formatNumber(linha.diferenca, locale)} ${linha.unidade})`)}
          </Text>
        </View>
      ))}
      {fotos.map(({ pose, antes: fotoAntes, depois: fotoDepois }) => (
        <View key={pose} style={styles.fotos}>
          <Text style={styles.rotulo}>{`${text.fotosDaPose} · ${text.pose[pose]}`}</Text>
          {fotoAntes ? <FotoProtegida key={`${antes.id}/${fotoAntes.id}`} rotulo={`${text.foto} · ${text.compararAntes} · ${text.pose[pose]}`}
            carregar={() => api.abrirFoto(vinculoId, papel, antes.id, fotoAntes.id)} /> : null}
          {fotoDepois ? <FotoProtegida key={`${depois.id}/${fotoDepois.id}`} rotulo={`${text.foto} · ${text.compararDepois} · ${text.pose[pose]}`}
            carregar={() => api.abrirFoto(vinculoId, papel, depois.id, fotoDepois.id)} /> : null}
        </View>
      ))}
    </View>
  );
}

function estilos(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    quadro: { gap: 8, padding: 12, backgroundColor: c.card, borderRadius: 12 },
    fotos: { gap: 8 },
    rotulo: { color: c.textPrimary, fontSize: 15, fontWeight: '700' },
    texto: { color: c.textPrimary, fontSize: 15 },
  });
}
