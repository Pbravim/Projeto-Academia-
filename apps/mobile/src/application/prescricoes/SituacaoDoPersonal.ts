import type { RegistroVinculoAcompanhamento } from '@academia/contracts';

import { falhaDeRede } from '../../shared/utils/falhaDeRede';

export interface PersonalDoAluno { vinculoId: string; nome: string | null }
export interface SituacaoDoPersonal {
  /** Vínculos ativos em que a conta é o aluno. */
  ativos: PersonalDoAluno[];
  /** A conta tem ou já teve personal, ou recebeu alguma ficha: as entradas do personal fazem sentido. */
  temOuTeve: boolean;
}

export const SEM_PERSONAL: SituacaoDoPersonal = { ativos: [], temOuTeve: false };

interface Dependencias {
  contaAtual: () => string | null;
  aoMudarConta: (ouvinte: () => void) => () => void;
  vinculos: () => Promise<RegistroVinculoAcompanhamento[]>;
  /** Há ficha recebida guardada neste aparelho? */
  temFichas: () => Promise<boolean>;
  /** Última resposta conhecida: a tela já abre certa, sem esperar a rede. */
  guardado: { ler(): Promise<string | null>; gravar(valor: string): Promise<void> };
  registrarErro?: (erro: unknown) => void;
  /** Chama de novo enquanto há tela aberta (volta ao primeiro plano, de tempos em tempos); devolve como parar. */
  repetir?: (consultar: () => void) => () => void;
}

/**
 * Diz se quem usa o app tem personal. Só consulta a API ao conectar uma conta e quando
 * alguém pede `atualizar` (uma tela ou `repetir`), no máximo uma vez por intervalo (ou sempre, com `forcar`).
 */
export function criarSituacaoDoPersonal(
  { contaAtual, aoMudarConta, vinculos, temFichas, guardado, registrarErro = () => undefined, repetir }: Dependencias,
  intervaloMs = 30_000, agora: () => number = Date.now,
) {
  const ouvintes = new Set<() => void>();
  let conta: string | null = null;
  let situacao = SEM_PERSONAL;
  let ultimaConsulta: number | null = null;
  let consulta = 0;
  /** A API já respondeu para a conta atual: o que está guardado no aparelho deixa de valer. */
  let respondeu = false;
  let cancelarConta: (() => void) | undefined;
  let pararDeRepetir: (() => void) | undefined;

  const publicar = (nova: SituacaoDoPersonal) => {
    if (JSON.stringify(nova) === JSON.stringify(situacao)) return;
    situacao = nova;
    for (const ouvinte of ouvintes) ouvinte();
  };

  async function lerDoAparelho(contaId: string) {
    const salvo = await guardado.ler();
    const lido = salvo ? JSON.parse(salvo) as { conta: string; situacao: SituacaoDoPersonal } : null;
    const conhecida = lido?.conta === contaId ? lido.situacao : SEM_PERSONAL;
    const temOuTeve = conhecida.temOuTeve || await temFichas();
    // A resposta da rede, se já chegou, vale mais. Uma consulta em andamento ou que falhou não apaga o que se sabia.
    if (conta === contaId && !respondeu) publicar({ ...conhecida, temOuTeve });
  }

  async function atualizar(forcar = false): Promise<void> {
    const contaId = conta;
    if (!contaId || contaId !== contaAtual()) return;
    if (!forcar && ultimaConsulta !== null && agora() - ultimaConsulta < intervaloMs) return;
    ultimaConsulta = agora();
    const atual = ++consulta;
    try {
      const registros = (await vinculos()).filter(({ papel }) => papel === 'aluno');
      const nova: SituacaoDoPersonal = {
        ativos: registros.filter(({ estado }) => estado === 'ativo').map(({ id, nome }) => ({ vinculoId: id, nome })),
        temOuTeve: registros.length > 0 || await temFichas(),
      };
      if (conta !== contaId || consulta !== atual) return;
      respondeu = true;
      publicar(nova);
      await guardado.gravar(JSON.stringify({ conta: contaId, situacao: nova }));
    } catch (erro) {
      // Sem conexão vale o que já se sabia, e o próximo pedido tenta de novo sem esperar o intervalo.
      if (conta === contaId && consulta === atual) ultimaConsulta = null;
      if (!falhaDeRede(erro)) registrarErro(erro);
    }
  }

  function conferirConta() {
    const nova = contaAtual();
    if (nova === conta) return;
    const saiu = conta !== null;
    conta = nova;
    ultimaConsulta = null;
    consulta += 1;
    respondeu = false;
    publicar(SEM_PERSONAL);
    if (!nova) {
      if (saiu) void guardado.gravar('').catch(registrarErro);
      return;
    }
    void lerDoAparelho(nova).catch(registrarErro).then(() => atualizar());
  }

  return {
    atual: () => situacao,
    acompanhar(ouvinte: () => void) {
      ouvintes.add(ouvinte);
      cancelarConta ??= aoMudarConta(conferirConta);
      pararDeRepetir ??= repetir?.(() => { void atualizar(); });
      conferirConta();
      return () => {
        ouvintes.delete(ouvinte);
        if (ouvintes.size) return;
        cancelarConta?.();
        cancelarConta = undefined;
        pararDeRepetir?.();
        pararDeRepetir = undefined;
      };
    },
    atualizar,
  };
}

export type FonteDaSituacaoDoPersonal = ReturnType<typeof criarSituacaoDoPersonal>;
