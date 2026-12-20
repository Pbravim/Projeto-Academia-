import type { FichaAvaliada } from './contexto-aluno-ia';
import { PropostaIaInvalidaError } from './proposta-treino-ia';
import type { ExercicioDoCatalogoIa, FichaDoContextoIa, PropostaAlteracaoGerada, RelatorioAvaliacaoGerado } from './provedor-ia-treino';
import { relatorioValido } from './relatorio-avaliacao-ia';

const fichas: FichaDoContextoIa[] = [
  { nome: 'Treino A', exercicios: [
    { exercicioId: 'supino', nome: 'Supino reto', tipo: 'reps_load', recomendacao: { series: 3, repeticoes: 10, cargaKg: 40 } },
    { exercicioId: 'prancha', nome: 'Prancha', tipo: 'hold' },
  ] },
  { nome: 'Treino B', exercicios: [{ exercicioId: 'agachamento', nome: 'Agachamento', tipo: 'reps_load' }] },
];
const referencias: FichaAvaliada[] = [{ prescricaoId: 'ficha-a', versao: 3 }, { prescricaoId: 'ficha-b', versao: 1 }];
const catalogo: ExercicioDoCatalogoIa[] = [
  { id: 'supino', nome: 'Supino reto', tipo: 'reps_load', grupoMuscular: 'peito' },
  { id: 'prancha', nome: 'Prancha', tipo: 'hold', grupoMuscular: 'core' },
  { id: 'agachamento', nome: 'Agachamento', tipo: 'reps_load', grupoMuscular: 'pernas' },
  { id: 'remada', nome: 'Remada curvada', tipo: 'reps_load', grupoMuscular: 'costas' },
  { id: 'esteira', nome: 'Esteira', tipo: 'cardio', grupoMuscular: 'cardio' },
];
const ajuste: PropostaAlteracaoGerada = { ficha: 0, tipo: 'ajustar', exercicioId: 'supino', series: 4, cargaKg: 45, justificativa: ' Carga estagnada. ' };
const relatorio = (propostas: unknown[] = [], extra: Partial<Record<keyof RelatorioAvaliacaoGerado, unknown>> = {}) => ({
  pontosFortes: [' Boa frequência. '], problemas: [{ categoria: 'volume', descricao: ' Pouco volume de costas. ' }], propostas, ...extra,
}) as RelatorioAvaliacaoGerado;
const validar = (gerado: RelatorioAvaliacaoGerado, fichasDoContexto = fichas) => relatorioValido(gerado, fichasDoContexto, referencias, catalogo);
const invalido = (gerado: unknown) => expect(() => validar(gerado as RelatorioAvaliacaoGerado)).toThrow(PropostaIaInvalidaError);

