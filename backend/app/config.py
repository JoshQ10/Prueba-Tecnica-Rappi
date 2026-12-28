"""Configuración de la aplicación, leída de variables de entorno (o de `.env`)."""

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", extra="ignore")

    app_name: str = "Rappi Store Availability API"
    anthropic_api_key: str | None = None
    llm_model: str = "claude-opus-5-6"
    # Effort del modelo en el chat: low | medium | high | xhigh | max
    llm_effort: str = "medium"
    # Fallback del lado del servidor si el modelo rechaza la petición
    llm_fallbacks: bool = True
    llm_max_tool_iterations: int = 8
    cors_origins: str = "http://localhost:5173"
    cors_origin_regex: str | None = None
    data_path: Path = Path("data/availability.parquet")
    raw_data_dir: Path = BACKEND_DIR.parent / "Archivo"

    @property
    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    def resolved_data_path(self) -> Path:
        path = Path(self.data_path)
        return path if path.is_absolute() else BACKEND_DIR / path


@lru_cache
def get_settings() -> Settings:
    return Settings()
