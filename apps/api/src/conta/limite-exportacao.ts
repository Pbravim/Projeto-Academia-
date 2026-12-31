import { HttpException, HttpStatus, Injectable, ServiceUnavailableException } from '@nestjs/common';

import { SemaforoAnexosInterceptor } from '../transferencias-binarias/limites-transferencia';

/**
 * Uma exportação de conta grande (2.000 sessões, 56.000 séries) soma cerca de 300 MB ao processo, contra ~50 MB de um
 * anexo. Ela sai do mesmo orçamento de memória, ocupando três das seis vagas: no máximo duas ao mesmo tempo, e menos
 * quando há arquivos em transferência. Por conta, uma de cada vez.
 */
@Injectable()
export class SemaforoExportacaoInterceptor extends SemaforoAnexosInterceptor {
  protected override readonly vagas = 3;

  protected override recusar(recusa: 'conta' | 'processo') {
    return recusa === 'conta'
      ? new HttpException(
        { statusCode: 429, code: 'EXPORTACAO_EM_CURSO', message: 'Já há uma exportação ou um arquivo em transferência nesta conta.' },
        HttpStatus.TOO_MANY_REQUESTS,
      )
      : new ServiceUnavailableException({ code: 'EXPORTACOES_OCUPADAS', message: 'Muitas exportações ou arquivos em transferência. Tente de novo em instantes.' });
  }
}
