from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

MAX_LIMIT = Decimal("1000000000")


# ---------------- input ----------------
class CustomerCreate(BaseModel):
    name: str = Field(min_length=1, max_length=150)
    phone: str | None = Field(default=None, max_length=30)
    credit_limit: Decimal = Field(default=Decimal("0"), ge=0, le=MAX_LIMIT)


class CustomerUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=150)
    phone: str | None = Field(default=None, max_length=30)
    credit_limit: Decimal | None = Field(default=None, ge=0, le=MAX_LIMIT)
    is_active: bool | None = None


class CustomerPaymentIn(BaseModel):
    payment_method_id: UUID
    amount: Decimal = Field(gt=0, le=MAX_LIMIT)
    reference: str | None = Field(default=None, max_length=100)   # transaction ID
    note: str | None = Field(default=None, max_length=300)


# ---------------- output (money as numbers: display only) ----------------
class CustomerRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    phone: str | None
    credit_limit: float
    is_active: bool
    created_at: datetime


class CustomerListItem(CustomerRead):
    outstanding: float             # what the customer owes now
    overdue_amount: float          # part of it that is past its due date
    open_sales: int
    oldest_due_date: date | None
    available_credit: float        # credit_limit - outstanding, never below 0


class CustomerWithBalance(CustomerListItem):
    lifetime_sales: float          # total of all completed sales
    sales_count: int


class CustomerList(BaseModel):
    items: list[CustomerListItem]
    total: int
    skip: int
    limit: int


class AgingBucket(BaseModel):
    key: Literal["current", "d1_30", "d31_60", "d61_90", "d90_plus"]
    label: str
    amount: float
    count: int


class CustomerSummary(BaseModel):
    customers: int                 # active customers
    debtors: int                   # customers who owe something
    total_outstanding: float
    overdue_amount: float
    overdue_customers: int
    aging: list[AgingBucket]


class OpenSaleRead(BaseModel):
    id: UUID
    sale_number: str
    created_at: datetime
    branch_name: str | None
    due_date: date | None
    total: float
    amount_paid: float
    balance_due: float
    overdue: bool
    days_overdue: int


class StatementEntry(BaseModel):
    date: datetime
    type: Literal["sale", "payment", "refund", "void"]
    sale_id: UUID
    reference: str                 # sale number
    description: str
    debit: float                   # increases the debt
    credit: float                  # reduces the debt
    balance: float                 # running balance after this entry


class StatementRead(BaseModel):
    customer_id: UUID
    date_from: date | None
    date_to: date | None
    opening_balance: float
    closing_balance: float
    total_debit: float
    total_credit: float
    entries: list[StatementEntry]


class PaymentAllocation(BaseModel):
    sale_id: UUID
    sale_number: str
    applied: float
    balance_after: float


class CustomerPaymentResult(BaseModel):
    amount: float
    outstanding_after: float
    allocations: list[PaymentAllocation]