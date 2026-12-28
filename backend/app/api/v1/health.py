from fastapi import APIRouter, Depends

from app.repository import Repository, get_repository
from app.schemas.availability import HealthResponse

router = APIRouter()


@router.get(
    "/health",
    response_model=HealthResponse,
    tags=["health"],
    summary="Estado del servicio",
    description="Indica si la API está arriba y si el dataset se cargó.",
)
def health(repo: Repository = Depends(get_repository)):
    loaded = repo.loaded
    return {
        "status": "ok" if loaded else "degraded",
        "dataset_loaded": loaded,
        "rows": len(repo.df) if loaded else 0,
    }
