#!/usr/bin/env bash
# Starts the images `wellness-migrate` and `wellness-api` with an empty database, and checks that the
# backend becomes healthy and stops when asked. Removes everything it started.
set -euo pipefail

name="wellness-image-test-$$"
cleanup() {
  docker rm -f "$name-api" "$name-db" "$name-redis" >/dev/null 2>&1 || true
  docker network rm "$name" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker network create "$name" >/dev/null
docker run -d --name "$name-redis" --network "$name" redis:8-alpine >/dev/null
docker run -d --name "$name-db" --network "$name" -e POSTGRES_PASSWORD=test postgres:17-alpine >/dev/null
database="postgresql://postgres:test@$name-db:5432/postgres"
# Asked over the network: while it sets itself up, the database answers only inside its container.
until docker exec "$name-db" pg_isready -q -h "$name-db" -U postgres; do sleep 1; done

docker run --rm --network "$name" -e DATABASE_URL="$database" wellness-migrate

# The settings for local development, which use the mocks, with the addresses of this network.
# Read-only, as in the cloud.
docker run -d --read-only --name "$name-api" --network "$name" --env-file backend/.env.example \
  -e DATABASE_URL="$database" -e REDIS_URL="redis://$name-redis:6379" \
  -e NODE_EXTRA_CA_CERTS=/app/rds-ca.pem wellness-api >/dev/null

for _ in $(seq 60); do
  if docker exec "$name-api" wget -qO- http://127.0.0.1:3000/health; then
    echo
    # Its files are not compiled, so they could be missing from the image.
    docker exec "$name-api" wget -qO- http://127.0.0.1:3000/doctor-visit/page.js >/dev/null
    docker stop -t 20 "$name-api" >/dev/null
    code=$(docker inspect -f '{{.State.ExitCode}}' "$name-api")
    # 137 means that it did not stop by itself and was killed.
    if [ "$code" = 137 ]; then
      echo 'The backend does not stop when asked.'
      exit 1
    fi
    echo "Healthy, and stopped with code $code."
    exit 0
  fi
  sleep 1
done
docker logs "$name-api" | tail -50
echo 'The backend did not become healthy.'
exit 1
