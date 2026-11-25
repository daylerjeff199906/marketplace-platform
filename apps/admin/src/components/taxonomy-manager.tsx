'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ApiError, createApiClient } from '@marketplace/api-client';
import { slugify, type BrandDto, type CategoryNodeDto } from '@marketplace/contracts';
import {
  Alert,
  Button,
  CheckboxField,
  DataTable,
  Dialog,
  EmptyState,
  SelectField,
  StatusBadge,
  TextField,
} from '@marketplace/ui';

const toError = (e: unknown) =>
  e instanceof ApiError
    ? e
    : new ApiError(0, 'NETWORK', 'Ocurrió un error inesperado. Intenta de nuevo.');
const fe = (error: ApiError | null, name: string) => error?.fieldErrors[name]?.[0];

interface Row {
  node: CategoryNodeDto;
  depth: number;
}

function flatten(nodes: CategoryNodeDto[], depth = 0): Row[] {
  return nodes.flatMap((n) => [{ node: n, depth }, ...flatten(n.children, depth + 1)]);
}

/** Ids de la categoría y sus descendientes (no pueden ser su propio padre). */
function descendantIds(node: CategoryNodeDto): Set<string> {
  const ids = new Set<string>([node.id]);
  for (const c of node.children) for (const id of descendantIds(c)) ids.add(id);
  return ids;
}

