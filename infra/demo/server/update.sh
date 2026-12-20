#!/bin/bash
# Starts version $1 of the backend: /opt/wellness/update <tag>. deploy.sh calls it.
set -euo pipefail
tag=$1
[[ $tag =~ ^[A-Za-z0-9._-]+$ ]] || { echo "Not a version: $tag" >&2; exit 1; }
cd /opt/wellness
source .env
aws ecr get-login-password --region ap-south-1 | docker login -u AWS --password-stdin "$REGISTRY"
sed -i "s/^TAG=.*/TAG=$tag/" .env
docker compose pull --quiet
docker compose up -d --remove-orphans --wait --wait-timeout 300
docker image prune -af --filter until=24h > /dev/null
docker compose ps --format '{{.Service}}: {{.Status}}'
