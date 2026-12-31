import type { ExercicioDePrescricao, PrescricaoRecebida } from '@academia/contracts';
import { createElement, type ReactNode, useState } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { ResumoFicha } from './PrescricaoUi';
import {
  EditarRecomendacoes, lerRecomendacoes, metodosDoExercicio, podeAgruparComAnterior, preencherRecomendacoes, type RascunhoRecomendacoes,
  removerDoRascunho,
} from './RecomendacoesPrescricao';

const host = vi.hoisted(() => (nome: string) => (props: Record<string, unknown>) =>
  createElement(nome, props, props.children as ReactNode));
vi.mock('react-native', () => ({
  ActivityIndicator: host('ActivityIndicator'), Modal: host('Modal'), Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  StyleSheet: { create: (style: unknown) => style }, Text: host('Text'), TextInput: host('TextInput'), View: host('View'),
}));
vi.mock('../shared/i18n', () => ({ useLocale: () => 'pt-BR', useT: () => (key: string) => key }));
vi.mock('../shared/theme', () => ({ useTheme: () => ({}) }));

const ex = (id: string, tipo: ExercicioDePrescricao['tipo'] = 'reps_load', recomendacao?: ExercicioDePrescricao['recomendacao']): ExercicioDePrescricao =>
  ({ id, nome: `Exercício ${id}`, tipo, ...(recomendacao ? { recomendacao } : {}) });

