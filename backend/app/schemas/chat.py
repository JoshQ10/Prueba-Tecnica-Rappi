from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1, max_length=8000)


class ChatContext(BaseModel):
    start: datetime | None = None
    end: datetime | None = None


class ChatRequest(BaseModel):
    messages: list[ChatMessage] = Field(
        min_length=1, max_length=50, description="Historial completo; el último debe ser del usuario"
    )
    context: ChatContext | None = Field(default=None, description="Filtros activos del dashboard")

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "messages": [{"role": "user", "content": "¿Cuál fue la peor caída del 10 de febrero?"}],
                "context": {"start": "2026-02-01T06:11:20-05:00", "end": "2026-02-11T15:00:00-05:00"},
            }
        }
    )


class ChartPoint(BaseModel):
    x: str
    y: float | None


class Chart(BaseModel):
    type: Literal["line", "bar"]
    title: str
    points: list[ChartPoint]


class ChatResponse(BaseModel):
    answer: str = Field(description="Respuesta en markdown")
    tools_used: list[str]
    chart: Chart | None = None
