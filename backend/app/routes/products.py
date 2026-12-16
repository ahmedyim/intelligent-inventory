"""
Product router: thin. No business rules here, only HTTP wiring.
Errors (NotFoundError, ConflictError, ...) are turned into HTTP responses
by your global exception handlers.

Branch rule: super admin sees every branch; any other user only sees stock for
their own branch (see app/core/branch_scope.py). Catalog-wide changes (edit,
activate, deactivate, delete) are super admin only.
"""
import uuid
from typing import Literal, Optional
from fastapi import APIRouter, Depends, Query, status,File, Form,Response,UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from app.crud.branch_scope import resolve_branch_scope
from app.core.dependencies import get_current_user,require_super_admin,require_admin
from app.core.device import get_device_info
from app.core.db import get_db
from app.crud import products as crud,product_import as import_crud
from app.core.exceptions import NotFoundError,BadRequestError
from app.models.users import UserModel
from app.schemas.products import ImageUploaded, ProductCreate, ProductList, ProductRead, ProductUpdate
from app.services import images,product_excel as excel
from app.schemas.product_import import ImportResult


router = APIRouter(prefix="", tags=["products"])


@router.post("", response_model=ProductRead, status_code=status.HTTP_201_CREATED)
async def create_product(
    payload: ProductCreate,
    db: AsyncSession = Depends(get_db),
    actor: UserModel = Depends(get_current_user),
    device: dict = Depends(get_device_info),
):
    """Create a product. Send `initial_stock` to also create its first stock."""
    if payload.initial_stock is not None:
        # a branch admin can only create opening stock in their own branch
        payload.initial_stock.branch_id = resolve_branch_scope(actor, payload.initial_stock.branch_id)
    return await crud.create_product(db, payload, actor=actor, device=device)

@router.get("", response_model=ProductList)
async def list_products(
    category_id: Optional[uuid.UUID] = None,
    supplier_id: Optional[uuid.UUID] = None,

    branch_id: Optional[uuid.UUID] = None,
    status_filter: Literal["active", "inactive", "all"] = Query("active", alias="status"),
    search: Optional[str] = Query(None, description="Name, SKU or barcode"),
    low_stock: bool = Query(False),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
    actor: UserModel = Depends(get_current_user),
):
    # super admin: whatever was asked (None = all). Others: forced to their own branch.
    scope = resolve_branch_scope(actor, branch_id)
    rows, total = await crud.list_products(
        db,
        category_id=category_id,
        supplier_id=supplier_id,
        branch_id=scope,  # crud: sum stock and apply low_stock for this branch only
        is_active={"active": True, "inactive": False, "all": None}[status_filter],
        search=search,
        low_stock=low_stock,
        skip=skip,
        limit=limit,
    )
    return ProductList(
        items=[
            ProductRead.model_validate(p).model_copy(update={"total_stock": int(stock)})
            for p, stock in rows
        ],
        total=total,
        skip=skip,
        limit=limit,
    )


@router.post("/image", response_model=ImageUploaded)
async def upload_product_image(
    file: UploadFile = File(...),
    _: UserModel = Depends(require_admin),
):
    """Upload a product photo (JPG, PNG or WebP). Returns the link to save in image_url."""
    return await images.upload_product_image(file)

# NOTE: must stay ABOVE "/{product_id}", otherwise "by-barcode" is parsed as a UUID.
@router.get("/by-barcode/{barcode}", response_model=ProductRead)
async def get_product_by_barcode(
    barcode: str,
    db: AsyncSession = Depends(get_db),
    _: UserModel = Depends(get_current_user),
):
    product = await crud.get_product_by_barcode(db, barcode)
    if not product:
        raise NotFoundError("Product not found", code="product_not_found")
    return product



XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
MAX_UPLOAD = 5 * 1024 * 1024


def _xlsx(data: bytes, filename: str) -> Response:
    return Response(
        content=data, media_type=XLSX,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/import-template")
async def import_template(_: UserModel = Depends(get_current_user)):
    return _xlsx(excel.build_template(), "products-template.xlsx")


@router.get("/export")
async def export_products(
    status_: str = Query("active", alias="status", pattern="^(active|inactive|all)$"),
    branch_id: Optional[uuid.UUID] = None,
    db: AsyncSession = Depends(get_db),
    actor: UserModel = Depends(get_current_user),
):
    """Stock column = this branch only when branch_id is given, otherwise all branches."""
    if getattr(actor, "branch_id", None):
        branch_id = actor.branch_id                      # branch users only see their branch
    is_active = {"active": True, "inactive": False, "all": None}[status_]
    rows = await import_crud.export_rows(db, branch_id=branch_id, is_active=is_active)
    return _xlsx(excel.build_export(rows), "products.xlsx")


@router.post("/import", response_model=ImportResult)
async def import_products(
    file: UploadFile = File(...),
    dry_run: bool = Form(True),                          # true = only check, save nothing
    branch_id: Optional[uuid.UUID] = Form(None),         # branch that receives the opening stock
    db: AsyncSession = Depends(get_db),
    actor: UserModel = Depends(get_current_user),
    device: dict = Depends(get_device_info),
):
    if not (file.filename or "").lower().endswith(".xlsx"):
        raise BadRequestError("Upload an .xlsx file", code="invalid_excel")
    content = await file.read(MAX_UPLOAD + 1)
    if len(content) > MAX_UPLOAD:
        raise BadRequestError("File is too large (max 5 MB)", code="file_too_large")

    try:
        parsed = excel.parse_workbook(content)
    except excel.ExcelFileError as exc:
        raise BadRequestError(str(exc), code="invalid_excel")

    if getattr(actor, "branch_id", None):
        branch_id = actor.branch_id                      # branch users import into their own branch
    return await import_crud.run_import(
        db, parsed, branch_id=branch_id, dry_run=dry_run, actor=actor, device=device
    )




@router.get("/{product_id}", response_model=ProductRead)
async def get_product(
    product_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    _: UserModel = Depends(get_current_user),
):
    return await crud.get_product_or_404(db, product_id)


@router.patch("/{product_id}", response_model=ProductRead)
async def update_product(
    product_id: uuid.UUID,
    payload: ProductUpdate,
    db: AsyncSession = Depends(get_db),
    actor: UserModel = Depends(require_super_admin),
    device: dict = Depends(get_device_info),
):
    return await crud.update_product(db, product_id, payload, actor=actor, device=device)


@router.post("/{product_id}/activate", response_model=ProductRead)
async def activate_product(
    product_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    actor: UserModel = Depends(require_super_admin),
    device: dict = Depends(get_device_info),
):
    return await crud.set_product_active(db, product_id, True, actor=actor, device=device)


@router.post("/{product_id}/deactivate", response_model=ProductRead)
async def deactivate_product(
    product_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    actor: UserModel = Depends(require_super_admin),
    device: dict = Depends(get_device_info),
):
    return await crud.set_product_active(db, product_id, False, actor=actor, device=device)


@router.delete("/{product_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_product(
    product_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    actor: UserModel = Depends(require_super_admin),
    device: dict = Depends(get_device_info),
):
    await crud.delete_product(db, product_id, actor=actor, device=device)