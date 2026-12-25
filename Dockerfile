# syntax=docker/dockerfile:1
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PORT=5100 \
    HOST=0.0.0.0 \
    QUERY_TRAP_DATA=/app/data \
    TRUST_PROXY=1

WORKDIR /app

COPY requirements.txt .
RUN pip install -r requirements.txt

# Application code: backend package, templates/static, and root entry shims
COPY backend/ ./backend/
COPY frontend/ ./frontend/
COPY app.py wsgi.py gunicorn.conf.py sentinel_gateway.py synthetic_data.py ./

# Non-root user; /app/data is the persistent volume (SQLite DBs are seeded on first start)
RUN useradd -u 1000 -m appuser \
    && mkdir -p /app/data \
    && chown -R appuser:appuser /app
USER appuser
VOLUME ["/app/data"]

EXPOSE 5100

# Uses Python (no curl needed) and follows the runtime $PORT
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD python -c "import os,urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:%s/api/health' % os.environ.get('PORT','5100'), timeout=4).status==200 else 1)"

CMD ["gunicorn", "--config", "gunicorn.conf.py", "wsgi:app"]
