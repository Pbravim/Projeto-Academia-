/** `POST /conta/excluir`: 204; apaga a conta na hora, sem volta. Senha errada responde 400 `SENHA_ATUAL_INCORRETA`. */
export interface ExcluirContaDto {
  senhaAtual: string;
}

/**
 * `GET /conta/exportacao`: todos os dados pessoais da conta guardados no servidor. As seções são para a pessoa ler e
 * levar embora, não para o app interpretar; por isso o conteúdo delas não é tipado. Ver `docs/conta-exclusao-e-exportacao.md`.
 */
export interface ExportacaoDaContaDto {
  formato: 'academia-dados-da-conta';
  versao: 1;
  geradoEm: string;
  secoes: Record<string, unknown>;
}
