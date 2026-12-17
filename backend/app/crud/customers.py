"""
Customer crud layer: customers, balances and the credit summary.

Balances are company-wide: a customer's debt is the unpaid balance of all
completed sales in every branch (the same number create_sale checks against
the credit limit). Everything is calculated from sales; no extra table.
"""
import re
import uuid
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import Optional

from sqlalchemy import and_, case, distinct, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import BadRequestError, ConflictError, ForbiddenError, NotFoundError
from app.crud.activity_logs import add_activity, diff
from app.models.customers import Customer
from app.models.sales import Sale, SaleStatus
from app.schemas.customers import (
    AgingBucket, CustomerCreate, CustomerListItem, CustomerRead,
    CustomerSummary, CustomerUpdate, CustomerWithBalance,
)

ZERO = Decimal("0")
ET = timezone(timedelta(hours=3))                    # Ethiopia, no daylight saving
# Role values allowed to change credit limits and deactivate customers.
# Must match the values of UserModel.role. Change this set if yours are named differently.
MANAGER_ROLES = {"super_admin", "branch_admin"}

AGING_LABELS = [
    ("current", "Not due yet"),
    ("d1_30", "1-30 days overdue"),
    ("d31_60", "31-60 days overdue"),
    ("d61_90", "61-90 days overdue"),
    ("d90_plus", "Over 90 days"),
]


# ---------------------------------------------------------------- helpers
def today_et() -> date:
    return datetime.now(ET).date()


def is_manager(actor) -> bool:
    role = getattr(getattr(actor, "role", None), "value", getattr(actor, "role", None))
    return str(role or "").lower() in MANAGER_ROLES


def normalize_name(name: str) -> str:
    return re.sub(r"\s+", " ", name or "").strip()


def normalize_phone(phone: Optional[str]) -> Optional[str]:
    """'+251 911-22 33 44' -> '0911223344'. Empty -> None. Anything else -> error."""
    if phone is None:
        return None
    digits = re.sub(r"\D", "", phone)
    if not digits:
        return None
    if digits.startswith("251") and len(digits) == 12:
        digits = "0" + digits[3:]
    elif len(digits) == 9 and digits[0] in "79":
        digits = "0" + digits
    if len(digits) != 10 or digits[0] != "0":
        raise BadRequestError(
            "Enter a valid phone number, for example 0911223344", code="invalid_phone"
        )
    return digits


def _open_sales():
    """Conditions: sales that still carry a debt."""
    return [
        Sale.customer_id.is_not(None),
        Sale.status == SaleStatus.COMPLETED,
        Sale.balance_due > 0,
    ]


def _available(limit: Decimal, outstanding: Decimal) -> Decimal:
    return max(limit - outstanding, ZERO)


async def _phone_owner(db: AsyncSession, phone: str, exclude: Optional[uuid.UUID] = None):
    stmt = select(Customer.name).where(Customer.phone == phone)
    if exclude:
        stmt = stmt.where(Customer.id != exclude)
    return (await db.execute(stmt)).scalars().first()


# ---------------------------------------------------------------- reads
async def get_customer_or_404(db: AsyncSession, customer_id: uuid.UUID) -> Customer:
    c = await db.get(Customer, customer_id)
    if not c:
        raise NotFoundError("Customer not found", code="customer_not_found")
    return c


async def get_outstanding(db: AsyncSession, customer_id: uuid.UUID) -> Decimal:
    """What the customer owes: unpaid balance of all completed sales. Used by create_sale."""
    return (
        await db.execute(
            select(func.coalesce(func.sum(Sale.balance_due), 0)).where(
                Sale.customer_id == customer_id, Sale.status == SaleStatus.COMPLETED
            )
        )
    ).scalar_one()


def _balances_subquery(today: date):
    """One row per customer that owes something."""
    overdue = case(
        (and_(Sale.due_date.is_not(None), Sale.due_date < today), Sale.balance_due),
        else_=0,
    )
    return (
        select(
            Sale.customer_id.label("customer_id"),
            func.sum(Sale.balance_due).label("outstanding"),
            func.sum(overdue).label("overdue"),
            func.count().label("open_sales"),
            func.min(Sale.due_date).label("oldest_due"),
        )
        .where(*_open_sales())
        .group_by(Sale.customer_id)
        .subquery()
    )


