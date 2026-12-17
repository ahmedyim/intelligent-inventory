"""
Customer account crud layer: unpaid sales, statement of account, receiving payments.
"""
import uuid
from datetime import date
from decimal import Decimal
from typing import Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.core.exceptions import BadRequestError, ConflictError, NotFoundError
from app.crud.activity_logs import add_activity, jsonable
from app.crud.customers import ET, ZERO, get_customer_or_404, today_et
from app.crud.sales import _build_payment, _payment_status
from app.models.branches import BranchModel
from app.models.customers import Customer
from app.models.sales import Sale, SaleStatus
from app.schemas.customers import (
    CustomerPaymentIn, CustomerPaymentResult, OpenSaleRead, PaymentAllocation,
    StatementEntry, StatementRead,
)
from app.schemas.sales import PaymentIn

STATEMENT_LIMIT = 5000


async def list_open_sales(db: AsyncSession, customer_id: uuid.UUID) -> list[OpenSaleRead]:
    await get_customer_or_404(db, customer_id)
    today = today_et()
    rows = (
        await db.execute(
            select(Sale, BranchModel.name)
            .join(BranchModel, BranchModel.id == Sale.branch_id, isouter=True)
            .where(Sale.customer_id == customer_id, Sale.status == SaleStatus.COMPLETED,
                   Sale.balance_due > 0)
            .order_by(Sale.due_date.asc().nulls_last(), Sale.created_at.asc())
        )
    ).all()

    out = []
    for s, branch in rows:
        days = max((today - s.due_date).days, 0) if s.due_date else 0
        out.append(OpenSaleRead(
            id=s.id, sale_number=s.sale_number, created_at=s.created_at, branch_name=branch,
            due_date=s.due_date, total=s.total, amount_paid=s.amount_paid,
            balance_due=s.balance_due, overdue=days > 0, days_overdue=days,
        ))
    return out


async def get_statement(
    db: AsyncSession, customer_id: uuid.UUID, date_from: Optional[date], date_to: Optional[date]
) -> StatementRead:
    """
    Ledger: a sale adds its total to the debt, each payment reduces it, a refund adds it
    back, a voided sale removes its total. The final balance equals what the customer owes.
    """
    await get_customer_or_404(db, customer_id)
    sales = (
        await db.execute(
            select(Sale).options(selectinload(Sale.payments)).where(Sale.customer_id == customer_id)
        )
    ).scalars().all()

    raw = []   # (when, order, type, sale, description, debit, credit)
    for s in sales:
        raw.append((s.created_at, 0, "sale", s, f"Sale {s.sale_number}", s.total, ZERO))
        for p in s.payments:
            label = p.method + (f" ({p.reference})" if p.reference else "")
            if p.amount > 0:
                raw.append((p.created_at, 1, "payment", s, f"Payment - {label}", ZERO, p.amount))
            else:
                raw.append((p.created_at, 1, "refund", s, f"Refund - {p.method}", -p.amount, ZERO))
        if s.status == SaleStatus.VOIDED and s.voided_at:
            raw.append((s.voided_at, 2, "void", s, f"Sale {s.sale_number} voided", ZERO, s.total))
    raw.sort(key=lambda r: (r[0], r[1]))

    running = opening = ZERO
    entries: list[StatementEntry] = []
    for when, _, kind, s, desc, debit, credit in raw:
        day = when.astimezone(ET).date()
        if date_to and day > date_to:
            break
        running += debit - credit
        if date_from and day < date_from:
            opening = running
            continue
        entries.append(StatementEntry(
            date=when, type=kind, sale_id=s.id, reference=s.sale_number, description=desc,
            debit=debit, credit=credit, balance=running,
        ))
    if len(entries) > STATEMENT_LIMIT:
        raise BadRequestError("Too many entries. Choose a shorter period.", code="statement_too_large")

    return StatementRead(
        customer_id=customer_id, date_from=date_from, date_to=date_to,
        opening_balance=opening, closing_balance=running,
        total_debit=sum((e.debit for e in entries), 0.0),
        total_credit=sum((e.credit for e in entries), 0.0),
        entries=entries,
    )


async def receive_payment(
    db: AsyncSession, customer_id: uuid.UUID, data: CustomerPaymentIn, *, actor, device
) -> CustomerPaymentResult:
    """
    The customer pays one amount. It is applied to the oldest due sale first
    (sales without a due date last), splitting across sales when needed.
    Every sale gets its own Payment row, so each sale's history stays correct.
    """
    try:
        # same lock order as create_sale: customer first, then its sales
        customer = (
            await db.execute(select(Customer).where(Customer.id == customer_id).with_for_update())
        ).scalar_one_or_none()
        if not customer:
            raise NotFoundError("Customer not found", code="customer_not_found")

        sales = (
            await db.execute(
                select(Sale)
                .where(Sale.customer_id == customer_id, Sale.status == SaleStatus.COMPLETED,
                       Sale.balance_due > 0)
                .order_by(Sale.due_date.asc().nulls_last(), Sale.created_at.asc())
                .with_for_update()
            )
        ).scalars().all()
        if not sales:
            raise ConflictError("This customer has nothing to pay", code="nothing_due")

        owed = sum((s.balance_due for s in sales), ZERO)
        if data.amount > owed:
            raise BadRequestError(
                f"The amount is more than the customer owes ({owed})", code="overpayment"
            )

        remaining = data.amount
        allocations: list[PaymentAllocation] = []
        for sale in sales:
            if remaining <= 0:
                break
            part = min(remaining, sale.balance_due)
            pay = await _build_payment(
                db, sale.id,
                PaymentIn(payment_method_id=data.payment_method_id, amount=part,
                          reference=data.reference, note=data.note or "Customer payment"),
                actor,
            )                                   # validates the method and the reference rule
            db.add(pay)
            sale.amount_paid += part
            sale.balance_due -= part
            sale.payment_status = _payment_status(sale.total, sale.amount_paid)
            allocations.append(PaymentAllocation(
                sale_id=sale.id, sale_number=sale.sale_number,
                applied=part, balance_after=sale.balance_due,
            ))
            remaining -= part

        add_activity(
            db, action="customer.payment_received", actor=actor,
            entity_type="customer", entity_id=customer.id,
            description=f"Received {data.amount} from {customer.name}",
            meta={
                "amount": jsonable(data.amount), "reference": data.reference,
                "payment_method_id": jsonable(data.payment_method_id),
                "allocations": [{"sale": a.sale_number, "applied": a.applied} for a in allocations],
            },
            device=device,
        )
        await db.commit()
    except Exception:
        await db.rollback()
        raise

    return CustomerPaymentResult(
        amount=data.amount, outstanding_after=owed - data.amount, allocations=allocations
    )