# Prescrições conectadas

O personal habilitado abre **Perfil → Configurações → Cadastro profissional → Publicar ficha**, escolhe um aluno de um vínculo ativo, informa o nome e seleciona exercícios do catálogo global. A tela mostra as fichas já publicadas no vínculo.

Com a conta do aluno conectada, abra **Treinos → Fichas recebidas**, selecione a ficha e inicie uma sessão. Registre repetições e, quando aplicável, a carga, ou a duração em segundos. A sessão permanece no servidor para ser retomada. Os valores digitados são enviados ao tocar em **Registrar sessão**. O histórico da ficha mostra a versão e os exercícios usados em cada sessão.

Em um PostgreSQL sem catálogo global, aplique as migrações e execute `node scripts/importar-catalogo-global.mjs` na raiz do checkout, com `DATABASE_URL` apontando para a base e o Prisma Client gerado. O script importa os IDs dos seeds canônicos do app e preserva os registros já existentes.

## Integração

- A publicação e as consultas profissionais de fichas e sessões passam pela política de vínculo na mesma transação do recurso. A política adquire os locks do cadastro e da liberação do piloto antes do `FOR SHARE` no vínculo ativo. O aceite e o encerramento serializam as operações do mesmo par. O encerramento usa o lock do par antes do lock de atualização da linha do vínculo.
- O CREF vencido preserva a consulta ao vínculo ativo enquanto o piloto estiver liberado. Tanto a revogação do piloto quanto o encerramento revogam as consultas profissionais de fichas e sessões. O registro administrativo continua disponível no Perfil. Um novo vínculo recebe um novo identificador e autoriza apenas os recursos ligados a ele.
- O aluno conserva suas fichas e sessões após o encerramento e pode iniciar e concluir sessões com a última versão recebida. O nome do autor é registrado com a publicação. Para fichas já existentes, a migração registra o nome que a API exibia no momento da atualização.
- Cada sessão referencia a versão imutável da ficha. Uma futura atualização da #84 deve bloquear a mesma linha em `prescricoes` ao acrescentar uma versão. O início seleciona a versão corrente e devolve esse snapshot. O registro valida os exercícios contra a versão da sessão. Repetir a publicação, o início ou o registro com a mesma identidade e conteúdo retorna o resultado salvo.
- O histórico conectado é consultado em **Fichas recebidas**. As sessões próprias continuam no fluxo local de treinos. A #83 cobre a persistência offline e a reconexão, e a #90 cobre a visão de evolução para o personal.

As rotas autenticadas e os limites dos campos estão no OpenAPI em `/docs` e os tipos em `@academia/contracts`.
