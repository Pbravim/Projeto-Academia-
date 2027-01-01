import { Prisma } from '@prisma/client';

import { semTecnicos, type Tx } from './comum';
import { treino } from './secao-do-treino';
import { acesso, assinaturaProfissional, cadastroProfissional, perfil } from './secoes-da-conta';
import { consentimentos, conversas, convites, enviadoAosAlunos, recebidoDoPersonal, type VinculoExportado, vinculos } from './secoes-do-acompanhamento';

const CONTA = 'u1';
const T = new Date('2026-12-31T10:00:00.000Z');

/** Transação que responde o que o teste mandar, por `modelo.operação`, e guarda os argumentos. */
function transacao(respostas: Record<string, unknown> = {}, sql: unknown[] = []) {
  const pedidos: { alvo: string; args: unknown }[] = [];
  const tx = new Proxy({}, {
    get: (_, modelo: string) => {
      if (modelo === '$queryRaw') return async () => { pedidos.push({ alvo: 'sql', args: null }); return sql; };
      return new Proxy({}, {
        get: (__, operacao: string) => async (args: unknown) => {
          pedidos.push({ alvo: `${modelo}.${operacao}`, args });
          return respostas[`${modelo}.${operacao}`] ?? (operacao === 'findMany' ? [] : null);
        },
      });
    },
  }) as unknown as Tx;
  return { tx, pedidos };
}
const vinculo = (dados: Partial<VinculoExportado>): VinculoExportado => ({
  id: 'v1', papel: 'personal', outraPessoa: 'Bia', iniciadoEm: T, encerradoEm: null, encerradoPorVoce: null, ...dados,
});

