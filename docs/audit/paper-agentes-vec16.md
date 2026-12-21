# Agentes Vec16 do Paper Cloud

## Onde acompanhar

No Radar, abra Oportunidades → Vec16 · 12 agentes Paper. Escolha um grupo, um objetivo e, se houver uma avaliação recente, o ativo. A tabela compara os erros de cada agente com os da frequência histórica. A estimativa e o principal fator só aparecem para uma leitura elegível. O painel oculta dados do Radar com mais de dois minutos.

## O que a auditoria encontrou

A entrada LONG passa por evaluateOriginal, que preserva o motor intrabar v1.4. A lista de votos da rotina moderna não participava dessa rota. A entrada guardava mlEntryV3, mas o diário consultava vec16, mantido vazio para separar o aprendizado antigo. O modelo periódico separa ganho e excursão de 16%. Uma excursão e um alvo Surf executado são eventos distintos.

O observador novo é independente da autoridade de execução. Não edita os arquivos históricos do runtime. Não seleciona ordens, classifica posições no Top, aumenta alavancagem, move stops ou envia alertas. O avaliador periódico v3 continua com seu corte temporal próprio e agora descarta fechamentos posteriores à hora da avaliação. O navegador rejeita pesos inválidos ou incompletos e limpa o cache antigo quando a nuvem indica coleta.

## Dados e memória

- O livro canônico é a memória persistente. O worker reaproveita a leitura do ciclo, reconstrói os modelos ao iniciar e reprocessa a sequência quando os exemplos mudam. Não soma o mesmo diário a pesos de rodadas anteriores. Uma correção ou remoção no livro provoca reconstrução. Não há cópia privada do livro no código.
- São elegíveis posições encerradas do Paper Cloud LONG com recibo v1.4 íntegro, histórico correspondente, preço, stop inicial, horário, origem USD-M e Vec16 válido da decisão. A série inclui recibos verificados anteriores à implantação. Duplicatas na mesma vela canônica, importações legadas, resets, fechamentos manuais e registros sem origem comprovada ficam fora. O arquivo de sinais curados e os replays servem como controles externos.
- O extrato acrescenta esquema, instante, evento, contexto e estimativas na entrada. O campo original de execução permanece separado. O observador trabalha com o vetor criado pelo próprio runtime. As demais codificações de 16 dimensões não são intercambiáveis. O painel lista dimensões constantes no grupo. Uma variável numérica gerada pelo encoder histórico pode ser uma aproximação, inclusive nos campos de livro ou de fluxo.
- O contexto adicional usa velas USD-M fechadas e observadas antes da decisão. Para cada uma das últimas cinco velas de 1m, examina o teto das 12 anteriores de 5m, fixado antes do cruzamento. Registra toque, devolução, sequência de fechamentos e varredura com retomada. A retomada exige também aceitação acima da caixa de 15m. Sem dados para verificar a varredura, o rompimento recebe uma categoria própria. A fase complementar usa 5m e 15m para F2 a F6. Sem base de 1h e 4h, abstém-se de declarar F1. O nível defendido não substitui o stop.
- Os 12 especialistas usam subconjuntos explícitos do Vec16 e indicadores de disponibilidade do contexto. A1 acompanha regime, A2 LSR, A3 OI e fluxo, A4 caixa, A5 força relativa, A6 liquidez, A7 risco, A8 proteção, A9 atividade, A10 agressão, A11 LTB e A12 o conjunto das 16 dimensões. Os sinais de LTB são os da entrada original. Não se presume rompimento recente.

## Validação

Cada par de estratégia e período tem 12 regressões logísticas independentes por objetivo. Os três objetivos são lucro após taxas, alcance de Liq1 pelo estágio registrado e toque na referência Surf. Um zero é ausência de lucro. Dados ausentes no alvo não viram negativos. No preset 2 com alvo fixo, a execução no alvo era imediata. Entram o encerramento explícito no alvo e as saídas por stop ou escada com alvo válido e registro explícito de que ele não foi tocado. Uma realização total por parciais sem confirmação do toque fica de fora. Os valores financeiros por rota usam o líquido informado pelo livro.

Cada previsão usa apenas resultados fechados estritamente antes da entrada. Empates de horário favorecem a previsão. O ajuste por gradiente ocorre no fechamento com regularização e passo limitado. A comparação usa erro quadrático de probabilidade (Brier) contra a taxa histórica suavizada, calculada naquele instante. Após cinco exemplos de cada classe começa a avaliação sequencial. Com pelo menos 30 previsões e cinco de cada classe entre as últimas 60, exibe-se uma estimativa apenas se o erro for menor que a referência. Uma piora retira a estimativa. Esses parâmetros são escolhas experimentais. A seleção de vários especialistas não comprova superioridade estatística nem rentabilidade.

Só há desfecho para entradas realizadas. A tabela não mede a qualidade dos ativos vetados ou a reação a outra saída. Antes de usar qualquer estimativa na execução, é preciso observar períodos novos, concentração por ativo, resultados após custos e perda máxima. A reversão do código não exige apagar o histórico ou os vetores.

Testes locais com Node.js 20 ou superior

```sh
node --test tests/*.test.cjs tests/*.test.js
```
