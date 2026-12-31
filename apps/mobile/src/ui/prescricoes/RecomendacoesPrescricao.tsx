import type { ExercicioDePrescricao, MetodoPrescrito, ParametrosPrescricao, RecomendacaoPrescrita } from '@academia/contracts';
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { SecondaryButton } from '../shared/components/SecondaryButton';

import { CampoPrescricao, usePrescricaoUi } from './PrescricaoUi';

/** Os valores numéricos da recomendação, um campo de texto para cada. */
type Campo = 'series' | 'repeticoes' | 'repeticoesMax' | 'cargaKg' | 'duracaoSegundos' | 'descansoSegundos';
/**
 * O que o personal preenche por exercício. `metodo` vazio é execução normal; `agrupado` marcado
 * ('1') junta o exercício ao anterior da ficha (bi-set, tri-set, circuito). Guardar "junto com
 * o anterior", e não um número de grupo, mantém os grupos sempre contínuos quando a lista muda.
 */
export type CampoDoRascunho = Campo | 'metodo' | 'agrupado';
type Entradas = Partial<Record<CampoDoRascunho, string>>;
export type RascunhoRecomendacoes = Record<string, Entradas>;

const campos = {
  series: { label: 'series', min: 1, max: 9999 },
  repeticoes: { label: 'repeticoes', min: 1, max: 9999 },
  repeticoesMax: { label: 'repeticoesMax', min: 2, max: 9999 },
  cargaKg: { label: 'carga', min: 0, max: 9999 },
  duracaoSegundos: { label: 'duracao', min: 1, max: 86400 },
  descansoSegundos: { label: 'descanso', min: 0, max: 86400 },
} as const;

const rotuloDoMetodo = { drop_set: 'metodoDropSet', piramide: 'metodoPiramide', rest_pause: 'metodoRestPause' } as const;

function camposDoExercicio(tipo: ExercicioDePrescricao['tipo']): Campo[] {
  if (tipo === 'reps_load') return ['series', 'repeticoes', 'repeticoesMax', 'cargaKg', 'descansoSegundos'];
  if (tipo === 'reps_only') return ['series', 'repeticoes', 'repeticoesMax', 'descansoSegundos'];
  return ['series', 'duracaoSegundos', 'descansoSegundos'];
}

/** Drop-set e pirâmide mexem na carga; rest-pause só precisa de repetições. Por tempo, nenhum. */
export function metodosDoExercicio(tipo: ExercicioDePrescricao['tipo']): MetodoPrescrito[] {
  if (tipo === 'reps_load') return ['drop_set', 'piramide', 'rest_pause'];
  return tipo === 'reps_only' ? ['rest_pause'] : [];
}

export function preencherRecomendacoes(exercicios: ExercicioDePrescricao[]): RascunhoRecomendacoes {
  return Object.fromEntries(exercicios.map(({ id, tipo, recomendacao }, indice) => {
    const entradas: Entradas = Object.fromEntries(camposDoExercicio(tipo).map((campo) => [campo, recomendacao?.[campo]?.toString() ?? '']));
    const metodo = recomendacao?.metodo;
    if (metodo && metodosDoExercicio(tipo).includes(metodo)) entradas.metodo = metodo;
    const grupo = recomendacao?.grupo;
    if (grupo !== undefined && indice > 0 && exercicios[indice - 1].recomendacao?.grupo === grupo) entradas.agrupado = '1';
    return [id, entradas];
  }));
}

/** Devolve `null` quando algum valor preenchido não vale (fora dos limites ou faixa de repetições invertida). */
export function lerRecomendacoes(exercicios: ExercicioDePrescricao[], rascunho: RascunhoRecomendacoes) {
  const recomendacoes: RecomendacaoPrescrita[] = [];
  // Grupo de cada exercício: quem está marcado entra no grupo do anterior; o anterior abre o grupo.
  const grupos: (number | undefined)[] = [];
  let proximoGrupo = 0;
  exercicios.forEach(({ id }, indice) => {
    if (indice === 0 || !rascunho[id]?.agrupado) return;
    grupos[indice - 1] ??= ++proximoGrupo;
    grupos[indice] = grupos[indice - 1];
  });

  for (const [indice, { id, tipo }] of exercicios.entries()) {
    const valores: ParametrosPrescricao = {};
    for (const campo of camposDoExercicio(tipo)) {
      const entrada = rascunho[id]?.[campo]?.trim();
      if (!entrada) continue;
      const re = campo === 'cargaKg' ? /^\d+(?:[.,]\d+)?$/ : /^\d+$/;
      const valor = Number(entrada.replace(',', '.'));
      if (!re.test(entrada) || valor < campos[campo].min || valor > campos[campo].max) return null;
      valores[campo] = valor;
    }
    if (valores.repeticoesMax !== undefined && (valores.repeticoes === undefined || valores.repeticoesMax <= valores.repeticoes)) return null;
    const metodo = rascunho[id]?.metodo as MetodoPrescrito | undefined;
    if (metodo && metodosDoExercicio(tipo).includes(metodo)) valores.metodo = metodo;
    if (grupos[indice] !== undefined) valores.grupo = grupos[indice];
    if (Object.keys(valores).length) recomendacoes.push({ exercicioId: id, ...valores });
  }
  return recomendacoes;
}

