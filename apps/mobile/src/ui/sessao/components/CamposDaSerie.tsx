import { type Ref, useContext, useMemo, useState } from 'react';
import { type LayoutChangeEvent, StyleSheet, Text, TextInput, View } from 'react-native';

import { useT } from '../../shared/i18n';
import type { AppLocale } from '../../shared/i18n/core';
import { formatNumber } from '../../shared/i18n/formatters';
import { useTheme } from '../../shared/theme';
import { KG_VALUES } from '../cargaValues';
import { type CampoComSeletor as CampoRolavel, type CampoDigitavel, type ModoDoCampo, REPS_NO_SELETOR } from '../estadoDoFormulario';
import type { CampoDaSerie, TipoDeRegistro, ValoresDigitados } from '../formularioDaSerie';
import { cargaParaCampo } from '../valoresDoFormulario';

import { CampoCargaOpcional } from './CampoCargaOpcional';
import { ALTURA_DO_ROTULO, CampoComPassos } from './CampoComPassos';
import { CampoComSeletor } from './CampoComSeletor';
import { ModoDeEntradaContext } from './ModoDeEntradaContext';

/** O que o seletor rolante precisa saber além dos valores. */
export interface SeletorDaSerie {
  carga: { modo: ModoDoCampo; indice: number };
  reps: { modo: ModoDoCampo; indice: number };
  /** A pessoa pediu para digitar: o teclado pode subir. */
  pediuDigitar: boolean;
  onRolar: (campo: CampoRolavel, indice: number) => void;
  onTrocarModo: (campo: CampoRolavel) => void;
  onAjustarCarga: (delta: number) => void;
}

export interface EdicaoDaSerie {
  valores: ValoresDigitados;
  locale: AppLocale;
  onMudar: (campo: CampoDigitavel, texto: string) => void;
  onPasso: (campo: CampoRolavel, direcao: 1 | -1) => void;
  seletor: SeletorDaSerie;
  bloqueada: boolean;
  erro: { campo: CampoDaSerie; texto: string } | null;
  /** Sessão de ficha do personal: a carga opcional não chega a ele. */
  avisarPersonal?: boolean;
  /** Aponta para o campo de carga. */
  campoRef?: Ref<TextInput>;
}

interface Props {
  tipo: TipoDeRegistro;
  cargaOpcional: boolean;
  /** Quem é a série, para os rótulos de leitor de tela: "série 2" ou "A Supino, série 2". */
  quem: string;
  edicao: EdicaoDaSerie;
}

/** Carga (48+56+48), espaço 8 e repetições (48+40+48) lado a lado. */
const LARGURA_LADO_A_LADO = 296;
/** Acima desta escala de fonte o valor não cabe na largura fixa: os campos empilham. */
const ESCALA_QUE_EMPILHA = 1.2;

const textoDaCarga = (valor: string | number, locale: AppLocale): string => {
  if (typeof valor === 'number') return cargaParaCampo(valor, locale);
  return locale === 'pt-BR' ? valor.replace('.', ',') : valor;
};

const erroDe = (edicao: EdicaoDaSerie, campo: CampoDaSerie) => (edicao.erro?.campo === campo ? edicao.erro.texto : null);

/** Os campos da série, conforme o tipo de registro. */
export function CamposDaSerie(props: Props) {
  const { tipo, cargaOpcional, edicao } = props;
  if (tipo === 'cardio') return <CamposDeCardio {...props} />;
  if (tipo === 'hold' || tipo === 'reps_only') {
    return (
      <View style={estilos.coluna}>
        {tipo === 'hold' ? <CampoDeTempo {...props} /> : <CamposDeReps {...props} />}
        {cargaOpcional ? (
          <CampoCargaOpcional
            value={textoDaCarga(edicao.valores.carga, edicao.locale)}
            onChangeText={(texto) => edicao.onMudar('carga', texto)}
            editable={!edicao.bloqueada}
            erro={erroDe(edicao, 'carga')}
            avisarPersonal={edicao.avisarPersonal}
            campoRef={edicao.campoRef}
          />
        ) : null}
      </View>
    );
  }
  return <CamposDeCargaEReps {...props} />;
}

/** Largura e escala de fonte medidas por `onLayout`: decidem se os campos com − e + empilham. */
function useEmpilhamento() {
  const [largura, setLargura] = useState<number | null>(null);
  const [fonteGrande, setFonteGrande] = useState(false);
  return {
    empilhado: fonteGrande || (largura !== null && largura < LARGURA_LADO_A_LADO),
    medirLargura: (e: LayoutChangeEvent) => setLargura(e.nativeEvent.layout.width),
    medirRotulo: (e: LayoutChangeEvent) => setFonteGrande(e.nativeEvent.layout.height > ALTURA_DO_ROTULO * ESCALA_QUE_EMPILHA),
  };
}

