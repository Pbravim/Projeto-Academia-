import type { Avaliacao, ItemCompartilhado, PoseFotoAvaliacao } from '@academia/contracts';
import { createElement, type FunctionComponent } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { FotosDaComparacao, type Lado, TabelaDaComparacao } from './Comparacao';
import { FotosConcedidas, ListaDaLinhaDoTempo } from './LinhaDoTempo';
import { comparavel, escolhidos, fotosParaComparar, impedimento, juntarRegistros } from './registros';

const nada = () => {};
function html<P extends object>(componente: FunctionComponent<P>, props: P) {
  return renderToStaticMarkup(createElement(componente, props));
}
const item = (over: Partial<ItemCompartilhado>): ItemCompartilhado => ({
  tipo: 'foto', id: 'f', concedidoEm: '2026-12-20T12:00:00.000Z', data: '2026-10-01', revisao: null, formato: 'image/png', tamanho: 5, ...over,
});
const foto = (id: string, pose?: PoseFotoAvaliacao, over: Partial<ItemCompartilhado> = {}) => item({ id, ...(pose ? { pose } : {}), ...over });
const compartilhada = item({ tipo: 'avaliacao', id: 's1', data: '2026-11-01', revisao: 1, formato: null, tamanho: null });
const propria: Avaliacao = {
  id: 'p1', vinculoId: 'v', data: '2026-12-01', publicadaEm: '2026-12-01T12:00:00Z', revisao: 1, pesoKg: 70,
  fotos: [{ id: 'minha', tipo: 'image/jpeg', tamanho: 1, pose: 'frente' }],
};
const chaves = (itens: ItemCompartilhado[]) => juntarRegistros([propria], itens).map(({ chave }) => chave);

describe('fotos compartilhadas na linha do tempo', () => {
  it('a foto fica com a avaliação compartilhada, mesmo que venha antes dela e sem repetir', () => {
    const daAvaliacao = foto('f1', 'frente', { avaliacaoId: 's1', data: '2026-11-01' });
    const registros = juntarRegistros([propria], [daAvaliacao, compartilhada, daAvaliacao]);
    expect(registros.map(({ chave }) => chave)).toEqual(['propria/p1', 'avaliacao/s1']);
    expect(fotosParaComparar(registros[1])).toEqual([{ id: 'f1', tipo: 'image/png', tamanho: 5, pose: 'frente' }]);
  });

  it('sem a avaliação, as fotos do mesmo dia ficam juntas, na data da avaliação', () => {
    expect(chaves([foto('f1', 'frente'), compartilhada, foto('f2', 'costas'), foto('f3', 'frente', { data: '2026-09-01' })]))
      .toEqual(['propria/p1', 'avaliacao/s1', 'fotos/2026-10-01', 'fotos/2026-09-01']);
  });

  it('só se comparam fotos com pose, e nunca com a própria avaliação de onde saíram', () => {
    const [sua, semPose] = juntarRegistros([propria], [foto('f1')]);
    expect(comparavel(semPose)).toBe(false);
    const registros = juntarRegistros([propria], [foto('minha', 'frente', { data: '2026-12-01' })]);
    expect(registros[1]).toMatchObject({ chave: 'fotos/p1', tambemSua: true });
    expect(comparavel(registros[1])).toBe(true);
    expect(impedimento(registros[1], [sua])).toBe('mesma');
    expect(escolhidos(juntarRegistros([propria], [foto('f1', 'frente')]), ['propria/p1', 'fotos/2026-10-01'])).toHaveLength(2);
  });

  it('a lista diz que as medidas não vieram, e cada foto diz pose e data', () => {
    const saida = html(ListaDaLinhaDoTempo, {
      proprias: { dados: [propria], carregando: false, falha: null },
      itens: { dados: { itens: [foto('f1', 'frente'), foto('f2')], proximoCursor: null }, carregando: false, falha: null },
      escolha: [], onEscolher: nada, onTentarProprias: nada, onTentarItens: nada, onMais: nada, detalhe: () => null,
    });
    expect(saida).toContain('Fotos da avaliação de 01/10/2026');
    expect(saida).toContain('sem as medidas desta avaliação');
    expect(saida.match(/type="checkbox"/g)).toHaveLength(2);

    const fotos = html(FotosConcedidas, {
      fotos: { abrirFoto: vi.fn(), abrirFotoCompartilhada: vi.fn() }, vinculoId: 'v', itens: [foto('f1', 'frente'), foto('f2')],
      revogacao: { conferir: async () => false, sucesso: nada },
    });
    expect(fotos).toContain('Ver foto 1 · Frente · 01/10/2026');
    expect(fotos).toContain('Ver foto 2 · sem pose · 01/10/2026');
  });
});

describe('fotos e composição compartilhadas na comparação', () => {
  const depois: Lado = { id: 'p1', tipo: 'propria', revisao: 1, dados: { ...propria, gordura: { percentual: 15, protocolo: 'jp3' } } };
  const fotosDe = (antes: Lado) => html(FotosDaComparacao, {
    api: { abrirFoto: vi.fn(), abrirFotoCompartilhada: vi.fn() }, vinculoId: 'v', antes, depois, abertas: true, onAbrir: nada, onFechar: nada,
  });

  it('dobras e gordura da compartilhada entram na conta; o que falta é "—"', () => {
    const antes: Lado = { id: 's1', tipo: 'compartilhada', revisao: 1, dados: {
      data: '2026-11-01', composicao: { dobrasMm: { coxa: 20 } }, gordura: { percentual: 18, protocolo: 'jp3' },
    } };
    const saida = html(TabelaDaComparacao, { antes, depois });
    expect(saida).toContain('Gordura corporal</th><td>18 %</td><td>15 %</td><td>-3 %</td>');
    expect(saida).toContain('<td>20 mm</td><td>—</td>');
    expect(saida).toContain('Peso</th><td>—</td>');
    expect(saida).not.toContain('só fotos');
  });

  it('a foto compartilhada forma par pela pose; a sem pose é avisada', () => {
    const [, registro] = juntarRegistros([propria], [foto('f1', 'frente'), foto('f2')]);
    const antes: Lado = { id: registro.chave, tipo: 'fotos', dados: { data: registro.data, fotos: fotosParaComparar(registro) } };
    const saida = fotosDe(antes);
    expect(saida).toContain('Ver Foto · Antes · Frente · 01/10/2026');
    expect(saida).toContain('Ver Foto · Depois · Frente · 01/12/2026');
    expect(saida).toContain('Fotos compartilhadas sem pose não entram no par');

    const tabela = html(TabelaDaComparacao, { antes, depois });
    expect(tabela).toContain('Antes: 01/10/2026 · Compartilhada pelo aluno</th>');
    expect(tabela).toContain('Peso</th><td>só fotos</td><td>70 kg</td>');
    expect(tabela).toContain('Só as fotos de 01/10/2026 entram na comparação, sem as medidas.');
    expect(html(TabelaDaComparacao, { antes, depois: antes })).not.toContain('Nenhuma das duas avaliações tem medidas');
  });
});
