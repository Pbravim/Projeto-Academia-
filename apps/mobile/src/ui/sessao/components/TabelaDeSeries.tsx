import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { Pressable, type StyleProp, StyleSheet, Text, type TextStyle, View, type ViewStyle } from 'react-native';

import type { SerieComSegmentos } from '../../../application/sessoes/use-cases/GetSessaoDetalheUseCase';
import type { ExecucaoExercicio } from '../../../domain/historico/repositories/HistoricoRepository';
import { useT } from '../../shared/i18n';
import type { AppLocale } from '../../shared/i18n/core';
import { useTheme } from '../../shared/theme';
import { useFecharComVoltar } from '../../shared/voltar';
import { edicaoMudou } from '../edicaoDaSerieFeita';
import type { TipoDeRegistro } from '../formularioDaSerie';
import { type LinhaDaTabela, montarLinhas } from '../linhasDaTabela';

import type { EdicaoDaSerie } from './CamposDaSerie';
import { COLUNAS, LinhaDeSerie } from './LinhaDeSerie';

/** A série feita que está aberta. Quem guarda o estado é a tela. */
export interface SerieEmEdicao {
  serieId: string;
  /** Formulário com os valores dela; `null` quando o tipo ainda não se edita (só dá para apagar). */
  edicao: EdicaoDaSerie | null;
  salvando?: boolean;
  apagando?: boolean;
}

export interface TabelaDeSeriesProps {
  series: SerieComSegmentos[];
  meta: number | null;
  historico: ExecucaoExercicio[] | null;
  tipo: TipoDeRegistro;
  cargaOpcional: boolean;
  locale: AppLocale;
  realizado: boolean;
  /** Formulário da próxima série. */
  atual: EdicaoDaSerie;
  emEdicao: SerieEmEdicao | null;
  onEditar: (serieId: string) => void;
  onApagar: (serieId: string) => void;
  onSalvarEdicao: (serieId: string) => void;
  onCancelarEdicao: () => void;
  /** A pessoa tocou em outra linha com mudanças por salvar; `null` = a série atual. */
  onTrocaRecusada?: (destino: string | null) => void;
  /** Ações a mais da série aberta (degraus). */
  extrasDaEdicao?: (serie: SerieComSegmentos) => ReactNode;
}

type Styles = ReturnType<typeof makeStyles>;

/**
 * Uma linha aberta por vez: tocar em outra só troca se a edição aberta não tiver mudança.
 * Havendo, ela fica e o aviso pede para salvar ou cancelar.
 */
function useTrocaDeLinha(props: TabelaDeSeriesProps, editandoId: string | null) {
  const { series, tipo, cargaOpcional, emEdicao, onEditar, onCancelarEdicao, onTrocaRecusada } = props;
  const serie = series.find((s) => s.id === editandoId);
  const valores = emEdicao?.edicao?.valores;
  const mudou = serie !== undefined && valores !== undefined && edicaoMudou(tipo, cargaOpcional, serie, valores);
  const ocupado = editandoId !== null && Boolean(emEdicao?.salvando || emEdicao?.apagando);
  const [recusada, setRecusada] = useState(false);
  useEffect(() => {
    if (!mudou) setRecusada(false);
  }, [mudou, editandoId]);

  const tocar = (destino: string | null) => {
    if (ocupado) return;
    if (mudou) {
      setRecusada(true);
      onTrocaRecusada?.(destino);
    } else if (destino === null) {
      onCancelarEdicao();
    } else {
      onEditar(destino);
    }
  };
  return { tocar, ocupado, aviso: recusada && mudou };
}

function Acao({ texto, rotulo, onPress, ocupado, estilo, estiloDoTexto }: {
  texto: string; rotulo: string; onPress: () => void; ocupado: boolean;
  estilo: StyleProp<ViewStyle>; estiloDoTexto: StyleProp<TextStyle>;
}) {
  const { pressedOpacity } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={rotulo}
      accessibilityState={{ disabled: ocupado, busy: ocupado }}
      disabled={ocupado}
      onPress={onPress}
      style={({ pressed }) => [estilo, pressed ? { opacity: pressedOpacity } : null, ocupado ? { opacity: 0.4 } : null]}
    >
      <Text style={estiloDoTexto}>{texto}</Text>
    </Pressable>
  );
}

/** Salvar, cancelar e apagar da série aberta. */
function AcoesDaEdicao({ tabela, linha, ocupado, aviso, styles }: {
  tabela: TabelaDeSeriesProps; linha: LinhaDaTabela; ocupado: boolean; aviso: boolean; styles: Styles;
}) {
  const t = useT();
  const { emEdicao, onSalvarEdicao, onCancelarEdicao, onApagar, extrasDaEdicao } = tabela;
  const { serie, numero: n } = linha;
  const { id } = serie!;
  return (
    <View style={styles.acoes}>
      {extrasDaEdicao?.(serie!)}
      {aviso ? (
        <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.aviso}>{t('linhaDaSerie.salveOuCancele')}</Text>
      ) : null}
      <View style={styles.botoes}>
        {emEdicao?.edicao ? (
          <Acao
            texto={emEdicao.salvando ? t('sessao.common.salvando') : t('common.save')}
            rotulo={t('linhaDaSerie.salvarSerie', { n })}
            onPress={() => onSalvarEdicao(id)}
            ocupado={ocupado}
            estilo={styles.salvar}
            estiloDoTexto={styles.salvarTexto}
          />
        ) : null}
        <Acao
          texto={t('common.cancel')}
          rotulo={t('linhaDaSerie.cancelarEdicao', { n })}
          onPress={onCancelarEdicao}
          ocupado={ocupado}
          estilo={styles.secundario}
          estiloDoTexto={styles.secundarioTexto}
        />
      </View>
      <Acao
        texto={t('linhaDaSerie.apagarSerie')}
        rotulo={t('linhaDaSerie.apagarSerieN', { n })}
        onPress={() => onApagar(id)}
        ocupado={ocupado}
        estilo={styles.apagar}
        estiloDoTexto={styles.apagarTexto}
      />
    </View>
  );
}

