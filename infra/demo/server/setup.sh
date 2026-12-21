#!/bin/bash
# Runs once, when the demo server is first started. Terraform fills in the values of compose,
# update, registry, region and host.
set -euo pipefail

dnf install -y docker
mkdir -p /usr/local/lib/docker/cli-plugins
curl -sSfL -o /usr/local/lib/docker/cli-plugins/docker-compose \
  https://github.com/docker/compose/releases/download/v5.8.1/docker-compose-linux-x86_64
echo "cf2713394ca63900da5d00e0be12045634cea93a504e1ab2f2ae24eed7f2d359  /usr/local/lib/docker/cli-plugins/docker-compose" | sha256sum --check
chmod 755 /usr/local/lib/docker/cli-plugins/docker-compose
systemctl enable --now docker

# PostgreSQL, the backend and the build of the images need more than 2 GB at times.
if [ ! -f /swapfile ]; then
  dd if=/dev/zero of=/swapfile bs=1M count=2048 status=none
  chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  echo '/swapfile none swap defaults 0 0' >> /etc/fstab
fi

mkdir -p /opt/wellness
cd /opt/wellness
cat > compose.yaml <<'COMPOSE'
${compose}
COMPOSE
cat > update <<'UPDATE'
${update}
UPDATE
chmod 700 update

# Made here, so that they are on this server only.
if [ ! -f .env ]; then
  umask 077
  cat > .env <<ENV
REGION=${region}
REGISTRY=${registry}
HOST=${host}
TAG=none
DATABASE_PASSWORD=$(openssl rand -hex 24)
OTP_SECRET=$(openssl rand -hex 32)
JWT_SECRET=$(openssl rand -hex 32)
POLICY_NUMBER_KEY=$(openssl rand -base64 32)
ENV
fi
echo "Ready for: /opt/wellness/update <tag>"
