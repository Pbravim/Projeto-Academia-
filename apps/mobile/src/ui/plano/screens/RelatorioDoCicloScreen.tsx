import { Image } from 'expo-image';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { instanteDoDia } from '../../../domain/fotos/fotosDeProgresso';
import type { Aderencia, ChaveDeEvolucao, RelatorioDoCiclo } from '../../../domain/plano/relatorioDoCiclo';
import { muscleGroupLabel } from '../../exercises/muscleGroupLabel';
import { useLocale, useT } from '../../shared/i18n';
import { formatFixedDecimal, formatKgCompacto, formatMediumDate, formatNumber } from '../../shared/i18n/formatters';
import { useTheme } from '../../shared/theme';

interface Props {
  /** `null` = não há plano com data de início. */
  carregar: () => Promise<RelatorioDoCiclo | null>;
  onVoltar: () => void;
}

type Carga = { fase: 'carregando' } | { fase: 'erro' } | { fase: 'pronto'; relatorio: RelatorioDoCiclo | null };

const CARGAS_VISIVEIS = 8;

function unidadeDe(chave: ChaveDeEvolucao): string {
  if (chave === 'peso') return 'kg';
  if (chave === 'gordura') return '%';
  return chave.startsWith('dobra.') ? 'mm' : 'cm';
}

