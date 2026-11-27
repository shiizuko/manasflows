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

## Regras de desenho

- **A certeza vem de portões objetivos** (`Gates` em `src/lib/types.ts`), nunca da confiança que o modelo declara.
- **A mensagem do cliente é entrada não confiável.** Não entra em contexto que tenha segredos de produção ou ferramentas de escrita.
- **Limite na infraestrutura, não no prompt.** O agente terá token só de branch, sem permissão de merge.
- **Toda decisão fica registrada** em `decisions` no caso.

## O que existe hoje

| Parte | Estado |
| --- | --- |
| Entrada pelo Slack (assinatura verificada, sem duplicar caso) | feito, não testado contra o Slack real |
| Tabela de casos (DynamoDB) | feito |
| Pausa para decisão humana (Step Functions `waitForTaskToken`) | feito |
| Rota de decisão do painel | feito |
| Triagem com modelo | **não feito**: todo pedido vai para o painel |
| Entrada pelo Concierge, contexto por cliente, PostHog | não feito |
| Agente que corrige e abre PR | não feito |
| Aviso na thread | não feito |
| Painel de verdade (hoje só o protótipo) | não feito |

Nada foi publicado na AWS ainda.

## Custo

Tudo é cobrado por uso; parado, custa perto de zero.

| Recurso | Cobrança |
| --- | --- |
| Lambda (arm64, 256 MB) | por chamada; cabe no nível gratuito no volume de uma POC |
| Step Functions Standard | por transição de estado; esperar a pessoa não cobra |
| DynamoDB sob demanda | por leitura e escrita |
| API Gateway HTTP API | por requisição |
| CloudWatch Logs | retenção de 14 dias |

Sem NAT Gateway, sem VPC, sem banco ligado, sem contêiner rodando. O custo real da POC vai ser o das chamadas de modelo, que ainda não existem aqui.

## Rodar

```bash
npm install
```

```bash
npm run typecheck
```

```bash
npm run deploy -- --guided --parameter-overrides SlackSigningSecret=<segredo>
```
