# ── Stage 1: Build Angular Frontend ──────────────────────────────────────────
FROM node:20-alpine AS frontend-builder
WORKDIR /frontend

COPY MegaPro1.1/Code/eyang-frontend/ ./
RUN if [ -d "dist/eyang-frontend/browser" ]; then \
      echo "Using prebuilt Angular dist/eyang-frontend/browser"; \
    else \
      npm ci --maxsockets=3 --fetch-retries=5 --fetch-retry-mintimeout=20000 --fetch-retry-maxtimeout=120000 --no-audit --no-fund && \
      npm run build -- --configuration production; \
    fi

# ── Stage 2: Python Builder (compiles wheels, installs dependencies) ─────────
FROM python:3.13-slim AS python-builder

WORKDIR /install

RUN apt-get update && apt-get install -y --fix-missing \
    -o Acquire::Retries=5 \
    -o Acquire::http::Timeout=60 \
    gcc \
    libpq-dev \
    libcairo2-dev \
    libffi-dev \
    pkg-config \
    && rm -rf /var/lib/apt/lists/*

COPY backend/requirements.txt .
RUN pip install --no-cache-dir --retries 5 --timeout 60 --prefix=/install -r requirements.txt

# ── Stage 3: Python Runtime (lean image) ─────────────────────────────────────
FROM python:3.13-slim AS python-base

ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1

WORKDIR /app

# Install only runtime libraries (no compiler/dev tools)
RUN apt-get update && apt-get install -y --fix-missing \
    -o Acquire::Retries=5 \
    -o Acquire::http::Timeout=60 \
    libpq5 \
    libcairo2 \
    libpango-1.0-0 \
    libpangocairo-1.0-0 \
    libgdk-pixbuf-2.0-0 \
    shared-mime-info \
    && rm -rf /var/lib/apt/lists/*

# Copy installed packages from builder
COPY --from=python-builder /install /usr/local

COPY backend/ .

# ── Stage 4: Web server (includes Angular build + collectstatic) ──────────────
FROM python-base AS web

RUN rm -rf frontend_build
COPY --from=frontend-builder /frontend/dist/eyang-frontend/browser ./frontend_build/

RUN DATABASE_URL="" \
    SECRET_KEY="build-time-secret-key" \
    python manage.py collectstatic --noinput

EXPOSE 8000
CMD ["daphne", "-b", "0.0.0.0", "-p", "8000", "project.asgi:application"]

# ── Stage 5: Celery worker (no frontend, no collectstatic) ───────────────────
FROM python-base AS celery

CMD ["celery", "-A", "project", "worker", "--loglevel=info"]
