import { Inject, Injectable } from '@nestjs/common';
import type { Prisma, PrismaClient } from '@marketplace/database';
import {
  CATALOG_LIMITS,
  ErrorCode,
  type BrandDto,
  type CategoryDto,
  type CategoryNodeDto,
} from '@marketplace/contracts';
import { PRISMA } from '../../shared/prisma/prisma.module.js';
import { AuditService } from '../../shared/events/audit.service.js';
import { conflict, notFound, validationFailed } from '../../shared/http/app-error.js';
import type { AuthContext, RequestMeta } from '../../shared/http/request-context.js';
import { isUniqueViolation } from '../../shared/prisma/errors.js';
import { Prisma as P } from '@marketplace/database';
import { visibleListingsCte } from './visibility.js';
import { APP_CONFIG, type AppConfig } from '../../config/app-config.js';

export interface CategoryInput {
  name: string;
  slug: string;
  parentId: string | null;
  sortOrder: number;
  isActive: boolean;
}
export interface BrandInput {
  name: string;
  slug: string;
  isActive: boolean;
}

const toCategoryDto = (c: {
  id: string;
  parentId: string | null;
  name: string;
  slug: string;
  sortOrder: number;
  isActive: boolean;
}): CategoryDto => ({
  id: c.id,
  parentId: c.parentId,
  name: c.name,
  slug: c.slug,
  sortOrder: c.sortOrder,
  isActive: c.isActive,
});

