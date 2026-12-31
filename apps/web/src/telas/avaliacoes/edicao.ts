import type { Avaliacao, PoseFotoAvaliacao } from '@academia/contracts';

import type { ApiDeAvaliacoes } from '../../api/avaliacoes';
import { ErroDaApi } from '../../api/cliente';
import { gerarId } from '../fichas/id';

import { assinatura, type CamposAvaliacao, errosDoFormulario, iniciarFormulario, montarDados } from './formulario';
import { FotoRecusada, prepararFoto } from './imagem';

export interface Envio {
  chave: string;
  nome: string;
  pose?: PoseFotoAvaliacao;
  estado: 'enviando' | 'falhou';
  erro?: string;
}

export interface EstadoDaEdicao {
  campos: CamposAvaliacao;
  /** A avaliação como o servidor a devolveu por último; ausente enquanto a nova não foi salva. */
  registro?: Avaliacao;
  fase: 'editando' | 'confirmando' | 'salvando' | 'publicando' | 'corrigindo' | 'concluida';
  erro: string | null;
  aviso: string | null;
  /** Há mudanças no formulário que o servidor não tem. */
  alterado: boolean;
  /** Quando esta tela salvou pela última vez (a API não informa). */
  salvoEm: Date | null;
  /** Depois de uma tentativa, os erros de campo ficam à mostra. */
  validar: boolean;
  /** O que estava digitado quando a versão do servidor tomou o lugar. */
  descartado: CamposAvaliacao | null;
  envios: Envio[];
}

export interface OpcoesDaEdicao {
  api: ApiDeAvaliacoes;
  vinculoId: string;
  modo: 'rascunho' | 'correcao';
  avaliacao?: Avaliacao;
  /** Avaliação mais recente do aluno: numa nova, sexo e nascimento já vêm dela. */
  anterior?: Avaliacao;
  aoEnviar?: (ocupada: boolean) => void;
  aoMudarPendencia?: (pendente: boolean) => void;
  novoId?: () => string;
  preparar?: (arquivo: Blob) => Promise<Blob>;
}

const OCUPADAS = ['salvando', 'publicando', 'corrigindo'];

const semResposta = (erro: unknown) => erro instanceof ErroDaApi && [0, 502, 503, 504].includes(erro.status);

function mensagem(erro: unknown, conferir: string, geral: string): string {
  if (erro instanceof ErroDaApi) {
    if (semResposta(erro)) return `Sem resposta do servidor. ${conferir}`;
    if (erro.status === 401) return 'Sua sessão acabou. Entre de novo.';
    if (erro.status >= 400 && erro.status < 500) return erro.message;
  }
  return geral;
}

const ehConflito = (erro: unknown) => erro instanceof ErroDaApi && erro.status === 409;

/** Foto não é apagada pela API: juntar as listas não ressuscita nenhuma. */
function comFotos(registro: Avaliacao, anteriores: Avaliacao['fotos']): Avaliacao {
  const novas = registro.fotos ?? [];
  return { ...registro, fotos: [...novas, ...(anteriores ?? []).filter((foto) => !novas.some(({ id }) => id === foto.id))] };
}

/** O rascunho no servidor, a publicação, a correção e o envio de fotos de uma avaliação. */
export class EdicaoDeAvaliacao {
  readonly id: string;
  private estadoAtual: EstadoDaEdicao;
  private readonly ouvintes = new Set<() => void>();
  private readonly arquivos = new Map<string, Blob>();
  /** O último conteúdo mandado para salvar: se a resposta se perdeu, achá-lo no servidor não é conflito. */
  private tentado: string | null = null;
  private tentativaId: string;
  private readonly novoId: () => string;

  constructor(private readonly opcoes: OpcoesDaEdicao) {
    this.novoId = opcoes.novoId ?? gerarId;
    this.id = opcoes.avaliacao?.id ?? this.novoId();
    this.tentativaId = this.novoId();
    this.estadoAtual = {
      campos: iniciarFormulario(opcoes.avaliacao, opcoes.anterior), registro: opcoes.avaliacao, fase: 'editando',
      erro: null, aviso: null, alterado: false, salvoEm: null, validar: false, descartado: null, envios: [],
    };
  }

