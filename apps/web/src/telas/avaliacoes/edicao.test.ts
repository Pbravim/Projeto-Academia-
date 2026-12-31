import type { Avaliacao } from '@academia/contracts';
import { describe, expect, it, vi } from 'vitest';

import type { ApiDeAvaliacoes } from '../../api/avaliacoes';
import { ErroDaApi } from '../../api/cliente';

import { EdicaoDeAvaliacao, type OpcoesDaEdicao } from './edicao';
import { EdicoesGuardadas } from './guardadas';
import { FotoRecusada } from './imagem';

const rascunho: Avaliacao = { id: 'a', vinculoId: 'v', data: '2026-11-01', publicadaEm: null, revisao: 1, objetivos: 'Força', fotos: [] };
const publicada: Avaliacao = { ...rascunho, publicadaEm: '2026-11-02T10:00:00Z' };
const sem = (status: number, texto = 'recusa') => new ErroDaApi(status, texto);
const v3: Avaliacao = { ...rascunho, versaoDoRascunho: 3 };
const foto = () => new Blob(['x'], { type: 'image/jpeg' });

function cenario(opcoes: Partial<OpcoesDaEdicao> = {}, noServidor: Avaliacao[] = [rascunho]) {
  const api = {
    listar: vi.fn(async () => noServidor),
    salvar: vi.fn(async (_v: string, id: string, dados) => ({ ...rascunho, ...dados, id })),
    publicar: vi.fn(async () => ({ ...publicada, objetivos: 'Novo' })),
    corrigir: vi.fn(async () => ({ ...publicada, revisao: 2 })),
    anexarFoto: vi.fn(async () => ({ id: 'f1' })),
  };
  const aoEnviar = vi.fn();
  const aoMudarPendencia = vi.fn();
  let n = 0;
  const edicao = new EdicaoDeAvaliacao({
    api: api as unknown as ApiDeAvaliacoes, vinculoId: 'v', modo: 'rascunho', avaliacao: rascunho, aoEnviar, aoMudarPendencia,
    novoId: () => `id-${++n}`, preparar: async (arquivo) => arquivo, ...opcoes,
  });
  const digitar = (objetivos = 'Novo') => edicao.alterar((campos) => ({ ...campos, objetivos }));
  return { api, edicao, digitar, aoEnviar, aoMudarPendencia };
}

describe('salvar rascunho', () => {
  it('avaliação nova: salva com o id gerado e mostra quando', async () => {
    const { api, edicao, digitar, aoEnviar, aoMudarPendencia } = cenario({ avaliacao: undefined }, []);
    digitar();
    expect(aoMudarPendencia).toHaveBeenLastCalledWith(true);
    await Promise.all([edicao.salvar(), edicao.salvar()]);
    expect(api.salvar).toHaveBeenCalledTimes(1);
    expect(api.salvar.mock.calls[0][1]).toBe('id-1');
    expect(edicao.estado).toMatchObject({ alterado: false, fase: 'editando' });
    expect(edicao.estado.salvoEm).toBeInstanceOf(Date);
    expect(aoEnviar.mock.calls).toEqual([[true], [false]]);
    expect(aoMudarPendencia).toHaveBeenLastCalledWith(false);
  });

  it('campo inválido não chama a API e liga os erros', async () => {
    const { api, edicao } = cenario();
    edicao.alterar((campos) => ({ ...campos, pesoKg: 'x' }));
    await edicao.salvar();
    edicao.pedir();
    expect(api.listar).not.toHaveBeenCalled();
    expect(edicao.estado).toMatchObject({ validar: true, fase: 'editando' });
  });

  it('rascunho mudado em outro aparelho não é gravado por cima: carrega e deixa recuperar', async () => {
    const { api, edicao, digitar } = cenario({}, [{ ...rascunho, objetivos: 'Do telefone' }]);
    api.salvar.mockRejectedValueOnce(sem(409, 'O rascunho mudou em outro aparelho.'));
    digitar('Do computador');
    await edicao.salvar();
    expect(api.salvar).toHaveBeenCalledTimes(1);
    expect(edicao.estado.campos.objetivos).toBe('Do telefone');
    expect(edicao.estado.erro).toContain('mudou em outro aparelho');
    edicao.recuperar();
    expect(edicao.estado).toMatchObject({ alterado: true, campos: { objetivos: 'Do computador' } });
    await edicao.salvar();
    expect(api.salvar).toHaveBeenCalledTimes(2);
  });

  it('publicada em outro aparelho: encerra sem gravar', async () => {
    const { api, edicao } = cenario({}, [publicada]);
    api.salvar.mockRejectedValue(sem(409));
    await edicao.salvar();
    expect(edicao.estado.fase).toBe('concluida');
  });

  it('resposta perdida: manda conferir e, ao repetir, não acusa conflito consigo mesmo', async () => {
    const lista: Avaliacao[] = [];
    const { api, edicao, digitar } = cenario({ avaliacao: undefined }, lista);
    api.salvar.mockImplementationOnce(async (_v, id, dados) => { lista.push({ ...rascunho, ...dados, id }); throw sem(0); });
    digitar();
    await edicao.salvar();
    expect(edicao.estado.erro).toContain('pode ter sido salvo');
    await edicao.salvar();
    expect(edicao.estado.erro).toBeNull();
    expect(api.salvar).toHaveBeenCalledTimes(2);
  });

  it('mostra a recusa do servidor', async () => {
    const { api, edicao } = cenario();
    api.salvar.mockRejectedValue(sem(403, 'Vínculo em modo de consulta.'));
    await edicao.salvar();
    expect(edicao.estado.erro).toBe('Vínculo em modo de consulta.');
  });
});

