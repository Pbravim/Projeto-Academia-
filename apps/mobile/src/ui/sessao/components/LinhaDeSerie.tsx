import { type ReactNode, useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useT } from '../../shared/i18n';
import { useTheme } from '../../shared/theme';
import type { TipoDeRegistro } from '../formularioDaSerie';
import type { ComparacaoDaSerie } from '../presenters/buildUltimaSessaoViewModel';

import { CamposDaSerie, type EdicaoDaSerie } from './CamposDaSerie';

export type EstadoDaLinha = 'feita' | 'editando' | 'atual' | 'gravada' | 'erro' | 'futura';

export interface DetalheDaLinha {
  recorde?: boolean;
  comparacao?: ComparacaoDaSerie;
  observacao?: string | null;
  /** Degraus já formatados; remover e adicionar ficam nos `children`. */
  degraus?: readonly string[];
}

export interface LinhaDeSerieProps {
  numero: number;
  /** Só no grupo: "A Supino". */
  nome?: string;
  tipo: TipoDeRegistro;
  cargaOpcional: boolean;
  estado: EstadoDaLinha;
  /** `colunas`: a linha da tabela, alinhada a `COLUNAS`. */
  formato: 'aberto' | 'compacto' | 'colunas';
  /** "Última vez", já formatado. */
  anterior: string | null;
  /** O que foi feito ou, no compacto, o valor proposto. */
  hoje: string | null;
  detalhe?: DetalheDaLinha;
  edicao?: EdicaoDaSerie;
  /** Feita: abre as ações; compacta: abre a linha. */
  onTocar?: () => void;
  children?: ReactNode;
}

const MARCA: Record<EstadoDaLinha, string> = { feita: '✓ ', editando: '', atual: '', gravada: '✓ ', erro: '! ', futura: '— ' };

/** Larguras das colunas "Série · Última vez · Hoje", as mesmas no cabeçalho e nas linhas. */
export const COLUNAS = { serie: { flex: 1 }, anterior: { flex: 1.3 }, hoje: { flex: 1.3 } } as const;

type Styles = ReturnType<typeof makeStyles>;

interface Textos {
  titulo: string;
  estado: string;
  /** Como o leitor de tela lê a linha tocável. */
  falado: string;
}

type Traduzir = ReturnType<typeof useT>;

/** Compacta: nome, estado e valor. Aberta: também o recorde, os detalhes e a última vez. */
function faladoEmBloco(t: Traduzir, { numero, nome, estado, hoje, anterior, detalhe, formato }: LinhaDeSerieProps) {
  const quem = nome ? `${nome}, ${t('linhaDaSerie.quem', { n: numero })}` : t('linhaDaSerie.serie', { n: numero });
  const cabeca = [quem, t(`linhaDaSerie.estado.${estado}`), hoje];
  if (formato !== 'aberto') return cabeca;
  return [
    ...cabeca,
    detalhe?.recorde ? t('linhaDaSerie.recorde') : null,
    ...(detalhe?.degraus ?? []),
    detalhe?.observacao,
    detalhe?.comparacao?.texto,
    anterior ? t('linhaDaSerie.ultimaVez', { valor: anterior }) : null,
  ];
}

/** Na tabela a leitura segue as colunas: série, última vez, hoje. */
function faladoEmColunas(t: Traduzir, { numero, estado, hoje, anterior, detalhe = {} }: LinhaDeSerieProps) {
  return [
    t('linhaDaSerie.serie', { n: numero }),
    anterior ? t('linhaDaSerie.falado.ultimaVez', { valor: anterior }) : null,
    hoje ? t('linhaDaSerie.falado.hoje', { valor: hoje }) : null,
    detalhe.recorde ? t('linhaDaSerie.recorde') : null,
    t(`linhaDaSerie.estado.${estado}`),
    ...(detalhe.degraus ?? []),
    detalhe.observacao,
    detalhe.comparacao?.texto,
  ];
}

