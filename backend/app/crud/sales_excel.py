"""
Sales Excel crud layer.
Export: reads sales with their filters. Import: HISTORY ONLY, so stock is NOT changed.
Each sale is its own transaction: one bad sale never blocks the others.
"""
import logging
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from typing import NamedTuple, Optional

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestError
from app.crud.activity_logs import add_activity, jsonable
from app.crud.sales import _method_summary, _payment_status
from app.models.branches import BranchModel
from app.models.customers import Customer
from app.models.payment_methods import PaymentMethod
from app.models.products import Product
from app.models.sales import Payment, Sale, SaleItem, SaleStatus
from app.models.users import UserModel
from app.schemas.sales_import import SaleImportResult, SaleImportRow
from app.services.sales_excel import ET, ParsedLine

log = logging.getLogger(__name__)
ZERO = Decimal("0")
CENT = Decimal("0.01")
EXPORT_LIMIT = 20000


# ====================================================================== export
def parse_range(date_from: Optional[str], date_to: Optional[str]):
    """
    The frontend sends the window the page is showing (window_start / window_end).
    Date-only values cover the whole day. Everything is Ethiopian time.
    Returns (start, end_exclusive).
    """
    def one(value: Optional[str], is_end: bool) -> Optional[datetime]:
        if not value:
            return None
        s = value.strip()
        try:
            dt = datetime.fromisoformat(s)
        except ValueError:
            raise BadRequestError("Invalid date", code="invalid_date")
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=ET)
        if is_end:
            dt += timedelta(days=1) if len(s) <= 10 else timedelta(microseconds=1)
        return dt

    return one(date_from, False), one(date_to, True)


async def export_data(
    db: AsyncSession, *, branch_id, start, end, status, payment_status,
    method: Optional[str], created_by, search: Optional[str],
) -> tuple[list[dict], list[dict]]:
    lines = (
        select(
            SaleItem.sale_id.label("sale_id"),
            func.count().label("lines"),
            func.sum(SaleItem.quantity).label("units"),
            func.sum(SaleItem.unit_cost * SaleItem.quantity).label("cost"),
        )
        .group_by(SaleItem.sale_id)
        .subquery()
    )
    stmt = (
        select(
            Sale,
            UserModel.full_name.label("staff"),
            Customer.name.label("customer"),
            BranchModel.name.label("branch"),
            lines.c.lines, lines.c.units, lines.c.cost,
        )
        .join(UserModel, UserModel.id == Sale.created_by, isouter=True)
        .join(Customer, Customer.id == Sale.customer_id, isouter=True)
        .join(BranchModel, BranchModel.id == Sale.branch_id, isouter=True)
        .join(lines, lines.c.sale_id == Sale.id, isouter=True)
        .order_by(Sale.created_at.desc())
        .limit(EXPORT_LIMIT + 1)
    )
    if branch_id:
        stmt = stmt.where(Sale.branch_id == branch_id)
    if start:
        stmt = stmt.where(Sale.created_at >= start)
    if end:
        stmt = stmt.where(Sale.created_at < end)
    if status:
        stmt = stmt.where(Sale.status == status)
    if payment_status:
        stmt = stmt.where(Sale.payment_status == payment_status)
    if created_by:
        stmt = stmt.where(Sale.created_by == created_by)
    if method:
        stmt = stmt.where(Sale.id.in_(select(Payment.sale_id).where(Payment.method == method.lower())))
    if search:
        stmt = stmt.where(Sale.sale_number.ilike(f"%{search.strip()}%"))

    found = (await db.execute(stmt)).all()
    if len(found) > EXPORT_LIMIT:
        raise BadRequestError(
            f"Too many sales to export (more than {EXPORT_LIMIT}). Choose a shorter period.",
            code="export_too_large",
        )

    sales: list[dict] = []
    for sale, staff, customer, branch, n_lines, units, cost in found:
        voided = sale.status == SaleStatus.VOIDED
        cost = cost or ZERO
        sales.append({
            "sale_number": sale.sale_number,
            "date": sale.created_at.astimezone(ET).replace(tzinfo=None),
            "branch": branch, "staff": staff, "customer": customer or "Walk-in",
            "lines": n_lines or 0, "units": int(units or 0),
            "subtotal": sale.subtotal, "discount": sale.discount, "total": sale.total,
            "paid": sale.amount_paid, "balance_due": sale.balance_due,
            "due_date": sale.due_date, "cost": cost,
            "profit": None if voided else sale.total - cost,
            "payment_status": getattr(sale.payment_status, "value", sale.payment_status),
            "payment_method": sale.payment_method,
            "status": getattr(sale.status, "value", sale.status),
        })

    ids = [row[0].id for row in found]
    items: list[dict] = []
    for i in range(0, len(ids), 1000):
        chunk = ids[i:i + 1000]
        rows = (
            await db.execute(
                select(Sale.sale_number, Product.sku, Product.name, SaleItem.quantity,
                       SaleItem.unit_price, SaleItem.unit_cost, SaleItem.line_total)
                .join(Sale, Sale.id == SaleItem.sale_id)
                .join(Product, Product.id == SaleItem.product_id)
                .where(SaleItem.sale_id.in_(chunk))
                .order_by(Sale.created_at.desc(), Sale.sale_number)
            )
        ).all()
        items.extend(
            {"sale_number": n, "sku": sku, "product": name, "quantity": q,
             "unit_price": up, "unit_cost": uc, "line_total": lt}
            for n, sku, name, q, up, uc, lt in rows
        )
    return sales, items