/** Carga × repetições com − e + ou, sem o modo "passos", com o seletor rolante. */
function CamposDeCargaEReps({ quem, edicao }: Props) {
  const t = useT();
  const modo = useContext(ModoDeEntradaContext);
  const { empilhado, medirLargura, medirRotulo } = useEmpilhamento();
  if (modo === 'seletor') return <CamposComSeletor quem={quem} edicao={edicao} />;
  const { valores, locale, onMudar, onPasso, bloqueada } = edicao;
  return (
    <View testID="campos-da-serie" onLayout={medirLargura} style={empilhado ? estilos.coluna : estilos.linha}>
      <CampoComPassos
        rotulo={t('sessao.common.cargaKgLabel')}
        rotuloDoCampo={`${t('sessao.common.cargaKgLabel')}, ${quem}`}
        rotuloMenos={t('linhaDaSerie.diminuirCarga', { quem })}
        rotuloMais={t('linhaDaSerie.aumentarCarga', { quem })}
        valor={textoDaCarga(valores.carga, locale)}
        onMudar={(texto) => onMudar('carga', texto)}
        onPasso={(direcao) => onPasso('carga', direcao)}
        teclado="decimal-pad"
        editavel={!bloqueada}
        erro={erroDe(edicao, 'carga')}
        campoRef={edicao.campoRef}
        larguraDoValor={56}
        esticado={empilhado}
        onMedirRotulo={medirRotulo}
      />
      <RepsComPassos quem={quem} edicao={edicao} campo="reps" esticado={empilhado} onMedirRotulo={medirRotulo} />
    </View>
  );
}

function RepsComPassos({ quem, edicao, campo, esticado, onMedirRotulo }: Pick<Props, 'quem' | 'edicao'> & {
  campo: 'reps' | 'repsSo'; esticado: boolean; onMedirRotulo?: (evento: LayoutChangeEvent) => void;
}) {
  const t = useT();
  return (
    <CampoComPassos
      rotulo={t('sessao.common.repsLabel')}
      rotuloDoCampo={`${t('linhaDaSerie.repeticoes')}, ${quem}`}
      rotuloMenos={t('linhaDaSerie.diminuirReps', { quem })}
      rotuloMais={t('linhaDaSerie.aumentarReps', { quem })}
      valor={String(edicao.valores.repeticoes)}
      onMudar={(texto) => edicao.onMudar(campo, texto)}
      onPasso={(direcao) => edicao.onPasso('reps', direcao)}
      teclado="number-pad"
      editavel={!edicao.bloqueada}
      erro={erroDe(edicao, 'repeticoes')}
      larguraDoValor={40}
      esticado={esticado}
      onMedirRotulo={onMedirRotulo}
    />
  );
}

function CamposComSeletor({ quem, edicao }: Pick<Props, 'quem' | 'edicao'>) {
  const t = useT();
  const { valores, locale, onMudar, seletor, bloqueada } = edicao;
  return (
    <View style={estilos.seletores}>
      <CampoComSeletor
        rotulo={t('sessao.common.cargaKgLabel')}
        rotuloDoCampo={`${t('sessao.common.cargaKgLabel')}, ${quem}`}
        {...seletor.carga}
        quantos={KG_VALUES.length}
        formatarItem={(i) => formatNumber(KG_VALUES[i], locale)}
        onRolar={(indice) => seletor.onRolar('carga', indice)}
        onTrocarModo={() => seletor.onTrocarModo('carga')}
        valor={textoDaCarga(valores.carga, locale)}
        onMudar={(texto) => onMudar('carga', texto)}
        teclado="decimal-pad"
        editavel={!bloqueada}
        autoFocus={seletor.pediuDigitar && seletor.reps.modo !== 'text'}
        erro={erroDe(edicao, 'carga')}
        campoRef={edicao.campoRef}
        ajustes={{ locale, onAjustar: seletor.onAjustarCarga }}
      />
      <CampoComSeletor
        rotulo={t('sessao.common.repsLabel')}
        rotuloDoCampo={`${t('linhaDaSerie.repeticoes')}, ${quem}`}
        {...seletor.reps}
        quantos={REPS_NO_SELETOR}
        formatarItem={(i) => String(i + 1)}
        onRolar={(indice) => seletor.onRolar('reps', indice)}
        onTrocarModo={() => seletor.onTrocarModo('reps')}
        valor={String(valores.repeticoes)}
        onMudar={(texto) => onMudar('reps', texto)}
        teclado="number-pad"
        editavel={!bloqueada}
        autoFocus={seletor.pediuDigitar}
        erro={erroDe(edicao, 'repeticoes')}
      />
    </View>
  );
}

