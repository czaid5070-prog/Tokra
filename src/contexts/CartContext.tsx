// v3 - Multi-Pack CartContext supporting distinct pack lines per product (lineKey = productId::packMultiplier) + legacy migration
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { CartItem, LocalOrderRecord, Product, SavedCustomerProfile } from '../types';
import {
  formatPackShortLabel,
  getDefaultPackOption,
  makeCartLineKey,
  normalizeProductUnit,
} from '../utils/packSizes';

const CART_KEY = 'tokra_cart_v1';
const PROFILE_KEY = 'tokra_customer_profile_v2';
const HISTORY_KEY = 'tokra_order_history_v1';

interface CartContextValue {
  items: CartItem[];
  setPackItemCount: (product: Product, packMultiplier: number, packCount: number) => void;
  addOrUpdateItem: (product: Product, qty: number) => void;
  removeLine: (lineKey: string) => void;
  removeItem: (idOrLineKey: string) => void;
  clearCart: () => void;
  syncCartWithProducts: (products: Product[]) => void;
  loadRepeatOrder: (order: LocalOrderRecord, products: Product[]) => void;
  savedProfile: SavedCustomerProfile | null;
  saveCustomerProfile: (profile: SavedCustomerProfile) => void;
  orderHistory: LocalOrderRecord[];
  addOrderToHistory: (order: LocalOrderRecord) => void;
  updateLocalOrderStatus: (orderId: string, status: LocalOrderRecord['status']) => void;
}

const CartContext = createContext<CartContextValue | null>(null);

