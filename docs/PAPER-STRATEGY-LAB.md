# Laboratório de ajustes do motor PAPER
O motor v1.4 e o roteador operacional continuam sendo a única autoridade. A aba **Desk > Configurar > Ajustes do motor** registra hipóteses com revisão, motivo e histórico limitado a seis revisões anteriores. Não é uma segunda estratégia operacional.

## Contrato
- `telegram_cloud_config/strategyLab`: campo isolado e versionado; editor compara ETag antes do PUT condicional, confirma por GET. Salvar preferências gerais não grava o laboratório. Nenhum comando de pause, trade, capital, seleção ou stop integra este payload.
- Padrão ORIGINAL, modo SHADOW opcional. Revisões desconhecidas não são sobrescritas. Restaurar apenas preenche o rascunho, cria revisão nova ao salvar. Todas as variáveis são limitadas e validadas no leitor compartilhado.
- `desk_live_radar/strategyLab`: recibo de revisão, parâmetros consumidos, cobertura e observações. Dados antigos/diferentes não são apresentados como confirmados. O worker usa apenas histórico USD-M exato e fechado já recebido; nenhum fetch/enfileiramento adicional, sem novos vetos ou chamadas ao ledger.
- Entradas/reentradas observadas somente com recibo de abertura confirmada; lacuna de microestrutura, retorno à caixa, hard-stop recovery são diagnósticos e não prova de que uma entrada deve ser vetada.
- Surf: observa após as duas parciais, percentuais de lote hipotéticos, relógio candidato de 15m/1h/4h conforme continuidade pós-entrada, perda do fundo micro defendido em fechamentos 15m e devolução spot. Se história faltar, indica cobertura parcial. Não registra P&L de um runner hipotético nem altera tamanho, stop ou parciais.

## Lacunas de partida
| Diagnóstico | Evidência | Variável do estudo |
| --- | --- | --- |
| RIVER: antecipar percepção de perda da estrutura | fundos recentes perdidos antes de stop antigo | fechamentos fora do nível |
| SKYAI: manter um lote para a expansão multi-hora | saída curta apesar da continuação | porcentagem runner, barras de continuidade 1h/4h |
| Reentradas de RIVER | sucessivas aberturas após stop sem nova estrutura local | observação de reentrada |
| LTB macro vs gatilho local | entradas legadas sem confirmação 1m | observação de entrada |

## Próximos testes
A observação não é replay de lucro. Para promover uma hipótese ao PAPER operacional, implementar simulação independente com os mesmos fills/parciais/taxas, sobreviver à saída original e reconstituir em reinícios; medir fora da amostra, registrar resultado por revisão e só então conectar a estratégia aprovada a novas posições. Não alterar posições abertas ou a autoridade de entrada.
