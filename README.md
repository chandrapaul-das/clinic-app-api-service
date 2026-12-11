# Dental Clinic Management SaaS API Service

FastAPI + Poetry + Uvicorn REST API Service for Multi-Tenant Dental Practice Management System.

## Stack & Features
- **Framework**: FastAPI (Async Python)
- **Dependency Manager**: Poetry
- **ASGI Server**: Uvicorn
- **Database**: Neon PostgreSQL (Async Connection Pool)
- **Object Storage**: Neon S3 (Boto3 Presigned Upload URLs for X-Rays, Reports, Prescriptions)
- **Authentication**: JWT Tokens + Password Hashing

## Quick Start with Poetry
```bash
# 1. Install dependencies
poetry install

# 2. Run database migration (if needed)
poetry run python scripts/migrate.py

# 3. Run Development API Server with Uvicorn
poetry run uvicorn app.main:app --reload --port 8000
```

## Docker Deployment
```bash
docker build -t clinic-app-api .
docker run -p 8000:8000 --env-file .env clinic-app-api
```

## Interactive API Docs (Swagger UI)
Once running, visit:
- **Swagger UI**: `http://localhost:8000/docs`
- **ReDoc**: `http://localhost:8000/redoc`
