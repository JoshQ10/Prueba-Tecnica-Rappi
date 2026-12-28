"""Configuración de la aplicación, leída de variables de entorno (o de `.env`)."""

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent

DEFAULT_MODELS = {"grok": "grok-4.7", "anthropic": "claude-opus-5-6"}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", extra="ignore")

    app_name: str = "Rappi Store Availability API"
    # Proveedor del chatbot: Grok (xAI) por defecto, Claude (Anthropic) opcional
    llm_provider: Literal["grok", "anthropic"] = "grok"
    grok_api_key: str | None = None
    grok_base_url: str = "https://api.grok.com/v1"
    anthropic_api_key: str | None = None
    # Vacío = modelo por defecto del proveedor (DEFAULT_MODELS)
    llm_model: str | None = None
    # Effort del modelo en el chat: low | medium | high | xhigh | max ("max" = "xhigh" en Grok)
    llm_effort: str = "medium"
    # Sólo Anthropic: fallback del lado del servidor si el modelo rechaza la petición
    llm_fallbacks: bool = True
    llm_max_tool_iterations: int = 8
    cors_origins: str = "http://localhost:5173"
    cors_origin_regex: str | None = None
    data_path: Path = Path("data/availability.parquet")
    raw_data_dir: Path = BACKEND_DIR.parent / "Archivo"

    @property
    def cors_origins_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    def resolved_model(self) -> str:
        return self.llm_model or DEFAULT_MODELS[self.llm_provider]

    def resolved_data_path(self) -> Path:
        path = Path(self.data_path)
        return path if path.is_absolute() else BACKEND_DIR / path


@lru_cache
def get_settings() -> Settings:
    return Settings()
