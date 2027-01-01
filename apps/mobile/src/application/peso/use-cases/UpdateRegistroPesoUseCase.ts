import { RegistroPeso, type RegistroPesoPrimitives } from '../../../domain/peso/entities/RegistroPeso';
import { DataFuturaError } from '../../../domain/peso/errors/DataFuturaError';
import { RegistroPesoNotFoundError } from '../../../domain/peso/errors/RegistroPesoNotFoundError';
import type { RegistroPesoRepository } from '../../../domain/peso/repositories/RegistroPesoRepository';

export interface UpdateRegistroPesoInput {
  id: string;
  pesoKg: number;
  dataRegistro: Date;
  observacao?: string | null;
}

interface UpdateRegistroPesoUseCaseDependencies {
  registroPesoRepository: RegistroPesoRepository;
  now: () => Date;
}

/** Corrige peso, data e observação de um registro existente, mantendo o id (o sync leva a mudança). */
export class UpdateRegistroPesoUseCase {
  constructor(private readonly dependencies: UpdateRegistroPesoUseCaseDependencies) {}

  /**
   * @throws {RegistroPesoNotFoundError} registro inexistente ou apagado
   * @throws {PesoValidationError} pesoKg nao e positivo ou e NaN
   * @throws {DataFuturaError} dataRegistro depois de agora
   */
  async execute(input: UpdateRegistroPesoInput): Promise<RegistroPesoPrimitives> {
    const existente = await this.dependencies.registroPesoRepository.findById(input.id);
    if (!existente) throw new RegistroPesoNotFoundError(input.id);
    if (input.dataRegistro.getTime() > this.dependencies.now().getTime()) throw new DataFuturaError();

    const registro = RegistroPeso.create({
      id: input.id,
      pesoKg: input.pesoKg,
      dataRegistro: input.dataRegistro,
      observacao: input.observacao,
    });
    await this.dependencies.registroPesoRepository.save(registro);
    return registro.toPrimitives();
  }
}
