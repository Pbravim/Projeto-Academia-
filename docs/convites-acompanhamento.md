# Convites de acompanhamento

Um personal com atendimento habilitado pelo CREF e liberação ativa no piloto abre **Perfil → Configurações → Cadastro profissional** e usa **Convidar aluno**. Informe o endereço exatamente como ele aparece na conta do aluno. Se o provedor não confirmar a entrega, o botão permite tentar novamente com o mesmo endereço.

No celular, abra o link do e-mail e toque em **Abrir no Projeto Academia**. Entre ou crie uma conta com o endereço que recebeu o convite. O app oferece a confirmação de e-mail na própria tela e retorna à etapa de aceite assim que a confirmação termina. Se a sessão for de outro endereço, use **Trocar de conta**. Cada convite vale 72 horas a partir da emissão. Se expirar, peça outro ao personal.

## Configuração do app e do backend

- Use um build Android ou iOS que inclua o esquema Expo `academia`, registrado em `apps/mobile/app.json`. Gere e instale um novo build nativo e defina `EXPO_PUBLIC_API_URL` com a URL da API até `/api/v1`. Para testar o roteamento sem envio de e-mail, aponte o build para a API de teste e abra `academia://convite#token=<token-do-transporte-fake>`.
- Configure `CONVITE_ACOMPANHAMENTO_URL` com a URL HTTPS pública e direta da página da API, por exemplo `https://api.example.com/api/v1/convites-acompanhamento/abrir`. A URL deve estar livre de consulta e fragmento. A página abre o scheme por ação explícita da pessoa. Evite reescrita de links de e-mail, rastreamento de cliques e scripts de terceiros nessa página.
- Configure `EMAIL_VERIFICATION_FROM` e `EMAIL_VERIFICATION_RESEND_API_KEY` como na [confirmação de e-mail](email-verification.md). A entrega bem-sucedida indica que o provedor aceitou a mensagem. Um timeout pode ocorrer após o provedor aceitar a mensagem, então uma nova tentativa envia outro convite sem invalidar o anterior.
- Aplique as migrações com `prisma migrate deploy`. Mantenha a captura de corpos de `/convites-acompanhamento/consultar`, `/convites-acompanhamento/aceitar` e das chamadas de envio ao provedor desabilitada no proxy e na observabilidade.

## Contrato

| Rota sob `/api/v1/convites-acompanhamento` | Entrada e resultado |
| --- | --- |
| `POST /` | `{ email }` com sessão do personal. Retorna `enviado` ou `falha-entrega`, e HTTP 403 se a habilitação estiver indisponível. |
| `GET /abrir` | HTML estático. O navegador recebe a credencial no fragmento e a usa para abrir o app. |
| `POST /consultar` | `{ token }` com sessão. Retorna a situação. Apenas um convite disponível para a conta confirmada expõe o nome do personal e a data de expiração. |
| `POST /aceitar` | `{ token }` com sessão. Retorna a situação e o ID do vínculo quando aceito. A mesma conta confirmada recebe o mesmo ID em uma repetição. |

Os estados completos estão no OpenAPI e em `@academia/contracts`. O servidor compara o endereço indicado com o e-mail confirmado atual da conta. A comparação preserva a grafia usada pelo cadastro e login existentes. Um link encaminhado só funciona com a conta confirmada correspondente. A credencial de 256 bits fica no fragmento do link, no corpo das chamadas autenticadas que a usam e no armazenamento protegido local do app enquanto estiver pendente. O banco guarda seu hash. O app limpa o convite ao aceitar, detectar que expirou ou é inválido, descartar ou substituir por um link mais recente. Uma pendência local pode ser retomada após reiniciar o app durante até 72 horas após a abertura inicial, sujeita ao prazo do servidor.

A emissão e o aceite de um convite pendente exigem liberação ativa no piloto e permissão de atendimento vigente. Se a CIP vencer entre essas etapas, o aceite fica indisponível até que a equipe aprove a revalidação. O mesmo convite funciona após a aprovação enquanto estiver dentro das 72 horas e a liberação do piloto estiver ativa. Um convite já aceito continua retornando o vínculo à mesma conta confirmada. O servidor verifica as permissões na transação que grava o convite ou ativa o vínculo.

O índice parcial do PostgreSQL garante um único vínculo ativo por par. Convites diferentes para o mesmo par resolvem para esse vínculo, e personals distintos geram vínculos independentes. `CadastroProfissionalService` decide a permissão pelo CREF, e `PilotoProfissionalService` aplica a liberação da oferta atual.