/** Só repetições: com − e + no modo "passos"; senão, o campo digitado de sempre. */
function CamposDeReps({ quem, edicao }: Props) {
  const t = useT();
  const modo = useContext(ModoDeEntradaContext);
  if (modo === 'passos') return <RepsComPassos quem={quem} edicao={edicao} campo="repsSo" esticado={false} />;
  return (
    <CampoSimples
      edicao={edicao}
      rotulo={t('sessao.common.repsLabel')}
      rotuloDoCampo={`${t('linhaDaSerie.repeticoes')}, ${quem}`}
      valor={String(edicao.valores.repeticoes)}
      campo="repsSo"
      teclado="number-pad"
      placeholder="0"
      erro={erroDe(edicao, 'repeticoes')}
      autoFocus
    />
  );
}

function CampoDeTempo({ quem, edicao }: Props) {
  const t = useT();
  const modo = useContext(ModoDeEntradaContext);
  return (
    <CampoSimples
      edicao={edicao}
      rotulo={t('sessao.detalhe.duracaoSegundosLabel')}
      rotuloDoCampo={`${t('sessao.detalhe.duracaoSegundosLabel')}, ${quem}`}
      valor={edicao.valores.segundos}
      campo="hold"
      teclado="number-pad"
      placeholder="0"
      erro={erroDe(edicao, 'duracao')}
      autoFocus={modo === 'seletor'}
    />
  );
}

function CamposDeCardio({ quem, edicao }: Props) {
  const t = useT();
  const { valores } = edicao;
  const campo = (
    nome: CampoDigitavel, rotulo: string, valor: string, teclado: 'decimal-pad' | 'number-pad', placeholder: string, erro: string | null,
  ) => (
    <CampoSimples
      edicao={edicao} campo={nome} rotulo={rotulo} rotuloDoCampo={`${rotulo}, ${quem}`} valor={valor}
      teclado={teclado} placeholder={t(`sessao.detalhe.${placeholder}`)} erro={erro}
    />
  );
  const erroDaDuracao = erroDe(edicao, 'duracao');
  return (
    <View style={estilos.cardio}>
      {campo('duracaoMin', t('linhaDaSerie.minutos'), valores.minutos, 'number-pad', 'minPlaceholder', erroDaDuracao)}
      {campo('duracaoSeg', t('linhaDaSerie.segundos'), valores.segundos, 'number-pad', 'segPlaceholder', null)}
      {campo('intensidade', t('sessao.detalhe.intensidadeLabel'), valores.intensidade, 'decimal-pad', 'opcionalPlaceholder', erroDe(edicao, 'intensidade'))}
      {campo('distancia', t('sessao.detalhe.distanciaMLabel'), valores.distancia, 'decimal-pad', 'opcionalPlaceholder', erroDe(edicao, 'distancia'))}
    </View>
  );
}

function CampoSimples({ edicao, rotulo, rotuloDoCampo, valor, campo, teclado, placeholder, erro, autoFocus }: {
  edicao: EdicaoDaSerie; rotulo: string; rotuloDoCampo: string; valor: string; campo: CampoDigitavel;
  teclado: 'decimal-pad' | 'number-pad'; placeholder: string; erro: string | null; autoFocus?: boolean;
}) {
  const c = useTheme();
  const styles = useMemo(() => makeStyles(c), [c]);
  return (
    <View style={styles.campo}>
      <Text style={styles.rotulo}>{rotulo}</Text>
      <TextInput
        accessibilityLabel={rotuloDoCampo}
        style={[styles.entrada, erro ? styles.comErro : null]}
        value={valor}
        onChangeText={(texto) => edicao.onMudar(campo, texto)}
        selectTextOnFocus
        keyboardType={teclado}
        placeholder={placeholder}
        placeholderTextColor={c.inputPlaceholder}
        textAlign="center"
        editable={!edicao.bloqueada}
        autoFocus={autoFocus}
      />
      {erro ? <Text accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.erro}>{erro}</Text> : null}
    </View>
  );
}

const estilos = StyleSheet.create({
  linha: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  coluna: { flexDirection: 'column', gap: 8 },
  seletores: { flexDirection: 'row', gap: 12 },
  cardio: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    campo: { flexGrow: 1, flexBasis: 120, gap: 6 },
    rotulo: { color: c.textSecondary, fontSize: 12, fontWeight: '700' },
    entrada: { minHeight: 56, borderRadius: 14, borderWidth: 1, borderColor: c.inputBorder, backgroundColor: c.inputBg, color: c.inputText, fontSize: 24, fontWeight: '700' },
    comErro: { borderColor: c.error },
    erro: { color: c.error, fontSize: 13 },
  });
}
