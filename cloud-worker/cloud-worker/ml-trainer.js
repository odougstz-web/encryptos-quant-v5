{
"name": "Encryptos Real ML Trainer",
"on": {
"schedule": [
{ "cron": "15 */2 * * *" }
],
"workflow_dispatch": {
"inputs": {
"max_coins": {
"description": "Quantidade de moedas para minerar e treinar",
"required": false,
"default": "24"
}
}
}
},
"concurrency": {
"group": "encryptos-ml-trainer-v1",
"cancel-in-progress": true
},
"jobs": {
"train_ml": {
"runs-on": "ubuntu-24.04",
"timeout-minutes": 10,
"steps": [
{
"name": "Baixar repositorio",
"uses": "actions/checkout@v4"
},
{
"name": "Configurar Node.js 20",
"uses": "actions/setup-node@v4",
"with": { "node-version": "20" }
},
{
"name": "Minerar Velas, Gravar no Supabase e Treinar Pesos 16D",
"env": {
"FIREBASE_DB_URL": "${{ secrets.FIREBASE_DB_URL }}",
"FIREBASE_SECRET": "${{ secrets.FIREBASE_SECRET }}",
"SUPABASE_URL": "${{ secrets.SUPABASE_URL }}",
"SUPABASE_KEY": "${{ secrets.SUPABASE_KEY }}",
"ML_MAX_COINS": "${{ inputs.max_coins || '24' }}"
},
"run": "TR_FILE=$(find . -iname 'ml-trainer.js' \vert{} head -n 1); if [ -z "$TR_FILE" ]; then echo 'Arquivo ml-trainer.js nao encontrado!'; exit 1; fi; node --check "$TR_FILE" && node "$TR_FILE""
}
]
}
}
}
