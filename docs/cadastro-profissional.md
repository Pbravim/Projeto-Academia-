# Cadastro profissional pelo CREF

O praticante usa **Perfil → Configurações → Cadastro profissional**. Pode entrar ou criar uma conta no cartão de conta que fica acima dessa opção. Depois de abrir o cadastro, informa o nome, o número de registro e o Conselho Regional de Educação Física. O mesmo cartão mostra o andamento, a decisão e as datas. O cartão usa os campos e botões do tema ativo, aceita rolagem com o teclado aberto e apresenta os erros junto aos campos correspondentes.

## Configuração da equipe

Defina `CADASTRO_PROFISSIONAL_REVISORES` no ambiente do processo da API com os IDs das contas revisoras separados por vírgula. Selecione esses IDs pelo acesso administrativo existente à tabela `users`, após confirmar quais contas pertencem à equipe. Use o ID imutável da conta. Cada revisor usa seu próprio token Bearer obtido por `POST /api/v1/auth/login`. Para conceder ou retirar acesso, atualize a variável e reinicie todos os processos da API. O valor vazio deixa a fila e as decisões indisponíveis.

Na fila, confira manualmente a situação do registro e se o titular é a pessoa indicada no pedido, junto ao conselho informado. Registre `APROVADO` após confirmar ambos. Para uma decisão desfavorável, registre `RECUSADO`. A API atribui o ID do revisor autenticado e a hora do servidor à decisão. O ID fica preservado no registro mesmo que a autorização do revisor seja retirada depois.

## API

Todos os endpoints abaixo usam o prefixo `/api/v1` e exigem o token de acesso. Os corpos e as respostas estão no OpenAPI e em `@academia/contracts`.

| Método e rota | Uso |
| --- | --- |
| `GET /cadastro-profissional` | Consulta da própria conta. Antes do envio, retorna `{ "pedido": null }`. |
| `POST /cadastro-profissional` | Recebe `nome`, `numeroRegistro` e `conselhoRegional`. Cria um pedido `PENDENTE` e retorna `201`. Uma segunda solicitação da mesma conta retorna `409`. |
| `GET /cadastro-profissional/revisao` | Retorna até 50 pendentes em ordem de entrada, excluindo pedidos do próprio revisor. Consulte novamente após processar a fila. |
| `POST /cadastro-profissional/revisao/:id` | Recebe `{ "resultado": "APROVADO" }` ou `{ "resultado": "RECUSADO" }` e devolve o pedido revisado. Um ID inexistente retorna `404`, a autorrevisão retorna `403` e uma decisão já registrada retorna `409`. |

A conta existe como praticante desde a criação. A aprovação deriva do estado do cadastro em vez de alterar o papel de praticante. Módulos profissionais podem importar `CadastroProfissionalModule` e usar `CadastroProfissionalService.estaAprovado(userId)` ou `exigirAprovacao(userId)` com o ID obtido da identidade autenticada. `exigirAprovacao` retorna `403` quando a conta carece de aprovação. A consulta ocorre no banco a cada chamada.
