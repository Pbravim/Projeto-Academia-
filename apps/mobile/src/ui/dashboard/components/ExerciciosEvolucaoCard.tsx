import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { normalizeText } from '../../../shared/utils/normalizeText';
import { useT } from '../../shared/i18n';
import { Sparkline } from '../../shared/Sparkline';
import { useTheme } from '../../shared/theme';
import type { ExercicioEvolucaoItem } from '../presenters/buildExerciciosEvolucaoViewModel';

const VISIVEIS_RECOLHIDO = 5;

interface Props {
  itens: ExercicioEvolucaoItem[];
  onAbrir: (exercicioId: string, nome: string) => void;
}

/**
 * Evolução por exercício no topo da aba: a última série mais pesada de cada um
 * e quanto mudou contra a sessão anterior, sem precisar passar pelo treino.
 */
export function ExerciciosEvolucaoCard({ itens, onAbrir }: Props) {
  const c = useTheme();
  const t = useT();
  const styles = useMemo(() => makeStyles(c), [c]);
  const [busca, setBusca] = useState('');
  const [ordem, setOrdem] = useState<'recentes' | 'az'>('recentes');
  const [expandido, setExpandido] = useState(false);

  const termo = normalizeText(busca.trim());
  const filtrados = useMemo(() => {
    const lista = termo ? itens.filter((item) => item.busca.includes(termo)) : itens;
    return ordem === 'az' ? [...lista].sort((a, b) => a.nomeExibido.localeCompare(b.nomeExibido)) : lista;
  }, [itens, termo, ordem]);
  const visiveis = expandido || termo ? filtrados : filtrados.slice(0, VISIVEIS_RECOLHIDO);
  const escondidos = filtrados.length - visiveis.length;

  if (itens.length === 0) return null;

  return (
    <View style={styles.card}>
      <Text style={styles.titulo}>{t('dashboard.exercicios.titulo')}</Text>
      <Text style={styles.subtitulo}>{t('dashboard.exercicios.subtitulo')}</Text>

      <TextInput
        style={styles.busca}
        value={busca}
        onChangeText={setBusca}
        placeholder={t('dashboard.exercicios.buscar')}
        placeholderTextColor={c.inputPlaceholder}
        returnKeyType="search"
        autoCorrect={false}
      />

      <View style={styles.ordemRow}>
        {(['recentes', 'az'] as const).map((opcao) => (
          <Pressable
            key={opcao}
            accessibilityRole="button"
            accessibilityState={{ selected: ordem === opcao }}
            onPress={() => setOrdem(opcao)}
            style={({ pressed }) => [styles.chip, ordem === opcao ? styles.chipAtivo : null, pressed ? styles.pressionado : null]}
          >
            <Text style={[styles.chipTexto, ordem === opcao ? styles.chipTextoAtivo : null]}>
              {t(opcao === 'recentes' ? 'dashboard.exercicios.ordemRecentes' : 'dashboard.exercicios.ordemAz')}
            </Text>
          </Pressable>
        ))}
      </View>

      {visiveis.length === 0 ? <Text style={styles.vazio}>{t('dashboard.exercicios.nenhum')}</Text> : null}

      {visiveis.map((item) => (
        <Pressable
          key={item.exercicioId}
          accessibilityRole="button"
          accessibilityLabel={`${item.nomeExibido}, ${item.ultimaSerie}${item.variacao ? `, ${item.variacao.texto}` : ''}`}
          onPress={() => onAbrir(item.exercicioId, item.nome)}
          style={({ pressed }) => [styles.linha, pressed ? styles.pressionado : null]}
        >
          <View style={styles.info}>
            <Text style={styles.nome} numberOfLines={2}>{item.nomeExibido}</Text>
            <Text style={styles.serie}>
              {item.ultimaSerie}
              <Text style={styles.data}>{`  ·  ${item.ultimaData}`}</Text>
            </Text>
          </View>
          <View style={styles.tendencia}>
            {item.cargas.length >= 2 ? <Sparkline values={item.cargas} /> : null}
            <Text
              style={[
                styles.variacao,
                item.variacao?.direcao === 'subiu' ? styles.subiu : item.variacao?.direcao === 'caiu' ? styles.caiu : null,
              ]}
            >
              {item.variacao ? item.variacao.texto : t('dashboard.exercicios.primeiraSessao')}
            </Text>
          </View>
          <Text style={styles.seta}>›</Text>
        </Pressable>
      ))}

      {escondidos > 0 ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => setExpandido(true)}
          style={({ pressed }) => [styles.verTodos, pressed ? styles.pressionado : null]}
        >
          <Text style={styles.verTodosTexto}>{t('dashboard.exercicios.verTodos', { count: filtrados.length })}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function makeStyles(c: ReturnType<typeof useTheme>) {
  return StyleSheet.create({
    card: { backgroundColor: c.card, borderRadius: 20, padding: 20, gap: 10, borderWidth: 1, borderColor: c.cardBorder },
    titulo: { color: c.textPrimary, fontSize: 20, fontWeight: '800' },
    subtitulo: { color: c.textSecondary, fontSize: 13, marginTop: -4 },
    busca: {
      borderWidth: 1, borderColor: c.inputBorder, backgroundColor: c.inputBg, color: c.inputText,
      borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, fontSize: 15, minHeight: 44,
    },
    ordemRow: { flexDirection: 'row', gap: 8 },
    chip: { paddingHorizontal: 14, minHeight: 36, justifyContent: 'center', borderRadius: 18, borderWidth: 1, borderColor: c.cardBorder, backgroundColor: c.cardAlt },
    chipAtivo: { backgroundColor: c.accent, borderColor: c.accent },
    chipTexto: { color: c.textSecondary, fontSize: 13, fontWeight: '700' },
    chipTextoAtivo: { color: c.accentText },
    linha: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: c.cardAlt, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 12, minHeight: 60 },
    info: { flex: 1, gap: 2 },
    nome: { color: c.textPrimary, fontSize: 15, fontWeight: '700' },
    serie: { color: c.accentInk, fontSize: 15, fontWeight: '800' },
    data: { color: c.textLabel, fontSize: 12, fontWeight: '500' },
    tendencia: { alignItems: 'flex-end', gap: 2 },
    variacao: { color: c.textLabel, fontSize: 12, fontWeight: '700' },
    subiu: { color: c.success },
    caiu: { color: c.error },
    seta: { color: c.textLabel, fontSize: 20, fontWeight: '300' },
    vazio: { color: c.textSecondary, fontSize: 14, paddingVertical: 8 },
    verTodos: { minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: c.accent },
    verTodosTexto: { color: c.accentInk, fontSize: 14, fontWeight: '700' },
    pressionado: { opacity: 0.7 },
  });
}
