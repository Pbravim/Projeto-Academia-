import type { Avaliacao, PoseFotoAvaliacao } from '@academia/contracts';

import { gerarId } from '../fichas/id';

import {
  type Avisos, avisoDaPublicada, comFotos, ehConflito, type Envio, type EstadoDaEdicao, mensagem, OCUPADAS,
  type OpcoesDaEdicao, SEM_MAIS_FOTOS,
} from './apoioDaEdicao';
import { assinatura, type CamposAvaliacao, errosDoFormulario, iniciarFormulario, montarDados } from './formulario';
import { FotoRecusada, prepararFoto } from './imagem';

export type { Envio, EstadoDaEdicao, OpcoesDaEdicao };

/** O rascunho no servidor, a publicação, a correção e o envio de fotos de uma avaliação. */
export class EdicaoDeAvaliacao {
  readonly id: string;
  private estadoAtual: EstadoDaEdicao;
  private readonly ouvintes = new Set<() => void>();
  private readonly arquivos = new Map<string, Blob>();
  /** Já redesenhadas: repetir o envio manda os mesmos bytes, que a API reconhece como a mesma foto. */
  private readonly preparadas = new Map<string, Blob>();
  private fila: Promise<void> = Promise.resolve();
  private modoAtual: OpcoesDaEdicao['modo'];
  private avisos: Avisos;
  /** O último conteúdo mandado para salvar: se a resposta se perdeu, achá-lo no servidor não é conflito. */
  private tentado: string | null = null;
  private tentativaId: string;
  private readonly novoId: () => string;

  constructor(private readonly opcoes: OpcoesDaEdicao) {
    this.novoId = opcoes.novoId ?? gerarId;
    this.id = opcoes.avaliacao?.id ?? this.novoId();
    this.tentativaId = this.novoId();
    this.modoAtual = opcoes.modo;
    this.avisos = opcoes;
    this.estadoAtual = {
      campos: iniciarFormulario(opcoes.avaliacao, opcoes.anterior), registro: opcoes.avaliacao, fase: 'editando',
      erro: null, aviso: null, alterado: false, salvoEm: null, validar: false, descartado: null, envios: [],
    };
  }

  get estado(): EstadoDaEdicao { return this.estadoAtual; }
  get modo() { return this.modoAtual; }

  /** Troca quem é avisado (a tela pode ser remontada) e conta a situação atual. */
  ligar = (avisos: Avisos): void => {
    this.avisos.aoEnviar?.(false);
    this.avisos.aoMudarPendencia?.(false);
    this.avisos = avisos;
    avisos.aoEnviar?.(this.ocupada);
    avisos.aoMudarPendencia?.(this.pendente);
  };

  get ocupada(): boolean {
    return OCUPADAS.includes(this.estadoAtual.fase) || this.estadoAtual.envios.some((envio) => envio.estado === 'enviando');
  }

  /** Sair agora perderia alguma coisa. */
  get pendente(): boolean {
    const { fase, alterado, descartado, envios } = this.estadoAtual;
    return fase !== 'concluida' && (alterado || descartado !== null || envios.length > 0);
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
    if (this.modoAtual !== 'rascunho' || this.estadoAtual.fase !== 'editando' || !this.valido()) return;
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
    await (this.modoAtual === 'correcao' ? this.corrigir() : this.publicar());
  };

  anexar = async (arquivos: readonly (Blob & { name?: string })[], pose?: PoseFotoAvaliacao): Promise<void> => {
    const { registro, fase } = this.estadoAtual;
    if (this.modoAtual !== 'rascunho' || !registro || registro.publicadaEm || fase !== 'editando') return;
    const novos = arquivos.map((arquivo) => {
      const chave = this.novoId();
      this.arquivos.set(chave, arquivo);
      return { chave, nome: arquivo.name || 'foto', ...(pose ? { pose } : {}), estado: 'enviando' as const };
    });
    this.mudar({ envios: [...this.estadoAtual.envios, ...novos] });
    await Promise.all(novos.map((envio) => this.enfileirar(envio)));
  };