describe('publicar', () => {
  it('só com confirmação; salva antes e publica uma vez', async () => {
    const { api, edicao, digitar } = cenario();
    digitar();
    await edicao.confirmar();
    edicao.pedir();
    expect(edicao.estado.fase).toBe('confirmando');
    edicao.cancelar();
    expect(api.publicar).not.toHaveBeenCalled();
    edicao.pedir();
    await Promise.all([edicao.confirmar(), edicao.confirmar()]);
    expect(api.salvar).toHaveBeenCalledTimes(1);
    expect(api.publicar).toHaveBeenCalledTimes(1);
    expect(edicao.estado).toMatchObject({ fase: 'concluida', aviso: 'Avaliação publicada.' });
  });

  it('avisa quando o que saiu publicado não é o que foi salvo', async () => {
    const { edicao, digitar } = cenario();
    digitar('Outro texto');
    edicao.pedir();
    await edicao.confirmar();
    expect(edicao.estado.aviso).toContain('alterada em outro aparelho');
  });

  it('sem resposta: manda conferir; se já aparece publicada, encerra', async () => {
    const lista = [rascunho];
    const { api, edicao } = cenario({}, lista);
    api.publicar.mockRejectedValue(sem(504));
    edicao.pedir();
    await edicao.confirmar();
    expect(edicao.estado).toMatchObject({ fase: 'editando' });
    expect(edicao.estado.erro).toContain('já aparece publicada');
    api.publicar.mockImplementation(async () => { lista[0] = publicada; throw sem(0); });
    edicao.pedir();
    await edicao.confirmar();
    expect(edicao.estado.fase).toBe('concluida');
  });
});

