import { AppState } from 'react-native';

import { AuthSession, NotAuthenticatedError } from '../application/auth/AuthSession';
import { criarBuscaAutenticada } from '../application/auth/buscaAutenticada';
import { criarContaNaNuvem } from '../application/auth/contaNaNuvem';
import { criarDadosDaConta, DadosDeOutraContaError } from '../application/auth/dadosDaConta';
import { criarAvaliacoesDoPersonal } from '../application/avaliacoes/AvaliacoesDoPersonal';
import { ArquivarSessaoUseCase } from '../application/dashboard/use-cases/ArquivarSessaoUseCase';
import { DeletarSessaoUseCase } from '../application/dashboard/use-cases/DeletarSessaoUseCase';
import { DesarquivarSessaoUseCase } from '../application/dashboard/use-cases/DesarquivarSessaoUseCase';
import { ExportarBancoUseCase } from '../application/dashboard/use-cases/ExportarBancoUseCase';
import { ExportarHistoricoUseCase } from '../application/dashboard/use-cases/ExportarHistoricoUseCase';
import { GetDashboardStatsUseCase } from '../application/dashboard/use-cases/GetDashboardStatsUseCase';
import { GetTreinoEvolucaoUseCase } from '../application/dashboard/use-cases/GetTreinoEvolucaoUseCase';
import { ImportarBancoUseCase } from '../application/dashboard/use-cases/ImportarBancoUseCase';
import { ResetHistoricoUseCase } from '../application/dashboard/use-cases/ResetHistoricoUseCase';
import { BaixarMidiaExercicioUseCase } from '../application/exercises/use-cases/BaixarMidiaExercicioUseCase';
import { BaixarMidiasTreinoUseCase } from '../application/exercises/use-cases/BaixarMidiasTreinoUseCase';
import { BaixarTodasMidiasUseCase } from '../application/exercises/use-cases/BaixarTodasMidiasUseCase';
import { CreateExerciseUseCase } from '../application/exercises/use-cases/CreateExerciseUseCase';
import { DeleteExerciseUseCase } from '../application/exercises/use-cases/DeleteExerciseUseCase';
import { ListExercisesUseCase } from '../application/exercises/use-cases/ListExercisesUseCase';
import { UpdateExerciseUseCase } from '../application/exercises/use-cases/UpdateExerciseUseCase';
import { GetHistoricoAnteriorDaSessaoUseCase } from '../application/historico/use-cases/GetHistoricoAnteriorDaSessaoUseCase';
import { GetHistoricoExercicioUseCase } from '../application/historico/use-cases/GetHistoricoExercicioUseCase';
import { GetUltimaExecucaoValidaUseCase } from '../application/historico/use-cases/GetUltimaExecucaoValidaUseCase';
import { GetUltimasExecucoesValidasUseCase } from '../application/historico/use-cases/GetUltimasExecucoesValidasUseCase';
import { DeleteRegistroPesoUseCase } from '../application/peso/use-cases/DeleteRegistroPesoUseCase';
import { ListRegistrosPesoUseCase } from '../application/peso/use-cases/ListRegistrosPesoUseCase';
import { RegistrarPesoUseCase } from '../application/peso/use-cases/RegistrarPesoUseCase';
import { UpdateRegistroPesoUseCase } from '../application/peso/use-cases/UpdateRegistroPesoUseCase';
import { PlanosPrescritos } from '../application/plano/PlanosPrescritos';
import { PropostasPlano } from '../application/plano/PropostasPlano';
import { RecusasDoEnvioDoRelatorio } from '../application/plano/RecusasDoEnvioDoRelatorio';
import { umPorVez } from '../application/plano/umPorVez';
import { AplicarBlocoDoDiaUseCase } from '../application/plano/use-cases/AplicarBlocoDoDiaUseCase';
import { EnviarRelatorioDoCicloUseCase } from '../application/plano/use-cases/EnviarRelatorioDoCicloUseCase';
import { GerarRelatorioDoCicloUseCase } from '../application/plano/use-cases/GerarRelatorioDoCicloUseCase';
import { GetPlanoSemanalUseCase } from '../application/plano/use-cases/GetPlanoSemanalUseCase';
import { SalvarPlanoUseCase } from '../application/plano/use-cases/SalvarPlanoUseCase';
import { SetDiaDoBlocoUseCase } from '../application/plano/use-cases/SetDiaDoBlocoUseCase';
import { SetDiaPlanoUseCase } from '../application/plano/use-cases/SetDiaPlanoUseCase';
import { EnviarSessaoPrescritaUseCase } from '../application/prescricoes/EnviarSessaoPrescritaUseCase';
import { gruposMuscularesDoCatalogo } from '../application/prescricoes/gruposMuscularesDoCatalogo';
import { IniciarSessaoPrescritaUseCase } from '../application/prescricoes/IniciarSessaoPrescritaUseCase';
import { ModelosPrescricao } from '../application/prescricoes/ModelosPrescricao';
import { criarSituacaoDoPersonal } from '../application/prescricoes/SituacaoDoPersonal';
import { AddExercicioASessaoUseCase } from '../application/sessoes/use-cases/AddExercicioASessaoUseCase';
import { AdicionarExerciciosAoTreinoUseCase } from '../application/sessoes/use-cases/AdicionarExerciciosAoTreinoUseCase';
import { CancelarSessaoUseCase } from '../application/sessoes/use-cases/CancelarSessaoUseCase';
import { DeleteSerieUseCase } from '../application/sessoes/use-cases/DeleteSerieUseCase';
import { FinalizarSessaoUseCase } from '../application/sessoes/use-cases/FinalizarSessaoUseCase';
import { GetDecisaoFinalizacaoUseCase } from '../application/sessoes/use-cases/GetDecisaoFinalizacaoUseCase';
import { GetSessaoAtivaUseCase } from '../application/sessoes/use-cases/GetSessaoAtivaUseCase';
import { GetSessaoDetalheUseCase } from '../application/sessoes/use-cases/GetSessaoDetalheUseCase';
import { IniciarSessaoLivreUseCase } from '../application/sessoes/use-cases/IniciarSessaoLivreUseCase';
import { IniciarSessaoUseCase } from '../application/sessoes/use-cases/IniciarSessaoUseCase';
import { RegistrarSegmentoUseCase } from '../application/sessoes/use-cases/RegistrarSegmentoUseCase';
import { RegistrarSerieUseCase } from '../application/sessoes/use-cases/RegistrarSerieUseCase';
import { RemoverSegmentoUseCase } from '../application/sessoes/use-cases/RemoverSegmentoUseCase';
import { RestaurarSerieUseCase } from '../application/sessoes/use-cases/RestaurarSerieUseCase';
import { SalvarSessaoComoTreinoUseCase } from '../application/sessoes/use-cases/SalvarSessaoComoTreinoUseCase';
import { SubstituirExercicioSessaoUseCase } from '../application/sessoes/use-cases/SubstituirExercicioSessaoUseCase';
import { SugerirProgressaoUseCase } from '../application/sessoes/use-cases/SugerirProgressaoUseCase';
import { SugerirSubstitutosUseCase } from '../application/sessoes/use-cases/SugerirSubstitutosUseCase';
import { SugerirTreinoUseCase } from '../application/sessoes/use-cases/SugerirTreinoUseCase';
import { ToggleExercicioRealizadoUseCase } from '../application/sessoes/use-cases/ToggleExercicioRealizadoUseCase';
import { UpdateSerieUseCase } from '../application/sessoes/use-cases/UpdateSerieUseCase';
import { BackupSyncService } from '../application/sync/BackupSyncService';
import { CodigosTreino } from '../application/treinos/CodigosTreino';
import { AddExercicioAoTreinoUseCase } from '../application/treinos/use-cases/AddExercicioAoTreinoUseCase';
import { ConfirmarImportacaoTreinoUseCase } from '../application/treinos/use-cases/ConfirmarImportacaoTreinoUseCase';
import { CreateTreinoUseCase } from '../application/treinos/use-cases/CreateTreinoUseCase';
import { DeleteTreinoUseCase } from '../application/treinos/use-cases/DeleteTreinoUseCase';
import { DesfazerRemocaoDoTreinoUseCase } from '../application/treinos/use-cases/DesfazerRemocaoDoTreinoUseCase';
import { DuplicarTreinoUseCase } from '../application/treinos/use-cases/DuplicarTreinoUseCase';
import { ExportarTreinoUseCase } from '../application/treinos/use-cases/ExportarTreinoUseCase';
import { ImportarTreinoUseCase } from '../application/treinos/use-cases/ImportarTreinoUseCase';
import { ListTreinoExerciciosUseCase } from '../application/treinos/use-cases/ListTreinoExerciciosUseCase';
import { ListTreinosUseCase } from '../application/treinos/use-cases/ListTreinosUseCase';
import { RemoveExercicioDoTreinoUseCase } from '../application/treinos/use-cases/RemoveExercicioDoTreinoUseCase';
import { ReordenarExerciciosUseCase } from '../application/treinos/use-cases/ReordenarExerciciosUseCase';
import { SetTreinoArquivadoUseCase } from '../application/treinos/use-cases/SetTreinoArquivadoUseCase';
import { UpdateTreinoUseCase } from '../application/treinos/use-cases/UpdateTreinoUseCase';
import { API_BASE_URL } from '../config/apiConfig';
import type { SessaoExercicioPrimitives } from '../domain/sessoes/entities/SessaoExercicio';
import type { MetodoExercicio } from '../domain/treinos/entities/TreinoExercicio';
import { repetirEmPrimeiroPlano } from '../infrastructure/app/repetirEmPrimeiroPlano';
import { AssinaturaProfissionalApi } from '../infrastructure/assinatura-profissional/AssinaturaProfissionalApi';
import { ReducaoCapacidadeApi } from '../infrastructure/assinatura-profissional/ReducaoCapacidadeApi';
import { AuthApiClient } from '../infrastructure/auth/AuthApiClient';
import { EmailVerificationApiClient } from '../infrastructure/auth/EmailVerificationApiClient';
import { SecureTokenStore } from '../infrastructure/auth/SecureTokenStore';
import { AvaliacoesApi } from '../infrastructure/avaliacoes/AvaliacoesApi';
import { CadastroProfissionalApi } from '../infrastructure/cadastro-profissional/CadastroProfissionalApi';
import { ChatAcompanhamentoApi } from '../infrastructure/chat-acompanhamento/ChatAcompanhamentoApi';
import { ChatPushNotifications } from '../infrastructure/chat-acompanhamento/ChatPushNotifications';
import { ExpoAnexosChatLocais, iniciarLimpezaAnexosChat } from '../infrastructure/chat-acompanhamento/ExpoAnexosChatLocais';
import { criarArquivosDaConta } from '../infrastructure/conta/arquivosDaConta';
import { ConviteAcompanhamentoApi } from '../infrastructure/convites-acompanhamento/ConviteAcompanhamentoApi';
import { CotaProfissionalIaApi } from '../infrastructure/cota-profissional-ia/CotaProfissionalIaApi';
import { SqliteDashboardRepository } from '../infrastructure/dashboard/SqliteDashboardRepository';
import { SqliteHistoricoExportRepository } from '../infrastructure/dashboard/SqliteHistoricoExportRepository';
import { ExerciseSeedLoader, type SeedFile } from '../infrastructure/exercises/ExerciseSeedLoader';
import { ExpoMediaFileCleanup } from '../infrastructure/exercises/ExpoMediaFileCleanup';
import { gerarThumbMidia } from '../infrastructure/exercises/gerarThumbMidia';
import { discoDeMidias } from '../infrastructure/exercises/midiaProvisoria';
import abdomeJson from '../infrastructure/exercises/seeds/abdome.json';
import alongamentoEstaticoJson from '../infrastructure/exercises/seeds/alongamento_estatico.json';
import aquecimentoDinamicoJson from '../infrastructure/exercises/seeds/aquecimento_dinamico.json';
import bicepsJson from '../infrastructure/exercises/seeds/biceps.json';
import cardioHiitFuncionalJson from '../infrastructure/exercises/seeds/cardio_hiit_funcional.json';
import cardioSteadyStateJson from '../infrastructure/exercises/seeds/cardio_steady_state.json';
import costasPullHorizontalJson from '../infrastructure/exercises/seeds/costas_pull_horizontal.json';
import costasPullVerticalJson from '../infrastructure/exercises/seeds/costas_pull_vertical.json';
import forcaElasticoFuncionalJson from '../infrastructure/exercises/seeds/forca_elastico_funcional.json';
import forcaKettlebellJson from '../infrastructure/exercises/seeds/forca_kettlebell.json';
import forcaLandmineJson from '../infrastructure/exercises/seeds/forca_landmine.json';
import forcaMaquinasEspecializadasJson from '../infrastructure/exercises/seeds/forca_maquinas_especializadas.json';
import forcaSuspensionTrainerJson from '../infrastructure/exercises/seeds/forca_suspension_trainer.json';
import mobilidadeInferiorJson from '../infrastructure/exercises/seeds/mobilidade_inferior.json';
import mobilidadeSuperiorColunaJson from '../infrastructure/exercises/seeds/mobilidade_superior_coluna.json';
import ombrosLateralJson from '../infrastructure/exercises/seeds/ombros_lateral.json';
import ombrosPressJson from '../infrastructure/exercises/seeds/ombros_press.json';
import panturrilhaJson from '../infrastructure/exercises/seeds/panturrilha.json';
import peitoFlyJson from '../infrastructure/exercises/seeds/peito_fly.json';
import peitoPressJson from '../infrastructure/exercises/seeds/peito_press.json';
import posteriorGluteosJson from '../infrastructure/exercises/seeds/posterior_gluteos.json';
import quadricepsJson from '../infrastructure/exercises/seeds/quadriceps.json';
import reabilitacaoLombarCoreJson from '../infrastructure/exercises/seeds/reabilitacao_lombar_core.json';
import reabilitacaoOmbroCotoveloJson from '../infrastructure/exercises/seeds/reabilitacao_ombro_cotovelo.json';
import reabilitacaoQuadrilJoelhoJson from '../infrastructure/exercises/seeds/reabilitacao_quadril_joelho.json';
import tricepsOverheadJson from '../infrastructure/exercises/seeds/triceps_overhead.json';
import tricepsPushDownJson from '../infrastructure/exercises/seeds/triceps_push_down.json';
import { SQLiteAvisosExercicioRenomeado } from '../infrastructure/exercises/SQLiteAvisosExercicioRenomeado';
import { SQLiteExerciseAlternativeSyncRepository } from '../infrastructure/exercises/SQLiteExerciseAlternativeSyncRepository';
import { SQLiteExerciseRepository } from '../infrastructure/exercises/SQLiteExerciseRepository';
import { ExpoFotosDeProgresso } from '../infrastructure/fotos/ExpoFotosDeProgresso';
import { SQLiteHistoricoRepository } from '../infrastructure/historico/SQLiteHistoricoRepository';
import { AvaliacaoTreinoIaApi } from '../infrastructure/ia-treino/AvaliacaoTreinoIaApi';
import { GeracaoTreinoIaApi } from '../infrastructure/ia-treino/GeracaoTreinoIaApi';
import { ConsoleAppLogger } from '../infrastructure/logging/AppLogger';
import { criarPerfilCorporalStore } from '../infrastructure/medidas/perfilCorporalStore';
import { SQLiteMedidaCorporalRepository } from '../infrastructure/medidas/SQLiteMedidaCorporalRepository';
import { CHAVE_ID_DO_BACKUP } from '../infrastructure/persistence/sqlite/passosParaEsquecer';
import { SQLiteDadosPorConta, TABELAS_POR_CONTA } from '../infrastructure/persistence/sqlite/SQLiteDadosPorConta';
import { SQLiteRegistroPesoRepository } from '../infrastructure/peso/SQLiteRegistroPesoRepository';
import { RelatoriosCicloApi, RelatoriosCicloApiError } from '../infrastructure/plano/RelatoriosCicloApi';
import { SQLitePlanoRepository } from '../infrastructure/plano/SQLitePlanoRepository';
import { SQLitePlanoSemanalRepository } from '../infrastructure/plano/SQLitePlanoSemanalRepository';
import { SQLitePlanosPrescritosLocais } from '../infrastructure/plano/SQLitePlanosPrescritosLocais';
import { SQLitePlanoSyncRepository } from '../infrastructure/plano/SQLitePlanoSyncRepository';
import { SQLiteTreinosDoCicloRepository } from '../infrastructure/plano/SQLiteTreinosDoCicloRepository';
import { localizarMidiaPropria } from '../infrastructure/prescricoes/midiaPrescritaLocal';
import { PrescricoesApi } from '../infrastructure/prescricoes/PrescricoesApi';
import { PrescricoesOffline } from '../infrastructure/prescricoes/PrescricoesOffline';
import { SQLitePrescricoesLocais } from '../infrastructure/prescricoes/SQLitePrescricoesLocais';
import { SQLiteSerieRegistradaRepository } from '../infrastructure/sessoes/SQLiteSerieRegistradaRepository';
import { SQLiteSerieSegmentoRepository } from '../infrastructure/sessoes/SQLiteSerieSegmentoRepository';
import { SQLiteSessaoExercicioRepository } from '../infrastructure/sessoes/SQLiteSessaoExercicioRepository';
import { SQLiteSessaoTreinoRepository } from '../infrastructure/sessoes/SQLiteSessaoTreinoRepository';
import { SettingsStorageAdapter } from '../infrastructure/sync/SettingsStorageAdapter';
import { SyncApiClient } from '../infrastructure/sync/SyncApiClient';
import { SYNC_CURSOR_KEY,SyncEngine } from '../infrastructure/sync/SyncEngine';
import { CodigosTreinoApi } from '../infrastructure/treinos/CodigosTreinoApi';
import { compartilharArquivoTexto } from '../infrastructure/treinos/compartilharArquivoTexto';
import { lerArquivoTexto } from '../infrastructure/treinos/lerArquivoTexto';
import { SQLiteTreinoExercicioRepository } from '../infrastructure/treinos/SQLiteTreinoExercicioRepository';
import { SQLiteTreinoRepository } from '../infrastructure/treinos/SQLiteTreinoRepository';
import { VinculoAcompanhamentoApi } from '../infrastructure/vinculos-acompanhamento/VinculoAcompanhamentoApi';
import { generateId } from '../shared/utils/generateId';
import { medidasDoPersonal, pesosDoPersonal } from '../ui/medidas/medidasDoPersonal';

