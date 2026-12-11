from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from app.core.security import decode_access_token

security = HTTPBearer()

class CurrentUser:
    def __init__(self, user_id: str, tenant_id: str, email: str, role: str, permissions: list[str]):
        self.user_id = user_id
        self.tenant_id = tenant_id
        self.email = email
        self.role = role
        self.permissions = permissions

async def get_current_user(credentials: HTTPAuthorizationCredentials = Depends(security)) -> CurrentUser:
    token = credentials.credentials
    payload = decode_access_token(token)
    if not payload:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired session token.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return CurrentUser(
        user_id=payload.get("user_id"),
        tenant_id=payload.get("tenant_id"),
        email=payload.get("email"),
        role=payload.get("role", "User"),
        permissions=payload.get("permissions", [])
    )

def require_permission(required_perm: str):
    def permission_checker(current_user: CurrentUser = Depends(get_current_user)):
        perms = current_user.permissions
        if "*" in perms or required_perm in perms:
            return current_user
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Permission denied. Required: {required_perm}"
        )
    return permission_checker
