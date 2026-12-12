# Cadastro profissional pelo CREF

O praticante usa **Perfil → Configurações → Cadastro profissional**. Pode entrar ou criar uma conta no cartão de conta que fica acima dessa opção. Depois de abrir o cadastro, informa o nome, o número de registro e o Conselho Regional de Educação Física. O mesmo cartão mostra o andamento, a decisão e as datas. O cartão usa os campos e botões do tema ativo, aceita rolagem com o teclado aberto e apresenta os erros junto aos campos correspondentes.

Quando houver uma devolução, solicitação de CIP ou recusa, o titular pode corrigir os dados na mesma conta. Se a equipe solicitou a Carteira de Identidade Profissional, o envio exige uma imagem em JPEG ou PNG de até 5 MiB. A reapresentação entra na fila para nova análise manual. O cartão permite consultar a CIP anexada e encerrar o cadastro com confirmação.

Após uma aprovação, o cartão exibe a validade da CIP, a data da revisão anual e a situação do atendimento pelo CREF. O titular pode apresentar a carteira para revalidação de forma antecipada. A revalidação e eventuais correções dessa revisão exigem uma imagem atual da CIP.

## Configuração da equipe

Defina `CADASTRO_PROFISSIONAL_REVISORES` no ambiente do processo da API com os IDs das contas revisoras separados por vírgula. Selecione esses IDs pelo acesso administrativo existente à tabela `users`, após confirmar quais contas pertencem à equipe. Use o ID imutável da conta. Cada revisor usa seu próprio token Bearer obtido por `POST /api/v1/auth/login`. Para conceder ou retirar acesso, atualize a variável e reinicie todos os processos da API. O valor vazio deixa a fila e as decisões indisponíveis.

Na fila, confira manualmente a situação do registro e se o titular é a pessoa indicada no pedido, junto ao conselho informado. Registre `APROVADO` após confirmar ambos e informe o último dia de validade da carteira em `validadeCip` (`AAAA-MM-DD`). Para pedir a CIP, use `CIP_SOLICITADA` e descreva o que o titular precisa apresentar. Para devolver uma análise inconclusiva, use `DEVOLVIDO` e informe o motivo. Em caso de recusa, use `RECUSADO` com o motivo da decisão. Em outras decisões, informe `validadeCip` quando for possível ler a data na CIP analisada. A API atribui o ID do revisor autenticado e a hora do servidor a cada decisão e guarda os dados analisados em cada rodada.

Consulte também a fila de revalidações para localizar aprovações sem validade confirmada, com carteira vencida ou com revisão anual pendente. As carteiras reapresentadas aparecem na fila normal de pendentes. Confira a imagem acessando a rota da CIP durante a revisão e decida usando a rodada indicada na fila.

## Vigência e migração

A validade é uma data civil no fuso `America/Sao_Paulo`. Uma CIP com validade em 10 de junho permite atendimento até o fim desse dia. Às 00h locais de 11 de junho, o cadastro passa para consulta. A revisão anual entra na fila no aniversário da última aprovação. Uma aprovação feita em 29 de fevereiro vence para fins de revisão anual em 28 de fevereiro do ano seguinte quando esse ano não é bissexto.

Uma revisão anual pendente mantém o atendimento enquanto a última CIP aprovada estiver vigente e os dados verificados forem os mesmos. A recusa e a alteração dos dados do registro suspendem o atendimento até a próxima aprovação. O titular conserva a consulta profissional e o acesso de praticante. O encerramento revoga as duas permissões profissionais, exclui a CIP e mantém o histórico.

A migração preserva as decisões, as datas e os revisores já registrados. Aprovações anteriores sem data de validade passam para consulta profissional e entram na fila com motivo `SEM_VALIDADE`. O titular apresenta uma CIP para a equipe confirmar a vigência. A migração não atribui datas de validade às carteiras antigas.

## API

Todos os endpoints abaixo usam o prefixo `/api/v1` e exigem o token de acesso. Os corpos e as respostas estão no OpenAPI e em `@academia/contracts`.

