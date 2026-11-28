# Prescrições conectadas

O personal habilitado abre **Perfil → Configurações → Cadastro profissional → Publicar ficha**, escolhe um aluno de um vínculo ativo, informa o nome e seleciona exercícios do catálogo global. A tela mostra as fichas já publicadas no vínculo.

Com a conta do aluno conectada, abra **Treinos → Fichas recebidas**, selecione a ficha e inicie uma sessão. Registre repetições e, quando aplicável, a carga, ou a duração em segundos. A sessão permanece no servidor para ser retomada. Os valores digitados são enviados ao tocar em **Registrar sessão**. O histórico da ficha mostra a versão e os exercícios usados em cada sessão.

Em um PostgreSQL sem catálogo global, aplique as migrações e execute `node scripts/importar-catalogo-global.mjs` na raiz do checkout, com `DATABASE_URL` apontando para a base e o Prisma Client gerado. O script importa os IDs dos seeds canônicos do app e preserva os registros já existentes.

## Integração

- O módulo `PrescricoesModule` usa `PilotoProfissionalService` para habilitação de publicação e acesso profissional ao piloto. A publicação bloqueia a linha do vínculo ativo com `FOR SHARE` na mesma transação que grava a ficha. O encerramento da #81 disputa esse bloqueio ao atualizar `encerrado_em`. O registro administrativo do encerramento pertence ao módulo de vínculos.
- A leitura do personal exige acesso ao piloto e vínculo próprio ativo. O aluno conserva suas fichas e sessões após o encerramento e pode iniciar e concluir sessões com a última versão recebida. A consulta administrativa do personal após encerramento fica com a #81.
- Cada sessão referencia a versão imutável da ficha. Uma futura atualização da #84 deve bloquear a mesma linha em `prescricoes` ao acrescentar uma versão. O início seleciona a versão corrente e devolve esse snapshot. O registro valida os exercícios contra a versão da sessão. Repetir a publicação, o início ou o registro com a mesma identidade e conteúdo retorna o resultado salvo.
- O histórico conectado é consultado em **Fichas recebidas**. As sessões próprias continuam no fluxo local de treinos. A #83 cobre a persistência offline e a reconexão, e a #90 cobre a visão de evolução para o personal.

As rotas autenticadas e os limites dos campos estão no OpenAPI em `/docs` e os tipos em `@academia/contracts`.
