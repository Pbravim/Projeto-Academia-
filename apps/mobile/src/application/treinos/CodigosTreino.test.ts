import { describe, expect, it, vi } from 'vitest';

import { Exercise } from '../../domain/exercises/entities/Exercise';
import { Treino } from '../../domain/treinos/entities/Treino';
import { TreinoExercicio } from '../../domain/treinos/entities/TreinoExercicio';
import { InMemoryExerciseRepository } from '../../infrastructure/exercises/InMemoryExerciseRepository';
import { CodigosTreinoApiError } from '../../infrastructure/treinos/CodigosTreinoApi';
import { InMemoryTreinoExercicioRepository } from '../../infrastructure/treinos/InMemoryTreinoExercicioRepository';
import { InMemoryTreinoRepository } from '../../infrastructure/treinos/InMemoryTreinoRepository';
import { NotAuthenticatedError } from '../auth/AuthSession';
import { DadosDeOutraContaError } from '../auth/dadosDaConta';

import { ExportarTreinoUseCase } from './use-cases/ExportarTreinoUseCase';
import { ImportarTreinoUseCase } from './use-cases/ImportarTreinoUseCase';
import { CodigosTreino } from './CodigosTreino';

const CRIADO = { codigo: 'ABCDEF23', nome: 'Peito', criadoEm: '2026-12-31T00:00:00Z', expiraEm: '2027-01-30T00:00:00Z' };

async function montar({ comExercicio = true } = {}) {
  const treinoRepository = new InMemoryTreinoRepository();
  const treinoExercicioRepository = new InMemoryTreinoExercicioRepository();
  const exerciseRepository = new InMemoryExerciseRepository();
  await treinoRepository.save(Treino.create({ id: 't1', name: 'Peito', createdAt: new Date('2026-01-01') }));
  await exerciseRepository.save(Exercise.create({ id: 'ex1', name: 'Supino reto', groupMuscles: ['Peito'], createdAt: new Date('2026-01-01') }));
  if (comExercicio) {
    await treinoExercicioRepository.save(TreinoExercicio.create({
      id: 'te1', treinoId: 't1', exercicioId: 'ex1', ordem: 1, seriesRecomendadas: 4, execucoesRecomendadas: 8,
      cargaPadrao: 60, tempoDescansoSegundos: 90, metodo: 'normal', grupoId: null,
      duracaoRecomendadaSegundos: null, distanciaRecomendadaMetros: null, intensidadeRecomendada: null,
    }));
  }
  const exportarTreino = new ExportarTreinoUseCase({ treinoRepository, treinoExercicioRepository, exerciseRepository });
  const conta = { id: 'conta-1' as string | null };
  const client = {
    gerar: vi.fn().mockResolvedValue(CRIADO),
    listar: vi.fn().mockResolvedValue([CRIADO]),
    abrir: vi.fn(),
    cancelar: vi.fn().mockResolvedValue(undefined),
  };
  const garantirConta = vi.fn().mockResolvedValue('conta-1');
  const api = vi.fn(() => client);
  const codigos = new CodigosTreino({ exportarTreino, contaAtual: () => conta.id, garantirConta, api });
  return { codigos, client, conta, garantirConta, api, exportarTreino, exerciseRepository };
}

const motivo = (nome: string) => expect.objectContaining({ motivo: nome });

