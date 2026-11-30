# Becoming a DevOps Engineer — Roadmap & Learning Log

A living notebook: what to install, what to learn, in what order, and a log of
what has been done. Update the checkboxes `[ ]` → `[x]` as you go.

---

## Part 1 — Tools to install (in this order)

### Step 1: WSL (Windows Subsystem for Linux) — INSTALL THIS FIRST

Why: Most servers run Linux. DevOps work (shell scripts, Docker, Kubernetes,
Ansible, Terraform) is done in Linux. WSL gives you a real Ubuntu inside Windows.
Docker Desktop also needs WSL 2 underneath.

How:
1. Click Start, type **PowerShell**, right-click → **Run as administrator**.
2. Run:
   ```
   wsl --install
   ```
   (This installs WSL 2 and Ubuntu by default.)
3. **Restart the computer** when it finishes.
4. After restart, an Ubuntu window opens. Choose a **username** and **password**
   (the password won't show as you type — that's normal). Remember it; it's your
   `sudo` password.
5. Update Ubuntu:
   ```
   sudo apt update && sudo apt upgrade -y
   ```
6. Check it worked (in normal PowerShell):
   ```
   wsl -l -v
   ```
   You should see `Ubuntu` with `VERSION 2`.
7. In VS Code: press `F1` → **WSL: Connect to WSL**. The bottom-left corner
   should show `WSL: Ubuntu`.

Common problems:
- "Virtualization not enabled" → enable **Intel VT-x / AMD-V (SVM)** in BIOS/UEFI.
- Error 0x80370102 → same as above, or turn on Windows feature
  "Virtual Machine Platform".

**Problem I hit: after restart, no Ubuntu window opened.**
Cause: `wsl --install` installed WSL itself but NOT the Ubuntu distribution.
`wsl -l -v` showed: "Windows Subsystem for Linux has no installed distributions."
Fix — install Ubuntu separately (normal PowerShell is fine):
```
wsl --install -d Ubuntu
```
Wait for the download; the Ubuntu window opens and asks for
`Enter new UNIX username:` → lowercase, no spaces (e.g. `neel`), then a password
(invisible while typing — normal). When you see `neel@PC:~$` run:
```
sudo apt update && sudo apt upgrade -y
```
Other useful commands:
- `wsl --list --online` → shows which distributions can be installed
- `wsl -l -v` → shows installed distributions, state, WSL version
- `wsl --shutdown` → stops WSL completely (fixes many "stuck" issues)
- `wsl --unregister Ubuntu` → deletes Ubuntu entirely (CAREFUL: erases its files)

**How to open Ubuntu any time:**
- Start menu → type **Ubuntu** → click it
- In PowerShell, type `wsl`
- VS Code → `F1` → **WSL: Connect to WSL**
- Windows Terminal → click the **˅** arrow next to the tab → **Ubuntu**

**Tip — where your files live:**
- Your Linux home folder: `/home/<username>` (in Windows Explorer: `\\wsl$\Ubuntu\home\<username>`)
- Your Windows C: drive from inside Ubuntu: `/mnt/c/` (e.g. `/mnt/c/Users/Neel`)
- Keep projects inside the Linux home folder — it is much faster for Docker and Node.

- [x] WSL installed and Ubuntu shows VERSION 2

### Step 2: Docker Desktop

Why: Containers are the standard way to package and ship apps.

How:
1. Download from https://www.docker.com/products/docker-desktop/ (Windows, AMD64).
2. Run the installer; keep **"Use WSL 2 instead of Hyper-V"** ticked.
3. Restart if asked, then open Docker Desktop and accept the terms.
4. Settings → **Resources → WSL integration** → turn on **Ubuntu**.
5. Test (in PowerShell or Ubuntu):
   ```
   docker --version
   docker run hello-world
   ```

- [x] `docker run hello-world` prints "Hello from Docker!"

### Step 3: GitHub account + Git setup

1. Create a free account at https://github.com (skip if you have one).
2. Inside Ubuntu (WSL), set your identity:
   ```
   git config --global user.name "Your Name"
   git config --global user.email "you@example.com"
   ```
3. Optional but handy — GitHub CLI inside Ubuntu:
   ```
   sudo apt install gh -y
   gh auth login
   ```

- [x] GitHub account ready, Git identity set

### Step 4 (inside Ubuntu): Node.js for the first project

```
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node --version
```

- [ ] Node 22 installed in WSL

---

## Part 2 — What a DevOps Engineer does