  get estado(): EstadoDaEdicao { return this.estadoAtual; }
  get modo() { return this.opcoes.modo; }

  get ocupada(): boolean {
    return OCUPADAS.includes(this.estadoAtual.fase) || this.estadoAtual.envios.some((envio) => envio.estado === 'enviando');
  }

  /** Sair agora perderia alguma coisa. */
  get pendente(): boolean {
    return this.estadoAtual.fase !== 'concluida' && (this.estadoAtual.alterado || this.estadoAtual.envios.length > 0);
  }

  acompanhar = (ouvinte: () => void): (() => void) => {
    this.ouvintes.add(ouvinte);
    return () => { this.ouvintes.delete(ouvinte); };
  };

  alterar = (mudanca: (atual: CamposAvaliacao) => CamposAvaliacao): void => {
    if (this.estadoAtual.fase !== 'editando') return;
    // Conteúdo mudado é outra tentativa de correção.
    this.tentativaId = this.novoId();
    this.mudar({ campos: mudanca(this.estadoAtual.campos), alterado: true, erro: null, aviso: null });
  };

  /** Traz de volta o que a versão do servidor substituiu; continua sem salvar. */
  recuperar = (): void => {
    const { descartado, campos, fase } = this.estadoAtual;
    if (!descartado || fase !== 'editando') return;
    this.tentativaId = this.novoId();
    this.mudar({
      campos: { ...descartado, tinhaComposicao: descartado.tinhaComposicao || campos.tinhaComposicao },
      descartado: null, alterado: true, aviso: null,
    });
  };

  salvar = async (): Promise<void> => {
    if (this.opcoes.modo !== 'rascunho' || this.estadoAtual.fase !== 'editando' || !this.valido()) return;
    this.mudar({ fase: 'salvando', erro: null, aviso: null });
    if (await this.gravar()) this.mudar({ fase: 'editando' });
  };

  /** Publicar e corrigir pedem confirmação. */
  pedir = (): void => {
    if (this.estadoAtual.fase !== 'editando' || !this.valido()) return;
    this.mudar({ fase: 'confirmando', erro: null, aviso: null });
  };

  cancelar = (): void => {
    if (this.estadoAtual.fase === 'confirmando') this.mudar({ fase: 'editando' });
  };

  confirmar = async (): Promise<void> => {
    // Com foto a caminho, publicar a deixaria de fora.
    if (this.estadoAtual.fase !== 'confirmando' || this.estadoAtual.envios.some((envio) => envio.estado === 'enviando')) return;
    await (this.opcoes.modo === 'correcao' ? this.corrigir() : this.publicar());
  };

  anexar = async (arquivos: readonly (Blob & { name?: string })[], pose?: PoseFotoAvaliacao): Promise<void> => {
    const { registro, fase } = this.estadoAtual;
    if (this.opcoes.modo !== 'rascunho' || !registro || registro.publicadaEm || fase !== 'editando') return;
    const novos = arquivos.map((arquivo) => {
      const chave = this.novoId();
      this.arquivos.set(chave, arquivo);
      return { chave, nome: arquivo.name || 'foto', ...(pose ? { pose } : {}), estado: 'enviando' as const };
    });
    this.mudar({ envios: [...this.estadoAtual.envios, ...novos] });
    await Promise.all(novos.map((envio) => this.enviarFoto(envio)));
  };

  repetir = async (chave: string): Promise<void> => {
    const envio = this.estadoAtual.envios.find((item) => item.chave === chave);
    if (envio?.estado !== 'falhou') return;
    this.trocarEnvio(chave, { estado: 'enviando', erro: undefined });
    await this.enviarFoto(envio);
  };