describe('Seções da exportação', () => {
  it('toda tabela com dados de conta está em alguma seção ou tem motivo para ficar de fora', async () => {
    const { tx, pedidos } = transacao({
      'user.findUnique': { name: 'Ana' }, 'cadastroProfissional.findUnique': { id: 'c1', estado: 'APROVADO' },
    });
    for (const secao of [perfil, acesso, cadastroProfissional, assinaturaProfissional, treino, vinculos, recebidoDoPersonal, consentimentos, convites]) {
      await secao(tx, CONTA);
    }
    await enviadoAosAlunos(tx, CONTA, []);
    await conversas(tx, CONTA, []);

    const lidos = new Set<string>();
    const modelos = Prisma.dmmf.datamodel.models;
    // Um modelo conta como exportado se foi consultado direto ou se entrou por um `select`/`include` da consulta.
    const seguir = (nome: string, args: unknown) => {
      lidos.add(nome);
      const escolha = args as { select?: Record<string, unknown>; include?: Record<string, unknown> } | null;
      for (const [campo, valor] of Object.entries({ ...escolha?.select, ...escolha?.include })) {
        const relacao = modelos.find(({ name }) => name === nome)!.fields.find(({ name, kind }) => name === campo && kind === 'object');
        if (relacao && valor) seguir(relacao.type, valor);
      }
    };
    for (const { alvo, args } of pedidos) {
      if (alvo === 'sql') continue;
      const [modelo] = alvo.split('.');
      seguir(modelo[0].toUpperCase() + modelo.slice(1), args);
    }
    const foraDeProposito = {
      CipCadastroProfissional: 'lida por SQL, só tipo e tamanho',
      ParteFotoAvaliacao: 'binário: a foto vem com a rota de download',
      ParteAnexoMensagemAcompanhamento: 'binário: o anexo vem com a rota de download',
      PushEvento: 'fila de entrega de notificações, repete a mensagem',
      PushTentativa: 'fila de entrega de notificações',
      LeituraAvaliacao: 'marca de "novo" na tela',
      VinculoEmConsulta: 'estado calculado pelo limite de alunos',
      EscolhaVinculoAtivo: 'escolha consumida na redução do limite',
    };
    expect(modelos.map(({ name }) => name).filter((nome) => !lidos.has(nome)).sort()).toEqual(Object.keys(foraDeProposito).sort());

    // Nada que seja segredo é sequer pedido ao banco.
    const pedidosEmTexto = JSON.stringify(pedidos);
    for (const segredo of ['"password"', '"token"', '"tokenHash"', '"codeHash"', '"codigoHash"', '"revisorId"', '"concedidoPor"']) {
      expect(pedidosEmTexto.includes(segredo) && segredo).toBe(false);
    }
  });

  it('tira os campos técnicos em qualquer nível e mantém o resto, inclusive datas e nulos', () => {
    expect(semTecnicos({ id: 'a', dirty: true, serverRev: null, em: T, nulo: null, filhos: [{ userId: 'x', valor: 1, dirty: false }] }))
      .toEqual({ id: 'a', em: T, nulo: null, filhos: [{ valor: 1 }] });
  });

  it('treino: dá nome aos exercícios e renomeia as coleções; exercício desconhecido fica sem nome', async () => {
    const { tx, pedidos } = transacao({
      'treino.findMany': [{ id: 't1', name: 'A', treinoExercicios: [{ exercicioId: 'e1' }, { exercicioId: 'e2' }] }],
      'sessaoTreino.findMany': [{ id: 's1', sessaoExercicios: [{ id: 'x1', seriesRegistradas: [{ id: 'r1', cargaKg: 60 }] }] }],
      'exerciseAlternative.findMany': [{ exercicioId: 'e1', alternativaId: 'e3' }],
      'exercise.findMany': [{ id: 'e1', name: 'Supino' }],
      'userSetting.findMany': [{ key: 'perfil.sexo', value: 'f', updatedAt: null, deletedAt: null }],
    });
    expect(await treino(tx, CONTA)).toMatchObject({
      treinos: [{ exercicios: [{ exercicioId: 'e1', nome: 'Supino' }, { exercicioId: 'e2', nome: null }] }],
      sessoes: [{ exercicios: [{ series: [{ cargaKg: 60 }] }] }],
      alternativas: [{ exercicio: 'Supino', alternativa: null }],
      ajustes: [{ chave: 'perfil.sexo', valor: 'f' }],
    });
    // O nome de exercício próprio de outra conta não é buscado.
    expect(pedidos.find(({ alvo }) => alvo === 'exercise.findMany')?.args)
      .toMatchObject({ where: { id: { in: ['e1', 'e2', 'e3'] }, OR: [{ userId: null }, { userId: CONTA }] } });
  });

  it('acesso: códigos pendentes só com e-mail e datas', async () => {
    const { tx } = transacao({
      'refreshToken.findMany': [{ createdAt: T, expiresAt: T }],
      'emailVerificationChallenge.findUnique': { email: 'a@example.test', createdAt: T, expiresAt: T },
      'redefinicaoSenha.findUnique': { email: 'a@example.test', criadoEm: T, expiraEm: T },
    });
    expect(await acesso(tx, CONTA)).toEqual({
      sessoesAbertas: [{ criadaEm: T, expiraEm: T }], aparelhosComNotificacao: [], avisos: [],
      confirmacaoDeEmailPendente: { email: 'a@example.test', pedidaEm: T, expiraEm: T },
      redefinicaoDeSenhaPendente: { email: 'a@example.test', pedidaEm: T, expiraEm: T },
    });
  });

  it('documento profissional: a rota some quando o cadastro foi encerrado, porque ela não abriria', async () => {
    const cip = [{ tipo: 'image/png', tamanho: 9 }];
    const abrir = (estado: string, sql: unknown[]) => cadastroProfissional(transacao({ 'cadastroProfissional.findUnique': { id: 'c1', estado } }, sql).tx, CONTA);
    expect(await abrir('APROVADO', cip)).toMatchObject({ cip: { ...cip[0], download: '/api/v1/cadastro-profissional/c1/cip' } });
    expect(await abrir('ENCERRADO', cip)).toMatchObject({ cip: { ...cip[0], download: null } });
    expect(await abrir('RECUSADO', [])).toMatchObject({ cip: null });
  });

  it('vínculos: nome atual enquanto ativo, nome do encerramento depois, nos dois papéis', async () => {
    const base = { iniciadoEm: T, encerradoEm: null, encerradoPorId: null, nomePersonalAoEncerrar: null, nomeAlunoAoEncerrar: null, aluno: { name: 'Bia' } };
    const { tx } = transacao({ 'vinculoAcompanhamento.findMany': [
      { ...base, id: 'v1', personalId: CONTA, personal: { name: 'Ana', cadastroProfissional: null } },
      { ...base, id: 'v2', personalId: 'p', personal: { name: 'Caio', cadastroProfissional: { nome: 'Caio CREF' } } },
      { ...base, id: 'v3', personalId: 'p', personal: { name: 'Caio', cadastroProfissional: null }, encerradoEm: T, encerradoPorId: 'p', nomePersonalAoEncerrar: 'Nome antigo' },
      { ...base, id: 'v4', personalId: CONTA, personal: { name: 'Ana', cadastroProfissional: null }, encerradoEm: T, encerradoPorId: CONTA, nomeAlunoAoEncerrar: 'Bia antiga' },
    ] });
    expect((await vinculos(tx, CONTA)).map(({ papel, outraPessoa, encerradoPorVoce }) => [papel, outraPessoa, encerradoPorVoce])).toEqual([
      ['personal', 'Bia', null], ['aluno', 'Caio CREF', null], ['aluno', 'Nome antigo', false], ['personal', 'Bia antiga', true],
    ]);
  });

  it('conversa de vínculo encerrado: o personal leva só o que escreveu; o aluno, tudo', async () => {
    const mensagem = (autor: string) => ({ id: autor, autor, texto: `de ${autor}`, enviadaEm: T, removidaEm: null, anexo: { id: 'a', tipo: 'application/pdf', tamanho: 3 } });
    const conversa = { vinculoId: 'v1', nomePersonal: 'Ana', iniciadoEm: T, mensagens: [mensagem('personal'), mensagem('aluno')] };
    const exportar = async (meus: VinculoExportado[]) => (await conversas(transacao({ 'conversaAcompanhamento.findMany': [conversa] }).tx, CONTA, meus))[0];

    const encerrada = await exportar([vinculo({ encerradoEm: T })]);
    expect(encerrada.mensagens).toMatchObject([{ texto: 'de personal', enviadaPorVoce: true, anexo: { download: null } }]);
    const ativa = await exportar([vinculo({})]);
    expect(ativa).toMatchObject({ papel: 'personal', outraPessoa: 'Bia' });
    expect(ativa.mensagens).toHaveLength(2);
    // Sem o vínculo (personal que excluiu a conta), a conversa continua sendo do aluno.
    const doAluno = await exportar([]);
    expect(doAluno).toMatchObject({ papel: 'aluno', outraPessoa: 'Ana' });
    expect(doAluno.mensagens.map(({ anexo }) => anexo?.download)).toEqual([
      '/api/v1/chat-acompanhamento/aluno/v1/mensagens/personal/anexo', '/api/v1/chat-acompanhamento/aluno/v1/mensagens/aluno/anexo',
    ]);
  });

  it('o que o personal enviou: nome do aluno em cada item e rota só para o que ele ainda pode abrir', async () => {
    const ficha = (id: string, vinculoId: string) => ({ id, vinculoId, versoes: [{ numero: 2, exercicios: [{ exercicioId: 'a/b', midia: { tipo: 'image/png' } }, { exercicioId: 'c', midia: null }] }] });
    const { tx } = transacao({
      'prescricao.findMany': [ficha('f1', 'v1'), ficha('f2', 'v2')],
      'avaliacao.findMany': [{ id: 'a1', vinculoId: 'v2' }],
      'pecaDivulgacao.findMany': [{ id: 'p1', vinculoId: 'v1', revogadaEm: null }, { id: 'p2', vinculoId: 'v9', revogadaEm: T }],
    });
    const enviado = await enviadoAosAlunos(tx, CONTA, [vinculo({}), vinculo({ id: 'v2', outraPessoa: 'Caio', encerradoEm: T })]);
    expect(enviado.fichas).toMatchObject([
      { aluno: 'Bia', versoes: [{ exercicios: [{ midia: { download: '/api/v1/prescricoes/f1/versoes/2/exercicios/a%2Fb/midia' } }, { midia: null }] }] },
      { aluno: 'Caio', versoes: [{ exercicios: [{ midia: { tipo: 'image/png', download: null } }, { midia: null }] }] },
    ]);
    expect(enviado.avaliacoes).toEqual([{ id: 'a1', vinculoId: 'v2', aluno: 'Caio' }]);
    expect(enviado.pecasDeDivulgacao).toMatchObject([{ aluno: 'Bia', download: '/api/v1/pecas-divulgacao/p1/arquivo' }, { aluno: null, download: null }]);
  });

  it('avaliações recebidas trazem a foto com a data e a rota; convites, o nome do personal', async () => {
    const { tx } = transacao({
      'avaliacao.findMany': [{ id: 'a1', vinculoId: 'v1', data: T, fotos: [{ id: 'f1', tipo: 'image/png', tamanho: 5, pose: null }] }],
      'conviteAcompanhamento.findMany': [{ criadoEm: T, personal: { name: 'Ana', cadastroProfissional: null } }],
    });
    expect((await recebidoDoPersonal(tx, CONTA)).avaliacoes).toMatchObject([
      { fotos: [{ id: 'f1', data: T, download: '/api/v1/avaliacoes/vinculos/v1/consulta/aluno/a1/fotos/f1' }] },
    ]);
    expect((await convites(tx, CONTA)).recebidos).toEqual([{ criadoEm: T, personal: 'Ana' }]);
  });

  it('convite ainda não aceito entra pelo e-mail só quando ele é confirmado', async () => {
    const procurar = async (emailVerifiedAt: Date | null) => {
      const { tx, pedidos } = transacao({ 'user.findUnique': { email: 'a@example.test', emailVerifiedAt } });
      await convites(tx, CONTA);
      return JSON.stringify(pedidos.find(({ alvo }) => alvo === 'conviteAcompanhamento.findMany')?.args);
    };
    expect(await procurar(null)).not.toContain('a@example.test');
    expect(await procurar(T)).toContain('{"email":{"equals":"a@example.test","mode":"insensitive"},"vinculoId":null,"alunoAguardandoVagaId":null}');
  });
});
