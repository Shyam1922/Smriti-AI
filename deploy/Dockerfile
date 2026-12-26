# Builds the whole app into one container: the server, and the page it shows.
# Build it from the main folder: docker build -f deploy/Dockerfile .

FROM node:24-slim AS pages
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend ./
# The build settings also load the sample stand-in, which reads the approved examples.
COPY contracts/fixtures /app/contracts/fixtures
RUN npm run build

FROM python:3.13-slim
COPY --from=ghcr.io/astral-sh/uv:0.13 /uv /bin/uv
WORKDIR /app
COPY backend/pyproject.toml backend/uv.lock backend/
RUN uv sync --project backend --locked --no-dev
COPY backend/app backend/app
COPY backend/migrations backend/migrations
COPY --from=pages /app/frontend/dist frontend/dist

# /data must be a disk that outlives the container, or every restart deletes the students' data.
ENV SMRITI_DATABASE=/data/smriti.sqlite3 SMRITI_PAGES=/app/frontend/dist

# One process only, because the database is a single file. The host chooses the port.
CMD exec backend/.venv/bin/uvicorn --factory backend.app.main:start --host 0.0.0.0 --port ${PORT:-8000} --no-access-log --no-server-header