async def list_customers(
    db: AsyncSession, *, search: Optional[str], status: str, has_debt: bool,
    overdue_only: bool, sort: str, skip: int, limit: int,
) -> tuple[list[CustomerListItem], int]:
    today = today_et()
    bal = _balances_subquery(today)
    outstanding = func.coalesce(bal.c.outstanding, 0)
    overdue = func.coalesce(bal.c.overdue, 0)

    filters = []
    if search and search.strip():
        term = search.strip()
        compact = re.sub(r"[\s\-]", "", term)
        filters.append(or_(Customer.name.ilike(f"%{term}%"), Customer.phone.ilike(f"%{compact}%")))
    if status == "active":
        filters.append(Customer.is_active.is_(True))
    elif status == "inactive":
        filters.append(Customer.is_active.is_(False))
    if has_debt:
        filters.append(outstanding > 0)
    if overdue_only:
        filters.append(overdue > 0)

    order = {
        "name": [Customer.name],
        "debt": [outstanding.desc(), Customer.name],
        "overdue": [overdue.desc(), Customer.name],
        "newest": [Customer.created_at.desc()],
    }[sort]

    total = (
        await db.execute(
            select(func.count()).select_from(Customer)
            .outerjoin(bal, bal.c.customer_id == Customer.id).where(*filters)
        )
    ).scalar_one()

    rows = (
        await db.execute(
            select(
                Customer, outstanding.label("outstanding"), overdue.label("overdue"),
                func.coalesce(bal.c.open_sales, 0).label("open_sales"),
                bal.c.oldest_due.label("oldest_due"),
            )
            .outerjoin(bal, bal.c.customer_id == Customer.id)
            .where(*filters).order_by(*order).offset(skip).limit(min(limit, 200))
        )
    ).all()

    items = [
        CustomerListItem(
            id=c.id, name=c.name, phone=c.phone, credit_limit=c.credit_limit,
            is_active=c.is_active, created_at=c.created_at,
            outstanding=out, overdue_amount=over, open_sales=int(n), oldest_due_date=oldest,
            available_credit=_available(c.credit_limit, out),
        )
        for c, out, over, n, oldest in rows
    ]
    return items, total


async def get_customer_detail(db: AsyncSession, customer_id: uuid.UUID) -> CustomerWithBalance:
    c = await get_customer_or_404(db, customer_id)
    today = today_et()
    out, over, n, oldest = (
        await db.execute(
            select(
                func.coalesce(func.sum(Sale.balance_due), 0),
                func.coalesce(func.sum(case(
                    (and_(Sale.due_date.is_not(None), Sale.due_date < today), Sale.balance_due),
                    else_=0)), 0),
                func.count(), func.min(Sale.due_date),
            ).where(*_open_sales(), Sale.customer_id == customer_id)
        )
    ).one()
    lifetime, count = (
        await db.execute(
            select(func.coalesce(func.sum(Sale.total), 0), func.count()).where(
                Sale.customer_id == customer_id, Sale.status == SaleStatus.COMPLETED)
        )
    ).one()
    return CustomerWithBalance(
        id=c.id, name=c.name, phone=c.phone, credit_limit=c.credit_limit,
        is_active=c.is_active, created_at=c.created_at,
        outstanding=out, overdue_amount=over, open_sales=int(n), oldest_due_date=oldest,
        available_credit=_available(c.credit_limit, out),
        lifetime_sales=lifetime, sales_count=int(count),
    )


