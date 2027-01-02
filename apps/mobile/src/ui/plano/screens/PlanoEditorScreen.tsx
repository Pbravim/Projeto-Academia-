import DateTimePicker from '@react-native-community/datetimepicker';
import { useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import type { DiaSemana } from '../../../domain/plano/entities/DiaSemana';
import {
  dataLocalIso, erroDaEstrutura, EstruturaPlanoInvalidaError, type ModeloDePlanoId, MODELOS_DE_PLANO, precisaDeDataInicio,
} from '../../../domain/plano/entities/EstruturaPlano';
import { type Plano, totalSemanasDoPlano } from '../../../domain/plano/entities/Plano';
import type { PlanoSemanal } from '../../../domain/plano/repositories/PlanoSemanalRepository';
import { useLocale, useT } from '../../shared/i18n';
import { formatFullDate } from '../../shared/i18n/formatters';
import { useTheme } from '../../shared/theme';
import { useFecharComVoltar } from '../../shared/voltar';
import { BlocoEditorCard } from '../components/BlocoEditorCard';
import { TreinoDoDiaModal } from '../components/TreinoDoDiaModal';
import {
  adicionarBloco, alterarBloco, alterarSemanas, aplicarModelo, criarRascunho, definirDia, moverBloco, paraEstrutura,
  type RascunhoPlano, removerBloco,
} from '../presenters/rascunhoPlano';
import { dataLocal } from '../presenters/textoDoCiclo';

interface Props {
  plano: Plano;
  semanas: Record<string, PlanoSemanal>;
  /** Todos os treinos; só os ativos podem ir para a semana. */
  treinos: { id: string; name: string; arquivado?: boolean }[];
  blocoAtualId: string | null;
  onSalvar: (rascunho: RascunhoPlano) => Promise<void>;
  onVoltar: () => void;
  /** Ausente = sem o atalho para o relatório do ciclo. */
  onAbrirRelatorio?: () => void;
}

const MODELOS = Object.keys(MODELOS_DE_PLANO) as ModeloDePlanoId[];

/** Editor do plano em blocos. Nada é gravado até "Salvar plano". */
export function PlanoEditorScreen({ plano, semanas, treinos, blocoAtualId, onSalvar, onVoltar, onAbrirRelatorio }: Props) {
  const c = useTheme();
  const t = useT();
  const locale = useLocale();
  const styles = useMemo(() => makeStyles(c), [c]);
  const [rascunho, setRascunho] = useState(() => criarRascunho(plano, semanas));
  const [diaAberto, setDiaAberto] = useState<{ chave: string; dia: DiaSemana } | null>(null);
  const [escolhendoData, setEscolhendoData] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [alterado, setAlterado] = useState(false);
  const [confirmandoSaida, setConfirmandoSaida] = useState(false);

  const nomes = useMemo(() => new Map(treinos.map((tr) => [tr.id, tr.name])), [treinos]);
  const mudar = (fn: (r: RascunhoPlano) => RascunhoPlano) => { setErro(null); setAlterado(true); setConfirmandoSaida(false); setRascunho(fn); };
  const rolagem = useRef<ScrollView>(null);
  const voltar = () => {
    if (!alterado || salvando) { onVoltar(); return; }
    setConfirmandoSaida(true);
    // A pergunta fica no topo: pelo voltar do Android a pessoa pode estar no fim da tela.
    rolagem.current?.scrollTo({ y: 0, animated: true });
  };
  useFecharComVoltar(true, () => {
    if (salvando) return;
    if (confirmandoSaida) setConfirmandoSaida(false);
    else voltar();
  });
  const total = totalSemanasDoPlano(rascunho.blocos.map((b, i) => ({ ...b, id: b.chave, ordem: i })));
  const andaNoCalendario = precisaDeDataInicio(rascunho.blocos);
  const blocoDoDia = diaAberto ? rascunho.blocos.find((b) => b.chave === diaAberto.chave) : undefined;

  const salvar = async () => {
    const problema = erroDaEstrutura(paraEstrutura(rascunho));
    if (problema) { setErro(t(`plano.editor.errors.${problema}`)); return; }
    setSalvando(true);
    try {
      await onSalvar(rascunho);
      onVoltar();
    } catch (e) {
      setErro(t(`plano.editor.errors.${e instanceof EstruturaPlanoInvalidaError ? e.motivo : 'salvar'}`));
      setSalvando(false);
    }
  };

  return (
    <ScrollView ref={rolagem} style={styles.tela} contentContainerStyle={styles.conteudo} keyboardShouldPersistTaps="handled">
      <Pressable accessibilityRole="button" testID="voltar-plano" onPress={voltar} style={styles.voltar} hitSlop={8}>
        <Text style={styles.voltarTexto}>{t('common.backArrow')}</Text>
      </Pressable>

      {confirmandoSaida ? (
        <View style={styles.saida} accessibilityRole="alert">
          <Text style={styles.saidaTexto}>{t('plano.editor.sairSemSalvar')}</Text>
          <View style={styles.saidaAcoes}>
            <Pressable accessibilityRole="button" testID="continuar-editando" onPress={() => setConfirmandoSaida(false)}
              style={({ pressed }) => [styles.saidaBotao, pressed ? styles.pressionado : null]}>
              <Text style={styles.saidaContinuar}>{t('plano.editor.continuarEditando')}</Text>
            </Pressable>
            <Pressable accessibilityRole="button" testID="descartar-plano" onPress={onVoltar}
              style={({ pressed }) => [styles.saidaBotao, styles.saidaDescartarBotao, pressed ? styles.pressionado : null]}>
              <Text style={styles.saidaDescartar}>{t('plano.editor.descartar')}</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      <View style={styles.hero}>
        <Text style={styles.heroTitulo}>{t('plano.editor.title')}</Text>
        <Text style={styles.heroTexto}>{t('plano.editor.subtitle')}</Text>
        <Text style={styles.heroTotal}>
          {total == null ? t('plano.editor.totalSemFim') : t('plano.editor.totalSemanas', { count: total })}
        </Text>
      </View>

      {/* O relatório lê o plano salvo: sem data de início gravada não há ciclo para medir. */}
      {onAbrirRelatorio && plano.dataInicio ? (
        <Pressable accessibilityRole="button" testID="abrir-relatorio" onPress={onAbrirRelatorio} style={styles.relatorio}>
          <Text style={styles.relatorioTexto}>{t('plano.relatorio.abrir')}</Text>
          <Text style={styles.relatorioDica}>{t('plano.relatorio.abrirDica')}</Text>
        </Pressable>
      ) : null}

      <View style={styles.card}>
        <Text style={styles.rotulo}>{t('plano.editor.nomeLabel')}</Text>
        <TextInput
          style={styles.campo}
          value={rascunho.nome}
          onChangeText={(nome) => mudar((r) => ({ ...r, nome }))}
          accessibilityLabel={t('plano.editor.nomeLabel')}
          placeholderTextColor={c.inputPlaceholder}
        />

        {andaNoCalendario ? (
          <>
            <Text style={styles.rotulo}>{t('plano.editor.inicioLabel')}</Text>
            <Pressable accessibilityRole="button" onPress={() => setEscolhendoData(true)} style={styles.data}>
              <Text style={styles.dataTexto}>
                {rascunho.dataInicio ? formatFullDate(dataLocal(rascunho.dataInicio), locale) : t('plano.editor.inicioSemData')}
              </Text>
              <Text style={styles.dataAcao}>{t('plano.editor.escolherData')}</Text>
            </Pressable>
            {plano.trechosAnteriores ? <Text style={styles.nota}>{t('plano.editor.inicioAjustado')}</Text> : null}
            {escolhendoData ? (
              <DateTimePicker
                value={rascunho.dataInicio ? dataLocal(rascunho.dataInicio) : new Date()}
                mode="date"
                display="default"
                onChange={(_evento, data) => {
                  setEscolhendoData(false);
                  if (data) mudar((r) => ({ ...r, dataInicio: dataLocalIso(data) }));
                }}
              />
            ) : null}
          </>
        ) : null}

        <Text style={styles.rotulo}>{t('plano.editor.modelosLabel')}</Text>
        <View style={styles.chips}>
          {MODELOS.map((modelo) => (
            <Pressable key={modelo} accessibilityRole="button" testID={`modelo-${modelo}`}
              onPress={() => mudar((r) => aplicarModelo(r, modelo, (chave) => t(`plano.editor.blocoPadrao.${chave}`)))}
              style={({ pressed }) => [styles.chip, pressed ? styles.pressionado : null]}>
              <Text style={styles.chipTexto}>{t(`plano.editor.modelo.${modelo}`)}</Text>
            </Pressable>
          ))}
        </View>
      </View>

      {rascunho.blocos.map((bloco, i) => (
        <BlocoEditorCard
          key={bloco.chave}
          bloco={bloco}
          numero={i + 1}
          primeiro={i === 0}
          ultimo={i === rascunho.blocos.length - 1}
          unico={rascunho.blocos.length === 1}
          atual={bloco.id != null && bloco.id === blocoAtualId && rascunho.blocos.length > 1}
          nomeDoTreino={(id) => nomes.get(id)}
          onNome={(nome) => mudar((r) => alterarBloco(r, bloco.chave, { nome }))}
          onObjetivo={(objetivo) => mudar((r) => alterarBloco(r, bloco.chave, { objetivo }))}
          onRegra={(regra) => mudar((r) => alterarBloco(r, bloco.chave, { regra }))}
          onSemanas={(n) => mudar((r) => alterarSemanas(r, bloco.chave, n))}
          onMover={(direcao) => mudar((r) => moverBloco(r, bloco.chave, direcao))}
          onRemover={() => mudar((r) => removerBloco(r, bloco.chave))}
          onDia={(dia) => setDiaAberto({ chave: bloco.chave, dia })}
        />
      ))}

      <Pressable accessibilityRole="button" testID="adicionar-bloco"
        onPress={() => mudar((r) => adicionarBloco(r, t('plano.editor.bloco', { n: r.blocos.length + 1 })))}
        style={({ pressed }) => [styles.adicionar, pressed ? styles.pressionado : null]}>
        <Text style={styles.adicionarTexto}>{t('plano.editor.adicionarBloco')}</Text>
      </Pressable>

      <Text style={styles.nota}>{t('plano.editor.regraEmBreve')}</Text>
      {erro ? <Text style={styles.erro}>{erro}</Text> : null}

      <Pressable accessibilityRole="button" testID="salvar-plano" disabled={salvando} onPress={() => { void salvar(); }}
        style={({ pressed }) => [styles.salvar, pressed || salvando ? styles.pressionado : null]}>
        <Text style={styles.salvarTexto}>{salvando ? t('plano.editor.salvando') : t('plano.editor.salvar')}</Text>
      </Pressable>

      <TreinoDoDiaModal
        dia={diaAberto ? t(`treinos.plano.dia.${diaAberto.dia}`) : null}
        treinos={treinos}
        treinoAtualId={diaAberto && blocoDoDia ? blocoDoDia.semana[diaAberto.dia] : null}
        onFechar={() => setDiaAberto(null)}
        onEscolher={(treinoId) => {
          if (diaAberto) mudar((r) => definirDia(r, diaAberto.chave, diaAberto.dia, treinoId));
          setDiaAberto(null);
        }}
      />
    </ScrollView>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    tela: { flex: 1, backgroundColor: c.background },
    conteudo: { padding: 20, gap: 14, paddingBottom: 48 },
    voltar: { alignSelf: 'flex-start', minHeight: 40, justifyContent: 'center' },
    relatorio: { minHeight: 48, borderRadius: 18, borderWidth: 1, borderColor: c.cardBorder, backgroundColor: c.card, padding: 14, gap: 2 },
    relatorioTexto: { color: c.accentInk, fontSize: 15, fontWeight: '800' },
    relatorioDica: { color: c.textSecondary, fontSize: 12, lineHeight: 17 },
    voltarTexto: { color: c.accentInk, fontSize: 15, fontWeight: '700' },
    saida: { backgroundColor: c.card, borderRadius: 14, padding: 14, gap: 10, borderWidth: 1.5, borderColor: c.error },
    saidaTexto: { color: c.textPrimary, fontSize: 14, fontWeight: '700', lineHeight: 20 },
    saidaAcoes: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
    saidaBotao: {
      flexGrow: 1, minHeight: 44, borderRadius: 10, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center',
      borderWidth: 1, borderColor: c.cardBorder, backgroundColor: c.cardAlt,
    },
    saidaContinuar: { color: c.textPrimary, fontSize: 14, fontWeight: '700' },
    saidaDescartarBotao: { backgroundColor: c.errorBg, borderColor: c.errorBg },
    saidaDescartar: { color: c.error, fontSize: 14, fontWeight: '800' },
    hero: { backgroundColor: c.hero, borderRadius: 24, padding: 20, gap: 8 },
    heroTitulo: { color: c.heroText, fontSize: 26, fontWeight: '800' },
    heroTexto: { color: c.heroDescription, fontSize: 14, lineHeight: 20 },
    heroTotal: { color: c.heroSubtext, fontSize: 13, fontWeight: '800', textTransform: 'uppercase', letterSpacing: 0.5 },
    card: { backgroundColor: c.card, borderRadius: 20, padding: 16, gap: 8, borderWidth: 1, borderColor: c.cardBorder },
    rotulo: { color: c.textSecondary, fontSize: 11, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.4, marginTop: 4 },
    campo: {
      minHeight: 44, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1,
      borderColor: c.inputBorder, backgroundColor: c.inputBg, color: c.inputText, fontSize: 15, fontWeight: '700',
    },
    data: {
      minHeight: 44, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: c.inputBorder,
      backgroundColor: c.inputBg, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8,
    },
    dataTexto: { color: c.inputText, fontSize: 15, fontWeight: '700', flexShrink: 1 },
    dataAcao: { color: c.accentInk, fontSize: 13, fontWeight: '700' },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    chip: {
      paddingVertical: 8, paddingHorizontal: 12, borderRadius: 999, minHeight: 36, justifyContent: 'center',
      borderWidth: 1, borderColor: c.cardBorder, backgroundColor: c.cardAlt,
    },
    chipTexto: { color: c.textPrimary, fontSize: 12, fontWeight: '700' },
    pressionado: { opacity: 0.7 },
    adicionar: {
      minHeight: 48, borderRadius: 14, borderWidth: 1.5, borderColor: c.accent, alignItems: 'center', justifyContent: 'center',
      paddingVertical: 10,
    },
    adicionarTexto: { color: c.accentInk, fontSize: 15, fontWeight: '800' },
    nota: { color: c.textSecondary, fontSize: 12, lineHeight: 17 },
    erro: { color: c.error, fontSize: 13, fontWeight: '600' },
    salvar: { minHeight: 52, borderRadius: 16, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center', paddingVertical: 12 },
    salvarTexto: { color: c.accentText, fontSize: 16, fontWeight: '800' },
  });
}