describe('corrigir', () => {
  const corrigindo = (lista: Avaliacao[] = [publicada]) => cenario({ modo: 'correcao', avaliacao: publicada }, lista);

  it('não salva rascunho nem manda a data; repete com a mesma tentativa até o conteúdo mudar', async () => {
    const { api, edicao, digitar } = corrigindo();
    api.corrigir.mockRejectedValue(sem(0));
    await edicao.salvar();
    const enviar = async () => { edicao.pedir(); await edicao.confirmar(); };
    digitar('um');
    await enviar();
    await enviar();
    digitar('dois');
    await enviar();
    const corpos = api.corrigir.mock.calls.map((chamada) => (chamada as unknown[])[2] as { tentativaId: string });
    expect(corpos[0]).toEqual({ objetivos: 'um', revisaoBase: 1, tentativaId: corpos[1].tentativaId });
    expect(corpos[2].tentativaId).not.toBe(corpos[1].tentativaId);
    expect(api.salvar).not.toHaveBeenCalled();
    expect(edicao.estado.erro).toContain('versões anteriores');
  });

  it('no 409 recarrega a versão atual e usa a nova revisão', async () => {
    const atual = { ...publicada, revisao: 3, objetivos: 'De outro' };
    const { api, edicao, digitar } = corrigindo([atual]);
    api.corrigir.mockRejectedValueOnce(sem(409));
    digitar('meu');
    edicao.pedir();
    await edicao.confirmar();
    expect(edicao.estado.campos.objetivos).toBe('De outro');
    expect(edicao.estado.descartado?.objetivos).toBe('meu');
    edicao.pedir();
    await edicao.confirmar();
    expect((api.corrigir.mock.calls[1] as unknown[])[2]).toMatchObject({ revisaoBase: 3 });
    expect(edicao.estado.fase).toBe('concluida');
  });

  it('no 409 sem conseguir recarregar, mantém o que foi digitado', async () => {
    const { api, edicao, digitar } = corrigindo([]);
    api.corrigir.mockRejectedValue(sem(409));
    digitar('meu');
    edicao.pedir();
    await edicao.confirmar();
    expect(edicao.estado.campos.objetivos).toBe('meu');
    expect(edicao.estado.erro).toContain('não foi possível recarregar');
  });
});

describe('fotos', () => {
  const arquivo = () => Object.assign(new Blob(['x'], { type: 'image/jpeg' }), { name: 'frente.jpg' });

  it('só em rascunho já salvo', async () => {
    const { api, edicao } = cenario({ avaliacao: undefined }, []);
    await edicao.anexar([arquivo()]);
    expect(api.anexarFoto).not.toHaveBeenCalled();
  });

  it('envia com a pose e a mesma foto de novo só troca a pose', async () => {
    const { api, edicao, aoEnviar } = cenario();
    await edicao.anexar([arquivo()], 'frente');
    await edicao.anexar([arquivo()], 'costas');
    expect(api.anexarFoto).toHaveBeenCalledWith('v', 'a', expect.any(Blob), 'costas');
    expect(edicao.estado.registro?.fotos).toEqual([{ id: 'f1', tipo: 'image/jpeg', tamanho: 1, pose: 'costas' }]);
    expect(edicao.estado.envios).toEqual([]);
    expect(aoEnviar).toHaveBeenLastCalledWith(false);
  });

  it('a falha não perde o formulário e a foto pode ser repetida ou descartada', async () => {
    const { api, edicao, digitar } = cenario();
    digitar('digitado');
    api.anexarFoto.mockRejectedValueOnce(sem(503));
    await edicao.anexar([arquivo()]);
    const [falha] = edicao.estado.envios;
    expect(falha).toMatchObject({ estado: 'falhou', nome: 'frente.jpg' });
    expect(edicao.estado.campos.objetivos).toBe('digitado');
    expect(edicao.pendente).toBe(true);
    await edicao.repetir(falha.chave);
    expect(edicao.estado.envios).toEqual([]);
    api.anexarFoto.mockRejectedValueOnce(sem(400, 'Envie uma imagem JPEG ou PNG válida.'));
    await edicao.anexar([arquivo()]);
    expect(edicao.estado.envios[0].erro).toBe('Envie uma imagem JPEG ou PNG válida.');
    edicao.desistir(edicao.estado.envios[0].chave);
    expect(edicao.estado.envios).toEqual([]);
  });

  it('recusa antes do envio aparece na foto', async () => {
    const { api, edicao } = cenario({ preparar: async () => { throw new FotoRecusada('A foto passa de 20 MiB.'); } });
    await edicao.anexar([arquivo()]);
    expect(api.anexarFoto).not.toHaveBeenCalled();
    expect(edicao.estado.envios[0].erro).toBe('A foto passa de 20 MiB.');
  });

  it('409 com a avaliação já publicada encerra a edição', async () => {
    const { api, edicao } = cenario({}, [publicada]);
    api.anexarFoto.mockRejectedValue(sem(409));
    await edicao.anexar([arquivo()]);
    expect(edicao.estado.fase).toBe('concluida');
  });
});

