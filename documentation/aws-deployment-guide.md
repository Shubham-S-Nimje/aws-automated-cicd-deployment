# AWS Deployment Guide

Step-by-step setup of the AWS infrastructure for the Deployment Manager.
Everything here is created **manually in the AWS Console**. There is no Auto Scaling,
and Jenkins does not create servers.

Region used in this project: **Asia Pacific (Mumbai) `ap-south-1`**.

## Target architecture

| Resource | Name (suggested) | Purpose |
|----------|------------------|---------|
| EC2 | `devops-project-server` (existing) | Jenkins server: builds images and deploys over SSH |
| EC2 | `app-server-1` | Runs the Docker container (ALB target) |
| EC2 | `app-server-2` | Runs the Docker container (ALB target) |
| RDS PostgreSQL | `devops-postgres-db` (existing) | Shared database for both app servers |
| Target Group | `deployment-manager-tg` | Holds the app servers and health-checks them on `/api/health` |
| Application Load Balancer | `deployment-manager-alb` | Public entry point that spreads traffic over healthy targets |

```
                    Users (browser)
                          │  HTTP :80
                          ▼
              ┌────────────────────────┐
              │ Application Load       │  alb-sg: 80 from anywhere
              │ Balancer               │
              └───────────┬────────────┘
                          │ forwards to healthy targets only
              ┌───────────┴────────────┐   Target Group
              ▼                        ▼   health check: GET /api/health
     ┌─────────────────┐      ┌─────────────────┐
     │ app-server-1    │      │ app-server-2    │  app-sg: 80 from alb-sg,
     │ Docker:         │      │ Docker:         │          22 from jenkins-sg
     │ Next.js :80     │      │ Next.js :80     │
     └────────┬────────┘      └────────┬────────┘
              └───────────┬────────────┘
                          ▼  PostgreSQL :5432 (SSL)
              ┌────────────────────────┐
              │ AWS RDS PostgreSQL     │  rds-sg: 5432 from app-sg
              └────────────────────────┘

     ┌─────────────────────────┐
     │ devops-project-server   │──SSH :22──► app-server-1, app-server-2
     │ Jenkins + Docker        │  (copy image + scripts, deploy, validate, rollback)
     └────────────▲────────────┘
                  │ webhook :8080
               GitHub
```

> Placeholder: export a drawn version of this diagram to `documentation/images/architecture-diagram.png`.

---

## Step 1 – Security groups

*EC2 → Security Groups → Create security group* (all in the default VPC).

| Security group | Inbound rules |
|----------------|---------------|
| `jenkins-sg` (attach to devops-project-server) | 22 from *My IP* · 8080 from *My IP* · 8080 from GitHub webhook addresses (for a short demo you may use `0.0.0.0/0`, then remove it) |
| `alb-sg` | 80 from `0.0.0.0/0` |
| `app-sg` | 80 from **`alb-sg`** · 22 from **`jenkins-sg`** · 22 from *My IP* |
| `rds-sg` | 5432 from **`app-sg`** |

Choosing a *security group* (not an IP) as the source means "any instance that has
that group", so the rules keep working when private IPs change.

Outbound: leave the default "all traffic".

📸 *Screenshot placeholder: `screenshots/14 security groups.png`*

---

## Step 2 – RDS PostgreSQL (already created: `devops-postgres-db`)

1. *RDS → Databases → devops-postgres-db → Modify*:
   - Connectivity → Security group: **`rds-sg`**. Remove `default` if it is attached.
   - Public access: **No** (only the app servers need it).
2. From *Connectivity & security*, note the **Endpoint** (e.g. `devops-postgres-db.xxxxxxxx.ap-south-1.rds.amazonaws.com`) and port `5432`.
3. Note the **master username** and password you chose at creation.
4. Database name: if you did not fill in *Initial database name* when creating
   the instance, only the `postgres` database exists. Create the app's database in Step 4.5.

> RDS for PostgreSQL 15 and newer **requires SSL** by default (`rds.force_ssl = 1`).
> That is why `DB_SSL=true` must be set on AWS.

The app creates its `deployments` table automatically on first use
(see `application/lib/db.js`). `application/database/schema.sql` is provided for manual creation.

📸 *Screenshot placeholder: `screenshots/15 rds connectivity.png`*

---

## Step 3 – Launch the two application servers

*EC2 → Launch instances*, twice:

