import {
  type CallHandler, type ExecutionContext, HttpException, HttpStatus, Inject, Injectable, type NestInterceptor,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import { finalize, type Observable } from 'rxjs';

/** O que o interceptor usa da resposta HTTP (express). */
interface RespostaHttp {
  setHeader(nome: string, valor: string): void;
  once(evento: 'finish' | 'close', ouvinte: () => void): void;
  readonly destroyed?: boolean;
  readonly closed?: boolean;
}

export const ANEXOS_SIMULTANEOS = Symbol('ANEXOS_SIMULTANEOS');
/** Segundos sugeridos ao cliente quando o processo está no limite de anexos em curso. */
export const ESPERA_ANEXOS_OCUPADOS_S = 5;

/**
 * Limites das transferências de arquivo binário (anexos do chat, fotos de avaliação e foto concedida por item).
 *
 * Cada upload ou download de 20 MB de anexo do chat custa ~40–55 MB de pico de RSS (multer + partes no Prisma, medido em
 * 2026-12-10); a foto de avaliação usa as mesmas partes desde a #122 (ver docs/avaliacoes-fotos.md).
 * `CHAT_ANEXOS_SIMULTANEOS` limita quantas rodam ao mesmo tempo no processo, somando chat e fotos (padrão 6). A exportação
 * dos dados da conta divide o mesmo limite, ocupando mais de uma vaga (ver `conta/limite-exportacao.ts`). O nome da
 * variável ficou o da #100, que a criou.
 *
 * O semáforo é um só porque o recurso protegido, a memória do processo, é um só. Decisão do usuário em 2026-12-11:
 * instâncias por área só multiplicariam o teto. Se uma rota passar a mandar o binário direto ao armazenamento (URL
 * pré-assinada, tus etc.), basta tirar dela o `SemaforoAnexosInterceptor`. Se passar a usar streaming sem buffer,
 * reavalie a capacidade padrão, porque o custo por transferência cai.
 */
export function anexosSimultaneosDoAmbiente(valor = process.env.CHAT_ANEXOS_SIMULTANEOS): number {
  if (valor === undefined || valor === '') return 6;
  const capacidade = Number(valor);
  if (!Number.isInteger(capacidade) || capacidade < 1) throw new Error('CHAT_ANEXOS_SIMULTANEOS deve ser um inteiro positivo.');
  return capacidade;
}

/** Transferências de anexo (envio ou download) em curso ao mesmo tempo por conta. */
export const ANEXOS_SIMULTANEOS_POR_CONTA = 1;

export type EntradaAnexo = { sair: () => void } | { recusa: 'conta' | 'processo' };

/**
 * Semáforo sem fila, com duas vagas: uma da conta (no máximo 1 transferência em curso, para uma
 * conta lenta não ocupar o processo todo) e uma do processo. Quem não entra é recusado na hora,
 * com Retry-After. Uma fila reteria a conexão (e o corpo chegando) por mais tempo, e o app já
 * trata 429/5xx como falha transitória, reenviando com a mesma tentativaId — o envio continua
 * idempotente.
 */
@Injectable()
export class SemaforoAnexos {
  private emCurso = 0;
  private readonly porConta = new Map<string, number>();

  constructor(@Inject(ANEXOS_SIMULTANEOS) private readonly capacidade: number) {}

  get ocupados() { return this.emCurso; }

  emCursoDa(conta: string) { return this.porConta.get(conta) ?? 0; }

  /**
   * A recusa da conta vem antes e não toca na vaga do processo. `vagas`: quanto do processo o trabalho ocupa; com uma
   * capacidade menor que isso, ele ocupa o processo inteiro em vez de nunca entrar.
   */
  tentarEntrar(conta: string, vagas = 1): EntradaAnexo {
    const ocupa = Math.min(vagas, this.capacidade);
    if (this.emCursoDa(conta) >= ANEXOS_SIMULTANEOS_POR_CONTA) return { recusa: 'conta' };
    if (this.emCurso + ocupa > this.capacidade) return { recusa: 'processo' };
    this.emCurso += ocupa;
    this.porConta.set(conta, this.emCursoDa(conta) + 1);
    let liberado = false;
    return {
      sair: () => {
        if (liberado) return;
        liberado = true;
        this.emCurso -= ocupa;
        const restantes = this.emCursoDa(conta) - 1;
        if (restantes > 0) this.porConta.set(conta, restantes);
        else this.porConta.delete(conta);
      },
    };
  }
}

/**
 * Entra no semáforo antes do multer ler o corpo e só sai quando o handler terminou (finalize)
 * E a resposta fechou (finish/close): cobre o envio do binário no download e o cliente que
 * aborta depois de mandar o corpo, enquanto o serviço ainda grava. O Nest não cancela o handler
 * quando a conexão cai (espera o observable até o fim), então o finalize sempre chega.
 */
@Injectable()
export class SemaforoAnexosInterceptor implements NestInterceptor {
  constructor(protected readonly semaforo: SemaforoAnexos) {}

  protected entrar(conta: string): EntradaAnexo {
    return this.semaforo.tentarEntrar(conta);
  }

  protected recusar(recusa: 'conta' | 'processo'): HttpException {
    return recusaDeAnexo(recusa);
  }

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const resposta = http.getResponse<RespostaHttp>();
    const entrada = this.entrar(contaDoPedido(http.getRequest()));
    if ('recusa' in entrada) {
      resposta.setHeader('Retry-After', String(ESPERA_ANEXOS_OCUPADOS_S));
      throw this.recusar(entrada.recusa);
    }
    const fimDoHandler = depoisDeDois(entrada.sair);
    const fimDaResposta = umaVez(fimDoHandler);
    resposta.once('finish', fimDaResposta);
    resposta.once('close', fimDaResposta);
    // O cliente pode ter caído durante os guards, que consultam o banco: o `close` já passou e não vem de novo. Só a
    // resposta diz isso; o pedido também fica `destroyed` quando o corpo termina de ser lido.
    if (resposta.destroyed || resposta.closed) fimDaResposta();
    return next.handle().pipe(finalize(umaVez(fimDoHandler)));
  }
}

