# Prescrições recebidas e registro de sessões

O personal habilitado abre **Perfil → Configurações → Cadastro profissional → Publicar ficha**, escolhe um aluno de um vínculo ativo, informa o nome e seleciona exercícios do catálogo global ou exercícios próprios sincronizados pelo Perfil. A tela mostra as fichas já publicadas no vínculo.

A ficha pode dizer para que serve (até 300 caracteres) e em que período vale, com início e fim opcionais e independentes. Os dados ficam em cada versão. Na API (`objetivo`, `vigenciaInicio`, `vigenciaFim`), um campo ausente numa versão nova mantém o valor da anterior, para um app antigo não apagar o que não conhece; `null` tira o valor.

**Usar ficha própria como modelo** copia os exercícios e as recomendações de séries, repetições, carga, duração e descanso compatíveis com o tipo de exercício. O personal pode ajustar esses valores para o aluno antes de publicar. As recomendações ficam na versão da prescrição. Alterar a ficha própria ou publicar uma nova versão para um aluno preserva as outras prescrições.

O personal pode escrever instruções para exercícios próprios. A publicação inclui imagens JPEG, PNG, GIF e WebP ou vídeos MP4 e MOV de até 20 MiB selecionados no aparelho, ou usa a URL já cadastrada. As instruções ficam na versão recebida e podem ser consultadas offline. **Abrir mídia** consulta a versão com conexão e exige acesso à ficha. Após o fim do vínculo, o aluno continua com acesso à mídia da versão recebida.

Em **Propor plano semanal**, o personal pode sugerir fichas do vínculo e dias de descanso. Em **Treinos → Semana sugerida**, o aluno escolhe um dia de qualquer proposta ativa e aplica ao seu plano. Só o dia escolhido muda. O plano continua salvo no aparelho, com os dias aplicados separados por conta. A ficha prescrita de hoje pode ser aberta pelo plano em **Treinos**.

Quando uma ficha planejada é arquivada ou retirada, o dia fica **Aguardando troca** assim que o aparelho recebe a mudança. Toque no dia para confirmar a sugestão do personal, escolher outra ficha recebida ou uma ficha própria disponível, ou marcar descanso. Se você arquivou a ficha, pode resolver a troca sem esperar uma sugestão. A escolha de uma ficha já carregada ou de descanso funciona offline. Restaurar a ficha na lista de recebidas mantém a pendência do plano até a escolha do aluno.

Na ficha publicada que está arquivada ou retirada, o personal pode usar **Sugerir ficha substituta**, escolher o dia e indicar uma ficha disponível do mesmo vínculo. A sugestão aparece no dia correspondente do plano do aluno quando há conexão. A escolha exige confirmação no aparelho do aluno.

Com a conta conectada, o personal abre **Perfil → Configurações → Vínculos de acompanhamento → Consultar vínculos** e escolhe **Ver resumo do acompanhamento** no vínculo ativo. Os treinos previstos contam os dias com ficha na última proposta semanal. Os realizados contam as sessões concluídas e sincronizadas nas fichas do vínculo. O resumo mostra a ficha usada na última sessão concluída e a maior carga registrada por exercício em cada sessão. O encerramento do vínculo revoga a consulta.

Com a conta do aluno conectada, abra **Treinos → Fichas recebidas** para carregar as fichas no aparelho. As fichas já carregadas ficam disponíveis para a mesma conta sem internet. Selecione a ficha e inicie uma sessão. Registre repetições e, quando aplicável, a carga, ou a duração em segundos. Ao tocar em **Registrar sessão**, o app salva a sessão no aparelho e indica quando ela aguarda sincronização. A sincronização é retomada com o app aberto após a reconexão. O histórico mostra a versão e os exercícios usados em cada sessão.

O personal pode editar uma ficha publicada e publicar outra versão, ou retirar a ficha. Os avisos aparecem em **Treinos** quando o app recebe a mudança. O aluno pode arquivar uma ficha recebida e restaurá-la em **Fichas arquivadas e retiradas** enquanto continuar disponível. Uma versão nova mantém o arquivamento; uma retirada conserva o histórico e permite concluir sessões já iniciadas. Depois de receber a retirada, o aparelho bloqueia novos inícios mesmo offline.

Em um PostgreSQL sem catálogo global, aplique as migrações e execute `node scripts/importar-catalogo-global.mjs` na raiz do checkout, com `DATABASE_URL` apontando para a base e o Prisma Client gerado. O script importa os IDs dos seeds canônicos do app, atualiza os que estão numa versão menor e preserva os exercícios dos usuários.

