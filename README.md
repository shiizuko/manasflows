# Workflow Auto

Agente que lê pedidos do Slack e do Concierge, resolve o que tem certeza e manda o resto para o **painel resolutivo**, onde uma pessoa decide. Sistema separado do Kipon Unique: o Unique é o que o agente lê e altera, não onde ele mora.

- Protótipo do painel: `prototype/painel-resolutivo.html`
- Referências de arquitetura: https://claude.ai/artifact/Ti2JDTRbTDBmNZHiw13rSN

## Fluxo

1. **Entrada.** Menção no Slack (`POST /slack/events`) abre um caso. A thread de origem é a chave do caso do começo ao fim.
2. **Triagem.** O agente classifica: não tenho certeza, ambíguo, já existe ou resolvido.
3. **Pessoa.** Tudo que não é "bug claro, reproduzido e com testes passando" pausa e espera uma decisão do painel (`POST /cases/{id}/decision`).
4. **Deploy.** Mesmo quando o agente resolve, produção só com autorização registrada (quem e quando).
5. **Aviso.** A resposta vai na thread de origem, depois que a correção está em produção.

## Um pedido, várias mensagens

Uma thread do Slack ou uma conversa do Concierge é um pedido só. A primeira mensagem abre o caso; as seguintes entram no mesmo caso.

- O fluxo espera 45 segundos antes de ler, para juntar mensagens enviadas em sequência.
- Mensagem nova com o caso já no painel: o caso volta para a espera e é lido de novo, inteiro.
- Mensagem que chega durante a leitura: a triagem percebe e lê de novo.
- Mensagem num caso fechado: reabre o caso.
- O mesmo evento entregue duas vezes (reenvio do Slack) não conta como mensagem nova.

## Conhecimento por módulo

O agente não tem acesso ao código do produto na triagem. O que ele tem é um pacote com a documentação interna de cada módulo (as skills `*-knowledge` do repositório do produto), guardado no S3 em `knowledge/knowledge.json`.

- A primeira leitura recebe só a lista de módulos e aponta um.
- As leituras seguintes recebem a documentação inteira desse módulo, para decidir se o pedido já existe, é comportamento esperado ou é defeito.
- "Já existe" vindo da primeira leitura é palpite, então sempre sobe para a leitura com a documentação.

A atualização é automática: um workflow no repositório do produto (`.github/workflows/workflow-auto-knowledge.yml`) monta e envia o pacote sempre que uma skill muda em `main`. Ele assume a role `KnowledgeSyncRole` por OIDC, sem segredo guardado; a role só confia na branch `main` daquele repositório e só escreve esse arquivo. A triagem relê o pacote a cada 10 minutos.

Para atualizar na mão:

```bash
node scripts/build-knowledge.mjs <caminho-do-unique> knowledge.json
```