function contaDoPedido(pedido: Record<string, unknown>) {
  const conta = (pedido.user as { id?: string } | undefined)?.id;
  return conta ? `conta:${conta}` : `ip:${String(pedido.ip)}`;
}

function recusaDeAnexo(recusa: 'conta' | 'processo') {
  return recusa === 'conta'
    ? new HttpException({ statusCode: 429, code: 'ANEXO_EM_CURSO_NA_CONTA', message: 'Já há um anexo em transferência nesta conta.' }, HttpStatus.TOO_MANY_REQUESTS)
    : new ServiceUnavailableException({ code: 'ANEXOS_OCUPADOS', message: 'Muitos anexos em transferência. Tente de novo em instantes.' });
}

function umaVez(acao: () => void) {
  let feito = false;
  return () => { if (!feito) { feito = true; acao(); } };
}

function depoisDeDois(acao: () => void) {
  let faltam = 2;
  return () => { faltam -= 1; if (faltam === 0) acao(); };
}

/**
 * Throttle por conta autenticada (o JwtAuthGuard da classe roda antes e preenche `user`).
 * O armazenamento é o padrão do ThrottlerModule: em memória, por processo. Com N instâncias da
 * API o limite efetivo vira N vezes o configurado; com mais de uma instância, trocar por um
 * storage compartilhado (ex.: Redis), assim como o semáforo acima, que também é por processo.
 */
@Injectable()
export class ThrottlePorContaGuard extends ThrottlerGuard {
  protected override async getTracker(req: Record<string, unknown>): Promise<string> {
    const conta = (req.user as { id?: string } | undefined)?.id;
    return conta ? `conta:${conta}` : String(req.ip);
  }
}

/** Fotos de avaliação (#92) e foto concedida por item (#95): por conta e por rota, na janela de 1 minuto. */
export const LIMITE_ENVIOS_FOTO_POR_MINUTO = 20;
export const LIMITE_DOWNLOADS_FOTO_POR_MINUTO = 60;
