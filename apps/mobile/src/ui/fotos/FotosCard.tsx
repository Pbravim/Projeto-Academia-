import DateTimePicker from '@react-native-community/datetimepicker';
import { Image } from 'expo-image';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  diaDe, type FotoDeProgresso, type FotosDeProgresso, FotoSemPermissaoError, instanteDoDia, type OrigemDaFoto,
  type Pose, POSES,
} from '../../domain/fotos/fotosDeProgresso';
import { useAreaSegura } from '../shared/areaSegura';
import { ConfirmDialog } from '../shared/components/ConfirmDialog';
import { useLocale, useT } from '../shared/i18n';
import { formatMediumDate } from '../shared/i18n/formatters';
import { useTabActive } from '../shared/tabActivity';
import { useTheme } from '../shared/theme';

import { agruparPorDia, montarComparacao, posesComparaveis } from './fotosModel';

export interface FotosDependencies {
  fotos: FotosDeProgresso;
  now: () => Date;
  registrarErro: (onde: string, erro: unknown) => void;
  /** As fotos são por conta: avisa quando a sessão muda, para a tela reler. */
  aoMudarConta?: (ouvinte: () => void) => () => void;
}

interface Escolha { pose: Pose; antes: string | null; depois: string | null }

/** Fotos de progresso do aluno: por dia e pose, guardadas só no aparelho, com comparação lado a lado. */
export function FotosCard({ dependencies }: { dependencies: FotosDependencies }) {
  const c = useTheme();
  const t = useT();
  const locale = useLocale();
  const styles = useMemo(() => makeStyles(c), [c]);
  const { top, bottom } = useAreaSegura();

  const [fotos, setFotos] = useState<FotoDeProgresso[]>([]);
  const [diaVisto, setDiaVisto] = useState<string | null>(null);
  const [diaEmEdicao, setDiaEmEdicao] = useState<string | null>(null);
  const [escolhendoData, setEscolhendoData] = useState(false);
  const [ocupada, setOcupada] = useState<Pose | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [excluir, setExcluir] = useState<FotoDeProgresso | null>(null);
  const [comparando, setComparando] = useState<Escolha | null>(null);
  const [falhaAoLer, setFalhaAoLer] = useState(false);

  const carregar = useCallback(async () => {
    try {
      setFotos(await dependencies.fotos.listar());
      setFalhaAoLer(false);
    } catch (e) {
      dependencies.registrarErro('fotos.carregar', e);
      setFalhaAoLer(true);
    }
  }, [dependencies]);

  const abaAtiva = useTabActive();
  useEffect(() => { if (abaAtiva) void carregar(); }, [abaAtiva, carregar]);
  useEffect(() => dependencies.aoMudarConta?.(() => { void carregar(); }), [dependencies, carregar]);

  const dias = useMemo(() => agruparPorDia(fotos), [fotos]);
  const comparaveis = useMemo(() => posesComparaveis(fotos), [fotos]);
  const dia = dias.find((d) => d.data === diaVisto) ?? dias[0];
  const emEdicao = diaEmEdicao ? dias.find((d) => d.data === diaEmEdicao)?.fotos ?? {} : {};
  const comparacao = comparando ? montarComparacao(fotos, comparando.pose, comparando) : null;
  const dataNaTela = (data: string) => formatMediumDate(instanteDoDia(data), locale);

  const abrirDia = (data: string) => {
    setErro(null);
    setEscolhendoData(false);
    setDiaEmEdicao(data);
  };

  const fecharDia = () => {
    if (diaEmEdicao && dias.some((d) => d.data === diaEmEdicao)) setDiaVisto(diaEmEdicao);
    setDiaEmEdicao(null);
  };

  const adicionar = async (origem: OrigemDaFoto, pose: Pose) => {
    if (!diaEmEdicao || ocupada) return;
    setErro(null);
    setOcupada(pose);
    try {
      await dependencies.fotos.adicionar(origem, diaEmEdicao, pose);
      await carregar();
    } catch (e) {
      if (e instanceof FotoSemPermissaoError) {
        setErro(t('fotos.erro.semPermissao'));
      } else {
        dependencies.registrarErro('fotos.adicionar', e);
        setErro(t('fotos.erro.salvar'));
      }
    } finally {
      setOcupada(null);
    }
  };

  const confirmarExclusao = async () => {
    const foto = excluir;
    setExcluir(null);
    if (!foto) return;
    try {
      await dependencies.fotos.remover(foto);
      await carregar();
    } catch (e) {
      dependencies.registrarErro('fotos.excluir', e);
      setErro(t('fotos.erro.excluir'));
    }
  };

  const chip = (chave: string, texto: string, selecionado: boolean, aoTocar: () => void, testID: string) => (
    <Pressable
      key={chave}
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected: selecionado }}
      onPress={aoTocar}
      style={[styles.chip, selecionado ? styles.chipSelecionado : null]}
    >
      <Text style={[styles.chipTexto, selecionado ? styles.chipTextoSelecionado : null]}>{texto}</Text>
    </Pressable>
  );

  const lado = (rotulo: string, foto: FotoDeProgresso, testID: string) => (
    <View style={styles.lado} testID={testID}>
      <Text style={styles.rotulo}>{rotulo}</Text>
      <Image
        source={{ uri: foto.uri }}
        style={styles.fotoGrande}
        contentFit="contain"
        cachePolicy="none"
        accessibilityLabel={t('fotos.descricao', { pose: t(`fotos.pose.${foto.pose}`), data: dataNaTela(foto.data) })}
      />
      <Text style={styles.linhaData}>{dataNaTela(foto.data)}</Text>
    </View>
  );

  return (
    <View style={styles.card} testID="fotos-card">
      <Text style={styles.titulo}>{t('fotos.titulo')}</Text>
      <Text style={styles.dica}>{t('fotos.privacidade')}</Text>

      {dia ? (
        <>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {dias.map((d) => chip(d.data, dataNaTela(d.data), d.data === dia.data, () => setDiaVisto(d.data), `fotos-dia-${d.data}`))}
          </ScrollView>
          <Pressable
            testID="fotos-abrir-dia"
            accessibilityRole="button"
            accessibilityLabel={t('fotos.editarDia', { data: dataNaTela(dia.data) })}
            onPress={() => abrirDia(dia.data)}
            style={styles.grade}
          >
            {POSES.map((pose) => {
              const foto = dia.fotos[pose];
              return (
                <View key={pose} style={styles.celula}>
                  {foto ? (
                    <View testID={`fotos-miniatura-${pose}`}>
                      <Image source={{ uri: foto.uri }} style={styles.miniatura} contentFit="cover" cachePolicy="none" />
                    </View>
                  ) : (
                    <View style={[styles.miniatura, styles.semFoto]}><Text style={styles.semFotoTexto}>+</Text></View>
                  )}
                  <Text style={styles.dica} numberOfLines={1}>{t(`fotos.pose.${pose}`)}</Text>
                </View>
              );
            })}
          </Pressable>
        </>
      ) : falhaAoLer ? (
        <>
          <Text style={styles.erro} accessibilityLiveRegion="polite">{t('fotos.erro.ler')}</Text>
          <Pressable testID="fotos-tentar" accessibilityRole="button" onPress={() => { void carregar(); }} style={styles.botaoSecundario}>
            <Text style={styles.botaoSecundarioTexto}>{t('fotos.tentarDeNovo')}</Text>
          </Pressable>
        </>
      ) : (
        <Text style={styles.texto}>{t('fotos.vazio')}</Text>
      )}

      <Pressable testID="fotos-adicionar" accessibilityRole="button" onPress={() => abrirDia(diaDe(dependencies.now()))} style={styles.botao}>
        <Text style={styles.botaoTexto}>{t('fotos.adicionar')}</Text>
      </Pressable>
      {comparaveis.length > 0 ? (
        <Pressable
          testID="fotos-comparar"
          accessibilityRole="button"
          onPress={() => setComparando({ pose: comparaveis[0], antes: null, depois: null })}
          style={styles.botaoSecundario}
        >
          <Text style={styles.botaoSecundarioTexto}>{t('fotos.comparar')}</Text>
        </Pressable>
      ) : dia ? (
        <Text style={styles.dica}>{t('fotos.comparacaoIndisponivel')}</Text>
      ) : null}

      <Modal visible={diaEmEdicao !== null} animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={fecharDia}>
        {diaEmEdicao ? (
          <View style={[styles.janela, { paddingTop: top }]}>
          <ScrollView style={styles.modal} contentContainerStyle={[styles.modalConteudo, { paddingBottom: bottom + 24 }]}>
            <Text style={styles.titulo}>{t('fotos.diaTitulo')}</Text>
            <Text style={styles.texto}>{t('fotos.diaDica')}</Text>

            <Text style={styles.rotulo}>{t('fotos.data')}</Text>
            <Pressable testID="fotos-data" accessibilityRole="button" style={styles.input} onPress={() => setEscolhendoData(true)}>
              <Text style={styles.inputTexto}>{dataNaTela(diaEmEdicao)}</Text>
            </Pressable>
            {escolhendoData ? (
              <DateTimePicker
                value={instanteDoDia(diaEmEdicao)}
                mode="date"
                maximumDate={dependencies.now()}
                onChange={(_evento, data) => {
                  setEscolhendoData(false);
                  if (data) setDiaEmEdicao(diaDe(data));
                }}
              />
            ) : null}

            {POSES.map((pose) => {
              const foto = emEdicao[pose];
              const nome = t(`fotos.pose.${pose}`);
              return (
                <View key={pose} style={styles.linha} testID={`fotos-pose-${pose}`}>
                  {foto ? (
                    <Image source={{ uri: foto.uri }} style={styles.previa} contentFit="cover" cachePolicy="none" />
                  ) : (
                    <View style={[styles.previa, styles.semFoto]}><Text style={styles.semFotoTexto}>+</Text></View>
                  )}
                  <View style={styles.linhaCorpo}>
                    <Text style={styles.linhaData}>{nome}</Text>
                    <Text style={styles.dica}>{t(ocupada === pose ? 'fotos.salvando' : foto ? 'fotos.comFoto' : 'fotos.semFoto')}</Text>
                    <View style={styles.acoes}>
                      <Pressable
                        testID={`fotos-camera-${pose}`} accessibilityRole="button" accessibilityLabel={`${t('fotos.camera')}: ${nome}`}
                        disabled={ocupada !== null} style={styles.acao} onPress={() => { void adicionar('camera', pose); }}
                      >
                        <Text style={styles.acaoTexto}>{t('fotos.camera')}</Text>
                      </Pressable>
                      <Pressable
                        testID={`fotos-galeria-${pose}`} accessibilityRole="button" accessibilityLabel={`${t('fotos.galeria')}: ${nome}`}
                        disabled={ocupada !== null} style={styles.acao} onPress={() => { void adicionar('galeria', pose); }}
                      >
                        <Text style={styles.acaoTexto}>{t('fotos.galeria')}</Text>
                      </Pressable>
                      {foto ? (
                        <Pressable
                          testID={`fotos-excluir-${pose}`} accessibilityRole="button" accessibilityLabel={`${t('fotos.excluir')}: ${nome}`}
                          disabled={ocupada !== null} style={styles.acao} onPress={() => setExcluir(foto)}
                        >
                          <Text style={styles.acaoExcluir}>{t('fotos.excluir')}</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  </View>
                </View>
              );
            })}

            {erro ? <Text style={styles.erro} testID="fotos-erro" accessibilityLiveRegion="polite">{erro}</Text> : null}

            <Pressable testID="fotos-concluir" accessibilityRole="button" onPress={fecharDia} style={styles.botao}>
              <Text style={styles.botaoTexto}>{t('fotos.concluir')}</Text>
            </Pressable>
            {/* Dentro do editor: no iOS um segundo Modal irmão não abre por cima do primeiro. */}
            <ConfirmDialog
              visible={excluir !== null}
              title={t('fotos.confirmarExclusaoTitulo')}
              message={t('fotos.confirmarExclusaoMensagem')}
              confirmLabel={t('fotos.excluir')}
              cancelLabel={t('common.cancel')}
              destructive
              onConfirm={() => { void confirmarExclusao(); }}
              onCancel={() => setExcluir(null)}
            />
          </ScrollView>
          </View>
        ) : null}
      </Modal>

      <Modal visible={comparando !== null} animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={() => setComparando(null)}>
        {comparando ? (
          <View style={[styles.janela, { paddingTop: top }]}>
          <ScrollView style={styles.modal} contentContainerStyle={[styles.modalConteudo, { paddingBottom: bottom + 24 }]}>
            <Text style={styles.titulo}>{t('fotos.comparar')}</Text>
            <View style={styles.chips}>
              {comparaveis.map((pose) => chip(
                pose, t(`fotos.pose.${pose}`), pose === comparando.pose,
                () => setComparando({ pose, antes: null, depois: null }), `fotos-comparar-pose-${pose}`,
              ))}
            </View>
            {comparacao ? (
              <>
                <Text style={styles.rotulo}>{t('fotos.antes')}</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                  {comparacao.dias.map((d) => chip(
                    d, dataNaTela(d), d === comparacao.antes.data,
                    () => setComparando({ ...comparando, antes: d }), `fotos-antes-${d}`,
                  ))}
                </ScrollView>
                <Text style={styles.rotulo}>{t('fotos.depois')}</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                  {comparacao.dias.map((d) => chip(
                    d, dataNaTela(d), d === comparacao.depois.data,
                    () => setComparando({ ...comparando, depois: d }), `fotos-depois-${d}`,
                  ))}
                </ScrollView>
                <View style={styles.lados}>
                  {lado(t('fotos.antes'), comparacao.antes, 'fotos-lado-antes')}
                  {lado(t('fotos.depois'), comparacao.depois, 'fotos-lado-depois')}
                </View>
              </>
            ) : (
              <Text style={styles.texto}>{t('fotos.comparacaoIndisponivel')}</Text>
            )}
            <Pressable testID="fotos-fechar-comparacao" accessibilityRole="button" onPress={() => setComparando(null)} style={styles.botaoSecundario}>
              <Text style={styles.botaoSecundarioTexto}>{t('fotos.fechar')}</Text>
            </Pressable>
          </ScrollView>
          </View>
        ) : null}
      </Modal>

    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    card: { backgroundColor: c.card, borderRadius: 24, padding: 20, gap: 12, borderWidth: 1, borderColor: c.cardBorder },
    titulo: { color: c.textPrimary, fontSize: 20, fontWeight: '800' },
    texto: { color: c.textSecondary, fontSize: 14, lineHeight: 20 },
    dica: { color: c.textSecondary, fontSize: 12, lineHeight: 17 },
    rotulo: { color: c.textLabel, fontSize: 12, fontWeight: '700' },
    chips: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
    chip: {
      minHeight: 44, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: c.cardBorder,
      backgroundColor: c.cardAlt, alignItems: 'center', justifyContent: 'center',
    },
    chipSelecionado: { backgroundColor: c.accent, borderColor: c.accent },
    chipTexto: { color: c.textLabel, fontSize: 13, fontWeight: '700' },
    chipTextoSelecionado: { color: c.accentText },
    grade: { flexDirection: 'row', gap: 8 },
    celula: { flex: 1, gap: 4, alignItems: 'center' },
    miniatura: { width: '100%', aspectRatio: 3 / 4, borderRadius: 12, backgroundColor: c.cardAlt },
    semFoto: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: c.cardBorder },
    semFotoTexto: { color: c.textSecondary, fontSize: 22, fontWeight: '700' },
    botao: { minHeight: 48, borderRadius: 14, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
    botaoTexto: { color: c.accentText, fontSize: 15, fontWeight: '800' },
    botaoSecundario: { minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: c.cardBorder, alignItems: 'center', justifyContent: 'center' },
    botaoSecundarioTexto: { color: c.textPrimary, fontSize: 15, fontWeight: '700' },
    // A faixa da barra de status é escura como o topo do app: os ícones dela são claros.
    janela: { flex: 1, backgroundColor: c.tabBar },
    modal: { flex: 1, backgroundColor: c.background },
    modalConteudo: { padding: 20, gap: 12 },
    input: {
      minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: c.inputBorder, backgroundColor: c.inputBg,
      paddingHorizontal: 14, justifyContent: 'center',
    },
    inputTexto: { color: c.inputText, fontSize: 15 },
    linha: { flexDirection: 'row', gap: 12, backgroundColor: c.card, borderRadius: 14, borderWidth: 1, borderColor: c.cardBorder, padding: 10 },
    previa: { width: 84, aspectRatio: 3 / 4, borderRadius: 10, backgroundColor: c.cardAlt },
    linhaCorpo: { flex: 1, gap: 2 },
    linhaData: { color: c.textPrimary, fontSize: 14, fontWeight: '700' },
    acoes: { flexDirection: 'row', flexWrap: 'wrap' },
    acao: { minHeight: 44, minWidth: 44, paddingRight: 14, alignItems: 'center', justifyContent: 'center' },
    acaoTexto: { color: c.accentInk, fontSize: 13, fontWeight: '700' },
    acaoExcluir: { color: c.error, fontSize: 13, fontWeight: '700' },
    lados: { flexDirection: 'row', gap: 8 },
    lado: { flex: 1, gap: 4, alignItems: 'center' },
    fotoGrande: { width: '100%', aspectRatio: 3 / 4, borderRadius: 12, backgroundColor: c.cardAlt },
    erro: { color: c.error, fontSize: 14, fontWeight: '600' },
  });
}
