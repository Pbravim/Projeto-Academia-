import { CHAVE_LIMPEZA_PENDENTE } from '../../../application/auth/contasNoAparelho';

import { passosDasPendencias, passosParaEsquecer } from './passosParaEsquecer';
import type { SQLiteDatabaseClient } from './SQLiteDatabaseClient';
import { PASSOS_DAS_SESSOES } from './unificarFlexao';

/**
 * Tabelas com dados pessoais do aluno, do pai para o filho (as chaves estrangeiras seguem esta
 * ordem): peso, medidas e as sessões de treino com seus exercícios, séries e degraus.
 *
 * ATENÇÃO, migrações: os registros de quem não está usando o app ficam nas tabelas `guardado_*`.
 * Uma migração que corrige dados ou recria uma destas tabelas não alcança o que está guardado;
 * se o conteúdo mudar de significado, trate também o espelho.
 */
export const TABELAS_POR_CONTA = [
  'registros_peso', 'medidas_corporais', 'sessao_treinos', 'sessao_exercicios', 'series_registradas', 'serie_segmentos',
] as const;

/**
 * Ajustes do aparelho que também são da pessoa: sexo e nascimento (percentual de gordura). O nome e
 * a foto do perfil ficam em outro armazenamento e NÃO são separados por conta.
 */
export const AJUSTES_POR_CONTA = ['perfil.sexo', 'perfil.nascimento'] as const;

/** De quem são os dados nas tabelas em uso; `'-'` = de ninguém (registrados sem conta). */
export const CHAVE_DO_DONO = 'dados.dono';
const SEM_CONTA = '-';

/** A troca não conseguiu começar porque outra gravação estava em curso; vale tentar de novo depois. */
export class BancoOcupadoError extends Error {
  constructor() {
    super('dados_por_conta.banco_ocupado');
  }
}

interface Armazenamento {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

interface Coluna { name: string; notnull: number; dflt_value: string | null }

const espelho = (tabela: string) => `guardado_${tabela}`;
const nome = (coluna: string) => `"${coluna.replace(/"/g, '""')}"`;
const texto = (valor: string) => `'${valor.replace(/'/g, "''")}'`;
const transacaoAberta = (erro: unknown) => /within a transaction/i.test(String((erro as { message?: unknown })?.message ?? erro));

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
 *
 * A troca inteira vai ao banco como um único comando, de `BEGIN IMMEDIATE` a `COMMIT`: nenhuma
 * outra gravação do app entra no meio, e ou tudo muda de lugar ou nada muda.
 */
export class SQLiteDadosPorConta {
  private fila: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly db: SQLiteDatabaseClient,
    /** Os ajustes do aparelho (tabela `settings` do mesmo banco), para ler e marcar o dono. */
    private readonly ajustes: Armazenamento,
    private readonly agora: () => string = () => new Date().toISOString(),
    private readonly espera: { tentativas: number; intervaloMs: number } = { tentativas: 30, intervaloMs: 100 },
  ) {}

  /** De quem são os dados em uso: uma conta, `null` (sem conta) ou `undefined` (ainda não definido). */
  async dono(): Promise<string | null | undefined> {
    const valor = await this.ajustes.getItem(CHAVE_DO_DONO);
    if (!valor) return undefined;
    return valor === SEM_CONTA ? null : valor;
  }

  /**
   * Deixa as tabelas em uso com os dados de `conta` (`null` = sem conta). Devolve `true` quando
   * algo mudou de lugar. Chamadas simultâneas rodam uma depois da outra.
   * @throws {BancoOcupadoError} outra gravação não terminou a tempo; nada mudou.
   */
  acertar(conta: string | null): Promise<boolean> {
    const rodada = this.fila.then(() => this.trocar(conta));
    this.fila = rodada.catch(() => undefined);
    return rodada;
  }

  /**
   * Depois de importar um arquivo de banco: quem importou fica com os dados em uso que vieram
   * nele, seja de quem for a marca que o arquivo trazia.
   */
  assumir(conta: string | null): Promise<void> {
    const rodada = this.fila.then(() => this.ajustes.setItem(CHAVE_DO_DONO, conta ?? SEM_CONTA));
    this.fila = rodada.catch(() => undefined);
    return rodada;
  }

