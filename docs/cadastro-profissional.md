# Cadastro profissional pelo CREF

O praticante usa **Perfil → Configurações → Cadastro profissional**. Pode entrar ou criar uma conta no cartão de conta que fica acima dessa opção. Depois de abrir o cadastro, informa o nome, o número de registro e o Conselho Regional de Educação Física. O mesmo cartão mostra o andamento, a decisão e as datas. O cartão usa os campos e botões do tema ativo, aceita rolagem com o teclado aberto e apresenta os erros junto aos campos correspondentes.

Quando houver uma devolução, solicitação de CIP ou recusa, o titular pode corrigir os dados na mesma conta. Se a equipe solicitou a Carteira de Identidade Profissional, o envio exige uma imagem em JPEG ou PNG de até 5 MiB. A reapresentação entra na fila para nova análise manual. O cartão permite consultar a CIP anexada e encerrar o cadastro com confirmação.

## Configuração da equipe

Defina `CADASTRO_PROFISSIONAL_REVISORES` no ambiente do processo da API com os IDs das contas revisoras separados por vírgula. Selecione esses IDs pelo acesso administrativo existente à tabela `users`, após confirmar quais contas pertencem à equipe. Use o ID imutável da conta. Cada revisor usa seu próprio token Bearer obtido por `POST /api/v1/auth/login`. Para conceder ou retirar acesso, atualize a variável e reinicie todos os processos da API. O valor vazio deixa a fila e as decisões indisponíveis.

Na fila, confira manualmente a situação do registro e se o titular é a pessoa indicada no pedido, junto ao conselho informado. Registre `APROVADO` após confirmar ambos. Para pedir a CIP, use `CIP_SOLICITADA` e descreva o que o titular precisa apresentar. Para devolver uma análise inconclusiva, use `DEVOLVIDO` e informe o motivo. Em caso de recusa, use `RECUSADO` com o motivo da decisão. A API atribui o ID do revisor autenticado e a hora do servidor a cada decisão e guarda os dados analisados em cada rodada.

## API

Todos os endpoints abaixo usam o prefixo `/api/v1` e exigem o token de acesso. Os corpos e as respostas estão no OpenAPI e em `@academia/contracts`.

| Método e rota | Uso |
| --- | --- |
| `GET /cadastro-profissional` | Consulta da própria conta. Antes do envio, retorna `{ "pedido": null }`. |
| `POST /cadastro-profissional` | Recebe `nome`, `numeroRegistro` e `conselhoRegional`. Cria um pedido `PENDENTE` e retorna `201`. Uma segunda solicitação da mesma conta retorna `409`. |
| `GET /cadastro-profissional/revisao` | Retorna até 50 pendentes em ordem de entrada, excluindo pedidos do próprio revisor. Consulte novamente após processar a fila. |
| `POST /cadastro-profissional/revisao/:id` | Recebe `resultado`, `motivo` e `rodada`. O motivo é obrigatório para solicitar CIP ou devolver o pedido. Envie a rodada indicada na fila, ou omita o campo na primeira análise. A autorrevisão retorna `403`, um ID inexistente retorna `404` e uma decisão para outra rodada ou já registrada retorna `409`. |
| `POST /cadastro-profissional/reapresentacao` | Recebe `nome`, `numeroRegistro`, `conselhoRegional`, a `rodada` atual (1 quando ausente na consulta) e a imagem opcional em `cip`, via `multipart/form-data`. Em `CIP_SOLICITADA` exige uma imagem. Em `DEVOLVIDO` ou `RECUSADO`, o conteúdo anterior é mantido se não houver substituição. |
| `GET /cadastro-profissional/:id/cip` | Entrega a imagem com `Cache-Control: private, no-store` ao titular ou a um revisor autenticado. Para outras contas e para anexos ausentes ou excluídos, retorna `404`. |
| `DELETE /cadastro-profissional` | Encerra o cadastro da conta autenticada e exclui os bytes da CIP na mesma transação. Chamadas repetidas devolvem o mesmo encerramento. |

A CIP é armazenada no PostgreSQL privado, em tabela própria. Consultas do cadastro e da fila autorizada indicam a presença do anexo sem carregar seu conteúdo. O histórico de verificação registra os dados do pedido, o resultado, o motivo, as datas e o revisor de cada rodada. O encerramento preserva esse histórico e o acesso aos recursos de praticante.

Restrinja o acesso aos backups e aos logs do banco. A API devolve um erro genérico quando a gravação falha. Configure o PostgreSQL para omitir detalhes das linhas e valores dos parâmetros das consultas, pois esses detalhes podem incluir parte da imagem.

A conta existe como praticante desde a criação. A aprovação deriva do estado do cadastro em vez de alterar o papel de praticante. Módulos profissionais podem importar `CadastroProfissionalModule` e usar `CadastroProfissionalService.estaAprovado(userId)` ou `exigirAprovacao(userId)` com o ID obtido da identidade autenticada. `exigirAprovacao` retorna `403` quando a conta carece de aprovação. A consulta ocorre no banco a cada chamada.
