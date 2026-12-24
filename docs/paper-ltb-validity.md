# PAPER: prova estrutural de uma nova onda
A referência histórica v1.4 é preservada byte a byte. Seu seletor, triad, risco,
E1/E2, spring/sweep e gestão de posições continuam sendo a base. Esta correção
se aplica ao E3 originalmente aprovado com prova de LTB.

- Reconstrução causal do gráfico, exclusivamente com velas finais USD-M
  contíguas de 1m/5m disponíveis no stream; sem requisição adicional.
- Uma perda de LTA de 5m nas últimas três velas, ou a perda de LTA de 1m
  nas últimas seis velas dentro de 5m ainda danificado, precisa coincidir
  com preço e último fechamento abaixo da resistência de 1m vigente.
  O rompimento anterior à falha não pode servir de prova de **nova** onda.
  Uma nova base 5m defendida não configura perda antiga pendente.
- Usa a mesma avaliação original com a prova invalidada retirada antes
  de calcular gatilho, pontuação e escolha de molde. Uma ruptura nova,
  após a falha, ou spring/sweep independente continua elegível pela lógica
  original; não há filtro universal por EMA, LSR, score ou idade da LTB.
- Quando o E3 perde a prova e o seletor tenta trocar de molde sem a gaveta
  correspondente, aguarda a nova estrutura. Uma recuperação do watcher
  de stop não reativa prova obsoleta. A falta de dados não é convertida
  em derrota nem falsifica uma entrada. A proteção original permanece.
- Recibo `ltbValidity`: estado, cobertura, pivôs, TF e momento da quebra,
  prova retirada e pontuações antes/depois; `legacyOriginal` não sobrescrito.
  Não há mudança de execução, sizing, seleção, stop, parciais ou posições.
- Controles: teste determinístico usa o runtime verdadeiro e remove gatilho
  e pontos obsoletos; fixtures de geometria normalizadas e anonimizadas
  preservam apenas OHLC relativos, sem IDs ou resultados financeiros.
  A reconstrução de velas comprova o contexto, não a execução intrabar
  exata nem o resultado futuro. Avaliar prospectivamente em PAPER; não
  publicar em produção real.