describe('publicar com foto a caminho', () => {
  it('espera o envio terminar', async () => {
    let entregar!: (resposta: { id: string }) => void;
    const { api, edicao } = cenario();
    api.anexarFoto.mockImplementation(() => new Promise((ok) => { entregar = ok; }));
    const envio = edicao.anexar([new Blob(['x'], { type: 'image/jpeg' })]);
    edicao.pedir();
    await edicao.confirmar();
    expect(api.publicar).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(api.anexarFoto).toHaveBeenCalled());
    entregar({ id: 'f1' });
    await envio;
    await edicao.confirmar();
    expect(api.publicar).toHaveBeenCalledTimes(1);
  });
});

describe('versão do rascunho', () => {
  const comVersao = (lista: Avaliacao[] = [v3]) => {
    const c = cenario({ avaliacao: v3 }, lista);
    let versao = 3;
    c.api.salvar.mockImplementation(async (_v, id, dados) => ({ ...v3, ...dados, id, versaoDoRascunho: ++versao }));
    return c;
  };
  const enviadas = (api: ReturnType<typeof comVersao>['api']) => api.salvar.mock.calls.map((chamada) => chamada[2].versaoDoRascunho);

  it('manda a carregada e depois a última salva, sem reler antes', async () => {
    const { api, edicao, digitar } = comVersao();
    digitar('um');
    await edicao.salvar();
    digitar('dois');
    await edicao.salvar();
    edicao.pedir();
    await edicao.confirmar();
    expect(enviadas(api)).toEqual([3, 4]);
    expect(api.publicar).toHaveBeenCalledWith('v', 'a', 5);
    expect(api.listar).not.toHaveBeenCalled();
  });

  it('resposta antiga sem o campo: não manda nada', async () => {
    const { api, edicao } = cenario();
    edicao.pedir();
    await edicao.confirmar();
    expect('versaoDoRascunho' in api.salvar.mock.calls[0][2]).toBe(false);
    expect(api.publicar).toHaveBeenCalledWith('v', 'a', undefined);
  });

  it('409 por uma gravação própria sem resposta: segue da versão do servidor', async () => {
    const lista = [v3];
    const { api, edicao, digitar } = comVersao(lista);
    api.salvar.mockImplementationOnce(async (_v, _id, dados) => { lista[0] = { ...v3, ...dados, versaoDoRascunho: 4 }; throw sem(0); });
    api.salvar.mockRejectedValueOnce(sem(409));
    digitar('meu');
    await edicao.salvar();
    digitar('meu mais');
    await edicao.salvar();
    expect(enviadas(api)).toEqual([3, 3, 4]);
    expect(edicao.estado).toMatchObject({ erro: null, alterado: false, descartado: null });
  });

  it('409 ao publicar: carrega a versão do servidor e não publica de novo sozinho', async () => {
    const { api, edicao } = comVersao([{ ...v3, objetivos: 'Do telefone', versaoDoRascunho: 4 }]);
    api.publicar.mockRejectedValue(sem(409));
    edicao.pedir();
    await edicao.confirmar();
    expect(api.publicar).toHaveBeenCalledTimes(1);
    expect(edicao.estado).toMatchObject({ fase: 'editando', campos: { objetivos: 'Do telefone' }, registro: { versaoDoRascunho: 4 } });
  });
});