import { databaseClient } from './databaseClient';
import { emTransacao, salvandoEmTransacao } from './emTransacao';

const peitoPress = peitoPressJson as SeedFile;
const peitoFly = peitoFlyJson as SeedFile;
const costasPullVertical = costasPullVerticalJson as SeedFile;
const costasPullHorizontal = costasPullHorizontalJson as SeedFile;
const ombrosPress = ombrosPressJson as SeedFile;
const ombrosLateral = ombrosLateralJson as SeedFile;
const biceps = bicepsJson as SeedFile;
const tricepsPushDown = tricepsPushDownJson as SeedFile;
const tricepsOverhead = tricepsOverheadJson as SeedFile;
const quadriceps = quadricepsJson as SeedFile;
const posteriorGluteos = posteriorGluteosJson as SeedFile;
const abdome = abdomeJson as SeedFile;
const panturrilha = panturrilhaJson as SeedFile;
const forcaKettlebell = forcaKettlebellJson as SeedFile;
const forcaLandmine = forcaLandmineJson as SeedFile;
const cardioSteadyState = cardioSteadyStateJson as SeedFile;
const cardioHiitFuncional = cardioHiitFuncionalJson as SeedFile;
const alongamentoEstatico = alongamentoEstaticoJson as SeedFile;
const aquecimentoDinamico = aquecimentoDinamicoJson as SeedFile;
const mobilidadeInferior = mobilidadeInferiorJson as SeedFile;
const mobilidadeSuperiorColuna = mobilidadeSuperiorColunaJson as SeedFile;
const reabilitacaoOmbroCotovelo = reabilitacaoOmbroCotoveloJson as SeedFile;
const reabilitacaoQuadrilJoelho = reabilitacaoQuadrilJoelhoJson as SeedFile;
const reabilitacaoLombarCore = reabilitacaoLombarCoreJson as SeedFile;
const forcaMaquinasEspecializadas = forcaMaquinasEspecializadasJson as SeedFile;
const forcaSuspensionTrainer = forcaSuspensionTrainerJson as SeedFile;
const forcaElasticoFuncional = forcaElasticoFuncionalJson as SeedFile;

