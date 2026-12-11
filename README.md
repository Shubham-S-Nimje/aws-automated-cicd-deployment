# Automated CI/CD Deployment with Load Balancing, Health Checks and Rollback on AWS

A Deployment Management web application (Next.js + PostgreSQL) that is built, containerized
and deployed automatically by Jenkins to two AWS EC2 instances behind an Application Load
Balancer, with health checks and automatic rollback.

> 🖼️ **Architecture diagram placeholder:** add `documentation/images/architecture-diagram.png`, then replace
> this note with `![Architecture diagram](documentation/images/architecture-diagram.png)`.
> A text version of the architecture is in [section 6](#6-project-architecture).

---

## Table of contents

1. [Introduction](#1-introduction)
2. [Problem statement](#2-problem-statement)
3. [Project objectives](#3-project-objectives)
4. [Technology stack](#4-technology-stack)
5. [Application features](#5-application-features)
6. [Project architecture](#6-project-architecture)
7. [Repository structure](#7-repository-structure)
8. [Local setup](#8-local-setup)
9. [Environment variables](#9-environment-variables)
10. [Docker](#10-docker)
11. [Jenkins CI/CD](#11-jenkins-cicd)
12. [AWS deployment overview](#12-aws-deployment-overview)
13. [Health checks](#13-health-checks)
14. [Rollback](#14-rollback)
15. [Testing](#15-testing)
16. [Screenshots](#16-screenshots)
17. [Project status](#17-project-status)

---

## 1. Introduction

Teams release new versions of their applications many times. Each release has to be built,
packaged, copied to servers and started, and if something goes wrong the old version must come
back quickly. This project automates that whole path for a small full-stack application:

**Developer pushes to GitHub → Jenkins builds a Docker image → deploys it to each EC2 server →
checks that it is healthy → rolls back automatically if it is not**, while an AWS Application
Load Balancer keeps sending users only to healthy servers.

The application itself, the **Deployment Manager**, is a dashboard for recording deployments
(application, version, environment, status, date, description).

## 2. Problem statement

Manual deployments are slow and error-prone:

- Steps are forgotten or done in a different order on each server.
- A broken release can stay live until someone notices it.
- Returning to the previous version is a manual and stressful process.
- With a single server, any failure means the whole site is down.

## 3. Project objectives

1. Build a full-stack CRUD application with Next.js and PostgreSQL.
2. Package it as a production-ready Docker image.
3. Automate build and deployment with a Jenkins pipeline triggered by GitHub pushes.
4. Run the same container on two EC2 instances sharing one AWS RDS database.
5. Distribute traffic with an Application Load Balancer that routes only to healthy targets.
6. Validate each new deployment with a health check and roll back automatically on failure.
7. Restart crashed containers automatically with a Docker restart policy.

## 4. Technology stack

| Technology | Used for |
|------------|----------|
| **Next.js** (App Router, React) | Frontend dashboard **and** backend API routes in one application |
| **PostgreSQL** | Database (`pg` driver) |
| **AWS RDS** | Managed PostgreSQL hosting |
| **AWS EC2** (Amazon Linux 2023) | Jenkins server and application servers |
| **AWS Application Load Balancer** + Target Group | Traffic distribution and target health checks |
| **Linux** | Server administration |
| **Git & GitHub** | Version control and webhook trigger |
| **Jenkins** | CI/CD pipeline (`jenkins/Jenkinsfile`) |
| **Docker** | Containerization, image transfer, restart policy |
| **Shell scripting (Bash)** | Deploy, health-check and rollback scripts |

## 5. Application features

- **Dashboard summary cards:** total deployments and the count for each status
- **Deployment table:** application, version, environment, colour-coded status, date, description
- **Add / Edit form** in a dialog, with validation in the browser and again on the server
- **Delete with confirmation** dialog
- **Search and filters** by environment and status
- **Loading states, error messages and success notices**
- **Responsive layout:** on small screens the table becomes stacked cards
- **"Served by" footer** shows which server and version answered (useful to see the ALB at work)
- **REST API**

| Method | Endpoint | Purpose |
|--------|----------|---------|
| GET | `/api/deployments` | List all records |
| POST | `/api/deployments` | Create a record |
| GET | `/api/deployments/:id` | Get one record |
| PUT | `/api/deployments/:id` | Update a record |
| DELETE | `/api/deployments/:id` | Delete a record |
| GET | `/api/health` | Health check (app + database) |

Deployment record fields: `app_name`, `version`, `environment` (Development / Staging / Production),
`status` (Pending / In Progress / Success / Failed / Rolled Back), `deployment_date`, `description`.

## 6. Project architecture

```
 Developer ──git push──► GitHub ──webhook──► Jenkins (EC2: devops-project-server)
                                               │ 1 checkout  2 build app  3 build image
                                               │ 4 for each server: deploy → validate
                                               │ 5 on failure: rollback
                                               │   (image + scripts sent over SSH)
                         ┌─────────────────────┴───────────────────┐
                         ▼                                         ▼
                ┌─────────────────┐                       ┌─────────────────┐
 Users ──HTTP──►│ app-server-1    │◄──┐               ┌──►│ app-server-2    │
    │           │ Docker: Next.js │   │               │   │ Docker: Next.js │
    │           └────────┬────────┘   │               │   └────────┬────────┘
    │                    │       Target Group (health check /api/health)
    └──► Application Load Balancer ───┘───────────────┘            │
                         │                                         │
                         └──────────────► AWS RDS PostgreSQL ◄─────┘
```

| Component | Responsibility |
|-----------|----------------|
| ALB + Target Group | Health-checks each EC2 target every 10 s on `/api/health` and routes traffic only to healthy targets |
| Jenkins | Builds, deploys server by server, **validates** each new version, **rolls back** if validation fails |
| Docker restart policy (`unless-stopped`) | Restarts the container if the process crashes or the server reboots |
| RDS | One shared database, so both servers show the same data |

Detailed diagram and security groups: [documentation/aws-deployment-guide.md](documentation/aws-deployment-guide.md).

## 7. Repository structure

```
aws-automated-cicd-deployment/
├── application/                 Next.js full-stack app
│   ├── app/
│   │   ├── page.js              Dashboard (client component)
│   │   ├── layout.js, globals.css
│   │   └── api/
│   │       ├── deployments/route.js        GET list, POST create
│   │       ├── deployments/[id]/route.js   GET, PUT, DELETE one record
│   │       └── health/route.js             Health-check endpoint
│   ├── components/              SummaryCards, DeploymentTable, DeploymentForm, ConfirmDialog, StatusBadge
│   ├── lib/                     db.js (PostgreSQL pool + table creation), validation.js, constants.js
│   ├── database/schema.sql      Table definition (for manual creation)
│   ├── .env.example             Environment variable template
│   └── .dockerignore
├── docker/
│   ├── Dockerfile               Multi-stage production image
│   └── README.md                Docker usage
├── jenkins/
│   ├── Jenkinsfile              CI/CD pipeline
│   └── README.md                Jenkins setup
├── scripts/
│   ├── deploy.sh                Deploy a version on a server
│   ├── health-check.sh          Validate /api/health
│   ├── rollback.sh              Restore the previous version
│   ├── common.sh                Shared settings and functions
│   └── README.md
├── documentation/
│   ├── aws-deployment-guide.md  EC2, RDS, security groups, target group, ALB
│   ├── testing-guide.md         Local and AWS test procedures
│   └── images/                  Architecture diagram (placeholder)
├── screenshots/                 Setup and test screenshots
├── .gitignore, .gitattributes
└── README.md
```

## 8. Local setup

You need **Docker**. Node.js 20.9+ is optional (only for running without Docker).

### Option A – Docker only (no Node.js needed)

```bash
git clone https://github.com/<your-username>/aws-automated-cicd-deployment.git
cd aws-automated-cicd-deployment

docker network create dm-net
docker run -d --name dm-db --network dm-net \
  -e POSTGRES_PASSWORD=localtest -e POSTGRES_DB=deployments_db postgres:16-alpine

docker build -f docker/Dockerfile --build-arg APP_VERSION=local -t deployment-manager:local application
docker run -d --name deployment-manager --network dm-net --restart unless-stopped \
  -e DB_HOST=dm-db -e DB_PASSWORD=localtest -e DB_NAME=deployments_db \
  -p 3000:3000 deployment-manager:local
```

Open http://localhost:3000.

### Option B – Node.js development server (hot reload)

```bash
# PostgreSQL in Docker, published on localhost:5432
docker run -d --name dm-db -p 5432:5432 \
  -e POSTGRES_PASSWORD=localtest -e POSTGRES_DB=deployments_db postgres:16-alpine

cd application
cp .env.example .env.local        # then set DB_PASSWORD=localtest
npm install
npm run dev
```

Open http://localhost:3000. The `deployments` table is created automatically on first use.

## 9. Environment variables

Template: [application/.env.example](application/.env.example). Real values go in
`application/.env.local` (local) or `/opt/deployment-manager/app.env` (EC2). Neither is committed.

| Variable | Example | Description |
|----------|---------|-------------|
| `DB_HOST` | `localhost` / RDS endpoint | PostgreSQL host |
| `DB_PORT` | `5432` | PostgreSQL port |
| `DB_NAME` | `deployments_db` | Database name |
| `DB_USER` | `postgres` | Database user |
| `DB_PASSWORD` | – | Database password (**never commit**) |
| `DB_SSL` | `false` locally, `true` on RDS | Encrypted connection (required by RDS PostgreSQL 15+) |
| `APP_VERSION` | `15-a1b2c3d` | Version label; set automatically by Jenkins at image build |
| `INSTANCE_NAME` | `app-server-1` | Server name shown in the dashboard footer and `/api/health` |

## 10. Docker

- **[docker/Dockerfile](docker/Dockerfile)** uses three stages (dependencies → build → small runtime).
  It runs as the non-root `node` user, uses Next.js standalone output, and contains no secrets.
- **[application/.dockerignore](application/.dockerignore)** excludes `node_modules`, `.next` and every `.env*` file.

```bash
# Build (from the repository root)
docker build -f docker/Dockerfile --build-arg APP_VERSION=1.0.0 -t deployment-manager:1.0.0 application

# Run with restart policy and an env file
docker run -d --name deployment-manager --restart unless-stopped \
  --env-file /path/to/app.env -p 80:3000 deployment-manager:1.0.0

docker logs -f deployment-manager      # logs
docker stop deployment-manager         # stop (stays stopped)
docker start deployment-manager        # start
```

More: [docker/README.md](docker/README.md).

## 11. Jenkins CI/CD

Pipeline: [jenkins/Jenkinsfile](jenkins/Jenkinsfile). Setup: [jenkins/README.md](jenkins/README.md).

| # | Stage | What happens |
|---|-------|--------------|
| 1 | Checkout | GitHub webhook triggers the job; latest code is pulled; version = `<build>-<commit>` |
| 2 | Check Configuration | `APP_SERVERS` is set; Docker is available |
| 3 | Build Application | `npm ci` + `npm run build` in the Dockerfile builder stage |
| 4 | Build Docker Image | `deployment-manager:<version>` |
| 5 | Deploy: *server* | Image sent with `docker save \| ssh docker load`; scripts copied; `deploy.sh` run |
| 6 | Validate: *server* | `health-check.sh`: HTTP 200, `"status":"healthy"` **and** the new version |
| 7 | Rollback | Only if 5 or 6 failed: `rollback.sh` on every server touched; build marked FAILED |

Servers are processed **one at a time**: server 2 is only updated after server 1 has passed validation.
Jenkins does not create EC2 instances; it deploys to the private IPs listed in the
`APP_SERVERS` Jenkins variable (2 servers, up to 3).

Required Jenkins configuration: SSH credential `ec2-app-ssh-key`, global variable `APP_SERVERS`,
the `jenkins` user in the `docker` group, and a GitHub webhook to `/github-webhook/`.

## 12. AWS deployment overview

Full step-by-step guide: **[documentation/aws-deployment-guide.md](documentation/aws-deployment-guide.md)**

1. **Security groups:** `jenkins-sg`, `alb-sg`, `app-sg` (80 from ALB, 22 from Jenkins), `rds-sg` (5432 from app servers).
2. **RDS PostgreSQL:** private, `rds-sg`, database `deployments_db`, SSL.
3. **Two EC2 app servers** (Amazon Linux 2023, different AZs) with Docker and `/opt/deployment-manager/app.env`.
4. **Jenkins server** (existing EC2) with Docker access, swap, SSH credential and `APP_SERVERS`.
5. **First deployment** through Jenkins.
6. **Target group** (HTTP 80, health check `/api/health`, 2/2 thresholds, 10 s interval) with both servers.
7. **Application Load Balancer** (internet-facing, HTTP 80 → target group).
8. **Verify** through the ALB DNS name.

No Auto Scaling is used: servers are created and registered manually (maximum three targets).

## 13. Health checks

`GET /api/health` ([source](application/app/api/health/route.js)) runs `SELECT 1` against PostgreSQL.

```json
// HTTP 200
{"status":"healthy","database":"connected","dbResponseMs":2,"application":"deployment-manager",
 "version":"15-a1b2c3d","instance":"app-server-1","uptimeSeconds":340,"timestamp":"..."}

// HTTP 503 (database unreachable)
{"status":"unhealthy","database":"disconnected", ...}
```

The **same endpoint** is used by three separate mechanisms, each with its own job:

| Who | When | Decides | Action |
|-----|------|---------|--------|
| **ALB target group** | Every 10 s, forever | Is this **EC2 target** healthy? | Stops / resumes sending traffic to it. It never restarts or redeploys anything |
| **Jenkins** (`health-check.sh`) | Once, right after deploying a new version | Is the **new version** working? | Pipeline continues, or rollback is started |
| **`rollback.sh`** | After restoring the old version | Did the rollback work? | Reports success or asks for manual action |

The **Docker restart policy** does not use the health check at all: it only reacts to the
container process exiting.

> Note: if the shared RDS database is down, every target reports 503. The ALB then treats all
> targets as unhealthy and, by AWS design, keeps sending traffic to all of them ("fail open").
> The dashboard shows a clear database error in that case.

## 14. Rollback

1. Before replacing a container, `deploy.sh` saves the running version as the rollback target,
   **but only if that version is currently healthy**.
2. Old images stay on each server (the 3 most recent versions, plus the current and rollback versions).
3. If validation of the new version fails on a server, Jenkins runs `rollback.sh` on **every server
   this build has touched**. Servers not yet reached were never changed.
4. `rollback.sh` starts the saved version and confirms it with `health-check.sh`.
5. The build is marked **FAILED**, so the team knows the release did not go out.

State is kept in `/opt/deployment-manager/state/` (`current_version`, `previous_version`,
`failed_version`, `history`) and every action is logged to `/opt/deployment-manager/logs/deployments.log`.

To demonstrate it safely, run the pipeline with the **`SIMULATE_FAILURE`** parameter: the new
version is started with an invalid database host, so its health check fails and the rollback runs.

Manual rollback on a server: `/opt/deployment-manager/scripts/rollback.sh`

Limitations: a failed **first** deployment cannot be rolled back (there is no earlier version), and
each server has a gap of a few seconds while its container is replaced.

## 15. Testing

Step-by-step procedures with expected results: **[documentation/testing-guide.md](documentation/testing-guide.md)**

| Test | Shows |
|------|-------|
| T1–T3 (local) | CRUD, health endpoint (200/503), Docker restart after a crash |
| T4–T5 | Successful pipeline, GitHub push trigger |
| T6 | Failed validation → automatic rollback |
| T7 | ALB distributes traffic between both servers |
| T8 | ALB stops routing to an unhealthy target and resumes when it recovers |
| T9 | Crash on AWS → Docker restarts the container |

Quick local health check: `curl -i http://localhost:3000/api/health`

## 16. Screenshots

**Infrastructure setup (completed):**

| # | Screenshot |
|---|-----------|
| 01 | [EC2 instance dashboard](screenshots/01%20AWS%20EC2%20Instance%20Dashboard.png) |
| 02 | [SSH connection](screenshots/02%20SSH%20Connection.png) |
| 03 | [Git install](screenshots/03%20git%20install.png) |
| 04 | [Docker install and enable](screenshots/04%20docker%20install%20and%20enabled.png) |
| 05 | [ec2-user in docker group](screenshots/05-1%20add%20ec2-user%20to%20docker%20group.png), [docker list](screenshots/05-2%20docker%20list.png) |
| 06 | [Java install](screenshots/06%20java%20install.png) |
| 07 | [Jenkins install error](screenshots/07-1%20jenkins%20install%20with%20error.png), [Java version fix](screenshots/07-2%20java%20version%20change%20with%20error.png), [Jenkins started](screenshots/07-3%20jenkins%20starts.png) |
| 08 | [Security group for Jenkins](screenshots/08%20edit%20security%20group%20for%20jenkins.png) |
| 09 | [Jenkins ready](screenshots/09%20jenkins%20ready%20screen.png) |
| 10 | [Jenkins dashboard](screenshots/10%20jenkins%20dashboard.png) |
| 11 | [Pipeline checkout from GitHub](screenshots/11%20pipeline%20checkout%20.png) |
| 12 | [RDS database](screenshots/12%20database.png) |
| 13 | [PostgreSQL client on server](screenshots/13%20postgresql%20install%20on%20server.png) |

**To be added** (names suggested in the guides):

- [ ] 14–20: security groups, RDS connectivity, app servers, psql to RDS, first pipeline, target group, ALB
- [ ] 21–23: dashboard, add form, delete confirmation
- [ ] 24–29: pipeline success, GitHub trigger, rollback
- [ ] 30–33: load balancing, healthy / unhealthy targets

## 17. Project status

| Part | Status |
|------|--------|
| Next.js application + PostgreSQL CRUD | ✅ Built and tested locally (API, validation, database outage and recovery) |
| Docker image + restart policy | ✅ Built and tested locally (non-root, no secrets, crash → automatic restart) |
| Deploy / health-check / rollback scripts | ✅ Tested locally (deploy, failed validation, rollback, cleanup); ShellCheck clean |
| Jenkinsfile | ✅ Passes Jenkins' declarative validator · ⏳ not yet run on the real Jenkins server |
| EC2 app servers, RDS connectivity, target group, ALB | ⏳ Pending, see the AWS deployment guide |
| End-to-end pipeline, load balancing, failover and rollback on AWS | ⏳ Pending, see testing guide T4–T9 |

Update this table as each AWS test is completed.
<!-- GitHub webhook automatic deployment verification test -->
