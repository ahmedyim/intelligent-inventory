"""Excel import/export for sales. Pure functions: no database, no FastAPI."""
import io
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta, timezone
from decimal import Decimal
from typing import Any

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Font

from app.services.product_excel import (
    ExcelFileError, _dec, _int, _norm_header, _style_header, _text, _to_bytes,
)

ET = timezone(timedelta(hours=3))     # Ethiopia, no daylight saving
MAX_LINES = 5000

# key, header in the template, required on EVERY line, kind
COLUMNS = [
    ("sale_number", "Sale number", True, "text"),
    ("date", "Date", False, "date"),                  # required on the first line of a sale
    ("sku", "SKU", True, "lower"),
    ("quantity", "Quantity", True, "int"),
    ("unit_price", "Unit price", False, "money"),     # empty = current selling price
    ("unit_cost", "Unit cost", False, "money"),       # empty = current cost price
    ("discount", "Discount", False, "money"),
    ("payment_method", "Payment method", False, "lower"),
    ("paid", "Paid", False, "money"),                 # empty = fully paid
    ("customer", "Customer", False, "lower"),
    ("due_date", "Due date", False, "date"),
    ("note", "Note", False, "text"),
]
HEADER = {k: h for k, h, _, _ in COLUMNS}
KIND = {k: kind for k, _, _, kind in COLUMNS}
REQUIRED = [k for k, _, req, _ in COLUMNS if req]

ALIASES = {
    "sale_number": "sale_number", "sale_no": "sale_number", "sale": "sale_number",
    "invoice": "sale_number", "invoice_no": "sale_number", "receipt": "sale_number",
    "receipt_no": "sale_number", "order_no": "sale_number",
    "date": "date", "sale_date": "date", "sold_at": "date", "created_at": "date",
    "sku": "sku", "product_sku": "sku", "code": "sku", "item_code": "sku",
    "quantity": "quantity", "qty": "quantity", "units": "quantity",
    "unit_price": "unit_price", "price": "unit_price", "selling_price": "unit_price",
    "unit_cost": "unit_cost", "cost": "unit_cost", "cost_price": "unit_cost",
    "discount": "discount",
    "payment_method": "payment_method", "method": "payment_method",
    "payment": "payment_method", "pay_method": "payment_method",
    "paid": "paid", "amount_paid": "paid", "paid_amount": "paid",
    "customer": "customer", "customer_name": "customer",
    "due_date": "due_date", "due": "due_date",
    "note": "note", "notes": "note",
}


@dataclass
class ParsedLine:
    row: int                                   # Excel row number (header is row 1)
    data: dict[str, Any] = field(default_factory=dict)
    errors: list[str] = field(default_factory=list)


def _when(v: Any) -> datetime | None:
    """Date cell -> timezone-aware datetime in Ethiopian time. A bare date becomes 12:00."""
    if v is None:
        return None
    if isinstance(v, datetime):
        dt = v
    elif isinstance(v, date):
        dt = datetime.combine(v, time.min)
    else:
        s = str(v).strip()
        if not s:
            return None
        dt = None
        for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d",
                    "%d/%m/%Y %H:%M", "%d/%m/%Y"):
            try:
                dt = datetime.strptime(s, fmt)
                break
            except ValueError:
                continue
        if dt is None:
            raise ValueError("not a date")
    if dt.tzinfo is None:
        if dt.time() == time.min:
            dt = dt.replace(hour=12)
        dt = dt.replace(tzinfo=ET)
    return dt


def _convert(kind: str, cell: Any) -> Any:
    if kind == "text":
        return _text(cell)
    if kind == "lower":                          # normalization: lower case
        t = _text(cell)
        return t.lower() if t else None
    if kind == "money":
        return _dec(cell)
    if kind == "int":
        return _int(cell)
    return _when(cell)


# ---------------------------------------------------------------- read
def parse_sales_workbook(content: bytes) -> list[ParsedLine]:
    try:
        wb = load_workbook(io.BytesIO(content), read_only=True, data_only=True)
    except Exception as exc:
        raise ExcelFileError("Could not read the file. Upload a valid .xlsx file.") from exc

    try:
        ws = wb["Sales"] if "Sales" in wb.sheetnames else wb.worksheets[0]
        rows = ws.iter_rows(values_only=True)
        header = next(rows, None)
        if not header:
            raise ExcelFileError("The sheet is empty.")

        col_of: dict[int, str] = {}
        for i, h in enumerate(header):
            key = ALIASES.get(_norm_header(h))   # header normalization: lower case + symbols to _
            if key and key not in col_of.values():
                col_of[i] = key
        missing = [HEADER[k] for k in REQUIRED if k not in col_of.values()]
        if missing:
            raise ExcelFileError("Missing required column(s): " + ", ".join(missing))

        out: list[ParsedLine] = []
        for n, raw in enumerate(rows, start=2):
            if raw is None or all(c is None or str(c).strip() == "" for c in raw):
                continue
            if len(out) >= MAX_LINES:
                raise ExcelFileError(f"Too many rows. The limit is {MAX_LINES} lines per file.")

            pl = ParsedLine(row=n)
            for idx, key in col_of.items():
                cell = raw[idx] if idx < len(raw) else None
                try:
                    val = _convert(KIND[key], cell)
                except ValueError:
                    pl.errors.append(f"{HEADER[key]}: invalid value '{cell}'")
                    continue
                if val is None and key in REQUIRED:
                    pl.errors.append(f"{HEADER[key]} is required")
                pl.data[key] = val
            out.append(pl)

        if not out:
            raise ExcelFileError("No sale rows found under the header.")
        return out
    finally:
        wb.close()


