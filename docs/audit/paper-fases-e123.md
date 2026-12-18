# Paper: fases não são moldes de entrada

F1 e F2 descrevem recuperação/acumulação; F3 descreve ignição antecipada;
F4 confirma rompimento com vários vetores (1,15 é um deles e não é prova
isolada). F5 e F6 descrevem continuação/avanço, não uma nova entrada.
O F6 exibido pelo classificador não comprova stop 0x0 executado no ledger.
A fase mínima do Desk permanece uma política global explícita. Se for F4,
continua podendo segurar um E2 antes de F4, independentemente do A10.

| Molde | Evidência de entrada | O que segura |
| --- | --- | --- |
| E1: pré-ignição/primeira onda | Base/compactação ou causa de raiz, soltura direcional, tridente de OI/atividade/força relativa. F1–F3 ajudam a armar; não são ordem. | ARMING sem gatilho, rejeição, esticada, macro contrário ou fluxo insuficiente. Preserva A10 de rompimento/contexto existente. |
| E2: pullback/reload | Toque/reteste ou LPS fechado, fechamento direcional recuperando a EMA21 e preço ainda seguro em relação à média. Para fluxo abaixo do Desk, exige origem real, ausência de pavio/rejeição, base próxima, contexto macro e OI/HFT. | Só recuou, perdeu a média, veio sem dado real de agressão, fluxo contrário ou sem retomada. Não exige romper LTB no reteste. |
| E3: segunda onda | Primeira perna detectada, nova acumulação MTF e rompimento de linha recente ou sweep/reclaim direcional fechado. Continua sob A10 de rompimento/contexto. | Sem primeira perna, sem acumulação, rompimento antigo isolado, sinal oposto ou retomada só em candle aberto. |

No E2, o caminho alternativo usa piso direcional `max(1, 0,8 × mínimo do Desk)`
e o mesmo teto de pavio de 30% usado na exceção contextual existente.
Com Desk em 1,15, 1,03 só confirma quando os demais vetores convergem.
Isso é hipótese de simulação, não calibração histórica.
Nenhuma regra de capital, saídas, cooldown, stop, ledger ou corretora muda.
