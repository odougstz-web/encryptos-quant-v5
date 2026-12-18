# Ledger Paper canônico e migração de executores

## Objetivo

O `paper_execution_ledger` é o livro canônico de identidade, reserva e estado de posições Paper. Cloud, Paper Radar e Paper Terminal continuam com gestores locais de preço/saída nesta etapa, mas nenhuma nova posição deve ser considerada aberta antes de uma reserva e um commit confirmados no ledger.

A implementação é uma camada de coordenação e migração. Não ativa execução em corretora, não envia ordens reais e não altera filtros de descoberta, classificação E1/E2/E3, sizing, stops ou regras de saída.

## Armazenamento e concorrência

- Caminho RTDB: `encryptos_v5/paper_execution_ledger`.
- Cada operação lê o documento com `X-Firebase-ETag: true` e escreve com `If-Match`.
- HTTP 412 força uma nova leitura e repetição limitada. Falta de ETag, timeout, indisponibilidade ou conflito persistente bloqueia novas entradas.
- `reserveOpen` verifica chave de idempotência, símbolo duplicado, reservas ativas, exposição total/direcional e margem disponível dentro da mesma transação condicional.
- `commitOpen` transforma a reserva em posição canônica somente quando ID, símbolo e direção correspondem.
- `closePosition` é idempotente e registra o closeRecord junto do estado CLOSED.

## Estados

```text
RESERVED --commitOpen--> OPEN --closePosition--> CLOSED
    |                       |
    +--release/expiry       +--setClosing--> CLOSING --closePosition--> CLOSED
```

Uma reserva expirada não pode ser confirmada. Uma posição OPEN/CLOSING continua consumindo exposição. Uma chave de idempotência já encerrada não permite abrir a mesma ordem novamente.

## Migração dos livros existentes

O primeiro ciclo importa snapshots existentes de Radar, Terminal e Cloud como posições legadas. IDs de posições Cloud antigas são normalizados de forma estável a partir do ID original ou da identidade histórica do sinal.

A reconciliação compara o ledger com os livros observados e registra divergências:
- canonical-only: posição está no ledger, mas não no snapshot do executor;
- book-only: posição está em um snapshot, mas ainda não no ledger;
- field mismatch: identidade, símbolo ou direção divergente;
- expired reservation: reserva não confirmada dentro do TTL.

A reconciliação é somente observacional. Snapshot ausente, página offline ou divergência não fecham posições nem inventam PnL. Uma posição canônica sem snapshot permanece reservada e bloqueia duplicatas até investigação/reparação explícita.

## Recuperação após reinício

No boot, Cloud, Radar e Terminal consultam o ledger:
- OPEN/CLOSING com snapshot é restaurada no gestor correspondente;
- CLOSED ainda presente no livro local é removida e o closeRecord é recuperado no diário;
- a recuperação é idempotente: a mesma posição não duplica diário, equity nem treinamento;
- posições sem snapshot são reportadas como órfãs, sem reconstrução especulativa.

O Cloud persiste o snapshot final dentro do closeRecord para recuperar efeitos de histórico/ML se o processo cair depois do commit canônico e antes de persistir `telegram_cloud_state`.

## Shadow comparison

O relatório `paperShadow` compara três etapas de decisão do mesmo ciclo:
- `SUPER_PANEL_REFERENCE`: qualificação do caminho de descoberta já usado pelo Super Panel. Isso é uma referência operacional atual, não uma cópia executável do motor histórico antigo;
- `CURRENT_CLOUD_AUDIT`: resultado da auditoria E1/E2/E3 atualmente executada pelo Cloud;
- `CANONICAL_EXECUTION_GATE`: decisão final após pausa, exposição, margem, reserva atômica e confirmação de abertura.

O resultado é `SHADOW_ONLY`. Ele mede divergência de pipeline, não é ainda um benchmark estatístico entre três motores independentes ou entre a implementação histórica e uma nova implementação de ticks/saídas. Não abre, fecha, altera sizing ou muda o vencedor de estratégia. Os últimos resultados são limitados para manter o documento leve.

## Critérios de implantação

1. Fazer deploy em ambiente de demonstração com Firebase RTDB, ETag e regras de acesso validadas.
2. Confirmar que Paper Radar, Terminal e Cloud usam o mesmo `paper_execution_ledger` URL/credencial.
3. Verificar duas instâncias concorrentes reservando o mesmo símbolo: apenas uma deve confirmar.
4. Reiniciar navegador e worker com posições abertas e comparar quantidade, stop, parciais e IDs.
5. Forçar falha de rede durante reserva/fechamento; nenhuma posição deve desaparecer do ledger.
6. Comparar shadow logs por amostra suficiente antes de desativar qualquer gestor legado.

## Limitações conhecidas desta etapa

- Os três gestores locais ainda contêm suas próprias regras de tick/saída. O ledger unifica reserva, identidade, estado e reconciliação, mas ainda não é um único position manager.
- `paperbot_local_open_state` e `telegram_cloud_state` continuam como espelhos/telemetria; o ledger é a referência para identidade e status, não para reescrever automaticamente estratégias ou saldos legados.
- Um snapshot sem quantidade/PnL confiável não gera PnL USD. Dados históricos incompletos permanecem identificados como incompletos.
- A disponibilidade efetiva depende das regras RTDB, CORS/ETag no cliente browser e credenciais configuradas. Testes mockados não substituem um ensaio operacional isolado.
- Contagem diária de operações, drawdown diário e pausas por sequência de perdas ainda são avaliados por cada executor; não são reservados atomicamente no ledger nesta etapa. Os guardrails locais continuam ativos, mas a unificação atômica dessas cotas é trabalho posterior.
- Não desativar os caminhos de gestão existentes até concluir shadow testing e reconciliação em conta demo.

## Rollback

Pausar novas entradas antes de reverter. Preservar `paper_execution_ledger` e os snapshots históricos. Não remover posições canônicas nem converter reservas abertas em fechadas como parte do rollback. Retornar ao executor anterior só após reconciliar manualmente todas as posições OPEN/CLOSING.
