# Paper e Cloud • execução simulada V5.1

## Ativação e transição

Depois de integrar a mudança, carregue o painel atualizado para publicar o saldo local e o livro de posições. Um livro vazio é identificado por openCount igual a zero, pois o Firebase remove arrays vazios. O worker exige uma primeira sincronização válida e o comando operacional do Desk. O próximo turno do coletor precisa carregar a versão 5.1.0. Para conferir a transição, mantenha o Desk pausado e verifique unifiedPaper em telegram_cloud_state e discoverySources em desk_live_radar. A pausa bloqueia novas entradas automáticas e mantém a gestão das posições.

O worker avalia o Super Panel e a seleção LONG/SHORT do Cloud sobre o lote eAssets. O Top 35 e o mínimo de 753 negócios por minuto continuam nos dois filtros. A união preserva candidatos de uma única origem e agrupa coincidências por ativo e direção. A auditoria E1/E2/E3 decide cada oportunidade. Somente uma posição por símbolo pode ser aberta pelo worker. A preferência Auto-Paper local deixa de disparar uma segunda abertura quando o navegador recebe unifiedPaper. Ordens manuais e a ponte Chart/Backtest continuam locais e dependem do navegador.

## Gestão e aprendizado

- O novo livro usa surfPresetVersion 2. O navegador e o worker compartilham dimensionamento, custos, proteção, parciais, alvo Surf e vácuo. O Cloud mantém a defesa BTC/G5. O timeout e a Killzone antigos só gerenciam posições legadas.
- A fração de cada parcial usa a quantidade inicial, limitada pelo saldo. Uma parcial de 25% em cada nível deixa 50%. Os custos de 0,15% incidem na média dos preços de cada perna.
- O saldo local e o resultado acumulado das posições V2 fechadas ficam separados para evitar dupla contagem. As parciais de posições Cloud ainda abertas integram o resultado da posição até o fechamento. Registros antigos sem quantidade continuam sem estimativa em dólares. O dia operacional vira em UTC.
- Os 12 votos deixam de ser gerados. Os cálculos institucionais ainda fornecem evidências dos pilares, estrutura de stop, perfil e confirmação de reentrada. A direção vem da descoberta. O timeframe é o do Desk. OOS continua nas métricas e nas variáveis históricas do modelo, sem veto direto no Cloud.
- O ML mantém o modelo 16D existente e aprende em 8 dimensões por estratégia e direção. A participação do especialista online cresce linearmente até 50 amostras rotuladas. Esse parâmetro é inicial e precisa de validação histórica. MFE e MAE medem excursão e não transformam prejuízo em vitória. O treinamento offline fica disponível manualmente.

## Verificação e limites

Execute node --test tests/*.test.cjs tests/engine-control-contract.test.js. Os testes usam serviços simulados. Para validar a implantação, confira um ciclo de abertura, duas parciais, fechamento, saldo, Telegram e reinício em uma base de demonstração isolada.

O worker observa preços por consulta e recupera minutos completos perdidos na janela de 30 candles. Se stop e alvo aparecem no mesmo minuto recuperado, prevalece o stop anterior. O navegador usa ticks. Pode haver diferenças de preço, movimentos entre consultas e lacunas maiores do que a janela. Os livros são sincronizados por snapshots. Uma abertura manual simultânea à leitura do worker ainda pode causar conflito.

Para reverter, pause entradas e conclua ou reconcilie as posições V2 antes de voltar ao worker anterior, que não conhece essa versão. Preserve o histórico Firebase.
