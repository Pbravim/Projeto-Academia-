import type {
  AtualizarPlanoPrescrito, AtualizarPrescricao, PlanoPrescritoRecebido, PrescricaoRecebida, PublicarPlanoPrescrito, PublicarPrescricao,
  TipoExercicioPrescrito,
} from '@academia/contracts';

import type { Buscar } from './autorizado';
import { criarChamada } from './chamada';

export interface ExercicioDoCatalogo {
  id: string;
  nome: string;
  tipo: TipoExercicioPrescrito;
  /** Como o catálogo guarda: sem acento (`Biceps`, `Quadriceps`). */
  grupos: string[];
}

/** O que o personal monta e publica para os alunos. */
export interface ApiDePrescricoes {
  catalogo(): Promise<ExercicioDoCatalogo[]>;
  publicar(dados: PublicarPrescricao): Promise<PrescricaoRecebida>;
  atualizar(id: string, dados: AtualizarPrescricao): Promise<PrescricaoRecebida>;
  publicarPlano(dados: PublicarPlanoPrescrito): Promise<PlanoPrescritoRecebido>;
  atualizarPlano(id: string, dados: AtualizarPlanoPrescrito): Promise<PlanoPrescritoRecebido>;
}

interface ExercicioDaApi {
  id: string;
  name: string;
  groupMuscle: string;
  trackingType: string | null;
  isCustom: boolean;
  userId: string | null;
}

const PRAZO_DE_PUBLICACAO_MS = 30_000;
const TIPOS: TipoExercicioPrescrito[] = ['reps_load', 'reps_only', 'cardio', 'hold'];

/** `buscar` já deve mandar o token. */
export function criarApiDePrescricoes(baseUrl: string, buscar: Buscar): ApiDePrescricoes {
  const { json } = criarChamada(baseUrl.replace(/\/+$/, ''), buscar);
  // Com prazo: a tela não deixa sair enquanto uma publicação está sem resposta.
  const enviar = (corpo: unknown): RequestInit => ({
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo),
    signal: AbortSignal.timeout(PRAZO_DE_PUBLICACAO_MS),
  });
  return {
    // `/prescricoes/catalogo` só busca por nome e não traz o grupo muscular; `/exercises` traz.
    catalogo: async () => (await json<ExercicioDaApi[]>('/exercises'))
      // Só o catálogo global: os exercícios criados pela conta ficam fora do painel.
      .filter((item) => !item.isCustom && item.userId === null)
      .map((item) => ({
        id: item.id,
        nome: item.name,
        tipo: TIPOS.find((tipo) => tipo === item.trackingType) ?? 'reps_load',
        grupos: item.groupMuscle.split(',').map((grupo) => grupo.trim()).filter(Boolean),
      })),
    publicar: (dados) => json('/prescricoes', enviar(dados)),
    atualizar: (id, dados) => json(`/prescricoes/${encodeURIComponent(id)}/versoes`, enviar(dados)),
    publicarPlano: (dados) => json('/prescricoes/planos', enviar(dados)),
    atualizarPlano: (id, dados) => json(`/prescricoes/planos/${encodeURIComponent(id)}/versoes`, enviar(dados)),
  };
}
