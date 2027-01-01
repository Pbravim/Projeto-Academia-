import type { ExercicioDePrescricao, PrescricaoRecebida, RegistroExercicioPrescrito, SessaoPrescritaRecebida } from '@academia/contracts';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';
import { falhaDeRede } from '../../shared/utils/falhaDeRede';
import { AuthApiError } from '../auth/AuthApiClient';

import { type PrescricoesApi, PrescricoesApiError } from './PrescricoesApi';
import type { SessaoPrescritaLocal, SQLitePrescricoesLocais } from './SQLitePrescricoesLocais';

type Api = Pick<PrescricoesApi, 'recebidas' | 'consultar' | 'historico' | 'iniciar' | 'sincronizar'>;
type ApiDaConta = Api & Partial<Pick<PrescricoesApi, 'arquivar' | 'midia'>>;
type Ouvinte = (sessao: SessaoPrescritaLocal) => void;
type OuvinteAvisos = (fichas: PrescricaoRecebida[]) => void;
/** Grupos musculares por id de exercício da ficha, pelo catálogo do aparelho. */
type GruposDosExercicios = (contaId: string, exercicios: ExercicioDePrescricao[]) => Promise<Map<string, string[]>>;

/** O que o aparelho sabe de uma ficha e a API não manda. */
export interface DetalheLocalDaFicha {
  /** Do mais para o menos trabalhado na ficha. */
  grupos: string[];
  ultimoTreino: string | null;
  noPlano: boolean;
}

/** Na primeira listagem da conta neste aparelho, só a publicada há pouco é novidade: as outras já eram conhecidas em outro. */
const PRAZO_DA_NOVIDADE_MS = 14 * 24 * 60 * 60_000;

export class PrescricoesOffline {
  private emCurso: Promise<void> | undefined;
  private readonly ouvintes = new Set<Ouvinte>();
  private readonly ouvintesAvisos = new Set<OuvinteAvisos>();
  private readonly ouvintesFichas = new Set<() => void>();

  constructor(
    private readonly locais: SQLitePrescricoesLocais,
    private readonly contaAtual: () => string | null,
    private readonly apiDaConta: (contaId: string) => ApiDaConta,
    private readonly agora: () => number = Date.now,
    private readonly registrarErro: (erro: unknown) => void = () => {},
    private readonly gruposDosExercicios: GruposDosExercicios = async () => new Map(),
  ) {}

  async recebidas() {
    const contaId = this.conta();
    const fichas = await consultarRede(() => this.apiDaConta(contaId).recebidas());
    if (fichas) {
      const primeiraCarga = !await this.locais.jaListou(contaId);
      for (const ficha of fichas) await this.guardarFicha(contaId, ficha, this.ehNova(ficha, primeiraCarga) ? 0 : ficha.versao, primeiraCarga);
      if (primeiraCarga) await this.locais.marcarListagem(contaId);
      await this.publicarAvisos(contaId);
      return this.locais.recebidas(contaId);
    }
    const salvas = await this.locais.recebidas(contaId);
    if (salvas.length) return salvas;
    throw new PrescricoesApiError(503);
  }

  async detalhesLocais(fichas: PrescricaoRecebida[]): Promise<Record<string, DetalheLocalDaFicha>> {
    const contaId = this.conta();
    const [treinos, noPlano, grupos] = await Promise.all([
      this.locais.ultimosTreinos(contaId), this.locais.fichasNoPlano(contaId),
      this.gruposDosExercicios(contaId, fichas.flatMap(({ exercicios }) => exercicios)),
    ]);
    return Object.fromEntries(fichas.map(({ id, exercicios }) => [id, {
      grupos: porFrequencia(exercicios.flatMap((exercicio) => grupos.get(exercicio.id) ?? [])),
      ultimoTreino: treinos.get(id) ?? null,
      noPlano: noPlano.has(id),
    }]));
  }

  async consultar(id: string) {
    const contaId = this.conta();
    const ficha = await consultarRede(() => this.apiDaConta(contaId).consultar(id));
    // Quem consulta está abrindo a ficha: a que ainda não estava no aparelho já entra como vista.
    if (ficha) await this.guardarFicha(contaId, ficha, ficha.versao, true);
    return this.fichaLocal(contaId, id);
  }

  async historico(id: string) {
    const contaId = this.conta();
    const sessoes = await consultarRede(() => this.apiDaConta(contaId).historico(id));
    for (const sessao of sessoes ?? []) {
      this.conferirAluno(contaId, sessao.ficha);
      await this.locais.guardarHistorico(contaId, sessao);
    }
    return this.locais.historico(contaId, id);
  }

