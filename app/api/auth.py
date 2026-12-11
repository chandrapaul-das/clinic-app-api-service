import json
import random
from fastapi import APIRouter, HTTPException, Depends, status
from app.models.schemas import RegisterTenantRequest, LoginRequest, AuthResponse, UserDto, TenantConfigDto, BranchDto, FeatureFlags
from app.core.security import get_password_hash, verify_password, create_access_token
from app.core.database import get_pool, execute_one, execute_query
from app.middleware.auth import get_current_user, CurrentUser

router = APIRouter(prefix="/api/v1/auth", tags=["Auth & Tenant Setup"])

@router.post("/register-tenant", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
async def register_tenant(req: RegisterTenantRequest):
    pool = await get_pool()
    async with pool.acquire() as conn:
        async with conn.transaction():
            # 1. Generate Slug
            slug = req.brandName.lower().replace(" ", "-") + "-" + str(random.randint(1000, 9999))

            tenant_row = await conn.fetchrow(
                "INSERT INTO tenants (name, slug) VALUES ($1, $2) RETURNING id",
                req.brandName, slug
            )
            tenant_id = str(tenant_row["id"])

            # 2. Tenant Settings
            default_features = req.features.model_dump() if req.features else FeatureFlags().model_dump()
            await conn.execute(
                """INSERT INTO tenant_settings (tenant_id, brand_name, primary_color, secondary_color, features)
                   VALUES ($1::uuid, $2, $3, $4, $5::jsonb)""",
                tenant_id, req.brandName, req.primaryColor or "#0D9488", req.secondaryColor or "#0284C7", json.dumps(default_features)
            )

            # 3. Owner Role
            role_row = await conn.fetchrow(
                """INSERT INTO roles (tenant_id, name, is_system, permissions)
                   VALUES ($1::uuid, 'Tenant Owner', true, $2::jsonb) RETURNING id""",
                tenant_id, json.dumps(["*"])
            )
            role_id = str(role_row["id"])

            # 4. Primary Branch
            branch_code = req.branchCode or "MAIN"
            branch_row = await conn.fetchrow(
                """INSERT INTO branches (tenant_id, name, code)
                   VALUES ($1::uuid, $2, $3) RETURNING id""",
                tenant_id, req.branchName or "Main Clinic", branch_code
            )
            branch_id = str(branch_row["id"])

            # 5. Admin User
            hashed_pwd = get_password_hash(req.password)
            user_row = await conn.fetchrow(
                """INSERT INTO users (tenant_id, name, phone, email, password_hash, role_id)
                   VALUES ($1::uuid, $2, $3, $4, $5, $6::uuid) RETURNING id, name, email, phone""",
                tenant_id, req.name, req.phone, req.email, hashed_pwd, role_id
            )
            user_id = str(user_row["id"])

            # Link User to Branch
            await conn.execute(
                "INSERT INTO user_branches (user_id, branch_id) VALUES ($1::uuid, $2::uuid)",
                user_id, branch_id
            )

            # Update Owner Reference
            await conn.execute(
                "UPDATE tenants SET owner_user_id = $1::uuid WHERE id = $2::uuid",
                user_id, tenant_id
            )

            permissions = ["*"]
            token = create_access_token({
                "user_id": user_id,
                "tenant_id": tenant_id,
                "role": "Tenant Owner",
                "permissions": permissions,
                "email": req.email
            })

            return AuthResponse(
                token=token,
                user=UserDto(
                    id=user_id,
                    name=req.name,
                    email=req.email,
                    phone=req.phone,
                    role="Tenant Owner",
                    permissions=permissions
                ),
                tenant=TenantConfigDto(
                    brand_name=req.brandName,
                    primary_color=req.primaryColor or "#0D9488",
                    secondary_color=req.secondaryColor or "#0284C7",
                    features=FeatureFlags(**default_features)
                ),
                branches=[BranchDto(id=branch_id, name=req.branchName or "Main Clinic", code=branch_code)],
                primaryBranchId=branch_id
            )

@router.post("/login", response_model=AuthResponse)
async def login(req: LoginRequest):
    user_row = await execute_one(
        """SELECT u.id, u.tenant_id, u.name, u.email, u.phone, u.password_hash, r.name as role_name, r.permissions
           FROM users u
           LEFT JOIN roles r ON r.id = u.role_id
           WHERE u.email = $1 OR u.phone = $1 OR u.name = $1 LIMIT 1""",
        req.identifier
    )

    if not user_row or not verify_password(req.password, user_row["password_hash"]):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid credentials")

    user_id = str(user_row["id"])
    tenant_id = str(user_row["tenant_id"])
    permissions = json.loads(user_row["permissions"]) if user_row["permissions"] else []

    # Fetch Tenant Settings
    settings_row = await execute_one(
        "SELECT brand_name, logo_url, primary_color, secondary_color, rx_header_text, invoice_footer_text, currency_symbol, features FROM tenant_settings WHERE tenant_id = $1::uuid",
        tenant_id
    )

    # Fetch Accessible Branches
    branches_rows = await execute_query(
        """SELECT b.id, b.name, b.code, b.address, b.phone FROM branches b
           JOIN user_branches ub ON ub.branch_id = b.id
           WHERE ub.user_id = $1::uuid""",
        user_id
    )

    token = create_access_token({
        "user_id": user_id,
        "tenant_id": tenant_id,
        "role": user_row["role_name"] or "User",
        "permissions": permissions,
        "email": user_row["email"]
    })

    tenant_settings = TenantConfigDto()
    if settings_row:
        raw_features = json.loads(settings_row["features"]) if isinstance(settings_row["features"], str) else settings_row["features"]
        tenant_settings = TenantConfigDto(
            brand_name=settings_row["brand_name"],
            logo_url=settings_row["logo_url"],
            primary_color=settings_row["primary_color"],
            secondary_color=settings_row["secondary_color"],
            rx_header_text=settings_row["rx_header_text"],
            invoice_footer_text=settings_row["invoice_footer_text"],
            currency_symbol=settings_row["currency_symbol"],
            features=FeatureFlags(**raw_features) if raw_features else FeatureFlags()
        )

    branches_list = [BranchDto(id=str(b["id"]), name=b["name"], code=b["code"], address=b["address"], phone=b["phone"]) for b in branches_rows]

    return AuthResponse(
        token=token,
        user=UserDto(
            id=user_id,
            name=user_row["name"],
            email=user_row["email"],
            phone=user_row["phone"],
            role=user_row["role_name"] or "User",
            permissions=permissions
        ),
        tenant=tenant_settings,
        branches=branches_list,
        primaryBranchId=branches_list[0].id if branches_list else None
    )

@router.get("/me", response_model=AuthResponse)
async def get_me(current_user: CurrentUser = Depends(get_current_user)):
    user_row = await execute_one(
        """SELECT u.id, u.tenant_id, u.name, u.email, u.phone, r.name as role_name, r.permissions
           FROM users u
           LEFT JOIN roles r ON r.id = u.role_id
           WHERE u.id = $1::uuid""",
        current_user.user_id
    )

    settings_row = await execute_one(
        "SELECT brand_name, logo_url, primary_color, secondary_color, rx_header_text, invoice_footer_text, currency_symbol, features FROM tenant_settings WHERE tenant_id = $1::uuid",
        current_user.tenant_id
    )

    branches_rows = await execute_query(
        """SELECT b.id, b.name, b.code, b.address, b.phone FROM branches b
           JOIN user_branches ub ON ub.branch_id = b.id
           WHERE ub.user_id = $1::uuid""",
        current_user.user_id
    )

    permissions = json.loads(user_row["permissions"]) if user_row and user_row["permissions"] else []

    tenant_settings = TenantConfigDto()
    if settings_row:
        raw_features = json.loads(settings_row["features"]) if isinstance(settings_row["features"], str) else settings_row["features"]
        tenant_settings = TenantConfigDto(
            brand_name=settings_row["brand_name"],
            logo_url=settings_row["logo_url"],
            primary_color=settings_row["primary_color"],
            secondary_color=settings_row["secondary_color"],
            rx_header_text=settings_row["rx_header_text"],
            invoice_footer_text=settings_row["invoice_footer_text"],
            currency_symbol=settings_row["currency_symbol"],
            features=FeatureFlags(**raw_features) if raw_features else FeatureFlags()
        )

    branches_list = [BranchDto(id=str(b["id"]), name=b["name"], code=b["code"], address=b["address"], phone=b["phone"]) for b in branches_rows]

    return AuthResponse(
        token="",
        user=UserDto(
            id=current_user.user_id,
            name=user_row["name"] if user_row else "User",
            email=current_user.email,
            phone=user_row["phone"] if user_row else "",
            role=current_user.role,
            permissions=permissions
        ),
        tenant=tenant_settings,
        branches=branches_list,
        primaryBranchId=branches_list[0].id if branches_list else None
    )