/** Categorías (árbol sin ciclos, profundidad acotada) y marcas. */
@Injectable()
export class TaxonomyService {
  constructor(
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /* ---------------- Categorías ---------------- */

  private async allCategories() {
    return this.prisma.category.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] });
  }

  /** Árbol completo. Con `visibleCounts` agrega productos visibles por categoría (incluye descendientes). */
  async tree(options: {
    includeInactive: boolean;
    visibleCounts: boolean;
  }): Promise<CategoryNodeDto[]> {
    const rows = (await this.allCategories()).filter((c) => options.includeInactive || c.isActive);
    const direct = new Map<string, number>();
    if (options.visibleCounts) {
      const counts = await this.prisma.$queryRaw<{ category_id: string; n: number }[]>(P.sql`
        WITH ${visibleListingsCte(this.config.SALES_MODE === 'online')}
        SELECT category_id, COUNT(DISTINCT product_id)::int AS n FROM visible GROUP BY category_id`);
      for (const c of counts) direct.set(c.category_id, c.n);
    }
    const nodes = new Map<string, CategoryNodeDto>(
      rows.map((c) => [c.id, { ...toCategoryDto(c), children: [] }]),
    );
    const roots: CategoryNodeDto[] = [];
    for (const node of nodes.values()) {
      const parent = node.parentId ? nodes.get(node.parentId) : undefined;
      if (parent) parent.children.push(node);
      else if (!node.parentId) roots.push(node);
      // Hijo de una categoría inactiva (oculta): no se expone en el árbol público.
    }
    if (options.visibleCounts) {
      const roll = (n: CategoryNodeDto): number => {
        n.visibleProducts = (direct.get(n.id) ?? 0) + n.children.reduce((s, c) => s + roll(c), 0);
        return n.visibleProducts;
      };
      roots.forEach(roll);
    }
    return roots;
  }

  /** Ids de la categoría y todos sus descendientes (para filtrar el listado público). */
  async descendantIds(slug: string): Promise<{ ids: string[]; name: string } | null> {
    const all = await this.prisma.category.findMany({ where: { isActive: true } });
    const root = all.find((c) => c.slug === slug);
    if (!root) return null;
    const ids = [root.id];
    for (let i = 0; i < ids.length; i++) {
      for (const c of all) if (c.parentId === ids[i] && !ids.includes(c.id)) ids.push(c.id);
    }
    return { ids, name: root.name };
  }

  async breadcrumb(categoryId: string): Promise<{ name: string; slug: string }[]> {
    const all = await this.allCategories();
    const byId = new Map(all.map((c) => [c.id, c]));
    const chain: { name: string; slug: string }[] = [];
    let cursor = byId.get(categoryId);
    for (let i = 0; cursor && i < CATALOG_LIMITS.maxCategoryDepth + 1; i++) {
      chain.unshift({ name: cursor.name, slug: cursor.slug });
      cursor = cursor.parentId ? byId.get(cursor.parentId) : undefined;
    }
    return chain;
  }

  /** Valida padre existente, ausencia de ciclos y profundidad máxima del árbol resultante. */
  private async assertValidParent(selfId: string | null, parentId: string | null): Promise<void> {
    const all = await this.allCategories();
    const byId = new Map(all.map((c) => [c.id, c]));
    let parentDepth = 0; // nodos desde la raíz hasta el padre (inclusive)
    if (parentId) {
      if (!byId.has(parentId)) throw validationFailed('La categoría padre no existe');
      for (let cursor: string | null = parentId, i = 0; cursor && i < 50; i++) {
        // Ciclo: el padre no puede ser la propia categoría ni uno de sus descendientes.
        if (cursor === selfId) {
          throw conflict(
            'Una categoría no puede ser hija de sí misma ni de sus descendientes',
            ErrorCode.CATEGORY_CYCLE,
          );
        }
        parentDepth++;
        cursor = byId.get(cursor)?.parentId ?? null;
      }
    }
    const heightOf = (id: string, guard = 0): number =>
      guard > 20
        ? 0
        : 1 +
          Math.max(
            0,
            ...all.filter((c) => c.parentId === id).map((c) => heightOf(c.id, guard + 1)),
          );
    const height = selfId ? heightOf(selfId) : 1;
    if (parentDepth + height > CATALOG_LIMITS.maxCategoryDepth) {
      throw validationFailed(`Máximo ${CATALOG_LIMITS.maxCategoryDepth} niveles de categorías`);
    }
  }

  async createCategory(auth: AuthContext, input: CategoryInput, meta: RequestMeta) {
    await this.assertValidParent(null, input.parentId);
    try {
      const created = await this.prisma.category.create({ data: input });
      await this.audit.record({
        actorId: auth.user.id,
        action: 'category.create',
        resourceType: 'Category',
        resourceId: created.id,
        metadata: { slug: created.slug },
        meta,
      });
      return toCategoryDto(created);
    } catch (e) {
      if (isUniqueViolation(e))
        throw conflict('Ya existe una categoría con ese identificador', ErrorCode.SLUG_TAKEN);
      throw e;
    }
  }

  async updateCategory(
    auth: AuthContext,
    id: string,
    input: Partial<CategoryInput>,
    meta: RequestMeta,
  ) {
    const current = await this.prisma.category.findUnique({ where: { id } });
    if (!current) throw notFound('Categoría no encontrada');
    if (input.parentId !== undefined && input.parentId !== current.parentId) {
      await this.assertValidParent(id, input.parentId);
    }
    try {
      const updated = await this.prisma.category.update({ where: { id }, data: input });
      await this.audit.record({
        actorId: auth.user.id,
        action: 'category.update',
        resourceType: 'Category',
        resourceId: id,
        metadata: { fields: Object.keys(input) },
        meta,
      });
      return toCategoryDto(updated);
    } catch (e) {
      if (isUniqueViolation(e))
        throw conflict('Ya existe una categoría con ese identificador', ErrorCode.SLUG_TAKEN);
      throw e;
    }
  }

  async deleteCategory(auth: AuthContext, id: string, meta: RequestMeta): Promise<void> {
    const category = await this.prisma.category.findUnique({
      where: { id },
      include: { _count: { select: { children: true, products: true } } },
    });
    if (!category) throw notFound('Categoría no encontrada');
    if (category._count.children > 0 || category._count.products > 0) {
      throw conflict(
        'La categoría tiene subcategorías o productos. Desactívala en lugar de eliminarla.',
        ErrorCode.IN_USE,
      );
    }
    await this.prisma.category.delete({ where: { id } });
    await this.audit.record({
      actorId: auth.user.id,
      action: 'category.delete',
      resourceType: 'Category',
      resourceId: id,
      metadata: { slug: category.slug },
      meta,
    });
  }

  /* ---------------- Marcas ---------------- */

  async listBrands(options: { includeInactive: boolean }): Promise<BrandDto[]> {
    const rows = await this.prisma.brand.findMany({
      where: options.includeInactive ? {} : { isActive: true },
      orderBy: { name: 'asc' },
    });
    return rows.map((b) => ({ id: b.id, name: b.name, slug: b.slug, isActive: b.isActive }));
  }

  async createBrand(auth: AuthContext, input: BrandInput, meta: RequestMeta): Promise<BrandDto> {
    try {
      const b = await this.prisma.brand.create({ data: input });
      await this.audit.record({
        actorId: auth.user.id,
        action: 'brand.create',
        resourceType: 'Brand',
        resourceId: b.id,
        metadata: { slug: b.slug },
        meta,
      });
      return { id: b.id, name: b.name, slug: b.slug, isActive: b.isActive };
    } catch (e) {
      if (isUniqueViolation(e))
        throw conflict('Ya existe una marca con ese nombre o identificador', ErrorCode.SLUG_TAKEN);
      throw e;
    }
  }

  async updateBrand(
    auth: AuthContext,
    id: string,
    input: Partial<BrandInput>,
    meta: RequestMeta,
  ): Promise<BrandDto> {
    const data: Prisma.BrandUpdateInput = input;
    try {
      const b = await this.prisma.brand.update({ where: { id }, data });
      await this.audit.record({
        actorId: auth.user.id,
        action: 'brand.update',
        resourceType: 'Brand',
        resourceId: id,
        metadata: { fields: Object.keys(input) },
        meta,
      });
      return { id: b.id, name: b.name, slug: b.slug, isActive: b.isActive };
    } catch (e) {
      if ((e as { code?: string }).code === 'P2025') throw notFound('Marca no encontrada');
      if (isUniqueViolation(e))
        throw conflict('Ya existe una marca con ese nombre o identificador', ErrorCode.SLUG_TAKEN);
      throw e;
    }
  }

  async deleteBrand(auth: AuthContext, id: string, meta: RequestMeta): Promise<void> {
    const brand = await this.prisma.brand.findUnique({
      where: { id },
      include: { _count: { select: { products: true } } },
    });
    if (!brand) throw notFound('Marca no encontrada');
    if (brand._count.products > 0) {
      throw conflict(
        'La marca tiene productos asociados; desactívala en lugar de eliminarla.',
        ErrorCode.IN_USE,
      );
    }
    await this.prisma.brand.delete({ where: { id } });
    await this.audit.record({
      actorId: auth.user.id,
      action: 'brand.delete',
      resourceType: 'Brand',
      resourceId: id,
      metadata: { slug: brand.slug },
      meta,
    });
  }
}
