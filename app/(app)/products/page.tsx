import { prisma } from '@/lib/db';
import { requireUser } from '@/lib/auth';
import { ProductsView } from '@/components/products-view';
import { getCompanySettings } from '@/lib/settings';
import { ensureProductCategories } from '@/lib/product-categories';
import type { Prisma } from '@prisma/client';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 50;

interface ProductsSearchParams {
  q?: string;
  category?: string;
  status?: string;
  page?: string;
}

export default async function ProductsPage({
  searchParams,
}: {
  searchParams: Promise<ProductsSearchParams>;
}) {
  const user = await requireUser();
  await ensureProductCategories();
  const company = await getCompanySettings();
  const params = await searchParams;

  const query = (params.q ?? '').trim();
  const categoryId = params.category ?? '';
  const status =
    params.status === 'ACTIVE' || params.status === 'INACTIVE' ? params.status : 'ALL';
  const requestedPage = Number(params.page) > 0 ? Math.floor(Number(params.page)) : 1;

  const conditions: Prisma.ProductWhereInput[] = [];
  if (query) {
    conditions.push({
      OR: [
        { name: { contains: query, mode: 'insensitive' } },
        { sku: { contains: query, mode: 'insensitive' } },
        { specs: { contains: query, mode: 'insensitive' } },
        { size: { contains: query, mode: 'insensitive' } },
        { factory: { contains: query, mode: 'insensitive' } },
        { description: { contains: query, mode: 'insensitive' } },
      ],
    });
  }
  if (categoryId) conditions.push({ categoryId });
  if (status === 'ACTIVE') conditions.push({ isActive: true });
  if (status === 'INACTIVE') conditions.push({ isActive: false });
  const where: Prisma.ProductWhereInput = conditions.length > 0 ? { AND: conditions } : {};

  const total = await prisma.product.count({ where });
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(requestedPage, totalPages);

  const [products, categories] = await Promise.all([
    prisma.product.findMany({
      where,
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      include: { category: { select: { id: true, name: true } } },
    }),
    prisma.productCategory.findMany({
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: { _count: { select: { products: true } } },
    }),
  ]);

  return (
    <ProductsView
      isAdmin={user.role === 'ADMIN'}
      currency={company.currency}
      total={total}
      page={page}
      pageSize={PAGE_SIZE}
      filters={{ query, categoryId, status }}
      categories={categories.map((category) => ({
        id: category.id,
        name: category.name,
        sortOrder: category.sortOrder,
        isActive: category.isActive,
        productCount: category._count.products,
      }))}
      products={products.map((product) => ({
        id: product.id,
        sku: product.sku,
        name: product.name,
        categoryId: product.categoryId,
        categoryName: product.category?.name ?? null,
        factory: product.factory,
        specs: product.specs,
        size: product.size,
        thickness: product.thickness,
        length: product.length,
        unit: product.unit,
        weightPerUnitKg: product.weightPerUnitKg.toString(),
        unitPrice: product.unitPrice.toString(),
        description: product.description,
        isActive: product.isActive,
      }))}
    />
  );
}