/** O formulário de cada linha: o da próxima série ou o da série aberta, travado enquanto grava. */
function edicaoDaLinha({ estado }: LinhaDaTabela, { atual, emEdicao }: TabelaDeSeriesProps, ocupado: boolean) {
  if (estado === 'atual') return atual;
  if (estado !== 'editando' || !emEdicao?.edicao) return undefined;
  return ocupado ? { ...emEdicao.edicao, bloqueada: true } : emEdicao.edicao;
}

/** Com os extras na linha aberta, os degraus não se repetem em texto. */
function detalheDaLinha({ estado, detalhe }: LinhaDaTabela, comExtras: boolean) {
  return estado === 'editando' && comExtras ? { ...detalhe, degraus: undefined } : detalhe;
}

/** O que o toque na linha pede; a linha aberta, a futura e o exercício concluído não têm ação. */
function aoTocar(linha: LinhaDaTabela, realizado: boolean, tocar: (destino: string | null) => void) {
  if (realizado || linha.formato !== 'colunas') return undefined;
  if (linha.estado === 'feita') return () => tocar(linha.serie!.id);
  return linha.estado === 'atual' ? () => tocar(null) : undefined;
}

/**
 * As séries do exercício em "Série · Última vez · Hoje": as feitas, a atual e as que faltam.
 * Não grava nem lê a sessão: recebe tudo e avisa o que a pessoa pediu.
 */
export function TabelaDeSeries(props: TabelaDeSeriesProps) {
  const { series, meta, historico, tipo, cargaOpcional, locale, realizado, atual, emEdicao } = props;
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  const aberta = emEdicao?.serieId;
  const editandoId = !realizado && series.some((s) => s.id === aberta) ? aberta! : null;
  const linhas = montarLinhas({
    series, meta, historico, tipo, cargaOpcional, realizado, editandoId, locale, valoresDaAtual: atual.valores,
  });
  const { tocar, ocupado, aviso } = useTrocaDeLinha(props, editandoId);
  useFecharComVoltar(editandoId !== null, props.onCancelarEdicao);

  if (linhas.length === 0) return null;

  return (
    <View style={styles.tabela}>
      <View testID="cabecalho-da-tabela" style={styles.cabecalho}>
        <Text style={[styles.coluna, COLUNAS.serie]}>{t('linhaDaSerie.colunas.serie')}</Text>
        <Text style={[styles.coluna, COLUNAS.anterior]}>{t('linhaDaSerie.colunas.ultimaVez')}</Text>
        <Text style={[styles.coluna, COLUNAS.hoje]}>{t('linhaDaSerie.colunas.hoje')}</Text>
      </View>
      {linhas.map((linha) => (
        <LinhaDeSerie
          key={linha.chave}
          numero={linha.numero}
          tipo={tipo}
          cargaOpcional={cargaOpcional}
          estado={linha.estado}
          formato={linha.formato}
          anterior={linha.anterior}
          hoje={linha.hoje}
          detalhe={detalheDaLinha(linha, props.extrasDaEdicao !== undefined)}
          edicao={edicaoDaLinha(linha, props, ocupado)}
          onTocar={aoTocar(linha, realizado, tocar)}
        >
          {linha.estado === 'editando' ? (
            <AcoesDaEdicao tabela={props} linha={linha} ocupado={ocupado} aviso={aviso} styles={styles} />
          ) : null}
        </LinhaDeSerie>
      ))}
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  const botao = { minHeight: 48, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, alignItems: 'center', justifyContent: 'center' } as const;
  return StyleSheet.create({
    tabela: { gap: 8 },
    // 9 = o preenchimento mais a borda da linha, para as colunas alinharem.
    cabecalho: { flexDirection: 'row', columnGap: 8, paddingHorizontal: 9 },
    coluna: { color: c.textSecondary, fontSize: 12, fontWeight: '700' },
    acoes: { gap: 8 },
    botoes: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    aviso: { color: c.error, fontSize: 13 },
    salvar: { ...botao, flexGrow: 1, backgroundColor: c.hero },
    salvarTexto: { color: c.heroText, fontSize: 15, fontWeight: '800' },
    secundario: { ...botao, flexGrow: 1, borderWidth: 1, borderColor: c.cardBorder, backgroundColor: c.cardAlt },
    secundarioTexto: { color: c.textPrimary, fontSize: 14, fontWeight: '700' },
    apagar: { ...botao, alignSelf: 'flex-start', borderWidth: 1, borderColor: c.error },
    apagarTexto: { color: c.error, fontSize: 14, fontWeight: '700' },
  });
}