  repetir = async (chave: string): Promise<void> => {
    const envio = this.estadoAtual.envios.find((item) => item.chave === chave);
    if (envio?.estado !== 'falhou' || this.estadoAtual.fase !== 'editando') return;
    this.trocarEnvio(chave, { estado: 'enviando', erro: undefined });
    await this.enfileirar(envio);
  };

  desistir = (chave: string): void => {
    if (this.estadoAtual.envios.find((item) => item.chave === chave)?.estado !== 'falhou') return;
    this.esquecer(chave);
    this.mudar({ envios: this.estadoAtual.envios.filter((item) => item.chave !== chave) });
  };

  continuarComoCorrecao = (): void => {
    const { fase, campos, registro, envios } = this.estadoAtual;
    if (fase !== 'publicadaFora' || envios.some((envio) => envio.estado === 'enviando')) return;
    this.modoAtual = 'correcao';
    this.tentativaId = this.novoId();
    for (const { chave } of envios) this.esquecer(chave);
    this.mudar({
      fase: 'editando', envios: [], validar: false, alterado: true,
      campos: { ...campos, data: registro!.data, incompletas: { nascimento: campos.incompletas?.nascimento } },
      aviso: 'Agora é uma correção da avaliação publicada: ela passa a ter o que está no formulário. A data da medição não muda e não entram fotos novas.',
    });
  };

  private valido(): boolean {
    if (!errosDoFormulario(this.estadoAtual.campos).length && montarDados(this.estadoAtual.campos)) return true;
    this.mudar({ validar: true });
    return false;
  }

  private async buscarNoServidor(): Promise<Avaliacao | undefined> {
    return (await this.opcoes.api.listar(this.opcoes.vinculoId)).find((item) => item.id === this.id);
  }

  private concluir(registro: Avaliacao, aviso: string): void {
    this.mudar({ registro, fase: 'concluida', alterado: false, aviso, erro: null });
  }

  /** Publicada por outro caminho: o que ainda não foi salvo continua na tela. */
  private publicadaFora(registro: Avaliacao, aviso: string): void {
    const { fase, alterado, descartado, campos } = this.estadoAtual;
    if (fase === 'concluida' || fase === 'publicadaFora') return;
    if (!alterado && !descartado) return this.concluir(registro, aviso);
    this.mudar({
      registro, fase: 'publicadaFora', alterado: true, erro: null, aviso: null,
      campos: alterado ? campos : descartado!, descartado: alterado ? descartado : null,
    });
  }

  /** O servidor tem outra coisa: a versão dele vem para a tela e a daqui fica para recuperar. */
  private ceder(atual: Avaliacao): false {
    if (atual.publicadaEm) {
      this.publicadaFora(atual, 'Esta avaliação já foi publicada em outro aparelho. Nada foi gravado por cima.');
    } else {
      const { registro, campos } = this.estadoAtual;
      this.mudar({
        registro: comFotos(atual, registro?.fotos), campos: iniciarFormulario(atual), descartado: campos,
        fase: 'editando', alterado: false,
        erro: 'O rascunho mudou em outro aparelho. A versão do servidor foi carregada e nada foi gravado por cima.',
      });
    }
    return false;
  }