describe('recomendações da ficha: ler e preencher', () => {
  it('ficha sem os campos novos sai como antes', () => {
    const exercicios = [ex('a', 'reps_load', { series: 3, repeticoes: 10, cargaKg: 40 }), ex('b', 'hold', { duracaoSegundos: 30 }), ex('c')];
    expect(lerRecomendacoes(exercicios, preencherRecomendacoes(exercicios))).toEqual([
      { exercicioId: 'a', series: 3, repeticoes: 10, cargaKg: 40 },
      { exercicioId: 'b', duracaoSegundos: 30 },
    ]);
  });

  it('abrir e salvar uma ficha com método, faixa e grupos não perde nada', () => {
    const exercicios = [
      ex('a', 'reps_load', { series: 3, repeticoes: 8, repeticoesMax: 12, metodo: 'drop_set', grupo: 4 }),
      ex('b', 'reps_only', { metodo: 'rest_pause', grupo: 4 }),
      ex('c', 'reps_load', { repeticoes: 5 }),
      ex('d', 'reps_only', { grupo: 7 }),
      ex('e', 'reps_load', { repeticoes: 10, grupo: 7 }),
      ex('f', 'reps_load', { grupo: 7 }),
    ];
    // Os números são renumerados na ordem da ficha; o que importa é quem está com quem.
    expect(lerRecomendacoes(exercicios, preencherRecomendacoes(exercicios))).toEqual([
      { exercicioId: 'a', series: 3, repeticoes: 8, repeticoesMax: 12, metodo: 'drop_set', grupo: 1 },
      { exercicioId: 'b', metodo: 'rest_pause', grupo: 1 },
      { exercicioId: 'c', repeticoes: 5 },
      { exercicioId: 'd', grupo: 2 },
      { exercicioId: 'e', repeticoes: 10, grupo: 2 },
      { exercicioId: 'f', grupo: 2 },
    ]);
  });

  it('dois grupos encostados continuam dois grupos', () => {
    const exercicios = [ex('a', 'reps_load', { grupo: 1 }), ex('b', 'reps_load', { grupo: 1 }), ex('c', 'reps_load', { grupo: 2 }), ex('d', 'reps_load', { grupo: 2 })];
    expect(lerRecomendacoes(exercicios, preencherRecomendacoes(exercicios))!.map((r) => r.grupo)).toEqual([1, 1, 2, 2]);
  });

  it('tirar ou mover exercícios nunca deixa grupo de um só nem grupo partido', () => {
    const exercicios = [ex('a'), ex('b'), ex('c'), ex('d')];
    const rascunho: RascunhoRecomendacoes = { a: { agrupado: '1' }, b: { agrupado: '1' }, c: {}, d: { agrupado: '1' } };
    // O primeiro da ficha não tem anterior: a marca dele é ignorada.
    expect(lerRecomendacoes(exercicios, rascunho)!.map((r) => [r.exercicioId, r.grupo])).toEqual([['a', 1], ['b', 1], ['c', 2], ['d', 2]]);
    // Sem o "b", o "a" fica solto e "c"/"d" continuam juntos.
    expect(lerRecomendacoes([exercicios[0], exercicios[2], exercicios[3]], rascunho)!.map((r) => [r.exercicioId, r.grupo])).toEqual([['c', 1], ['d', 1]]);
    // Só o "d": a marca dele perde o sentido.
    expect(lerRecomendacoes([exercicios[3]], rascunho)).toEqual([]);
  });

  it('tirar o primeiro de um grupo não junta o resto a um exercício de fora', () => {
    const exercicios = [ex('x'), ex('a'), ex('b'), ex('c'), ex('d')];
    const rascunho: RascunhoRecomendacoes = { x: {}, a: {}, b: { agrupado: '1', series: '3' }, c: {}, d: { agrupado: '1' } };
    const sem = (id: string) => lerRecomendacoes(exercicios.filter((e) => e.id !== id), removerDoRascunho(exercicios, rascunho, id))!
      .map((r) => [r.exercicioId, r.grupo]);
    // [a+b] sem o "a": o "b" fica solto, com os valores dele, em vez de grudar no "x".
    expect(sem('a')).toEqual([['b', undefined], ['c', 1], ['d', 1]]);
    // [c+d] sem o "c": o "d" não entra no grupo [a+b].
    expect(sem('c')).toEqual([['a', 1], ['b', 1]]);
    // Tirar quem não abre grupo não mexe nos outros.
    expect(sem('x')).toEqual([['a', 1], ['b', 1], ['c', 2], ['d', 2]]);
    expect(sem('d')).toEqual([['a', 1], ['b', 1]]);
  });

  it('tirar o do meio de um tri-set mantém os outros dois juntos', () => {
    const exercicios = [ex('a'), ex('b'), ex('c')];
    const rascunho: RascunhoRecomendacoes = { a: {}, b: { agrupado: '1' }, c: { agrupado: '1' } };
    expect(lerRecomendacoes([exercicios[0], exercicios[2]], removerDoRascunho(exercicios, rascunho, 'b'))!.map((r) => r.grupo)).toEqual([1, 1]);
  });

  it('exercício por tempo não entra em grupo: a tela de grupo da sessão não registra tempo', () => {
    const exercicios = [ex('a', 'reps_load', { grupo: 1 }), ex('p', 'hold', { grupo: 1 }), ex('b', 'reps_load', { grupo: 1 }), ex('c', 'cardio', { grupo: 2 }), ex('d', 'reps_only', { grupo: 2 })];
    expect(exercicios.map((_, i) => podeAgruparComAnterior(exercicios, i))).toEqual([false, false, false, false, false]);
    expect(lerRecomendacoes(exercicios, preencherRecomendacoes(exercicios))).toEqual([]);
    // Marca que ficou no rascunho (o tipo mudou de vizinho) também é ignorada.
    expect(lerRecomendacoes(exercicios, { p: { agrupado: '1' }, b: { agrupado: '1' }, d: { agrupado: '1' } })).toEqual([]);
  });

  it('o teto da faixa respeita o limite da sincronização do aluno', () => {
    expect(lerRecomendacoes([ex('a')], { a: { repeticoes: '8', repeticoesMax: '999' } })).toEqual([{ exercicioId: 'a', repeticoes: 8, repeticoesMax: 999 }]);
    expect(lerRecomendacoes([ex('a')], { a: { repeticoes: '8', repeticoesMax: '1000' } })).toBeNull();
  });

  it('grupo sem vizinho na ficha recebida não vira marca', () => {
    const exercicios = [ex('a', 'reps_load', { grupo: 3 }), ex('b'), ex('c', 'reps_load', { grupo: 3 })];
    expect(lerRecomendacoes(exercicios, preencherRecomendacoes(exercicios))).toEqual([]);
  });

  it.each([
    ['teto sem piso', { repeticoesMax: '12' }],
    ['teto igual ao piso', { repeticoes: '10', repeticoesMax: '10' }],
    ['teto menor que o piso', { repeticoes: '12', repeticoesMax: '8' }],
    ['teto abaixo de 2', { repeticoes: '1', repeticoesMax: '1' }],
    ['teto que não é número inteiro', { repeticoes: '8', repeticoesMax: '12,5' }],
  ])('faixa de repetições inválida bloqueia a publicação: %s', (_nome, entradas) => {
    expect(lerRecomendacoes([ex('a')], { a: entradas })).toBeNull();
  });

  it('método que não cabe no tipo do exercício é descartado', () => {
    expect(metodosDoExercicio('reps_load')).toEqual(['drop_set', 'piramide', 'rest_pause']);
    expect(metodosDoExercicio('reps_only')).toEqual(['rest_pause']);
    expect([metodosDoExercicio('cardio'), metodosDoExercicio('hold')]).toEqual([[], []]);
    const exercicios = [ex('a', 'reps_only'), ex('b', 'hold'), ex('c', 'reps_only')];
    const rascunho: RascunhoRecomendacoes = { a: { metodo: 'drop_set' }, b: { metodo: 'rest_pause' }, c: { metodo: 'rest_pause' } };
    expect(lerRecomendacoes(exercicios, rascunho)).toEqual([{ exercicioId: 'c', metodo: 'rest_pause' }]);
    expect(preencherRecomendacoes([ex('x', 'hold', { metodo: 'drop_set' })]).x.metodo).toBeUndefined();
  });
});