| Setting | Value |
|---------|-------|
| Name | `app-server-1` / `app-server-2` |
| AMI | Amazon Linux 2023 |
| Instance type | `t3.micro` (no builds happen here, only the container runs) |
| Key pair | the same key pair as the Jenkins server (simplest) |
| Network | default VPC, **different subnets / Availability Zones** for the two servers (e.g. `ap-south-1a` and `ap-south-1b`); the ALB needs at least two AZs |
| Auto-assign public IP | Enable (so you can SSH from your PC) |
| Security group | `app-sg` |
| Storage | 8 GiB gp3 is enough (old images are cleaned up automatically) |

Note each server's **private IPv4 address**. Jenkins uses these.

📸 *Screenshot placeholder: `screenshots/16 app servers running.png`*

---

## Step 4 – Prepare each application server

SSH in (`ssh -i your-key.pem ec2-user@<public-ip>`) and run on **both** servers:

### 4.1 Install and enable Docker

```bash
sudo dnf update -y
sudo dnf install -y docker
sudo systemctl enable --now docker
sudo usermod -aG docker ec2-user
exit          # log out and back in so the group change applies
docker ps     # must work without sudo
```

### 4.2 Create the deployment folder

```bash
sudo mkdir -p /opt/deployment-manager
sudo chown ec2-user:ec2-user /opt/deployment-manager
```

### 4.3 Create the environment file

```bash
nano /opt/deployment-manager/app.env
```

```bash
DB_HOST=devops-postgres-db.xxxxxxxx.ap-south-1.rds.amazonaws.com
DB_PORT=5432
DB_NAME=deployments_db
DB_USER=postgres
DB_PASSWORD=your-rds-password
DB_SSL=true
INSTANCE_NAME=app-server-1        # app-server-2 on the second server
```

```bash
chmod 600 /opt/deployment-manager/app.env
```

> Do **not** put quotes around values: Docker's `--env-file` would keep them as part of the value.

### 4.4 Test the database connection

```bash
sudo dnf install -y postgresql15
psql "host=<rds-endpoint> port=5432 user=postgres dbname=postgres sslmode=require" -c "SELECT version();"
```

If this hangs, check `rds-sg` (5432 from `app-sg`) and that the server has `app-sg` attached.

### 4.5 Create the application database (once, from either server)

```bash
psql "host=<rds-endpoint> port=5432 user=postgres dbname=postgres sslmode=require" \
     -c "CREATE DATABASE deployments_db;"
```

(Skip if it already exists. Alternatively set `DB_NAME=postgres` in `app.env`.)

📸 *Screenshot placeholder: `screenshots/17 psql connection to rds.png`*

---

## Step 5 – Prepare the Jenkins server (`devops-project-server`)

Docker and Jenkins are already installed (screenshots 04–10). Additionally:

```bash
# Allow Jenkins to run docker
sudo usermod -aG docker jenkins
sudo systemctl restart jenkins

# Next.js builds need memory: add 2 GB swap on a 2 GB t3.small
sudo dd if=/dev/zero of=/swapfile bs=1M count=2048
sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile swap swap defaults 0 0' | sudo tee -a /etc/fstab
free -h

# Check free disk space (images are built here); 15 GB+ volume recommended
df -h /
```

Test that the Jenkins user can reach an app server over SSH (copy your `.pem` to the server temporarily):

```bash
sudo -u jenkins ssh -i /tmp/your-key.pem -o StrictHostKeyChecking=accept-new ec2-user@<app-server-1-private-ip> "docker ps"
rm /tmp/your-key.pem
```

> **Public IP changes:** the public IP of an EC2 instance changes after stop/start
> (your screenshots show both `13.126.x.x` and `3.108.x.x`). Update the GitHub webhook
> URL after a restart, or attach an **Elastic IP** to the Jenkins server.

---

## Step 6 – Configure Jenkins and run the first deployment

Follow [jenkins/README.md](../jenkins/README.md) section C and D:

1. Credential `ec2-app-ssh-key` (SSH Username with private key, user `ec2-user`, the key pair `.pem`).
2. Global environment variable `APP_SERVERS` = `<app-server-1-private-ip> <app-server-2-private-ip>`.
3. Pipeline job from SCM, script path `jenkins/Jenkinsfile`, GitHub hook trigger enabled.
4. GitHub webhook → `http://<jenkins-public-ip>:8080/github-webhook/`.
5. Click **Build Now**.