# ---------------------------------------------------------------- template
def build_sales_template() -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Sales"
    ws.append([h for _, h, _, _ in COLUMNS])
    _style_header(ws, len(COLUMNS))
    ws.append(["S-1001", "2026-11-02 10:30", "MILK-1L", 2, 60, 48, 0, "cash", None, None, None, "Counter sale"])
    ws.append(["S-1001", None, "BREAD-WH", 3, 25, 18])                      # 2nd line of the same sale
    ws.append(["S-1002", "2026-11-03", "FLOUR-5KG", 4, 500, 420, 0, "telebirr", 1000, "Abebe", "2026-12-03", "Part paid, rest on credit"])
    for r in range(2, MAX_LINES + 2):
        ws.cell(row=r, column=1).number_format = "@"
        ws.cell(row=r, column=3).number_format = "@"

    info = wb.create_sheet("Instructions")
    for line in [
        ["How to fill the Sales sheet"],
        [""],
        ["One row = one product line", "A sale with 3 products has 3 rows with the same Sale number"],
        ["Required on every row", "Sale number, SKU, Quantity"],
        ["Required on the first row of a sale", "Date (2026-11-02 or 02/11/2026, Ethiopian time)"],
        ["Sale-level columns", "Date, Discount, Payment method, Paid, Customer, Due date, Note are read from the FIRST row of each sale"],
        ["Unit price / Unit cost", "Empty = the product's current selling price / cost price"],
        ["Paid", "Empty = fully paid. Less than the total = credit: Customer is then required"],
        ["Payment method", "cash, telebirr, cbe, dashen, boa... (any case). Must exist in Payment methods"],
        ["Customer", "Must already be registered (any case)"],
        ["Capital letters", "Do not matter: headers, SKU, payment method and customer are compared in lower case"],
        ["Stock", "NOT changed. This imports sales history for reports only"],
        ["Existing sale number", "Skipped, never changed"],
        ["Limit", f"{MAX_LINES} lines per file"],
    ]:
        info.append(line)
    info["A1"].font = Font(bold=True, size=13)
    info.column_dimensions["A"].width = 36
    info.column_dimensions["B"].width = 100
    return _to_bytes(wb)


# ---------------------------------------------------------------- export
SALES_HEADERS = ["Sale number", "Date", "Branch", "Staff", "Customer", "Lines", "Units",
                 "Subtotal", "Discount", "Total", "Paid", "Balance due", "Due date",
                 "Cost", "Profit", "Payment status", "Payment method", "Status"]
SALES_KEYS = ["sale_number", "date", "branch", "staff", "customer", "lines", "units",
              "subtotal", "discount", "total", "paid", "balance_due", "due_date",
              "cost", "profit", "payment_status", "payment_method", "status"]
MONEY_KEYS = {"subtotal", "discount", "total", "paid", "balance_due", "cost", "profit"}

ITEM_HEADERS = ["Sale number", "SKU", "Product", "Quantity", "Unit price", "Unit cost", "Line total"]
ITEM_KEYS = ["sale_number", "sku", "product", "quantity", "unit_price", "unit_cost", "line_total"]


def _fill(ws, headers: list[str], keys: list[str], rows: list[dict]) -> None:
    ws.append(headers)
    _style_header(ws, len(headers))
    for r, row in enumerate(rows, start=2):
        for c, key in enumerate(keys, start=1):
            val = row.get(key)
            if isinstance(val, Decimal):
                val = float(val)
            cell = ws.cell(row=r, column=c, value=val)
            if isinstance(cell.value, str):
                cell.data_type = "s"             # text like "=cmd()" must never become a formula
            if key in MONEY_KEYS or key in ("unit_price", "unit_cost", "line_total"):
                cell.number_format = "#,##0.00"
            elif key == "date":
                cell.number_format = "yyyy-mm-dd hh:mm"
            elif key == "due_date":
                cell.number_format = "yyyy-mm-dd"


def build_sales_export(sales: list[dict], items: list[dict]) -> bytes:
    wb = Workbook()
    ws = wb.active
    ws.title = "Sales"
    _fill(ws, SALES_HEADERS, SALES_KEYS, sales)
    _fill(wb.create_sheet("Items"), ITEM_HEADERS, ITEM_KEYS, items)
    return _to_bytes(wb)