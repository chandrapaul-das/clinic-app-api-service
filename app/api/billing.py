from fastapi import APIRouter, Depends, HTTPException, status
from app.models.schemas import RecordPaymentRequest, CaseDto, PendingDueDto, PaymentDto
from app.core.database import execute_one, execute_query, get_pool
from app.core.utils import generate_receipt_no
from app.middleware.auth import get_current_user, CurrentUser

router = APIRouter(prefix="/api/v1/billing", tags=["Financials & Billing"])

@router.post("/payments", status_code=status.HTTP_201_CREATED)
async def record_payment(req: RecordPaymentRequest, current_user: CurrentUser = Depends(get_current_user)):
    pool = await get_pool()
    async with pool.acquire() as conn:
        async with conn.transaction():
            receipt_no = await generate_receipt_no(current_user.tenant_id)

            payment_row = await conn.fetchrow(
                """INSERT INTO payments (tenant_id, branch_id, patient_id, case_id, receipt_no, amount, mode, notes, recorded_by_user_id)
                   VALUES ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7, $8, $9::uuid)
                   RETURNING id, receipt_no, amount::float, mode, created_at::text""",
                current_user.tenant_id, req.branchId, req.patientId, req.caseId if req.caseId else None,
                receipt_no, req.amount, req.mode.lower(), req.notes or "", current_user.user_id
            )

            case_summary = None
            if req.caseId:
                case_cost_row = await conn.fetchrow(
                    "SELECT total_cost::float FROM cases WHERE id = $1::uuid AND tenant_id = $2::uuid",
                    req.caseId, current_user.tenant_id
                )
                paid_sum_row = await conn.fetchrow(
                    "SELECT COALESCE(SUM(amount), 0)::float as total_paid FROM payments WHERE case_id = $1::uuid AND tenant_id = $2::uuid",
                    req.caseId, current_user.tenant_id
                )

                total_cost = case_cost_row["total_cost"] if case_cost_row else 0.0
                total_paid = paid_sum_row["total_paid"] if paid_sum_row else 0.0
                due_amount = max(0.0, total_cost - total_paid)

                case_summary = {
                    "caseId": req.caseId,
                    "totalCost": total_cost,
                    "totalPaid": total_paid,
                    "dueAmount": due_amount
                }

            return {
                "message": "Payment recorded successfully",
                "payment": {
                    "id": str(payment_row["id"]),
                    "receiptNo": payment_row["receipt_no"],
                    "amount": payment_row["amount"],
                    "mode": payment_row["mode"],
                    "createdAt": payment_row["created_at"]
                },
                "caseSummary": case_summary
            }

@router.patch("/cases/{id}", response_model=CaseDto)
async def update_case(id: str, body: dict, current_user: CurrentUser = Depends(get_current_user)):
    total_cost = body.get("totalCost")
    notes = body.get("notes")
    status_val = body.get("status")

    row = await execute_one(
        """UPDATE cases
           SET total_cost = COALESCE($1, total_cost),
               notes = COALESCE($2, notes),
               status = COALESCE($3, status)
           WHERE id = $4::uuid AND tenant_id = $5::uuid
           RETURNING id, title, notes, total_cost::float, status, created_at::text""",
        total_cost, notes, status_val, id, current_user.tenant_id
    )

    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Treatment case not found")

    return CaseDto(
        id=str(row["id"]),
        title=row["title"],
        notes=row["notes"],
        total_cost=row["total_cost"],
        status=row["status"],
        created_at=row["created_at"]
    )

@router.get("/pending-dues", response_model=list[PendingDueDto])
async def get_pending_dues(current_user: CurrentUser = Depends(get_current_user)):
    rows = await execute_query(
        """SELECT c.id as case_id, c.title as case_title, c.total_cost::float,
                  p.id as patient_id, p.pt_code, p.name as patient_name, p.phone as patient_phone,
                  COALESCE(SUM(pm.amount), 0)::float as total_paid,
                  (c.total_cost - COALESCE(SUM(pm.amount), 0))::float as balance_due
           FROM cases c
           JOIN patients p ON p.id = c.patient_id
           LEFT JOIN payments pm ON pm.case_id = c.id
           WHERE c.tenant_id = $1::uuid AND c.status = 'open'
           GROUP BY c.id, p.id
           HAVING (c.total_cost - COALESCE(SUM(pm.amount), 0)) > 0
           ORDER BY balance_due DESC""",
        current_user.tenant_id
    )

    return [
        PendingDueDto(
            case_id=str(r["case_id"]),
            case_title=r["case_title"],
            total_cost=r["total_cost"],
            patient_id=str(r["patient_id"]),
            pt_code=r["pt_code"],
            patient_name=r["patient_name"],
            patient_phone=r["patient_phone"],
            total_paid=r["total_paid"],
            balance_due=r["balance_due"]
        ) for r in rows
    ]
