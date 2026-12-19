# Paper 5.5.3 — autoridade v1.4 e reconciliação de evidências

Base: PR #143 (ad46d80), que recuperou os gatilhos LONG de 448302c sem reverter o app.
A estratégia original E1/E2/E3 permanece intacta. A seleção LONG do worker fica limitada
às linhas qualificadas do Super Painel (incluindo ARMING para observação); o recibo
intrabar v1.4 precisa ser aprovado antes da reserva e do commit. A shortlist Cloud e
o Radar podem adicionar contexto, não substituir a estratégia. SHORT, Top 35 / 753
trades/min, configuração Desk, proteção macro, quarentena, cooldown, sizing, stops,
parciais e ledger atômico não mudam.

O dossiê de 19/12 tinha 14 rótulos negativos do **Tracker**, não operações confirmadas.
O worker passou a retirar `watching` e `history` do estado Telegram após migração ao
ledger; Central e treinador ainda consultavam esses espelhos. A Central agora lê
`paper_execution_ledger/positions`, separa Tracker de operações encerradas, informa
resultados em USD e suas lacunas, identifica versão/commit/ciclo reais do worker e
faz auditoria BTC no TF do registro. Não usa reconstrução retrospectiva como
vetor de entrada confirmado. Perdas com MFE alto não são automaticamente traps.

O treinador lê resultados do ledger em vez do histórico removido. IDs TOP3_ ficam
fora do treino supervisionado e reimportações, mas não são apagados do histórico.
A mineração histórica/curadoria elegível continua com o contrato atual e as
validações de proveniência; não representa performance executada. Não há alteração
na conta, saldo, operações já abertas ou envio real à corretora.

Limites: validação automatizada não prova recuperação de rentabilidade. Sem o
snapshot contemporâneo do eAssets e dados USD-M, não se confirma uma entrada antiga
retrospectivamente. Medir novos ciclos e positionId no ledger após publicação.
