from pathlib import Path
import os
from sqlalchemy import create_engine
from sqlalchemy.orm import declarative_base, sessionmaker

# Anchor to backend/ directory reliably so the same database file is used
# regardless of the working directory from which Uvicorn, Python, or tests are launched.
BACKEND_DIR = Path(__file__).resolve().parents[2]

raw_db_url = os.getenv(
    "DATABASE_URL",
    "sqlite:///./health_screening.db"
)

if raw_db_url.startswith("sqlite:///./"):
    rel_path = raw_db_url[len("sqlite:///./"):]
    db_file = (BACKEND_DIR / rel_path).resolve()
    SQLALCHEMY_DATABASE_URL = f"sqlite:///{db_file.as_posix()}"
elif raw_db_url.startswith("sqlite:///") and not raw_db_url.startswith("sqlite:////") and not (len(raw_db_url) > 11 and raw_db_url[10] == ":"):
    rel_path = raw_db_url[len("sqlite:///"):]
    db_file = (BACKEND_DIR / rel_path).resolve()
    SQLALCHEMY_DATABASE_URL = f"sqlite:///{db_file.as_posix()}"
else:
    SQLALCHEMY_DATABASE_URL = raw_db_url

# SQLite requires check_same_thread=False; other engines ignore this kwarg
# so we only pass it for SQLite connections.
_connect_args = {"check_same_thread": False} if SQLALCHEMY_DATABASE_URL.startswith("sqlite") else {}

engine = create_engine(SQLALCHEMY_DATABASE_URL, connect_args=_connect_args)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

Base = declarative_base()


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
