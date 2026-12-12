import type { MotivoRevalidacaoCref, RevisarCadastroProfissional } from '@academia/contracts';
import { BadRequestException } from '@nestjs/common';
import type { CadastroProfissional } from '@prisma/client';

type Credencial = Pick<CadastroProfissional, 'estado' | 'aprovadoEm' | 'validadeCip' | 'revisaoAnualEm'>;
const calendario = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function agoraCref(): Date {
  return new Date();
}

// A hora local determina o dia civil. A meia-noite UTC só representa esse dia no campo DATE.
export function diaCivil(agora: Date): Date {
  const partes = Object.fromEntries(calendario.formatToParts(agora).map(({ type, value }) => [type, value]));
  return new Date(`${partes.year}-${partes.month}-${partes.day}T00:00:00Z`);
}

export function dataIso(dia: Date): string {
  return dia.toISOString().slice(0, 10);
}

export function temAprovacao(cadastro: Pick<Credencial, 'estado' | 'aprovadoEm'>): boolean {
  return cadastro.estado !== 'ENCERRADO' && (cadastro.estado === 'APROVADO' || Boolean(cadastro.aprovadoEm));
}

export function carteiraVigente({ validadeCip }: Pick<Credencial, 'validadeCip'>, hoje: Date): boolean {
  return Boolean(validadeCip && validadeCip >= hoje);
}

export function motivoRevalidacao(cadastro: Credencial, hoje: Date): MotivoRevalidacaoCref | undefined {
  if (!cadastro.validadeCip) return 'SEM_VALIDADE';
  if (!carteiraVigente(cadastro, hoje)) return 'VENCIMENTO';
  if (cadastro.revisaoAnualEm && cadastro.revisaoAnualEm <= hoje) return 'ANUAL';
  return undefined;
}

export function vigenciaDaDecisao({ resultado, validadeCip }: RevisarCadastroProfissional, agora: Date) {
  const hoje = diaCivil(agora);
  const validadeAnalisada = validadeCip === undefined ? null : new Date(`${validadeCip}T00:00:00Z`);
  if (validadeAnalisada && (!Number.isFinite(validadeAnalisada.getTime()) || dataIso(validadeAnalisada) !== validadeCip
    || validadeAnalisada.getUTCFullYear() < 1)) {
    throw new BadRequestException('Informe uma data de validade da CIP no formato AAAA-MM-DD.');
  }
  if (resultado === 'RECUSADO') return { validadeAnalisada, validadeCip: null, revisaoAnualEm: null };
  if (resultado !== 'APROVADO') return { validadeAnalisada };
  if (!validadeAnalisada || validadeAnalisada < hoje) {
    throw new BadRequestException('Para aprovar, informe a data de validade de uma CIP vigente.');
  }
  const revisaoAnualEm = new Date(hoje);
  revisaoAnualEm.setUTCFullYear(hoje.getUTCFullYear() + 1);
  if (revisaoAnualEm.getUTCMonth() !== hoje.getUTCMonth()) revisaoAnualEm.setUTCDate(0);
  return { validadeAnalisada, validadeCip: validadeAnalisada, revisaoAnualEm, aprovadoEm: agora };
}
