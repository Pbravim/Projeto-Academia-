import type { PrescricaoRecebida, SessaoPrescritaRecebida } from '@academia/contracts';

import type { SQLiteDatabaseClient } from '../persistence/sqlite/SQLiteDatabaseClient';

type Estado = 'sincronizada' | 'pendente' | 'erro';
interface LinhaSessao {
  sessao: string;
  estado: Estado;
}

export type SessaoPrescritaLocal = SessaoPrescritaRecebida & { sincronizacao?: Exclude<Estado, 'sincronizada'> };

function lerSessao({ sessao, estado }: LinhaSessao): SessaoPrescritaLocal {
  const dados = JSON.parse(sessao) as SessaoPrescritaRecebida;
  return estado === 'sincronizada' ? dados : { ...dados, sincronizacao: estado };
}

/** `passosParaEsquecer` apaga esta chave com a conta. */
export const chaveDaListagem = (contaId: string) => `prescricoes.listadas@${contaId}`;

export class SQLitePrescricoesLocais {
  constructor(private readonly db: SQLiteDatabaseClient) {}

  /**
   * A conta já teve a lista de fichas carregada neste aparelho? Contar as fichas guardadas não serve: abrir uma
   * direto do plano da semana guarda só ela, e as antigas da listagem seguinte pareceriam novas.
   */
  async jaListou(contaId: string) {
    return Boolean(await this.db.getFirst('SELECT 1 FROM settings WHERE key = ?', [chaveDaListagem(contaId)]));
  }

  async marcarListagem(contaId: string) {
    await this.db.run("INSERT INTO settings (key, value) VALUES (?, '1') ON CONFLICT(key) DO NOTHING", [chaveDaListagem(contaId)]);
  }

  /**
   * `versaoLida` e `retiradaLida` só valem para a ficha que ainda não está no aparelho. Versão 0 é ficha nova,
   * que o aluno ainda não abriu; com `retiradaLida`, a que já chega retirada não é anunciada.
   */
  async salvarFicha(contaId: string, ficha: PrescricaoRecebida, versaoLida = 1, retiradaLida = false) {
    const retirada = Number(Boolean(ficha.retiradaEm));
    return this.db.runWithChanges(`INSERT INTO fichas_recebidas_locais (conta_id, id, versao, estado_rev, retirada, ficha, versao_lida, retirada_lida)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (conta_id, id) DO UPDATE SET ficha = excluded.ficha, versao = excluded.versao,
        estado_rev = excluded.estado_rev, retirada = excluded.retirada
      WHERE excluded.versao >= versao AND excluded.estado_rev >= estado_rev AND excluded.ficha <> ficha`,
    [contaId, ficha.id, ficha.versao, ficha.estadoRev ?? 0, retirada, JSON.stringify(ficha), versaoLida, retiradaLida ? retirada : 0]);
  }

  async temFichasParaAtualizar(contaId: string) {
    const linha = await this.db.getFirst(`SELECT 1 FROM fichas_recebidas_locais WHERE conta_id = ?
      UNION ALL SELECT 1 FROM dias_plano_conectado WHERE conta_id = ? AND prescricao_id IS NOT NULL LIMIT 1`, [contaId, contaId]);
    return Boolean(linha);
  }

  async recebidas(contaId: string): Promise<PrescricaoRecebida[]> {
    const linhas = await this.db.getAll<{ ficha: string }>(
      'SELECT ficha FROM fichas_recebidas_locais WHERE conta_id = ?', [contaId]);
    return linhas.map(({ ficha }) => JSON.parse(ficha) as PrescricaoRecebida)
      .sort((a, b) => b.publicadaEm.localeCompare(a.publicadaEm) || a.id.localeCompare(b.id));
  }

  async ficha(contaId: string, id: string): Promise<PrescricaoRecebida | null> {
    const linha = await this.db.getFirst<{ ficha: string }>(
      'SELECT ficha FROM fichas_recebidas_locais WHERE conta_id = ? AND id = ?', [contaId, id]);
    return linha ? JSON.parse(linha.ficha) as PrescricaoRecebida : null;
  }

  /** Fim da última sessão concluída de cada ficha, pelo que está neste aparelho. */
  async ultimosTreinos(contaId: string): Promise<Map<string, string>> {
    const linhas = await this.db.getAll<{ id: string; fim: string }>(`SELECT prescricao_id AS id, MAX(concluida_em) AS fim
      FROM sessoes_prescritas_locais WHERE conta_id = ? AND concluida_em IS NOT NULL GROUP BY prescricao_id`, [contaId]);
    return new Map(linhas.map(({ id, fim }) => [id, fim]));
  }

  /** Fichas que ocupam algum dia do plano da semana em uso. */
  async fichasNoPlano(contaId: string): Promise<Set<string>> {
    const linhas = await this.db.getAll<{ id: string }>(
      'SELECT DISTINCT prescricao_id AS id FROM dias_plano_conectado WHERE conta_id = ? AND prescricao_id IS NOT NULL', [contaId]);
    return new Set(linhas.map(({ id }) => id));
  }

  /** Ficha nunca aberta e já arquivada foi resolvida em outro aparelho; a arquivada que ganha versão segue anunciada. */
  async avisos(contaId: string): Promise<PrescricaoRecebida[]> {
    const linhas = await this.db.getAll<{ ficha: string; aberta: number }>(`SELECT ficha, versao_lida > 0 AS aberta FROM fichas_recebidas_locais
      WHERE conta_id = ? AND (versao > versao_lida OR retirada > retirada_lida)`, [contaId]);
    return linhas.flatMap(({ ficha, aberta }) => {
      const recebida = JSON.parse(ficha) as PrescricaoRecebida;
      return recebida.arquivada && !aberta ? [] : [recebida];
    });
  }

