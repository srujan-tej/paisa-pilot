import { useMemo } from 'react';
import type { Account, Category, CategoryType } from '@/types/domain';
import { ACCOUNT_TYPE_LABELS } from '@/types/domain';
import { buildCategoryIndex } from '@/lib/finance/ledger';
import { Select } from '@/components/ui/primitives';

/** Grouped native select: parent categories as optgroups (selectable as "All …"), children inside. */
export function CategorySelect({
  categories,
  value,
  onChange,
  type,
  includeArchived = false,
  placeholder = 'Select category',
  allowNone = false,
  noneLabel = 'None',
  id,
  className,
  ...rest
}: {
  categories: Category[];
  value: string | null;
  onChange: (id: string | null) => void;
  type?: CategoryType;
  includeArchived?: boolean;
  placeholder?: string;
  allowNone?: boolean;
  noneLabel?: string;
  id?: string;
  className?: string;
  'aria-invalid'?: boolean;
}) {
  const groups = useMemo(() => {
    const visible = categories.filter((c) => (includeArchived || !c.is_archived || c.id === value) && (!type || c.category_type === type));
    const idx = buildCategoryIndex(visible);
    return (idx.children.get(null) ?? []).map((p) => ({ parent: p, children: idx.children.get(p.id) ?? [] }));
  }, [categories, includeArchived, type, value]);
  return (
    <Select id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} className={className} {...rest}>
      <option value="" disabled={!allowNone}>
        {allowNone ? noneLabel : placeholder}
      </option>
      {groups.map(({ parent, children }) =>
        children.length ? (
          <optgroup key={parent.id} label={parent.name}>
            <option value={parent.id}>{parent.name} (general)</option>
            {children.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.is_archived ? ' (archived)' : ''}
              </option>
            ))}
          </optgroup>
        ) : (
          <option key={parent.id} value={parent.id}>
            {parent.name}
          </option>
        ),
      )}
    </Select>
  );
}

export function AccountSelect({
  accounts,
  value,
  onChange,
  exclude,
  placeholder = 'Select account',
  allowAll,
  id,
  className,
}: {
  accounts: Account[];
  value: string | null;
  onChange: (id: string | null) => void;
  exclude?: string | null;
  placeholder?: string;
  allowAll?: boolean;
  id?: string;
  className?: string;
}) {
  const list = accounts.filter((a) => (a.is_active || a.id === value) && a.id !== exclude);
  return (
    <Select id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value || null)} className={className}>
      <option value="" disabled={!allowAll}>
        {allowAll ? 'All accounts' : placeholder}
      </option>
      {list.map((a) => (
        <option key={a.id} value={a.id}>
          {a.name} · {ACCOUNT_TYPE_LABELS[a.account_type]}
        </option>
      ))}
    </Select>
  );
}