const logger = new ConsoleAppLogger();

const avisosExercicioRenomeado = new SQLiteAvisosExercicioRenomeado(databaseClient);
const exerciseRepository = new SQLiteExerciseRepository(databaseClient, () => avisosExercicioRenomeado.notificar(), discoDeMidias);

const seedFiles: SeedFile[] = [
  peitoPress, peitoFly, costasPullVertical, costasPullHorizontal,
  ombrosPress, ombrosLateral, biceps, tricepsPushDown, tricepsOverhead,
  quadriceps, posteriorGluteos, abdome, panturrilha, forcaKettlebell, forcaLandmine,
  cardioSteadyState, cardioHiitFuncional, alongamentoEstatico,
  aquecimentoDinamico, mobilidadeInferior, mobilidadeSuperiorColuna,
  reabilitacaoOmbroCotovelo,
  reabilitacaoQuadrilJoelho,
  reabilitacaoLombarCore,
  forcaMaquinasEspecializadas,
  forcaSuspensionTrainer,
  forcaElasticoFuncional,
];

// Seeding the catalog upserts ~250 exercises + their alternatives — ~1500 writes serialized
// through the single SQLite connection. Doing it on EVERY launch starves the exercise screens'
// reads, making them slow to load. Skip the whole pass when nothing changed, keyed by a cheap
// signature of (schema version + total exercise count + sum of catalog_version). The schema
// version is included so a migration that rebuilds the exercises table forces a re-seed.
const SEED_SIGNATURE_KEY = '@seed/catalog-signature';

void (async () => {
  try {
    const totalExercises = seedFiles.reduce((n, f) => n + f.exercises.length, 0);
    const versionSum = seedFiles.reduce((n, f) => n + f.catalog_version, 0);
    const schemaRow = await databaseClient.getFirst<{ user_version: number }>('PRAGMA user_version');
    const signature = `${schemaRow?.user_version ?? 0}:${totalExercises}:${versionSum}`;

    if (await databaseClient.getSetting(SEED_SIGNATURE_KEY) === signature) return;

    const seedLoader = new ExerciseSeedLoader(exerciseRepository);
    // Duas fases (exercícios, depois alternativas): as alternativas têm FK para
    // exercises(id) e cruzam arquivos — carregar arquivo a arquivo viola o FK.
    // Transação única: sem ela são ~1500 auto-commits que estrangulam as
    // leituras das telas de exercício durante o seeding.
    await databaseClient.withTransaction(() => seedLoader.loadSeedFiles(seedFiles));
    avisosExercicioRenomeado.notificar();
    await databaseClient.setSetting(SEED_SIGNATURE_KEY, signature);
  } catch (e) {
    logger.error('ExerciseSeedLoader failed', e instanceof Error ? e : new Error(String(e)));
  }
})();

