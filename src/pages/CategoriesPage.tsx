import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { Archive, ArchiveRestore, ArrowDown, ArrowUp, ChevronRight, MoreHorizontal, Pencil, Plus, Shapes, Target, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import type { Category, CategoryType } from '@/types/domain';
import { useCategories, useDeleteCategory, useReorderCategories, useSaveCategory, useSeedCategories } from '@/hooks/queries';
import { useRepo } from '@/contexts/DataContext';
import { buildCategoryIndex } from '@/lib/finance/ledger';
import { CATEGORY_COLORS, CATEGORY_ICONS, STARTER_CATEGORIES } from '@/lib/finance/starterCategories';
import { CategoryIcon, ICONS } from '@/components/common/CategoryIcon';
import { Badge, Button, Card, EmptyState, ErrorState, Field, Input, Segmented, Select, Skeleton } from '@/components/ui/primitives';
import { ConfirmDialog, Dialog, Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '@/components/ui/overlays';
import { cn } from '@/utils/cn';

export default function CategoriesPage() {
  const cats = useCategories();
  const seed = useSeedCategories();
  const [type, setType] = useState<CategoryType>('expense');
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<{ category?: Category; parentId?: string | null } | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const categories = useMemo(() => cats.data ?? [], [cats.data]);
  const idx = useMemo(() => buildCategoryIndex(categories), [categories]);
  const roots = (idx.children.get(null) ?? []).filter((c) => c.category_type === type && (showArchived || !c.is_archived));

  if (cats.error) return <ErrorState error={cats.error as Error} />;
  if (cats.isLoading) return <Skeleton className="h-96" />;

  const toggle = (id: string) => setExpanded((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">Categories</h1>
          <p className="text-[13px] text-fg-muted">Parent categories group subcategories in reports. Archived categories keep their history.</p>
        </div>
        <div className="flex gap-2">
          <Button onClick={() => setShowArchived((s) => !s)}>{showArchived ? 'Hide archived' : 'Show archived'}</Button>
          <Button variant="primary" onClick={() => setEditing({ parentId: null })}>
            <Plus /> New category
          </Button>
        </div>
      </div>
      <Segmented value={type} onChange={setType} options={[{ value: 'expense', label: 'Expense categories' }, { value: 'income', label: 'Income categories' }]} />

      {categories.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Shapes />}
            title="No categories yet"
            description="Start with the suggested set (Food, Transport, Shopping…) and customise from there, or create your own."
            action={
              <Button variant="primary" loading={seed.isPending} onClick={() => seed.mutate(null, { onSuccess: (n) => toast.success(`Added ${n} categories`) })}>
                Add starter categories
              </Button>
            }
          />
        </Card>
      ) : (
        <Card className="divide-y divide-border">
          {roots.map((root, i) => {
            const children = (idx.children.get(root.id) ?? []).filter((c) => showArchived || !c.is_archived);
            const open = expanded.has(root.id);
            return (
              <div key={root.id}>
                <CategoryLine c={root} siblings={roots} index={i} childCount={children.length} open={open} onToggle={() => toggle(root.id)} onEdit={() => setEditing({ category: root })} onAddChild={() => setEditing({ parentId: root.id })} />
                {open && (
                  <div className="bg-surface-2/30 pb-1">
                    {children.map((ch, j) => (
                      <CategoryLine key={ch.id} c={ch} siblings={children} index={j} child onEdit={() => setEditing({ category: ch })} />
                    ))}
                    <button className="ml-14 flex items-center gap-1.5 py-2 text-[13px] font-medium text-fg-muted hover:text-fg" onClick={() => setEditing({ parentId: root.id })}>
                      <Plus className="size-3.5" /> Add subcategory
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </Card>
      )}

      {categories.length > 0 && <MissingStarterGroups categories={categories} />}
      {editing && <CategoryDialog {...editing} categories={categories} type={type} onClose={() => setEditing(null)} />}
    </div>
  );
}

function MissingStarterGroups({ categories }: { categories: Category[] }) {
  const seed = useSeedCategories();
  const have = new Set(categories.filter((c) => !c.parent_category_id).map((c) => c.name.toLowerCase()));
  const missing = STARTER_CATEGORIES.filter((g) => !have.has(g.name.toLowerCase()));
  if (!missing.length) return null;
  return (
    <p className="text-[13px] text-fg-muted">
      Starter groups not added: {missing.map((m) => m.name).join(', ')}.{' '}
      <button className="font-medium text-fg underline-offset-2 hover:underline" onClick={() => seed.mutate(missing.map((m) => m.name), { onSuccess: (n) => toast.success(`Added ${n} categories`) })}>
        Add them
      </button>
    </p>
  );
}

function CategoryLine({ c, siblings, index, child, childCount, open, onToggle, onEdit, onAddChild }: { c: Category; siblings: Category[]; index: number; child?: boolean; childCount?: number; open?: boolean; onToggle?: () => void; onEdit: () => void; onAddChild?: () => void }) {
  const save = useSaveCategory();
  const del = useDeleteCategory();
  const reorder = useReorderCategories();
  const repo = useRepo();
  const nav = useNavigate();
  const [confirm, setConfirm] = useState(false);
  const move = (dir: -1 | 1) => {
    const list = [...siblings];
    const j = index + dir;
    if (j < 0 || j >= list.length) return;
    [list[index], list[j]] = [list[j], list[index]];
    reorder.mutate(list.map((x, k) => ({ id: x.id, sort_order: k })));
  };
  return (
    <div className={cn('group flex items-center gap-3 px-3 py-2.5', child && 'pl-10', c.is_archived && 'opacity-60')}>
      {!child ? (
        <button onClick={onToggle} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-expanded={open}>
          <ChevronRight className={cn('size-4 shrink-0 text-fg-subtle transition-transform', open && 'rotate-90')} />
          <CategoryIcon icon={c.icon} color={c.color} />
          <span className="truncate font-medium">{c.name}</span>
          <span className="text-[12px] text-fg-subtle">{childCount} sub</span>
          {c.is_archived && <Badge>Archived</Badge>}
        </button>
      ) : (
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <CategoryIcon icon={c.icon} color={c.color} size="sm" />
          <span className="truncate text-[14px]">{c.name}</span>
          {c.is_archived && <Badge>Archived</Badge>}
        </div>
      )}
      <div className="flex opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
        <Button variant="ghost" size="icon-sm" aria-label="Move up" onClick={() => move(-1)} disabled={index === 0}><ArrowUp /></Button>
        <Button variant="ghost" size="icon-sm" aria-label="Move down" onClick={() => move(1)} disabled={index === siblings.length - 1}><ArrowDown /></Button>
      </div>
      <Menu>
        <MenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${c.name}`}><MoreHorizontal /></Button>
        </MenuTrigger>
        <MenuContent>
          <MenuItem icon={<Pencil />} onSelect={onEdit}>Edit</MenuItem>
          {onAddChild && <MenuItem icon={<Plus />} onSelect={onAddChild}>Add subcategory</MenuItem>}
          {c.category_type === 'expense' && <MenuItem icon={<Target />} onSelect={() => nav('/budgets')}>Set a budget</MenuItem>}
          <MenuSeparator />
          <MenuItem icon={c.is_archived ? <ArchiveRestore /> : <Archive />} onSelect={() => save.mutate({ ...c, is_archived: !c.is_archived }, { onSuccess: () => toast.success(c.is_archived ? 'Restored' : 'Archived — history is kept') })}>
            {c.is_archived ? 'Restore' : 'Archive'}
          </MenuItem>
          <MenuItem
            icon={<Trash2 />}
            danger
            onSelect={async () => {
              const u = await repo.categoryUsage(c.id);
              if (u.transactions || u.budgets || u.children) {
                toast.error(`Can't delete: used by ${[u.transactions && `${u.transactions} transactions`, u.budgets && `${u.budgets} budgets`, u.children && `${u.children} subcategories`].filter(Boolean).join(', ')}. Archive it instead.`);
              } else setConfirm(true);
            }}
          >
            Delete
          </MenuItem>
        </MenuContent>
      </Menu>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title={`Delete ${c.name}?`}
        description="Nothing uses this category, so it can be removed safely."
        loading={del.isPending}
        onConfirm={async () => {
          await del.mutateAsync(c.id);
          setConfirm(false);
          toast.success('Category deleted');
        }}
      />
    </div>
  );
}

function CategoryDialog({ category, parentId, categories, type, onClose }: { category?: Category; parentId?: string | null; categories: Category[]; type: CategoryType; onClose: () => void }) {
  const save = useSaveCategory();
  const parentDefault = category ? category.parent_category_id : parentId ?? null;
  const parentCat = categories.find((c) => c.id === parentDefault);
  const [name, setName] = useState(category?.name ?? '');
  const [parent, setParent] = useState<string | null>(parentDefault);
  const [icon, setIcon] = useState(category?.icon ?? parentCat?.icon ?? 'tag');
  const [color, setColor] = useState(category?.color ?? parentCat?.color ?? CATEGORY_COLORS[0]);
  const [ctype, setCtype] = useState<CategoryType>(category?.category_type ?? parentCat?.category_type ?? type);
  const [err, setErr] = useState<string | null>(null);
  const parents = categories.filter((c) => !c.parent_category_id && c.id !== category?.id && c.category_type === ctype && !c.is_archived);
  const hasChildren = category ? categories.some((c) => c.parent_category_id === category.id) : false;

  const submit = async () => {
    if (!name.trim()) return setErr('Enter a name');
    await save.mutateAsync({
      id: category?.id, name: name.trim(), parent_category_id: parent, icon, color, category_type: ctype, is_archived: category?.is_archived ?? false,
      sort_order: category?.sort_order ?? categories.filter((c) => (c.parent_category_id ?? null) === parent).length,
    });
    toast.success(category ? 'Category updated' : 'Category created');
    onClose();
  };

  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={category ? 'Edit category' : parent ? 'New subcategory' : 'New category'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={submit} loading={save.isPending}>Save</Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex items-end gap-3">
          <CategoryIcon icon={icon} color={color} size="lg" />
          <Field label="Name" error={err ?? undefined} className="flex-1">
            <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder="e.g. Biryani, Pet care, EMI" />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Type">
            <Select value={ctype} onChange={(e) => { setCtype(e.target.value as CategoryType); setParent(null); }} disabled={!!category && hasChildren}>
              <option value="expense">Expense</option>
              <option value="income">Income</option>
            </Select>
          </Field>
          <Field label="Parent" hint={hasChildren ? 'Has subcategories, so it stays top-level' : undefined}>
            <Select value={parent ?? ''} onChange={(e) => setParent(e.target.value || null)} disabled={hasChildren}>
              <option value="">None (top-level)</option>
              {parents.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
          </Field>
        </div>
        <div>
          <p className="mb-1.5 text-[13px] font-medium text-fg-muted">Colour</p>
          <div className="flex flex-wrap gap-2">
            {CATEGORY_COLORS.map((c) => (
              <button key={c} onClick={() => setColor(c)} aria-label={`Colour ${c}`} className={cn('h-8 w-8 rounded-full ring-offset-2 ring-offset-surface', color === c && 'ring-2 ring-fg')} style={{ background: c }} />
            ))}
          </div>
        </div>
        <div>
          <p className="mb-1.5 text-[13px] font-medium text-fg-muted">Icon</p>
          <div className="grid grid-cols-9 gap-1.5 sm:grid-cols-12">
            {CATEGORY_ICONS.filter((i) => ICONS[i]).map((i) => {
              const I = ICONS[i];
              return (
                <button key={i} onClick={() => setIcon(i)} aria-label={i} className={cn('flex h-9 w-9 items-center justify-center rounded-lg border', icon === i ? 'border-fg bg-surface-2' : 'border-transparent hover:bg-surface-2')}>
                  <I className="size-4" />
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </Dialog>
  );
}