Depois envie `knowledge.json` para `s3://<bucket>/knowledge/knowledge.json`. O pacote não é commitado aqui. O acesso ao código de verdade fica no workflow de correção do produto (Kipon-Co/Unique#6586).

## Sensores da correção

"Resolvido" não é opinião do agente. Dois sensores rodam depois dele, no workflow do produto, e o resultado volta no retorno:

- **Reproduziu:** o teste novo falha sem a correção e passa com ela (`scripts/workflow-auto-verify.mjs` no repositório do produto). Correção sem teste, teste sem correção e teste que passa dos dois jeitos não contam.
- **Passou:** as checagens do repositório (`pnpm gates`) ficaram verdes.

Só com os dois verdes e um PR aberto o caso vira "resolvido". A API recusa autorizar deploy com sensor vermelho, e quem autoriza escreve o que conferiu.

## Contra a decisão por carimbo

Se toda decisão passa por uma pessoa e a fila cresce, a aprovação vira reflexo. O que existe para evitar isso:

- **Menos casos para gente.** Com `AutoReplyExists=true`, o agente responde sozinho só o pedido de algo que o produto já faz, e só quando um modelo leu a documentação do módulo e confirmou. Vem desligado. Cada resposta automática fica registrada no caso, com autor "agente".
- **Fila em ordem.** O painel mostra o mais antigo primeiro.
- **Sinais medidos.** Cada decisão grava quanto tempo levou e se o texto sugerido foi editado. O painel mostra a mediana do tempo, a parcela decidida em menos de 10 segundos e a parcela enviada sem editar.
- **Aprovação com conteúdo.** Autorizar deploy exige sensores verdes e uma nota do que foi conferido.

## Regras de desenho

- **A certeza vem de portões objetivos** (`Gates` em `src/lib/types.ts`), nunca da confiança que o modelo declara.
- **A mensagem do cliente é entrada não confiável.** Não entra em contexto que tenha segredos de produção ou ferramentas de escrita.
- **Limite na infraestrutura, não no prompt.** O agente terá token só de branch, sem permissão de merge.
- **Toda decisão fica registrada** em `decisions` no caso.

## O que existe hoje

Publicado na AWS (stack `workflow-auto`, us-east-1). A triagem foi testada de ponta a ponta com um pedido de exemplo. Slack, Concierge, PostHog e a correção por PR ainda não foram testados com os serviços reais.

Os segredos ficam no Parameter Store, em `/workflow-auto/<nome>` (SecureString): `panel-token`, `slack-signing-secret`, `slack-bot-token`, `posthog-api-key`, `concierge-secret`, `github-dispatch-token`, `fix-callback-secret`. O valor `unset` conta como não configurado.

| Parte | Estado | Falta para funcionar |
| --- | --- | --- |
| Entrada pelo Slack (`/slack/events`) | feito | app do Slack com `app_mention` e `message.channels`; signing secret e bot token |
| Entrada pelo Concierge (`/concierge/events`) | feito deste lado | o Unique precisa enviar cada mensagem do cliente para essa rota, assinada |
| Triagem com modelo (Bedrock) | feito | acesso ao modelo na conta; permissão do endpoint ainda não validada |
| Contexto por cliente (`context/clients/*.md`) | feito, com o básico | preencher canais do Slack e ids de empresa em `context/clients.json`, e o histórico real |
| Sessão do PostHog na triagem e no painel | feito | host, id do projeto e chave pessoal de leitura |
| Pausa para a pessoa e registro de cada decisão | feito | |
| Aviso na thread de origem | feito para Slack | resposta no Concierge precisa de uma rota no Unique |
| Painel real (`/`) | feito | hoje protegido por um token único; trocar por login antes de abrir para mais gente |
| Pedir correção e receber o resultado | feito deste lado, desligado (`FixEnabled=false`) | o workflow que roda o agente e abre o PR fica no repositório do Unique e ainda não existe |
| Histórico por módulo (aba do protótipo) | não feito | |

### Contratos com o Unique

- **Mensagem do Concierge:** `POST /concierge/events` com `{ conversationId, companyId, requesterName, requesterEmail?, text }`. Cabeçalhos `x-workflow-timestamp` e `x-workflow-signature` (HMAC-SHA256 de `<timestamp>.<corpo>` com o segredo compartilhado; vale por 5 minutos). No Unique: PR Kipon-Co/Unique#6584.
- **Nota no Concierge:** o Workflow Auto chama `ConciergeReplyUrl` com `{ conversationId, text }`, assinado do mesmo jeito. O Unique grava como nota interna: nesta fase nada chega ao cliente por aqui. Depois de cada triagem vai uma nota com o que o agente entendeu e a resposta sugerida.
- **Correção:** `repository_dispatch` com `event_type: workflow-auto-fix` e `client_payload { caseId, client, module, understood, callbackUrl }`. O workflow responde em `callbackUrl` com `{ caseId, prUrl?, checksPassed, summary }`, assinado. Só PR com checagens passando vira "resolvido".

## Custo

Tudo é cobrado por uso; parado, custa perto de zero.

| Recurso | Cobrança |
| --- | --- |
| Lambda (arm64, 256 MB) | por chamada; cabe no nível gratuito no volume de uma POC |
| Step Functions Standard | por transição de estado; esperar a pessoa não cobra |
| DynamoDB sob demanda | por leitura e escrita |
| API Gateway HTTP API | por requisição |
| CloudWatch Logs | retenção de 14 dias |

Sem NAT Gateway, sem VPC, sem banco ligado, sem contêiner rodando. O custo real da POC é o da triagem, que escolhe o modelo pela complexidade:

| Situação | Modelo |
| --- | --- |
| Todo pedido, primeira leitura | rápido (`ModelFast`) |
| O rápido marcou como complexo, ou não respondeu | intermediário (`ModelMid`) |
| Uma pessoa devolveu o caso com contexto novo | intermediário direto |
| Qualquer modelo classificou como bug claro (pode autorizar ação) | forte (`ModelStrong`) confirma |

A conta AWS ainda não tem acesso aos modelos Claude 5 no Bedrock (403 em 27/11/2026). Por isso os padrões são os mais novos que ela consegue chamar: Haiku 4.5, Sonnet 4.6 e Opus 4.6. Quando o acesso for liberado, troque para `us.anthropic.claude-haiku-5-5`, `-sonnet-5-5` e `-opus-5-5`.

Cada modelo recebe a leitura do anterior (módulo, categoria, entendimento e motivo) como ponto de partida, com a instrução de conferir e discordar se a evidência não sustentar. O modelo final fica em `triageModel` e a categoria da primeira leitura em `firstPassKind`, para medir quanto eles discordam. 

## Rodar

```bash
npm install
```

```bash
npm run typecheck
```

```bash
npm test
```

```bash
npm run deploy -- --guided --capabilities CAPABILITY_IAM --parameter-overrides PanelToken=<token>
```
