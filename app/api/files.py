import time
from fastapi import APIRouter, Depends, HTTPException, status
from app.models.schemas import UploadUrlRequest, UploadUrlResponse, PatientFileDto
from app.core.config import settings
from app.core.database import execute_one, execute_query
from app.core.s3 import generate_presigned_upload_url
from app.middleware.auth import get_current_user, CurrentUser

router = APIRouter(prefix="/api/v1/files", tags=["S3 Object Storage"])

@router.post("/upload-url", response_model=UploadUrlResponse)
async def get_upload_url(req: UploadUrlRequest, current_user: CurrentUser = Depends(get_current_user)):
    file_extension = req.fileName.split(".")[-1] if "." in req.fileName else ""
    sanitized_filename = req.fileName.replace(" ", "_")
    file_key = f"tenants/{current_user.tenant_id}/patients/{req.patientId}/{int(time.time())}_{sanitized_filename}"

    upload_url = generate_presigned_upload_url(file_key=file_key, content_type=req.fileType or "application/octet-stream")
    public_url = f"{settings.AWS_ENDPOINT_URL_S3}/{settings.S3_BUCKET_NAME}/{file_key}"

    row = await execute_one(
        """INSERT INTO patient_files (tenant_id, patient_id, file_name, file_url, file_type, caption)
           VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6)
           RETURNING id, file_name, file_url, file_type, caption, created_at::text""",
        current_user.tenant_id, req.patientId, req.fileName, public_url, req.fileType or "xray", req.caption or ""
    )

    file_record = PatientFileDto(
        id=str(row["id"]),
        file_name=row["file_name"],
        file_url=row["file_url"],
        file_type=row["file_type"],
        caption=row["caption"],
        created_at=row["created_at"]
    )

    return UploadUrlResponse(
        uploadUrl=upload_url,
        fileRecord=file_record
    )

@router.get("/patient/{patient_id}", response_model=list[PatientFileDto])
async def get_patient_files(patient_id: str, current_user: CurrentUser = Depends(get_current_user)):
    rows = await execute_query(
        """SELECT id, file_name, file_url, file_type, caption, created_at::text
           FROM patient_files
           WHERE patient_id = $1::uuid AND tenant_id = $2::uuid
           ORDER BY created_at DESC""",
        patient_id, current_user.tenant_id
    )

    return [
        PatientFileDto(
            id=str(r["id"]),
            file_name=r["file_name"],
            file_url=r["file_url"],
            file_type=r["file_type"],
            caption=r["caption"],
            created_at=r["created_at"]
        ) for r in rows
    ]