# ====================================================================== import
class _Prod(NamedTuple):
    id: uuid.UUID
    price: Decimal
    cost: Decimal


class _Ctx(NamedTuple):
    products: dict          # lower sku -> _Prod
    methods: dict           # lower code -> (id, code)
    customers: dict         # lower name -> [ids]


def _draft(group: list[ParsedLine], ctx: _Ctx) -> tuple[Optional[dict], list[str]]:
    """Validate ONE sale (all its lines). Returns (draft, errors)."""
    errors = [f"Row {ln.row}: {e}" for ln in group for e in ln.errors]
    first = group[0]
    d = first.data

    number = (d.get("sale_number") or "").strip()
    if len(number) > 40:
        errors.append("Sale number is longer than 40 characters")

    when = d.get("date")
    if when is None:
        errors.append(f"Row {first.row}: Date is required on the first line of the sale")
    elif when > datetime.now(timezone.utc) + timedelta(days=1):
        errors.append(f"Row {first.row}: Date is in the future")

    items = []
    for ln in group:
        sku, qty = ln.data.get("sku"), ln.data.get("quantity")
        if not sku or qty is None:
            continue                                   # already reported as a row error
        prod = ctx.products.get(sku)
        if not prod:
            errors.append(f"Row {ln.row}: SKU not found: {sku.upper()}")
            continue
        if qty <= 0:
            errors.append(f"Row {ln.row}: Quantity must be greater than 0")
            continue
        price = ln.data.get("unit_price")
        cost = ln.data.get("unit_cost")
        price = prod.price if price is None else price
        cost = prod.cost if cost is None else cost
        if price < 0 or cost < 0:
            errors.append(f"Row {ln.row}: Price and cost cannot be negative")
            continue
        items.append((prod.id, qty, price, cost, (price * qty).quantize(CENT)))
    if errors:
        return None, errors

    subtotal = sum((i[4] for i in items), ZERO)
    discount = d.get("discount") or ZERO
    if discount < 0 or discount > subtotal:
        return None, [f"Row {first.row}: Discount must be between 0 and the subtotal ({subtotal})"]
    total = subtotal - discount

    paid = d.get("paid")
    paid = total if paid is None else paid
    if paid < 0 or paid > total:
        return None, [f"Row {first.row}: Paid must be between 0 and the total ({total})"]
    balance = total - paid

    method = None
    if paid > 0:
        code = d.get("payment_method") or "cash"
        method = ctx.methods.get(code)
        if not method:
            return None, [f"Row {first.row}: Payment method not found: {code}"]

    customer_id = None
    name = d.get("customer")
    if name:
        found = ctx.customers.get(name, [])
        if not found:
            return None, [f"Row {first.row}: Customer not found: {name}. Register the customer first"]
        if len(found) > 1:
            return None, [f"Row {first.row}: More than one customer is named {name}"]
        customer_id = found[0]
    if balance > 0 and not customer_id:
        return None, [f"Row {first.row}: A customer is required when the sale is not fully paid"]

    return {
        "number": number.upper(), "when": when, "items": items, "subtotal": subtotal,
        "discount": discount, "total": total, "paid": paid, "balance": balance,
        "method": method, "customer_id": customer_id,
        "due_date": d.get("due_date").date() if (balance > 0 and d.get("due_date")) else None,
        "note": d.get("note"),
    }, []