  async lerAviso(contaId: string, ficha: PrescricaoRecebida) {
    const alteradas = await this.db.runWithChanges(`UPDATE fichas_recebidas_locais SET
      versao_lida = MAX(versao_lida, ?), retirada_lida = MAX(retirada_lida, ?)
      WHERE conta_id = ? AND id = ? AND (versao_lida < ? OR retirada_lida < ?)`,
    [ficha.versao, Number(Boolean(ficha.retiradaEm)), contaId, ficha.id, ficha.versao, Number(Boolean(ficha.retiradaEm))]);
    return alteradas > 0;
  }

  async sessao(contaId: string, id: string) {
    const linha = await this.db.getFirst<LinhaSessao>(
      'SELECT sessao, estado FROM sessoes_prescritas_locais WHERE conta_id = ? AND id = ?', [contaId, id]);
    return linha ? lerSessao(linha) : null;
  }

  async historico(contaId: string, id: string) {
    const linhas = await this.db.getAll<LinhaSessao>(`SELECT sessao, estado FROM sessoes_prescritas_locais
      WHERE conta_id = ? AND prescricao_id = ? ORDER BY iniciada_em DESC, id`, [contaId, id]);
    return linhas.map(lerSessao);
  }

  async pendentes(contaId: string) {
    return this.db.getAll<LinhaSessao>(`SELECT sessao, estado FROM sessoes_prescritas_locais
      WHERE conta_id = ? AND estado = 'pendente' ORDER BY concluida_em IS NULL, iniciada_em, id`, [contaId]);
  }

  async iniciar(contaId: string, sessao: SessaoPrescritaRecebida) {
    return this.db.runWithChanges(`INSERT OR IGNORE INTO sessoes_prescritas_locais
      (conta_id, id, prescricao_id, iniciada_em, concluida_em, estado, sessao)
      SELECT ?, ?, ?, ?, NULL, 'pendente', ? WHERE EXISTS (SELECT 1 FROM fichas_recebidas_locais
        WHERE conta_id = ? AND id = ? AND versao = ? AND estado_rev = ?)
      AND NOT EXISTS (SELECT 1 FROM sessoes_prescritas_locais
        WHERE conta_id = ? AND prescricao_id = ? AND concluida_em IS NULL)`,
    [contaId, sessao.id, sessao.ficha.id, sessao.iniciadaEm, JSON.stringify(sessao),
      contaId, sessao.ficha.id, sessao.ficha.versao, sessao.ficha.estadoRev ?? 0, contaId, sessao.ficha.id]);
  }

  /** Sessões da conta ainda sem resumo, de todas as fichas. */
  async abertas(contaId: string) {
    const linhas = await this.db.getAll<LinhaSessao>(`SELECT sessao, estado FROM sessoes_prescritas_locais
      WHERE conta_id = ? AND concluida_em IS NULL ORDER BY iniciada_em, id`, [contaId]);
    return linhas.map(lerSessao);
  }

  /** Apaga as sessões da ficha que ficaram abertas, sem registro nenhum. Devolve quantas. */
  async descartarAbertas(contaId: string, prescricaoId: string) {
    return this.db.runWithChanges(`DELETE FROM sessoes_prescritas_locais
      WHERE conta_id = ? AND prescricao_id = ? AND concluida_em IS NULL`, [contaId, prescricaoId]);
  }

  async concluir(contaId: string, sessao: SessaoPrescritaRecebida) {
    await this.db.run(`UPDATE sessoes_prescritas_locais SET sessao = ?, concluida_em = ?, estado = 'pendente'
      WHERE conta_id = ? AND id = ? AND concluida_em IS NULL`,
    [JSON.stringify(sessao), sessao.concluidaEm, contaId, sessao.id]);
  }

  async guardarHistorico(contaId: string, sessao: SessaoPrescritaRecebida) {
    await this.db.run(`INSERT INTO sessoes_prescritas_locais
      (conta_id, id, prescricao_id, iniciada_em, concluida_em, estado, sessao) VALUES (?, ?, ?, ?, ?, 'sincronizada', ?)
      ON CONFLICT (conta_id, id) DO UPDATE SET sessao = excluded.sessao, concluida_em = excluded.concluida_em
      WHERE estado = 'sincronizada' AND (concluida_em IS NULL OR excluded.concluida_em IS NOT NULL)`,
    [contaId, sessao.id, sessao.ficha.id, sessao.iniciadaEm, sessao.concluidaEm, JSON.stringify(sessao)]);
  }

  async confirmar(contaId: string, anterior: LinhaSessao, sessao: SessaoPrescritaRecebida, estado: Estado) {
    const alteradas = await this.db.runWithChanges(`UPDATE sessoes_prescritas_locais
      SET sessao = ?, concluida_em = ?, estado = ? WHERE conta_id = ? AND id = ? AND estado = ? AND sessao = ?`,
    [JSON.stringify(sessao), sessao.concluidaEm, estado, contaId, sessao.id, anterior.estado, anterior.sessao]);
    if (alteradas) return lerSessao({ sessao: JSON.stringify(sessao), estado });
    return null;
  }
}
