"""Excel import/export for products. Pure functions: no database, no FastAPI."""
import io
import re
from dataclasses import dataclass, field
from decimal import Decimal, InvalidOperation
from typing import Any, Iterable

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

MAX_ROWS = 1000


class ExcelFileError(Exception):
    """The file itself is unusable (not xlsx, empty, missing columns, too big)."""


# key, header shown in the template, required, kind
COLUMNS = [
    ("sku", "SKU", True, "text"),
    ("name", "Name", True, "text"),
    ("barcode", "Barcode", False, "text"),
    ("unit", "Unit", False, "text"),
    ("cost_price", "Cost price", True, "money"),
    ("selling_price", "Selling price", True, "money"),
    ("reorder_level", "Reorder level", False, "int"),
    ("lead_time_days", "Lead time days", False, "int"),
    ("opening_stock", "Opening stock", False, "int"),
    ("description", "Description", False, "text"),
]
HEADER = {k: h for k, h, _, _ in COLUMNS}
KIND = {k: kind for k, _, _, kind in COLUMNS}
REQUIRED = [k for k, _, req, _ in COLUMNS if req]

# other names people use in their own sheets
ALIASES = {
    "sku": "sku", "product_sku": "sku", "code": "sku", "item_code": "sku",
    "name": "name", "product_name": "name", "product": "name", "item": "name",
    "barcode": "barcode", "bar_code": "barcode", "ean": "barcode",
    "unit": "unit", "uom": "unit",
    "cost_price": "cost_price", "cost": "cost_price",
    "buying_price": "cost_price", "purchase_price": "cost_price",
    "selling_price": "selling_price", "price": "selling_price",
    "sale_price": "selling_price", "sell_price": "selling_price",
    "reorder_level": "reorder_level", "reorder": "reorder_level",
    "min_stock": "reorder_level", "reorder_at": "reorder_level",
    "lead_time_days": "lead_time_days", "lead_time": "lead_time_days",
    "opening_stock": "opening_stock", "stock": "opening_stock",
    "quantity": "opening_stock", "qty": "opening_stock", "initial_stock": "opening_stock",
    "description": "description", "notes": "description",
}


@dataclass
class ParsedRow:
    row: int                                  # Excel row number (header is row 1)
    data: dict[str, Any] = field(default_factory=dict)
    errors: list[str] = field(default_factory=list)


# ---------------------------------------------------------------- cell cleaning
def _norm_header(v: Any) -> str:
    return re.sub(r"[^a-z0-9]+", "_", str(v or "").strip().lower()).strip("_")


def _text(v: Any) -> str | None:
    if v is None:
        return None
    if isinstance(v, float) and v.is_integer():
        return str(int(v))                    # Excel gives 12345.0 for a number cell
    s = str(v).strip()
    return s or None


def _dec(v: Any) -> Decimal | None:
    if v is None:
        return None
    if isinstance(v, bool):
        raise ValueError("not a number")
    try:
        if isinstance(v, (int, float)):
            d = Decimal(str(v))
        else:
            s = str(v).strip().replace(",", "")
            if s == "":
                return None
            d = Decimal(s)
    except InvalidOperation:
        raise ValueError("not a number")
    if not d.is_finite():
        raise ValueError("not a number")
    return d


def _int(v: Any) -> int | None:
    d = _dec(v)
    if d is None:
        return None
    if d != d.to_integral_value():
        raise ValueError("not a whole number")
    return int(d)