const treinoRepository = new SQLiteTreinoRepository(databaseClient);
const treinoExercicioRepository = new SQLiteTreinoExercicioRepository(databaseClient);
const sessaoTreinoRepository = new SQLiteSessaoTreinoRepository(databaseClient);
const sessaoExercicioRepository = new SQLiteSessaoExercicioRepository(databaseClient);
const serieRegistradaRepository = new SQLiteSerieRegistradaRepository(databaseClient);
const serieSegmentoRepository = new SQLiteSerieSegmentoRepository(databaseClient);
const historicoRepository = new SQLiteHistoricoRepository(databaseClient);
const registroPesoRepository = new SQLiteRegistroPesoRepository(databaseClient);
const medidaCorporalRepository = new SQLiteMedidaCorporalRepository(databaseClient);
const dashboardRepository = new SqliteDashboardRepository(databaseClient);
const historicoExportRepository = new SqliteHistoricoExportRepository(databaseClient);

// --- Backup & sync (opt-in, offline-first) ---
const syncStorage = new SettingsStorageAdapter(databaseClient);
// Tabelas com flag dirty que participam do push (userSettings não pusha do mobile).
const SYNC_DIRTY_TABLES = [
  'exercises', 'treinos', 'treino_exercicios', 'sessao_treinos',
  'sessao_exercicios', 'series_registradas', 'serie_segmentos', 'registros_peso', 'exercise_alternatives',
  'medidas_corporais',
] as const;
const chatPushRef: { current?: ChatPushNotifications } = {};
let sincronizarPushAoRetomar = () => {};
const authSession = new AuthSession(
  new AuthApiClient(API_BASE_URL),
  // Keychain/keystore; migra a sessão legada da tabela settings na 1ª leitura.
  new SecureTokenStore(databaseClient),
  undefined,
  undefined,
  // Logout: cursor de sync não pode sobreviver à sessão — stale, esconderia o
  // histórico da próxima conta no primeiro pull ('' = ausente, convenção settings).
  () => syncStorage.setItem(SYNC_CURSOR_KEY, ''),
  () => chatPushRef.current?.revogarAntesDoLogout() ?? Promise.resolve(),
);
/** O `fetch` dos clientes que usam a sessão: após um 401, renova o token e repete a chamada uma vez. */
const buscar = criarBuscaAutenticada(authSession);
const planoSyncRepository = new SQLitePlanoSyncRepository(databaseClient, undefined, () => authSession.accountId);
/**
 * De quem são os dados pessoais no aparelho: a conta do token; num token que não traz a conta,
 * o e-mail da sessão faz esse papel.
 */
const donoDaSessao = () => authSession.accountId ?? (authSession.email ? `email:${authSession.email.toLowerCase()}` : null);
/** A conta para a qual o backup em curso foi montado; `null` fora de um backup. */
let contaDoBackup: string | null = null;
// O que foi lido para a conta do backup só sai com o token dela: se a conta mudou no meio
// (inclusive durante uma nova tentativa), o envio é abandonado.
const syncApi = new SyncApiClient(API_BASE_URL, async () => {
  const conta = contaDoBackup;
  if (!conta || donoDaSessao() !== conta) throw new NotAuthenticatedError();
  const token = await authSession.getAccessToken();
  if (donoDaSessao() !== conta) throw new NotAuthenticatedError();
  return token;
}, buscar);
const syncEngine = new SyncEngine(
  {
    sync: async (pedido) => {
      const conta = contaDoBackup;
      if (!conta) throw new NotAuthenticatedError();
      const resposta = await contaNaNuvem.provandoQueExiste(conta, () => syncApi.sync(pedido));
      await syncStorage.setItem(CHAVE_ID_DO_BACKUP, conta);
      return resposta;
    },
  },
  syncStorage,
  exerciseRepository,
  treinoRepository,
  treinoExercicioRepository,
  sessaoTreinoRepository,
  sessaoExercicioRepository,
  serieRegistradaRepository,
  serieSegmentoRepository,
  registroPesoRepository,
  new SQLiteExerciseAlternativeSyncRepository(databaseClient),
  {
    // A resposta do servidor só é gravada se a conta do backup continua conectada e os dados em
    // uso ainda são dela; senão, registros de quem saiu cairiam nas tabelas de outra pessoa.
    withTransaction: (aplicar) => databaseClient.withTransaction(async () => {
      if (!contaDoBackup || !await dadosDaConta.saoDe(contaDoBackup)) throw new DadosDeOutraContaError();
      return aplicar();
    }),
  },
  undefined,
  {
    current: () => authSession.email,
    // Conta trocou neste device: zera os dirty herdados para nunca pushar os
    // dados da conta anterior para a conta nova.
    onSwitch: () =>
      databaseClient.withTransaction(async () => {
        // Peso, medidas e sessões ficam de fora: são separados por conta (dadosDaConta), e a
        // pendência de quem volta a entrar tem de sobreviver para ser enviada.
        for (const table of SYNC_DIRTY_TABLES) {
          if ((TABELAS_POR_CONTA as readonly string[]).includes(table)) continue;
          await databaseClient.run(`UPDATE ${table} SET dirty = 0 WHERE dirty = 1`);
        }
        await databaseClient.run('UPDATE treinos SET arquivado_dirty = 0 WHERE arquivado_dirty = 1');
        await planoSyncRepository.descartarPendencias();
      }),
  },
  planoSyncRepository,
  medidaCorporalRepository,
);
/**
 * Peso, medidas e sessões de treino em uso no aparelho são sempre os de quem está usando o app:
 * os de outra conta ficam guardados à parte e voltam quando ela entra de novo.
 */
const dadosPorConta = new SQLiteDadosPorConta(databaseClient, syncStorage);
const dadosDaConta = criarDadosDaConta({
  sessao: {
    isAuthenticated: () => authSession.isAuthenticated(),
    get accountId() { return donoDaSessao(); },
    subscribe: (ouvinte) => authSession.subscribe(ouvinte),
  },
  dados: dadosPorConta,
  registrarErro: (erro) => logger.error('dados_da_conta.acertar_failed', erro instanceof Error ? erro : new Error(String(erro))),
});
// O backup só lê e grava depois de os dados em uso serem os da conta conectada.
const backupSync = new BackupSyncService(authSession, {
  run: async () => {
    // Sem a garantia de que os dados em uso são da conta conectada, nada é lido nem enviado.
    contaDoBackup = await dadosDaConta.garantir();
    try {
      return await syncEngine.run();
    } finally {
      contaDoBackup = null;
    }
  },
});
const onTreinosSincronizados = (listener: () => void) => syncEngine.subscribeTreinos(listener);
const contaAtual = () => authSession.accountId;
chatPushRef.current = new ChatPushNotifications(API_BASE_URL, () => authSession.getAccessToken(), contaAtual, buscar);
sincronizarPushAoRetomar = () => { void chatPushRef.current?.sincronizarSePermitido(); };
authSession.subscribe(() => { void chatPushRef.current?.sincronizarSePermitido(); });
const anexosChat = new ExpoAnexosChatLocais(contaAtual);
// Anexos temporários pertencem à conta e à conversa: a partida apaga os órfãos de execuções
// interrompidas; troca de conta ou logout descarta os das outras contas.
iniciarLimpezaAnexosChat(anexosChat, authSession, (erro) => logger.error('chat.anexos_limpeza_failed', erro));
const prescricoesDaConta = (contaId: string) => new PrescricoesApi(API_BASE_URL, async () => {
  if (contaAtual() !== contaId) throw new NotAuthenticatedError();
  const token = await authSession.getAccessToken();
  if (contaAtual() !== contaId) throw new NotAuthenticatedError();
  return token;
}, buscar);
const prescricoesRecebidas = new PrescricoesOffline(
  new SQLitePrescricoesLocais(databaseClient),
  contaAtual,
  prescricoesDaConta,
  Date.now,
  (erro) => logger.error('prescricoes.sincronizacao_failed', erro instanceof Error ? erro : new Error(String(erro))),
  gruposMuscularesDoCatalogo(exerciseRepository),
);

