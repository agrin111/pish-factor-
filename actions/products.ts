'use server';

import { revalidatePath } from 'next/cache';
import { prisma } from '@/lib/db';
import { assertAdmin, getClientIp, requireUser } from '@/lib/auth';
import { logAudit } from '@/lib/audit';
import { categorySchema, productSchema } from '@/lib/validation';
import { fail, success, zodToState, type ActionState } from '@/lib/forms';
import { dec } from '@/lib/money';
import { categoryNameKey, isCatalogCategoryName, mergeCategoryInto } from '@/lib/product-categories';

export async function saveProductAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  if (user.role !== 'ADMIN') {
    return fail('مدیریت کالاها فقط توسط مدیر سیستم امکان‌پذیر است.');
  }

  const parsed = productSchema.safeParse({
    id: (formData.get('id') as string) || undefined,
    sku: formData.get('sku'),
    name: formData.get('name'),
    categoryId: formData.get('categoryId'),
    factory: formData.get('factory'),
    specs: formData.get('specs'),
    size: formData.get('size'),
    thickness: formData.get('thickness'),
    length: formData.get('length'),
    unit: formData.get('unit'),
    weightPerUnitKg: formData.get('weightPerUnitKg') ?? 0,
    unitPrice: formData.get('unitPrice') ?? 0,
    description: formData.get('description'),
    isActive: formData.get('isActive') === 'on' || formData.get('isActive') === 'true',
  });

  if (!parsed.success) return zodToState(parsed.error);
  const data = parsed.data;

  try {
    const payload = {
      sku: data.sku,
      name: data.name,
      categoryId: data.categoryId ?? null,
      factory: data.factory ?? null,
      specs: data.specs ?? null,
      size: data.size ?? null,
      thickness: data.thickness ?? null,
      length: data.length ?? null,
      unit: data.unit,
      weightPerUnitKg: dec(data.weightPerUnitKg),
      unitPrice: dec(data.unitPrice),
      description: data.description ?? null,
      isActive: data.isActive,
    };

    if (data.id) {
      const updated = await prisma.product.update({ where: { id: data.id }, data: payload });
      await logAudit({
        actorId: user.id,
        actorName: user.fullName,
        action: 'PRODUCT_UPDATE',
        entityType: 'product',
        entityId: updated.id,
        summary: `ویرایش کالا «${updated.name}» (${updated.sku})`,
        ipAddress: await getClientIp(),
      });
    } else {
      const created = await prisma.product.create({ data: payload });
      await logAudit({
        actorId: user.id,
        actorName: user.fullName,
        action: 'PRODUCT_CREATE',
        entityType: 'product',
        entityId: created.id,
        summary: `ثبت کالای جدید «${created.name}» (${created.sku})`,
        ipAddress: await getClientIp(),
      });
    }

    revalidatePath('/products');
    revalidatePath('/dashboard');
    return success('اطلاعات کالا ذخیره شد.');
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === 'P2002') return fail('کد کالا تکراری است. کد دیگری انتخاب کنید.');
    console.error('saveProduct failed', error);
    return fail('ذخیره کالا با خطا مواجه شد.');
  }
}

export async function updateProductPriceAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  if (user.role !== 'ADMIN') return fail('تغییر قیمت فقط توسط مدیر سیستم امکان‌پذیر است.');

  const id = String(formData.get('id') ?? '');
  const price = Number(formData.get('unitPrice'));
  if (!id || !Number.isFinite(price) || price < 0) return fail('قیمت وارد شده معتبر نیست.');

  try {
    const product = await prisma.product.update({
      where: { id },
      data: { unitPrice: dec(price) },
    });
    await logAudit({
      actorId: user.id,
      actorName: user.fullName,
      action: 'PRODUCT_PRICE_UPDATE',
      entityType: 'product',
      entityId: product.id,
      summary: `به‌روزرسانی قیمت «${product.name}» به ${price}`,
      ipAddress: await getClientIp(),
    });
    revalidatePath('/products');
    return success('قیمت کالا به‌روزرسانی شد.');
  } catch (error) {
    console.error('updateProductPrice failed', error);
    return fail('به‌روزرسانی قیمت با خطا مواجه شد.');
  }
}

