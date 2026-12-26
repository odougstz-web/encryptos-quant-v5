# PAPER 5.6.65 — continuidade da onda após proteção

E1/E2/E3 continuam sob a estratégia existente. Uma saída protegida não
transforma automaticamente a mesma onda em nova oportunidade. O recibo
`waveRenewal` vincula o sinal ao fechamento canônico anterior da mesma sessão,
mostra o setup anterior, o piso original e a reentrada. A memória permanece
limitada à janela existente de seis horas; ela não impõe cooldown.

A espera efetiva é propositalmente estreita: reteste da base da mesma onda
(`RELOAD_FUNDO_DEFENDIDO`), antigo rompimento anterior ao fechamento, preço
acima da saída, ausência de aceitação micro/caixa, demanda compradora abaixo
da metade no último minuto fechado e janela contemporânea eAssets OI
descendente + LSR ascendente. Aceitação de liquidação, nova base, nova
aceitação ou evidência ausente não ativam essa espera. Evidência nativa
contrária invalida a condição. O preço/stop/margem do plano permanecem
inalterados; não muda operações abertas. O estado é registrado no diário
limitado. `paperWaveRenewalPaperEnabled=false` desliga a espera mantendo
a observação. Exclusivamente PAPER.

Validação: de 518 fechamentos históricos consolidados, 25 candidatos
tinham os pré-requisitos básicos e IDs recuperáveis; apenas dois tinham
recibo completo de reentrada/posicionamento que permitia a comparação
direta, com buy share também conferido no candle USD-M. BIRB (51,86%,
LSR descendente, OI plano, spring) permanece elegível; SKYAI (41,20%,
OI descendente, LSR ascendente, reload) aguarda confirmação nova.
Uma observação de cada lado não prova eficácia futura.

Experimentos de saída separados: não adotar uma parcial genérica ao atingir
o gatilho de 0x0, nem mudar o trailing pago só por ausência do diário. A
comparação isolada por candles fechados não reproduz todos os preenchimentos,
livro histórico, funding, arredondamento ou latência. A segunda variante
não mudou os resultados em 34 posições com parciais; não incluída.
Nenhum stop original, seleção, limite de risco ou posição existente muda.
