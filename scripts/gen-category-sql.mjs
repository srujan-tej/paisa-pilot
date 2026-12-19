// Prints the VALUES list used by public.seed_starter_categories() from src/lib/finance/starterCategories.ts
// Usage: node --experimental-strip-types scripts/gen-category-sql.mjs
import { STARTER_CATEGORIES } from '../src/lib/finance/starterCategories.ts';
const q = (s) => `'${s.replace(/'/g, "''")}'`;
const rows = [];
STARTER_CATEGORIES.forEach((g, gi) => {
  rows.push(`(${q(g.name)}, null, ${q(g.icon)}, ${q(g.color)}, ${q(g.type)}, ${gi})`);
  g.children.forEach((c, ci) => rows.push(`(${q(c)}, ${q(g.name)}, ${q(g.icon)}, ${q(g.color)}, ${q(g.type)}, ${ci})`));
});
console.log(rows.join(',\n      '));