async def get_summary(db: AsyncSession) -> CustomerSummary:
    today = today_et()
    conds = {
        "current": or_(Sale.due_date.is_(None), Sale.due_date >= today),
        "d1_30": and_(Sale.due_date < today, Sale.due_date >= today - timedelta(days=30)),
        "d31_60": and_(Sale.due_date < today - timedelta(days=30),
                       Sale.due_date >= today - timedelta(days=60)),
        "d61_90": and_(Sale.due_date < today - timedelta(days=60),
                       Sale.due_date >= today - timedelta(days=90)),
        "d90_plus": Sale.due_date < today - timedelta(days=90),
    }
    cols = []
    for key, cond in conds.items():
        cols.append(func.coalesce(func.sum(case((cond, Sale.balance_due), else_=0)), 0).label(f"{key}_amt"))
        cols.append(func.count().filter(cond).label(f"{key}_cnt"))
    row = (await db.execute(select(*cols).where(*_open_sales()))).one()._mapping

    aging = [
        AgingBucket(key=k, label=label, amount=row[f"{k}_amt"], count=row[f"{k}_cnt"])
        for k, label in AGING_LABELS
    ]
    debtors = (
        await db.execute(select(func.count(distinct(Sale.customer_id))).where(*_open_sales()))
    ).scalar_one()
    overdue_customers = (
        await db.execute(
            select(func.count(distinct(Sale.customer_id)))
            .where(*_open_sales(), Sale.due_date.is_not(None), Sale.due_date < today)
        )
    ).scalar_one()
    customers = (
        await db.execute(select(func.count()).select_from(Customer).where(Customer.is_active.is_(True)))
    ).scalar_one()

    return CustomerSummary(
        customers=customers, debtors=debtors,
        total_outstanding=sum((b.amount for b in aging), 0.0),
        overdue_amount=sum((b.amount for b in aging if b.key != "current"), 0.0),
        overdue_customers=overdue_customers, aging=aging,
    )


# ---------------------------------------------------------------- writes
async def create_customer(db: AsyncSession, data: CustomerCreate, *, actor, device) -> Customer:
    name = normalize_name(data.name)
    if not name:
        raise BadRequestError("Name is required", code="invalid_name")
    phone = normalize_phone(data.phone)
    if data.credit_limit > 0 and not is_manager(actor):
        raise ForbiddenError("Only a manager can set a credit limit", code="manager_required")
    if phone and (owner := await _phone_owner(db, phone)):
        raise ConflictError(f"This phone number already belongs to {owner}", code="phone_taken")

    c = Customer(name=name, phone=phone, credit_limit=data.credit_limit)
    db.add(c)
    try:
        await db.flush()
        add_activity(
            db, action="customer.created", actor=actor, entity_type="customer",
            entity_id=c.id, description=f"Created customer {c.name}", device=device,
        )
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise ConflictError("This phone number is already used", code="phone_taken")
    await db.refresh(c)
    return c


async def update_customer(
    db: AsyncSession, customer_id: uuid.UUID, data: CustomerUpdate, *, actor, device
) -> Customer:
    c = await get_customer_or_404(db, customer_id)
    update_data = data.model_dump(exclude_unset=True)

    if ("credit_limit" in update_data or "is_active" in update_data) and not is_manager(actor):
        raise ForbiddenError(
            "Only a manager can change the credit limit or deactivate a customer",
            code="manager_required",
        )
    if "name" in update_data:
        update_data["name"] = normalize_name(update_data["name"])
        if not update_data["name"]:
            raise BadRequestError("Name is required", code="invalid_name")
    if "phone" in update_data:
        update_data["phone"] = normalize_phone(update_data["phone"])
        if update_data["phone"] and (owner := await _phone_owner(db, update_data["phone"], exclude=c.id)):
            raise ConflictError(f"This phone number already belongs to {owner}", code="phone_taken")

    changes = diff(c, update_data)            # BEFORE applying, while old values exist
    for key, value in update_data.items():
        setattr(c, key, value)

    if changes:
        add_activity(
            db, action="customer.updated", actor=actor, entity_type="customer",
            entity_id=c.id, description=f"Updated customer {c.name}",
            changes=changes, device=device,
        )
        if "credit_limit" in changes:         # sensitive: its own searchable log row
            add_activity(
                db, action="customer.credit_limit_changed", actor=actor,
                entity_type="customer", entity_id=c.id,
                description=f"Credit limit changed for {c.name}",
                changes={"credit_limit": changes["credit_limit"]}, device=device,
            )
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise ConflictError("This phone number is already used", code="phone_taken")
    await db.refresh(c)
    return c