import json
from fastapi import APIRouter, Depends, HTTPException, Query, status
from app.models.schemas import PrescriptionDto, CreatePrescriptionRequest, MedicationDto
from app.core.database import execute_one, execute_query
from app.middleware.auth import get_current_user, CurrentUser

router = APIRouter(prefix="/api/v1/prescriptions", tags=["Prescriptions Generator"])

@router.get("/", response_model=list[PrescriptionDto])
async def get_prescriptions(patientId: str | None = None, current_user: CurrentUser = Depends(get_current_user)):
    sql = """
        SELECT pr.id, pr.diagnosis, pr.medications, pr.created_at::text,
               p.name as patient_name, u.name as doctor_name
        FROM prescriptions pr
        JOIN patients p ON p.id = pr.patient_id
        LEFT JOIN users u ON u.id = pr.doctor_id
        WHERE pr.tenant_id = $1::uuid
    """
    params = [current_user.tenant_id]

    if patientId:
        sql += " AND pr.patient_id = $2::uuid"
        params.append(patientId)

    sql += " ORDER BY pr.created_at DESC LIMIT 100"

    rows = await execute_query(sql, *params)

    return [
        PrescriptionDto(
            id=str(r["id"]),
            diagnosis=r["diagnosis"],
            medications=[MedicationDto(**m) for m in (json.loads(r["medications"]) if isinstance(r["medications"], str) else r["medications"])],
            created_at=r["created_at"],
            patient_name=r["patient_name"],
            doctor_name=r["doctor_name"]
        ) for r in rows
    ]

@router.post("/", response_model=PrescriptionDto, status_code=status.HTTP_201_CREATED)
async def create_prescription(req: CreatePrescriptionRequest, current_user: CurrentUser = Depends(get_current_user)):
    meds_json = json.dumps([m.model_dump() for m in req.medications])

    row = await execute_one(
        """INSERT INTO prescriptions (tenant_id, patient_id, doctor_id, diagnosis, medications)
           VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5::jsonb)
           RETURNING id, diagnosis, medications, created_at::text""",
        current_user.tenant_id, req.patientId, current_user.user_id, req.diagnosis or "", meds_json
    )

    meds_list = json.loads(row["medications"]) if isinstance(row["medications"], str) else row["medications"]

    return PrescriptionDto(
        id=str(row["id"]),
        diagnosis=row["diagnosis"],
        medications=[MedicationDto(**m) for m in meds_list],
        created_at=row["created_at"]
    )
