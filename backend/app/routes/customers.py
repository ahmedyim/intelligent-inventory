"""Customer router: thin. Rules live in app.crud.customers and app.crud.customer_accounts."""
import uuid
from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.db import get_db
from app.core.dependencies import get_current_user
from app.core.device import get_device_info
from app.crud import customer_accounts as accounts
from app.crud import customers as crud
from app.models.users import UserModel
from app.schemas.customers import (
    CustomerCreate, CustomerList, CustomerPaymentIn, CustomerPaymentResult, CustomerRead,
    CustomerSummary, CustomerUpdate, CustomerWithBalance, OpenSaleRead, StatementRead,
)

router = APIRouter(prefix="", tags=["customers"])


@router.get("", response_model=CustomerList)
async def list_customers(
    search: Optional[str] = Query(None, description="Name or phone"),
    status_: str = Query("active", alias="status", pattern="^(active|inactive|all)$"),
    has_debt: bool = False,
    overdue: bool = False,
    sort: str = Query("name", pattern="^(name|debt|overdue|newest)$"),
    skip: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
    _: UserModel = Depends(get_current_user),
):
    items, total = await crud.list_customers(
        db, search=search, status=status_, has_debt=has_debt, overdue_only=overdue,
        sort=sort, skip=skip, limit=limit,
    )
    return CustomerList(items=items, total=total, skip=skip, limit=limit)


@router.post("", response_model=CustomerRead, status_code=status.HTTP_201_CREATED)
async def create_customer(
    payload: CustomerCreate,
    db: AsyncSession = Depends(get_db),
    actor: UserModel = Depends(get_current_user),
    device: dict = Depends(get_device_info),
):
    """Any user can register a customer. Only a manager can give a credit limit."""
    return await crud.create_customer(db, payload, actor=actor, device=device)


# static paths MUST stay above "/{customer_id}"
@router.get("/summary", response_model=CustomerSummary)
async def customers_summary(
    db: AsyncSession = Depends(get_db), _: UserModel = Depends(get_current_user)
):
    """Total owed, overdue amount and the aging buckets."""
    return await crud.get_summary(db)


@router.get("/{customer_id}", response_model=CustomerWithBalance)
async def get_customer(
    customer_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: UserModel = Depends(get_current_user),
):
    return await crud.get_customer_detail(db, customer_id)


@router.patch("/{customer_id}", response_model=CustomerRead)
async def update_customer(
    customer_id: uuid.UUID,
    payload: CustomerUpdate,
    db: AsyncSession = Depends(get_db),
    actor: UserModel = Depends(get_current_user),
    device: dict = Depends(get_device_info),
):
    return await crud.update_customer(db, customer_id, payload, actor=actor, device=device)


@router.get("/{customer_id}/sales", response_model=list[OpenSaleRead])
async def customer_open_sales(
    customer_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: UserModel = Depends(get_current_user),
):
    """Unpaid and partly paid sales, oldest due date first."""
    return await accounts.list_open_sales(db, customer_id)


@router.get("/{customer_id}/statement", response_model=StatementRead)
async def customer_statement(
    customer_id: uuid.UUID,
    date_from: Optional[date] = None,
    date_to: Optional[date] = None,
    db: AsyncSession = Depends(get_db),
    _: UserModel = Depends(get_current_user),
):
    return await accounts.get_statement(db, customer_id, date_from, date_to)


@router.post("/{customer_id}/payments", response_model=CustomerPaymentResult,
             status_code=status.HTTP_201_CREATED)
async def receive_customer_payment(
    customer_id: uuid.UUID,
    payload: CustomerPaymentIn,
    db: AsyncSession = Depends(get_db),
    actor: UserModel = Depends(get_current_user),
    device: dict = Depends(get_device_info),
):
    """One payment, applied to the oldest due sales first."""
    return await accounts.receive_payment(db, customer_id, payload, actor=actor, device=device)