// A ficha do personal roda como sessão normal; ao finalizar, o resumo entra na fila de envio a ele.
const enviarSessaoPrescrita = new EnviarSessaoPrescritaUseCase({
  prescricoes: prescricoesRecebidas,
  sessaoTreinoRepository,
  sessaoExercicioRepository,
  serieRegistradaRepository,
});
const iniciarSessaoPrescrita = new IniciarSessaoPrescritaUseCase({
  prescricoes: {
    iniciar: (prescricaoId, sessaoId) => prescricoesRecebidas.iniciar(prescricaoId, sessaoId),
    // Antes de descartar o que ficou aberto, envia o resumo do que já foi finalizado e não saiu.
    descartarAbertas: async (prescricaoId) => {
      await enviarSessaoPrescrita.recuperarEsquecidas();
      await prescricoesRecebidas.descartarAbertas(prescricaoId);
    },
  },
  sessaoTreinoRepository,
  sessaoExercicioRepository,
  exerciseRepository,
  idGenerator: () => generateId('sessao'),
  now: () => new Date(),
  database: databaseClient,
});

function iniciarSyncPrescricoes() {
  const sincronizar = () => {
    if (AppState.currentState !== 'active') return;
    // Primeiro o resumo de sessões finalizadas que não entrou na fila; depois, a fila.
    void enviarSessaoPrescrita.recuperarEsquecidas()
      .catch((erro) => logger.error('prescricoes.recuperacao_failed', erro instanceof Error ? erro : new Error(String(erro))))
      .then(() => prescricoesRecebidas.sincronizar());
  };
  const atualizar = () => {
    if (AppState.currentState === 'active') void prescricoesRecebidas.verificarAvisos(situacaoDoPersonal.atual().ativos.length > 0);
  };
  const retomar = () => { sincronizar(); atualizar(); };
  retomar();
  const cancelarConta = authSession.subscribe(retomar);
  const cancelarPlano = planoSemanalRepository.acompanharAplicacoes(atualizar);
  const appState = AppState.addEventListener('change', retomar);
  const timer = setInterval(sincronizar, 15_000);
  const timerAvisos = setInterval(atualizar, 60_000);
  return () => {
    cancelarConta();
    cancelarPlano();
    appState.remove();
    clearInterval(timer);
    clearInterval(timerAvisos);
  };
}
// Rehydrate any saved session at startup (fire-and-forget; UI also awaits via restore()).
// Só uma leitura que deu certo diz se há conta: falha ao ler o cofre não é "saiu da conta".
void authSession.restore().then(
  () => dadosDaConta.sessaoLida(),
  (e) => logger.error('AuthSession.restore failed', e instanceof Error ? e : new Error(String(e))),
);

// Auto-sync de foreground no nível do APP (P3 rodada 3): quando o listener
// vivia só no hook do Perfil, uma semana de treino sem abrir o Perfil = nada
// sincava. syncNow() coalesce chamadas concorrentes com o listener do hook.
AppState.addEventListener('change', (next) => {
  if (next === 'active' && authSession.isAuthenticated()) {
    void backupSync.syncNow();
    sincronizarPushAoRetomar();
  }
});

const listExercises = new ListExercisesUseCase(exerciseRepository);
const cancelarSessaoUC = emTransacao(databaseClient, new CancelarSessaoUseCase({
  sessaoTreinoRepository,
  sessaoExercicioRepository,
  serieRegistradaRepository,
}));
const baixarMidiaExercicio = new BaixarMidiaExercicioUseCase({ exerciseRepository, gerarThumb: gerarThumbMidia });
const baixarMidiasTreino = new BaixarMidiasTreinoUseCase({
  exerciseRepository,
  treinoExercicioRepository,
  baixarMidia: baixarMidiaExercicio,
});
const baixarTodasMidias = new BaixarTodasMidiasUseCase({
  exerciseRepository,
  baixarMidia: baixarMidiaExercicio,
});
const listTreinos = new ListTreinosUseCase(treinoRepository);
const planoSemanalRepository = new SQLitePlanoSemanalRepository(databaseClient, contaAtual, () => new Date().toISOString());
const planoRepository = new SQLitePlanoRepository(databaseClient);
// Fotos de progresso: só no aparelho, uma pasta por conta, fora do banco e do sync.
const fotosDeProgresso = new ExpoFotosDeProgresso(undefined, undefined, contaAtual);
const contaNaNuvem = criarContaNaNuvem({
  sessao: authSession, donoDaSessao, ajustes: syncStorage, dados: dadosPorConta, arquivos: criarArquivosDaConta(fotosDeProgresso),
  compartilhar: compartilharArquivoTexto,
  registrarErro: (erro) => logger.error('conta.limpeza_failed', erro instanceof Error ? erro : new Error(String(erro))),
});
// A limpeza interrompida é retomada quando a sessão salva é lida: a sessão de uma conta excluída sai antes de tudo.
const perfilCorporal = criarPerfilCorporalStore(syncStorage);
const propostasPlano = new PropostasPlano(contaAtual, prescricoesDaConta, planoSemanalRepository);
const planosPrescritosLocais = new SQLitePlanosPrescritosLocais(databaseClient);
// Plano em blocos do personal (P3): vira o "Meu plano" só quando o aluno pede; o plano anterior fica guardado.
const planosPrescritos = new PlanosPrescritos(
  contaAtual, prescricoesDaConta, planosPrescritosLocais, new AplicarBlocoDoDiaUseCase(planoRepository),
  (contaId) => planoSemanalRepository.avisarMudanca(contaId),
  undefined,
  // Aplicar uma versão pode mudar a data de início: a cópia do relatório do personal é atualizada.
  () => enviarRelatorioDoCicloSemEsperar(),
);

function acompanharDiasConectados(ouvinte: (contaMudou?: boolean) => void) {
  const cancelarAplicacoes = planoSemanalRepository.acompanharAplicacoes(ouvinte);
  const cancelarFichas = prescricoesRecebidas.acompanharFichas(ouvinte);
  let contaId = contaAtual();
  const cancelarConta = authSession.subscribe(() => {
    const atual = contaAtual();
    if (atual === contaId) return;
    contaId = atual;
    ouvinte(true);
  });
  return () => { cancelarAplicacoes(); cancelarFichas(); cancelarConta(); };
}

const vinculosApi = new VinculoAcompanhamentoApi(API_BASE_URL, () => authSession.getAccessToken(), buscar);
const sugerirTreino = new SugerirTreinoUseCase({ dashboardRepository, planoRepository: planoSemanalRepository });
/** Se a conta tem (ou teve) personal: decide o que do personal aparece nas abas Sessão e Treinos. */
const situacaoDoPersonal = criarSituacaoDoPersonal({
  contaAtual,
  aoMudarConta: (ouvinte) => authSession.subscribe(ouvinte),
  vinculos: () => vinculosApi.consultar('aluno'),
  temFichas: () => prescricoesRecebidas.temLocais(),
  guardado: {
    ler: () => syncStorage.getItem('personal.situacao'),
    gravar: (valor) => syncStorage.setItem('personal.situacao', valor),
  },
  registrarErro: (erro) => logger.error('personal.situacao_failed', erro instanceof Error ? erro : new Error(String(erro))),
  repetir: (consultar) => repetirEmPrimeiroPlano(consultar, 2 * 60_000),
});
const avaliacoesApi = new AvaliacoesApi(API_BASE_URL, () => authSession.getAccessToken(), buscar);
/** Avaliações publicadas pelos personais da conta: entram nos gráficos do aluno, só para leitura. */
const avaliacoesDoPersonal = criarAvaliacoesDoPersonal({
  contaAtual: () => authSession.accountId,
  vinculos: () => vinculosApi.consultar('aluno'),
  avaliacoes: (vinculoId) => avaliacoesApi.listar(vinculoId, 'aluno'),
  registrarErro: (onde, erro) => logger.error(onde, erro instanceof Error ? erro : new Error(String(erro))),
});

