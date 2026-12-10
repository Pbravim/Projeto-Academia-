import { describe, expect, it, vi } from 'vitest';

import { NotAuthenticatedError } from '../../application/auth/AuthSession';

import { AnexoInvalidoError, anexoPermitido, type AnexosChatLocais, LIMITE_ANEXO_CHAT_BYTES } from './AnexosChat';
import { AnexoRecusadoError, ChatAcompanhamentoApi, ConversaEncerradaError, ConversaIndisponivelError } from './ChatAcompanhamentoApi';

const baseUrl = 'https://academia.example.test/api/v1';
const arquivo = { uri: 'file:///cache/chat-anexos/conta/vinculo/a.pdf', tipo: 'application/pdf' as const, tamanho: 10 };
const mensagem = { id: 'm1', autor: 'aluno', texto: 'Documento PDF', enviadaEm: '2026-12-10T12:00:00Z', removidaEm: null, anexo: { tipo: 'application/pdf', tamanho: 10 } };

function porta(status: number, corpo: unknown): AnexosChatLocais {
  return {
    escolher: vi.fn(), descartar: vi.fn(), abrirTemporario: vi.fn(), compartilharPdf: vi.fn(),
    transmitir: vi.fn(async ({ aoProgredir }) => { aoProgredir?.(1); return { status, corpo: JSON.stringify(corpo) }; }),
  };
}

describe('Validação local de anexos', () => {
  it('aceita só JPEG, PNG e PDF até 20.000.000 bytes', () => {
    expect(anexoPermitido('IMAGE/JPEG', 1)).toBe('image/jpeg');
    expect(anexoPermitido('image/png', LIMITE_ANEXO_CHAT_BYTES)).toBe('image/png');
    expect(anexoPermitido('application/pdf', 500)).toBe('application/pdf');
    expect(() => anexoPermitido('application/pdf', LIMITE_ANEXO_CHAT_BYTES + 1)).toThrow(new AnexoInvalidoError('tamanho'));
    expect(() => anexoPermitido('application/pdf', 0)).toThrow(AnexoInvalidoError);
    expect(() => anexoPermitido('application/pdf', null)).toThrow(AnexoInvalidoError);
    expect(() => anexoPermitido('image/heic', 10)).toThrow(new AnexoInvalidoError('tipo'));
    expect(() => anexoPermitido(undefined, 10)).toThrow(AnexoInvalidoError);
  });
});

describe('ChatAcompanhamentoApi com anexos', () => {
  it('envia multipart pela porta local com token, tentativa e progresso', async () => {
    const local = porta(200, mensagem);
    const api = new ChatAcompanhamentoApi(baseUrl, async () => 'token-de-teste', vi.fn(), undefined, local);
    const progresso = vi.fn();
    await expect(api.enviarAnexo('aluno', 'vínculo/1', 'tentativa-1', arquivo, progresso)).resolves.toEqual(mensagem);
    expect(local.transmitir).toHaveBeenCalledWith({
      url: `${baseUrl}/chat-acompanhamento/aluno/v%C3%ADnculo%2F1/anexos`, token: 'token-de-teste', tentativaId: 'tentativa-1', arquivo, aoProgredir: progresso,
    });
    expect(progresso).toHaveBeenCalledWith(1);
    expect(api.anexosLocais).toBe(local);
  });

  it('distingue recusa definitiva, perda de acesso, encerramento e falha transitória', async () => {
    const enviar = (status: number, corpo: unknown = {}) => new ChatAcompanhamentoApi(baseUrl, async () => 't', vi.fn(), undefined, porta(status, corpo))
      .enviarAnexo('aluno', 'v', 't', arquivo);
    await expect(enviar(400)).rejects.toBeInstanceOf(AnexoRecusadoError);
    await expect(enviar(413)).rejects.toBeInstanceOf(AnexoRecusadoError);
    await expect(enviar(409, { code: 'TENTATIVA_EM_CONFLITO' })).rejects.toBeInstanceOf(AnexoRecusadoError);
    await expect(enviar(409, { code: 'VINCULO_ENCERRADO' })).rejects.toBeInstanceOf(ConversaEncerradaError);
    await expect(enviar(404)).rejects.toBeInstanceOf(ConversaIndisponivelError);
    await expect(enviar(401)).rejects.toBeInstanceOf(NotAuthenticatedError);
    const transitoria = enviar(503);
    await expect(transitoria).rejects.toThrow('Não foi possível acessar a conversa.');
    await expect(transitoria).rejects.not.toBeInstanceOf(AnexoRecusadoError);
    // 429 (throttle por minuto ou outro anexo da conta em curso) também é transitório: o pendente
    // fica para reenvio com a mesma tentativaId.
    for (const corpo of [{}, { code: 'ANEXO_EM_CURSO_NA_CONTA' }]) {
      const limitada = enviar(429, corpo);
      await expect(limitada).rejects.toThrow('Não foi possível acessar a conversa.');
      await expect(limitada).rejects.not.toBeInstanceOf(AnexoRecusadoError);
    }
    await expect(new ChatAcompanhamentoApi(baseUrl, async () => 't').enviarAnexo('aluno', 'v', 't', arquivo)).rejects.toBeInstanceOf(AnexoRecusadoError);
  });

  it('baixa o anexo autenticado e recusa tipo inesperado', async () => {
    const bytes = new Uint8Array([37, 80, 68, 70]);
    const fetchFn = vi.fn(async () => new Response(bytes, { headers: { 'Content-Type': 'application/pdf' } }));
    const api = new ChatAcompanhamentoApi(baseUrl, async () => 'token-de-teste', fetchFn as typeof fetch);
    await expect(api.abrirAnexo('personal', 'v1', 'm/1')).resolves.toEqual({ tipo: 'application/pdf', bytes });
    expect(fetchFn).toHaveBeenCalledWith(`${baseUrl}/chat-acompanhamento/personal/v1/mensagens/m%2F1/anexo`, {
      method: 'GET', headers: { Authorization: 'Bearer token-de-teste' },
    });
    fetchFn.mockResolvedValueOnce(new Response('<html>', { headers: { 'Content-Type': 'text/html' } }));
    await expect(api.abrirAnexo('personal', 'v1', 'm1')).rejects.toThrow('Formato de anexo inválido.');
    fetchFn.mockResolvedValueOnce(new Response(null, { status: 404 }));
    await expect(api.abrirAnexo('personal', 'v1', 'm1')).rejects.toBeInstanceOf(ConversaIndisponivelError);
  });
});
