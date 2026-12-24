# PAPER: observação seletiva da PR #137
Esta contribuição é **somente observacional**, para analisar decisões do motor já existente.
Usa o contexto Timeline/eAssets nativo já coletado, sem nova leitura de site, Firebase, ordem,
modelo de risco, janela de preços ou estratégia.

- `structureAudit.rangeLiquidityContext` e `entryJournal.rangeLiquidityContext` mostram R4/R5→R0–2
  entre dois recibos (não horário de candle). A transição só existe com amostras anteriores válidas,
  separadas por até 120 s; sem o anterior não se conclui rompimento. Registra fluxo observado no
  TF candidato: OI, LSR, EXP/BTC, e atividade em 1m (753 trades/min é referência descritiva).
  Atividade ou fluxo faltante permanece nulo; nenhum requisito novo de entrada.
- Associar o recibo original LONG do motor ao símbolo, TF, setup e instante exatos apenas descreve
  rota qualificada; não prova abertura do Ledger nem fechamento de um rompimento.
- Corredor é apenas distância/RR líquido estimado à parede firme, não spoof, observada no livro
  Binance USD-M do próprio contrato, usando stop e entrada do **plano existente**. Exige timestamp
  real do livro até 75 s. Ausência de livro, risco, parede firme ou contrato exato é indisponível
  (não significa espaço livre e nunca veta).
- Se a publicação de mercado ou tape falha (inclusive HTTP 451), a amostra nativa ainda pode
  aparecer como observação no recibo de cobertura, sem gatilho, plano ou corredor fabricado.
- Não altera rank, E1/E2/E3, entrada, veto, plano estrutural, sizing, stop, surf ou aprendizado.
  Não adiciona contexto às features ML. Mantém o Ledger como única confirmação de abertura.
