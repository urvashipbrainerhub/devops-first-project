# devops-first-project

A tiny web service for practising the core DevOps loop:
**code → test → containerise → automate with CI**.

## What's inside

| Path | Purpose |
|---|---|
| `src/app.js` | HTTP service with `/`, `/health` and `/version` endpoints (no dependencies) |
| `src/server.js` | Starts the server and shuts down cleanly on `SIGTERM` |
| `test/app.test.js` | Automated tests using Node's built-in test runner |
| `Dockerfile` | Builds a small, non-root container image with a health check |
| `docker-compose.yml` | Runs the container locally with one command |
| `.github/workflows/ci.yml` | GitHub Actions: runs tests on Node 22 and 24, builds and smoke-tests the image, publishes it to GitHub Container Registry, then deploys it to Render on every push to `main` |

## 1. Run it locally

```bash
npm test     # run the tests
npm start    # open http://localhost:3000/health
```

## 2. Run it in a container

Needs Docker (Docker Desktop on Windows, or Docker Engine inside WSL).

```bash
docker compose up --build
curl http://localhost:3000/health
docker compose down
```

## 3. Turn on CI

1. Create an empty repository on GitHub.
2. Push this project to it:
   ```bash
   git remote add origin https://github.com/<you>/devops-first-project.git
   git push -u origin main
   ```
3. Open the **Actions** tab. Every push and pull request now runs the tests and builds the image.

## 4. Run the published image

Every push to `main` publishes the image to GitHub Container Registry with two tags:
`latest` and `sha-<short commit>`.

```bash
docker pull ghcr.io/urvashipbrainerhub/devops-first-project:latest
docker run --rm -p 3000:3000 ghcr.io/urvashipbrainerhub/devops-first-project:latest
curl http://localhost:3000/version   # shows the commit SHA the image was built from
```

## 5. Continuous deployment (Render)

After `publish`, the `deploy` job asks Render to run the image tagged `sha-<commit>`,
then polls the live `/version` until it reports that commit.

Needs two settings in **GitHub → Settings → Secrets and variables → Actions**:

| Name | Type | Value |
|---|---|---|
| `RENDER_DEPLOY_HOOK_URL` | Secret | Render service → Settings → Deploy Hook |
| `RENDER_APP_URL` | Variable | The service URL, e.g. `https://devops-first-project.onrender.com` (no trailing `/`) |

## Next steps

- Add linting and a coverage threshold to the pipeline
- Add monitoring that calls `/health`
