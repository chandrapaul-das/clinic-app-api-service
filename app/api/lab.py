from fastapi import APIRouter, Depends, HTTPException, Query, status
from app.models.schemas import LabOrderDto, CreateLabOrderRequest
from app.core.database import execute_one, execute_query, execute_statement
from app.core.utils import generate_lab_order_no
from app.middleware.auth import get_current_user, CurrentUser

router = APIRouter(prefix="/api/v1/lab-orders", tags=["Dental Lab Orders"])

@router.get("/", response_model=list[LabOrderDto])
async def get_lab_orders(status: str | None = None, branchId: str | None = None, current_user: CurrentUser = Depends(get_current_user)):
    sql = """
        SELECT lo.id, lo.order_no, lo.item_type, lo.shade, lo.lab_name, lo.due_date::text, lo.status, lo.notes,
               p.name as patient_name, b.name as branch_name
        FROM lab_orders lo
        JOIN patients p ON p.id = lo.patient_id
        JOIN branches b ON b.id = lo.branch_id
        WHERE lo.tenant_id = $1::uuid
    """
    params = [current_user.tenant_id]

    if status:
        sql += f" AND lo.status = ${len(params) + 1}"
        params.append(status)

    if branchId:
        sql += f" AND lo.branch_id = ${len(params) + 1}::uuid"
        params.append(branchId)

    sql += " ORDER BY lo.due_date ASC NULLS LAST, lo.created_at DESC"

    rows = await execute_query(sql, *params)

    return [
        LabOrderDto(
            id=str(r["id"]),
            order_no=r["order_no"],
            item_type=r["item_type"],
            shade=r["shade"],
            lab_name=r["lab_name"],
            due_date=r["due_date"],
            status=r["status"],
            notes=r["notes"],
            patient_name=r["patient_name"],
            branch_name=r["branch_name"]
        ) for r in rows
    ]

@router.post("/", response_model=LabOrderDto, status_code=status.HTTP_201_CREATED)
async def create_lab_order(req: CreateLabOrderRequest, current_user: CurrentUser = Depends(get_current_user)):
    order_no = await generate_lab_order_no(current_user.tenant_id)

    row = await execute_one(
        """INSERT INTO lab_orders (tenant_id, branch_id, patient_id, order_no, item_type, shade, lab_name, due_date, status, notes)
           VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8::date, 'at_lab', $9)
           RETURNING id, order_no, item_type, shade, lab_name, due_date::text, status, notes""",
        current_user.tenant_id, req.branchId, req.patientId, order_no, req.itemType,
        req.shade or "", req.labName or "", req.dueDate, req.notes or ""
    )

    return LabOrderDto(
        id=str(row["id"]),
        order_no=row["order_no"],
        item_type=row["item_type"],
        shade=row["shade"],
        lab_name=row["lab_name"],
        due_date=row["due_date"],
        status=row["status"],
        notes=row["notes"]
    )

@router.patch("/{id}/status")
async def update_lab_order_status(id: str, body: dict, current_user: CurrentUser = Depends(get_current_user)):
    status_val = body.get("status")
    notes_val = body.get("notes")

    row = await execute_one(
        """UPDATE lab_orders
           SET status = COALESCE($1, status),
               notes = COALESCE($2, notes)
           WHERE id = $3::uuid AND tenant_id = $4::uuid
           RETURNING id, order_no, status, notes""",
        status_val, notes_val, id, current_user.tenant_id
    )

    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Lab order not found")

    return {"id": str(row["id"]), "orderNo": row["order_no"], "status": row["status"], "notes": row["notes"]}
