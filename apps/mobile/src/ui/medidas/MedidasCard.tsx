import DateTimePicker from '@react-native-community/datetimepicker';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import type { PerfilCorporal, Sexo } from '../../domain/medidas/gorduraCorporal';
import {
  chaveDaCircunferencia, chaveDaDobra, type ChaveDeMedida, CIRCUNFERENCIAS, DOBRAS, MedidaCorporal,
  type MedidaCorporalPrimitives, type MedidaCorporalRepository, MedidaValidationError, OBSERVACAO_MAXIMA,
} from '../../domain/medidas/medidas';
import type { FotosDependencies } from '../fotos/FotosCard';
import { useAreaSegura } from '../shared/areaSegura';
import { AreaComTecladoSoAndroid } from '../shared/components/AreaComTecladoSoAndroid';
import { ConfirmDialog } from '../shared/components/ConfirmDialog';
import { useLocale, useT } from '../shared/i18n';
import { formatFixedDecimal, formatMediumDate } from '../shared/i18n/formatters';
import { LineChart } from '../shared/LineChart';
import { useTabActive } from '../shared/tabActivity';
import { useTheme } from '../shared/theme';

import type { MedidaDoPersonal } from './medidasDoPersonal';
import {
  buildMedidasViewModel, camposDaMedida, type CamposDeMedida, lerFormulario, mascararNascimento, nascimentoDoTexto,
  type SerieDeMedida, textoDoNascimento,
} from './medidasModel';

export interface MedidasDependencies {
  repository: MedidaCorporalRepository;
  perfil: { ler(): Promise<PerfilCorporal | null>; salvar(perfil: PerfilCorporal): Promise<void> };
  idGenerator: () => string;
  now: () => Date;
  registrarErro: (onde: string, erro: unknown) => void;
  /** Medidas das avaliações publicadas pelo personal, só para leitura. Ausente = o cartão mostra só o registro do aluno. */
  doPersonal?: () => Promise<MedidaDoPersonal[]>;
  /** As avaliações são por conta: avisa quando a sessão muda, para a tela reler. */
  aoMudarConta?: (ouvinte: () => void) => () => void;
  /** Ausente = perfil sem o cartão de fotos de progresso. */
  fotos?: FotosDependencies;
}

interface Formulario {
  id: string | null;
  data: Date;
  campos: CamposDeMedida;
  observacao: string;
  sexo: Sexo | null;
  nascimento: string;
}

const HISTORICO_VISIVEL = 5;

