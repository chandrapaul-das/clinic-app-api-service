from datetime import datetime
from fastapi import APIRouter, Depends, HTTPException, Query, status
from app.models.schemas import AppointmentDto, CreateAppointmentRequest, AppointmentRequestDto
from app.core.database import execute_one, execute_query, execute_statement, get_pool
from app.core.utils import generate_pt_code
from app.middleware.auth import get_current_user, CurrentUser

router = APIRouter(prefix="/api/v1/appointments", tags=["Clinical Schedule"])

@router.get("/")
async def get_schedule(date: str = Query(...), branchId: str | None = None, current_user: CurrentUser = Depends(get_current_user)):
    sql = """
        SELECT a.id, a.case_id, a.treatment, a.scheduled_at::text, a.duration_minutes, a.notes, a.status,
               p.id as patient_id, p.pt_code, p.name as patient_name, p.phone as patient_phone, p.age as patient_age, p.sex as patient_sex, p.allergies,
               b.id as branch_id, b.name as branch_name,
               u.name as doctor_name
        FROM appointments a
        JOIN patients p ON p.id = a.patient_id
        JOIN branches b ON b.id = a.branch_id
        LEFT JOIN users u ON u.id = a.doctor_id
        WHERE a.tenant_id = $1::uuid AND DATE(a.scheduled_at) = $2::date
    """
    params = [current_user.tenant_id, date]

    if branchId:
        sql += " AND a.branch_id = $3::uuid"
        params.append(branchId)

    sql += " ORDER BY a.scheduled_at ASC"

    appts_rows = await execute_query(sql, *params)

    # Count badges per date
    counts_rows = await execute_query(
        """SELECT DATE(scheduled_at)::text as date_key, COUNT(*)::int as count
           FROM appointments
           WHERE tenant_id = $1::uuid
           GROUP BY DATE(scheduled_at)""",
        current_user.tenant_id
    )

    counts_map = {r["date_key"]: r["count"] for r in counts_rows}

    appts_list = [
        AppointmentDto(
            id=str(r["id"]),
            case_id=str(r["case_id"]) if r["case_id"] else None,
            treatment=r["treatment"],
            scheduled_at=r["scheduled_at"],
            duration_minutes=r["duration_minutes"],
            notes=r["notes"],
            status=r["status"],
            patient_id=str(r["patient_id"]),
            pt_code=r["pt_code"],
            patient_name=r["patient_name"],
            patient_phone=r["patient_phone"],
            patient_age=r["patient_age"],
            patient_sex=r["patient_sex"],
            allergies=r["allergies"],
            branch_id=str(r["branch_id"]),
            branch_name=r["branch_name"],
            doctor_name=r["doctor_name"]
        ) for r in appts_rows
    ]

    return {
        "appointments": appts_list,
        "counts": counts_map
    }

