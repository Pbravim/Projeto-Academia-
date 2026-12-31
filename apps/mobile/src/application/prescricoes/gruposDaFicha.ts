import type { ExercicioDePrescricao } from '@academia/contracts';

type Item = Pick<ExercicioDePrescricao, 'tipo' | 'recomendacao'>;

/** Só exercício de repetições entra em bi-set, tri-set ou circuito: a tela de grupo da sessão não registra tempo. */
export function podeEntrarEmGrupo(tipo: ExercicioDePrescricao['tipo']): boolean {
  return tipo === 'reps_load' || tipo === 'reps_only';
}

/**
 * Grupo de cada exercício da ficha, na ordem dela: 1, 2, 3… para cada trecho contínuo de dois ou
 * mais exercícios de repetições com o mesmo `grupo`; `undefined` para quem fica solto. É a única
 * leitura de grupo do app: resumo da ficha, editor do personal e sessão do aluno partem daqui.
 */
export function gruposDaFicha(exercicios: readonly Item[]): (number | undefined)[] {
  const chave = (indice: number) => {
    const item = exercicios[indice];
    return item && podeEntrarEmGrupo(item.tipo) ? item.recomendacao?.grupo : undefined;
  };
  const grupos: (number | undefined)[] = [];
  let proximo = 0;
  exercicios.forEach((_, indice) => {
    const grupo = chave(indice);
    if (grupo === undefined) return;
    if (chave(indice - 1) === grupo) grupos[indice] = grupos[indice - 1];
    else if (chave(indice + 1) === grupo) grupos[indice] = ++proximo;
  });
  return Array.from({ length: exercicios.length }, (_, indice) => grupos[indice]);
}
