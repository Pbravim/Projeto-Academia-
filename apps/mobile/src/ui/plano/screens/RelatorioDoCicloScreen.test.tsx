import { createElement, type ReactNode } from 'react';
import TestRenderer, { act, type ReactTestRenderer } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import type { RelatorioDoCiclo } from '../../../domain/plano/relatorioDoCiclo';

import { RelatorioDoCicloScreen } from './RelatorioDoCicloScreen';

const host = vi.hoisted(
  () => (name: string) => (props: Record<string, unknown>) =>
    createElement(name, props, props.children as ReactNode),
);

vi.mock('react-native', () => ({
  View: host('View'), Text: host('Text'), Pressable: host('Pressable'), ScrollView: host('ScrollView'),
  StyleSheet: { create: (s: unknown) => s },
}));
vi.mock('expo-image', () => ({ Image: host('Image') }));
vi.mock('../../shared/theme', () => ({ useTheme: () => new Proxy({}, { get: (_t, prop) => String(prop) }) }));
vi.mock('../../shared/i18n', () => ({
  useT: () => (key: string, params?: Record<string, unknown>) => (params ? `${key}:${JSON.stringify(params)}` : key),
  useLocale: () => 'pt-BR',
}));

const semAderencia = { feitos: 0, previstos: 0, cumpridos: 0, percentual: null };
const RELATORIO: RelatorioDoCiclo = {
  nome: 'Hipertrofia', estado: 'encerrado', inicio: '2026-11-02', fim: '2026-11-22', ate: '2026-11-22', semanasDecorridas: 3, totalSemanas: 3,
  aderencia: { feitos: 6, previstos: 8, cumpridos: 5, percentual: 63 },
  semanas: [
    { numero: 1, blocoId: 'a', parcial: false, feitos: 2, previstos: 3, cumpridos: 2, percentual: 67 },
    { numero: 2, blocoId: 'b', parcial: true, feitos: 1, previstos: 0, cumpridos: 0, percentual: null },
  ],
  blocos: [
    { id: 'a', nome: 'Acumulação', objetivo: 'hipertrofia', semanaInicial: 1, semanaFinal: 2, series: 8, futuro: false, feitos: 5, previstos: 6, cumpridos: 4, percentual: 67 },
    { id: 'b', nome: 'Livre', objetivo: 'livre', semanaInicial: 3, semanaFinal: null, series: 0, futuro: true, ...semAderencia },
  ],
  totalSeries: 11,
  volume: [{ grupo: 'Peito', series: 8 }, { grupo: 'Biceps', series: 2 }],
  cargas: [
    { exercicioId: 'supino', nome: 'Supino', primeiraKg: 50, melhorKg: 60, sessoes: 3 },
    { exercicioId: 'remada', nome: 'Remada', primeiraKg: 40, melhorKg: 40, sessoes: 1 },
  ],
  medidas: [
    { chave: 'peso', inicial: { valor: 82, data: '2026-11-01' }, final: { valor: 80.5, data: '2026-11-21' } },
    { chave: 'gordura', inicial: { valor: 18, data: '2026-11-02' }, final: { valor: 19.2, data: '2026-11-21' } },
    { chave: 'circ.cintura', inicial: { valor: 90, data: '2026-11-02' }, final: null },
    { chave: 'dobra.abdomen', inicial: null, final: { valor: 22, data: '2026-11-20' } },
    { chave: 'circ.quadril', inicial: { valor: 100, data: '2026-11-02' }, final: { valor: 100, data: '2026-11-20' } },
  ],
  fotos: [{ pose: 'frente', inicial: { data: '2026-11-01', pose: 'frente', uri: 'file:///antes.jpg' }, final: { data: '2026-11-22', pose: 'frente', uri: 'file:///depois.jpg' } }],
};

async function montar(carregar: () => Promise<RelatorioDoCiclo | null>, onVoltar = vi.fn()) {
  let r!: ReactTestRenderer;
  await act(async () => { r = TestRenderer.create(<RelatorioDoCicloScreen carregar={carregar} onVoltar={onVoltar} />); });
  return { r, onVoltar };
}
const por = (r: ReactTestRenderer, testID: string) => r.root.findAll((n) => typeof n.type === 'string' && n.props.testID === testID);
const textosDe = (r: ReactTestRenderer, testID?: string) => (testID ? por(r, testID)[0] : r.root)
  .findAll((n) => n.type === 'Text').map((n) => [n.props.children].flat().join(''));
