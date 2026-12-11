# Testing Guide

Each test shows **one** mechanism on its own, so the responsibilities stay clear:

| Mechanism | What it does | Tested in |
|-----------|--------------|-----------|
| Application CRUD + `/api/health` | Works with the PostgreSQL database and reports its health | T1, T2 |
| Docker restart policy | Restarts a **crashed** container on the same server | T3, T8 |
| Jenkins pipeline + validation | Builds, deploys server by server, checks the new version | T4, T5 |
| Jenkins rollback | Restores the previous version when validation fails | T6 |
| ALB + target group health checks | Sends traffic only to **healthy** servers | T7, T8, T9 |

Mark each test with ✅ once you have run it, and save the suggested screenshot in `screenshots/`.

---

## Part A – Local tests (no AWS needed)

### T1. Application and CRUD (local)

```bash
docker network create dm-net
docker run -d --name dm-db --network dm-net -e POSTGRES_PASSWORD=localtest -e POSTGRES_DB=deployments_db postgres:16-alpine
docker build -f docker/Dockerfile --build-arg APP_VERSION=local-1 -t deployment-manager:local-1 application
docker run -d --name deployment-manager --network dm-net --restart unless-stopped \
  -e DB_HOST=dm-db -e DB_PASSWORD=localtest -e DB_NAME=deployments_db -e INSTANCE_NAME=my-laptop \
  -p 3000:3000 deployment-manager:local-1
```

Open http://localhost:3000 and check:

- [ ] Add a deployment: it appears in the table and the summary cards update
- [ ] Edit it: the changes are saved
- [ ] Delete it: a confirmation dialog appears, then the record disappears
- [ ] Submit the form with an empty name: an error is shown under the field
- [ ] Reload the page: records are still there (stored in PostgreSQL)
- [ ] Narrow the browser window: the table turns into stacked cards

API checks:

```bash
curl -s localhost:3000/api/deployments
curl -s -X POST localhost:3000/api/deployments -H "Content-Type: application/json" \
  -d '{"app_name":"demo","version":"v1","environment":"Staging","status":"Pending","deployment_date":"2026-12-11","description":"test"}'
curl -s -X PUT localhost:3000/api/deployments/1 -H "Content-Type: application/json" \
  -d '{"app_name":"demo","version":"v1","environment":"Staging","status":"Success","deployment_date":"2026-12-11","description":"done"}'
curl -s -X DELETE localhost:3000/api/deployments/1
```

📸 `screenshots/21 dashboard.png`, `screenshots/22 add deployment form.png`, `screenshots/23 delete confirmation.png`

### T2. Health check (local)

```bash
curl -i localhost:3000/api/health          # HTTP 200, "status":"healthy"
docker stop dm-db
curl -i localhost:3000/api/health          # HTTP 503, "database":"disconnected"
docker start dm-db; sleep 5
curl -i localhost:3000/api/health          # HTTP 200 again, no app restart needed
```

### T3. Docker restart policy (local)

```bash
docker exec deployment-manager kill -TERM 1      # simulate an app crash
sleep 6
docker inspect -f 'restarts={{.RestartCount}} state={{.State.Status}}' deployment-manager
# expected: restarts=1 state=running
```

> `docker stop` is an intentional stop: with `unless-stopped`, Docker does **not** restart it.

Clean up: `docker rm -f deployment-manager dm-db && docker network rm dm-net`

---

## Part B – AWS tests (after completing the AWS deployment guide)

Set once in your terminal: `ALB=http://<your-alb-dns-name>`

### T4. Pipeline: successful deployment

1. Jenkins → job → **Build Now** (or push a commit, see T5).
2. Expected stage order: Checkout → Check Configuration → Build Application → Build Docker Image →
   Deploy: `<ip1>` → Validate: `<ip1>` → Deploy: `<ip2>` → Validate: `<ip2>`. All green.
3. `curl -s $ALB/api/health` shows `"version":"<build>-<commit>"` of this build.

📸 `screenshots/24 pipeline success stages.png`, `screenshots/25 pipeline console validate.png`

### T5. GitHub push triggers Jenkins

1. Make a small visible change, e.g. edit the subtitle text in `application/app/page.js`.
2. `git commit -am "Change subtitle" && git push`
3. Expected: a new build starts automatically within seconds ("Started by GitHub push").
4. After it succeeds, the ALB URL shows the new text and the new version in the footer.

📸 `screenshots/26 build started by github push.png`, `screenshots/27 github webhook delivery.png`

### T6. Failed deployment → automatic rollback

1. Note the current version: `curl -s $ALB/api/health`.
2. Jenkins → **Build with Parameters** → tick **SIMULATE_FAILURE** → Build.
3. Expected:
   - `Deploy: <ip1>` succeeds (container starts)
   - `Validate: <ip1>` fails after ~1 minute (`HTTP 503 ... "database":"disconnected"`)
   - `Rollback` stage runs `rollback.sh` on `<ip1>`: "Rollback SUCCESSFUL"
   - `<ip2>` is never touched
   - Build result: **FAILURE** with "failed validation and was rolled back on: `<ip1>`"
4. `curl -s $ALB/api/health` shows the **previous** version again on both servers.
5. On app-server-1: `cat /opt/deployment-manager/state/failed_version` shows the failed build,
   and `tail /opt/deployment-manager/logs/deployments.log` shows the deploy and rollback.

📸 `screenshots/28 pipeline rollback stages.png`, `screenshots/29 rollback console output.png`

### T7. Load balancing

```bash
for i in $(seq 1 10); do curl -s $ALB/api/health | grep -o '"instance":"[^"]*"'; done
```

Expected: a mix of `app-server-1` and `app-server-2`. In the browser, refresh the dashboard;
the footer "Served by …" changes. Records created through either server appear on
both, because they share one RDS database.

📸 `screenshots/30 load balancing curl output.png`, `screenshots/31 target group both healthy.png`

### T8. ALB stops routing to an unhealthy target

1. On **app-server-1**: `docker stop deployment-manager` (intentional stop, so Docker does not restart it).
2. Within ~20 s, *Target Groups → deployment-manager-tg → Targets* shows app-server-1 **Unhealthy**.
3. Run the T7 loop: **only** `app-server-2` answers, and the website keeps working.
4. On app-server-1: `docker start deployment-manager`. After ~20 s the target is **Healthy** again
   and T7 shows both servers.

📸 `screenshots/32 target unhealthy.png`, `screenshots/33 traffic only to healthy target.png`

### T9. Crash on AWS: Docker restarts, ALB barely notices

1. On app-server-1: `docker exec deployment-manager kill -TERM 1`
2. `docker ps`: the container is "Up X seconds" again; `docker inspect -f '{{.RestartCount}}' deployment-manager` has increased.
3. The target usually stays healthy or recovers within one check interval.

---

## Results summary (fill in)

| Test | Result | Date | Screenshot |
|------|--------|------|-----------|
| T1 CRUD | | | |
| T2 Health check | | | |
| T3 Restart policy (local) | | | |
| T4 Pipeline success | | | |
| T5 GitHub trigger | | | |
| T6 Rollback | | | |
| T7 Load balancing | | | |
| T8 Unhealthy target | | | |
| T9 Crash restart (AWS) | | | |
