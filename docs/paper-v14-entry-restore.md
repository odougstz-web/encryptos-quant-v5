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

O tridente, os escudos históricos e a precedência são preservados. Posições,
ranking, fontes, gerenciamento, LSR, Telegram e worker não são alterados por
este módulo. SHORT não foi simetrizado.

`evaluateLegacyLongEntry({...})` consome os insumos já derivados da versão
histórica. Para preparar o replay, recuperar exatamente o funil e as features
históricas no instante observado; não substituir a vela aberta pelo OHLC
final da vela, nem transformar dados ausentes em sinal. Separar 
`LEGACY_TRIGGERED` de abertura Paper; esse resultado não é recibo do Ledger.

A integração do worker precisa de um contrato explícito para eventos
intrabar da fonte oficial, com identidade, instante de observação,
expiração, invalidação e deduplicação. Não converter decisão intrabar em
recibo de rompimento em vela fechada. Antes de ativar, comparar por estratégia
nas mesmas oportunidades com dados suficientes e validar a reserva Paper,
sem alterar o ranking ou a política de risco.