  desistir = (chave: string): void => {
    if (this.estadoAtual.envios.find((item) => item.chave === chave)?.estado !== 'falhou') return;
    this.arquivos.delete(chave);
    this.mudar({ envios: this.estadoAtual.envios.filter((item) => item.chave !== chave) });
  };

  private valido(): boolean {
    if (!errosDoFormulario(this.estadoAtual.campos).length && montarDados(this.estadoAtual.campos)) return true;
    this.mudar({ validar: true });
    return false;
  }

  private async buscarNoServidor(): Promise<Avaliacao | undefined> {
    return (await this.opcoes.api.listar(this.opcoes.vinculoId)).find((item) => item.id === this.id);
  }

  /** A avaliação saiu do rascunho por outro caminho: não há mais o que editar aqui. */
  private concluirPublicada(registro: Avaliacao, aviso: string): void {
    this.mudar({ registro, fase: 'concluida', alterado: false, aviso, erro: null });
  }

  /**
   * A API não tem revisão de rascunho e grava por cima do que houver. Por isso o rascunho é relido
   * antes: se mudou em outro lugar, a versão do servidor vem para a tela e nada é gravado.
   */
  private async gravar(): Promise<boolean> {
    const { api, vinculoId } = this.opcoes;
    const { campos, registro } = this.estadoAtual;
    const dados = montarDados(campos)!;
    try {
      const atual = await this.buscarNoServidor();
      if (atual?.publicadaEm) {
        this.concluirPublicada(atual, 'Esta avaliação já foi publicada em outro aparelho. Nada foi gravado por cima.');
        return false;
      }
      if (atual && ![registro && assinatura(registro), this.tentado].includes(assinatura(atual))) {
        this.mudar({
          registro: comFotos(atual, this.estadoAtual.registro?.fotos), campos: iniciarFormulario(atual), descartado: campos,
          fase: 'editando', alterado: false,
          erro: 'O rascunho mudou em outro aparelho. A versão do servidor foi carregada e nada foi gravado por cima.',
        });
        return false;
      }
      this.tentado = assinatura(dados);
      // O servidor pode gravar a composição mesmo que a resposta se perca: esvaziar depois tem de apagar.
      if (dados.composicao) this.mudar({ campos: { ...campos, tinhaComposicao: true } });
      const salva = await api.salvar(vinculoId, this.id, dados);
      this.mudar({
        registro: comFotos(salva, this.estadoAtual.registro?.fotos), alterado: false, salvoEm: new Date(),
        validar: false, descartado: null,
      });
      return true;
    } catch (erro) {
      if (ehConflito(erro)) {
        const publicada = await this.buscarNoServidor().catch(() => undefined);
        if (publicada?.publicadaEm) {
          this.concluirPublicada(publicada, 'Esta avaliação já foi publicada em outro aparelho. Nada foi gravado por cima.');
          return false;
        }
      }
      this.mudar({
        fase: 'editando',
        erro: mensagem(erro, 'O rascunho pode ter sido salvo: salve de novo, sem risco de duplicar.', 'Não foi possível salvar. Tente de novo.'),
      });
      return false;
    }
  }

  private async publicar(): Promise<void> {
    this.mudar({ fase: 'publicando', erro: null, aviso: null });
    if (!(await this.gravar())) return;
    const salva = this.estadoAtual.registro!;
    try {
      const publicada = await this.opcoes.api.publicar(this.opcoes.vinculoId, this.id);
      this.concluirPublicada(publicada, assinatura(publicada) === assinatura(salva)
        ? 'Avaliação publicada.'
        : 'Avaliação publicada, mas ela foi alterada em outro aparelho no meio do caminho. Abra-a e confira; se preciso, corrija.');
    } catch (erro) {
      const atual = await this.buscarNoServidor().catch(() => undefined);
      if (atual?.publicadaEm) return this.concluirPublicada(atual, 'Avaliação publicada.');
      this.mudar({
        fase: 'editando',
        erro: mensagem(erro, 'Confira na lista de avaliações se ela já aparece publicada antes de tentar de novo.',
          'Não foi possível publicar. Tente de novo.'),
      });
    }
  }