function normalizeCartItem(raw: CartItem): CartItem | null {
  if (!raw || !raw.product || !raw.product.id) return null;
  const unit = normalizeProductUnit(raw.product.unit);
  const prod: Product = { ...raw.product, unit };
  const hasPackMeta =
    typeof raw.packMultiplier === 'number' &&
    Number.isFinite(raw.packMultiplier) &&
    raw.packMultiplier > 0 &&
    typeof raw.packCount === 'number' &&
    Number.isFinite(raw.packCount) &&
    raw.packCount >= 1;

  if (hasPackMeta) {
    const packMultiplier = Number(raw.packMultiplier!.toFixed(3));
    const packCount = Math.max(1, Math.round(raw.packCount!));
    const qty = Number((packMultiplier * packCount).toFixed(3));
    const packLabel = raw.packLabel?.trim() || formatPackShortLabel(packMultiplier, unit);
    return {
      lineKey: raw.lineKey || makeCartLineKey(prod.id, packMultiplier),
      product: prod,
      qty,
      packMultiplier,
      packCount,
      packLabel,
    };
  }

  const rawQty = Number(raw.qty);
  if (!Number.isFinite(rawQty) || rawQty <= 0) return null;
  const packMultiplier = Number(rawQty.toFixed(3));
  const packCount = 1;
  return {
    lineKey: raw.lineKey || makeCartLineKey(prod.id, packMultiplier),
    product: prod,
    qty: packMultiplier,
    packMultiplier,
    packCount,
    packLabel: formatPackShortLabel(packMultiplier, unit),
  };
}

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<CartItem[]>(() => {
    try {
      const raw = localStorage.getItem(CART_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as CartItem[];
      if (!Array.isArray(parsed)) return [];
      return parsed
        .map(normalizeCartItem)
        .filter((item): item is CartItem => item !== null);
    } catch {
      return [];
    }
  });

  const [savedProfile, setSavedProfile] = useState<SavedCustomerProfile | null>(() => {
    try {
      const raw = localStorage.getItem(PROFILE_KEY);
      return raw ? (JSON.parse(raw) as SavedCustomerProfile) : null;
    } catch {
      return null;
    }
  });

  const [orderHistory, setOrderHistory] = useState<LocalOrderRecord[]>(() => {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      return raw ? (JSON.parse(raw) as LocalOrderRecord[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(CART_KEY, JSON.stringify(items));
    } catch {
      // ignore
    }
  }, [items]);

  const setPackItemCount = useCallback(
    (product: Product, packMultiplier: number, packCount: number) => {
      const unit = normalizeProductUnit(product.unit);
      const safeProd: Product = { ...product, unit };
      const normalizedMult = Number(Number(packMultiplier || 1).toFixed(3));
      const lineKey = makeCartLineKey(safeProd.id, normalizedMult);
      const nextCount = Math.round(packCount);

      setItems((prev) => {
        if (!Number.isFinite(normalizedMult) || normalizedMult <= 0 || nextCount <= 0) {
          return prev.filter((item) => (item.lineKey || makeCartLineKey(item.product.id, item.packMultiplier ?? item.qty)) !== lineKey);
        }

        // Enforce stock ceiling across all pack lines of this product when stockQty is finite
        let clampedCount = Math.min(100, nextCount);
        if (safeProd.stockQty != null && Number.isFinite(Number(safeProd.stockQty))) {
          const stockLimit = Number(safeProd.stockQty);
          const otherLinesQty = prev.reduce((sum, item) => {
            const key = item.lineKey || makeCartLineKey(item.product.id, item.packMultiplier ?? item.qty);
            if (item.product.id === safeProd.id && key !== lineKey) {
              return sum + item.qty;
            }
            return sum;
          }, 0);
          const remainingStock = Math.max(0, stockLimit - otherLinesQty);
          const maxPacksAllowed = Math.floor((remainingStock + 0.0001) / normalizedMult);
          clampedCount = Math.min(clampedCount, maxPacksAllowed);
          if (clampedCount <= 0) {
            return prev.filter((item) => (item.lineKey || makeCartLineKey(item.product.id, item.packMultiplier ?? item.qty)) !== lineKey);
          }
        }

        const totalQty = Number((normalizedMult * clampedCount).toFixed(3));
        const packLabel = formatPackShortLabel(normalizedMult, unit);
        const nextLine: CartItem = {
          lineKey,
          product: safeProd,
          qty: totalQty,
          packMultiplier: normalizedMult,
          packCount: clampedCount,
          packLabel,
        };

        const exists = prev.some(
          (i) => (i.lineKey || makeCartLineKey(i.product.id, i.packMultiplier ?? i.qty)) === lineKey
        );
        if (exists) {
          return prev.map((i) =>
            (i.lineKey || makeCartLineKey(i.product.id, i.packMultiplier ?? i.qty)) === lineKey
              ? nextLine
              : i
          );
        }
        return [...prev, nextLine];
      });
    },
    []
  );

  // Legacy single-qty setter retained for backwards compatibility
  const addOrUpdateItem = useCallback((product: Product, qty: number) => {
    const unit = normalizeProductUnit(product.unit);
    const safeProd: Product = { ...product, unit };
    setItems((prev) => {
      if (qty <= 0) {
        return prev.filter((item) => item.product.id !== safeProd.id);
      }
      const normalizedQty = Number(qty.toFixed(3));
      const existing = prev.find((i) => i.product.id === safeProd.id);
      if (existing) {
        const mult = existing.packMultiplier ?? normalizedQty;
        const count =
          existing.packMultiplier && existing.packMultiplier > 0
            ? Math.max(1, Math.round(normalizedQty / existing.packMultiplier))
            : 1;
        const lineKey = makeCartLineKey(safeProd.id, mult);
        return prev.map((i) =>
          i === existing
            ? {
                lineKey,
                product: safeProd,
                qty: Number((mult * count).toFixed(3)),
                packMultiplier: mult,
                packCount: count,
                packLabel: formatPackShortLabel(mult, unit),
              }
            : i
        );
      }
      const lineKey = makeCartLineKey(safeProd.id, normalizedQty);
      return [
        ...prev,
        {
          lineKey,
          product: safeProd,
          qty: normalizedQty,
          packMultiplier: normalizedQty,
          packCount: 1,
          packLabel: formatPackShortLabel(normalizedQty, unit),
        },
      ];
    });
  }, []);

  const removeLine = useCallback((lineKey: string) => {
    setItems((prev) =>
      prev.filter(
        (i) => (i.lineKey || makeCartLineKey(i.product.id, i.packMultiplier ?? i.qty)) !== lineKey
      )
    );
  }, []);

  const removeItem = useCallback((idOrLineKey: string) => {
    setItems((prev) =>
      prev.filter((i) => {
        const key = i.lineKey || makeCartLineKey(i.product.id, i.packMultiplier ?? i.qty);
        return key !== idOrLineKey && i.product.id !== idOrLineKey;
      })
    );
  }, []);

  const clearCart = useCallback(() => setItems([]), []);

  const syncCartWithProducts = useCallback((products: Product[]) => {
    if (!Array.isArray(products) || products.length === 0) return;
    const byId = new Map<string, Product>();
    for (const p of products) {
      if (p?.id) byId.set(p.id, { ...p, unit: normalizeProductUnit(p.unit) });
    }
    setItems((prev) => {
      if (prev.length === 0) return prev;
      let changed = false;
      const usedStockByProd = new Map<string, number>();
      const next: CartItem[] = [];
      for (const rawItem of prev) {
        const live = byId.get(rawItem.product.id);
        if (!live) {
          changed = true;
          continue;
        }
        if (!live.inStock || !(Number(live.pricePerUnit) > 0)) {
          changed = true;
          continue;
        }
        const mult =
          typeof rawItem.packMultiplier === 'number' && rawItem.packMultiplier > 0
            ? Number(rawItem.packMultiplier.toFixed(3))
            : Number(rawItem.qty.toFixed(3));
        let count =
          typeof rawItem.packCount === 'number' && rawItem.packCount >= 1
            ? Math.round(rawItem.packCount)
            : 1;
        let nextQty = Number((mult * count).toFixed(3));

        if (live.stockQty != null && Number.isFinite(Number(live.stockQty))) {
          const avail = Math.max(0, Number(live.stockQty) - (usedStockByProd.get(live.id) ?? 0));
          if (avail <= 0) {
            changed = true;
            continue;
          }
          if (nextQty > avail + 0.0001) {
            const maxPacks = Math.floor((avail + 0.0001) / mult);
            if (maxPacks <= 0) {
              changed = true;
              continue;
            }
            count = maxPacks;
            nextQty = Number((mult * count).toFixed(3));
            changed = true;
          }
          usedStockByProd.set(live.id, Number(((usedStockByProd.get(live.id) ?? 0) + nextQty).toFixed(3)));
        }

        const lineKey = makeCartLineKey(live.id, mult);
        const packLabel = formatPackShortLabel(mult, live.unit);
        if (
          live.pricePerUnit !== rawItem.product.pricePerUnit ||
          live.nameEn !== rawItem.product.nameEn ||
          live.unit !== rawItem.product.unit ||
          live.stockQty !== rawItem.product.stockQty ||
          live.inStock !== rawItem.product.inStock ||
          rawItem.lineKey !== lineKey ||
          rawItem.packLabel !== packLabel
        ) {
          changed = true;
        }
        next.push({
          lineKey,
          product: live,
          qty: nextQty,
          packMultiplier: mult,
          packCount: count,
          packLabel,
        });
      }
      return changed ? next : prev;
    });
  }, []);

  const loadRepeatOrder = useCallback((order: LocalOrderRecord, products: Product[]) => {
    const nextItems: CartItem[] = [];
    for (const oi of order.items) {
      const liveProd =
        products.find((p) => p.id === oi.productId) ??
        products.find((p) => p.nameEn.toLowerCase() === oi.nameEn.toLowerCase());
      const unit = normalizeProductUnit(liveProd?.unit ?? oi.unit);
      const packMultiplier =
        typeof oi.packMultiplier === 'number' && oi.packMultiplier > 0
          ? Number(oi.packMultiplier.toFixed(3))
          : oi.qty > 0
          ? Number(oi.qty.toFixed(3))
          : getDefaultPackOption(unit).multiplier;
      const packCount =
        typeof oi.packCount === 'number' && oi.packCount >= 1
          ? Math.round(oi.packCount)
          : 1;
      const totalQty = Number((packMultiplier * packCount).toFixed(3));
      const packLabel = oi.packLabel?.trim() || formatPackShortLabel(packMultiplier, unit);

      if (liveProd) {
        if (liveProd.inStock) {
          nextItems.push({
            lineKey: makeCartLineKey(liveProd.id, packMultiplier),
            product: { ...liveProd, unit },
            qty: totalQty,
            packMultiplier,
            packCount,
            packLabel,
          });
        }
      } else if (products.length === 0) {
        nextItems.push({
          lineKey: makeCartLineKey(oi.productId, packMultiplier),
          product: {
            id: oi.productId,
            nameEn: oi.nameEn,
            nameUr: oi.nameUr,
            category: 'everyday',
            unit,
            pricePerUnit: oi.pricePerUnit,
            imageUrl: '',
            inStock: true,
            showOnHome: true,
            sortOrder: 0,
          },
          qty: totalQty,
          packMultiplier,
          packCount,
          packLabel,
        });
      }
    }
    setItems(nextItems);
  }, []);

  const saveCustomerProfile = (profile: SavedCustomerProfile) => {
    setSavedProfile(profile);
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
    } catch {
      // ignore
    }
  };

  const addOrderToHistory = (order: LocalOrderRecord) => {
    setOrderHistory((prev) => {
      const updated = [order, ...prev.filter((o) => o.id !== order.id)].slice(0, 30);
      try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });
  };

  const updateLocalOrderStatus = (orderId: string, status: LocalOrderRecord['status']) => {
    setOrderHistory((prev) => {
      const updated = prev.map((o) => (o.id === orderId ? { ...o, status } : o));
      try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(updated));
      } catch {
        // ignore
      }
      return updated;
    });
  };

  return (
    <CartContext.Provider
      value={{
        items,
        setPackItemCount,
        addOrUpdateItem,
        removeLine,
        removeItem,
        clearCart,
        syncCartWithProducts,
        loadRepeatOrder,
        savedProfile,
        saveCustomerProfile,
        orderHistory,
        addOrderToHistory,
        updateLocalOrderStatus,
      }}
    >
      {children}
    </CartContext.Provider>
  );
};

export function useCart() {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used inside CartProvider');
  return ctx;
}