DevOps joins **development** (writing software) and **operations** (running it)
so software gets to users quickly, safely and repeatedly. The core loop:

**Plan → Code → Build → Test → Release → Deploy → Operate → Monitor → (back to Plan)**

Your job is to automate and improve every arrow in that loop.

---

## Part 3 — Learning roadmap (follow in order)

Rough timeline if studying ~10 hours/week: 6–9 months to job-ready.

### Phase 1 — Foundations (Weeks 1–6)

**Linux**
- [ ] File system layout (`/etc`, `/var`, `/home`, `/usr`)
- [ ] Navigation & files: `ls`, `cd`, `cp`, `mv`, `rm`, `find`, `grep`
- [ ] Permissions: `chmod`, `chown`, users & groups, `sudo`
- [ ] Processes: `ps`, `top`, `kill`, `systemctl`, `journalctl`
- [ ] Package management: `apt`
- [ ] Text tools: `cat`, `less`, `head`, `tail -f`, `sed`, `awk`, pipes `|`
- [ ] SSH: keys, `ssh`, `scp`

**Networking basics**
- [ ] IP addresses, subnets, CIDR (e.g. `10.0.0.0/24`)
- [ ] DNS, HTTP/HTTPS, ports, TLS certificates
- [ ] Load balancers, reverse proxies (Nginx)
- [ ] Tools: `curl`, `ping`, `dig`, `ss`/`netstat`

**Scripting**
- [ ] Bash scripting: variables, loops, `if`, functions, exit codes
- [ ] Python basics (automation, calling APIs, parsing JSON/YAML)
- [ ] YAML syntax (used everywhere in DevOps)

**Git**
- [ ] `clone`, `add`, `commit`, `push`, `pull`
- [ ] Branches, merging, resolving conflicts, rebasing
- [ ] Pull requests and code review on GitHub
- [ ] Branching strategy (trunk-based vs GitFlow)

### Phase 2 — Containers (Weeks 7–10)

- [ ] What a container is vs a virtual machine
- [ ] Write a `Dockerfile`; understand layers & caching
- [ ] `docker build`, `run`, `ps`, `logs`, `exec`, `stop`, `rm`
- [ ] Volumes and networks
- [ ] Docker Compose for multi-container apps (app + database)
- [ ] Image best practices: small base images, non-root user, multi-stage builds
- [ ] Push images to a registry (Docker Hub / GitHub Container Registry)

### Phase 3 — CI/CD (Weeks 11–14)

- [ ] What Continuous Integration and Continuous Delivery/Deployment mean
- [ ] GitHub Actions: workflows, jobs, steps, triggers, secrets, matrix builds
- [ ] Automated tests, linting and security scanning in a pipeline
- [ ] Build & push a Docker image from CI
- [ ] Deploy automatically after tests pass
- [ ] Also know of: Jenkins, GitLab CI, Azure DevOps Pipelines

### Phase 4 — Cloud (Weeks 15–20)

Pick **one** cloud and go deep (AWS has the most jobs; Azure is common in
Microsoft-heavy companies).

- [ ] Accounts, billing alerts (set a budget alarm first!)
- [ ] Identity & access (IAM users, roles, least privilege)
- [ ] Compute: VMs (EC2 / Azure VM), serverless (Lambda / Functions)
- [ ] Networking: VPC/VNet, subnets, security groups
- [ ] Storage: S3 / Blob Storage, managed databases
- [ ] Container services: ECS / Azure Container Apps
- [ ] Certification target: **AWS Solutions Architect Associate** or **Azure AZ-104**

### Phase 5 — Infrastructure as Code (Weeks 21–24)

- [ ] Terraform: providers, resources, variables, outputs, state, modules
- [ ] `terraform init / plan / apply / destroy`
- [ ] Remote state and locking
- [ ] Ansible for configuring servers (playbooks, inventory, roles)
- [ ] Certification target: **HashiCorp Terraform Associate**

### Phase 6 — Kubernetes (Weeks 25–30)

- [ ] Local cluster: `kind` or `minikube`
- [ ] Pods, Deployments, Services, Ingress
- [ ] ConfigMaps, Secrets, resource limits, probes (liveness/readiness)
- [ ] `kubectl` daily commands
- [ ] Helm charts
- [ ] Managed Kubernetes: EKS / AKS
- [ ] GitOps with Argo CD
- [ ] Certification target: **CKA (Certified Kubernetes Administrator)**