export function CategoryManager({
  tree,
  canManage,
}: {
  tree: CategoryNodeDto[];
  canManage: boolean;
}) {
  const router = useRouter();
  const api = createApiClient({ app: 'admin' }).admin;
  const rows = flatten(tree);
  const [editing, setEditing] = useState<CategoryNodeDto | 'new' | null>(null);
  const [deleting, setDeleting] = useState<CategoryNodeDto | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const current = editing && editing !== 'new' ? editing : null;
  const blocked = current ? descendantIds(current) : new Set<string>();

  function openEditor(target: CategoryNodeDto | 'new') {
    setError(null);
    setNotice(null);
    setEditing(target);
    setSlug(target === 'new' ? '' : target.slug);
    setSlugTouched(target !== 'new');
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const body = {
      name: String(d.get('name') ?? '').trim(),
      slug,
      parentId: String(d.get('parentId') ?? '') || null,
      sortOrder: Number(d.get('sortOrder') ?? 0) || 0,
      isActive: d.get('isActive') === 'on',
    };
    setPending(true);
    setError(null);
    try {
      if (current) await api.updateCategory(current.id, body);
      else await api.createCategory(body);
      setEditing(null);
      setNotice(current ? 'Categoría actualizada.' : 'Categoría creada.');
      router.refresh();
    } catch (err) {
      setError(toError(err));
    } finally {
      setPending(false);
    }
  }

  async function remove() {
    if (!deleting) return;
    setPending(true);
    setError(null);
    try {
      await api.deleteCategory(deleting.id);
      setDeleting(null);
      setNotice('Categoría eliminada.');
      router.refresh();
    } catch (err) {
      setError(toError(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      {canManage ? (
        <div className="mb-4 flex justify-end">
          <Button onClick={() => openEditor('new')}>Nueva categoría</Button>
        </div>
      ) : null}
      <div aria-live="polite">
        {notice ? (
          <Alert tone="ok" className="mb-3">
            {notice}
          </Alert>
        ) : null}
      </div>
      <DataTable<Row>
        caption="Árbol de categorías"
        rows={rows}
        rowKey={(r) => r.node.id}
        empty={
          <EmptyState
            title="Aún no hay categorías"
            description="Crea la primera para que los vendedores puedan clasificar sus productos."
          />
        }
        columns={[
          {
            key: 'name',
            header: 'Categoría',
            cell: (r) => (
              <span
                style={{ paddingLeft: `${r.depth * 20}px` }}
                className="flex items-center gap-2"
              >
                {r.depth > 0 ? (
                  <span aria-hidden="true" className="text-fog">
                    └
                  </span>
                ) : null}
                <span className="font-medium">{r.node.name}</span>
              </span>
            ),
          },
          { key: 'slug', header: 'Identificador', cell: (r) => r.node.slug },
          {
            key: 'order',
            header: 'Orden',
            className: 'tabular-nums',
            cell: (r) => r.node.sortOrder,
          },
          {
            key: 'status',
            header: 'Estado',
            cell: (r) =>
              r.node.isActive ? (
                <StatusBadge tone="ok">Activa</StatusBadge>
              ) : (
                <StatusBadge tone="info">Oculta</StatusBadge>
              ),
          },
          {
            key: 'actions',
            header: 'Acciones',
            cell: (r) =>
              canManage ? (
                <span className="flex gap-2">
                  <Button size="sm" variant="secondary" onClick={() => openEditor(r.node)}>
                    Editar
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    aria-label={`Eliminar ${r.node.name}`}
                    onClick={() => {
                      setError(null);
                      setDeleting(r.node);
                    }}
                  >
                    Eliminar
                  </Button>
                </span>
              ) : (
                <span className="text-[13px] text-fog">Solo lectura</span>
              ),
          },
        ]}
      />

      <Dialog
        open={editing !== null}
        onClose={() => !pending && setEditing(null)}
        title={current ? 'Editar categoría' : 'Nueva categoría'}
        description="Máximo 3 niveles. Una categoría oculta no se muestra en la tienda ni admite productos nuevos."
      >
        <form noValidate onSubmit={save} className="space-y-4" key={current?.id ?? 'new'}>
          {error ? (
            <Alert tone="err" title="No se pudo guardar">
              {error.message}
            </Alert>
          ) : null}
          <TextField
            label="Nombre"
            name="name"
            required
            maxLength={60}
            defaultValue={current?.name ?? ''}
            onChange={(e) => {
              if (!slugTouched) setSlug(slugify(e.target.value, 48));
            }}
            error={fe(error, 'name')}
          />
          <TextField
            label="Identificador (URL)"
            name="slug"
            required
            value={slug}
            onChange={(e) => {
              setSlugTouched(true);
              setSlug(e.target.value);
            }}
            hint="Minúsculas, números y guiones."
            error={fe(error, 'slug')}
          />
          <SelectField
            label="Categoría padre"
            name="parentId"
            defaultValue={current?.parentId ?? ''}
          >
            <option value="">Ninguna (nivel superior)</option>
            {rows
              .filter((r) => !blocked.has(r.node.id))
              .map((r) => (
                <option key={r.node.id} value={r.node.id}>
                  {'— '.repeat(r.depth)}
                  {r.node.name}
                </option>
              ))}
          </SelectField>
          <TextField
            label="Orden"
            name="sortOrder"
            type="number"
            min={0}
            defaultValue={current?.sortOrder ?? 0}
          />
          <CheckboxField
            label="Activa (visible en la tienda)"
            name="isActive"
            defaultChecked={current?.isActive ?? true}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditing(null)} disabled={pending}>
              Cancelar
            </Button>
            <Button type="submit" loading={pending}>
              Guardar
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={deleting !== null}
        onClose={() => !pending && setDeleting(null)}
        title="Eliminar categoría"
        description={`Se eliminará «${deleting?.name ?? ''}». Si tiene subcategorías o productos no podrá eliminarse: desactívala en su lugar.`}
      >
        <div className="space-y-4">
          {error ? (
            <Alert tone="err" title="No se pudo eliminar">
              {error.message}
            </Alert>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDeleting(null)} disabled={pending}>
              Cancelar
            </Button>
            <Button variant="danger" loading={pending} onClick={() => void remove()}>
              Eliminar
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}

export function BrandManager({ brands, canManage }: { brands: BrandDto[]; canManage: boolean }) {
  const router = useRouter();
  const api = createApiClient({ app: 'admin' }).admin;
  const [editing, setEditing] = useState<BrandDto | 'new' | null>(null);
  const [deleting, setDeleting] = useState<BrandDto | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const current = editing && editing !== 'new' ? editing : null;

  function openEditor(target: BrandDto | 'new') {
    setError(null);
    setNotice(null);
    setEditing(target);
    setSlug(target === 'new' ? '' : target.slug);
    setSlugTouched(target !== 'new');
  }

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const body = {
      name: String(d.get('name') ?? '').trim(),
      slug,
      isActive: d.get('isActive') === 'on',
    };
    setPending(true);
    setError(null);
    try {
      if (current) await api.updateBrand(current.id, body);
      else await api.createBrand(body);
      setEditing(null);
      setNotice(current ? 'Marca actualizada.' : 'Marca creada.');
      router.refresh();
    } catch (err) {
      setError(toError(err));
    } finally {
      setPending(false);
    }
  }

  async function remove() {
    if (!deleting) return;
    setPending(true);
    setError(null);
    try {
      await api.deleteBrand(deleting.id);
      setDeleting(null);
      setNotice('Marca eliminada.');
      router.refresh();
    } catch (err) {
      setError(toError(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      {canManage ? (
        <div className="mb-4 flex justify-end">
          <Button onClick={() => openEditor('new')}>Nueva marca</Button>
        </div>
      ) : null}
      <div aria-live="polite">
        {notice ? (
          <Alert tone="ok" className="mb-3">
            {notice}
          </Alert>
        ) : null}
      </div>
      <DataTable<BrandDto>
        caption="Marcas"
        rows={brands}
        rowKey={(b) => b.id}
        empty={
          <EmptyState
            title="Aún no hay marcas"
            description="Las marcas son opcionales en una ficha de producto."
          />
        }
        columns={[
          {
            key: 'name',
            header: 'Marca',
            cell: (b) => <span className="font-medium">{b.name}</span>,
          },
          { key: 'slug', header: 'Identificador', cell: (b) => b.slug },
          {
            key: 'status',
            header: 'Estado',
            cell: (b) =>
              b.isActive ? (
                <StatusBadge tone="ok">Activa</StatusBadge>
              ) : (
                <StatusBadge tone="info">Inactiva</StatusBadge>
              ),
          },
          {
            key: 'actions',
            header: 'Acciones',
            cell: (b) =>
              canManage ? (
                <span className="flex gap-2">
                  <Button size="sm" variant="secondary" onClick={() => openEditor(b)}>
                    Editar
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    aria-label={`Eliminar ${b.name}`}
                    onClick={() => {
                      setError(null);
                      setDeleting(b);
                    }}
                  >
                    Eliminar
                  </Button>
                </span>
              ) : (
                <span className="text-[13px] text-fog">Solo lectura</span>
              ),
          },
        ]}
      />

      <Dialog
        open={editing !== null}
        onClose={() => !pending && setEditing(null)}
        title={current ? 'Editar marca' : 'Nueva marca'}
      >
        <form noValidate onSubmit={save} className="space-y-4" key={current?.id ?? 'new'}>
          {error ? (
            <Alert tone="err" title="No se pudo guardar">
              {error.message}
            </Alert>
          ) : null}
          <TextField
            label="Nombre"
            name="name"
            required
            maxLength={60}
            defaultValue={current?.name ?? ''}
            onChange={(e) => {
              if (!slugTouched) setSlug(slugify(e.target.value, 48));
            }}
            error={fe(error, 'name')}
          />
          <TextField
            label="Identificador (URL)"
            name="slug"
            required
            value={slug}
            onChange={(e) => {
              setSlugTouched(true);
              setSlug(e.target.value);
            }}
            error={fe(error, 'slug')}
          />
          <CheckboxField
            label="Activa"
            name="isActive"
            defaultChecked={current?.isActive ?? true}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setEditing(null)} disabled={pending}>
              Cancelar
            </Button>
            <Button type="submit" loading={pending}>
              Guardar
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={deleting !== null}
        onClose={() => !pending && setDeleting(null)}
        title="Eliminar marca"
        description={`Se eliminará «${deleting?.name ?? ''}». Si tiene productos asociados no podrá eliminarse: desactívala.`}
      >
        <div className="space-y-4">
          {error ? (
            <Alert tone="err" title="No se pudo eliminar">
              {error.message}
            </Alert>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setDeleting(null)} disabled={pending}>
              Cancelar
            </Button>
            <Button variant="danger" loading={pending} onClick={() => void remove()}>
              Eliminar
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