/** Circunferências e dobras do aluno: última medição, gráfico por medida, registro e histórico. */
export function MedidasCard({ dependencies }: { dependencies: MedidasDependencies }) {
  const c = useTheme();
  const t = useT();
  const locale = useLocale();
  const styles = useMemo(() => makeStyles(c), [c]);
  const { top, bottom } = useAreaSegura();

  const [medidas, setMedidas] = useState<MedidaCorporalPrimitives[]>([]);
  const [perfil, setPerfil] = useState<PerfilCorporal | null>(null);
  const [doPersonal, setDoPersonal] = useState<MedidaDoPersonal[]>([]);
  const [serie, setSerie] = useState<SerieDeMedida | null>(null);
  const [formulario, setFormulario] = useState<Formulario | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [escolhendoData, setEscolhendoData] = useState(false);
  const [excluir, setExcluir] = useState<string | null>(null);
  const [historicoInteiro, setHistoricoInteiro] = useState(false);

  const carregar = useCallback(async () => {
    try {
      const [lista, guardado] = await Promise.all([dependencies.repository.list(), dependencies.perfil.ler()]);
      setMedidas(lista.map((m) => m.toPrimitives()));
      setPerfil(guardado);
    } catch (e) {
      dependencies.registrarErro('medidas.carregar', e);
    }
  }, [dependencies]);

  // As avaliações vêm do servidor, à parte do registro local: salvar e excluir não esperam por elas.
  const pedidoDoPersonal = useRef(0);
  const carregarDoPersonal = useCallback(async (limpar = false) => {
    const pedido = ++pedidoDoPersonal.current;
    if (limpar) setDoPersonal([]);
    if (!dependencies.doPersonal) return;
    try {
      const recebidas = await dependencies.doPersonal();
      // Resposta de um pedido antigo (outra conta, por exemplo) não entra.
      if (pedido === pedidoDoPersonal.current) setDoPersonal(recebidas);
    } catch (e) {
      dependencies.registrarErro('medidas.doPersonal', e);
    }
  }, [dependencies]);

  // Recarrega a cada volta à aba: o backup pode ter trazido medições de outro aparelho.
  const abaAtiva = useTabActive();
  useEffect(() => { if (abaAtiva) { void carregar(); void carregarDoPersonal(); } }, [abaAtiva, carregar, carregarDoPersonal]);
  // Troca de conta: o que estava na tela era de outra pessoa.
  useEffect(() => dependencies.aoMudarConta?.(() => { void carregar(); void carregarDoPersonal(true); }), [dependencies, carregar, carregarDoPersonal]);

  const vm = useMemo(() => buildMedidasViewModel(medidas, perfil, locale, serie, doPersonal), [medidas, perfil, locale, serie, doPersonal]);
  const formatarEixo = useCallback(
    (v: number) => `${formatFixedDecimal(v, locale, 1)}${vm.unidade === '%' ? '%' : ` ${vm.unidade}`}`,
    [locale, vm.unidade],
  );
  const nomeDaSerie = (chave: SerieDeMedida) => (chave === 'gordura' ? t('medidas.gordura') : t(`medidas.${chave}`));

  const abrir = (medida?: MedidaCorporalPrimitives) => {
    setErro(null);
    setEscolhendoData(false);
    setFormulario({
      id: medida?.id ?? null,
      data: medida ? new Date(medida.dataRegistro) : dependencies.now(),
      campos: medida ? camposDaMedida(medida.valores, locale) : {},
      observacao: medida?.observacao ?? '',
      sexo: perfil?.sexo ?? null,
      nascimento: perfil ? textoDoNascimento(perfil.nascimento) : '',
    });
  };

  const mudar = (parte: Partial<Formulario>) => setFormulario((atual) => (atual ? { ...atual, ...parte } : atual));

  const salvar = async () => {
    if (!formulario || salvando) return;
    const { valores, invalidas } = lerFormulario(formulario.campos);
    if (invalidas.length > 0) {
      setErro(t('medidas.erro.valorInvalido', { medida: t(`medidas.${invalidas[0]}`) }));
      return;
    }
    const agora = dependencies.now();
    const nascimento = formulario.nascimento.trim() ? nascimentoDoTexto(formulario.nascimento, agora) : null;
    if (formulario.nascimento.trim() && !nascimento) {
      setErro(t('medidas.erro.nascimentoInvalido'));
      return;
    }
    // Só um dos dois não serve ao cálculo; avisar é melhor que descartar calado.
    if (Boolean(formulario.sexo) !== Boolean(nascimento)) {
      setErro(t('medidas.erro.perfilIncompleto'));
      return;
    }
    setSalvando(true);
    try {
      const medida = MedidaCorporal.create({
        id: formulario.id ?? dependencies.idGenerator(), dataRegistro: formulario.data, valores,
        observacao: formulario.observacao, agora,
      });
      await dependencies.repository.save(medida);
      if (formulario.sexo && nascimento) await dependencies.perfil.salvar({ sexo: formulario.sexo, nascimento });
      setFormulario(null);
      await carregar();
    } catch (e) {
      if (e instanceof MedidaValidationError) {
        setErro(t(e.motivo === 'vazia' ? 'medidas.erro.vazia' : e.motivo === 'data-futura' ? 'medidas.erro.dataFutura' : 'medidas.erro.valorInvalido', { medida: '' }));
      } else {
        dependencies.registrarErro('medidas.salvar', e);
        setErro(t('medidas.erro.salvar'));
      }
    } finally {
      setSalvando(false);
    }
  };

  const confirmarExclusao = async () => {
    const id = excluir;
    setExcluir(null);
    if (!id) return;
    try {
      await dependencies.repository.delete(id);
      await carregar();
    } catch (e) {
      dependencies.registrarErro('medidas.excluir', e);
    }
  };

  const campo = (chave: ChaveDeMedida, unidade: string) => (
    <View key={chave} style={styles.campo}>
      <Text style={styles.campoRotulo}>{t(`medidas.${chave}`)}</Text>
      <TextInput
        testID={`medida-${chave}`}
        style={styles.input}
        value={formulario?.campos[chave] ?? ''}
        onChangeText={(texto) => mudar({ campos: { ...formulario?.campos, [chave]: texto } })}
        keyboardType="decimal-pad"
        placeholder={unidade}
        placeholderTextColor={c.inputPlaceholder}
        accessibilityLabel={`${t(`medidas.${chave}`)} (${unidade})`}
        editable={!salvando}
      />
    </View>
  );

  const historico = historicoInteiro ? vm.historico : vm.historico.slice(0, HISTORICO_VISIVEL);

  return (
    <View style={styles.card} testID="medidas-card">
      <Text style={styles.titulo}>{t('medidas.titulo')}</Text>

      {vm.vazio ? (
        <Text style={styles.texto}>{t('medidas.vazio')}</Text>
      ) : (
        <>
          {vm.ultima ? (
            <View style={styles.resumo}>
              <View style={styles.resumoItem}>
                <Text style={styles.rotulo}>{t('medidas.ultimaMedicao')}</Text>
                <Text style={styles.valor}>{vm.ultima.data}</Text>
              </View>
              <View style={styles.resumoItem}>
                <Text style={styles.rotulo}>{t('medidas.gordura')}</Text>
                <Text style={styles.valor} testID="medidas-gordura">{vm.ultima.gordura ?? t('medidas.semGordura')}</Text>
                {vm.ultima.protocolo ? <Text style={styles.dica}>{t(`medidas.protocolo.${vm.ultima.protocolo}`)}</Text> : null}
              </View>
            </View>
          ) : null}
          {vm.ultima && !vm.ultima.gordura && !vm.historico[0]?.doPersonal ? <Text style={styles.dica}>{t(perfil ? 'medidas.faltamDobras' : 'medidas.faltaPerfil')}</Text> : null}

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.series}>
            {vm.series.map((opcao) => (
              <Pressable
                key={opcao.chave}
                testID={`medidas-serie-${opcao.chave}`}
                accessibilityRole="button"
                accessibilityState={{ selected: opcao.selecionada }}
                onPress={() => setSerie(opcao.chave)}
                style={[styles.chip, opcao.selecionada ? styles.chipSelecionado : null]}
              >
                <Text style={[styles.chipTexto, opcao.selecionada ? styles.chipTextoSelecionado : null]}>{nomeDaSerie(opcao.chave)}</Text>
              </Pressable>
            ))}
          </ScrollView>
          {vm.pontos.length > 1 ? (
            <LineChart points={vm.pontos} formatValue={formatarEixo} />
          ) : vm.pontos.length === 1 ? (
            <Text style={styles.texto}>{t('medidas.umPonto', { valor: formatarEixo(vm.pontos[0].value) })}</Text>
          ) : null}
        </>
      )}

      <Pressable testID="medidas-registrar" accessibilityRole="button" onPress={() => abrir()} style={styles.botao}>
        <Text style={styles.botaoTexto}>{t('medidas.registrar')}</Text>
      </Pressable>

      {historico.length > 0 ? (
        <View style={styles.historico}>
          <Text style={styles.rotulo}>{t('medidas.historico')}</Text>
          {historico.map((item) => (
            <View key={item.id} style={styles.linha} testID={`medida-item-${item.id}`}>
              <View style={styles.linhaTexto}>
                <Text style={styles.linhaData}>{item.data}</Text>
                <Text style={styles.dica}>
                  {t(item.quantidade === 1 ? 'medidas.quantidadeUma' : 'medidas.quantidade', { n: item.quantidade })}
                  {item.gordura ? ` · ${item.gordura}` : ''}
                </Text>
                {item.doPersonal ? <Text style={styles.dica}>{t('medidas.doPersonal')}</Text> : null}
              </View>
              {item.doPersonal ? null : <>
              <Pressable
                testID={`medida-editar-${item.id}`} accessibilityRole="button" style={styles.acao}
                onPress={() => abrir(medidas.find((m) => m.id === item.id))}
              >
                <Text style={styles.acaoTexto}>{t('medidas.editar')}</Text>
              </Pressable>
              <Pressable testID={`medida-excluir-${item.id}`} accessibilityRole="button" style={styles.acao} onPress={() => setExcluir(item.id)}>
                <Text style={styles.acaoExcluir}>{t('medidas.excluir')}</Text>
              </Pressable>
              </>}
            </View>
          ))}
          {vm.historico.length > HISTORICO_VISIVEL && !historicoInteiro ? (
            <Pressable accessibilityRole="button" style={styles.acao} onPress={() => setHistoricoInteiro(true)}>
              <Text style={styles.acaoTexto}>{t('medidas.verTudo', { n: vm.historico.length })}</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      <Modal visible={formulario !== null} animationType="slide" statusBarTranslucent navigationBarTranslucent onRequestClose={() => setFormulario(null)}>
        {formulario ? (
          <AreaComTecladoSoAndroid style={[styles.janela, { paddingTop: top }]}>
          <ScrollView style={styles.modal} contentContainerStyle={[styles.modalConteudo, { paddingBottom: bottom + 24 }]}
            keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
            <Text style={styles.titulo}>{t(formulario.id ? 'medidas.editarTitulo' : 'medidas.registrar')}</Text>
            <Text style={styles.texto}>{t('medidas.formDica')}</Text>

            <Text style={styles.campoRotulo}>{t('medidas.data')}</Text>
            <Pressable testID="medidas-data" accessibilityRole="button" style={styles.input} onPress={() => setEscolhendoData(true)}>
              <Text style={styles.inputTexto}>{formatMediumDate(formulario.data, locale)}</Text>
            </Pressable>
            {escolhendoData ? (
              <DateTimePicker
                value={formulario.data}
                mode="date"
                maximumDate={dependencies.now()}
                onChange={(_evento, data) => {
                  setEscolhendoData(false);
                  if (data) mudar({ data });
                }}
              />
            ) : null}

            <Text style={styles.secao}>{t('medidas.circunferencias')}</Text>
            <View style={styles.grade}>{CIRCUNFERENCIAS.map((local) => campo(chaveDaCircunferencia(local), 'cm'))}</View>

            <Text style={styles.secao}>{t('medidas.dobras')}</Text>
            <Text style={styles.dica}>{t(formulario.sexo ? `medidas.dicaDobras.${formulario.sexo}` : 'medidas.dicaDobras.semSexo')}</Text>
            <View style={styles.grade}>{DOBRAS.map((local) => campo(chaveDaDobra(local), 'mm'))}</View>

            <Text style={styles.secao}>{t('medidas.perfilTitulo')}</Text>
            <Text style={styles.dica}>{t('medidas.perfilDica')}</Text>
            <View style={styles.series}>
              {(['masculino', 'feminino'] as const).map((sexo) => (
                <Pressable
                  key={sexo}
                  testID={`medidas-sexo-${sexo}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: formulario.sexo === sexo }}
                  onPress={() => mudar({ sexo: formulario.sexo === sexo ? null : sexo })}
                  style={[styles.chip, formulario.sexo === sexo ? styles.chipSelecionado : null]}
                >
                  <Text style={[styles.chipTexto, formulario.sexo === sexo ? styles.chipTextoSelecionado : null]}>{t(`medidas.sexo.${sexo}`)}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.campoRotulo}>{t('medidas.nascimento')}</Text>
            <TextInput
              testID="medidas-nascimento"
              style={styles.input}
              value={formulario.nascimento}
              onChangeText={(texto) => mudar({ nascimento: mascararNascimento(texto) })}
              keyboardType="number-pad"
              placeholder={t('medidas.nascimentoPlaceholder')}
              placeholderTextColor={c.inputPlaceholder}
              editable={!salvando}
            />

            <Text style={styles.campoRotulo}>{t('medidas.observacao')}</Text>
            <TextInput
              testID="medidas-observacao"
              style={styles.input}
              value={formulario.observacao}
              onChangeText={(observacao) => mudar({ observacao })}
              maxLength={OBSERVACAO_MAXIMA}
              placeholderTextColor={c.inputPlaceholder}
              editable={!salvando}
            />

            {erro ? <Text style={styles.erro} testID="medidas-erro">{erro}</Text> : null}

            <Pressable testID="medidas-salvar" accessibilityRole="button" onPress={() => { void salvar(); }} disabled={salvando} style={[styles.botao, salvando ? styles.desabilitado : null]}>
              <Text style={styles.botaoTexto}>{t(salvando ? 'medidas.salvando' : 'medidas.salvar')}</Text>
            </Pressable>
            <Pressable testID="medidas-cancelar" accessibilityRole="button" onPress={() => setFormulario(null)} style={styles.botaoSecundario}>
              <Text style={styles.botaoSecundarioTexto}>{t('common.cancel')}</Text>
            </Pressable>
          </ScrollView>
          </AreaComTecladoSoAndroid>
        ) : null}
      </Modal>

      <ConfirmDialog
        visible={excluir !== null}
        title={t('medidas.confirmarExclusaoTitulo')}
        message={t('medidas.confirmarExclusaoMensagem')}
        confirmLabel={t('medidas.excluir')}
        cancelLabel={t('common.cancel')}
        destructive
        onConfirm={() => { void confirmarExclusao(); }}
        onCancel={() => setExcluir(null)}
      />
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
    valor: { color: c.textPrimary, fontSize: 18, fontWeight: '800', fontVariant: ['tabular-nums'] },
    resumo: { flexDirection: 'row', gap: 10 },
    resumoItem: { flex: 1, backgroundColor: c.cardAlt, borderRadius: 14, padding: 12, gap: 2 },
    series: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
    chip: {
      minHeight: 44, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, borderColor: c.cardBorder,
      backgroundColor: c.cardAlt, alignItems: 'center', justifyContent: 'center',
    },
    chipSelecionado: { backgroundColor: c.accent, borderColor: c.accent },
    chipTexto: { color: c.textLabel, fontSize: 13, fontWeight: '700' },
    chipTextoSelecionado: { color: c.accentText },
    botao: { minHeight: 48, borderRadius: 14, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
    botaoTexto: { color: c.accentText, fontSize: 15, fontWeight: '800' },
    botaoSecundario: { minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: c.cardBorder, alignItems: 'center', justifyContent: 'center' },
    botaoSecundarioTexto: { color: c.textPrimary, fontSize: 15, fontWeight: '700' },
    desabilitado: { opacity: 0.6 },
    historico: { gap: 8 },
    linha: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: c.cardAlt, borderRadius: 14, paddingLeft: 12 },
    linhaTexto: { flex: 1, paddingVertical: 10, gap: 2 },
    linhaData: { color: c.textPrimary, fontSize: 14, fontWeight: '700' },
    acao: { minHeight: 44, minWidth: 44, paddingHorizontal: 10, alignItems: 'center', justifyContent: 'center' },
    acaoTexto: { color: c.accentInk, fontSize: 13, fontWeight: '700' },
    acaoExcluir: { color: c.error, fontSize: 13, fontWeight: '700' },
    // A faixa da barra de status é escura como o topo do app: os ícones dela são claros.
    janela: { flex: 1, backgroundColor: c.tabBar },
    modal: { flex: 1, backgroundColor: c.background },
    modalConteudo: { padding: 20, gap: 10 },
    secao: { color: c.textPrimary, fontSize: 16, fontWeight: '800', marginTop: 10 },
    grade: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
    campo: { flexBasis: '47%', flexGrow: 1, gap: 4 },
    campoRotulo: { color: c.textLabel, fontSize: 12, fontWeight: '700' },
    input: {
      minHeight: 48, borderRadius: 14, borderWidth: 1, borderColor: c.inputBorder, backgroundColor: c.inputBg,
      paddingHorizontal: 14, color: c.inputText, fontSize: 15, justifyContent: 'center',
    },
    inputTexto: { color: c.inputText, fontSize: 15 },
    erro: { color: c.error, fontSize: 14, fontWeight: '600' },
  });
}
