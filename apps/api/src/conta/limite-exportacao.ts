import { HttpException, HttpStatus, Injectable, ServiceUnavailableException } from '@nestjs/common';

import { type EntradaAnexo, SemaforoAnexosInterceptor } from '../transferencias-binarias/limites-transferencia';

/** Vagas do orçamento de anexos que uma exportação ocupa. */
const VAGAS = 2;

/**
 * Uma exportação de conta grande (2.000 sessões, 56.000 séries) soma cerca de 300 MB ao processo, contra ~50 MB de um
 * anexo, e segura as vagas até o download acabar. Por isso roda uma de cada vez no processo, em duas das seis vagas do
 * orçamento de memória dos anexos: mesmo com um download lento, sobram quatro para fotos e anexos.
 */
@Injectable()
export class SemaforoExportacaoInterceptor extends SemaforoAnexosInterceptor {
  private emCurso = false;

  protected override entrar(conta: string): EntradaAnexo {
    const entrada = this.semaforo.tentarEntrar(conta, VAGAS);
    if ('recusa' in entrada) return entrada;
    if (this.emCurso) {
      entrada.sair();
      return { recusa: 'processo' };
    }
    this.emCurso = true;
    return { sair: () => { this.emCurso = false; entrada.sair(); } };
  }

  protected override recusar(recusa: 'conta' | 'processo') {
    return recusa === 'conta'
      ? new HttpException(
        { statusCode: 429, code: 'EXPORTACAO_EM_CURSO', message: 'Já há uma exportação ou um arquivo em transferência nesta conta.' },
        HttpStatus.TOO_MANY_REQUESTS,
      )
      : new ServiceUnavailableException({ code: 'EXPORTACOES_OCUPADAS', message: 'Outra exportação ou muitos arquivos em transferência. Tente de novo em instantes.' });
  }
}
