#!/usr/bin/env bash
# First-boot setup of the fix VM (Ubuntu 24.04, arm64). The stack's UserData writes
# /etc/manasflows.env and then runs this file.
set -euxo pipefail
export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y git jq curl unzip openssl iptables ca-certificates build-essential
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt-get install -y nodejs
npm install -g pnpm@10.31.0 @anthropic-ai/claude-code
if ! command -v aws >/dev/null; then
  curl -fsSL https://awscli.amazonaws.com/awscli-exe-linux-aarch64.zip -o /tmp/awscli.zip
  unzip -q /tmp/awscli.zip -d /tmp && /tmp/aws/install && rm -rf /tmp/aws /tmp/awscli.zip
fi
id agent >/dev/null 2>&1 || useradd -m -s /bin/bash agent
install -d -m 755 /srv/clean
install -d -o agent -g agent /srv/work
# The agent fetches from root's clone and runs the sensor from it.
git config --system --add safe.directory /srv/clean
# upload-pack checks the .git path when the fetch comes over file://.
git config --system --add safe.directory /srv/clean/.git
# The monorepo's typecheck and tests need more memory than the instance has in a bad moment.
if [ ! -f /swapfile ]; then fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile && echo '/swapfile none swap sw 0 0' >> /etc/fstab && swapon /swapfile; fi

cat > /etc/systemd/system/manasflows-worker.service <<'UNIT'
[Unit]
Description=manasflows fix worker
After=network-online.target
Wants=network-online.target

[Service]
EnvironmentFile=/etc/manasflows.env
# The agent user must never reach the instance credentials.
ExecStartPre=/bin/sh -c 'iptables -C OUTPUT -m owner --uid-owner agent -d 169.254.169.254 -j REJECT 2>/dev/null || iptables -I OUTPUT -m owner --uid-owner agent -d 169.254.169.254 -j REJECT'
# Always run the latest worker published with the stack.
ExecStartPre=/bin/sh -c 'aws s3 cp --region "$AWS_REGION" "s3://$BUCKET/worker/worker.sh" /usr/local/bin/manasflows-worker && chmod 755 /usr/local/bin/manasflows-worker'
ExecStart=/usr/local/bin/manasflows-worker
Restart=always
RestartSec=15

[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now manasflows-worker.service
