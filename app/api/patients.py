import json
from fastapi import APIRouter, Depends, HTTPException, Query, status
from app.models.schemas import PatientDto, CreatePatientRequest, CaseDto, AppointmentDto, PaymentDto, PrescriptionDto, LabOrderDto, PatientFileDto, MedicationDto
from app.core.database import execute_one, execute_query, execute_statement
from app.core.utils import generate_pt_code
from app.middleware.auth import get_current_user, CurrentUser

router = APIRouter(prefix="/api/v1/patients", tags=["Patient Directory"])

@router.get("/search", response_model=list[PatientDto])
async def search_patients(q: str = Query(..., min_length=1), current_user: CurrentUser = Depends(get_current_user)):
    search_term = f"%{q.strip()}%"
    rows = await execute_query(
        """SELECT p.id, p.pt_code, p.name, p.phone, p.age, p.sex, p.allergies, p.medical_history,
                  MAX(a.scheduled_at)::text AS last_visit,
                  COUNT(a.id)::int AS total_appointments
           FROM patients p
           LEFT JOIN appointments a ON a.patient_id = p.id
           WHERE p.tenant_id = $1::uuid AND (p.name ILIKE $2 OR p.phone ILIKE $2 OR p.pt_code ILIKE $2)
           GROUP BY p.id
           ORDER BY
              CASE
                 WHEN LOWER(p.phone) = LOWER($3) THEN 1
                 WHEN LOWER(p.pt_code) = LOWER($3) THEN 2
                 WHEN LOWER(p.name) = LOWER($3) THEN 3
                 WHEN LOWER(p.phone) LIKE LOWER($4) THEN 4
                 WHEN LOWER(p.name) LIKE LOWER($4) THEN 5
                 ELSE 6
              END,
              MAX(a.scheduled_at) DESC NULLS LAST
           LIMIT 50""",
        current_user.tenant_id, search_term, q.strip(), f"{q.strip()}%"
    )
    return [
        PatientDto(
            id=str(r["id"]),
            pt_code=r["pt_code"],
            name=r["name"],
            phone=r["phone"],
            age=r["age"],
            sex=r["sex"],
            allergies=r["allergies"],
            medical_history=r["medical_history"],
            last_visit=r["last_visit"],
            total_appointments=r["total_appointments"]
        ) for r in rows
    ]

@router.post("/", response_model=dict, status_code=status.HTTP_201_CREATED)
async def create_patient(req: CreatePatientRequest, current_user: CurrentUser = Depends(get_current_user)):
    # Check existing by phone
    existing = await execute_one(
        "SELECT id, pt_code, name, phone, age, sex, allergies, medical_history FROM patients WHERE tenant_id = $1::uuid AND phone = $2 LIMIT 1",
        current_user.tenant_id, req.phone.strip()
    )
    if existing:
        return {
            "isExisting": True,
            "patient": PatientDto(
                id=str(existing["id"]),
                pt_code=existing["pt_code"],
                name=existing["name"],
                phone=existing["phone"],
                age=existing["age"],
                sex=existing["sex"],
                allergies=existing["allergies"],
                medical_history=existing["medical_history"]
            )
        }

    pt_code = await generate_pt_code(current_user.tenant_id)
    branch_id = req.primaryBranchId if req.primaryBranchId else None

    row = await execute_one(
        """INSERT INTO patients (tenant_id, primary_branch_id, pt_code, name, phone, age, sex, allergies, medical_history)
           VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9)
           RETURNING id, pt_code, name, phone, age, sex, allergies, medical_history""",
        current_user.tenant_id, branch_id, pt_code, req.name.strip(), req.phone.strip(),
        req.age, req.sex.lower() if req.sex else None, req.allergies or "", req.medicalHistory or ""
    )

    return {
        "isExisting": False,
        "patient": PatientDto(
            id=str(row["id"]),
            pt_code=row["pt_code"],
            name=row["name"],
            phone=row["phone"],
            age=row["age"],
            sex=row["sex"],
            allergies=row["allergies"],
            medical_history=row["medical_history"]
        )
    }