| Método e rota | Uso |
| --- | --- |
| `GET /cadastro-profissional` | Consulta da própria conta. Antes do envio, retorna `{ "pedido": null }`. |
| `POST /cadastro-profissional` | Recebe `nome`, `numeroRegistro` e `conselhoRegional`. Cria um pedido `PENDENTE` e retorna `201`. Uma segunda solicitação da mesma conta retorna `409`. |
| `GET /cadastro-profissional/revisao` | Retorna até 50 pendentes em ordem de entrada, excluindo pedidos do próprio revisor. Consulte novamente após processar a fila. |
| `GET /cadastro-profissional/revisao/revalidacoes` | Retorna `pedidos` com até 50 aprovações que exigem revalidação e exclui o próprio cadastro do revisor. Para continuar, envie `proximoCursor` como `?cursor=...` até a resposta omitir o campo. O campo `motivoRevalidacao` indica `SEM_VALIDADE`, `VENCIMENTO` ou `ANUAL`. |
| `POST /cadastro-profissional/revisao/:id` | Recebe `resultado`, `motivo`, `rodada` e `validadeCip`. O motivo é obrigatório para solicitar CIP ou devolver o pedido. Para aprovar, informe uma data de validade vigente. Envie a rodada indicada na fila, ou omita o campo na primeira análise. A autorrevisão retorna `403`, um ID inexistente retorna `404` e uma decisão para outra rodada ou já registrada retorna `409`. |
| `POST /cadastro-profissional/reapresentacao` | Recebe `nome`, `numeroRegistro`, `conselhoRegional`, a `rodada` atual (1 quando ausente na consulta) e a imagem em `cip`, via `multipart/form-data`. Exige imagem em `CIP_SOLICITADA` e em revalidações de um cadastro já aprovado. Nas correções da primeira aprovação, se a imagem for opcional e não houver substituição, o conteúdo anterior é mantido. |
| `GET /cadastro-profissional/:id/cip` | Entrega a imagem com `Cache-Control: private, no-store` ao titular ou a um revisor autenticado. Para outras contas e para anexos ausentes ou excluídos, retorna `404`. |
| `DELETE /cadastro-profissional` | Encerra o cadastro da conta autenticada e exclui os bytes da CIP na mesma transação. Chamadas repetidas devolvem o mesmo encerramento. |

A CIP é armazenada no PostgreSQL privado, em tabela própria. Consultas do cadastro e das filas autorizadas indicam a presença do anexo sem carregar seu conteúdo. O histórico de verificação registra os dados do pedido, o resultado, o motivo, as datas, o revisor e, quando informada, a validade analisada em cada rodada. A reapresentação substitui a imagem. O histórico guarda os dados da análise, preservando a privacidade da imagem.

Restrinja o acesso aos backups e aos logs do banco. A API devolve um erro genérico quando a gravação falha. Configure o PostgreSQL para omitir detalhes das linhas e valores dos parâmetros das consultas, pois esses detalhes podem incluir parte da imagem.

A conta existe como praticante desde a criação. Módulos profissionais podem importar `CadastroProfissionalModule` e usar `CadastroProfissionalService.estaAprovado(userId)` ou `exigirAprovacao(userId)` para o requisito de consulta profissional. Novas ações de atendimento devem usar `podeAtender(userId)` ou `exigirAtendimento(userId)` no servidor antes da escrita. Esses métodos aceitam um cliente Prisma da transação da operação. Use o ID do personal responsável, obtido da identidade autenticada ou do vínculo ou convite que a operação já autorizou. As verificações de vínculo, compartilhamento e demais requisitos continuam a cargo do módulo consumidor.

As duas formas `exigir...` retornam `403` quando o requisito correspondente falha. A consulta lê o cadastro no banco a cada chamada e calcula a vigência pela hora do servidor. O vencimento produz efeito sem execução de job ou alteração do estado persistido.
