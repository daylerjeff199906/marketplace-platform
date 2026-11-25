# Prompt 02 — Catálogo, publicaciones y stock

Leer `AGENTS.md`, `docs/02_BUSINESS_LOGIC.md`, `03_DATABASE.md`, `04_DESIGN_SYSTEM.md`, `05_STOREFRONT.md`, `06_ADMIN_PANEL.md`, `07_SELLER_PANEL.md`.

Desarrollar módulos Product, Variant, Category, Brand, Media, Listing, Warehouse, InventoryBalance, InventoryMovement y InventoryReservation; Prisma migrations e índices. Separar ficha de producto de oferta comercial; sellerSku único por merchant. API con moderación.

Implementar seller `/products`, `/products/new`, `/products/[id]/edit`, `/inventory`, `/warehouses`; admin `/catalog/products`, `/catalog/categories`, `/catalog/brands`, `/catalog/listings/moderation`; storefront `/`, `/categorias`, `/categoria/[slug]`, `/producto/[slug]`, `/tiendas/[slug]` usando datos reales.

Soportar publicación de producto nuevo, variante y listing, aprobación admin, stock de múltiples warehouses y media S3; evitar sobrescritura de producto global de otro merchant. Pruebas cross-tenant, stock no negativo, listing no aprobado no público, versionado/consistencia de movimientos. Verificar build y UX responsive.
