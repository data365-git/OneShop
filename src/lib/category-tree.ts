// Kategoriya daraxti yordamchilari (toza funksiyalar - testlanadi).
// Katalog va Omborxona filtrlarida "ota kategoriya = o'zi + barcha bolalari".

export interface CategoryNode {
  id: string;
  parentId?: string | null;
}

/** Kategoriya id'si va uning barcha avlodlari (rekursiv, tsikldan himoyalangan). */
export function categoryAndDescendantIds(categories: CategoryNode[], rootId: string): string[] {
  const children = new Map<string, string[]>();
  for (const c of categories) {
    if (!c.parentId) continue;
    const a = children.get(c.parentId) ?? [];
    a.push(c.id);
    children.set(c.parentId, a);
  }
  const seen = new Set<string>([rootId]);
  const out = [rootId];
  for (let i = 0; i < out.length; i++) {
    for (const k of children.get(out[i]) ?? []) {
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(k);
    }
  }
  return out;
}

/** Ro'yxatni daraxt tartibida (ota, uning bolalari...) va chuqurligi bilan qaytaradi. */
export function flattenCategories<T extends CategoryNode>(categories: T[]): (T & { depth: number })[] {
  const ids = new Set(categories.map((c) => c.id));
  const byParent = new Map<string | null, T[]>();
  for (const c of categories) {
    // Ota topilmasa - ildiz sifatida ko'rsatiladi
    const key = c.parentId && ids.has(c.parentId) ? c.parentId : null;
    const a = byParent.get(key) ?? [];
    a.push(c);
    byParent.set(key, a);
  }
  const out: (T & { depth: number })[] = [];
  const seen = new Set<string>();
  const walk = (parent: string | null, depth: number) => {
    for (const c of byParent.get(parent) ?? []) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      out.push({ ...c, depth });
      walk(c.id, depth + 1);
    }
  };
  walk(null, 0);
  return out;
}