@router.post("/", status_code=status.HTTP_201_CREATED)
async def create_appointment(req: CreateAppointmentRequest, current_user: CurrentUser = Depends(get_current_user)):
    pool = await get_pool()
    async with pool.acquire() as conn:
        async with conn.transaction():
            # 1. Match or Create Patient
            p_row = await conn.fetchrow(
                "SELECT id, pt_code FROM patients WHERE tenant_id = $1::uuid AND phone = $2 LIMIT 1",
                current_user.tenant_id, req.phone.strip()
            )

            if p_row:
                patient_id = str(p_row["id"])
                pt_code = p_row["pt_code"]
                await conn.execute(
                    "UPDATE patients SET name = $1, age = COALESCE($2, age), sex = COALESCE($3, sex), allergies = COALESCE($4, allergies) WHERE id = $5::uuid",
                    req.name.strip(), req.age, req.sex.lower() if req.sex else None, req.allergies or "", patient_id
                )
            else:
                pt_code = await generate_pt_code(current_user.tenant_id)
                new_p = await conn.fetchrow(
                    """INSERT INTO patients (tenant_id, primary_branch_id, pt_code, name, phone, age, sex, allergies)
                       VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8) RETURNING id""",
                    current_user.tenant_id, req.branchId, pt_code, req.name.strip(), req.phone.strip(), req.age, req.sex.lower() if req.sex else None, req.allergies or ""
                )
                patient_id = str(new_p["id"])

            # 2. Case Auto-linking
            case_row = await conn.fetchrow(
                "SELECT id FROM cases WHERE tenant_id = $1::uuid AND patient_id = $2::uuid AND status = 'open' ORDER BY created_at DESC LIMIT 1",
                current_user.tenant_id, patient_id
            )

            if case_row:
                case_id = str(case_row["id"])
            else:
                new_case = await conn.fetchrow(
                    """INSERT INTO cases (tenant_id, patient_id, title, notes, total_cost, status)
                       VALUES ($1::uuid, $2::uuid, $3, '', 0.00, 'open') RETURNING id""",
                    current_user.tenant_id, patient_id, req.treatment
                )
                case_id = str(new_case["id"])

            # 3. Create Appointment
            appt_row = await conn.fetchrow(
                """INSERT INTO appointments (tenant_id, branch_id, case_id, patient_id, doctor_id, treatment, scheduled_at, duration_minutes, notes, status)
                   VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6, $7::timestamptz, $8, $9, 'scheduled')
                   RETURNING id, scheduled_at::text, treatment, status""",
                current_user.tenant_id, req.branchId, case_id, patient_id, current_user.user_id,
                req.treatment, req.scheduledAt, req.durationMinutes or 30, req.notes or ""
            )

            # Update Online Request status if provided
            if req.requestId:
                await conn.execute(
                    "UPDATE appointment_requests SET status = 'confirmed' WHERE id = $1::uuid AND tenant_id = $2::uuid",
                    req.requestId, current_user.tenant_id
                )

            return {
                "message": "Appointment scheduled successfully",
                "appointment": {
                    "id": str(appt_row["id"]),
                    "scheduledAt": appt_row["scheduled_at"],
                    "treatment": appt_row["treatment"],
                    "status": appt_row["status"]
                },
                "patientId": patient_id,
                "ptCode": pt_code,
                "caseId": case_id
            }

@router.patch("/{id}/status")
async def update_appointment_status(id: str, body: dict, current_user: CurrentUser = Depends(get_current_user)):
    status_val = body.get("status")
    notes_val = body.get("notes")

    row = await execute_one(
        """UPDATE appointments
           SET status = COALESCE($1, status),
               notes = COALESCE($2, notes)
           WHERE id = $3::uuid AND tenant_id = $4::uuid
           RETURNING id, status, notes""",
        status_val, notes_val, id, current_user.tenant_id
    )

    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Appointment not found")

    return {"id": str(row["id"]), "status": row["status"], "notes": row["notes"]}

@router.get("/requests", response_model=list[AppointmentRequestDto])
async def get_online_requests(current_user: CurrentUser = Depends(get_current_user)):
    rows = await execute_query(
        """SELECT ar.id, ar.name, ar.phone, ar.preferred_date::text, ar.timeslot, ar.status, ar.created_at::text, b.name as branch_name
           FROM appointment_requests ar
           LEFT JOIN branches b ON b.id = ar.branch_id
           WHERE ar.tenant_id = $1::uuid AND ar.status = 'awaiting_confirmation'
           ORDER BY ar.preferred_date ASC, ar.created_at DESC""",
        current_user.tenant_id
    )

    return [
        AppointmentRequestDto(
            id=str(r["id"]),
            name=r["name"],
            phone=r["phone"],
            preferred_date=r["preferred_date"],
            timeslot=r["timeslot"],
            status=r["status"],
            created_at=r["created_at"],
            branch_name=r["branch_name"]
        ) for r in rows
    ]

@router.patch("/requests/{id}/abandon")
async def abandon_request(id: str, current_user: CurrentUser = Depends(get_current_user)):
    await execute_statement(
        "UPDATE appointment_requests SET status = 'abandoned' WHERE id = $1::uuid AND tenant_id = $2::uuid",
        id, current_user.tenant_id
    )
    return {"message": "Request marked as abandoned"}