describe('CodigosTreino', () => {
  it('envia exatamente o documento do arquivo de exportação, sem cargas', async () => {
    const { codigos, client, api, exportarTreino, garantirConta } = await montar();

    await expect(codigos.gerar('t1')).resolves.toEqual(CRIADO);

    const [documento] = client.gerar.mock.calls[0]!;
    expect(documento).toBe((await exportarTreino.execute('t1')).conteudo);
    expect(documento).not.toContain('carga');
    expect(garantirConta).toHaveBeenCalled();
    expect(api).toHaveBeenCalledWith('conta-1');
  });

  it('o que se busca passa pela importação atual e casa com o catálogo', async () => {
    const { codigos, client, exportarTreino, exerciseRepository } = await montar();
    client.abrir.mockResolvedValue(JSON.parse((await exportarTreino.execute('t1')).conteudo));

    const proposta = await new ImportarTreinoUseCase({ exerciseRepository }).execute(await codigos.buscar('abcd-ef23'));

    expect(client.abrir).toHaveBeenCalledWith('ABCDEF23');
    expect(proposta.nome).toBe('Peito');
    expect(proposta.itens[0]!.status).toBe('casado');
  });

  it('recusa o formato sem chamar o servidor', async () => {
    const { codigos, client } = await montar();
    await expect(codigos.buscar('ABC')).rejects.toEqual(motivo('formato'));
    expect(client.abrir).not.toHaveBeenCalled();
  });

  it('sem conta não fala com o servidor', async () => {
    const { codigos, conta, api } = await montar();
    conta.id = null;
    await expect(codigos.listar()).rejects.toEqual(motivo('sem_conta'));
    expect(api).not.toHaveBeenCalled();
  });

  it('não envia se os dados em uso não são garantidos como da conta', async () => {
    const { codigos, garantirConta, client } = await montar();
    garantirConta.mockRejectedValue(new DadosDeOutraContaError());
    await expect(codigos.gerar('t1')).rejects.toEqual(motivo('falha'));
    expect(client.gerar).not.toHaveBeenCalled();
  });

  it('descarta a resposta se a conta mudou no meio', async () => {
    const { codigos, client, conta } = await montar();
    client.listar.mockImplementation(async () => { conta.id = 'conta-2'; return [CRIADO]; });
    await expect(codigos.listar()).rejects.toEqual(motivo('sem_conta'));
  });

  it('treino sem exercícios não é enviado', async () => {
    const { codigos, client } = await montar({ comExercicio: false });
    await expect(codigos.gerar('t1')).rejects.toEqual(motivo('treino_invalido'));
    expect(client.gerar).not.toHaveBeenCalled();
  });

  it.each([
    [new CodigosTreinoApiError(409), 'limite'],
    [new CodigosTreinoApiError(400), 'treino_invalido'],
    [new CodigosTreinoApiError(429), 'muitas_tentativas'],
    [new CodigosTreinoApiError(408), 'sem_internet'],
    [new CodigosTreinoApiError(503), 'falha'],
    [new TypeError('Network request failed'), 'sem_internet'],
    [new NotAuthenticatedError(), 'sem_conta'],
    [new Error('outro'), 'falha'],
  ])('gerar: %s vira %s', async (erro, esperado) => {
    const { codigos, client } = await montar();
    client.gerar.mockRejectedValue(erro);
    await expect(codigos.gerar('t1')).rejects.toEqual(motivo(esperado));
  });

  it('404 ao abrir ou cancelar é código não encontrado; ao listar é falha', async () => {
    const { codigos, client } = await montar();
    const naoExiste = new CodigosTreinoApiError(404);
    client.abrir.mockRejectedValue(naoExiste);
    client.cancelar.mockRejectedValue(naoExiste);
    client.listar.mockRejectedValue(naoExiste);
    await expect(codigos.buscar('ABCDEF23')).rejects.toEqual(motivo('nao_encontrado'));
    await expect(codigos.cancelar('ABCDEF23')).rejects.toEqual(motivo('nao_encontrado'));
    await expect(codigos.listar()).rejects.toEqual(motivo('falha'));
  });
});

describe('CodigosTreino — geração sem resposta', () => {
  const novo = { ...CRIADO, codigo: 'NNNNNNNN' };

  it('não cria um segundo código na tentativa seguinte', async () => {
    const { codigos, client } = await montar();
    client.listar.mockReset().mockResolvedValueOnce([]).mockRejectedValueOnce(new TypeError('offline')).mockResolvedValue([novo]);
    client.gerar.mockRejectedValue(new CodigosTreinoApiError(408));

    await expect(codigos.gerar('t1')).rejects.toEqual(motivo('sem_internet'));
    await expect(codigos.gerar('t1')).resolves.toEqual(novo);

    expect(client.gerar).toHaveBeenCalledTimes(1);
  });

  it('se nada foi criado, a tentativa seguinte gera', async () => {
    const { codigos, client } = await montar();
    client.listar.mockResolvedValue([]);
    client.gerar.mockRejectedValueOnce(new TypeError('offline')).mockResolvedValue(novo);

    await expect(codigos.gerar('t1')).rejects.toEqual(motivo('sem_internet'));
    await expect(codigos.gerar('t1')).resolves.toEqual(novo);

    expect(client.gerar).toHaveBeenCalledTimes(2);
  });

  it('um valor acima do teto não é enviado e diz qual exercício', async () => {
    const { codigos, client, exportarTreino } = await montar();
    const { conteudo } = await exportarTreino.execute('t1');
    const documento = JSON.parse(conteudo);
    documento.exercicios[0].repsAlvo = 1000;
    vi.spyOn(exportarTreino, 'execute').mockResolvedValue({ nomeArquivo: 'a.json', conteudo: JSON.stringify(documento) });

    await expect(codigos.gerar('t1')).rejects.toMatchObject({
      motivo: 'treino_invalido',
      problema: { campo: 'repsAlvo', posicao: 1, exercicio: 'Supino reto', min: 1, max: 999 },
    });
    expect(client.listar).not.toHaveBeenCalled();
  });
});
