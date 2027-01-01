import type { MensagemAcompanhamento } from '@academia/contracts';
import { describe, expect, it } from 'vitest';

import { linhasDaConversa, mesclarPagina, rotuloDoDia } from './linhasDaConversa';

const mensagem = (id: string, enviadaEm: string, autor: 'aluno' | 'personal' = 'aluno'): MensagemAcompanhamento =>
  ({ id, texto: id, autor, enviadaEm });
const pagina = (mensagens: MensagemAcompanhamento[], anterior: string | null = null) =>
  ({ estado: 'ativo' as const, podeEnviar: true, mensagens, anterior });

describe('linhas da conversa', () => {
  it('agrupa mensagens seguidas da mesma pessoa e separa por autor, intervalo e dia', () => {
    const linhas = linhasDaConversa([
      mensagem('a', '2026-12-01T10:00:00Z'),
      mensagem('b', '2026-12-01T10:04:00Z'),
      mensagem('c', '2026-12-01T10:05:00Z', 'personal'),
      mensagem('d', '2026-12-01T10:20:00Z', 'personal'),
      mensagem('e', '2026-12-02T10:00:00Z', 'personal'),
    ]).reverse();
    expect(linhas.map(({ id, abreDia, abreGrupo, fechaGrupo }) => [id, abreDia, abreGrupo, fechaGrupo])).toEqual([
      ['a', true, true, false],
      ['b', false, false, true],
      ['c', false, true, true],
      ['d', false, true, true],
      ['e', true, true, true],
    ]);
  });

  it('nomeia hoje, ontem e as outras datas, com o ano só quando ele muda', () => {
    const agora = Date.parse('2027-01-02T09:00:00Z');
    const text = { hoje: 'Hoje', ontem: 'Ontem' };
    const rotulo = (data: string) => rotuloDoDia(data, agora, 'pt-BR', text);
    expect(rotulo('2027-01-02T00:10:00Z')).toBe('Hoje');
    expect(rotulo('2027-01-01T23:50:00Z')).toBe('Ontem');
    expect(rotulo('2026-12-31T12:00:00Z')).toBe('31/12/2026');
    expect(rotuloDoDia('2027-01-02T12:00:00Z', Date.parse('2027-03-01T09:00:00Z'), 'pt-BR', text)).toBe('02/01');
  });
});

describe('atualização da página', () => {
  const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((id, i) => mensagem(id, `2026-12-01T10:0${i}:00Z`));

  it('devolve o mesmo objeto quando nada mudou', () => {
    const atual = pagina([a, b]);
    expect(mesclarPagina(atual, pagina([a, b]))).toBe(atual);
  });

  it('soma a mensagem nova e guarda as páginas antigas com o cursor delas', () => {
    const mesclada = mesclarPagina(pagina([a, b, c], 'antes-de-a'), pagina([c, d], 'antes-de-c'));
    expect(mesclada.mensagens.map(({ id }) => id)).toEqual(['a', 'b', 'c', 'd']);
    expect(mesclada.anterior).toBe('antes-de-a');
  });

  it('recomeça da página nova quando há um buraco, sem esconder mensagens', () => {
    const mesclada = mesclarPagina(pagina([a]), pagina([c, d], 'antes-de-c'));
    expect(mesclada.mensagens.map(({ id }) => id)).toEqual(['c', 'd']);
    expect(mesclada.anterior).toBe('antes-de-c');
  });

  it('troca a mensagem que a outra pessoa removeu', () => {
    const mesclada = mesclarPagina(pagina([a]), pagina([{ ...a, texto: '', removidaEm: '2026-12-01T11:00:00Z' }]));
    expect(mesclada.mensagens[0].removidaEm).toBeTruthy();
  });
});
