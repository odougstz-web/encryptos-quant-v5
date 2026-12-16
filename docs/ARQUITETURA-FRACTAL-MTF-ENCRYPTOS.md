# Arquitetura Fractal Multi-Timeframe — preset oficial Encryptos

**Versão do preset:** `FRACTAL_ROOT_SURF_V1`  
**Aplicação:** Cloud Telegram Worker (sinais/posições virtuais) e Backtest Engine.  
**Horizonte padrão:** 72 horas.  
**Risco:** stop estrutural dimensionado antes de considerar qualquer alavancagem.

## 1. Camadas e autoridade dos timeframes

1. **Causa e permissão — 1D / 4h / 1h + regime BTC.** A moeda precisa mostrar caixa macro R3–R5. O BTC precisa estar saudável para o lado do trade ou a alt precisa demonstrar desacoplamento/força relativa na direção do sinal. A zona central da caixa não é gatilho de raiz.
2. **Gatilho — 5m / 15m.** O timeframe de execução é sempre 5m ou 15m. Um perfil individual aprovado pode preferir 5m; perfis 15m/1h continuam usando o 15m como gatilho, enquanto o perfil 1h é mantido como referência macro. 1m refina a leitura, não escolhe a tese.
3. **Condução — 15m / 1h.** Depois do escudo, pivôs confirmados e estrutura LPS/LPSY conduzem o stop. O ruído de 1m/5m não encerra o surf por si só.
4. **Killzone — liquidez + 1m.** O 1m só reabre autoridade de saída quando a piscina/vácuo é confirmado; exige pelo menos 2 dos 4 sinais de exaustão.

## 2. Roteamento por fase

### E1 — Raiz / início da onda

Pode nascer fora do Top 35 do F1 Copy. Exige macro R3–R5, entrada a até 1,15 ATR da base, RSI descansado (LONG 34–58; SHORT 42–66) e Spring/Sweep-Reclaim, LTB ou rompimento válido.

Os cinco pilares são independentes e precisam de dados observados:
- OI direcional: LONG OI efetivo ≥ 0,15 ou OI 4h ≥ +8; SHORT ≤ -0,15 ou OI 4h ≤ -6.
- LSR real disponível: LONG ≤ 2,15; SHORT ≥ 1,85 (crowding de longs).
- Funding real disponível e fora de crowding: LONG < +0,045%; SHORT > -0,045%.
- EXP-BTC positivo para LONG ou negativo para SHORT (5m ou 1h).
- Absorção: Sweep/Reclaim, LTB recente, pavio de absorção ou candle fechado com taker na direção do trade.

E1 não depende de um backtest de tendência OOS positivo na própria moeda, porque a tese é justamente capturar o início de uma nova acumulação. Essa exceção só existe quando macro, preço na raiz, gatilho e os cinco pilares passam. Ela não autoriza dados ausentes, stop inviável ou corredor sem espaço.

### E2 — Pullback / Reload LPS

Exige Top 35 do F1 Copy e pelo menos 750 trades/minuto, tendência estrutural alinhada, pullback limpo à EMA21, RSI de descanso (LONG 42–62; SHORT 38–58), OI 5m ≥ +5,5 e OI 4h ≥ +15 para LONG (sinais simétricos para SHORT), retomada de taker, LSR/funding e EXP-BTC compatíveis.

### E3 — Segunda pernada / nova caixa

Exige Top 35 do F1 Copy e pelo menos 750 trades/minuto, nova caixa R3–R5 no 15m/1h, fundo mais alto (ou topo mais baixo para SHORT), LTB/rompimento confirmado, OI 5m ≥ +5,5 e OI 4h ≥ +25 para LONG (sinais simétricos para SHORT), HFT, EXP-BTC, LSR, funding e RSI confirmados.

E2/E3 mantêm validação de amostra/backtest/OOS e não herdam a exceção da raiz E1.

## 3. Escada de condução

| Estágio | Gatilho líquido em ROE | Ação | Stop do saldo |
|---|---:|---|---|
| Largada | Entrada na raiz/reload com corredor ≥ 1,25R | 100% do lote | Stop estrutural inicial |
| Escudo | +35% | Sem parcial; manter 100% | 0x0 após custos |
| Parcial 1 | +75% | Realizar 25% | Travar o restante em +25% ROE |
| Parcial 2 | +150% | Realizar mais 25% | Travar o restante em +50% ROE |
| Mega-surf | +350% | Manter os 50% finais | Trail por pivôs/estrutura 15m/1h |

O alvo projetado é informativo e não fecha sozinho os 50% finais. A saída por clímax requer vácuo/piscina de liquidez e pelo menos 2 de 4 sinais: pavio com HFT, OI deixando de apoiar a direção, crowding/RSI de clímax e perda de microestrutura. O limite temporal padrão é 72h; ele é uma proteção de horizonte, não um alvo de lucro.

## 4. Backtest e interpretação

O modo `FRACTAL_MTF_LIQ` usa a mesma escada 35/75/150, horizonte de 72h e saída Killzone 2-de-4. O simulador revalida o stop recém-armado dentro da vela para não ignorar o retorno ao nível de proteção. As features históricas só podem aproximar a perda de microestrutura 1m quando esse campo estiver disponível; ausência não é preenchida com um valor inventado.

**Importante:** o Cloud Telegram Worker aqui gera alertas e acompanha posições virtuais/Paper; este patch não envia ordens reais à corretora. O desempenho passado/backtest não garante lucro nem valida o preset por si só. Antes de qualquer uso com dinheiro real, compare resultados OOS por fase, lado, timeframe e regime BTC, com custos e slippage.