describe('o que foi digitado não se perde', () => {
  it('1: o texto descartado por um conflito conta como pendente', async () => {
    const { api, edicao, digitar, aoMudarPendencia } = cenario({}, [{ ...rascunho, objetivos: 'Outro' }]);
    api.salvar.mockRejectedValue(sem(409));
    digitar('meu');
    await edicao.salvar();
    expect(edicao.estado.alterado).toBe(false);
    expect(edicao.pendente).toBe(true);
    expect(aoMudarPendencia).toHaveBeenLastCalledWith(true);
  });

  it.each(['salvar', 'foto'])('2: publicada em outro lugar (%s) mantém os campos e vira correção', async (via) => {
    const { api, edicao, digitar } = cenario({}, [{ ...publicada, data: '2026-10-30' }]);
    api.salvar.mockRejectedValue(sem(409));
    api.anexarFoto.mockRejectedValue(sem(409));
    digitar('meu');
    await (via === 'salvar' ? edicao.salvar() : edicao.anexar([foto()]));
    expect(edicao.estado).toMatchObject({ fase: 'publicadaFora', campos: { objetivos: 'meu' } });
    expect(edicao.pendente).toBe(true);
    edicao.continuarComoCorrecao();
    expect(edicao.modo).toBe('correcao');
    expect(edicao.estado).toMatchObject({ envios: [], campos: { objetivos: 'meu', data: '2026-10-30' } });
    edicao.pedir();
    await edicao.confirmar();
    expect((api.corrigir.mock.calls[0] as unknown[])[2]).toMatchObject({ objetivos: 'meu', revisaoBase: 1 });
  });

  it('9: publicação sem resposta só diz "publicada" se o conteúdo confere', async () => {
    const lista = [rascunho];
    const { api, edicao } = cenario({}, lista);
    api.publicar.mockImplementation(async () => { lista[0] = { ...publicada, objetivos: 'Outra coisa' }; throw sem(0); });
    edicao.pedir();
    await edicao.confirmar();
    expect(edicao.estado.aviso).toContain('alterada em outro aparelho');
  });
});

describe('fila de fotos', () => {
  it('4: prepara e envia estritamente uma de cada vez', async () => {
    const ordem: string[] = [];
    const { api, edicao } = cenario({ preparar: async (arquivo) => { ordem.push('prepara'); return arquivo; } });
    api.anexarFoto.mockImplementation(async () => { await new Promise((ok) => setTimeout(ok, 1)); ordem.push('envia'); return { id: 'f' }; });
    await edicao.anexar([foto(), foto()]);
    expect(ordem).toEqual(['prepara', 'envia', 'prepara', 'envia']);
  });

  it('5: repetir manda os mesmos bytes, sem redesenhar', async () => {
    const preparar = vi.fn(async () => new Blob(['pronta']));
    const { api, edicao } = cenario({ preparar });
    api.anexarFoto.mockRejectedValueOnce(sem(0));
    await edicao.anexar([foto()]);
    await edicao.repetir(edicao.estado.envios[0].chave);
    expect(preparar).toHaveBeenCalledTimes(1);
    const chamadas = api.anexarFoto.mock.calls as unknown[][];
    expect(chamadas[1][2]).toBe(chamadas[0][2]);
  });

  it('6: fora da edição não se repete o envio', async () => {
    const { api, edicao } = cenario();
    api.anexarFoto.mockRejectedValueOnce(sem(0));
    await edicao.anexar([foto()]);
    edicao.pedir();
    await edicao.repetir(edicao.estado.envios[0].chave);
    expect(api.anexarFoto).toHaveBeenCalledTimes(1);
    expect(edicao.estado.envios).toHaveLength(1);
  });
});

describe('sessão que acaba no meio (14)', () => {
  it('guarda o digitado na memória para a mesma conta e avisa a tela nova', () => {
    const { edicao, digitar } = cenario();
    const guardadas = new EdicoesGuardadas();
    guardadas.assumir('conta-1');
    guardadas.abrir('v', 'Ana', edicao);
    expect(guardadas.de('v')).toBeUndefined();
    digitar('meu');
    guardadas.assumir('conta-1');
    expect(guardadas.de('v')).toBe(edicao);
    expect(guardadas.pendentes()).toEqual(['Ana']);
    const aoMudarPendencia = vi.fn();
    edicao.ligar({ aoMudarPendencia });
    expect(aoMudarPendencia).toHaveBeenLastCalledWith(true);
    guardadas.assumir('conta-2');
    expect(guardadas.pendentes()).toEqual([]);
  });
});
