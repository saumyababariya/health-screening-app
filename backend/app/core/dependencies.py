from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
import jwt
from sqlalchemy.orm import Session
from app.db.database import get_db
from app.models import User
from app.core import security

security_scheme = HTTPBearer()

def get_current_user(credentials: HTTPAuthorizationCredentials = Depends(security_scheme), db: Session = Depends(get_db)) -> User:
    token = credentials.credentials
    try:
        payload = jwt.decode(token, security.get_secret_key(), algorithms=[security.ALGORITHM])
        user_id = payload.get("user_id")
        if user_id is None:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid authentication credentials")
    except jwt.PyJWTError:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid authentication credentials")
        
    user = db.query(User).filter(User.user_id == user_id).first()
    if user is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid authentication credentials")
    if not user.is_active:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Inactive user")
        
    return user

def require_asha(current_user: User = Depends(get_current_user)) -> User:
    if current_user.role != "ASHA":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not an ASHA worker")
    return current_user
    
def require_supervisor(current_user: User = Depends(get_current_user)) -> User:
    if current_user.role != "SUPERVISOR":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not a supervisor")
    return current_user