### Phase 7 — Observability & Reliability (Weeks 31–34)

- [ ] Metrics: Prometheus + Grafana dashboards
- [ ] Logs: Loki or ELK (Elasticsearch, Logstash, Kibana)
- [ ] Alerts and on-call basics
- [ ] SLIs, SLOs, error budgets
- [ ] Incident response and blameless post-mortems

### Phase 8 — Security (DevSecOps) — ongoing

- [ ] Never commit secrets; use secret managers (GitHub Secrets, Vault, AWS Secrets Manager)
- [ ] Image scanning (Trivy), dependency scanning (Dependabot)
- [ ] Least-privilege IAM, network policies
- [ ] HTTPS everywhere

---

## Part 4 — Portfolio projects (build these, put them on GitHub)

1. [x] **First DevOps project** (this repo): app + tests + Dockerfile + GitHub Actions CI
2. [ ] Add: push image to GitHub Container Registry from CI
3. [ ] Deploy that image to a cloud service automatically
4. [ ] Provision the cloud infrastructure with Terraform instead of clicking
5. [ ] Run the app on Kubernetes with a Helm chart, deployed by Argo CD
6. [ ] Add Prometheus + Grafana monitoring and an alert on `/health`
7. [ ] Capstone: multi-service app (frontend + API + database) with full pipeline,
       IaC, Kubernetes and monitoring — write a strong README with a diagram

Each project's README should explain: what it does, architecture diagram, how to
run it, and what you learned.

---

## Part 5 — Job-search checklist

- [ ] GitHub profile with 3–5 polished projects and good READMEs
- [ ] One cloud certification (AWS SAA or AZ-104) + optionally CKA / Terraform
- [ ] Resume bullets written as results ("Cut deploy time from 30 min to 5 min with GitHub Actions")
- [ ] LinkedIn headline: "DevOps Engineer | AWS | Docker | Kubernetes | Terraform"
- [ ] Practise explaining: CI/CD flow, container vs VM, how Kubernetes schedules pods,
      Terraform state, how you'd debug a failing deployment
- [ ] Common job titles to search: DevOps Engineer, Cloud Engineer, Site Reliability
      Engineer (SRE), Platform Engineer, Build/Release Engineer

---

## Part 6 — Free learning resources

- Linux: "The Linux Command Line" by William Shotts (free online), OverTheWire Bandit (game)
- Git: https://learngitbranching.js.org
- Docker: https://docs.docker.com/get-started/
- GitHub Actions: https://docs.github.com/actions
- Kubernetes: https://kubernetes.io/docs/tutorials/
- Terraform: https://developer.hashicorp.com/terraform/tutorials
- Project ideas: https://roadmap.sh/devops (visual roadmap)

---

## Part 7 — Everyday Git + CI workflow (commands I use)

The everyday DevOps loop: **change code → review → commit → push → CI runs → read result → fix → repeat.**

### 1. Review what changed before committing
```
git diff
```
- Shows every line you changed since the last commit.
- Red lines starting with `-` = removed, green lines starting with `+` = added.
- It opens in a scrolling viewer: **Space** = next page, **↑/↓** = scroll, **q** = quit.
- Related: `git status` (which files changed), `git diff --stat` (short summary).

### 2. Save and upload the change
```
git add -A
git commit -m "CI: test on Node 22 and 24, update actions to v5"
git push
gh run watch
```
| Command | What it does |
|---|---|
| `git add -A` | Stages **all** changed, new and deleted files for the next commit |
| `git commit -m "..."` | Saves a snapshot with a message describing **why** it changed |
| `git push` | Uploads your commits to GitHub — this triggers the CI pipeline |
| `gh run watch` | Shows the CI run live in the terminal until it finishes (pick the run if asked) |

### 3. When CI fails
```
gh run list                     # list recent runs and their IDs
gh run view <run-id>            # see which job/step failed
gh run view <run-id> --log-failed   # show only the log of the failed step
```
Read the error, fix it locally, then repeat steps 1 and 2.

Good commit messages: short, present tense, say what and why —
e.g. `Fix health check timeout`, `CI: add Node 24 to test matrix`.

---

## Part 8 — Progress log