/** Os textos do cabeçalho e o rótulo falado da linha. */
function useTextos(linha: LinhaDeSerieProps): Textos {
  const t = useT();
  const { numero, nome, estado, formato } = linha;
  const partes = (formato === 'colunas' ? faladoEmColunas : faladoEmBloco)(t, linha);
  return {
    titulo: nome ?? t('linhaDaSerie.serie', { n: numero }),
    estado: `${MARCA[estado]}${t(`linhaDaSerie.estado.${estado}`)}`,
    falado: partes.filter(Boolean).join(', '),
  };
}

/** Vira botão, com 48 dp, só quando há o que fazer ao tocar. `agrupada`: sem ação, o leitor a lê de uma vez. */
function Tocavel({ onTocar, rotulo, dica, style, agrupada, children }: {
  onTocar?: () => void; rotulo: string; dica: string; style: Styles['resumo'] | Styles['compacta']; agrupada?: boolean; children: ReactNode;
}) {
  const { pressedOpacity } = useTheme();
  if (!onTocar) {
    return <View style={style} {...(agrupada ? { accessible: true, accessibilityLabel: rotulo } : null)}>{children}</View>;
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={rotulo}
      accessibilityHint={dica}
      onPress={onTocar}
      style={({ pressed }) => [style, pressed ? { opacity: pressedOpacity } : null]}
    >
      {children}
    </Pressable>
  );
}

function Detalhe({ detalhe, styles }: { detalhe: DetalheDaLinha; styles: Styles }) {
  const t = useT();
  const { recorde, comparacao, observacao, degraus } = detalhe;
  return (
    <>
      {recorde ? <Text style={styles.recorde}>{`★ ${t('linhaDaSerie.recorde')}`}</Text> : null}
      {degraus?.map((degrau, i) => <Text key={i} style={styles.apoio}>{degrau}</Text>)}
      {observacao ? <Text style={styles.apoio}>{observacao}</Text> : null}
      {comparacao ? (
        <Text style={[styles.apoio, comparacao.tendencia === 'acima' ? styles.acima : null]}>{comparacao.texto}</Text>
      ) : null}
    </>
  );
}

/** Os campos só aparecem na série que ainda se está informando. */
const edita = ({ estado, edicao }: LinhaDeSerieProps): boolean =>
  edicao !== undefined && (estado === 'atual' || estado === 'erro' || estado === 'editando');

function LinhaAberta({ linha, textos, styles }: { linha: LinhaDeSerieProps; textos: Textos; styles: Styles }) {
  const t = useT();
  const { numero, nome, tipo, cargaOpcional, estado, anterior, hoje, detalhe, edicao, onTocar } = linha;
  const editavel = edita(linha);
  const valor = estado === 'futura' ? '—' : hoje;
  const serie = t('linhaDaSerie.quem', { n: numero });
  return (
    <>
      <Tocavel onTocar={onTocar} rotulo={textos.falado} dica={t('linhaDaSerie.toqueParaEditar')} style={styles.resumo}>
        <View style={styles.cabecalho}>
          <Text style={styles.titulo}>{textos.titulo}</Text>
          <Text style={[styles.estado, estado === 'erro' ? styles.estadoErro : null]}>{textos.estado}</Text>
        </View>
        {anterior ? <Text style={styles.apoio}>{t('linhaDaSerie.ultimaVez', { valor: anterior })}</Text> : null}
        {!editavel && valor ? <Text style={styles.valor}>{valor}</Text> : null}
        {detalhe ? <Detalhe detalhe={detalhe} styles={styles} /> : null}
      </Tocavel>
      {editavel ? (
        <CamposDaSerie tipo={tipo} cargaOpcional={cargaOpcional} quem={nome ? `${nome}, ${serie}` : serie} edicao={edicao!} />
      ) : null}
    </>
  );
}

