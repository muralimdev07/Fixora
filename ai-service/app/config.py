from pathlib import Path
import os
from dotenv import load_dotenv

AI_SERVICE_ROOT = Path(__file__).resolve().parent.parent
PROJECT_ROOT = AI_SERVICE_ROOT.parent
BACKEND_ENV_PATH = PROJECT_ROOT / "backend" / ".env"
LOCAL_ENV_PATH = AI_SERVICE_ROOT / ".env"

# Reuse existing backend/.env securely so secrets/API keys are never duplicated.
if BACKEND_ENV_PATH.exists():
    load_dotenv(BACKEND_ENV_PATH, override=False)
if LOCAL_ENV_PATH.exists():
    load_dotenv(LOCAL_ENV_PATH, override=True)


class Settings:
    port: int = int(os.getenv("AI_SERVICE_PORT", "8001"))
    db_host: str = os.getenv("DB_HOST", "127.0.0.1")
    db_port: int = int(os.getenv("DB_PORT", "3306"))
    db_user: str = os.getenv("DB_USER", "root")
    db_password: str = os.getenv("DB_PASSWORD", "")
    db_name: str = os.getenv("DB_NAME", "fixora_ai_db")

    gemini_api_key: str = os.getenv("GEMINI_API_KEY", "")
    gemini_model: str = os.getenv("GEMINI_MODEL", "gemini-2.5-flash")
    gemini_fallback_model: str = os.getenv("GEMINI_FALLBACK_MODEL", "gemini-2.5-flash-lite")
    gemini_embedding_model: str = os.getenv("GEMINI_EMBEDDING_MODEL", "gemini-embedding-001")

    chroma_dir: Path = Path(
        os.getenv("CHROMA_PERSIST_DIR", str(AI_SERVICE_ROOT / "chroma_data"))
    )
    knowledge_dir: Path = Path(
        os.getenv("KNOWLEDGE_BASE_DIR", str(AI_SERVICE_ROOT / "knowledge_base"))
    )


settings = Settings()
