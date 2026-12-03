#!/bin/sh
set -eu

# uso: entrypoint.sh api | worker | migrate | seed
case "${1:-api}" in
  api)
    node node_modules/typeorm/cli.js -d dist/common/infra/typeorm/index.js migration:run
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
