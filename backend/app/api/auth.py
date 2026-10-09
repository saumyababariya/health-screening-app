from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session
from app.db.database import get_db
from app.models import User, AuditLog
from app.schemas.auth import LoginRequest, LoginResponse
from app.core import security
import datetime

router = APIRouter(prefix="/auth", tags=["auth"])

@router.post("/login", response_model=LoginResponse)
def login(login_data: LoginRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.username == login_data.username).first()
    if not user or not security.verify_password(login_data.password, user.password_hash):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid username or password")
    
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="User is inactive")
        
    access_token = security.create_access_token(
        data={"user_id": user.user_id, "username": user.username, "role": user.role}
    )
    
    # Audit log
    audit = AuditLog(
        user_id=user.user_id,
        action="LOGIN",
        timestamp=datetime.datetime.utcnow(),
        details="User logged in"
    )
    db.add(audit)
    db.commit()
    
    return LoginResponse(
        access_token=access_token,
        token_type="bearer",
        user={
            "user_id": user.user_id,
            "name": user.name,
            "username": user.username,
            "role": user.role
        }
    )
