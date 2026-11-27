# Google Cloud Run Dockerfile for Kerykio Learn Backend
FROM python:3.11-slim

WORKDIR /app

ENV PYTHONUNBUFFERED=1 \
    PORT=8080

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

# Cloud Run dynamic PORT injection
CMD exec uvicorn server:app --host 0.0.0.0 --port ${PORT}
