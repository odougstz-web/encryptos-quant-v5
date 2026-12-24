# Refinamento da condução PAPER sem substituir o Surf
A gestão v3 continua sendo a base: stop inicial, Liq1/Liq2, 0x0 líquido,
pivôs e liquidez dinâmica. Uma escada de 15m pode complementar o trail
somente em novas posições com `paperSurfAdaptiveVersion: 1`.

- Exige parcial realmente contabilizada, quantidade restante consistente e
  velas finais USD-M contíguas. Uma sequência de máximas/mínimas ascendentes
  e fechamento acima da máxima precedente confirma um fundo defendido.
- A extensão exige três fechamentos de 1h disponíveis. Enquanto máximas,
  mínimas e fechamentos de 1h continuam subindo, a escada curta não sobe
  o stop, inclusive entre Liq1 e Liq2. Ausência de 1h não equivale a fraqueza.
- Uma escada já violada não é aproveitada. Só aceita certificado estrutural
  mais novo e stop estritamente mais apertado, abaixo da cotação observada.
  Liquidez firme existente ou bolsão inferior estimado perto do pivot pode
  dar espaço, usando os mesmos limites do trail original; não representa
  execução de liquidação efetiva.
- Não muda configuração, posições anteriores, risco, quantidade nem alvos
  fixos; não cria parcials adicionais. O trail original permanece disponível.
- Replays comparáveis em 1m usaram a versão v3 no controle e o novo código
  na hipótese, com mesma entrada, lote, taxas, stop e até 24h de percurso.
  Não reconstituem ticks, livro de ofertas, latência ou eAssets históricos.
  Hipóteses mais curtas foram descartadas por cortarem ondas antigas.
  O ganho de replay não é retorno de carteira, não é garantia de
  generalização e não substitui teste PAPER prospectivo.

Reprodução offline (exportação privada de eventos CLOSED do Ledger, sem
versionar a exportação; diretório com arquivos `ATIVO-1m.json`,
`ATIVO-5m.json`, `ATIVO-1h.json` no formato nativo Binance USD-M):

```sh
node tools/replay-adaptive-surf.cjs events.json market-dir 2026-12-23T20:23:00-03:00
```

O replay compara apenas entradas reais já registradas; lacunas são excluídas,
saídas provisórias são marcadas e o resultado não simula uma carteira.
