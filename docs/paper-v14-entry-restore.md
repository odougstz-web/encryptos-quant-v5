# Paper: referência de entrada LONG v1.4

Referência: `448302c6cf8d691b8fd4f3d8ec3a1fc784b1ac20`, função
`auditCoinAcross3Engines`. O módulo de replay restaura os predicados e o
desempate das três estratégias do Super Painel v1.4. Não restaura o painel nem
afirma qual sub-regra disparou operações antigas sem snapshot contemporâneo.

| Estratégia | Gatilho histórico |
| --- | --- |
| E1 | Liberação de caixa, inclusive na vela corrente, com continuação ou taker do fechamento |
| E2 | LPS de reacumulação Wyckoff ou retomada da EMA21 na faixa histórica de distância da EMA29 |
| E3 | LTB rompida, Spring/varredura recuperada ou contexto de segunda onda com liberação/pavio |

O tridente, os escudos históricos e a precedência são preservados. O módulo puro não altera posições, ranking, fontes, gerenciamento ou LSR. SHORT não foi simetrizado.

`evaluateLegacyLongEntry({...})` consome os insumos já derivados da versão
histórica. Para preparar o replay, recuperar exatamente o funil e as features
históricas no instante observado; não substituir a vela aberta pelo OHLC
final da vela, nem transformar dados ausentes em sinal. Separar 
`LEGACY_TRIGGERED` de abertura Paper; esse resultado não é recibo do Ledger.

## Integração Paper Cloud (5.5.2)

O worker aplica a decisão v1.4 apenas a LONG já qualificado no Super Painel.
SHORT e oportunidades vindas de rotas sem linha qualificada continuam usando
o contrato de vela fechada. A shortlist e sua ordem não mudam. São as regras
de entrada v1.4 sobre a coleta/configuração vigente, não um rollback do site,
da versão do otimizador ou do calendário de operações. Na interface local, o
Radar e a decisão Cloud continuam sendo identificados separadamente.

O recibo intrabar exige histórico USD-M contíguo, a mesma vela/fonte e
snapshot eAssets do período corrente. Traz preço e hora de observação; expira
na virada de vela ou por cotação antiga. É verificado antes da reserva e
antes do commit. Reutiliza a chave da vela do Ledger e não grava uma falsa
confirmação de fechamento. O limite de 45 velas vem do v1.4; na partida do
WebSocket ainda pode haver espera mesmo quando a rota de fechamento já está
aquecida.

Não se exige segundo gatilho em vela fechada, nem novo veto global de EMA,
score ou ML em cima das regras v1.4. O shielding histórico permanece, assim
como universo, limites do Ledger, macro BTC/MTF, cooldown, gestão de risco,
stops, 0x0 e posição exclusivamente Paper.