export async function toggleProductActiveAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await assertAdmin().catch(() => null);
  if (!user) return fail('دسترسی غیرمجاز.');

  const id = String(formData.get('id') ?? '');
  const isActive = formData.get('isActive') === 'true';

  try {
    await prisma.product.update({ where: { id }, data: { isActive } });
    await logAudit({
      actorId: user.id,
      actorName: user.fullName,
      action: 'PRODUCT_STATUS',
      entityType: 'product',
      entityId: id,
      summary: `${isActive ? 'فعال‌سازی' : 'غیرفعال‌سازی'} کالا`,
      ipAddress: await getClientIp(),
    });
    revalidatePath('/products');
    return success(isActive ? 'کالا فعال شد.' : 'کالا غیرفعال شد.');
  } catch (error) {
    console.error('toggleProductActive failed', error);
    return fail('تغییر وضعیت کالا با خطا مواجه شد.');
  }
}

export async function deleteProductAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await assertAdmin().catch(() => null);
  if (!user) return fail('دسترسی غیرمجاز.');

  const id = String(formData.get('id') ?? '');

  try {
    const used = await prisma.quotationItem.count({ where: { productId: id } });
    if (used > 0) {
      return fail(
        'این کالا در پیش‌فاکتورها استفاده شده است و قابل حذف نیست. آن را غیرفعال کنید.',
      );
    }
    const product = await prisma.product.findUnique({ where: { id } });
    if (!product) return fail('کالا یافت نشد.');
    await prisma.product.delete({ where: { id } });
    await logAudit({
      actorId: user.id,
      actorName: user.fullName,
      action: 'PRODUCT_DELETE',
      entityType: 'product',
      entityId: id,
      summary: `حذف کالا «${product.name}»`,
      ipAddress: await getClientIp(),
    });
    revalidatePath('/products');
    return success('کالا حذف شد.');
  } catch (error) {
    console.error('deleteProduct failed', error);
    return fail('حذف کالا با خطا مواجه شد.');
  }
}

export async function saveCategoryAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await requireUser();
  if (user.role !== 'ADMIN') return fail('مدیریت دسته‌بندی فقط توسط مدیر سیستم امکان‌پذیر است.');

  const parsed = categorySchema.safeParse({
    id: (formData.get('id') as string) || undefined,
    name: formData.get('name'),
    sortOrder: formData.get('sortOrder') ?? 0,
    isActive: formData.get('isActive') !== 'false',
  });

  if (!parsed.success) return zodToState(parsed.error);

  try {
    // جلوگیری از ساخت دو دسته با نام یکسان یا فقط تفاوت فاصله/ی-ك عربی.
    const nameKey = categoryNameKey(parsed.data.name);
    const existing = await prisma.productCategory.findMany({ select: { id: true, name: true } });
    const clash = existing.find(
      (category) =>
        String(category.id) !== String(parsed.data.id ?? '') &&
        categoryNameKey(category.name) === nameKey,
    );
    if (clash) {
      return fail(`دسته‌بندی با نام مشابه «${clash.name}» از قبل وجود دارد.`);
    }

    if (parsed.data.id) {
      const updated = await prisma.productCategory.update({
        where: { id: parsed.data.id },
        data: { name: parsed.data.name, sortOrder: parsed.data.sortOrder },
      });
      await logAudit({
        actorId: user.id,
        actorName: user.fullName,
        action: 'CATEGORY_UPDATE',
        entityType: 'category',
        entityId: updated.id,
        summary: `ویرایش دسته‌بندی «${updated.name}»`,
        ipAddress: await getClientIp(),
      });
    } else {
      const created = await prisma.productCategory.create({
        data: { name: parsed.data.name, sortOrder: parsed.data.sortOrder },
      });
      await logAudit({
        actorId: user.id,
        actorName: user.fullName,
        action: 'CATEGORY_CREATE',
        entityType: 'category',
        entityId: created.id,
        summary: `ایجاد دسته‌بندی «${created.name}»`,
        ipAddress: await getClientIp(),
      });
    }
    revalidatePath('/products');
    return success('دسته‌بندی ذخیره شد.');
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === 'P2002') return fail('این نام دسته‌بندی قبلاً ثبت شده است.');
    console.error('saveCategory failed', error);
    return fail('ذخیره دسته‌بندی با خطا مواجه شد.');
  }
}

