import type { SQLiteDatabaseClient } from './SQLiteDatabaseClient';

/**
 * Tabelas com dados pessoais do aluno, do pai para o filho (as chaves estrangeiras seguem esta
 * ordem): peso, medidas e as sessões de treino com seus exercícios, séries e degraus.
 */
export const TABELAS_POR_CONTA = [
  'registros_peso', 'medidas_corporais', 'sessao_treinos', 'sessao_exercicios', 'series_registradas', 'serie_segmentos',
] as const;

/** Ajustes do aparelho que também são do aluno: sexo e nascimento, usados no percentual de gordura. */
export const AJUSTES_POR_CONTA = ['perfil.sexo', 'perfil.nascimento'] as const;

/** De quem são os dados nas tabelas em uso; `''` = de ninguém (registrados sem conta). */
export const CHAVE_DO_DONO = 'dados.dono';

interface Armazenamento {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

const espelho = (tabela: string) => `guardado_${tabela}`;
const citar = (colunas: string[]) => colunas.map((coluna) => `"${coluna}"`).join(', ');

/**
 * Separa os dados pessoais por conta num aparelho que mais de uma pessoa usa.
 *
 * As tabelas em uso guardam só os registros de quem está usando o app agora. Quando a conta muda,
 * os registros de quem saiu vão para tabelas-espelho (`guardado_*`), marcados com a conta, e os de
 * quem entrou voltam delas. Nenhuma consulta do app precisa filtrar por conta: o que não é de quem
 * está usando simplesmente não está nas tabelas em uso.
 *
 * Regras:
 * - sem conta, valem os registros feitos sem conta;
 * - quem entra adota os registros feitos sem conta e recebe de volta os seus;
 * - quem sai (ou troca de conta) tem os registros guardados, com as pendências de envio intactas.
 */
export class SQLiteDadosPorConta {
  private fila: Promise<unknown> = Promise.resolve();

  constructor(private readonly db: SQLiteDatabaseClient, private readonly ajustes: Armazenamento) {}

  /**
   * Deixa as tabelas em uso com os dados de `conta` (`null` = sem conta). Devolve `true` quando
   * algo mudou de lugar. Chamadas simultâneas rodam uma depois da outra.
   */
  acertar(conta: string | null): Promise<boolean> {
    const rodada = this.fila.then(() => this.trocar(conta ?? ''));
    this.fila = rodada.catch(() => undefined);
    return rodada;
  }

  private async trocar(conta: string): Promise<boolean> {
    const dono = await this.ajustes.getItem(CHAVE_DO_DONO);
    // Primeira vez depois da atualização: o que já está no aparelho fica com quem está usando agora.
    // `'-'` marca "aparelho sem conta": o ajuste vazio é lido como ausente.
    if (dono === null || dono === '') {
      await this.ajustes.setItem(CHAVE_DO_DONO, conta || '-');
      return false;
    }
    const atual = dono === '-' ? '' : dono;
    if (atual === conta) return false;
    // Tudo ou nada: uma falha no meio não pode deixar registros em dois lugares nem em nenhum.
    await this.db.withTransaction(async () => {
      // Registros feitos sem conta ficam onde estão e passam a ser de quem entrou; os de outra conta saem.
      if (atual) await this.guardar(atual);
      if (conta) await this.devolver(conta);
      await this.ajustes.setItem(CHAVE_DO_DONO, conta || '-');
    });
    return true;
  }

  private async colunas(tabela: string): Promise<string[]> {
    return (await this.db.getAll<{ name: string }>(`PRAGMA table_info(${tabela})`)).map((coluna) => coluna.name);
  }

  /** O espelho acompanha a tabela: coluna criada por uma migração posterior é acrescentada aqui. */
  private async prepararEspelho(tabela: string): Promise<string[]> {
    await this.db.exec(`CREATE TABLE IF NOT EXISTS ${espelho(tabela)} (conta_id TEXT NOT NULL)`);
    const colunas = await this.colunas(tabela);
    const existentes = new Set(await this.colunas(espelho(tabela)));
    for (const coluna of colunas) {
      if (!existentes.has(coluna)) await this.db.exec(`ALTER TABLE ${espelho(tabela)} ADD COLUMN "${coluna}"`);
    }
    return colunas;
  }

  private async guardar(conta: string): Promise<void> {
    for (const tabela of TABELAS_POR_CONTA) {
      const colunas = citar(await this.prepararEspelho(tabela));
      await this.db.run(`INSERT INTO ${espelho(tabela)} (conta_id, ${colunas}) SELECT ?, ${colunas} FROM ${tabela}`, [conta]);
    }
    // Filho antes do pai, por causa das chaves estrangeiras.
    for (const tabela of [...TABELAS_POR_CONTA].reverse()) await this.db.exec(`DELETE FROM ${tabela}`);
    for (const chave of AJUSTES_POR_CONTA) {
      await this.ajustes.setItem(`${chave}@${conta}`, (await this.ajustes.getItem(chave)) ?? '');
      await this.ajustes.setItem(chave, '');
    }
  }

  private async devolver(conta: string): Promise<void> {
    for (const tabela of TABELAS_POR_CONTA) {
      const guardadas = new Set(await this.colunas(espelho(tabela)));
      if (!guardadas.size) continue;
      // Só as colunas que existem dos dois lados; o que a tabela ganhou depois fica com o valor padrão.
      const colunas = citar((await this.colunas(tabela)).filter((coluna) => guardadas.has(coluna)));
      // Um registro que já está em uso (adotado ou vindo do backup) prevalece sobre o guardado.
      await this.db.run(`INSERT OR IGNORE INTO ${tabela} (${colunas}) SELECT ${colunas} FROM ${espelho(tabela)} WHERE conta_id = ?`, [conta]);
    }
    for (const tabela of TABELAS_POR_CONTA) {
      if ((await this.colunas(espelho(tabela))).length) await this.db.run(`DELETE FROM ${espelho(tabela)} WHERE conta_id = ?`, [conta]);
    }
    for (const chave of AJUSTES_POR_CONTA) {
      const guardado = await this.ajustes.getItem(`${chave}@${conta}`);
      // O perfil guardado da conta vale mais que o preenchido sem conta.
      if (guardado) await this.ajustes.setItem(chave, guardado);
      await this.ajustes.setItem(`${chave}@${conta}`, '');
    }
  }
}
