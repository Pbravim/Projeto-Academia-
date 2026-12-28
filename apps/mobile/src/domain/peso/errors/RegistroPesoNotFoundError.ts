export class RegistroPesoNotFoundError extends Error {
  constructor(id: string) {
    super(`Registro de peso não encontrado: ${id}`);
    this.name = 'RegistroPesoNotFoundError';
  }
}
