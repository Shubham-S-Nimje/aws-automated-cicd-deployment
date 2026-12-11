# Docker – Deployment Manager

The application runs as a single Docker container built from [Dockerfile](Dockerfile).

| File | Purpose |
|------|---------|
| `docker/Dockerfile` | Multi-stage production build (Node 24 Alpine, Next.js standalone output, non-root user) |
| `application/.dockerignore` | Keeps `node_modules`, `.next`, `.env*` files and other clutter out of the build |

> The `.dockerignore` lives in `application/` because Docker reads it from the
> **build context root**, and the build context is the `application` folder.

## 1. Build the image

Run from the repository root:

```bash
docker build -f docker/Dockerfile --build-arg APP_VERSION=1.0.0 -t deployment-manager:1.0.0 application
```

`APP_VERSION` is stored in the image and reported by `/api/health`. Jenkins sets it to `<build number>-<git commit>`, e.g. `15-a1b2c3d`.

## 2. Prepare an environment file

Database credentials are **never** baked into the image. Put them in a file
outside the repository (for example `/opt/deployment-manager/app.env` on EC2):

```bash
DB_HOST=your-db-host            # RDS endpoint on AWS
DB_PORT=5432
DB_NAME=deployments_db
DB_USER=postgres
DB_PASSWORD=your-password
DB_SSL=false                     # set to true for AWS RDS
INSTANCE_NAME=ec2-instance-1     # optional, shown on the dashboard
```

On Linux, protect it: `chmod 600 app.env`.

## 3. Run the container

```bash
docker run -d \
  --name deployment-manager \
  --restart unless-stopped \
  --env-file /path/to/app.env \
  -p 80:3000 \
  deployment-manager:1.0.0
```

| Option | Why |
|--------|-----|
| `--name deployment-manager` | Fixed name, so scripts can stop/replace it easily |
| `--restart unless-stopped` | Docker restarts the container if the app crashes or the server reboots, but not after you stop it on purpose |
| `--env-file` | Supplies database settings at runtime |
| `-p 80:3000` | Host port 80 (used by the ALB) → container port 3000 |

## 4. Everyday commands

```bash
docker ps                                  # is it running?
docker logs -f deployment-manager          # follow the logs
docker stop deployment-manager             # stop (stays stopped)
docker start deployment-manager            # start again
docker restart deployment-manager          # restart
docker rm -f deployment-manager            # remove the container
curl http://localhost/api/health           # health check (use :3000 or your mapped port)
```

## 5. Restart policy vs. other recovery mechanisms

The Docker restart policy has **one job**: restart a container whose process
exited (crash) or after the server reboots. It does **not** check `/api/health`,
it does **not** roll back to an older version, and it does **not** move traffic.

| Mechanism | Responsibility |
|-----------|----------------|
| Docker restart policy | Restart a crashed container on the same EC2 instance |
| ALB target group health check | Stop sending traffic to an unhealthy EC2 instance |
| Jenkins validation + rollback | Detect a bad new version and redeploy the previous image |

## 6. Testing locally without installing PostgreSQL

```bash
docker network create dm-net
docker run -d --name dm-db --network dm-net \
  -e POSTGRES_PASSWORD=localtest -e POSTGRES_DB=deployments_db postgres:16-alpine

# app.env contains DB_HOST=dm-db and DB_PASSWORD=localtest
docker run -d --name deployment-manager --network dm-net --restart unless-stopped \
  --env-file app.env -p 3000:3000 deployment-manager:1.0.0

curl http://localhost:3000/api/health
```

Simulate a crash and watch Docker restart the app:

```bash
docker exec deployment-manager kill -TERM 1
docker inspect -f '{{.RestartCount}} {{.State.Status}}' deployment-manager   # -> 1 running
```

Clean up:

```bash
docker rm -f deployment-manager dm-db && docker network rm dm-net
```
