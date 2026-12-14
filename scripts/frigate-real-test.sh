#!/bin/sh
# Runs tests/camera-manager/frigate/engine-frigate.real.test.ts against a
# disposable Frigate, on an internal Docker network with no published port.
# Needs `yarn install` beforehand; nothing is downloaded but missing images.
#
#   FRIGATE_IMAGE=ghcr.io/blakeblackshear/frigate:stable scripts/frigate-real-test.sh
set -eu

FRIGATE_IMAGE=${FRIGATE_IMAGE:-ghcr.io/blakeblackshear/frigate:0.18.4}
NODE_IMAGE=${NODE_IMAGE:-node:22-bookworm}
ROOT=$(cd "$(dirname "$0")/.." && pwd)
RUN=acc-frigate-real-$$
WORK=$(mktemp -d)

cleanup() {
  docker rm -f "$RUN-frigate" >/dev/null 2>&1 || true
  docker network rm "$RUN" >/dev/null 2>&1 || true
  rm -rf "$WORK"
}
trap cleanup EXIT INT TERM

# Three synthetic cameras, no detection: the test creates the events. Frigate
# makes reviews only for cameras that record, so they record the test pattern.
mkdir "$WORK/config"
cat > "$WORK/config/config.yml" <<'YAML'
mqtt:
  enabled: false
detectors:
  cpu1:
    type: cpu
record:
  enabled: true
cameras:
YAML
for camera in front garden yard; do
  cat >> "$WORK/config/config.yml" <<YAML
  $camera:
    ffmpeg:
      inputs:
        - path: testsrc=size=320x180:rate=2
          input_args: -re -f lavfi
          roles: [detect, record]
      output_args:
        record: -f segment -segment_time 10 -segment_format mp4 -reset_timestamps 1 -strftime 1 -c:v libx264 -preset ultrafast -an
    detect: {enabled: false, width: 320, height: 180}
YAML
done

docker network create --internal "$RUN" >/dev/null
# No bind mount: Frigate writes as root, its files go away with the container.
docker create --name "$RUN-frigate" --network "$RUN" --network-alias frigate \
  --memory 2g --cpus 2 --shm-size 128m --tmpfs /tmp/cache "$FRIGATE_IMAGE" >/dev/null
docker cp "$WORK/config/." "$RUN-frigate:/config"
docker start "$RUN-frigate" >/dev/null

docker run --rm --network "$RUN" --memory 4g --cpus 2 -u "$(id -u):$(id -g)" -e HOME=/tmp \
  -e FRIGATE_URL=http://frigate:5000 -v "$ROOT:/w" -w /w "$NODE_IMAGE" sh -c '
    i=0
    until node -e "fetch(process.env.FRIGATE_URL + \"/api/version\").then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"; do
      i=$((i + 1)); [ "$i" -lt 120 ] || { echo "Frigate did not start" >&2; exit 1; }
      sleep 1
    done
    node_modules/.bin/vitest run tests/camera-manager/frigate/engine-frigate.real.test.ts
  ' || { docker logs --tail 40 "$RUN-frigate" >&2; exit 1; }
