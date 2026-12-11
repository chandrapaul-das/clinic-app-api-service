import json
from fastapi import APIRouter, Depends, HTTPException, status
from app.models.schemas import TenantConfigDto, BranchDto, FeatureFlags
from app.core.database import execute_one, execute_query, execute_statement
from app.middleware.auth import get_current_user, CurrentUser

router = APIRouter(prefix="/api/v1/tenant", tags=["Tenant Customization"])

@router.get("/config", response_model=TenantConfigDto)
async def get_tenant_config(current_user: CurrentUser = Depends(get_current_user)):
    row = await execute_one(
        "SELECT brand_name, logo_url, primary_color, secondary_color, rx_header_text, invoice_footer_text, currency_symbol, features FROM tenant_settings WHERE tenant_id = $1::uuid",
        current_user.tenant_id
    )
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tenant settings not found")

    raw_features = json.loads(row["features"]) if isinstance(row["features"], str) else row["features"]
    return TenantConfigDto(
        brand_name=row["brand_name"],
        logo_url=row["logo_url"],
        primary_color=row["primary_color"],
        secondary_color=row["secondary_color"],
        rx_header_text=row["rx_header_text"],
        invoice_footer_text=row["invoice_footer_text"],
        currency_symbol=row["currency_symbol"],
        features=FeatureFlags(**raw_features) if raw_features else FeatureFlags()
    )

@router.put("/config")
async def update_tenant_config(config: TenantConfigDto, current_user: CurrentUser = Depends(get_current_user)):
    features_json = json.dumps(config.features.model_dump())

    await execute_statement(
        """UPDATE tenant_settings
           SET brand_name = COALESCE($1, brand_name),
               logo_url = COALESCE($2, logo_url),
               primary_color = COALESCE($3, primary_color),
               secondary_color = COALESCE($4, secondary_color),
               rx_header_text = COALESCE($5, rx_header_text),
               invoice_footer_text = COALESCE($6, invoice_footer_text),
               currency_symbol = COALESCE($7, currency_symbol),
               features = COALESCE($8::jsonb, features),
               updated_at = NOW()
           WHERE tenant_id = $9::uuid""",
        config.brand_name, config.logo_url, config.primary_color, config.secondary_color,
        config.rx_header_text, config.invoice_footer_text, config.currency_symbol,
        features_json, current_user.tenant_id
    )
    return {"message": "Tenant branding and features updated successfully!"}

@router.get("/branches", response_model=list[BranchDto])
async def get_branches(current_user: CurrentUser = Depends(get_current_user)):
    rows = await execute_query(
        "SELECT id, name, code, address, phone FROM branches WHERE tenant_id = $1::uuid ORDER BY name ASC",
        current_user.tenant_id
    )
    return [BranchDto(id=str(r["id"]), name=r["name"], code=r["code"], address=r["address"], phone=r["phone"]) for r in rows]

@router.post("/branches", response_model=BranchDto, status_code=status.HTTP_201_CREATED)
async def create_branch(branch: BranchDto, current_user: CurrentUser = Depends(get_current_user)):
    row = await execute_one(
        """INSERT INTO branches (tenant_id, name, code, address, phone)
           VALUES ($1::uuid, $2, $3, $4, $5)
           RETURNING id, name, code, address, phone""",
        current_user.tenant_id, branch.name, branch.code, branch.address or "", branch.phone or ""
    )
    branch_id = str(row["id"])

    # Auto-link current user
    await execute_statement(
        "INSERT INTO user_branches (user_id, branch_id) VALUES ($1::uuid, $2::uuid) ON CONFLICT DO NOTHING",
        current_user.user_id, branch_id
    )

    return BranchDto(id=branch_id, name=row["name"], code=row["code"], address=row["address"], phone=row["phone"])
