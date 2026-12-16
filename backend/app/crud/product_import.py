"""
Product import/export crud layer.
Import = validate every row, then create each valid product with create_product.
That gives unique checks, auto barcode, opening stock, average cost and
activity logs with no duplicated business rules. Each product is its own
transaction, so one bad row never blocks the others.
"""
import logging
import uuid
from typing import Optional

from pydantic import ValidationError
from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestError, ConflictError, NotFoundError
from app.crud import products as products_crud
from app.crud.products import _normalize_barcode, _normalize_sku
from app.models.branches import BranchModel
from app.models.inventory import Inventory
from app.models.products import Product
from app.schemas.product_import import ImportResult, ImportRowResult
from app.schemas.products import ProductCreate
from app.services.product_excel import ParsedRow

log = logging.getLogger(__name__)


def _pydantic_messages(exc: ValidationError) -> list[str]:
    return [f"{'.'.join(str(x) for x in e['loc'])}: {e['msg']}" for e in exc.errors()]


async def run_import(
    db: AsyncSession,
    parsed: list[ParsedRow],
    *,
    branch_id: Optional[uuid.UUID],
    dry_run: bool,
    actor,
    device,
) -> ImportResult:
    # ---- opening stock needs a branch
    if any((p.data.get("opening_stock") or 0) > 0 for p in parsed):
        if not branch_id:
            raise BadRequestError("Choose a branch for the opening stock", code="branch_required")
        if await db.get(BranchModel, branch_id) is None:
            raise BadRequestError("Branch not found", code="branch_not_found")

    results: dict[int, ImportRowResult] = {}
    candidates: list[tuple[ParsedRow, ProductCreate, str, Optional[str]]] = []
    seen_sku: dict[str, int] = {}
    seen_barcode: dict[str, int] = {}

    # ---- 1) validate each row on its own
    for p in parsed:
        sku = _normalize_sku(p.data.get("sku"))
        barcode = _normalize_barcode(p.data.get("barcode"))
        errors = list(p.errors)
        obj = None

        qty = p.data.get("opening_stock") or 0
        if qty < 0:
            errors.append("Opening stock cannot be negative")

        if sku:
            if sku in seen_sku:
                errors.append(f"Duplicate SKU in the file (also on row {seen_sku[sku]})")
            else:
                seen_sku[sku] = p.row
        if barcode:
            if barcode in seen_barcode:
                errors.append(f"Duplicate barcode in the file (also on row {seen_barcode[barcode]})")
            else:
                seen_barcode[barcode] = p.row

        if not errors:
            payload = {k: v for k, v in p.data.items() if k != "opening_stock" and v is not None}
            if qty > 0:
                payload["initial_stock"] = {"branch_id": branch_id, "quantity": qty}
            try:
                obj = ProductCreate(**payload)
            except ValidationError as exc:
                errors.extend(_pydantic_messages(exc))

        if errors:
            results[p.row] = ImportRowResult(
                row=p.row, sku=p.data.get("sku"), name=p.data.get("name"),
                status="error", message="; ".join(errors),
            )
        else:
            candidates.append((p, obj, sku, barcode))

    # ---- 2) one query: which SKUs and barcodes already exist?
    skus = [c[2] for c in candidates]
    barcodes = [c[3] for c in candidates if c[3]]
    existing = []
    if candidates:
        existing = (
            await db.execute(
                select(Product.sku, Product.barcode).where(
                    or_(Product.sku.in_(skus), Product.barcode.in_(barcodes))
                )
            )
        ).all()
    sku_in_db = {s for s, _ in existing}
    barcode_owner = {b: s for s, b in existing if b}

    ready: list[tuple[ParsedRow, ProductCreate]] = []
    for p, obj, sku, barcode in candidates:
        base = dict(row=p.row, sku=sku, name=p.data.get("name"))
        if sku in sku_in_db:
            results[p.row] = ImportRowResult(**base, status="skipped", message="SKU already exists")
        elif barcode and barcode in barcode_owner:
            results[p.row] = ImportRowResult(
                **base, status="error", message=f"Barcode already used by {barcode_owner[barcode]}"
            )
        else:
            ready.append((p, obj))

    # ---- 3) create (or just report, in a dry run)
    for p, obj in ready:
        base = dict(row=p.row, sku=_normalize_sku(p.data.get("sku")), name=p.data.get("name"))
        if dry_run:
            results[p.row] = ImportRowResult(**base, status="ok")
            continue
        try:
            await products_crud.create_product(db, obj, actor=actor, device=device)
            results[p.row] = ImportRowResult(**base, status="created")
        except (BadRequestError, ConflictError, NotFoundError) as exc:
            results[p.row] = ImportRowResult(**base, status="error", message=str(exc))
        except Exception:
            log.exception("Import failed on row %s", p.row)
            results[p.row] = ImportRowResult(**base, status="error", message="Unexpected error")
        if actor is not None:
            # create_product commits; reload the user so the next row can read actor.id
            # (needed when the session uses expire_on_commit=True, harmless otherwise)
            await db.refresh(actor)

    rows = [results[k] for k in sorted(results)]
    count = lambda *s: sum(1 for r in rows if r.status in s)
    return ImportResult(
        dry_run=dry_run,
        total_rows=len(rows),
        created=count("ok", "created"),
        skipped=count("skipped"),
        errors=count("error"),
        rows=rows,
    )


async def export_rows(
    db: AsyncSession, *, branch_id: Optional[uuid.UUID], is_active: Optional[bool]
) -> list[dict]:
    on = Inventory.product_id == Product.id
    if branch_id:
        on = and_(on, Inventory.branch_id == branch_id)
    stock = func.coalesce(func.sum(Inventory.quantity), 0)

    stmt = select(Product, stock).outerjoin(Inventory, on).group_by(Product.id).order_by(Product.name)
    if is_active is not None:
        stmt = stmt.where(Product.is_active.is_(is_active))

    return [
        {
            "sku": p.sku, "name": p.name, "barcode": p.barcode, "unit": p.unit,
            "cost_price": p.cost_price, "selling_price": p.selling_price,
            "reorder_level": p.reorder_level, "lead_time_days": p.lead_time_days,
            "stock": int(s), "status": "Active" if p.is_active else "Inactive",
            "description": p.description,
        }
        for p, s in (await db.execute(stmt)).all()
    ]