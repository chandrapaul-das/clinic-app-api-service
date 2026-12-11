from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.api import auth, tenant, patients, schedule, billing, lab, rx, files

app = FastAPI(
    title="Dental SaaS Multi-Tenant Backend API",
    description="Python FastAPI + Poetry + Uvicorn REST API Service for Dental Practice Management System",
    version="1.0.0"
)

# CORS Middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include Routers
app.include_router(auth.router)
app.include_router(tenant.router)
app.include_router(patients.router)
app.include_router(schedule.router)
app.include_router(billing.router)
app.include_router(lab.router)
app.include_router(rx.router)
app.include_router(files.router)

@app.get("/health", tags=["Health Check"])
async def health_check():
    return {
        "status": "online",
        "service": "Dental SaaS FastAPI Service",
        "framework": "FastAPI + Poetry + Uvicorn",
        "language": "Python 3.11"
    }