/** Relatório do ciclo: aderência, volume, cargas e a evolução do corpo entre o início e o fim. */
export function RelatorioDoCicloScreen({ carregar, onVoltar }: Props) {
  const c = useTheme();
  const t = useT();
  const locale = useLocale();
  const styles = useMemo(() => makeStyles(c), [c]);
  const [carga, setCarga] = useState<Carga>({ fase: 'carregando' });
  const [todasAsCargas, setTodasAsCargas] = useState(false);

  const ler = useCallback(async () => {
    setCarga({ fase: 'carregando' });
    try {
      setCarga({ fase: 'pronto', relatorio: await carregar() });
    } catch {
      setCarga({ fase: 'erro' });
    }
  }, [carregar]);
  useEffect(() => { void ler(); }, [ler]);

  const data = (dia: string) => formatMediumDate(instanteDoDia(dia), locale);
  const textoDaAderencia = (a: Aderencia) => (a.percentual == null
    ? t(`plano.relatorio.${a.indisponivel ? 'aderenciaIndisponivel' : 'semPrevisto'}${a.feitos === 1 ? 'Um' : ''}`, { feitos: a.feitos })
    : t(a.previstos === 1 ? 'plano.relatorio.feitosDePrevistoUm' : 'plano.relatorio.feitosDePrevistos', { feitos: a.cumpridos, previstos: a.previstos, percentual: a.percentual }));
  const valor = (chave: ChaveDeEvolucao, n: number) => {
    const unidade = unidadeDe(chave);
    return `${formatFixedDecimal(n, locale, 1)}${unidade === '%' ? '%' : ` ${unidade}`}`;
  };
  const variacao = (chave: ChaveDeEvolucao, de: number, para: number) => {
    const delta = Math.round((para - de) * 10) / 10;
    return `${delta > 0 ? '+' : delta < 0 ? '−' : ''}${valor(chave, Math.abs(delta))}`;
  };
  const nomeDaMedida = (chave: ChaveDeEvolucao) => (chave === 'peso' ? t('plano.relatorio.peso') : chave === 'gordura' ? t('medidas.gordura') : t(`medidas.${chave}`));

  const cabecalho = (
    <Pressable accessibilityRole="button" testID="voltar-relatorio" onPress={onVoltar} style={styles.voltar} hitSlop={8}>
      <Text style={styles.voltarTexto}>{t('common.backArrow')}</Text>
    </Pressable>
  );

  if (carga.fase !== 'pronto' || !carga.relatorio) {
    return (
      <ScrollView style={styles.tela} contentContainerStyle={styles.conteudo}>
        {cabecalho}
        <Text style={styles.titulo}>{t('plano.relatorio.titulo')}</Text>
        {carga.fase === 'carregando' ? <Text style={styles.texto}>{t('plano.relatorio.carregando')}</Text> : null}
        {carga.fase === 'erro' ? (
          <>
            <Text style={styles.erro} accessibilityLiveRegion="polite">{t('plano.relatorio.erro')}</Text>
            <Pressable accessibilityRole="button" testID="relatorio-tentar" onPress={() => { void ler(); }} style={styles.botao}>
              <Text style={styles.botaoTexto}>{t('plano.relatorio.tentarDeNovo')}</Text>
            </Pressable>
          </>
        ) : null}
        {carga.fase === 'pronto' ? <Text style={styles.texto}>{t('plano.relatorio.semData')}</Text> : null}
      </ScrollView>
    );
  }

  const r = carga.relatorio;
  const titulo = (b: (typeof r.blocos)[number]) => (b.anterior ? t('plano.relatorio.blocoAnterior', { nome: b.nome }) : b.nome);
  const nomeDoBloco = new Map(r.blocos.map((b) => [b.id, titulo(b)]));
  const maiorVolume = Math.max(1, ...r.volume.map((v) => v.series));
  const cargas = todasAsCargas ? r.cargas : r.cargas.slice(0, CARGAS_VISIVEIS);

  return (
    <ScrollView style={styles.tela} contentContainerStyle={styles.conteudo} testID="relatorio-ciclo">
      {cabecalho}
      <View style={styles.hero}>
        <Text style={styles.heroTitulo}>{t('plano.relatorio.titulo')}</Text>
        <Text style={styles.heroNome}>{r.nome}</Text>
        <Text style={styles.heroTexto}>
          {r.fim ? t('plano.relatorio.periodo', { inicio: data(r.inicio), fim: data(r.fim) }) : t('plano.relatorio.periodoSemFim', { inicio: data(r.inicio) })}
        </Text>
        <Text style={styles.heroTexto} testID="relatorio-estado">
          {r.estado === 'nao-iniciado' ? t('plano.relatorio.estado.naoIniciado')
            : r.estado === 'encerrado' ? t('plano.relatorio.estado.encerrado')
              : r.totalSemanas == null ? t('plano.relatorio.estado.andamentoSemFim', { semana: r.semanasDecorridas })
                : t('plano.relatorio.estado.andamento', { semana: r.semanasDecorridas, total: r.totalSemanas })}
        </Text>
        {r.contaDesdeOInicio ? <Text style={styles.heroTexto}>{t('plano.relatorio.contaDesdeOInicio')}</Text> : null}
      </View>

      {r.estado === 'nao-iniciado' ? (
        <Text style={styles.texto}>{t('plano.relatorio.aindaNaoComecou', { data: data(r.inicio) })}</Text>
      ) : (
        <>
          <View style={styles.card}>
            <Text style={styles.cardTitulo}>{t('plano.relatorio.aderencia')}</Text>
            <Text style={styles.numero} testID="relatorio-aderencia">{r.aderencia.percentual == null ? '—' : `${r.aderencia.percentual}%`}</Text>
            <Text style={styles.texto}>{textoDaAderencia(r.aderencia)}</Text>
            {r.aderencia.percentual != null ? <Text style={styles.texto} testID="relatorio-dias">{t(r.aderencia.feitos === 1 ? 'plano.relatorio.diasTreinadosUm' : 'plano.relatorio.diasTreinados', { n: r.aderencia.feitos })}</Text> : null}
            {r.semanas.map((semana) => (
              <View key={semana.numero} style={styles.linha} testID={`relatorio-semana-${semana.numero}`}>
                <View style={styles.linhaTextos}>
                  <Text style={styles.linhaTitulo}>
                    {t(semana.parcial ? 'plano.relatorio.semanaParcial' : 'plano.relatorio.semana', { n: semana.numero })}
                  </Text>
                  <Text style={styles.dica}>{nomeDoBloco.get(semana.blocoId) ?? ''}</Text>
                </View>
                <Text style={styles.linhaValor}>{semana.indisponivel ? t('plano.relatorio.semanaIndisponivel', { feitos: semana.feitos })
                    : semana.percentual == null ? formatNumber(semana.feitos, locale) : `${semana.feitos}/${semana.previstos}`}</Text>
              </View>
            ))}
            <Text style={styles.dica}>{t('plano.relatorio.aderenciaNota')}</Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitulo}>{t('plano.relatorio.blocos')}</Text>
            {r.blocos.map((bloco) => (
              <View key={bloco.id} style={styles.linha} testID={`relatorio-bloco-${bloco.id}`}>
                <View style={styles.linhaTextos}>
                  <Text style={styles.linhaTitulo}>{titulo(bloco)}</Text>
                  {bloco.antesDaPosicao ? <Text style={styles.dica}>{t('plano.relatorio.antesDaPosicao')}</Text> : (
                    <>
                      <Text style={styles.dica}>
                        {bloco.semanaFinal == null
                          ? t('plano.relatorio.semanasSemFim', { de: bloco.semanaInicial })
                          : bloco.semanaFinal === bloco.semanaInicial ? t('plano.relatorio.semana', { n: bloco.semanaInicial })
                          : t('plano.relatorio.semanasDoBloco', { de: bloco.semanaInicial, ate: bloco.semanaFinal })}
                      </Text>
                      <Text style={styles.dica}>
                        {bloco.futuro ? t('plano.relatorio.blocoFuturo') : `${textoDaAderencia(bloco)} · ${t(bloco.series === 1 ? 'plano.relatorio.umaSerie' : 'plano.relatorio.series', { n: bloco.series })}`}
                      </Text>
                    </>
                  )}
                </View>
              </View>
            ))}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitulo}>{t('plano.relatorio.volume')}</Text>
            {r.volume.length === 0 ? <Text style={styles.texto}>{t('plano.relatorio.semTreinos')}</Text> : (
              <>
                <Text style={styles.texto}>{t(r.totalSeries === 1 ? 'plano.relatorio.totalUmaSerie' : 'plano.relatorio.totalSeries', { n: r.totalSeries })}</Text>
                {r.volume.map((item) => (
                  <View key={item.grupo} style={styles.volume} testID={`relatorio-volume-${item.grupo}`}>
                    <View style={styles.volumeTopo}>
                      <Text style={styles.linhaTitulo}>{muscleGroupLabel(item.grupo, locale)}</Text>
                      <Text style={styles.linhaValor}>{formatNumber(item.series, locale)}</Text>
                    </View>
                    <View style={styles.barraFundo}>
                      <View style={[styles.barra, { width: `${Math.round((item.series / maiorVolume) * 100)}%` }]} />
                    </View>
                  </View>
                ))}
                <Text style={styles.dica}>{t('plano.relatorio.volumeNota')}</Text>
              </>
            )}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitulo}>{t('plano.relatorio.cargas')}</Text>
            {r.cargas.length === 0 ? <Text style={styles.texto}>{t('plano.relatorio.semTreinos')}</Text> : (
              <>
                <Text style={styles.dica}>{t('plano.relatorio.cargasNota')}</Text>
                {cargas.map((item) => (
                  <View key={item.exercicioId} style={styles.linha} testID={`relatorio-carga-${item.exercicioId}`}>
                    <View style={styles.linhaTextos}>
                      <Text style={styles.linhaTitulo}>{item.nome}</Text>
                      <Text style={styles.dica}>{t(item.sessoes === 1 ? 'plano.relatorio.umaSessao' : 'plano.relatorio.sessoes', { n: item.sessoes })}</Text>
                    </View>
                    <Text style={styles.linhaValor}>
                      {item.melhorKg === item.primeiraKg
                        ? formatKgCompacto(item.melhorKg, locale)
                        : `${formatKgCompacto(item.primeiraKg, locale)} → ${formatKgCompacto(item.melhorKg, locale)}`}
                    </Text>
                  </View>
                ))}
                {r.cargas.length > CARGAS_VISIVEIS && !todasAsCargas ? (
                  <Pressable accessibilityRole="button" testID="relatorio-ver-cargas" onPress={() => setTodasAsCargas(true)} style={styles.acao}>
                    <Text style={styles.acaoTexto}>{t('plano.relatorio.verTodas', { n: r.cargas.length })}</Text>
                  </Pressable>
                ) : null}
              </>
            )}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitulo}>{t('plano.relatorio.corpo')}</Text>
            <Text style={styles.dica}>{t(r.estado === 'encerrado' ? 'plano.relatorio.corpoNotaFim' : 'plano.relatorio.corpoNotaAndamento')}</Text>
            {r.medidas.length === 0 ? <Text style={styles.texto}>{t('plano.relatorio.semMedidas')}</Text> : r.medidas.map((item) => (
              <View key={item.chave} style={styles.linha} testID={`relatorio-medida-${item.chave}`}>
                <View style={styles.linhaTextos}>
                  <Text style={styles.linhaTitulo}>{nomeDaMedida(item.chave)}</Text>
                  <Text style={styles.dica}>
                    {item.inicial && item.final
                      ? `${data(item.inicial.data)} → ${data(item.final.data)}`
                      : item.inicial ? t('plano.relatorio.faltaFinal', { data: data(item.inicial.data) })
                        : t('plano.relatorio.faltaInicial', { data: data(item.final!.data) })}
                  </Text>
                </View>
                <View style={styles.medidaValores}>
                  <Text style={styles.linhaValor}>
                    {item.inicial && item.final
                      ? `${valor(item.chave, item.inicial.valor)} → ${valor(item.chave, item.final.valor)}`
                      : valor(item.chave, (item.inicial ?? item.final)!.valor)}
                  </Text>
                  {item.inicial && item.final ? <Text style={styles.dica}>{variacao(item.chave, item.inicial.valor, item.final.valor)}</Text> : null}
                </View>
              </View>
            ))}
          </View>

          <View style={styles.card}>
            <Text style={styles.cardTitulo}>{t('plano.relatorio.fotos')}</Text>
            {r.fotos.length === 0 ? <Text style={styles.texto}>{t('plano.relatorio.semFotos')}</Text> : r.fotos.map((par) => (
              <View key={par.pose} style={styles.fotos} testID={`relatorio-fotos-${par.pose}`}>
                <Text style={styles.linhaTitulo}>{t(`fotos.pose.${par.pose}`)}</Text>
                <View style={styles.fotosLado}>
                  {[par.inicial, par.final].map((foto) => (
                    <View key={foto.uri} style={styles.foto}>
                      <Image
                        source={{ uri: foto.uri }}
                        style={styles.fotoImagem}
                        contentFit="contain"
                        cachePolicy="none"
                        accessibilityLabel={t('fotos.descricao', { pose: t(`fotos.pose.${foto.pose}`), data: data(foto.data) })}
                      />
                      <Text style={styles.dica}>{data(foto.data)}</Text>
                    </View>
                  ))}
                </View>
              </View>
            ))}
          </View>
        </>
      )}
    </ScrollView>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    tela: { flex: 1, backgroundColor: c.background },
    conteudo: { padding: 20, paddingBottom: 32, gap: 14 },
    voltar: { minHeight: 44, minWidth: 44, justifyContent: 'center', alignSelf: 'flex-start' },
    voltarTexto: { color: c.accentInk, fontSize: 16, fontWeight: '700' },
    titulo: { color: c.textPrimary, fontSize: 22, fontWeight: '800' },
    texto: { color: c.textSecondary, fontSize: 14, lineHeight: 20 },
    dica: { color: c.textSecondary, fontSize: 12, lineHeight: 17 },
    erro: { color: c.error, fontSize: 14, fontWeight: '600' },
    hero: { backgroundColor: c.card, borderRadius: 24, padding: 20, gap: 4, borderWidth: 1, borderColor: c.cardBorder },
    heroTitulo: { color: c.textLabel, fontSize: 12, fontWeight: '700' },
    heroNome: { color: c.textPrimary, fontSize: 22, fontWeight: '800' },
    heroTexto: { color: c.textSecondary, fontSize: 14, lineHeight: 20 },
    card: { backgroundColor: c.card, borderRadius: 24, padding: 20, gap: 10, borderWidth: 1, borderColor: c.cardBorder },
    cardTitulo: { color: c.textPrimary, fontSize: 18, fontWeight: '800' },
    numero: { color: c.textPrimary, fontSize: 36, fontWeight: '800', fontVariant: ['tabular-nums'] },
    linha: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.cardAlt, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10 },
    linhaTextos: { flex: 1, gap: 2 },
    linhaTitulo: { color: c.textPrimary, fontSize: 14, fontWeight: '700' },
    linhaValor: { color: c.textPrimary, fontSize: 14, fontWeight: '800', fontVariant: ['tabular-nums'] },
    medidaValores: { alignItems: 'flex-end', gap: 2 },
    volume: { gap: 6 },
    volumeTopo: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    barraFundo: { height: 8, borderRadius: 4, backgroundColor: c.cardAlt, overflow: 'hidden' },
    barra: { height: 8, borderRadius: 4, backgroundColor: c.accent },
    botao: { minHeight: 48, borderRadius: 14, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
    botaoTexto: { color: c.accentText, fontSize: 15, fontWeight: '800' },
    acao: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    acaoTexto: { color: c.accentInk, fontSize: 13, fontWeight: '700' },
    fotos: { gap: 6 },
    fotosLado: { flexDirection: 'row', gap: 8 },
    foto: { flex: 1, gap: 4, alignItems: 'center' },
    fotoImagem: { width: '100%', aspectRatio: 3 / 4, borderRadius: 12, backgroundColor: c.cardAlt },
  });
}