## Integração

- A publicação e as consultas profissionais de fichas e sessões passam pela política de vínculo na mesma transação do recurso. A política adquire os locks do cadastro e da liberação do piloto antes do `FOR SHARE` no vínculo ativo. O aceite e o encerramento serializam as operações do mesmo par. O encerramento usa o lock do par antes do lock de atualização da linha do vínculo.
- O CREF vencido preserva a consulta ao vínculo ativo enquanto o piloto estiver liberado. Tanto a revogação do piloto quanto o encerramento revogam as consultas profissionais de fichas e sessões. O registro administrativo continua disponível no Perfil. Um novo vínculo recebe um novo identificador e, por padrão, autoriza apenas os recursos ligados a ele. Há três exceções, todas concedidas pelo aluno ao vínculo ativo de destino e revogáveis por ele: o período de sessões (#94), as avaliações e fotos de outro vínculo (#95) e o retorno das sessões de vínculos encerrados do mesmo par (#96). Veja [Compartilhamentos do aluno](#compartilhamentos-do-aluno). Um vínculo novo não herda concessões feitas a um vínculo anterior.
- O aluno conserva suas fichas e sessões após o encerramento e pode iniciar e concluir sessões com a última versão recebida. O nome do autor é registrado com a publicação. Para fichas já existentes, a migração registra o nome que a API exibia no momento da atualização.
- Cada sessão referencia a versão imutável da ficha. Publicar uma versão, arquivar, retirar e iniciar uma sessão adquirem o lock da mesma prescrição. O início usa a versão informada pelo aparelho ou a versão corrente quando o cliente omite o campo. O registro valida os exercícios contra a versão da sessão. Repetir a publicação, o início ou o registro com a mesma identidade e conteúdo retorna o resultado salvo.
- O plano local guarda a revisão de disponibilidade aplicada ao dia. A API valida a revisão da ficha ao aplicar propostas. Se a ficha foi arquivada e depois restaurada, uma proposta anterior à mudança exige novo envio. A confirmação de uma substituta altera apenas o dia ainda pendente da ficha original.
- O envio da sessão concluída preserva a versão e os horários registrados no aparelho. O servidor grava a conclusão em uma transação e devolve a mesma sessão em caso de reenvio com o mesmo identificador e conteúdo. As sessões próprias continuam no fluxo local de treinos.

## Compartilhamentos do aluno

O aluno concede, e o personal do vínculo ativo de destino lê. Cada concessão fica em uma linha própria. Revogar uma delas não altera as outras. O personal só lê enquanto o vínculo de destino estiver ativo, porque toda leitura passa pela política de vínculo. As rotas ficam sob `/api/v1/vinculos-acompanhamento`.

| Concessão | Quem concede e o quê | Quem lê | Como revogar |
| --- | --- | --- | --- |
| Período de sessões (#94) | O aluno escolhe datas de início e fim e o fuso horário (`PUT aluno/{id}/compartilhamentos/sessoes`). Entram as sessões concluídas no período, de qualquer ficha do aluno, inclusive de outros personals. | O personal do vínculo `{id}` (`GET personal/{id}/compartilhamentos/sessoes`). | `DELETE aluno/{id}/compartilhamentos/sessoes`. |
| Itens (#95) | O aluno concede uma avaliação publicada, fixada na revisão que viu, ou uma foto de avaliação (`PUT aluno/{id}/compartilhamentos/itens/{tipo}/{itemId}`). O item pode vir de outro vínculo do aluno, ativo ou encerrado. | O personal do vínculo `{id}` lista os itens e abre a avaliação ou o binário da foto (`GET personal/{id}/compartilhamentos/itens...`). A avaliação leva as dobras e o percentual de gordura da revisão concedida, nunca sexo nem data de nascimento. A foto leva a pose e a data da avaliação dela; o id da avaliação, só se ela também estiver concedida. | `DELETE aluno/{id}/compartilhamentos/itens/{tipo}/{itemId}`. |
| Retorno (#96) | No aceite de um convite do mesmo personal depois de um encerramento, o aluno vê a prévia das sessões concluídas nas fichas dos vínculos encerrados do par e escolhe compartilhá-las. Veja [Retorno no aceite](convites-acompanhamento.md#retorno-no-aceite). | O personal do vínculo novo. | `DELETE aluno/{id}/compartilhamentos/retorno`. |

As rotas autenticadas e os limites dos campos estão no OpenAPI em `/docs` e os tipos em `@academia/contracts`.