export function EditarRecomendacoes({ exercicio, valores, bloqueado, alterar, podeAgrupar = false }: {
  exercicio: ExercicioDePrescricao;
  valores?: Entradas;
  bloqueado: boolean;
  alterar: (campo: CampoDoRascunho, valor: string) => void;
  /** Há um exercício antes deste na ficha para fazer em sequência. */
  podeAgrupar?: boolean;
}) {
  const { texto, estilos, tema } = usePrescricaoUi();
  const [aberta, setAberta] = useState(false);
  const opcoes = useMemo(() => estilosDasOpcoes(tema), [tema]);
  const metodos = metodosDoExercicio(exercicio.tipo);
  const metodoAtual = metodos.find((metodo) => metodo === valores?.metodo);
  const agrupado = podeAgrupar && Boolean(valores?.agrupado);

  const opcao = (chave: string, rotulo: string, selecionada: boolean, aoTocar: () => void) => (
    <Pressable
      key={chave}
      testID={`${exercicio.id}-${chave}`}
      accessibilityRole="button"
      accessibilityLabel={`${exercicio.nome} · ${rotulo}`}
      accessibilityState={{ selected: selecionada, disabled: bloqueado }}
      disabled={bloqueado}
      onPress={aoTocar}
      style={[opcoes.opcao, selecionada ? opcoes.opcaoSelecionada : null]}
    >
      <Text style={[opcoes.rotulo, selecionada ? opcoes.rotuloSelecionado : null]}>{rotulo}</Text>
    </Pressable>
  );

  return (
    <View style={estilos.grupo}>
      {agrupado ? <Text style={estilos.texto}>{texto.emSequenciaComAnterior}</Text> : null}
      <SecondaryButton label={`${texto.ajustarRecomendacoes} · ${exercicio.nome}`} onPress={() => setAberta(!aberta)} />
      {aberta ? (
        <>
          {camposDoExercicio(exercicio.tipo).map((campo) => (
            <CampoPrescricao key={campo} label={texto[campos[campo].label]}
              accessibilityLabel={`${exercicio.nome} · ${texto[campos[campo].label]}`}
              value={valores?.[campo] ?? ''} editable={!bloqueado} maxLength={9}
              keyboardType={campo === 'cargaKg' ? 'decimal-pad' : 'number-pad'}
              onChangeText={(valor) => alterar(campo, valor)} />
          ))}
          {metodos.length > 0 ? (
            <View style={estilos.grupo}>
              <Text style={estilos.texto}>{texto.metodo}</Text>
              <View style={opcoes.linha}>
                {opcao('metodo-normal', texto.metodoNormal, !metodoAtual, () => alterar('metodo', ''))}
                {metodos.map((metodo) => opcao(`metodo-${metodo}`, texto[rotuloDoMetodo[metodo]], metodoAtual === metodo, () => alterar('metodo', metodo)))}
              </View>
            </View>
          ) : null}
          {podeAgrupar ? (
            <View style={estilos.grupo}>
              <Text style={estilos.texto}>{texto.sequenciaDica}</Text>
              {opcao('agrupar', texto.juntarComAnterior, agrupado, () => alterar('agrupado', agrupado ? '' : '1'))}
            </View>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

function estilosDasOpcoes(tema: ReturnType<typeof usePrescricaoUi>['tema']) {
  return StyleSheet.create({
    linha: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    opcao: {
      minHeight: 48, paddingHorizontal: 14, borderRadius: 14, borderWidth: 1, justifyContent: 'center',
      borderColor: tema.inputBorder, backgroundColor: tema.inputBg,
    },
    opcaoSelecionada: { borderColor: tema.accent, backgroundColor: tema.accent },
    rotulo: { color: tema.inputText, fontSize: 15, fontWeight: '700' },
    rotuloSelecionado: { color: tema.accentText },
  });
}