@router.get("/{id}/dossier")
async def get_patient_dossier(id: str, current_user: CurrentUser = Depends(get_current_user)):
    patient_row = await execute_one(
        "SELECT id, pt_code, name, phone, age, sex, allergies, medical_history FROM patients WHERE id = $1::uuid AND tenant_id = $2::uuid",
        id, current_user.tenant_id
    )
    if not patient_row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Patient profile not found")

    cases_rows = await execute_query(
        "SELECT id, title, notes, total_cost::float, status, created_at::text FROM cases WHERE patient_id = $1::uuid AND tenant_id = $2::uuid ORDER BY created_at DESC",
        id, current_user.tenant_id
    )

    appts_rows = await execute_query(
        """SELECT a.id, a.case_id, a.treatment, a.scheduled_at::text, a.duration_minutes, a.notes, a.status, b.name as branch_name
           FROM appointments a
           JOIN branches b ON b.id = a.branch_id
           WHERE a.patient_id = $1::uuid AND a.tenant_id = $2::uuid
           ORDER BY a.scheduled_at DESC""",
        id, current_user.tenant_id
    )

    payments_rows = await execute_query(
        """SELECT p.id, p.case_id, p.receipt_no, p.amount::float, p.mode, p.notes, p.created_at::text, u.name as recorded_by
           FROM payments p
           LEFT JOIN users u ON u.id = p.recorded_by_user_id
           WHERE p.patient_id = $1::uuid AND p.tenant_id = $2::uuid
           ORDER BY p.created_at DESC""",
        id, current_user.tenant_id
    )

    rx_rows = await execute_query(
        """SELECT pr.id, pr.diagnosis, pr.medications, pr.created_at::text, u.name as doctor_name
           FROM prescriptions pr
           LEFT JOIN users u ON u.id = pr.doctor_id
           WHERE pr.patient_id = $1::uuid AND pr.tenant_id = $2::uuid
           ORDER BY pr.created_at DESC""",
        id, current_user.tenant_id
    )

    lab_rows = await execute_query(
        """SELECT lo.id, lo.order_no, lo.item_type, lo.shade, lo.lab_name, lo.due_date::text, lo.status, lo.notes
           FROM lab_orders lo
           WHERE lo.patient_id = $1::uuid AND lo.tenant_id = $2::uuid
           ORDER BY lo.created_at DESC""",
        id, current_user.tenant_id
    )

    files_rows = await execute_query(
        """SELECT pf.id, pf.file_name, pf.file_url, pf.file_type, pf.caption, pf.created_at::text
           FROM patient_files pf
           WHERE pf.patient_id = $1::uuid AND pf.tenant_id = $2::uuid
           ORDER BY pf.created_at DESC""",
        id, current_user.tenant_id
    )

    return {
        "patient": PatientDto(
            id=str(patient_row["id"]),
            pt_code=patient_row["pt_code"],
            name=patient_row["name"],
            phone=patient_row["phone"],
            age=patient_row["age"],
            sex=patient_row["sex"],
            allergies=patient_row["allergies"],
            medical_history=patient_row["medical_history"]
        ),
        "cases": [CaseDto(id=str(c["id"]), title=c["title"], notes=c["notes"], total_cost=c["total_cost"], status=c["status"], created_at=c["created_at"]) for c in cases_rows],
        "appointments": [
            AppointmentDto(
                id=str(a["id"]),
                case_id=str(a["case_id"]) if a["case_id"] else None,
                treatment=a["treatment"],
                scheduled_at=a["scheduled_at"],
                duration_minutes=a["duration_minutes"],
                notes=a["notes"],
                status=a["status"],
                patient_id=id,
                patient_name=patient_row["name"],
                patient_phone=patient_row["phone"],
                branch_id="",
                branch_name=a["branch_name"]
            ) for a in appts_rows
        ],
        "payments": [
            PaymentDto(
                id=str(p["id"]),
                case_id=str(p["case_id"]) if p["case_id"] else None,
                receipt_no=p["receipt_no"],
                amount=p["amount"],
                mode=p["mode"],
                notes=p["notes"],
                created_at=p["created_at"],
                recorded_by=p["recorded_by"]
            ) for p in payments_rows
        ],
        "prescriptions": [
            PrescriptionDto(
                id=str(pr["id"]),
                diagnosis=pr["diagnosis"],
                medications=[MedicationDto(**m) for m in (json.loads(pr["medications"]) if isinstance(pr["medications"], str) else pr["medications"])],
                created_at=pr["created_at"],
                doctor_name=pr["doctor_name"]
            ) for pr in rx_rows
        ],
        "labOrders": [
            LabOrderDto(
                id=str(l["id"]),
                order_no=l["order_no"],
                item_type=l["item_type"],
                shade=l["shade"],
                lab_name=l["lab_name"],
                due_date=l["due_date"],
                status=l["status"],
                notes=l["notes"]
            ) for l in lab_rows
        ],
        "files": [
            PatientFileDto(
                id=str(f["id"]),
                file_name=f["file_name"],
                file_url=f["file_url"],
                file_type=f["file_type"],
                caption=f["caption"],
                created_at=f["created_at"]
            ) for f in files_rows
        ]
    }