describe('relatorioValido', () => {
  it('devolve as três partes com os textos aparados e as propostas numeradas a partir de 1, todas pendentes', () => {
    expect(validar(relatorio([ajuste, { ficha: 0, tipo: 'remover', exercicioId: 'prancha', justificativa: 'Sem tempo na sessão.' }]))).toEqual({
      pontosFortes: ['Boa frequência.'],
      problemas: [{ categoria: 'volume', descricao: 'Pouco volume de costas.' }],
      propostas: [
        {
          numero: 1, prescricaoId: 'ficha-a', nomeFicha: 'Treino A', tipo: 'ajustar', estado: 'pendente', justificativa: 'Carga estagnada.',
          exercicio: { id: 'supino', nome: 'Supino reto', tipo: 'reps_load' }, recomendacao: { series: 4, cargaKg: 45 },
        },
        {
          numero: 2, prescricaoId: 'ficha-a', nomeFicha: 'Treino A', tipo: 'remover', estado: 'pendente', justificativa: 'Sem tempo na sessão.',
          exercicio: { id: 'prancha', nome: 'Prancha', tipo: 'hold' },
        },
      ],
    });
  });

  it('substituição e adição trazem o exercício do catálogo, com a recomendação validada pelo tipo dele', () => {
    const { propostas } = validar(relatorio([
      { ficha: 0, tipo: 'substituir', exercicioId: 'supino', novoExercicioId: 'remada', series: 4, repeticoes: 8, justificativa: 'Equilíbrio.' },
      { ficha: 0, tipo: 'adicionar', novoExercicioId: 'esteira', duracaoSegundos: 600, justificativa: 'Condicionamento.' },
      { ficha: 1, tipo: 'adicionar', novoExercicioId: 'remada', justificativa: 'Sem recomendação.' },
    ]));
    expect(propostas).toEqual([
      expect.objectContaining({
        tipo: 'substituir', exercicio: { id: 'supino', nome: 'Supino reto', tipo: 'reps_load' },
        novoExercicio: { id: 'remada', nome: 'Remada curvada', tipo: 'reps_load' }, recomendacao: { series: 4, repeticoes: 8 },
      }),
      expect.objectContaining({ tipo: 'adicionar', novoExercicio: { id: 'esteira', nome: 'Esteira', tipo: 'cardio' }, recomendacao: { duracaoSegundos: 600 } }),
      expect.objectContaining({ numero: 3, prescricaoId: 'ficha-b', tipo: 'adicionar', novoExercicio: { id: 'remada', nome: 'Remada curvada', tipo: 'reps_load' } }),
    ]);
    expect(propostas[1]).not.toHaveProperty('exercicio');
    expect(propostas[2]).not.toHaveProperty('recomendacao');
  });

  it('aceita relatório só com pontos fortes, só com problemas e sem propostas', () => {
    expect(validar(relatorio([], { problemas: [] }))).toEqual({ pontosFortes: ['Boa frequência.'], problemas: [], propostas: [] });
    expect(validar(relatorio([], { pontosFortes: [] })).pontosFortes).toEqual([]);
  });

  it.each(['volume', 'progressao', 'aderencia', 'outro'])('aceita a categoria de problema %s', (categoria) => {
    expect(validar(relatorio([], { problemas: [{ categoria, descricao: 'x' }] })).problemas).toEqual([{ categoria, descricao: 'x' }]);
  });

  it('aceita os limites exatos: 10 pontos fortes, 20 problemas, 20 propostas e textos de 500 caracteres', () => {
    const muitas: FichaDoContextoIa[] = [{ nome: 'Grande', exercicios: Array.from({ length: 30 }, (_, i) => ({ exercicioId: `e${i}`, nome: `E${i}`, tipo: 'reps_only' as const })) }];
    const gerado = relatorio(
      Array.from({ length: 20 }, (_, i) => ({ ficha: 0, tipo: 'ajustar', exercicioId: `e${i}`, series: 2, justificativa: 'j'.repeat(500) })),
      { pontosFortes: Array.from({ length: 10 }, () => 'p'.repeat(500)), problemas: Array.from({ length: 20 }, () => ({ categoria: 'outro', descricao: 'd'.repeat(500) })) },
    );
    expect(validar(gerado, muitas).propostas).toHaveLength(20);
  });

  it.each([
    ['relatório ausente', undefined],
    ['pontos fortes que não são lista', relatorio([], { pontosFortes: 'bom' })],
    ['mais de 10 pontos fortes', relatorio([], { pontosFortes: Array.from({ length: 11 }, () => 'x') })],
    ['ponto forte vazio', relatorio([], { pontosFortes: ['  '] })],
    ['ponto forte acima de 500 caracteres', relatorio([], { pontosFortes: ['x'.repeat(501)] })],
    ['mais de 20 problemas', relatorio([], { problemas: Array.from({ length: 21 }, () => ({ categoria: 'outro', descricao: 'x' })) })],
    ['categoria de problema desconhecida', relatorio([], { problemas: [{ categoria: 'estetica', descricao: 'x' }] })],
    ['problema sem descrição', relatorio([], { problemas: [{ categoria: 'volume' }] })],
    ['problema nulo', relatorio([], { problemas: [null] })],
    ['relatório sem ponto forte nem problema', relatorio([], { pontosFortes: [], problemas: [] })],
    ['propostas que não são lista', relatorio([], { propostas: undefined })],
    ['mais de 20 propostas', relatorio(Array.from({ length: 21 }, () => ajuste))],
    ['proposta nula', relatorio([null])],
    ['ficha fora das avaliadas', relatorio([{ ...ajuste, ficha: 2 }])],
    ['ficha negativa', relatorio([{ ...ajuste, ficha: -1 }])],
    ['ficha fracionária', relatorio([{ ...ajuste, ficha: 0.5 }])],
    ['tipo de alteração desconhecido', relatorio([{ ...ajuste, tipo: 'reordenar' }])],
    ['justificativa ausente', relatorio([{ ...ajuste, justificativa: undefined }])],
    ['justificativa acima de 500 caracteres', relatorio([{ ...ajuste, justificativa: 'x'.repeat(501) }])],
    ['ajuste de exercício que não está na ficha', relatorio([{ ...ajuste, exercicioId: 'agachamento' }])],
    ['ajuste sem recomendação', relatorio([{ ficha: 0, tipo: 'ajustar', exercicioId: 'supino', justificativa: 'x' }])],
    ['ajuste com valor fora dos limites', relatorio([{ ...ajuste, series: 0 }])],
    ['ajuste igual à recomendação atual, que publicaria uma versão sem mudança', relatorio([{ ficha: 0, tipo: 'ajustar', exercicioId: 'supino', series: 3, repeticoes: 10, cargaKg: 40, justificativa: 'x' }])],
    ['ajuste com campo incompatível com o tipo', relatorio([{ ficha: 0, tipo: 'ajustar', exercicioId: 'prancha', repeticoes: 10, justificativa: 'x' }])],
    ['remoção de exercício que não está na ficha', relatorio([{ ficha: 0, tipo: 'remover', exercicioId: 'remada', justificativa: 'x' }])],
    ['substituição de exercício que não está na ficha', relatorio([{ ficha: 0, tipo: 'substituir', exercicioId: 'remada', novoExercicioId: 'esteira', justificativa: 'x' }])],
    ['substituição por exercício fora do catálogo', relatorio([{ ficha: 0, tipo: 'substituir', exercicioId: 'supino', novoExercicioId: 'inventado', justificativa: 'x' }])],
    ['substituição por exercício que já está na ficha', relatorio([{ ficha: 0, tipo: 'substituir', exercicioId: 'supino', novoExercicioId: 'prancha', justificativa: 'x' }])],
    ['adição sem exercício', relatorio([{ ficha: 0, tipo: 'adicionar', justificativa: 'x' }])],
    ['adição de exercício que já está na ficha', relatorio([{ ficha: 0, tipo: 'adicionar', novoExercicioId: 'supino', justificativa: 'x' }])],
    ['adição com recomendação incompatível com o exercício novo', relatorio([{ ficha: 0, tipo: 'adicionar', novoExercicioId: 'esteira', cargaKg: 10, justificativa: 'x' }])],
    ['duas propostas no mesmo exercício da ficha', relatorio([ajuste, { ficha: 0, tipo: 'remover', exercicioId: 'supino', justificativa: 'x' }])],
    ['o mesmo exercício adicionado duas vezes à ficha', relatorio([
      { ficha: 0, tipo: 'adicionar', novoExercicioId: 'remada', justificativa: 'x' }, { ficha: 0, tipo: 'substituir', exercicioId: 'supino', novoExercicioId: 'remada', justificativa: 'x' },
    ])],
    ['remoções que esvaziariam a ficha', relatorio([{ ficha: 1, tipo: 'remover', exercicioId: 'agachamento', justificativa: 'x' }, { ficha: 1, tipo: 'adicionar', novoExercicioId: 'remada', justificativa: 'x' }])],
  ])('recusa %s', (_, gerado) => invalido(gerado));

  it.each([
    ['muda um valor', { series: 3, repeticoes: 10, cargaKg: 42.5 }],
    ['tira um campo da recomendação atual', { series: 3, repeticoes: 10 }],
    ['acrescenta um campo', { series: 3, repeticoes: 10, cargaKg: 40, descansoSegundos: 60 }],
  ])('ajuste que %s tem efeito e é aceito', (_, valores) => {
    const [proposta] = validar(relatorio([{ ficha: 0, tipo: 'ajustar', exercicioId: 'supino', justificativa: 'x', ...valores }])).propostas;
    expect(proposta.recomendacao).toEqual(valores);
  });

  it('o primeiro ajuste de um exercício sem recomendação tem efeito', () => {
    expect(validar(relatorio([{ ficha: 0, tipo: 'ajustar', exercicioId: 'prancha', series: 3, duracaoSegundos: 30, justificativa: 'x' }])).propostas).toHaveLength(1);
  });

  it('o mesmo exercício pode ser tocado em fichas diferentes', () => {
    const duas: FichaDoContextoIa[] = [fichas[0], { nome: 'Treino C', exercicios: [fichas[0].exercicios[0], fichas[0].exercicios[1]] }];
    expect(validar(relatorio([ajuste, { ...ajuste, ficha: 1 }]), duas).propostas.map(({ prescricaoId }) => prescricaoId)).toEqual(['ficha-a', 'ficha-b']);
  });

  it('remover é aceito enquanto sobra exercício na ficha, mesmo que só as remoções sejam aprovadas', () => {
    expect(validar(relatorio([{ ficha: 0, tipo: 'remover', exercicioId: 'supino', justificativa: 'x' }])).propostas).toHaveLength(1);
    invalido(relatorio([
      { ficha: 0, tipo: 'remover', exercicioId: 'supino', justificativa: 'x' }, { ficha: 0, tipo: 'remover', exercicioId: 'prancha', justificativa: 'x' },
    ]));
  });

  it('adições que passariam de 50 exercícios na ficha são recusadas', () => {
    const cheia: FichaDoContextoIa[] = [{ nome: 'Cheia', exercicios: Array.from({ length: 50 }, (_, i) => ({ exercicioId: `e${i}`, nome: `E${i}`, tipo: 'reps_only' as const })) }];
    expect(() => validar(relatorio([{ ficha: 0, tipo: 'adicionar', novoExercicioId: 'remada', justificativa: 'x' }]), cheia)).toThrow(PropostaIaInvalidaError);
    expect(validar(relatorio([{ ficha: 0, tipo: 'substituir', exercicioId: 'e0', novoExercicioId: 'remada', justificativa: 'x' }]), cheia).propostas).toHaveLength(1);
  });
});
