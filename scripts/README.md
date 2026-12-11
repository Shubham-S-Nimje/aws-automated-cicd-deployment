# Deployment Scripts

These Bash scripts run **on each application EC2 instance**. Jenkins copies them
to `/opt/deployment-manager/scripts/` on every deployment and runs them over SSH.
They can also be run by hand on the server.

| Script | Purpose | Exit code |
|--------|---------|-----------|
| `deploy.sh <tag> [--simulate-failure]` | Saves the running version as the rollback target (only if it is healthy), then replaces the container with the new image | 0 = container started |
| `health-check.sh [url] [attempts] [interval] [version]` | Calls `/api/health` until it returns HTTP 200 + `"status":"healthy"` (and the expected version, if given) | 0 = healthy, 1 = not healthy |
| `rollback.sh` | Restarts the saved previous version and checks that it is healthy | 0 = restored and healthy |
| `common.sh` | Shared settings and functions (not run directly) | – |

## Files on the server

```
/opt/deployment-manager/
├── app.env                  database settings (created by you, chmod 600)
├── scripts/                 copied here by Jenkins
├── state/
│   ├── current_version      version that is running now
│   ├── previous_version     rollback target (last version that was healthy when replaced)
│   ├── failed_version       last version that was rolled back
│   └── history              every version deployed, oldest first
└── logs/deployments.log     log of every deploy and rollback
```

## Manual use on a server

```bash
cd /opt/deployment-manager/scripts
./deploy.sh 15-a1b2c3d                                  # deploy an image already on this server
./health-check.sh                                       # check http://localhost/api/health
./health-check.sh http://localhost/api/health 12 5 15-a1b2c3d   # also check the version
./rollback.sh                                           # go back to the previous version
cat ../state/current_version ../state/previous_version
tail -n 50 ../logs/deployments.log
docker images deployment-manager                        # images available for rollback
```

## Settings (environment variables)

| Variable | Default | Meaning |
|----------|---------|---------|
| `DEPLOY_DIR` | `/opt/deployment-manager` | Base folder |
| `ENV_FILE` | `$DEPLOY_DIR/app.env` | Environment file passed to the container |
| `HOST_PORT` | `80` | Host port mapped to the container's port 3000 |
| `KEEP_IMAGES` | `3` | Recently deployed versions to keep on disk (current and rollback versions are always kept) |
| `CONTAINER_NAME` / `IMAGE_NAME` | `deployment-manager` | Docker names |
| `DOCKER_NETWORK` | *(empty)* | Only for local testing with a database container |

## Error handling

- `set -euo pipefail`: a failing command stops the script.
- Clear checks with messages for missing arguments, a missing image, a missing `app.env` or missing commands.
- Every message is timestamped and also written to `logs/deployments.log`.
- An unhealthy running version is never saved as the rollback target.
