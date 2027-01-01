import type { ExercicioDePrescricao, RegistroExercicioPrescrito, SessaoPrescritaRecebida } from '@academia/contracts';
import { useRef, useState } from 'react';
import { Text, View } from 'react-native';

import type { PrescricoesApi } from '../../infrastructure/prescricoes/PrescricoesApi';
import { generateId } from '../../shared/utils/generateId';
import { exerciseNameLabel } from '../exercises/exerciseNameLabel';
import { ContentCard } from '../shared/components/ContentCard';
import { PrimaryButton } from '../shared/components/PrimaryButton';
import { SecondaryButton } from '../shared/components/SecondaryButton';

import { FichaComMidia } from './FichaComMidia';
import { CampoPrescricao, usePrescricaoUi } from './PrescricaoUi';

interface SerieInput {
  id: string;
  medida: string;
  carga: string;
}
type Rascunho = Record<string, SerieInput[]>;
const novaSerie = (): SerieInput => ({ id: generateId(), medida: '', carga: '' });

export function RegistrarSessaoPrescrita({ api, sessao, onConcluida }: {
  api: Pick<PrescricoesApi, 'concluir'> & Partial<Pick<PrescricoesApi, 'midia'>>;
  sessao: SessaoPrescritaRecebida;
  onConcluida: (sessao: SessaoPrescritaRecebida) => void;
}) {
  const { texto, estilos } = usePrescricaoUi();
  const [rascunho, setRascunho] = useState<Rascunho>(() =>
    Object.fromEntries(sessao.ficha.exercicios.map(({ id }) => [id, [novaSerie()]])),
  );
  const [estado, setEstado] = useState<'salvando' | 'erroCampos' | 'erroRegistrar'>();
  const gravando = useRef(false);
  const salvando = estado === 'salvando';
  const quantidade = Object.values(rascunho).reduce((total, series) => total + series.length, 0);

  const registrar = async () => {
    if (gravando.current) return;
    const registros = montarRegistros(sessao.ficha.exercicios, rascunho);
    if (!registros?.length) {
      setEstado('erroCampos');
      return;
    }
    gravando.current = true;
    setEstado('salvando');
    try {
      onConcluida(await api.concluir(sessao.id, registros));
    } catch {
      setEstado('erroRegistrar');
    } finally {
      gravando.current = false;
    }
  };

  return (
    <>
      <Text accessibilityRole="header" style={estilos.titulo}>{texto.emAndamento}</Text>
      <FichaComMidia ficha={sessao.ficha} api={api} />
      {sessao.ficha.exercicios.map((item) => (
        <SeriesDoExercicio key={item.id} item={item} series={rascunho[item.id]} bloqueado={salvando}
          podeAdicionar={quantidade < 300}
          alterar={(series) => setRascunho((anterior) => ({ ...anterior, [item.id]: series }))} />
      ))}
      <PrimaryButton label={salvando ? texto.registrando : texto.registrar} disabled={salvando}
        onPress={() => { void registrar(); }} />
      {estado && !salvando ? <Text accessibilityRole="alert" style={estilos.erro}>{texto[estado]}</Text> : null}
    </>
  );
}

function SeriesDoExercicio({ item, series, bloqueado, podeAdicionar, alterar }: {
  item: ExercicioDePrescricao;
  series: SerieInput[];
  bloqueado: boolean;
  podeAdicionar: boolean;
  alterar: (series: SerieInput[]) => void;
}) {
  const { texto, estilos } = usePrescricaoUi();
  const tempo = item.tipo === 'cardio' || item.tipo === 'hold';
  const editar = (id: string, campo: 'medida' | 'carga', valor: string) =>
    alterar(series.map((serie) => serie.id === id ? { ...serie, [campo]: valor } : serie));
  return (
    <ContentCard>
      <Text accessibilityRole="header" style={estilos.titulo}>{exerciseNameLabel(item.nome)}</Text>
      {series.map((serie, indice) => (
        <View key={serie.id} style={estilos.grupo}>
          <Text style={estilos.texto}>{texto.series} · {indice + 1}</Text>
          <CampoPrescricao label={tempo ? texto.duracao : texto.repeticoes}
            accessibilityLabel={`${item.nome} · ${indice + 1} · ${tempo ? texto.duracao : texto.repeticoes}`}
            value={serie.medida} keyboardType="number-pad" maxLength={5} editable={!bloqueado}
            onChangeText={(valor) => editar(serie.id, 'medida', valor)} />
          {item.tipo === 'reps_load' ? (
            <CampoPrescricao label={texto.carga} accessibilityLabel={`${item.nome} · ${indice + 1} · ${texto.carga}`}
              value={serie.carga} keyboardType="decimal-pad" maxLength={9} editable={!bloqueado}
              onChangeText={(valor) => editar(serie.id, 'carga', valor)} />
          ) : null}
          <SecondaryButton label={`${texto.remover} · ${texto.series} ${indice + 1}`} disabled={bloqueado}
            onPress={() => alterar(series.filter(({ id }) => id !== serie.id))} />
        </View>
      ))}
      <SecondaryButton label={texto.incluirSerie} disabled={bloqueado || !podeAdicionar}
        onPress={() => alterar([...series, novaSerie()])} />
    </ContentCard>
  );
}

function montarRegistros(exercicios: ExercicioDePrescricao[], rascunho: Rascunho) {
  const registros: RegistroExercicioPrescrito[] = [];
  for (const exercicio of exercicios) {
    for (const serie of rascunho[exercicio.id]) {
      if (!serie.medida.trim() && !serie.carga.trim()) continue;
      const registro = montarRegistro(exercicio, serie);
      if (!registro) return null;
      registros.push(registro);
    }
  }
  return registros;
}

function montarRegistro(exercicio: ExercicioDePrescricao, serie: SerieInput): RegistroExercicioPrescrito | null {
  const valor = Number(serie.medida);
  const carga = serie.carga.trim();
  if (!/^\d+$/.test(serie.medida.trim()) || valor < 1) return null;
  const exercicioId = exercicio.id;
  if (exercicio.tipo === 'cardio' || exercicio.tipo === 'hold') {
    return valor <= 86400 ? { exercicioId, duracaoSegundos: valor } : null;
  }
  if (valor > 9999) return null;
  const registro = { exercicioId, repeticoes: valor };
  if (!carga) return registro;
  const cargaKg = Number(carga.replace(',', '.'));
  if (!/^\d+([.,]\d+)?$/.test(carga) || cargaKg > 9999) return null;
  return { ...registro, cargaKg };
}