  /** Há ficha recebida por esta conta guardada no aparelho? Não usa a rede. */
  async temLocais() {
    const contaId = this.contaAtual();
    return contaId ? this.locais.temFichasParaAtualizar(contaId) : false;
  }

  /** `temPersonal`: com vínculo ativo, consulta mesmo sem ficha guardada, para a primeira também ser anunciada. */
  async verificarAvisos(temPersonal = false) {
    const contaId = this.contaAtual();
    if (!contaId) return;
    try {
      if (!(temPersonal || await this.locais.temFichasParaAtualizar(contaId)) || this.contaAtual() !== contaId) return;
      await this.recebidas();
    } catch (erro) {
      if (!redeIndisponivel(erro) && !(erro instanceof NotAuthenticatedError)) this.registrarErro(erro);
    }
  }

  async avisos() { return this.locais.avisos(this.conta()); }

  acompanharAvisos(ouvinte: OuvinteAvisos) {
    this.ouvintesAvisos.add(ouvinte);
    return () => { this.ouvintesAvisos.delete(ouvinte); };
  }

  acompanharFichas(ouvinte: () => void) {
    this.ouvintesFichas.add(ouvinte);
    return () => { this.ouvintesFichas.delete(ouvinte); };
  }

  async lerAviso(ficha: PrescricaoRecebida) {
    const contaId = this.conta();
    this.conferirAluno(contaId, ficha);
    if (await this.locais.lerAviso(contaId, ficha)) await this.publicarAvisos(contaId);
  }

  async arquivar(id: string, arquivada: boolean) {
    const contaId = this.conta();
    const api = this.apiDaConta(contaId);
    if (!api.arquivar) throw new PrescricoesApiError(503);
    const resposta = await api.arquivar(id, arquivada);
    // Quem arquiva aqui já viu a ficha; sem isso, ela contaria como nova arquivada em outro aparelho.
    const vista = await this.locais.ficha(contaId, id);
    if (vista) await this.locais.lerAviso(contaId, vista);
    await this.guardarFicha(contaId, resposta);
    return this.fichaLocal(contaId, id);
  }

  async midia(id: string, versao: number, exercicioId: string) {
    const contaId = this.conta();
    const api = this.apiDaConta(contaId);
    if (!api.midia) throw new PrescricoesApiError(503);
    const resultado = await api.midia(id, versao, exercicioId);
    if (this.contaAtual() !== contaId) throw new NotAuthenticatedError();
    return resultado;
  }

  async iniciar(prescricaoId: string, id: string): Promise<SessaoPrescritaLocal> {
    const contaId = this.conta();
    const ficha = await this.consultar(prescricaoId);
    this.conferirAluno(contaId, ficha);
    if (ficha.arquivada || ficha.retiradaEm) throw new PrescricoesApiError(409);
    await this.locais.iniciar(contaId, {
      id, ficha, iniciadaEm: new Date(this.agora()).toISOString(), concluidaEm: null, registros: [],
    });
    const sessao = await this.locais.sessao(contaId, id);
    if (!sessao || sessao.ficha.id !== prescricaoId) throw new PrescricoesApiError(409);
    void this.sincronizar();
    return sessao;
  }

  /**
   * Descarta as sessões da ficha que ficaram abertas no aparelho (sessão cancelada
   * ou finalizada sem séries). Só uma sessão aberta por ficha é aceita, então uma
   * esquecida impediria a seguinte; elas não têm registro a perder.
   */
  async descartarAbertas(prescricaoId: string): Promise<void> {
    await this.locais.descartarAbertas(this.conta(), prescricaoId);
  }

  /** Sessões prescritas da conta ainda sem resumo; vazio sem conta. */
  async abertas(): Promise<SessaoPrescritaLocal[]> {
    const contaId = this.contaAtual();
    return contaId ? this.locais.abertas(contaId) : [];
  }

  /** A sessão prescrita guardada no aparelho com este id; `null` sem conta ou se não existe. */
  async sessaoLocal(id: string): Promise<SessaoPrescritaLocal | null> {
    const contaId = this.contaAtual();
    return contaId ? this.locais.sessao(contaId, id) : null;
  }

  /** `fim` é a hora em que a sessão acabou; sem ele, vale agora. */
  async concluir(id: string, registros: RegistroExercicioPrescrito[], fim?: string): Promise<SessaoPrescritaLocal> {
    const contaId = this.conta();
    const sessao = await this.locais.sessao(contaId, id);
    if (!sessao) throw new PrescricoesApiError(404);
    const { ficha, iniciadaEm } = sessao;
    const fimMs = fim ? Date.parse(fim) : NaN;
    const concluidaEm = new Date(Math.max(Number.isFinite(fimMs) ? fimMs : this.agora(), Date.parse(iniciadaEm))).toISOString();
    await this.locais.concluir(contaId, { id, ficha, iniciadaEm, concluidaEm, registros });
    const salva = await this.locais.sessao(contaId, id);
    if (!salva?.concluidaEm) throw new PrescricoesApiError(409);
    void this.sincronizar();
    return salva;
  }

