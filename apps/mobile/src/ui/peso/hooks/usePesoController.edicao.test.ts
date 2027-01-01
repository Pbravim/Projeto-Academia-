import { act } from 'react-test-renderer';
import { describe, expect, it, vi } from 'vitest';

import { DeleteRegistroPesoUseCase } from '../../../application/peso/use-cases/DeleteRegistroPesoUseCase';
import { ListRegistrosPesoUseCase } from '../../../application/peso/use-cases/ListRegistrosPesoUseCase';
import { RegistrarPesoUseCase } from '../../../application/peso/use-cases/RegistrarPesoUseCase';
import { UpdateRegistroPesoUseCase } from '../../../application/peso/use-cases/UpdateRegistroPesoUseCase';
import { RegistroPeso } from '../../../domain/peso/entities/RegistroPeso';
import { InMemoryRegistroPesoRepository } from '../../../infrastructure/peso/InMemoryRegistroPesoRepository';
import { renderHook } from '../../../test/renderHook';

import { usePesoController } from './usePesoController';

vi.mock('expo-sqlite', () => ({}));
vi.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'pt-BR' }] }));

const ontem = new Date(Date.now() - 24 * 60 * 60 * 1000);
const anteontem = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);

/** Use cases REAIS sobre o repositório em memória: o contrato controller ↔ use case é exercitado de verdade. */
async function cenario({ comEdicao = true }: { comEdicao?: boolean } = {}) {
  const repository = new InMemoryRegistroPesoRepository();
  await repository.save(RegistroPeso.create({ id: 'a', pesoKg: 80, dataRegistro: anteontem, observacao: 'em jejum' }));
  await repository.save(RegistroPeso.create({ id: 'b', pesoKg: 81.5, dataRegistro: ontem }));
  let seq = 0;
  const logger = { info: vi.fn(), error: vi.fn() };
  const hook = await renderHook(() => usePesoController({
    registrarPeso: new RegistrarPesoUseCase({ registroPesoRepository: repository, idGenerator: () => `novo_${++seq}`, now: () => new Date() }),
    listRegistrosPeso: new ListRegistrosPesoUseCase(repository),
    deleteRegistroPeso: new DeleteRegistroPesoUseCase(repository),
    updateRegistroPeso: comEdicao
      ? new UpdateRegistroPesoUseCase({ registroPesoRepository: repository, now: () => new Date() })
      : undefined,
    logger,
  }));
  return { hook, repository, logger };
}

describe('usePesoController — edição e período', () => {
  it('abrir a edição preenche o formulário com o registro', async () => {
    const { hook } = await cenario();
    await act(async () => { hook.result.current.onStartEdit?.('a'); });

    expect(hook.result.current.editingId).toBe('a');
    expect(hook.result.current.pesoKgInput).toBe('80');
    expect(hook.result.current.observacaoInput).toBe('em jejum');
    expect(hook.result.current.selectedDate.toISOString()).toBe(anteontem.toISOString());
  });

  it('salvar a edição atualiza o mesmo registro, sem criar outro, e limpa o formulário', async () => {
    const { hook, repository } = await cenario();
    await act(async () => { hook.result.current.onStartEdit?.('a'); });
    await act(async () => { hook.result.current.onChangePesoKg('79,4'); });
    await act(async () => { hook.result.current.onChangeObservacao(''); });
    await act(async () => { await hook.result.current.onSubmit(); });

    const registros = (await repository.list()).map((r) => r.toPrimitives());
    expect(registros).toHaveLength(2);
    expect(registros.find((r) => r.id === 'a')).toMatchObject({ pesoKg: 79.4, observacao: null, dataRegistro: anteontem.toISOString() });
    expect(hook.result.current.editingId).toBeNull();
    expect(hook.result.current.pesoKgInput).toBe('');
    expect(hook.result.current.feedbackMessage).toBe('Registro atualizado.');
    expect(hook.result.current.viewModel.cards.map((card) => card.peso)).toEqual(['81,5 kg', '79,4 kg']);
  });

  it('edição com peso inválido mantém o registro e o formulário aberto', async () => {
    const { hook, repository } = await cenario();
    await act(async () => { hook.result.current.onStartEdit?.('a'); });
    await act(async () => { hook.result.current.onChangePesoKg('0'); });
    await act(async () => { await hook.result.current.onSubmit(); });

    expect((await repository.findById('a'))?.toPrimitives().pesoKg).toBe(80);
    expect(hook.result.current.editingId).toBe('a');
    expect(hook.result.current.errorMessage).toBe('Peso deve ser um valor positivo.');
  });

  it('edição com data futura é recusada com mensagem própria', async () => {
    const { hook, repository } = await cenario();
    await act(async () => { hook.result.current.onStartEdit?.('a'); });
    await act(async () => { hook.result.current.onChangeDate(new Date(Date.now() + 60 * 60 * 1000)); });
    await act(async () => { await hook.result.current.onSubmit(); });

    expect((await repository.findById('a'))?.toPrimitives().dataRegistro).toBe(anteontem.toISOString());
    expect(hook.result.current.errorMessage).toBe('A data não pode ser no futuro.');
  });

  it('cancelar volta ao formulário de registro novo, que cria outro registro', async () => {
    const { hook, repository } = await cenario();
    await act(async () => { hook.result.current.onStartEdit?.('a'); });
    await act(async () => { hook.result.current.onCancelEdit?.(); });
    expect(hook.result.current.editingId).toBeNull();
    expect(hook.result.current.pesoKgInput).toBe('');

    await act(async () => { hook.result.current.onChangePesoKg('82'); });
    await act(async () => { await hook.result.current.onSubmit(); });
    expect(await repository.list()).toHaveLength(3);
    expect(hook.result.current.feedbackMessage).toBe('Peso registrado com sucesso.');
  });

  it('excluir o registro em edição fecha a edição; id desconhecido não abre nada', async () => {
    const { hook } = await cenario();
    await act(async () => { hook.result.current.onStartEdit?.('nao-existe'); });
    expect(hook.result.current.editingId).toBeNull();

    await act(async () => { hook.result.current.onStartEdit?.('a'); });
    await act(async () => { await hook.result.current.onDelete('a'); });
    expect(hook.result.current.editingId).toBeNull();
    expect(hook.result.current.viewModel.cards).toHaveLength(1);
  });

  it('sem o caso de uso de edição, a tela não recebe a ação de editar', async () => {
    const { hook } = await cenario({ comEdicao: false });
    expect(hook.result.current.onStartEdit).toBeUndefined();
  });

  it('o período começa em 30 dias e trocar recalcula a evolução', async () => {
    const { hook } = await cenario();
    const selecionado = () => hook.result.current.evolucao?.periodos.find((p) => p.selecionado)?.valor;
    expect(selecionado()).toBe(30);
    expect(hook.result.current.evolucao?.chartPoints).toHaveLength(2);

    await act(async () => { hook.result.current.onChangePeriodo?.('tudo'); });
    expect(selecionado()).toBe('tudo');
  });

  it('registro que sumiu durante a edição: sai da edição, avisa e recarrega a lista', async () => {
    const { hook, repository } = await cenario();
    await act(async () => { hook.result.current.onStartEdit?.('a'); });
    await repository.delete('a'); // apagado por fora (sync)
    await act(async () => { await hook.result.current.onSubmit(); });

    expect(hook.result.current.editingId).toBeNull();
    expect(hook.result.current.errorMessage).toBe('Não foi possível salvar o registro.');
    expect(hook.result.current.viewModel.cards).toHaveLength(1);
    expect(await repository.list()).toHaveLength(1); // não recriou o registro apagado
  });
});
