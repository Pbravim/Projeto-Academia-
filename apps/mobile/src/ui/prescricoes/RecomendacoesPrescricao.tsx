import type { ExercicioDePrescricao, ParametrosPrescricao, RecomendacaoPrescrita } from '@academia/contracts';
import { useState } from 'react';
import { View } from 'react-native';

import { SecondaryButton } from '../shared/components/SecondaryButton';

import { CampoPrescricao, usePrescricaoUi } from './PrescricaoUi';

/** Os valores numéricos básicos; método, grupo e faixa de repetições têm edição própria. */
type Campo = 'series' | 'repeticoes' | 'cargaKg' | 'duracaoSegundos' | 'descansoSegundos';
type Entradas = Partial<Record<Campo, string>>;
export type RascunhoRecomendacoes = Record<string, Entradas>;

const campos = {
  series: { label: 'series', min: 1, max: 9999 },
  repeticoes: { label: 'repeticoes', min: 1, max: 9999 },
  cargaKg: { label: 'carga', min: 0, max: 9999 },
  duracaoSegundos: { label: 'duracao', min: 1, max: 86400 },
  descansoSegundos: { label: 'descanso', min: 0, max: 86400 },
} as const;

function camposDoExercicio(tipo: ExercicioDePrescricao['tipo']): Campo[] {
  if (tipo === 'reps_load') return ['series', 'repeticoes', 'cargaKg', 'descansoSegundos'];
  if (tipo === 'reps_only') return ['series', 'repeticoes', 'descansoSegundos'];
  return ['series', 'duracaoSegundos', 'descansoSegundos'];
}

export function preencherRecomendacoes(exercicios: ExercicioDePrescricao[]): RascunhoRecomendacoes {
  return Object.fromEntries(exercicios.map(({ id, tipo, recomendacao }) => [id, Object.fromEntries(
    camposDoExercicio(tipo).map((campo) => [campo, recomendacao?.[campo]?.toString() ?? '']),
  )]));
}

export function lerRecomendacoes(exercicios: ExercicioDePrescricao[], rascunho: RascunhoRecomendacoes) {
  const recomendacoes: RecomendacaoPrescrita[] = [];
  for (const { id, tipo } of exercicios) {
    const valores: ParametrosPrescricao = {};
    for (const campo of camposDoExercicio(tipo)) {
      const entrada = rascunho[id]?.[campo]?.trim();
      if (!entrada) continue;
      const re = campo === 'cargaKg' ? /^\d+(?:[.,]\d+)?$/ : /^\d+$/;
      const valor = Number(entrada.replace(',', '.'));
      if (!re.test(entrada) || valor < campos[campo].min || valor > campos[campo].max) return null;
      valores[campo] = valor;
    }
    if (Object.keys(valores).length) recomendacoes.push({ exercicioId: id, ...valores });
  }
  return recomendacoes;
}

export function EditarRecomendacoes({ exercicio, valores, bloqueado, alterar }: {
  exercicio: ExercicioDePrescricao;
  valores?: Entradas;
  bloqueado: boolean;
  alterar: (campo: Campo, valor: string) => void;
}) {
  const { texto, estilos } = usePrescricaoUi();
  const [aberta, setAberta] = useState(false);
  return (
    <View style={estilos.grupo}>
      <SecondaryButton label={`${texto.ajustarRecomendacoes} · ${exercicio.nome}`} onPress={() => setAberta(!aberta)} />
      {aberta ? camposDoExercicio(exercicio.tipo).map((campo) => (
        <CampoPrescricao key={campo} label={texto[campos[campo].label]}
          accessibilityLabel={`${exercicio.nome} · ${texto[campos[campo].label]}`}
          value={valores?.[campo] ?? ''} editable={!bloqueado} maxLength={9}
          keyboardType={campo === 'cargaKg' ? 'decimal-pad' : 'number-pad'}
          onChangeText={(valor) => alterar(campo, valor)} />
      )) : null}
    </View>
  );
}