  /**
   * A conta foi excluída: apaga do aparelho tudo o que era dela, em uso ou guardado, sem tocar no que é de outra. Se os
   * dados em uso eram dela, o aparelho fica sem conta. Repetir não faz mal.
   *
   * `pendencias: false`: não mexe no que está por enviar dos treinos, planos e exercícios, porque o app já foi usado sem
   * conta depois dela. A marca do último backup fica, e o backup de outra conta descarta o pendente ao ver que mudou.
   * `soGuardados`: recusa, sem apagar nada, se os dados em uso são da conta (ela pode ter acabado de entrar de novo).
   * @throws {BancoOcupadoError} outra gravação não terminou a tempo; nada mudou.
   */
  esquecer(conta: string, email: string, { pendencias = true, soGuardados = false } = {}): Promise<void> {
    const rodada = this.fila.then(async () => {
      const emUso = await this.dono() === conta;
      if (emUso && soGuardados) throw new Error('dados_por_conta.em_uso');
      const passos = await passosParaEsquecer(this.db, conta, AJUSTES_POR_CONTA);
      if (pendencias) passos.push(...passosDasPendencias(conta, email, CHAVE_DO_DONO));
      if (emUso) {
        // Filho antes do pai, por causa das chaves estrangeiras.
        for (const tabela of [...TABELAS_POR_CONTA].reverse()) passos.push(`DELETE FROM ${tabela}`);
        for (const chave of AJUSTES_POR_CONTA) passos.push(`DELETE FROM settings WHERE key = ${texto(chave)}`);
        passos.push(this.gravarAjuste(CHAVE_DO_DONO, texto(SEM_CONTA)));
      }
      await this.executar(passos);
    });
    this.fila = rodada.catch(() => undefined);
    return rodada;
  }

  /**
   * Tira de uma cópia do arquivo do banco o que é de outras contas do aparelho, para a cópia poder
   * sair dele: os registros guardados, os ajustes guardados e as linhas de outra conta nas tabelas
   * que já são separadas por conta (fichas e sessões do personal). `caminho` é o caminho do arquivo
   * no sistema (sem `file://`); `conta` é a conta conectada, cujas linhas ficam.
   */
  async limparCopia(caminho: string, conta: string | null): Promise<void> {
    // Sobra de uma exportação que não conseguiu soltar a cópia.
    await this.db.exec('DETACH DATABASE copia').catch(() => undefined);
    await this.db.exec(`ATTACH DATABASE ${texto(caminho)} AS copia`);
    try {
      const tabelas = await this.db.getAll<{ name: string }>("SELECT name FROM copia.sqlite_master WHERE type = 'table'");
      for (const { name } of tabelas) {
        if (name.startsWith('guardado_')) {
          await this.db.exec(`DROP TABLE copia.${nome(name)}`);
        } else if ((await this.db.getAll<{ name: string }>(`PRAGMA copia.table_info(${nome(name)})`)).some((coluna) => coluna.name === 'conta_id')) {
          await this.db.run(`DELETE FROM copia.${nome(name)} WHERE conta_id IS NOT ?`, [conta]);
        }
      }
      for (const chave of AJUSTES_POR_CONTA) await this.db.run('DELETE FROM copia.settings WHERE substr(key, 1, ?) = ?', [chave.length + 1, `${chave}@`]);
      // Tem o e-mail de outras contas, e só faz sentido neste aparelho.
      await this.db.run('DELETE FROM copia.settings WHERE key = ?', [CHAVE_LIMPEZA_PENDENTE]);
      // Reescreve o arquivo: o que foi apagado (aqui e, antes, nas trocas de conta) deixa de estar
      // legível nas páginas livres.
      await this.db.exec('VACUUM copia');
    } finally {
      await this.soltarCopia();
    }
  }

  private async soltarCopia(): Promise<void> {
    for (let tentativa = 1; ; tentativa += 1) {
      try {
        await this.db.exec('DETACH DATABASE copia');
        return;
      } catch (erro) {
        if (tentativa >= this.espera.tentativas) throw erro;
        await new Promise((resolve) => setTimeout(resolve, this.espera.intervaloMs));
      }
    }
  }

  private async trocar(conta: string | null): Promise<boolean> {
    const atual = await this.dono();
    // Primeira vez depois da atualização: o que já está no aparelho fica com quem está usando agora.
    if (atual === undefined) {
      await this.ajustes.setItem(CHAVE_DO_DONO, conta ?? SEM_CONTA);
      return false;
    }
    if (atual === conta) return false;
    const passos: string[] = [];
    // Registros feitos sem conta ficam onde estão e passam a ser de quem entrou; os de outra conta saem.
    if (atual) passos.push(...await this.guardar(atual));
    if (conta) passos.push(...await this.devolver(conta, atual ? new Set(TABELAS_POR_CONTA) : new Set()));
    passos.push(this.gravarAjuste(CHAVE_DO_DONO, texto(conta ?? SEM_CONTA)));
    await this.executar(passos);
    return true;
  }