  private async corrigir(): Promise<void> {
    const { api, vinculoId } = this.opcoes;
    const { campos, registro } = this.estadoAtual;
    const { data: _dataOriginal, ...editaveis } = montarDados(campos)!;
    this.mudar({ fase: 'corrigindo', erro: null, aviso: null });
    if (editaveis.composicao) this.mudar({ campos: { ...campos, tinhaComposicao: true } });
    try {
      const corrigida = await api.corrigir(vinculoId, this.id, { ...editaveis, revisaoBase: registro!.revisao, tentativaId: this.tentativaId });
      this.concluirPublicada(corrigida, 'Avaliação corrigida. O aluno verá o aviso na próxima consulta.');
    } catch (erro) {
      if (!ehConflito(erro)) {
        return this.mudar({
          fase: 'editando',
          erro: mensagem(erro, 'Confira as versões anteriores para ver se a correção entrou; reenviar o mesmo conteúdo não duplica.',
            'Não foi possível confirmar a correção. Seus dados foram mantidos; envie de novo com o mesmo conteúdo.'),
        });
      }
      const atual = await this.buscarNoServidor().catch(() => undefined);
      if (!atual) {
        return this.mudar({
          fase: 'editando',
          erro: 'Outra sessão alterou esta avaliação, mas não foi possível recarregar a versão atual. Volte e tente de novo.',
        });
      }
      this.tentativaId = this.novoId();
      this.mudar({
        registro: atual, campos: iniciarFormulario(atual), descartado: campos, fase: 'editando', alterado: false,
        erro: 'Outra sessão alterou esta avaliação. A versão atual foi recarregada; revise os dados antes de corrigir de novo.',
      });
    }
  }

  private async enviarFoto({ chave, pose }: Envio): Promise<void> {
    const { api, vinculoId, preparar = prepararFoto } = this.opcoes;
    try {
      const foto = await preparar(this.arquivos.get(chave)!);
      const { id } = await api.anexarFoto(vinculoId, this.id, foto, pose);
      this.arquivos.delete(chave);
      const registro = this.estadoAtual.registro!;
      const fotos = registro.fotos ?? [];
      const marca = pose ? { pose } : {};
      this.mudar({
        registro: {
          ...registro,
          // A mesma foto de novo devolve o mesmo id e só troca a pose.
          fotos: fotos.some((item) => item.id === id)
            ? fotos.map((item) => (item.id === id ? { ...item, ...marca } : item))
            : [...fotos, { id, tipo: 'image/jpeg', tamanho: foto.size, ...marca }],
        },
        envios: this.estadoAtual.envios.filter((item) => item.chave !== chave),
      });
    } catch (erro) {
      this.trocarEnvio(chave, {
        estado: 'falhou',
        erro: erro instanceof FotoRecusada ? erro.message
          : mensagem(erro, 'Tente de novo: a mesma foto não é gravada duas vezes.', 'Não foi possível enviar a foto.'),
      });
      if (!ehConflito(erro)) return;
      const atual = await this.buscarNoServidor().catch(() => undefined);
      if (atual?.publicadaEm) this.concluirPublicada(atual, 'Esta avaliação já foi publicada em outro aparelho: não recebe mais fotos.');
    }
  }

  private trocarEnvio(chave: string, mudanca: Partial<Envio>): void {
    this.mudar({ envios: this.estadoAtual.envios.map((item) => (item.chave === chave ? { ...item, ...mudanca } : item)) });
  }

  private mudar(mudanca: Partial<EstadoDaEdicao>): void {
    const [ocupada, pendente] = [this.ocupada, this.pendente];
    this.estadoAtual = { ...this.estadoAtual, ...mudanca };
    if (ocupada !== this.ocupada) this.opcoes.aoEnviar?.(this.ocupada);
    if (pendente !== this.pendente) this.opcoes.aoMudarPendencia?.(this.pendente);
    for (const ouvinte of this.ouvintes) ouvinte();
  }
}
