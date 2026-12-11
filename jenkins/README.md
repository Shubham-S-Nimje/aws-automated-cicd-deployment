# Jenkins CI/CD Pipeline

The pipeline is defined in [Jenkinsfile](Jenkinsfile). Jenkins runs on its own
EC2 instance; it **does not create** EC2 instances. It deploys to application
servers that you created manually and listed in `APP_SERVERS`.

## Pipeline flow

```
GitHub push ──webhook──► Jenkins
  1. Checkout              pull the latest code, version = <build>-<commit>, e.g. 15-a1b2c3d
  2. Check Configuration   APP_SERVERS is set, Docker is available
  3. Build Application     npm ci + npm run build (inside the Dockerfile "builder" stage)
  4. Build Docker Image    deployment-manager:<version>
  5. Deploy and Validate   one server at a time:
       Deploy: <server>    copy scripts + image over SSH, run deploy.sh
       Validate: <server>  run health-check.sh → must be healthy AND report the new version
  6. Rollback (only if a deploy/validation failed)
                           run rollback.sh on every server this build touched, then mark the build FAILED
```

Servers are updated **one at a time**. If server 1 fails validation, server 2
is never touched and keeps serving the old version through the ALB.

### How the image reaches the servers

No image registry is used. Jenkins streams the image over SSH:

```bash
docker save deployment-manager:<version> | gzip | ssh ec2-user@<server> "gunzip | docker load"
```

Each server keeps its recent images locally, so `rollback.sh` can restart the
previous version without Jenkins.

## One-time setup

### A. On the Jenkins EC2 instance

```bash
sudo usermod -aG docker jenkins   # let Jenkins run docker
sudo systemctl restart jenkins
```

Required plugins (most come with "Install suggested plugins"):
**Pipeline**, **Git**, **GitHub**, **Credentials Binding**, **SSH Credentials**, **Timestamper**.

### B. On each application EC2 instance

```bash
# Docker installed and ec2-user in the docker group (see screenshots/)
sudo mkdir -p /opt/deployment-manager
sudo chown ec2-user:ec2-user /opt/deployment-manager

# Database settings for this server (never committed to Git)
nano /opt/deployment-manager/app.env      # same keys as application/.env.example
chmod 600 /opt/deployment-manager/app.env
```

Security group of the application servers:
- port **22** from the Jenkins server's security group (deployments over SSH)
- port **80** from the ALB's security group (user traffic and ALB health checks)

### C. In Jenkins

1. **Credential:** *Manage Jenkins → Credentials → (global) → Add Credentials*
   - Kind: **SSH Username with private key**
   - ID: `ec2-app-ssh-key`
   - Username: `ec2-user`
   - Private key: contents of the key pair (`.pem`) used by the application servers
2. **Server list:** *Manage Jenkins → System → Global properties → Environment variables*
   - Name: `APP_SERVERS`
   - Value: private IPs of the application servers, separated by spaces, e.g. `172.31.10.11 172.31.20.22`
   - Adding a third server later only means adding its IP here (max. 3 in this project).
3. **Pipeline job:** *New Item → Pipeline*
   - Definition: **Pipeline script from SCM** → Git → your repository URL, branch `*/main`
   - Script Path: `jenkins/Jenkinsfile`
   - Build Triggers: **GitHub hook trigger for GITScm polling**
4. **First run:** click **Build Now** once. Jenkins then picks up the
   `SIMULATE_FAILURE` parameter and the GitHub trigger from the Jenkinsfile.

### D. On GitHub

*Repository → Settings → Webhooks → Add webhook*
- Payload URL: `http://<jenkins-public-ip>:8080/github-webhook/` (the trailing `/` is required)
- Content type: `application/json`
- Events: **Just the push event**

The Jenkins security group must allow port 8080 from GitHub for the webhook to arrive.

## Demonstrating a rollback

1. Deploy a good version first (a normal push or **Build Now**) so each server has a rollback target.
2. Click **Build with Parameters**, tick **SIMULATE_FAILURE**, and run.
3. The new container starts with an invalid database host. `/api/health` returns 503,
   **Validate** fails, the **Rollback** stage restores the previous version, and the build is marked **FAILED**.
4. Check: `curl http://<server>/api/health` shows the previous version again.

## Limitations to be aware of

- **First deployment:** there is no previous version yet, so a failed first deployment cannot be rolled back automatically.
- **Short gap during each server's update:** while a container is replaced (a few seconds), the ALB may still send a few requests to that server before its health check marks it unhealthy. Updating one server at a time keeps the other server serving. Removing the server from the target group before deploying would need the AWS CLI, which is outside this project's tool set.