| Date | What I did | Notes / problems |
|---|---|---|
| 2026-11-30 | Created `devops-first-project`: Node web service, 5 tests, Dockerfile, docker-compose, GitHub Actions CI | Tests pass locally. Docker & WSL not yet installed. |
| 2026-11-30 | Installed VS Code WSL extension | WSL itself still needs `wsl --install` |
| 2026-11-30 | Ran `wsl --install` as admin and restarted | No Ubuntu window opened — WSL was installed without a distribution |
| 2026-11-30 | Ran `wsl --install -d Ubuntu` | Created Linux user `neel` |
| 2026-11-30 | Verified with `wsl -l -v` | `Ubuntu  Running  2` ✅ WSL done |
| 2026-11-30 | Ran `sudo apt update && sudo apt upgrade -y` in Ubuntu | Ubuntu fully updated ✅ |
| 2026-11-30 | Checked `git --version` in Ubuntu | git 2.53.0 already installed ✅ |
| 2026-11-30 | Chose GitHub account `urvashipbrainerhub` | `git config --global --list` said "unable to read config file" — normal, no config existed yet. Set `user.name`, `user.email` (GitHub noreply address from Settings → Emails) and `init.defaultBranch main`. Lesson: first pasted an example email by mistake — always check with `git config --global --list` ✅ |
| 2026-11-30 | Installed Docker Desktop (per-user, WSL 2) | `docker --version` → 29.9.3 ✅ |
| 2026-11-30 | `docker run hello-world` failed: "failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine" | Cause: Docker Desktop app wasn't running, and WSL integration for Ubuntu was off, so Ubuntu was using the Windows `docker` from `/mnt/c/...`. Fix: start Docker Desktop → wait for "Engine running" → Settings → Resources → WSL integration → Ubuntu ON → reopen Ubuntu. Check with `which docker` → should be `/usr/bin/docker` |
| 2026-11-30 | Skipped Docker sign-in, enabled WSL integration, reopened Ubuntu | `which docker` → `/usr/bin/docker`, `docker run hello-world` → "Hello from Docker!" ✅ Docker done. |
| 2026-11-30 | Copied project to `~/devops-first-project` in Ubuntu, ran `docker compose up --build` | Image built, container `web-1` running, `/`, `/health`, `/version` all answer ✅ First app running in a container! Note: "could not open Docker Desktop" in the compose menu is harmless (only the `v` shortcut) |
| 2026-11-30 | First commit in `~/devops-first-project`: `git add -A` → `git status` → `git commit` | Commit `0d53fc9`, 12 files ✅ Lesson: from now on the Linux copy (`~/devops-first-project`) is the main one; the old Windows copy is out of date. Next: `gh auth login` and `gh repo create ... --push` |
| 2026-11-30 | Installed GitHub CLI (`sudo apt install gh -y`, v2.46.0) and ran `gh auth login` (GitHub.com → HTTPS → Yes → web browser) | Error "Failed opening a web browser ... xdg-open ... not found" is normal in WSL — Ubuntu cannot open the Windows browser. Fix: open https://github.com/login/device yourself, enter the one-time code, then press Enter in the terminal. Each code works once; if you cancel with Ctrl+C, use the new code. Check with `gh auth status` |
| 2026-11-30 | Created GitHub repo with `gh repo create devops-first-project --public --source=. --push`, pushed 2 commits | ✅ Code on GitHub. ❌ First CI runs FAILED. Debugged with `gh run view <id> --log-failed`: job `test (20)` said "Could not find test/**/*.test.js" — Node 20 does not understand glob patterns in `node --test` (Node 22 passed). Also warning: Node 20 is end-of-life. Fix: test on Node 22 and 24, require `node >=22`, update actions to `checkout@v5` / `setup-node@v5`. Lesson: CI catches problems that only happen on other versions — read the failed step log, fix, push again |
| 2026-11-30 | Committed fix `aeb28cf`, `git push`, `gh run watch` | ✅ CI GREEN: `test (22)`, `test (24)` and `docker` (build image + smoke test `/health`) all passed. First complete CI pipeline working! |
| 2026-11-30 | Repo showed a stranger (`shubh2294`) under Contributors | Cause: Git email was still the example `12345678+urvashipbrainerhub@users.noreply.github.com` — GitHub matches noreply emails by the NUMBER, and 12345678 is someone else. Fix: set the real email (`202759370+...`), rewrote all commits with `git rebase --root --exec "git commit --amend --no-edit --reset-author"`, checked with `git log --format="%h | %an | %ae | %s"`, then `git push --force-with-lease`. GitHub API confirms all 4 commits are mine; the Contributors box is cached and updates within hours. Lessons: always verify `git config --global user.email` before the first commit; never force-push a shared branch — OK here because I am the only user |
|  |  |  |