function LinhaCompacta({ linha, textos, styles }: { linha: LinhaDeSerieProps; textos: Textos; styles: Styles }) {
  const t = useT();
  return (
    <Tocavel onTocar={linha.onTocar} rotulo={textos.falado} dica={t('linhaDaSerie.toqueParaAbrir')} style={styles.compacta}>
      <Text style={[styles.titulo, styles.tituloCompacto]}>{textos.titulo}</Text>
      <Text style={styles.valor}>{linha.hoje ?? '—'}</Text>
      <Text style={[styles.estado, linha.estado === 'erro' ? styles.estadoErro : null]}>{textos.estado}</Text>
    </Tocavel>
  );
}

function LinhaEmColunas({ linha, textos, styles }: { linha: LinhaDeSerieProps; textos: Textos; styles: Styles }) {
  const t = useT();
  const { estado, anterior, hoje, detalhe, onTocar } = linha;
  const dica = t(estado === 'atual' ? 'linhaDaSerie.toqueParaAbrir' : 'linhaDaSerie.toqueParaEditar');
  return (
    <Tocavel onTocar={onTocar} rotulo={textos.falado} dica={dica} style={styles.resumo} agrupada>
      <View style={styles.colunas}>
        <View style={COLUNAS.serie}>
          <Text style={styles.titulo}>{textos.titulo}</Text>
          <Text style={styles.estado}>{textos.estado}</Text>
        </View>
        <Text style={[styles.apoio, COLUNAS.anterior]}>{anterior ?? '—'}</Text>
        <Text style={[styles.valor, COLUNAS.hoje]}>{hoje ?? '—'}</Text>
      </View>
      {detalhe ? <Detalhe detalhe={detalhe} styles={styles} /> : null}
    </Tocavel>
  );
}

const FORMATOS = { aberto: LinhaAberta, compacto: LinhaCompacta, colunas: LinhaEmColunas };

/** A borda de destaque marca a linha em que se está mexendo. */
const destacada = ({ estado, formato }: LinhaDeSerieProps): boolean =>
  estado === 'editando' || (estado === 'atual' && formato !== 'colunas');

/**
 * Uma série, na tela simples (uma linha atual) ou no grupo (uma por exercício).
 * Não grava nem lê a sessão: recebe os textos prontos e avisa o que a pessoa fez.
 */
export function LinhaDeSerie(props: LinhaDeSerieProps) {
  const c = useTheme();
  const styles = useMemo(() => makeStyles(c), [c]);
  const textos = useTextos(props);
  const Conteudo = FORMATOS[props.formato];
  return (
    <View style={[styles.linha, destacada(props) ? styles.linhaAtual : null, props.estado === 'erro' ? styles.linhaErro : null]}>
      <Conteudo linha={props} textos={textos} styles={styles} />
      {props.children}
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    // Fundo `card`: o vermelho do tema claro só passa de 4,5:1 sobre ele.
    linha: { gap: 8, backgroundColor: c.card, borderRadius: 14, borderWidth: 1, borderColor: c.cardBorder, paddingHorizontal: 8, paddingVertical: 8 },
    linhaAtual: { borderColor: c.accent },
    linhaErro: { borderColor: c.error },
    resumo: { minHeight: 48, justifyContent: 'center', gap: 4 },
    colunas: { flexDirection: 'row', alignItems: 'flex-start', columnGap: 8 },
    compacta: { minHeight: 48, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 4 },
    cabecalho: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 8 },
    titulo: { color: c.textPrimary, fontSize: 14, fontWeight: '800', flexShrink: 1 },
    tituloCompacto: { flexGrow: 1 },
    estado: { color: c.textSecondary, fontSize: 13, fontWeight: '700' },
    estadoErro: { color: c.error },
    valor: { color: c.textPrimary, fontSize: 16, fontWeight: '800', fontVariant: ['tabular-nums'] },
    apoio: { color: c.textSecondary, fontSize: 13, fontVariant: ['tabular-nums'] },
    acima: { color: c.success, fontWeight: '700' },
    recorde: { color: c.accentInk, fontSize: 13, fontWeight: '800' },
  });
}