  acompanharSincronizacao(ouvinte: Ouvinte) {
    this.ouvintes.add(ouvinte);
    return () => { this.ouvintes.delete(ouvinte); };
  }

  sincronizar(): Promise<void> {
    if (this.emCurso) return this.emCurso;
    const contaId = this.contaAtual();
    if (!contaId) return Promise.resolve();
    this.emCurso = this.enviarPendentes(contaId)
      .catch(this.registrarErro)
      .finally(() => { this.emCurso = undefined; });
    return this.emCurso;
  }

  private async enviarPendentes(contaId: string) {
    const api = this.apiDaConta(contaId);
    for (const linha of await this.locais.pendentes(contaId)) {
      if (this.contaAtual() !== contaId) return;
      const sessao = JSON.parse(linha.sessao) as SessaoPrescritaRecebida;
      const { id, ficha, iniciadaEm, concluidaEm, registros } = sessao;
      const inicio = { versao: ficha.versao, iniciadaEm };
      let confirmada: SessaoPrescritaRecebida;
      try {
        confirmada = concluidaEm
          ? await api.sincronizar(ficha.id, { id, ...inicio, concluidaEm, registros })
          : await api.iniciar(ficha.id, id, inicio);
      } catch (erro) {
        if (this.contaAtual() !== contaId || redeIndisponivel(erro) || erro instanceof NotAuthenticatedError) return;
        if (erro instanceof PrescricoesApiError && erro.status === 409 && !concluidaEm) continue;
        this.notificar(contaId, await this.locais.confirmar(contaId, linha, sessao, 'erro'));
        continue;
      }
      this.conferirAluno(contaId, confirmada.ficha);
      this.notificar(contaId, await this.locais.confirmar(contaId, linha, confirmada, 'sincronizada'));
    }
  }

  private notificar(contaId: string, sessao: SessaoPrescritaLocal | null) {
    if (sessao && this.contaAtual() === contaId) {
      for (const ouvinte of this.ouvintes) ouvinte(sessao);
    }
  }

  private async publicarAvisos(contaId: string) {
    if (!this.ouvintesAvisos.size) return;
    const avisos = await this.locais.avisos(contaId);
    if (this.contaAtual() === contaId) {
      for (const ouvinte of this.ouvintesAvisos) ouvinte(avisos);
    }
  }

  private conta() {
    const contaId = this.contaAtual();
    if (!contaId) throw new NotAuthenticatedError();
    return contaId;
  }

  private conferirAluno(contaId: string, ficha: PrescricaoRecebida) {
    if (ficha.aluno.id !== contaId) throw new NotAuthenticatedError();
  }

  private ehNova({ arquivada, retiradaEm, publicadaEm }: PrescricaoRecebida, primeiraCarga: boolean) {
    if (arquivada || retiradaEm) return false;
    return !primeiraCarga || this.agora() - Date.parse(publicadaEm) <= PRAZO_DA_NOVIDADE_MS;
  }

  private async guardarFicha(contaId: string, ficha: PrescricaoRecebida, versaoLida?: number, retiradaLida?: boolean) {
    this.conferirAluno(contaId, ficha);
    const alterada = await this.locais.salvarFicha(contaId, ficha, versaoLida, retiradaLida);
    if (alterada && this.contaAtual() === contaId) for (const ouvinte of this.ouvintesFichas) ouvinte();
  }

  private async fichaLocal(contaId: string, id: string) {
    const ficha = await this.locais.ficha(contaId, id);
    if (!ficha) throw new PrescricoesApiError(404);
    return ficha;
  }
}

function porFrequencia(nomes: string[]) {
  const vezes = new Map<string, number>();
  for (const nome of nomes) vezes.set(nome, (vezes.get(nome) ?? 0) + 1);
  return [...vezes].sort(([, a], [, b]) => b - a).map(([nome]) => nome);
}

async function consultarRede<T>(consultar: () => Promise<T>) {
  try {
    return await consultar();
  } catch (erro) {
    if (!redeIndisponivel(erro)) throw erro;
    return null;
  }
}

function redeIndisponivel(erro: unknown) {
  if (erro instanceof PrescricoesApiError || erro instanceof AuthApiError) {
    return erro.status >= 500 || erro.status === 408 || erro.status === 429;
  }
  // Aqui quem cancela é o prazo do próprio pedido (`PrescricoesApi`).
  return falhaDeRede(erro) || (erro instanceof Error && erro.name === 'AbortError');
}