const gerarRelatorioDoCiclo = new GerarRelatorioDoCicloUseCase({
    planoRepository, treinosDoCiclo: new SQLiteTreinosDoCicloRepository(databaseClient),
    diasConectados: () => planoSemanalRepository.getDiasConectados(),
    diasComFichaDoBloco: async (blocoId) => {
      const contaId = contaAtual();
      return contaId ? planosPrescritosLocais.diasComFicha(contaId, blocoId) : [];
    },
    registroPesoRepository, medidaRepository: medidaCorporalRepository,
    perfil: perfilCorporal, fotos: fotosDeProgresso, now: () => new Date(),
});
const relatoriosCicloApi = new RelatoriosCicloApi(API_BASE_URL, () => authSession.getAccessToken(), buscar);
const recusasDoRelatorio = new RecusasDoEnvioDoRelatorio();
/** P5: a cópia do relatório vai ao personal que publicou o plano em uso, se o aluno ligou o compartilhamento. */
const enviarRelatorioDoCiclo = new EnviarRelatorioDoCicloUseCase({
  relatorio: gerarRelatorioDoCiclo,
  conta: contaAtual,
  planoEmUso: async () => {
    const contaId = contaAtual();
    const emUso = contaId ? (await planosPrescritosLocais.doPersonal(contaId)).find((plano) => plano.ativo) : undefined;
    // O relatório descreve os blocos: vale a versão deles, que a sincronização pode trazer antes das fichas.
    const versao = emUso?.versaoDosBlocos ?? emUso?.versao;
    return emUso && versao ? { prescritoId: emUso.prescritoId, versao } : null;
  },
  planosRecebidos: async () => {
    const contaId = contaAtual();
    return contaId ? prescricoesDaConta(contaId).planosRecebidos() : [];
  },
  api: relatoriosCicloApi,
  recusas: recusasDoRelatorio,
});
/**
 * Sem conexão ou sem conta, o envio fica para a próxima vez; nunca atrapalha a tela. Um envio por
 * vez: pedido que chega no meio de outro roda depois, para a cópia mais nova ser a última a chegar.
 */
const enviarRelatorioDoCicloSemEsperar = umPorVez(async () => {
  try {
    // O relatório leva peso e medidas: só sai se os dados em uso forem mesmo da conta conectada.
    await dadosDaConta.garantir();
    if (await enviarRelatorioDoCiclo.execute() === 'nao-cabe') logger.error('relatorio_ciclo.nao_cabe', new Error('relatório fora do que a API aceita'));
  } catch (erro) {
    // Recusa do servidor fica registrada (só o status); falha de rede é esperada e passa em silêncio.
    if (erro instanceof RelatoriosCicloApiError && erro.status >= 400 && erro.status < 500 && erro.status !== 403 && erro.status !== 404) {
      logger.error('relatorio_ciclo.envio_recusado', new Error(`status ${erro.status}`));
    }
  }
});
/** Abrir o relatório também atualiza a cópia do personal. */
const relatorioDoCicloComEnvio = {
  execute: async () => {
    const relatorio = await gerarRelatorioDoCiclo.execute();
    if (relatorio) enviarRelatorioDoCicloSemEsperar();
    return relatorio;
  },
};

