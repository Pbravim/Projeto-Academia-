import type { PaginaItensCompartilhados, PaginaSessoesCompartilhadas } from '@academia/contracts';
import { describe, expect, it, vi } from 'vitest';

import {
  formatarData, grupoMuscular, juntarItens, linhaDeRecomendacao, linhaDeRegistro, medidaDoRelatorio, medidasDaAvaliacao,
  soAvaliacoes, todasAsSessoes,
} from './formato';

const sessao = (id: string, concluidaEm: string) => ({ id, concluidaEm, nomeFicha: 'A', exercicios: [], registros: [] });
const pagina = (over: Partial<PaginaSessoesCompartilhadas>): PaginaSessoesCompartilhadas =>
  ({ autorizado: true, periodo: null, retorno: null, sessoes: [], proximoCursor: null, ...over });

describe('sessões recentes', () => {
  it('lê todas as páginas e põe a mais recente primeiro', async () => {
    const ler = vi.fn(async (cursor?: string) => (cursor
      ? pagina({ sessoes: [sessao('nova', '2026-12-10T12:00:00.000Z')] })
      : pagina({ sessoes: [sessao('velha', '2026-12-01T12:00:00.000Z')], proximoCursor: 'c1' })));
    const lidas = await todasAsSessoes(ler);
    expect(lidas.sessoes.map((s) => s.id)).toEqual(['nova', 'velha']);
    expect(ler.mock.calls).toEqual([[], ['c1']]);
  });

  it('autorização revogada no meio da leitura não deixa sessão na tela', async () => {
    const lidas = await todasAsSessoes(async (cursor) => (cursor
      ? pagina({ autorizado: false })
      : pagina({ sessoes: [sessao('a', '2026-12-01T12:00:00.000Z')], proximoCursor: 'c1' })));
    expect(lidas).toMatchObject({ autorizado: false, sessoes: [] });
  });

  it('cursor repetido vira erro em vez de laço sem fim', async () => {
    await expect(todasAsSessoes(async () => pagina({ proximoCursor: 'c' }))).rejects.toThrow('não avançou');
  });
});

describe('itens compartilhados', () => {
  const item = (id: string, tipo: 'avaliacao' | 'foto') =>
    ({ tipo, id, concedidoEm: '2026-12-01T12:00:00.000Z', data: null, revisao: 1, formato: null, tamanho: null });

  it('junta a próxima página e deixa as fotos de fora', async () => {
    const atual: PaginaItensCompartilhados = { itens: [item('a', 'avaliacao')], proximoCursor: 'c1' };
    const junta = await juntarItens(atual, async () => ({ itens: [item('f', 'foto'), item('b', 'avaliacao')], proximoCursor: null }));
    expect(soAvaliacoes(junta.itens).map((i) => i.id)).toEqual(['a', 'b']);
    expect(junta.proximoCursor).toBeNull();
    const ler = vi.fn();
    await expect(juntarItens(junta, ler)).resolves.toBe(junta);
    expect(ler).not.toHaveBeenCalled();
  });
});

describe('textos', () => {
  it('data em pt-BR', () => {
    expect(formatarData('2026-12-05T12:00:00.000Z')).toBe('05/12/2026');
  });

  it('registro e recomendação só mostram o que existe', () => {
    expect(linhaDeRegistro({ repeticoes: 10, cargaKg: 42.5, duracaoSegundos: null })).toBe('10 reps · 42,5 kg');
    expect(linhaDeRecomendacao({ series: 3, repeticoes: 8, repeticoesMax: 12, descansoSegundos: 60, metodo: 'drop_set' }))
      .toBe('3 séries · 8 a 12 repetições · descanso 60 s · Drop-set');
  });

  it('medidas do relatório e grupos com nome e unidade', () => {
    expect(medidaDoRelatorio('peso')).toEqual({ nome: 'Peso', unidade: 'kg' });
    expect(medidaDoRelatorio('gordura')).toEqual({ nome: 'Gordura corporal', unidade: '%' });
    expect(medidaDoRelatorio('circ.coxa_d')).toEqual({ nome: 'Coxa direita', unidade: 'cm' });
    expect(medidaDoRelatorio('dobra.triceps')).toEqual({ nome: 'Dobra do tríceps', unidade: 'mm' });
    expect(grupoMuscular('Quadriceps, Gluteos')).toBe('Quadríceps, Glúteos');
  });

  it('da avaliação saem só números: sem texto livre, sexo ou nascimento', () => {
    const linhas = medidasDaAvaliacao({
      pesoKg: 70.5, alturaCm: 175, circunferencias: [{ nome: 'Cintura', valorCm: 80 }],
      testes: [{ nome: 'Prancha', resultado: '60', unidade: 's' }],
      composicao: { dobrasMm: { peito: 9 }, sexo: 'feminino', nascimento: '1990-01-01' },
      gordura: { percentual: 18.2, protocolo: 'jp3' },
    });
    expect(linhas.map((l) => `${l.nome}: ${l.valor}`)).toEqual([
      'Peso: 70,5 kg', 'Altura: 175 cm', 'Cintura: 80 cm', 'Gordura corporal: 18,2 % · 3 dobras', 'Dobra do peito: 9 mm', 'Prancha: 60 s',
    ]);
  });
});