async def run_sales_import(
    db: AsyncSession, lines: list[ParsedLine], *,
    branch_id: Optional[uuid.UUID], dry_run: bool, actor, device,
) -> SaleImportResult:
    if not branch_id:
        raise BadRequestError("Choose a branch", code="branch_required")
    if await db.get(BranchModel, branch_id) is None:
        raise BadRequestError("Branch not found", code="branch_not_found")

    # group the lines by sale number (compared in lower case)
    groups: dict[str, list[ParsedLine]] = {}
    for ln in lines:
        key = (ln.data.get("sale_number") or "").strip().lower()
        groups.setdefault(key, []).append(ln)

    # ---- plain values only: ORM objects would expire after the first commit
    skus = {ln.data["sku"] for ln in lines if ln.data.get("sku")}
    names = {ln.data["customer"] for ln in lines if ln.data.get("customer")}
    keys = {k for k in groups if k}

    products = {}
    if skus:
        for pid, sku, price, cost in (await db.execute(
            select(Product.id, Product.sku, Product.selling_price, Product.cost_price)
            .where(func.lower(Product.sku).in_(skus))
        )).all():
            products[sku.lower()] = _Prod(pid, price, cost)

    methods = {
        code.lower(): (mid, code)
        for mid, code in (await db.execute(select(PaymentMethod.id, PaymentMethod.code))).all()
    }

    customers: dict[str, list] = {}
    if names:
        for cid, cname in (await db.execute(
            select(Customer.id, Customer.name).where(func.lower(Customer.name).in_(names))
        )).all():
            customers.setdefault(cname.lower(), []).append(cid)

    existing = set()
    if keys:
        existing = set((await db.execute(
            select(func.lower(Sale.sale_number)).where(func.lower(Sale.sale_number).in_(keys))
        )).scalars().all())

    ctx = _Ctx(products, methods, customers)
    actor_id = actor.id if actor else None
    results: list[SaleImportRow] = []

    for key, group in groups.items():
        first = group[0]
        number = (first.data.get("sale_number") or "").strip() or None
        base = dict(row=first.row, sale_number=number.upper() if number else None, lines=len(group))

        if key in existing:
            results.append(SaleImportRow(**base, status="skipped", message="Sale number already exists"))
            continue

        draft, errors = _draft(group, ctx)
        if errors:
            results.append(SaleImportRow(**base, status="error", message="; ".join(errors)))
            continue
        total = float(draft["total"])

        if dry_run:
            results.append(SaleImportRow(**base, total=total, status="ok"))
            continue

        try:
            paid, balance, method = draft["paid"], draft["balance"], draft["method"]
            sale = Sale(
                sale_number=draft["number"], branch_id=branch_id,
                customer_id=draft["customer_id"], status=SaleStatus.COMPLETED,
                payment_status=_payment_status(draft["total"], paid),
                payment_method=_method_summary({method[1]} if method else set(), balance),
                note="Imported from Excel" + (f": {draft['note']}" if draft["note"] else ""),
                subtotal=draft["subtotal"], discount=draft["discount"], total=draft["total"],
                amount_paid=paid, balance_due=balance, due_date=draft["due_date"],
                created_by=actor_id, created_at=draft["when"],
            )
            for pid, qty, price, cost, line_total in draft["items"]:
                sale.items.append(SaleItem(
                    product_id=pid, quantity=qty, unit_price=price,
                    unit_cost=cost, line_total=line_total,
                ))
            if method:
                sale.payments.append(Payment(
                    payment_method_id=method[0], method=method[1], amount=paid,
                    note="Imported from Excel", received_by=actor_id, created_at=draft["when"],
                ))
            db.add(sale)
            await db.flush()
            add_activity(
                db, action="sale.imported", actor=actor, branch_id=branch_id,
                entity_type="sale", entity_id=sale.id,
                description=f"Imported sale {sale.sale_number} from Excel (stock not changed)",
                meta={"total": jsonable(draft["total"]), "paid": jsonable(paid),
                      "balance_due": jsonable(balance), "lines": len(draft["items"])},
                device=device,
            )
            await db.commit()
            results.append(SaleImportRow(**base, total=total, status="created"))
        except IntegrityError:
            await db.rollback()
            results.append(SaleImportRow(**base, status="error", message="Sale number already exists"))
        except Exception:
            await db.rollback()
            log.exception("Sales import failed on row %s", first.row)
            results.append(SaleImportRow(**base, status="error", message="Unexpected error"))
        finally:
            if actor is not None:
                await db.refresh(actor)      # commit/rollback expire it; the next sale needs actor.id

    count = lambda *s: sum(1 for r in results if r.status in s)
    return SaleImportResult(
        dry_run=dry_run, total_sales=len(results),
        created=count("ok", "created"), skipped=count("skipped"), errors=count("error"),
        rows=sorted(results, key=lambda r: r.row),
    )