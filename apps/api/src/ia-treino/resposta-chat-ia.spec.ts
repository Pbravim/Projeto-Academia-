import { CodigosDeExercicio } from './pedido-chat-ia';
import { PropostaIaInvalidaError } from './proposta-treino-ia';
import { lerAvaliacao, lerGeracao } from './resposta-chat-ia';

const CERCA = '```';
const codigos = new CodigosDeExercicio();
codigos.codigo('id-supino');

const resposta = (resumo: string) => JSON.stringify({
  tipo: 'concluida', resultado: { resumo, fichas: [{ nome: 'Treino A', exercicios: [{ codigo: 'e1', series: 3 }] }] },
});
const ler = (conteudo: string) => lerGeracao(conteudo, 'ficha', 20, codigos);

describe('leitura da resposta do modelo', () => {
  it.each([
    ['sem cerca', resposta('ok')],
    ['com a cerca e a linguagem', `${CERCA}json\n${resposta('ok')}\n${CERCA}`],
    ['com a cerca sem linguagem e espaço em volta', `\n ${CERCA}  ${resposta('ok')}  ${CERCA} \n`],
    ['com a cerca dentro de um texto', resposta(`use ${CERCA} aqui`)],
  ])('aceita o JSON %s', (_caso, conteudo) => {
    expect(ler(conteudo).tipo).toBe('concluida');
  });

  it.each([
    ['três crases, espaços e lixo', `${CERCA}${' '.repeat(900_000)}x`],
    ['cerca fechada com espaços no meio', `${CERCA}json${' '.repeat(450_000)}x${' '.repeat(450_000)}${CERCA}`],
    ['quebras de linha sem fim', `${CERCA}${'\n'.repeat(900_000)}x${CERCA}x`],
    ['só crases', '`'.repeat(900_000)],
    ['colchetes sem fim', '['.repeat(900_000)],
  ])('entrada hostil de 900 mil caracteres é recusada sem travar: %s', (_caso, conteudo) => {
    const inicio = performance.now();
    expect(() => ler(conteudo)).toThrow(PropostaIaInvalidaError);
    expect(() => lerAvaliacao(conteudo, 20, codigos)).toThrow(PropostaIaInvalidaError);
    // A versão cúbica levava 33 s com 6 mil espaços; a folga aqui é só para a máquina ocupada.
    expect(performance.now() - inicio).toBeLessThan(1_000);
  });

  it('um texto válido enorme também é conferido em tempo linear', () => {
    const inicio = performance.now();
    expect(ler(resposta(' \n'.repeat(450_000))).tipo).toBe('concluida');
    expect(performance.now() - inicio).toBeLessThan(1_000);
  });

  it.each([
    0x0000, 0x001b, 0x0085, 0x00ad, 0x061c, 0x200b, 0x200e, 0x200f, 0x2028, 0x2029, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2060,
    0x2066, 0x2067, 0x2068, 0x2069, 0x3164, 0xfeff, 0xe0041, 0xd800,
  ])('recusa o caractere invisível ou de direção 0x%s', (codigo) => {
    expect(() => ler(resposta(`antes${String.fromCodePoint(codigo)}depois`))).toThrow(PropostaIaInvalidaError);
  });

  it('aceita acento, quebra de linha, tabulação e emoji composto', () => {
    const texto = 'Evolução:\n\t8–12 repetições 🏋️\u200D♂️';
    expect(ler(resposta(texto))).toMatchObject({ resultado: { resumo: texto } });
  });
});
