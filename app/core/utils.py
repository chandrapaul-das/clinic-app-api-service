from app.core.database import execute_one

async def generate_pt_code(tenant_id: str, branch_code: str = "SA") -> str:
    row = await execute_one(
        "SELECT COUNT(*)::int as total FROM patients WHERE tenant_id = $1::uuid",
        tenant_id
    )
    total = row["total"] if row else 0
    next_num = total + 1
    return f"{branch_code}-{next_num:04d}"

async def generate_receipt_no(tenant_id: str, prefix: str = "RC") -> str:
    row = await execute_one(
        "SELECT COUNT(*)::int as total FROM payments WHERE tenant_id = $1::uuid",
        tenant_id
    )
    total = row["total"] if row else 0
    next_num = total + 1
    return f"{prefix}-{next_num:05d}"

async def generate_lab_order_no(tenant_id: str, prefix: str = "LB") -> str:
    row = await execute_one(
        "SELECT COUNT(*)::int as total FROM lab_orders WHERE tenant_id = $1::uuid",
        tenant_id
    )
    total = row["total"] if row else 0
    next_num = total + 1
    return f"{prefix}-{next_num:05d}"
