# Multi-stage or slim python container for persistent FastAPI backend
FROM python:3.11-slim

# Prevent python from buffering stdout/stderr and writing bytecode
ENV PYTHONDONTWRITEBYTECODE=1
ENV PYTHONUNBUFFERED=1

# Install system dependencies including FFmpeg and certificates
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    ca-certificates \
    curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy dependency manifests first for build caching
COPY requirements.txt .

# Install Python dependencies
RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir -r requirements.txt

# Copy backend application code and configuration
COPY backend/ ./backend/
COPY pyproject.toml README.md ./

# Ensure runtime directories exist
RUN mkdir -p /app/downloads /app/.temp

# Expose default port
EXPOSE 8000

ENV APP_HOST=0.0.0.0
ENV APP_PORT=8000

# Start server using $PORT if provided by host (e.g. Render/Railway), else 8000
CMD ["sh", "-c", "python -m uvicorn backend.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
