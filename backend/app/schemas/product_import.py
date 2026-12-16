from typing import Literal

from pydantic import BaseModel


class ImportRowResult(BaseModel):
    row: int
    sku: str | None = None
    name: str | None = None
    status: Literal["ok", "created", "skipped", "error"]   # ok = ready (dry run only)
    message: str | None = None


class ImportResult(BaseModel):
    dry_run: bool
    total_rows: int
    created: int          # dry run: how many WOULD be created
    skipped: int
    errors: int
    rows: list[ImportRowResult]