function Editor({ exercicios, bloqueado = false }: { exercicios: ExercicioDePrescricao[]; bloqueado?: boolean }) {
  const [rascunho, setRascunho] = useState(() => preencherRecomendacoes(exercicios));
  return (
    <>
      {exercicios.map((exercicio, indice) => (
        <EditarRecomendacoes key={exercicio.id} exercicio={exercicio} valores={rascunho[exercicio.id]} bloqueado={bloqueado} podeAgrupar={podeAgruparComAnterior(exercicios, indice)}
          alterar={(campo, valor) => setRascunho((atual) => ({ ...atual, [exercicio.id]: { ...atual[exercicio.id], [campo]: valor } }))} />
      ))}
      {createElement('Saida', { valor: lerRecomendacoes(exercicios, rascunho) })}
    </>
  );
}

async function montar(exercicios: ExercicioDePrescricao[], bloqueado = false) {
  let r!: ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(<Editor exercicios={exercicios} bloqueado={bloqueado} />); });
  const botao = (rotulo: string) => r.root.findAll((n) => (n.type as unknown) === 'Pressable' && (n.props.accessibilityLabel === rotulo
    || n.findAll((t) => (t.type as unknown) === 'Text' && t.props.children === rotulo).length > 0))[0];
  return {
    r,
    tocar: async (rotulo: string) => { await act(async () => { botao(rotulo).props.onPress(); }); },
    botao,
    opcoes: () => r.root.findAll((n) => (n.type as unknown) === 'Pressable' && typeof n.props.testID === 'string').map((n) => n.props.testID as string),
    campos: () => r.root.findAll((n) => (n.type as unknown) === 'TextInput').map((n) => n.props.accessibilityLabel as string),
    saida: () => r.root.find((n) => (n.type as unknown) === 'Saida').props.valor as unknown,
    textos: () => r.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => n.props.children as unknown),
  };
}