Expected: all stages green, `Validate: <ip>` passes for both servers.
Check on a server: `curl -s localhost/api/health`, which should show the Jenkins version, e.g. `"version":"1-a1b2c3d"`.

📸 *Screenshot placeholder: `screenshots/18 first successful pipeline.png`*

---

## Step 7 – Target group

*EC2 → Target Groups → Create target group*

| Setting | Value |
|---------|-------|
| Target type | Instances |
| Name | `deployment-manager-tg` |
| Protocol / Port | HTTP / 80 |
| VPC | default VPC |
| Health check protocol / path | HTTP / **`/api/health`** |
| Advanced → Healthy threshold | 2 |
| Advanced → Unhealthy threshold | 2 |
| Advanced → Timeout | 5 seconds |
| Advanced → Interval | 10 seconds |
| Advanced → Success codes | 200 |

Register targets: select `app-server-1` and `app-server-2`, port **80**, *Include as pending* → *Create*.

After creation: *Attributes → Edit → Deregistration delay* = **30** seconds (faster demos).

With these values a target is marked **unhealthy after about 20 seconds** (2 failed
checks × 10 s) and **healthy again after about 20 seconds**.

📸 *Screenshot placeholder: `screenshots/19 target group healthy targets.png`*

---

## Step 8 – Application Load Balancer

*EC2 → Load Balancers → Create → Application Load Balancer*

| Setting | Value |
|---------|-------|
| Name | `deployment-manager-alb` |
| Scheme | Internet-facing, IPv4 |
| Network mapping | default VPC, select **at least the two AZs** of your app servers |
| Security group | `alb-sg` (remove `default`) |
| Listener | HTTP : 80 → Forward to `deployment-manager-tg` |

Wait until the state is **Active**, then copy the **DNS name**
(e.g. `deployment-manager-alb-123456.ap-south-1.elb.amazonaws.com`).

📸 *Screenshot placeholder: `screenshots/20 alb active.png`*

---

## Step 9 – Verify

```bash
ALB=http://deployment-manager-alb-123456.ap-south-1.elb.amazonaws.com

curl -s $ALB/api/health
for i in $(seq 1 10); do curl -s $ALB/api/health | grep -o '"instance":"[^"]*"'; done
```

The `instance` value should alternate between `app-server-1` and `app-server-2`.
In the browser, the dashboard footer shows **"Served by app-server-X"**; refresh a few times.

Full test procedures (load balancing, failover, crash restart, rollback) are in
[testing-guide.md](testing-guide.md).

---

## Adding a third application server (optional, maximum in this project)

1. Launch `app-server-3` as in Step 3 and prepare it as in Step 4 (4.1–4.3).
2. Add its private IP to `APP_SERVERS` in Jenkins and run the pipeline.
3. Register it in `deployment-manager-tg` on port 80.

## Troubleshooting

| Symptom | Likely cause / fix |
|---------|-------------------|
| Target group shows **unhealthy** for all targets | `app-sg` must allow port 80 **from `alb-sg`**; container must be running (`docker ps`); `curl localhost/api/health` on the server |
| `/api/health` returns 503 `"database":"disconnected"` | Wrong values in `app.env`, `DB_SSL` not `true`, or `rds-sg` missing 5432 from `app-sg`. Check `docker logs deployment-manager` |
| Error `no pg_hba.conf entry ... no encryption` | Set `DB_SSL=true` |
| Error `database "deployments_db" does not exist` | Run Step 4.5 |
| Jenkins: `Permission denied (publickey)` | Wrong key or username in credential `ec2-app-ssh-key` |
| Jenkins: SSH timeout | `app-sg` must allow 22 from `jenkins-sg`; use **private** IPs in `APP_SERVERS` |
| Jenkins: `permission denied ... docker.sock` | `sudo usermod -aG docker jenkins && sudo systemctl restart jenkins` |
| Jenkins build killed / very slow during `npm run build` | Out of memory: add swap (Step 5) |
| Webhook does not trigger builds | Jenkins public IP changed, or port 8080 not reachable from GitHub; check *GitHub → Settings → Webhooks → Recent Deliveries* |

## Cost note

The ALB and RDS are billed per hour even when idle. After the demonstration, delete the
ALB and target group, and stop or delete the RDS instance and the EC2 instances.