# ---------------------------------------------------------------- read
def parse_workbook(content: bytes) -> list[ParsedRow]:
    try:
        wb = load_workbook(io.BytesIO(content), read_only=True, data_only=True)
    except Exception as exc:
        raise ExcelFileError("Could not read the file. Upload a valid .xlsx file.") from exc

    try:
        ws = wb["Products"] if "Products" in wb.sheetnames else wb.worksheets[0]
        rows = ws.iter_rows(values_only=True)
        header = next(rows, None)
        if not header:
            raise ExcelFileError("The sheet is empty.")

        col_of: dict[int, str] = {}
        for i, h in enumerate(header):
            key = ALIASES.get(_norm_header(h))
            if key and key not in col_of.values():
                col_of[i] = key
        missing = [HEADER[k] for k in REQUIRED if k not in col_of.values()]
        if missing:
            raise ExcelFileError("Missing required column(s): " + ", ".join(missing))

        out: list[ParsedRow] = []
        for n, raw in enumerate(rows, start=2):
            if raw is None or all(c is None or str(c).strip() == "" for c in raw):
                continue                                   # blank line
            if len(out) >= MAX_ROWS:
                raise ExcelFileError(f"Too many rows. The limit is {MAX_ROWS} products per file.")

            pr = ParsedRow(row=n)
            for idx, key in col_of.items():
                cell = raw[idx] if idx < len(raw) else None
                try:
                    kind = KIND[key]
                    val = _text(cell) if kind == "text" else _dec(cell) if kind == "money" else _int(cell)
                except ValueError:
                    pr.errors.append(f"{HEADER[key]}: invalid value '{cell}'")
                    continue
                if val is None and key in REQUIRED:
                    pr.errors.append(f"{HEADER[key]} is required")
                pr.data[key] = val
            out.append(pr)

        if not out:
            raise ExcelFileError("No product rows found under the header.")
        return out
    finally:
        wb.close()


# ---------------------------------------------------------------- write
_HEAD_FONT = Font(bold=True, color="FFFFFF")
_HEAD_FILL = PatternFill("solid", fgColor="EA580C")


def _style_header(ws, count: int) -> None:
    for c in range(1, count + 1):
        cell = ws.cell(row=1, column=c)
        cell.font, cell.fill = _HEAD_FONT, _HEAD_FILL
        cell.alignment = Alignment(vertical="center")
        ws.column_dimensions[get_column_letter(c)].width = 18
    ws.freeze_panes = "A2"


def _to_bytes(wb: Workbook) -> bytes:
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def build_template() -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Products"
    ws.append([h for _, h, _, _ in COLUMNS])
    _style_header(ws, len(COLUMNS))
    # SKU and barcode as TEXT, so Excel keeps leading zeros and long numbers intact
    for key in ("sku", "barcode"):
        col = [k for k, *_ in COLUMNS].index(key) + 1
        for r in range(2, MAX_ROWS + 2):
            ws.cell(row=r, column=col).number_format = "@"

    info = wb.create_sheet("Instructions")
    for line in [
        ["How to fill the Products sheet"],
        [""],
        ["Required columns", "SKU, Name, Cost price, Selling price"],
        ["Optional columns", "Barcode, Unit, Reorder level, Lead time days, Opening stock, Description"],
        ["Barcode", "Leave empty and the system generates one"],
        ["Opening stock", "Goes to the branch you choose when you upload"],
        ["Existing SKU", "Skipped, never changed. Use Receive stock to add stock to existing products"],
        ["Limit", f"{MAX_ROWS} products per file"],
        [""],
        ["Example row", "MILK-1L | Milk 1L | 6001234567890 | pcs | 40 | 55 | 10 | 7 | 24 | Fresh milk"],
    ]:
        info.append(line)
    info["A1"].font = Font(bold=True, size=13)
    info.column_dimensions["A"].width = 20
    info.column_dimensions["B"].width = 90
    return _to_bytes(wb)


EXPORT_HEADERS = ["SKU", "Name", "Barcode", "Unit", "Cost price", "Selling price",
                  "Reorder level", "Lead time days", "Stock", "Status", "Description"]
EXPORT_KEYS = ["sku", "name", "barcode", "unit", "cost_price", "selling_price",
               "reorder_level", "lead_time_days", "stock", "status", "description"]


def build_export(rows: Iterable[dict]) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Products"
    ws.append(EXPORT_HEADERS)
    _style_header(ws, len(EXPORT_HEADERS))
    for r, row in enumerate(rows, start=2):
        for c, key in enumerate(EXPORT_KEYS, start=1):
            cell = ws.cell(row=r, column=c, value=row.get(key))
            if isinstance(cell.value, str):
                cell.data_type = "s"      # text like "=cmd()" must never become a formula
            if key in ("sku", "barcode"):
                cell.number_format = "@"
    return _to_bytes(wb)