describe('EditarRecomendacoes', () => {
  it('fechado, não mostra campos nem opções', async () => {
    const tela = await montar([ex('a'), ex('b')]);
    expect([tela.campos(), tela.opcoes()]).toEqual([[], []]);
  });

  it('exercício com carga: faixa de repetições, os três métodos, e sem agrupar no primeiro da ficha', async () => {
    const tela = await montar([ex('a'), ex('b')]);
    await tela.tocar('Ajustar recomendações · Exercício a');
    expect(tela.campos()).toEqual([
      'Exercício a · Séries', 'Exercício a · Repetições', 'Exercício a · Repetições, máximo da faixa (opcional)',
      'Exercício a · Carga (kg, opcional)', 'Exercício a · Descanso (s)',
    ]);
    expect(tela.opcoes()).toEqual(['a-metodo-normal', 'a-metodo-drop_set', 'a-metodo-piramide', 'a-metodo-rest_pause']);
    expect(tela.botao('Exercício a · Normal').props.accessibilityState).toEqual({ selected: true, disabled: false });
  });

  it('escolher e desfazer o método muda o que será publicado', async () => {
    const tela = await montar([ex('a')]);
    await tela.tocar('Ajustar recomendações · Exercício a');
    await tela.tocar('Exercício a · Drop-set');
    expect(tela.saida()).toEqual([{ exercicioId: 'a', metodo: 'drop_set' }]);
    expect(tela.botao('Exercício a · Drop-set').props.accessibilityState.selected).toBe(true);
    expect(tela.botao('Exercício a · Normal').props.accessibilityState.selected).toBe(false);

    await tela.tocar('Exercício a · Normal');
    expect(tela.saida()).toEqual([]);
  });

  it('juntar com o anterior forma o grupo, avisa no exercício e desfaz ao tocar de novo', async () => {
    const tela = await montar([ex('a'), ex('b', 'reps_only')]);
    await tela.tocar('Ajustar recomendações · Exercício b');
    expect(tela.opcoes()).toEqual(['b-metodo-normal', 'b-metodo-rest_pause', 'b-agrupar']);
    expect(tela.textos()).not.toContain('Em sequência com o exercício anterior');

    await tela.tocar('Exercício b · Fazer em sequência com o anterior');
    expect(tela.saida()).toEqual([{ exercicioId: 'a', grupo: 1 }, { exercicioId: 'b', grupo: 1 }]);
    expect(tela.textos()).toContain('Em sequência com o exercício anterior');
    expect(tela.botao('Exercício b · Fazer em sequência com o anterior').props.accessibilityState.selected).toBe(true);

    await tela.tocar('Exercício b · Fazer em sequência com o anterior');
    expect(tela.saida()).toEqual([]);
  });

  it('exercício por tempo, ou logo depois de um por tempo, não oferece a sequência', async () => {
    const tela = await montar([ex('a'), ex('p', 'hold'), ex('b')]);
    await tela.tocar('Ajustar recomendações · Exercício p');
    await tela.tocar('Ajustar recomendações · Exercício b');
    expect(tela.opcoes()).toEqual(['b-metodo-normal', 'b-metodo-drop_set', 'b-metodo-piramide', 'b-metodo-rest_pause']);
  });

  it('exercício só de repetições oferece apenas rest-pause', async () => {
    const tela = await montar([ex('a', 'reps_only')]);
    await tela.tocar('Ajustar recomendações · Exercício a');
    expect(tela.opcoes()).toEqual(['a-metodo-normal', 'a-metodo-rest_pause']);
  });

  it('durante o envio as opções ficam travadas', async () => {
    const tela = await montar([ex('a'), ex('b')], true);
    await tela.tocar('Ajustar recomendações · Exercício b');
    expect(tela.botao('Exercício b · Drop-set').props.disabled).toBe(true);
    expect(tela.botao('Exercício b · Fazer em sequência com o anterior').props.accessibilityState).toEqual({ selected: false, disabled: true });
  });
});

describe('ResumoFicha: método, faixa e sequência', () => {
  it('mostra a faixa de repetições, o método e quem é feito em sequência', async () => {
    const ficha: PrescricaoRecebida = {
      id: 'f', vinculoId: 'v', versao: 1, publicadaEm: '2026-12-30T15:00:00.000Z', nome: 'Treino A',
      autor: { id: 'p', nome: 'Marina' }, aluno: { id: 'a', nome: 'Rafa' },
      exercicios: [
        ex('a', 'reps_load', { series: 3, repeticoes: 8, repeticoesMax: 12, metodo: 'drop_set', grupo: 1 }),
        ex('b', 'reps_only', { repeticoes: 15, grupo: 1 }),
        ex('c', 'reps_load', { series: 4, repeticoes: 5, metodo: 'piramide', grupo: 2 }),
        ex('d', 'reps_load', { repeticoes: 6, grupo: 2 }),
        // Grupo sem vizinho, ou com exercício por tempo, não é sequência.
        ex('e', 'reps_load', { grupo: 3, metodo: 'rest_pause' }),
        ex('f', 'hold', { duracaoSegundos: 30, grupo: 4 }),
        ex('g', 'reps_load', { repeticoes: 9, grupo: 4 }),
      ],
    };
    let r!: ReactTestRenderer;
    await act(async () => { r = TestRenderer.create(<ResumoFicha ficha={ficha} />); });
    const linhas = r.root.findAll((n) => (n.type as unknown) === 'Text').map((n) => [n.props.children].flat().join(''));
    // Dois grupos encostados aparecem com letras diferentes.
    expect(linhas).toEqual(expect.arrayContaining([
      'Sequência A · Drop-set · Séries · 3 · Repetições · 8–12',
      'Sequência A · Repetições · 15',
      'Sequência B · Pirâmide · Séries · 4 · Repetições · 5',
      'Sequência B · Repetições · 6',
      'Rest-pause',
      'Duração (s) · 30',
      'Repetições · 9',
    ]));
  });
});
