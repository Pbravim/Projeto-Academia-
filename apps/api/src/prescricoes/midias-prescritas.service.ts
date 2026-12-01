import { createHash } from 'node:crypto';

import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';

import { PilotoProfissionalService } from '../piloto-profissional/piloto-profissional.service';
import { PrismaService } from '../prisma/prisma.service';

import { PrescricoesService } from './prescricoes.service';

export const LIMITE_MIDIA_PRESCRITA = 20 * 1024 * 1024;

@Injectable()
export class MidiasPrescritasService {
  constructor(private readonly prisma: PrismaService, private readonly piloto: PilotoProfissionalService,
    private readonly prescricoes: PrescricoesService) {}

  async armazenar(personalId: string, exercicioId: string, arquivo?: { buffer: Buffer }) {
    if (!arquivo?.buffer.length || arquivo.buffer.length > LIMITE_MIDIA_PRESCRITA) {
      throw new BadRequestException('Envie uma mídia de até 20 MiB.');
    }
    const conteudo = arquivo.buffer;
    const tipo = tipoDaMidia(conteudo);
    const hash = createHash('sha256').update(conteudo).digest('hex');
    return this.prisma.$transaction(async (tx) => {
      await this.piloto.exigirAtendimento(personalId, tx);
      const exercicio = await tx.exercise.findFirst({
        where: { id: exercicioId, isCustom: true, userId: personalId, deletedAt: null }, select: { id: true },
      });
      if (!exercicio) throw new NotFoundException('Exercício próprio não encontrado.');
      const chave = { personalId, exercicioId, hash };
      await tx.midiaExercicioPrescrito.createMany({ data: { ...chave, tipo, conteudo }, skipDuplicates: true });
      return tx.midiaExercicioPrescrito.findUniqueOrThrow({
        where: { personalId_exercicioId_hash: chave }, select: { id: true },
      });
    });
  }

  abrir(contaId: string, prescricaoId: string, versao: number, exercicioId: string) {
    return this.prescricoes.comLeitura(contaId, prescricaoId, async (tx) => {
      const exercicio = await tx.exercicioPrescrito.findUnique({
        where: { prescricaoId_versao_exercicioId: { prescricaoId, versao, exercicioId } },
        select: { midiaUrl: true, midia: { select: { tipo: true, conteudo: true } } },
      });
      if (exercicio?.midia) return exercicio.midia;
      if (exercicio?.midiaUrl) return { url: exercicio.midiaUrl };
      throw new NotFoundException('Mídia da ficha não encontrada.');
    });
  }
}

function tipoDaMidia(buffer: Buffer) {
  if (buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (/^GIF8[79]a$/.test(buffer.toString('ascii', 0, 6))) return 'image/gif';
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (buffer.length >= 16 && buffer.toString('ascii', 4, 8) === 'ftyp') {
    const marca = buffer.toString('ascii', 8, 12);
    if (marca === 'qt  ') return 'video/quicktime';
    if (/^(isom|iso[2-9]|mp4[12]|avc1|M4V )$/.test(marca)) return 'video/mp4';
  }
  throw new BadRequestException('Use uma imagem JPEG, PNG, GIF ou WebP, ou um vídeo MP4 ou MOV.');
}
