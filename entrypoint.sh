#!/bin/sh
set -eu

# uso: entrypoint.sh api | worker | migrate | seed
# as migrations rodam em uma etapa unica (servico `migrate` no Compose), nunca na inicializacao de
# cada replica da API, para evitar corrida entre containers subindo juntos
case "${1:-api}" in
  api)
    exec node dist/common/infra/http/index.js
    ;;
  worker)
    exec node dist/worker/index.js
    ;;
  migrate)
    exec node node_modules/typeorm/cli.js -d dist/common/infra/typeorm/index.js migration:run
    ;;
  seed)
    exec node dist/scripts/seed.js
    ;;
  *)
    exec "$@"
    ;;
esac
