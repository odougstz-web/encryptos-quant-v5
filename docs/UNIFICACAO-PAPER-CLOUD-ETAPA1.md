# Unificação Paper Bot + Telegram Cloud — Etapa 1

## Decisão de arquitetura

Paper Bot e Telegram Cloud pertencem ao mesmo sistema. A arquitetura-alvo é um núcleo comum de análise, decisão, plano de risco e gestão de posição, com adaptadores de dados, persistência e notificação para navegador e nuvem. Eles não devem desenvolver árvores estratégicas independentes.

## O que esta etapa implementa

O Super Painel preserva seu funil e a decisão compartilhada E1/E2/E3. Quando o Desk está em modo ADAPTIVE, o Paper passa a chamar o mesmo `EncryptosAdaptiveRisk.computePersonalizedTradePlan()` que o caminho Cloud usa por meio do motor institucional:

- stop estrutural anti-violin por ativo, ATR, contexto/trap e liquidez;
- alavancagem personalizada limitada pelo teto global do Desk e pelo tier do ativo;
- validação de símbolo, lado, preço, stop e alavancagem antes de abrir;
- bloqueio da entrada quando o plano adaptativo estiver indisponível, inválido ou inviável;
- persistência do plano completo na posição para auditoria.

O plano é usado também quando o Desk escolhe stop ATR/FIXED_PCT para calcular a alavancagem adaptativa. Nesses modos, o stop explícito configurado no Desk continua prevalecendo.

## O que permanece do Paper Bot

- Universo, seleção, confirmação e gatilhos E1/E2/E3 do Super Painel.
- Dimensionamento de quantidade, notional e margem com o patrimônio real do livro Paper; o `sizing.qty` estimado pelo Cloud nunca é copiado.
- Escada de BE, parciais, Surf, stop de gestão, registro de Gross/Fees/Net, cooldown e ledger Paper.
- FIXED continua sendo override explícito de alavancagem.
- Scanner Cloud 24/7, shortlist, cinco pilares, 12 agentes, ML especializado, OOS e notificações não são apagados nem reescritos nesta etapa.

## Limite desta etapa

Isto unifica o planejador adaptativo entre os dois caminhos, mas ainda não transforma toda a análise Cloud e o Paper em um único pipeline de decisão/executor. A decisão profunda do Cloud (cinco pilares, ML, OOS e agentes) continua sendo uma entrada própria; o Super Painel mantém sua seleção atual. O plano de risco agora é compartilhado, mas cada scanner ainda pode apresentar oportunidades diferentes.

Também não unifica ainda a gestão completa de posição. O Paper continua com seu gestor/ledger local e o Cloud continua com seu gestor/estado Firebase. A sincronização de posições e limites da PR #96 é uma camada operacional, não substitui um registro canônico e transições atômicas.

## Próximas etapas da fusão de verdade

1. Definir um contrato canônico de oportunidade (símbolo, lado, TF, E1/E2/E3, dados fechados, métricas, decisão, veto, agentes, OOS, ML e proveniência) e fazer os dois scanners alimentarem o mesmo avaliador, sem descartar as entradas Cloud que tenham confirmação válida.
2. Extrair o gestor de posição Paper/Cloud para uma máquina de estados compartilhada baseada no Surf/BE/parciais/stop, mantendo adaptadores locais e Firebase.
3. Tornar abertura, parcial, BE, stop e fechamento idempotentes, com um ID canônico de posição e reconciliação dos dois livros.
4. Comparar entradas Paper vs Cloud por lado, estratégia, TF, custos, MFE/MAE, Net, drawdown e qualidade OOS antes de mudar qualquer threshold ou remover sinal.
5. Migrar em etapas, com shadow/replay e rollback, sem substituir simultaneamente o motor em produção.

## Critérios de validação desta etapa

- Modo ADAPTIVE chama o planejador comum em Paper.
- O plano é validado antes de qualquer entrada.
- STRUCTURAL usa o stop adaptativo com a alavancagem correspondente.
- ATR/FIXED_PCT preserva o stop Desk e ainda pode usar a alavancagem adaptativa.
- FIXED preserva alavancagem fixa.
- Quantidade/margem continuam calculadas pela banca Paper.
- Escada BE/parciais/Surf e o ledger Paper continuam como autoridade local.
- Nenhum filtro E1/E2/E3, agente Cloud ou regra do worker é removido nesta etapa.
