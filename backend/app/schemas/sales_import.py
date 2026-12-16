from typing import Literal

from pydantic import BaseModel

class SaleImportRow(BaseModel):
    row: int                                   # first Excel row of this sale
    sale_number: str | None = None
    lines: int
    total: float | None = None
    status: Literal["ok", "created", "skipped", "error"]   # ok = ready (dry run only)
    message: str | None = None


class SaleImportResult(BaseModel):
    dry_run: bool
    total_sales: int
    created: int            # dry run: how many WOULD be created
    skipped: int
    errors: int
    rows: list[SaleImportRow]