import { AuthApiError } from '../../infrastructure/auth/AuthApiClient';

import { type AuthSession, NotAuthenticatedError } from './AuthSession';
import { type ContaAnotada, criarContasNoAparelho } from './contasNoAparelho';

export { CHAVE_LIMPEZA_PENDENTE } from './contasNoAparelho';

export interface ContaGuardada { conta: string; email: string; exclusaoPedida: boolean }

export interface ContaNaNuvem {
  /**
   * Exclui a conta no servidor e apaga deste aparelho o que era dela. Só a confirmação do servidor apaga algo aqui: sem
   * ela, rejeita e os dados ficam. Depois da confirmação, uma falha no aparelho vira `limpezaPendente`, e a limpeza é retomada na próxima abertura.
   */
  excluir(senhaAtual: string): Promise<{ limpezaPendente: boolean }>;
  /** Contas que podem não existir mais: a sessão foi recusada ou uma exclusão ficou sem resposta (`exclusaoPedida`). */
  guardadas(): Promise<ContaGuardada[]>;
  /** A pessoa diz que a conta não existe mais: apaga o que é dela no aparelho. Devolve se terminou. */
  apagarGuardados(conta: string): Promise<boolean>;
  /** O JSON com tudo o que o servidor guarda da conta. */
  baixarDados(): Promise<string>;
  /** Entrega o arquivo pelo diálogo de compartilhar do sistema. */
  compartilharDados(conteudo: string, titulo: string): Promise<void>;
}

export interface ContaNaNuvemDependencies {
  sessao: Pick<AuthSession, 'email' | 'excluirConta' | 'exportarDados' | 'logout' | 'getAccessToken' | 'subscribe' | 'aoSerRecusada'>;
  /** De quem são os dados pessoais no aparelho, pela sessão (ver `donoDaSessao`). */
  donoDaSessao: () => string | null;
  ajustes: Parameters<typeof criarContasNoAparelho>[0];
  dados: { esquecer(conta: string, email: string): Promise<void> };
  arquivos: { esquecer(conta: string): void };
  compartilhar: (nomeArquivo: string, conteudo: string, titulo: string) => Promise<void>;
  registrarErro: (erro: unknown) => void;
  agora?: () => Date;
}

interface PedidoEmCurso {
  conta: string;
  /** Um pedido anterior ficou sem resposta: a recusa deste não tira a dúvida sobre ele. */
  semRespostaAntes: boolean;
  enviado: boolean;
  /** O servidor recusou a sessão enquanto este pedido estava em curso. */
  recusada: boolean;
}

/** O servidor respondeu que não excluiu. Um 5xx não garante isso: pode vir de um intermediário, depois da exclusão. */
const recusou = (erro: unknown) => erro instanceof NotAuthenticatedError || (erro instanceof AuthApiError && erro.status < 500);

