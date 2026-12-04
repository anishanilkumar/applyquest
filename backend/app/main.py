from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.core.config import settings
from app.core.scheduler import start_scheduler, stop_scheduler
from app.api.v1.api import api_router
from app.db import base  # noqa


@asynccontextmanager
async def lifespan(app: FastAPI):
    start_scheduler()
    yield
    stop_scheduler()


app = FastAPI(
    title=settings.PROJECT_NAME,
    openapi_url=f"{settings.API_V1_STR}/openapi.json",
    lifespan=lifespan,
    # FastAPI's built-in OpenTelemetry, off: nothing here collects it, and
    # OpenTelemetry is only installed because mcp needs it. Left on, FastAPI
    # 0.165 calls opentelemetry-api 1.46's get_logger with arguments that are
    # now keyword-only, and every request fails with a 500.
    telemetry={"tracing": False, "metrics": False, "logs": False, "operation_spans": False},
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "https://applyquest.anishsheela.com",
    ],
    allow_origin_regex=r"moz-extension://.*",
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(api_router, prefix=settings.API_V1_STR)
