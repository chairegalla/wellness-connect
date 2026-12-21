#!/bin/bash
# Builds the backend, sends it to the demo server and starts it there. Run it in Git Bash from the
# root of the repository, signed in to AWS, after `terraform apply` in infra/demo.
set -euo pipefail
cd "$(dirname "$0")/../.."

out() { terraform -chdir=infra/demo output -raw "$1"; }
region=$(out region)
registry=$(out registry)
instance=$(out instance_id)
url=$(out api_url)
# A version can be sent once. Uncommitted changes get the time as well.
tag=$(git rev-parse --short HEAD)
[ -z "$(git status --porcelain)" ] || tag="$tag-$(date +%Y%m%d%H%M%S)"

# The login to ECR lasts 12 hours. Docker gets it from the environment, not with docker login: it
# would save it in the password store of Windows, which refuses something that long.
auth=$(printf 'AWS:%s' "$(aws ecr get-login-password --region "$region")" | base64 | tr -d '\n')
export DOCKER_AUTH_CONFIG="{\"auths\":{\"$registry\":{\"auth\":\"$auth\"}}}"
for target in api migrate; do
  image="$registry/wellness-demo-$target:$tag"
  docker build --platform linux/amd64 -f backend/Dockerfile --target "$target" -t "$image" .
  docker push "$image"
done

echo "Waiting until the server is ready..."
for _ in $(seq 60); do
  state=$(aws ssm describe-instance-information --region "$region" \
    --filters "Key=InstanceIds,Values=$instance" --query 'InstanceInformationList[0].PingStatus' --output text)
  [ "$state" = Online ] && break
  sleep 10
done
[ "$state" = Online ] || { echo "The server does not answer Session Manager." >&2; exit 1; }

command=$(aws ssm send-command --region "$region" --instance-ids "$instance" \
  --document-name AWS-RunShellScript --comment "Start $tag" \
  --parameters "commands=[\"cloud-init status --wait > /dev/null\",\"/opt/wellness/update $tag\"]" \
  --timeout-seconds 900 --query Command.CommandId --output text)
echo "Starting $tag on the server..."
while :; do
  status=$(aws ssm get-command-invocation --region "$region" --command-id "$command" \
    --instance-id "$instance" --query Status --output text 2>/dev/null || echo Pending)
  case $status in Pending | InProgress | Delayed) sleep 10 ;; *) break ;; esac
done
aws ssm get-command-invocation --region "$region" --command-id "$command" --instance-id "$instance" \
  --query '[StandardOutputContent,StandardErrorContent]' --output text | tail -20
[ "$status" = Success ] || { echo "Failed: $status" >&2; exit 1; }

echo "Checking $url/health"
for _ in $(seq 30); do
  if curl -sSf "$url/health"; then echo; echo "Done: $url"; exit 0; fi
  sleep 10
done
echo "The address does not answer yet. The certificate can take some minutes." >&2
exit 1