export async function deleteCategoryAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await assertAdmin().catch(() => null);
  if (!user) return fail('دسترسی غیرمجاز.');

  const id = String(formData.get('id') ?? '');
  if (!id) return fail('شناسه دسته‌بندی نامعتبر است.');

  try {
    const count = await prisma.product.count({ where: { categoryId: id } });
    if (count > 0) {
      return fail('این دسته‌بندی دارای کالا است و قابل حذف نیست.');
    }

    const category = await prisma.productCategory.findUnique({ where: { id } });
    if (!category) return fail('دسته‌بندی یافت نشد.');

    await prisma.productCategory.delete({ where: { id } });
    await logAudit({
      actorId: user.id,
      actorName: user.fullName,
      action: 'CATEGORY_DELETE',
      entityType: 'category',
      entityId: id,
      summary: `حذف دسته‌بندی «${category.name}»`,
      ipAddress: await getClientIp(),
    });
    revalidatePath('/products');
    return success('دسته‌بندی حذف شد.');
  } catch (error) {
    console.error('deleteCategory failed', error);
    return fail('حذف دسته‌بندی با خطا مواجه شد.');
  }
}

/**
 * ادغام یک دسته در دستهٔ دیگر: همهٔ کالاها منتقل می‌شوند و دستهٔ مبدأ حذف
 * می‌شود. برای یکی‌کردن دسته‌های تکراری یا هم‌رسته استفاده می‌شود.
 */
export async function mergeCategoryAction(
  _prev: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const user = await assertAdmin().catch(() => null);
  if (!user) return fail('دسترسی غیرمجاز.');

  const sourceId = String(formData.get('sourceId') ?? '').trim();
  const targetId = String(formData.get('targetId') ?? '').trim();
  if (!sourceId || !targetId) return fail('دستهٔ مبدأ و مقصد را انتخاب کنید.');
  if (sourceId === targetId) return fail('دستهٔ مبدأ و مقصد باید متفاوت باشند.');

  try {
    const [source, target] = await Promise.all([
      prisma.productCategory.findUnique({ where: { id: sourceId } }),
      prisma.productCategory.findUnique({ where: { id: targetId } }),
    ]);
    if (!source || !target) return fail('دسته‌بندی یافت نشد.');

    const moved = await mergeCategoryInto(sourceId, targetId);
    await logAudit({
      actorId: user.id,
      actorName: user.fullName,
      action: 'CATEGORY_UPDATE',
      entityType: 'category',
      entityId: target.id,
      summary: `ادغام دستهٔ «${source.name}» در «${target.name}» (${moved} کالا منتقل شد)`,
      ipAddress: await getClientIp(),
    });
    revalidatePath('/products');
    return success(
      `دستهٔ «${source.name}» در «${target.name}» ادغام شد؛ ${moved} کالا منتقل شد.`,
    );
  } catch (error) {
    console.error('mergeCategory failed', error);
    return fail('ادغام دسته‌بندی با خطا مواجه شد.');
  }
}

/** حذف یک‌جای دسته‌بندی‌های خالی (بدون کالا) — مرتب‌سازی فهرست دسته‌ها */
export async function deleteEmptyCategoriesAction(
  _prev: ActionState,
  _formData: FormData,
): Promise<ActionState> {
  const user = await assertAdmin().catch(() => null);
  if (!user) return fail('دسترسی غیرمجاز.');

  try {
    const categories = await prisma.productCategory.findMany({
      select: { id: true, name: true },
    });

    const empty: { id: string; name: string }[] = [];
    for (const category of categories) {
      // دسته‌های ثابت کاتالوگ حتی اگر موقتاً خالی باشند حذف نمی‌شوند.
      if (isCatalogCategoryName(String(category.name))) continue;
      const count = await prisma.product.count({ where: { categoryId: category.id } });
      if (count === 0) empty.push({ id: String(category.id), name: String(category.name) });
    }

    if (empty.length === 0) return success('دستهٔ خالی برای حذف وجود ندارد.');

    await prisma.productCategory.deleteMany({
      where: { id: { in: empty.map((category) => category.id) } },
    });
    await logAudit({
      actorId: user.id,
      actorName: user.fullName,
      action: 'CATEGORY_DELETE',
      entityType: 'category',
      entityId: 'empty-categories',
      summary: `حذف ${empty.length} دسته‌بندی خالی: ${empty
        .map((category) => `«${category.name}»`)
        .join('، ')}`,
      ipAddress: await getClientIp(),
    });
    revalidatePath('/products');
    return success(`${empty.length} دسته‌بندی خالی حذف شد.`);
  } catch (error) {
    console.error('deleteEmptyCategories failed', error);
    return fail('حذف دسته‌های خالی با خطا مواجه شد.');
  }
}