export const mobileDependencies = {
  logger,
  baixarTodasMidias,

  backup: {
    session: authSession,
    cadastroProfissional: new CadastroProfissionalApi(API_BASE_URL, authSession, buscar),
    emailVerification: new EmailVerificationApiClient(API_BASE_URL, () => authSession.getAccessToken(), buscar),
    convites: new ConviteAcompanhamentoApi(API_BASE_URL, () => authSession.getAccessToken(), buscar),
    assinaturaProfissional: new AssinaturaProfissionalApi(API_BASE_URL, () => authSession.getAccessToken(), buscar),
    cotaProfissionalIa: new CotaProfissionalIaApi(API_BASE_URL, () => authSession.getAccessToken(), buscar),
    geracaoTreinoIa: new GeracaoTreinoIaApi(API_BASE_URL, () => authSession.getAccessToken(), buscar),
    avaliacaoTreinoIa: new AvaliacaoTreinoIaApi(API_BASE_URL, () => authSession.getAccessToken(), buscar),
    reducaoCapacidade: new ReducaoCapacidadeApi(API_BASE_URL, () => authSession.getAccessToken(), buscar),
    conta: contaNaNuvem,
    vinculos: vinculosApi,
    situacaoDoPersonal,
    avaliacoes: avaliacoesApi,
    relatoriosCiclo: { api: relatoriosCicloApi, aoLigar: enviarRelatorioDoCicloSemEsperar, recusas: recusasDoRelatorio },
    chat: new ChatAcompanhamentoApi(API_BASE_URL, () => authSession.getAccessToken(), buscar, chatPushRef.current, anexosChat, authSession),
    prescricoes: new PrescricoesApi(API_BASE_URL, () => authSession.getAccessToken(), buscar, async (exercicioId) => {
      const exercicio = (await exerciseRepository.findById(exercicioId))?.toPrimitives();
      return exercicio?.isCustom ? localizarMidiaPropria(exercicio.mediaLocal) : undefined;
    }),
    modelosPrescricao: new ModelosPrescricao(listTreinos, new ListTreinoExerciciosUseCase(treinoExercicioRepository), exerciseRepository),
    prescricoesRecebidas,
    sessaoNormalDaFicha: {
      iniciar: (prescricaoId: string) => iniciarSessaoPrescrita.execute(prescricaoId),
      ativaId: async () => (await sessaoTreinoRepository.findAtiva())?.toPrimitives().id ?? null,
    },
    propostasPlano,
    planosPrescritos,
    iniciarSyncPrescricoes,
    syncNow: () => backupSync.syncNow(),
    getLastResult: () => backupSync.getLastResult(),
    restore: async () => {
      await authSession.restore();
      await dadosDaConta.sessaoLida();
    },
  },

  exerciseCatalog: {
    createExercise: new CreateExerciseUseCase({
      exerciseRepository,
      idGenerator: () => generateId('exercise'),
      now: () => new Date(),
    }),
    updateExercise: new UpdateExerciseUseCase({
      exerciseRepository,
      now: () => new Date(),
    }),
    deleteExercise: new DeleteExerciseUseCase({
      exerciseRepository,
      treinoExercicioRepository,
      sessaoExercicioRepository,
      serieRegistradaRepository,
      mediaFileCleanup: new ExpoMediaFileCleanup(logger),
    }),
    listExercises,
    avisosRenomeacao: avisosExercicioRenomeado,
    getUltimasExecucoesValidas: new GetUltimasExecucoesValidasUseCase({ historicoRepository }),
    getHistoricoExercicio: new GetHistoricoExercicioUseCase({ historicoRepository }),
    exerciseRepository,
    repararMidias: () => exerciseRepository.repararArquivosLocais(),
    logger,
  },

  plano: {
    getPlanoSemanal: new GetPlanoSemanalUseCase(planoSemanalRepository),
    setDiaPlano: new SetDiaPlanoUseCase(planoSemanalRepository),
  },

  treinos: {
    codigos: {
      codigos: new CodigosTreino({
        exportarTreino: new ExportarTreinoUseCase({ treinoRepository, treinoExercicioRepository, exerciseRepository }),
        contaAtual,
        garantirConta: () => dadosDaConta.garantir(),
        api: (contaId) => new CodigosTreinoApi(API_BASE_URL, async () => {
          if (contaAtual() !== contaId) throw new NotAuthenticatedError();
          const token = await authSession.getAccessToken();
          if (contaAtual() !== contaId) throw new NotAuthenticatedError();
          return token;
        }, buscar),
      }),
      contaAtual,
      aoMudarConta: (ouvinte: () => void) => dadosDaConta.acompanhar(ouvinte),
    },
    ciclo: {
      planoRepository,
      // O plano em uso muda quando o aluno troca de plano e quando a sincronização traz a troca de outro aparelho.
      acompanharPlano: (ouvinte: () => void) => {
        const cancelar = [planoSemanalRepository.acompanharAplicacoes(ouvinte), onTreinosSincronizados(ouvinte)];
        return () => { for (const parar of cancelar) parar(); };
      },
      aplicarBlocoDoDia: new AplicarBlocoDoDiaUseCase(planoRepository),
      salvarPlano: new SalvarPlanoUseCase(planoRepository),
      relatorioDoCiclo: relatorioDoCicloComEnvio,
      setDiaDoBloco: new SetDiaDoBlocoUseCase(planoRepository, planoSemanalRepository),
    },
    plano: {
      getPlanoSemanal: new GetPlanoSemanalUseCase(planoSemanalRepository),
      setDiaPlano: new SetDiaPlanoUseCase(planoSemanalRepository),
      getDiasConectados: () => planoSemanalRepository.getDiasConectados(),
      acompanharDiasConectados,
      substituicoes: {
        propostas: propostasPlano, fichas: () => prescricoesRecebidas.recebidas(),
        porTreinoLocal: planoSemanalRepository.substituirPorTreinoLocal.bind(planoSemanalRepository),
      },
    },
    list: {
      createTreino: new CreateTreinoUseCase({
        treinoRepository,
        idGenerator: () => generateId('treino'),
        now: () => new Date(),
      }),
      listTreinos,
      setTreinoArquivado: new SetTreinoArquivadoUseCase(treinoRepository),
      onTreinosSincronizados,
      deleteTreino: new DeleteTreinoUseCase({
        treinoRepository,
        treinoExercicioRepository,
        sessaoTreinoRepository,
        sessaoExercicioRepository,
        serieRegistradaRepository,
        planoSemanalRepository,
        database: databaseClient,
      }),
      temSessaoEmAndamento: (treinoId: string) => sessaoTreinoRepository.temEmAndamentoDoTreino(treinoId),
      duplicarTreino: new DuplicarTreinoUseCase({
        treinoRepository,
        treinoExercicioRepository,
        idGenerator: () => generateId('treino'),
        now: () => new Date(),
      }),
      countExerciciosByTreino: () => treinoExercicioRepository.countAllByTreino(),
      ultimaSessaoPorTreino: async () => {
        const rows = await databaseClient.getAll<{ treino_id: string; ultima: string }>(
          `SELECT treino_id, MAX(data_hora_inicio) AS ultima FROM sessao_treinos
           WHERE status = 'finalizada' AND deleted_at IS NULL GROUP BY treino_id`,
          [],
        );
        return Object.fromEntries(rows.map((r) => [r.treino_id, r.ultima]));
      },
      importarTreino: new ImportarTreinoUseCase({ exerciseRepository }),
      confirmarImportacao: new ConfirmarImportacaoTreinoUseCase({
        createTreino: new CreateTreinoUseCase({
          treinoRepository,
          idGenerator: () => generateId('treino'),
          now: () => new Date(),
        }),
        treinoExercicioRepository,
        idGenerator: () => generateId('treino_exercicio'),
        gerarGrupoId: () => generateId('grupo'),
        database: databaseClient,
      }),
      listExercises,
      createExercise: new CreateExerciseUseCase({
        exerciseRepository,
        idGenerator: () => generateId('exercise'),
        now: () => new Date(),
      }),
      lerArquivoTexto,
      logger,
    },
    detail: {
      listTreinoExercicios: new ListTreinoExerciciosUseCase(treinoExercicioRepository),
      addExercicioAoTreino: new AddExercicioAoTreinoUseCase({
        treinoRepository,
        treinoExercicioRepository,
        exerciseRepository,
        idGenerator: () => generateId('treino_exercicio'),
        database: databaseClient,
      }),
      removeExercicioDoTreino: new RemoveExercicioDoTreinoUseCase({ treinoExercicioRepository }),
      desfazerRemocao: new DesfazerRemocaoDoTreinoUseCase({ treinoExercicioRepository, database: databaseClient }),
      reordenarExercicios: new ReordenarExerciciosUseCase({ treinoRepository, treinoExercicioRepository, database: databaseClient }),
      updateTreino: new UpdateTreinoUseCase({ treinoRepository, now: () => new Date() }),
      listExercises,
      updateRecomendacoes: (id: string, series: number | null, execucoes: number | null, cargaPadrao: number | null, tempoDescansoSegundos: number | null) =>
        treinoExercicioRepository.updateRecomendacoes(id, series, execucoes, cargaPadrao, tempoDescansoSegundos),
      updateFaixa: (id: string, execucoesMaximas: number | null, rirAlvo: number | null) =>
        treinoExercicioRepository.updateFaixa(id, execucoesMaximas, rirAlvo),
      updateMetodoGrupo: (id: string, metodo: MetodoExercicio, grupoId: string | null) =>
        treinoExercicioRepository.updateMetodoGrupo(id, metodo, grupoId),
      listAlternativas: async (exercicioId: string) => {
        const exercises = await exerciseRepository.listAlternativas(exercicioId);
        return exercises.map((e) => e.toPrimitives());
      },
      addAlternativa: (exercicioId: string, alternativaId: string) =>
        exerciseRepository.addAlternativa(exercicioId, alternativaId),
      removeAlternativa: (exercicioId: string, alternativaId: string) =>
        exerciseRepository.removeAlternativa(exercicioId, alternativaId),
      getSessaoAtiva: async () => {
        const s = await sessaoTreinoRepository.findAtiva();
        if (!s) return null;
        const p = s.toPrimitives();
        return { id: p.id, treinoNomeSnapshot: p.treinoNomeSnapshot };
      },
      cancelarSessao: (sessaoId: string) => cancelarSessaoUC.execute(sessaoId),
      exportarTreino: new ExportarTreinoUseCase({ treinoRepository, treinoExercicioRepository, exerciseRepository }),
      compartilharArquivo: compartilharArquivoTexto,
      logger,
    },
  },

  sessao: {
    getHistoricoAnterior: new GetHistoricoAnteriorDaSessaoUseCase(historicoRepository),
    feature: {
      getSessaoAtiva: new GetSessaoAtivaUseCase(sessaoTreinoRepository),
      sugerirTreino,
      hojeEhDescanso: () => sugerirTreino.hojeEhDescanso(),
      iniciarSessao: new IniciarSessaoUseCase({
        sessaoTreinoRepository,
        sessaoExercicioRepository,
        treinoRepository,
        treinoExercicioRepository,
        exerciseRepository,
        idGenerator: () => generateId('sessao'),
        now: () => new Date(),
        database: databaseClient,
      }),
      iniciarSessaoLivre: new IniciarSessaoLivreUseCase({
        sessaoTreinoRepository,
        idGenerator: () => generateId('sessao'),
        now: () => new Date(),
        database: databaseClient,
      }),
      listTreinos,
      listTreinoExercicios: new ListTreinoExerciciosUseCase(treinoExercicioRepository),
      onTreinosSincronizados,
      aoMudarConta: (ouvinte: () => void) => dadosDaConta.acompanhar(ouvinte),
      logger,
    },
    ativa: {
      getSessaoDetalhe: new GetSessaoDetalheUseCase({
        sessaoTreinoRepository,
        sessaoExercicioRepository,
        serieRegistradaRepository,
        serieSegmentoRepository,
        exerciseRepository,
      }),
      registrarSerie: new RegistrarSerieUseCase({
        sessaoTreinoRepository,
        sessaoExercicioRepository,
        serieRegistradaRepository,
        serieSegmentoRepository,
        treinoExercicioRepository,
        idGenerator: () => generateId('serie'),
        database: databaseClient,
      }),
      registrarSegmento: emTransacao(databaseClient, new RegistrarSegmentoUseCase({
        serieRegistradaRepository,
        serieSegmentoRepository,
        sessaoExercicioRepository,
        sessaoTreinoRepository,
        idGenerator: () => generateId('segmento'),
      })),
      removerSegmento: emTransacao(databaseClient, new RemoverSegmentoUseCase({
        serieSegmentoRepository,
        serieRegistradaRepository,
        sessaoExercicioRepository,
        sessaoTreinoRepository,
      })),
      deleteSerie: emTransacao(databaseClient, new DeleteSerieUseCase({ serieRegistradaRepository })),
      restaurarSerie: new RestaurarSerieUseCase({
        serieRegistradaRepository,
        serieSegmentoRepository,
        sessaoExercicioRepository,
        sessaoTreinoRepository,
        database: databaseClient,
      }),
      updateSerie: emTransacao(databaseClient, new UpdateSerieUseCase({
        serieRegistradaRepository,
        sessaoExercicioRepository,
        sessaoTreinoRepository,
      })),
      toggleExercicioRealizado: emTransacao(databaseClient, new ToggleExercicioRealizadoUseCase({
        sessaoTreinoRepository,
        sessaoExercicioRepository,
      })),
      addExercicioASessao: new AddExercicioASessaoUseCase({
        sessaoTreinoRepository,
        sessaoExercicioRepository,
        exerciseRepository,
        idGenerator: () => generateId('sessao_exercicio'),
        database: databaseClient,
      }),
      finalizarSessao: new FinalizarSessaoUseCase({
        // Só o `save`: a finalização ainda fala com a rede, e isso não pode segurar o banco.
        sessaoTreinoRepository: salvandoEmTransacao(databaseClient, sessaoTreinoRepository),
        now: () => new Date(),
        aoFinalizar: async (sessao) => {
          // O relatório do ciclo do personal acompanha o treino recém-terminado; não segura a finalização.
          enviarRelatorioDoCicloSemEsperar();
          await enviarSessaoPrescrita.execute(sessao.id);
        },
        registrarErro: (erro) => logger.error('prescricoes.envio_da_sessao_failed', erro instanceof Error ? erro : new Error(String(erro))),
      }),
      getDecisaoFinalizacao: new GetDecisaoFinalizacaoUseCase({
        sessaoTreinoRepository,
        sessaoExercicioRepository,
        treinoRepository,
        treinoExercicioRepository,
        serieRegistradaRepository,
      }),
      cancelarSessao: cancelarSessaoUC,
      atualizarMetodoSessaoExercicio: (id: string, metodo: SessaoExercicioPrimitives['metodo']) => databaseClient.withTransaction(async () => {
        const se = await sessaoExercicioRepository.findById(id);
        if (!se) return;
        await sessaoExercicioRepository.save(se.withMetodo(metodo));
      }),
      sugerirProgressao: new SugerirProgressaoUseCase({ historicoRepository }),
      sugerirSubstitutos: new SugerirSubstitutosUseCase({
        sessaoExercicioRepository,
        exerciseRepository,
        historicoRepository,
      }),
      substituirExercicio: new SubstituirExercicioSessaoUseCase({
        sessaoTreinoRepository,
        sessaoExercicioRepository,
        exerciseRepository,
        serieRegistradaRepository,
        database: databaseClient,
      }),
      listExercises,
      logger,
    },
    decisao: {
      salvarSessaoComoTreino: new SalvarSessaoComoTreinoUseCase({
        sessaoTreinoRepository,
        sessaoExercicioRepository,
        serieRegistradaRepository,
        treinoRepository,
        treinoExercicioRepository,
        idGenerator: () => generateId('treino'),
        now: () => new Date(),
        database: databaseClient,
      }),
      adicionarExerciciosAoTreino: new AdicionarExerciciosAoTreinoUseCase({
        sessaoTreinoRepository,
        sessaoExercicioRepository,
        serieRegistradaRepository,
        treinoRepository,
        treinoExercicioRepository,
        idGenerator: () => generateId('treino_exercicio'),
        database: databaseClient,
      }),
      logger,
    },
  },

  medidas: {
    repository: medidaCorporalRepository,
    perfil: perfilCorporal,
    idGenerator: () => generateId('medida'),
    now: () => new Date(),
    registrarErro: (onde: string, erro: unknown) => logger.error(onde, erro instanceof Error ? erro : new Error(String(erro))),
    doPersonal: async () => medidasDoPersonal(await avaliacoesDoPersonal.publicadas()),
    aoMudarConta: (ouvinte: () => void) => dadosDaConta.acompanhar(ouvinte),
    fotos: {
      fotos: fotosDeProgresso,
      aoMudarConta: (ouvinte: () => void) => dadosDaConta.acompanhar(ouvinte),
      now: () => new Date(),
      registrarErro: (onde: string, erro: unknown) => logger.error(onde, erro instanceof Error ? erro : new Error(String(erro))),
    },
  },

  peso: {
    registrarPeso: new RegistrarPesoUseCase({
      registroPesoRepository,
      idGenerator: () => generateId('peso'),
      now: () => new Date(),
    }),
    listRegistrosPeso: new ListRegistrosPesoUseCase(registroPesoRepository),
    pesosDoPersonal: async () => pesosDoPersonal(await avaliacoesDoPersonal.publicadas()),
    aoMudarConta: (ouvinte: () => void) => dadosDaConta.acompanhar(ouvinte),
    deleteRegistroPeso: new DeleteRegistroPesoUseCase(registroPesoRepository),
    updateRegistroPeso: new UpdateRegistroPesoUseCase({ registroPesoRepository, now: () => new Date() }),
    logger,
  },

  dashboard: {
    getDashboardStats: new GetDashboardStatsUseCase({ dashboardRepository }),
    getTreinoEvolucao: new GetTreinoEvolucaoUseCase({ dashboardRepository }),
    resetHistorico: new ResetHistoricoUseCase({ database: databaseClient }),
    exportarHistorico: new ExportarHistoricoUseCase({ historicoExportRepository }),
    exportarBanco: new ExportarBancoUseCase({ databaseClient, limparCopia: (caminho) => dadosPorConta.limparCopia(caminho, authSession.accountId) }),
    importarBanco: new ImportarBancoUseCase({
      databaseClient,
      reidentificarArquivamentoImportado: async () => {
        await treinoRepository.reidentificarArquivamentoImportado();
        // O arquivo traz a marca de quem o exportou; quem importa fica com os dados em uso dele.
        await dadosPorConta.assumir(donoDaSessao());
      },
    }),
    arquivarSessao: new ArquivarSessaoUseCase({ dashboardRepository }),
    desarquivarSessao: new DesarquivarSessaoUseCase({ dashboardRepository }),
    deletarSessao: new DeletarSessaoUseCase({ dashboardRepository }),
    logger,
  },
};