  /** Um único comando para o banco. Se outra transação estiver aberta, espera e tenta de novo, sem tocar nela. */
  private async executar(passos: string[]): Promise<void> {
    const comando = ['BEGIN IMMEDIATE', ...passos, 'COMMIT'].join(';\n');
    for (let tentativa = 1; ; tentativa += 1) {
      try {
        await this.db.exec(comando);
        return;
      } catch (erro) {
        if (!transacaoAberta(erro)) {
          // Falhou depois do BEGIN: a transação é nossa e fica aberta até ser desfeita.
          await this.db.exec('ROLLBACK').catch(() => undefined);
          throw erro;
        }
        if (tentativa >= this.espera.tentativas) throw new BancoOcupadoError();
        await new Promise((resolve) => setTimeout(resolve, this.espera.intervaloMs));
      }
    }
  }

  private gravarAjuste(chave: string, valorSql: string): string {
    return `INSERT INTO settings (key, value, updated_at, dirty) VALUES (${texto(chave)}, ${valorSql}, ${texto(this.agora())}, 1)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, dirty = 1`;
  }

  private colunas(tabela: string): Promise<Coluna[]> {
    return this.db.getAll<Coluna>(`PRAGMA table_info(${tabela})`);
  }

  private async guardar(conta: string): Promise<string[]> {
    const passos: string[] = [];
    for (const tabela of TABELAS_POR_CONTA) {
      const colunas = (await this.colunas(tabela)).map((coluna) => coluna.name);
      const existentes = new Set((await this.colunas(espelho(tabela))).map((coluna) => coluna.name));
      // O espelho acompanha a tabela: coluna criada por uma migração posterior é acrescentada aqui.
      if (!existentes.size) passos.push(`CREATE TABLE ${espelho(tabela)} (conta_id TEXT NOT NULL)`);
      for (const coluna of colunas) {
        if (!existentes.has(coluna)) passos.push(`ALTER TABLE ${espelho(tabela)} ADD COLUMN ${nome(coluna)}`);
      }
      const lista = colunas.map(nome).join(', ');
      passos.push(`INSERT INTO ${espelho(tabela)} (conta_id, ${lista}) SELECT ${texto(conta)}, ${lista} FROM ${tabela}`);
    }
    // Filho antes do pai, por causa das chaves estrangeiras.
    for (const tabela of [...TABELAS_POR_CONTA].reverse()) passos.push(`DELETE FROM ${tabela}`);
    for (const chave of AJUSTES_POR_CONTA) {
      passos.push(
        this.gravarAjuste(`${chave}@${conta}`, `COALESCE((SELECT value FROM settings WHERE key = ${texto(chave)}), '')`),
        `UPDATE settings SET value = '', updated_at = ${texto(this.agora())} WHERE key = ${texto(chave)}`,
      );
    }
    return passos;
  }

  /** `criadas`: espelhos que o mesmo comando cria antes, e que por isso ainda não existem para a consulta. */
  private async devolver(conta: string, criadas: ReadonlySet<string>): Promise<string[]> {
    const passos: string[] = [];
    const comEspelho: string[] = [];
    for (const tabela of TABELAS_POR_CONTA) {
      const colunas = await this.colunas(tabela);
      const guardadas = new Set((await this.colunas(espelho(tabela))).map((coluna) => coluna.name));
      if (!guardadas.size && !criadas.has(tabela)) continue;
      comEspelho.push(tabela);
      // Coluna que a tabela ganhou depois de o registro ser guardado volta com o valor padrão dela.
      const destino = colunas.map((coluna) => nome(coluna.name)).join(', ');
      const origem = colunas.map((coluna) => {
        if (!guardadas.has(coluna.name) && !criadas.has(tabela)) return coluna.dflt_value ?? 'NULL';
        return coluna.notnull && coluna.dflt_value !== null ? `COALESCE(${nome(coluna.name)}, ${coluna.dflt_value})` : nome(coluna.name);
      }).join(', ');
      // Um registro que já está em uso (adotado ou vindo do backup) prevalece sobre o guardado; qualquer
      // outra recusa do banco derruba a troca inteira, em vez de sumir com o registro.
      passos.push(`INSERT INTO ${tabela} (${destino}) SELECT ${origem} FROM ${espelho(tabela)} WHERE conta_id = ${texto(conta)} ON CONFLICT(id) DO NOTHING`);
    }
    // O guardado antes da junção dos dois IDs da flexão ainda cita o antigo.
    passos.push(...PASSOS_DAS_SESSOES);
    for (const tabela of comEspelho) passos.push(`DELETE FROM ${espelho(tabela)} WHERE conta_id = ${texto(conta)}`);
    for (const chave of AJUSTES_POR_CONTA) {
      const guardado = `${chave}@${conta}`;
      // O perfil guardado da conta vale mais que o preenchido sem conta.
      passos.push(
        `INSERT INTO settings (key, value, updated_at, dirty)
        SELECT ${texto(chave)}, value, ${texto(this.agora())}, 1 FROM settings WHERE key = ${texto(guardado)} AND value <> ''
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, dirty = 1`,
        `DELETE FROM settings WHERE key = ${texto(guardado)}`,
      );
    }
    return passos;
  }
}
