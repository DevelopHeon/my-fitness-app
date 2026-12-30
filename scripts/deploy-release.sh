#!/usr/bin/env bash
set -euo pipefail

IMAGE_TAG="${1:?verified commit SHA is required}"
if ! [[ "$IMAGE_TAG" =~ ^[0-9a-f]{40}$ ]]; then
  echo 'Expected a full commit SHA' >&2
  exit 1
fi
RELEASE="/opt/my-fitness/monitoring/releases/$IMAGE_TAG"
REGION="$(cat /opt/my-fitness/region)"
APP_URL="$(aws ssm get-parameter --region "$REGION" --name /my-fitness/prod/app-base-url \
  --with-decryption --query Parameter.Value --output text 2>/dev/null)"
if ! [[ "$APP_URL" =~ ^https://([a-zA-Z0-9.-]+)/*$ ]]; then
  echo 'A public HTTPS app-base-url without a path is required' >&2
  exit 1
fi
DOMAIN="${BASH_REMATCH[1]}"

if (( $(df -Pk /opt/my-fitness/ | awk 'END {print $4}') < 5242880 )); then
  echo 'Release requires 5GiB free disk before pulling the image' >&2
  exit 1
fi
bash "$RELEASE/scripts/deploy-ec2.sh" "$IMAGE_TAG" preflight
bash "$RELEASE/scripts/setup-caddy.sh" "$DOMAIN"
# t4g.micro cannot hold the monitoring stack next to the app; keep it stopped on every release.
bash "$RELEASE/scripts/deploy-monitoring.sh" "$RELEASE" stop
bash "$RELEASE/scripts/deploy-ec2.sh" "$IMAGE_TAG"
