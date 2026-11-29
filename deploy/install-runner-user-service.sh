#!/usr/bin/env bash
set -euo pipefail

runner_dir="$HOME/actions-runner-carefit"
service_name="carefit-runner.service"
service_source="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/carefit-runner.service"
service_target="$HOME/.config/systemd/user/$service_name"

if [[ ! -f "$runner_dir/bin/runsvc.sh" || ! -f "$runner_dir/.runner" ]]; then
  echo "Configured CareFit runner not found at $runner_dir" >&2
  exit 1
fi
if ! command -v systemctl >/dev/null || ! command -v loginctl >/dev/null; then
  echo "User systemd service management is unavailable on this server." >&2
  exit 1
fi
if [[ ! -f "$service_source" ]]; then
  echo "Missing service file: $service_source" >&2
  exit 1
fi

if systemctl --user is-active --quiet "$service_name"; then
  echo "CareFit runner service is already active."
  exit 0
fi
if pgrep -u "$(id -u)" -f "$runner_dir/bin/Runner.Listener" >/dev/null; then
  echo "A CareFit runner is already running manually. Stop its run.sh process before installing the service." >&2
  exit 1
fi

if [[ "$(loginctl show-user "$(id -un)" -p Linger --value)" != "yes" ]]; then
  loginctl enable-linger "$(id -un)"
fi
if [[ "$(loginctl show-user "$(id -un)" -p Linger --value)" != "yes" ]]; then
  echo "User lingering is disabled; the runner would stop after logout." >&2
  exit 1
fi

install -Dm644 "$service_source" "$service_target"
systemctl --user daemon-reload
systemctl --user enable --now "$service_name"
systemctl --user status "$service_name" --no-pager
