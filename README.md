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
| `.github/workflows/ci.yml` | GitHub Actions: runs tests on Node 20 and 22, then builds and smoke-tests the image |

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

## Next steps

- Push the image to a registry (GitHub Container Registry) from CI
- Deploy it (Render, Fly.io, Azure Container Apps, or a Kubernetes cluster)
- Add linting and a coverage threshold to the pipeline
- Add monitoring that calls `/health`