const tocar = async (r: ReactTestRenderer, testID: string) => { await act(async () => { por(r, testID)[0].props.onPress(); }); };

describe('RelatorioDoCicloScreen', () => {
  it('mostra período, estado, aderência por semana e blocos', async () => {
    const { r } = await montar(async () => RELATORIO);
    const tudo = textosDe(r);
    expect(tudo).toContain('Hipertrofia');
    expect(tudo.some((texto) => texto.startsWith('plano.relatorio.periodo:'))).toBe(true);
    expect(textosDe(r, 'relatorio-estado')).toEqual(['plano.relatorio.estado.encerrado']);
    expect(textosDe(r, 'relatorio-aderencia')).toEqual(['63%']);
    // A frase usa os dias previstos cumpridos; os dias treinados (um a mais) aparecem à parte.
    expect(tudo).toContain('plano.relatorio.feitosDePrevistos:{"feitos":5,"previstos":8,"percentual":63}');
    expect(textosDe(r, 'relatorio-dias')).toEqual(['plano.relatorio.diasTreinados:{"n":6}']);

    expect(textosDe(r, 'relatorio-semana-1')).toEqual(['plano.relatorio.semana:{"n":1}', 'Acumulação', '2/3']);
    // Semana em curso sem treino previsto: mostra só os dias feitos.
    expect(textosDe(r, 'relatorio-semana-2')).toEqual(['plano.relatorio.semanaParcial:{"n":2}', 'Livre', '1']);

    expect(textosDe(r, 'relatorio-bloco-a')).toEqual([
      'Acumulação', 'plano.relatorio.semanasDoBloco:{"de":1,"ate":2}',
      'plano.relatorio.feitosDePrevistos:{"feitos":4,"previstos":6,"percentual":67} · plano.relatorio.series:{"n":8}',
    ]);
    expect(textosDe(r, 'relatorio-bloco-b')).toEqual(['Livre', 'plano.relatorio.semanasSemFim:{"de":3}', 'plano.relatorio.blocoFuturo']);
  });

  it('volume em barras proporcionais ao maior grupo, e cargas com primeira e melhor', async () => {
    const { r } = await montar(async () => RELATORIO);
    const larguras = ['Peito', 'Biceps'].map((grupo) => por(r, `relatorio-volume-${grupo}`)[0]
      .findAll((n) => n.type === 'View' && Array.isArray(n.props.style))
      .map((n) => (n.props.style as { width?: string }[])[1].width)[0]);
    expect(larguras).toEqual(['100%', '25%']);
    expect(textosDe(r, 'relatorio-volume-Peito')).toEqual(['Peito', '8']);
    // O valor guardado não tem acento; o rótulo exibido tem.
    expect(textosDe(r, 'relatorio-volume-Biceps')).toEqual(['Bíceps', '2']);

    expect(textosDe(r, 'relatorio-carga-supino')).toEqual(['Supino', 'plano.relatorio.sessoes:{"n":3}', '50 kg → 60 kg']);
    expect(textosDe(r, 'relatorio-carga-remada')).toEqual(['Remada', 'plano.relatorio.umaSessao:{"n":1}', '40 kg']);
    expect(por(r, 'relatorio-ver-cargas')).toHaveLength(0);
  });

  it('medidas: par com variação, e campo vazio quando falta a inicial ou a final', async () => {
    const { r } = await montar(async () => RELATORIO);
    expect(textosDe(r, 'relatorio-medida-peso').slice(2)).toEqual(['82,0 kg → 80,5 kg', '−1,5 kg']);
    expect(textosDe(r, 'relatorio-medida-gordura').slice(2)).toEqual(['18,0% → 19,2%', '+1,2%']);
    expect(textosDe(r, 'relatorio-medida-circ.quadril').slice(2)).toEqual(['100,0 cm → 100,0 cm', '0,0 cm']);
    expect(textosDe(r, 'relatorio-medida-circ.cintura')).toEqual(['medidas.circ.cintura', expect.stringMatching(/^plano\.relatorio\.faltaFinal:/), '90,0 cm']);
    expect(textosDe(r, 'relatorio-medida-dobra.abdomen')).toEqual(['medidas.dobra.abdomen', expect.stringMatching(/^plano\.relatorio\.faltaInicial:/), '22,0 mm']);
    expect(textosDe(r)).toContain('plano.relatorio.corpoNotaFim');
  });

  it('fotos lado a lado, sem cache de disco', async () => {
    const { r } = await montar(async () => RELATORIO);
    const imagens = por(r, 'relatorio-fotos-frente')[0].findAll((n) => n.type === 'Image');
    expect(imagens.map((n) => (n.props.source as { uri: string }).uri)).toEqual(['file:///antes.jpg', 'file:///depois.jpg']);
    expect(imagens.every((n) => n.props.cachePolicy === 'none')).toBe(true);
  });

  it('ciclo sem treinos, medidas ou fotos explica o que falta', async () => {
    const vazio: RelatorioDoCiclo = {
      ...RELATORIO, estado: 'em-andamento', totalSemanas: null, fim: null, semanasDecorridas: 2, aderencia: semAderencia,
      semanas: [], totalSeries: 0, volume: [], cargas: [], medidas: [], fotos: [],
    };
    const { r } = await montar(async () => vazio);
    const tudo = textosDe(r);
    expect(textosDe(r, 'relatorio-aderencia')).toEqual(['—']);
    expect(tudo).toEqual(expect.arrayContaining([
      'plano.relatorio.semPrevisto:{"feitos":0}', 'plano.relatorio.semTreinos', 'plano.relatorio.semMedidas', 'plano.relatorio.semFotos', 'plano.relatorio.corpoNotaAndamento',
    ]));
    expect(textosDe(r, 'relatorio-estado')).toEqual(['plano.relatorio.estado.andamentoSemFim:{"semana":2}']);
    expect(tudo.some((texto) => texto.startsWith('plano.relatorio.periodoSemFim:'))).toBe(true);
  });

  it('em andamento com fim marcado mostra a semana sobre o total', async () => {
    const { r } = await montar(async () => ({ ...RELATORIO, estado: 'em-andamento', semanasDecorridas: 2 }));
    expect(textosDe(r, 'relatorio-estado')).toEqual(['plano.relatorio.estado.andamento:{"semana":2,"total":3}']);
  });

  it('antes do início só avisa quando começa', async () => {
    const { r } = await montar(async () => ({ ...RELATORIO, estado: 'nao-iniciado', semanasDecorridas: 0 }));
    expect(textosDe(r, 'relatorio-estado')).toEqual(['plano.relatorio.estado.naoIniciado']);
    expect(textosDe(r).some((texto) => texto.startsWith('plano.relatorio.aindaNaoComecou:'))).toBe(true);
    expect(por(r, 'relatorio-aderencia')).toHaveLength(0);
  });

  it('lista longa de cargas abre inteira a pedido', async () => {
    const cargas = Array.from({ length: 10 }, (_, i) => ({ exercicioId: `e${i}`, nome: `Exercício ${i}`, primeiraKg: 10, melhorKg: 12, sessoes: 2 }));
    const { r } = await montar(async () => ({ ...RELATORIO, cargas }));
    expect(por(r, 'relatorio-carga-e7')).toHaveLength(1);
    expect(por(r, 'relatorio-carga-e8')).toHaveLength(0);
    await tocar(r, 'relatorio-ver-cargas');
    expect(por(r, 'relatorio-carga-e9')).toHaveLength(1);
    expect(por(r, 'relatorio-ver-cargas')).toHaveLength(0);
  });

  it('sem plano com data de início, explica; e o voltar funciona', async () => {
    const { r, onVoltar } = await montar(async () => null);
    expect(textosDe(r)).toContain('plano.relatorio.semData');
    await tocar(r, 'voltar-relatorio');
    expect(onVoltar).toHaveBeenCalledTimes(1);
  });

  it('enquanto carrega avisa; falha oferece nova tentativa', async () => {
    let liberar!: (relatorio: RelatorioDoCiclo | null) => void;
    let falhar = true;
    const carregar = vi.fn(() => (falhar ? Promise.reject(new Error('banco fechado')) : new Promise<RelatorioDoCiclo | null>((resolve) => { liberar = resolve; })));
    const { r } = await montar(carregar);
    expect(textosDe(r)).toContain('plano.relatorio.erro');

    falhar = false;
    await tocar(r, 'relatorio-tentar');
    expect(textosDe(r)).toContain('plano.relatorio.carregando');
    expect(textosDe(r)).not.toContain('plano.relatorio.erro');

    await act(async () => { liberar(RELATORIO); });
    expect(por(r, 'relatorio-ciclo')).toHaveLength(1);
    expect(carregar).toHaveBeenCalledTimes(2);
  });
});
