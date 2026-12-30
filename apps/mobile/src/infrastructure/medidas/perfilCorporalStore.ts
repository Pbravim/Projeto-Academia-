import type { PerfilCorporal } from '../../domain/medidas/gorduraCorporal';

interface Armazenamento {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

const SEXO = 'perfil.sexo';
const NASCIMENTO = 'perfil.nascimento';

/** Sexo e data de nascimento do aluno, guardados no aparelho; servem ao cálculo do percentual de gordura. */
export function criarPerfilCorporalStore(armazenamento: Armazenamento) {
  return {
    async ler(): Promise<PerfilCorporal | null> {
      const [sexo, nascimento] = await Promise.all([armazenamento.getItem(SEXO), armazenamento.getItem(NASCIMENTO)]);
      if ((sexo !== 'masculino' && sexo !== 'feminino') || !nascimento || !/^\d{4}-\d{2}-\d{2}$/.test(nascimento)) return null;
      return { sexo, nascimento };
    },
    async salvar(perfil: PerfilCorporal): Promise<void> {
      await armazenamento.setItem(SEXO, perfil.sexo);
      await armazenamento.setItem(NASCIMENTO, perfil.nascimento);
    },
  };
}