export function criarContaNaNuvem({
  sessao, donoDaSessao, ajustes, dados, arquivos, compartilhar, registrarErro, agora = () => new Date(),
}: ContaNaNuvemDependencies): ContaNaNuvem & {
  retomarLimpeza(): Promise<void>;
  provandoQueExiste<T>(conta: string, chamada: () => Promise<T>): Promise<T>;
} {
  const contas = criarContasNoAparelho(ajustes);
  let pedido: PedidoEmCurso | null = null;
  let pedidosFeitos = 0;

  /** Tudo aqui pode ser repetido: o que já saiu não faz falta na segunda vez. */
  async function limpar({ conta, email }: ContaAnotada): Promise<boolean> {
    try {
      // Sair antes de apagar: enquanto houver sessão, o aparelho adotaria para a conta o que fosse registrado.
      if (donoDaSessao() === conta) await sessao.logout(false);
      await dados.esquecer(conta, email);
      arquivos.esquecer(conta);
      await contas.mudar(conta, () => undefined);
      return true;
    } catch (erro) {
      registrarErro(erro);
      return false;
    }
  }

  async function retomarLimpeza(): Promise<void> {
    try {
      for (const anotada of await contas.ler()) if (!anotada.situacao) await limpar(anotada);
    } catch (erro) { registrarErro(erro); }
  }

  /**
   * O servidor recusou renovar a sessão. A conta pode ter sido excluída, mas a senha também pode só ter mudado, mesmo com
   * uma exclusão sem resposta (o pedido talvez nem tenha chegado). Nada é apagado: o Perfil explica e oferece a escolha.
   */
  sessao.aoSerRecusada(async () => {
    const conta = donoDaSessao();
    const { email } = sessao;
    if (!conta || !email) return;
    const emCurso = pedido?.conta === conta ? pedido : null;
    if (emCurso) emCurso.recusada = true;
    await contas.mudar(conta, (atual) => atual ?? { conta, email, situacao: 'recusada' }).catch(registrarErro);
  });
  sessao.subscribe(() => { if (!pedido) void retomarLimpeza(); });

  /** Envia o pedido. Só volta sem erro quando o servidor confirmou a exclusão. */
  async function pedirExclusao(emCurso: PedidoEmCurso, email: string, senhaAtual: string): Promise<void> {
    const { conta } = emCurso;
    try {
      // Renova o que estiver vencido antes: sem rede aqui, nada foi pedido e não há o que anotar.
      await sessao.getAccessToken();
      await contas.mudar(conta, () => ({ conta, email, situacao: 'pedida' }));
      emCurso.enviado = true;
      await sessao.excluirConta(senhaAtual);
    } catch (erro) {
      // Senha errada: a conta existe. As outras recusas só dizem que ESTE pedido não valeu; o anterior continua em dúvida.
      const existe = erro instanceof AuthApiError && erro.status === 400;
      if (emCurso.enviado && (existe || (recusou(erro) && !emCurso.semRespostaAntes))) {
        await contas.mudar(conta, () => (emCurso.recusada ? { conta, email, situacao: 'recusada' } : undefined)).catch(registrarErro);
      }
      throw erro;
    }
  }

  return {
    async excluir(senhaAtual) {
      const conta = donoDaSessao();
      const { email } = sessao;
      if (!conta || !email) throw new NotAuthenticatedError();
      const semRespostaAntes = (await contas.ler()).some((item) => item.conta === conta && item.situacao === 'pedida');
      const emCurso: PedidoEmCurso = { conta, semRespostaAntes, enviado: false, recusada: false };
      pedido = emCurso;
      pedidosFeitos += 1;
      try {
        await pedirExclusao(emCurso, email, senhaAtual);
        // Daqui em diante a conta não existe mais. A anotação vem antes de tudo: se o app fechar agora, ele sabe o que apagar.
        await contas.mudar(conta, () => ({ conta, email })).catch(registrarErro);
        return { limpezaPendente: !await limpar({ conta, email }) };
      } finally {
        pedido = null;
      }
    },

    async guardadas() {
      return (await contas.ler()).filter(({ situacao }) => situacao).map(({ conta, email, situacao }) => (
        { conta, email, exclusaoPedida: situacao === 'pedida' }));
    },

    async apagarGuardados(conta) {
      const anotada = (await contas.ler()).find((item) => item.conta === conta);
      // Quem está conectado tem conta: para apagar, o caminho é excluir.
      if (!anotada || donoDaSessao() === conta) return true;
      const excluida = { conta, email: anotada.email };
      await contas.mudar(conta, () => excluida);
      return limpar(excluida);
    },

    baixarDados: () => sessao.exportarDados(),

    compartilharDados: (conteudo, titulo) =>
      compartilhar(`academia-dados-da-nuvem-${agora().toISOString().slice(0, 10)}.json`, conteudo, titulo),

    /** Termina a limpeza que não deu certo ou foi interrompida. Também roda sozinha a cada mudança da sessão. */
    retomarLimpeza,

    /**
     * Uma chamada com a sessão desta conta que dá certo mostra que ela existe: a dúvida acaba. Não vale a que cruzou com um
     * pedido de exclusão, porque o servidor pode tê-la atendido antes.
     */
    async provandoQueExiste(conta, chamada) {
      const inicio = pedido ? null : pedidosFeitos;
      const resposta = await chamada();
      if (inicio === pedidosFeitos) {
        await contas.mudar(conta, (atual) => (atual?.situacao ? undefined : atual)).catch(registrarErro);
      }
      return resposta;
    },
  };
}