  /**
   * Grava informando a versão de que a edição partiu; a API recusa (409) se o rascunho já mudou.
   * Se o que está lá é algo que esta tela conhece (uma gravação cuja resposta se perdeu), segue dali.
   */
  private async gravar(repetindo = false): Promise<boolean> {
    const { api, vinculoId } = this.opcoes;
    const { campos, registro } = this.estadoAtual;
    const dados = montarDados(campos)!;
    const conhecidos = [registro && assinatura(registro), this.tentado, assinatura(dados)];
    const conhecido = (atual: Avaliacao) => !atual.publicadaEm && conhecidos.includes(assinatura(atual));
    const adotar = (atual: Avaliacao) => this.mudar({ registro: comFotos(atual, this.estadoAtual.registro?.fotos) });
    try {
      // Primeira gravação sem resposta: não há versão para mandar, então é preciso olhar antes.
      if (!registro && this.tentado) {
        const atual = await this.buscarNoServidor();
        if (atual && !conhecido(atual)) return this.ceder(atual);
        if (atual) adotar(atual);
      }
      this.tentado = assinatura(dados);
      // O servidor pode gravar a composição mesmo que a resposta se perca: esvaziar depois tem de apagar.
      if (dados.composicao) this.mudar({ campos: { ...campos, tinhaComposicao: true } });
      const versao = this.estadoAtual.registro?.versaoDoRascunho;
      const salva = await api.salvar(vinculoId, this.id, versao === undefined ? dados : { ...dados, versaoDoRascunho: versao });
      this.mudar({
        registro: comFotos(salva, this.estadoAtual.registro?.fotos), alterado: false, salvoEm: new Date(),
        validar: false, descartado: null,
      });
      return true;
    } catch (erro) {
      if (ehConflito(erro)) {
        const atual = await this.buscarNoServidor().catch(() => undefined);
        if (atual && !repetindo && conhecido(atual)) {
          adotar(atual);
          return this.gravar(true);
        }
        if (atual) return this.ceder(atual);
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
    const { registro, alterado } = this.estadoAtual;
    // Sem mudanças, publica direto a versão que está na tela.
    if ((!registro || alterado || registro.versaoDoRascunho === undefined) && !(await this.gravar())) return;
    const salva = this.estadoAtual.registro!;
    try {
      const publicada = await this.opcoes.api.publicar(this.opcoes.vinculoId, this.id, salva.versaoDoRascunho);
      this.concluir(publicada, avisoDaPublicada(publicada, salva));
    } catch (erro) {
      const atual = await this.buscarNoServidor().catch(() => undefined);
      if (atual?.publicadaEm) return this.concluir(atual, avisoDaPublicada(atual, salva));
      if (ehConflito(erro) && atual) {
        if (assinatura(atual) !== assinatura(salva)) return void this.ceder(atual);
        return this.mudar({
          registro: comFotos(atual, salva.fotos), fase: 'editando',
          erro: 'O rascunho foi salvo de novo em outro aparelho, sem mudar o conteúdo. Publique outra vez.',
        });
      }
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
      this.concluir(corrigida, 'Avaliação corrigida. O aluno verá o aviso na próxima consulta.');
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

  private esquecer(chave: string): void {
    this.arquivos.delete(chave);
    this.preparadas.delete(chave);
  }

  /** Uma foto por vez: decodificar várias juntas pode esgotar a memória da aba. */
  private enfileirar(envio: Envio): Promise<void> {
    const vez = this.fila.then(() => this.enviarFoto(envio));
    this.fila = vez.catch(() => {});
    return vez;
  }

  private async enviarFoto({ chave, pose }: Envio): Promise<void> {
    const { api, vinculoId, preparar = prepararFoto } = this.opcoes;
    if (this.estadoAtual.registro?.publicadaEm) return this.trocarEnvio(chave, { estado: 'falhou', erro: SEM_MAIS_FOTOS });
    try {
      let foto = this.preparadas.get(chave);
      if (!foto) {
        foto = await preparar(this.arquivos.get(chave)!);
        this.preparadas.set(chave, foto);
        this.arquivos.delete(chave);
      }
      const { id } = await api.anexarFoto(vinculoId, this.id, foto, pose);
      this.esquecer(chave);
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
      if (atual?.publicadaEm) this.publicadaFora(atual, SEM_MAIS_FOTOS);
    }
  }

  private trocarEnvio(chave: string, mudanca: Partial<Envio>): void {
    this.mudar({ envios: this.estadoAtual.envios.map((item) => (item.chave === chave ? { ...item, ...mudanca } : item)) });
  }

  private mudar(mudanca: Partial<EstadoDaEdicao>): void {
    const [ocupada, pendente] = [this.ocupada, this.pendente];
    this.estadoAtual = { ...this.estadoAtual, ...mudanca };
    if (ocupada !== this.ocupada) this.avisos.aoEnviar?.(this.ocupada);
    if (pendente !== this.pendente) this.avisos.aoMudarPendencia?.(this.pendente);
    for (const ouvinte of this.ouvintes) ouvinte();
  }
}
