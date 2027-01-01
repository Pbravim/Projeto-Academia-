/**
 * Vínculos em que o último envio do relatório do ciclo foi recusado porque o acompanhamento está só
 * para leitura (#150). O envio roda em segundo plano; é por aqui que o cartão do vínculo fica sabendo.
 * Vale enquanto o app está aberto: o próximo envio aprende de novo.
 */
export class RecusasDoEnvioDoRelatorio {
  private readonly recusados = new Set<string>();
  private readonly ouvintes = new Set<() => void>();

  recusado = (vinculoId: string) => this.recusados.has(vinculoId);

  registrar(vinculoId: string, recusado: boolean) {
    if (this.recusados.has(vinculoId) === recusado) return;
    if (recusado) this.recusados.add(vinculoId);
    else this.recusados.delete(vinculoId);
    this.ouvintes.forEach((avisar) => avisar());
  }

  acompanhar = (ouvinte: () => void) => {
    this.ouvintes.add(ouvinte);
    return () => { this.ouvintes.delete(ouvinte); };
  };
}
