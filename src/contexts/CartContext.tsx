// v4 - Option A Auto-Merge CartContext: strictly ONE single merged line per product.id
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { CartItem, LocalOrderRecord, Product, SavedCustomerProfile } from '../types';
import {
  formatPackShortLabel,
  getDefaultPackOption,
  getNextSteppedQty,
  getPrevSteppedQty,
  normalizeProductUnit,
  snapToValidSteppedQty,
} from '../utils/packSizes';

const CART_KEY = 'tokra_cart_v1';
const PROFILE_KEY = 'tokra_customer_profile_v2';
const HISTORY_KEY = 'tokra_order_history_v1';

interface CartContextValue {
  items: CartItem[];
  setProductQty: (product: Product, qty: number) => void;
  stepProductQty: (product: Product, direction: 1 | -1) => void;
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

export function buildMergedCartItem(product: Product, rawQty: number): CartItem | null {
  const unit = normalizeProductUnit(product.unit);
  const safeProd: Product = { ...product, unit };
  const snappedQty = snapToValidSteppedQty(unit, rawQty, safeProd.stockQty);
  if (snappedQty <= 0) return null;
  return {
    lineKey: safeProd.id,
    product: safeProd,
    qty: snappedQty,
    packMultiplier: snappedQty,
    packCount: 1,
    packLabel: formatPackShortLabel(snappedQty, unit),
  };
}

export function mergeCartItemsByProduct(rawItems: CartItem[]): CartItem[] {
  const order: string[] = [];
  const byProd = new Map<string, { product: Product; totalQty: number }>();

  for (const raw of rawItems) {
    if (!raw || !raw.product || !raw.product.id) continue;
    const unit = normalizeProductUnit(raw.product.unit);
    const prod: Product = { ...raw.product, unit };
    let lineQty = Number(raw.qty);
    if (
      typeof raw.packMultiplier === 'number' &&
      Number.isFinite(raw.packMultiplier) &&
      raw.packMultiplier > 0 &&
      typeof raw.packCount === 'number' &&
      Number.isFinite(raw.packCount) &&
      raw.packCount >= 1
    ) {
      lineQty = Number((raw.packMultiplier * Math.round(raw.packCount)).toFixed(3));
    }
    if (!Number.isFinite(lineQty) || lineQty <= 0) continue;

    const prev = byProd.get(prod.id);
    if (prev) {
      prev.product = prod;
      prev.totalQty = Number((prev.totalQty + lineQty).toFixed(3));
    } else {
      order.push(prod.id);
      byProd.set(prod.id, { product: prod, totalQty: Number(lineQty.toFixed(3)) });
    }
  }

  const merged: CartItem[] = [];
  for (const pid of order) {
    const entry = byProd.get(pid);
    if (!entry) continue;
    const item = buildMergedCartItem(entry.product, entry.totalQty);
    if (item) merged.push(item);
  }
  return merged;
}

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<CartItem[]>(() => {
    try {
      const raw = localStorage.getItem(CART_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as CartItem[];
      if (!Array.isArray(parsed)) return [];
      return mergeCartItemsByProduct(parsed);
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

  const setProductQty = useCallback((product: Product, qty: number) => {
    const unit = normalizeProductUnit(product.unit);
    const safeProd: Product = { ...product, unit };

    setItems((prev) => {
      if (!Number.isFinite(qty) || qty <= 0) {
        return prev.filter((item) => item.product.id !== safeProd.id);
      }
      const nextLine = buildMergedCartItem(safeProd, qty);
      if (!nextLine) {
        return prev.filter((item) => item.product.id !== safeProd.id);
      }
      const exists = prev.some((i) => i.product.id === safeProd.id);
      if (exists) {
        // Collapse any legacy duplicate rows while preserving the product's first slot position
        let replaced = false;
        const next: CartItem[] = [];
        for (const item of prev) {
          if (item.product.id === safeProd.id) {
            if (!replaced) {
              next.push(nextLine);
              replaced = true;
            }
          } else {
            next.push(item);
          }
        }
        return next;
      }
      return [...prev, nextLine];
    });
  }, []);

  const stepProductQty = useCallback((product: Product, direction: 1 | -1) => {
    const unit = normalizeProductUnit(product.unit);
    const safeProd: Product = { ...product, unit };

    setItems((prev) => {
      const currentQty = prev
        .filter((i) => i.product.id === safeProd.id)
        .reduce((sum, i) => sum + i.qty, 0);

      if (direction === 1) {
        const nextQty = getNextSteppedQty(unit, currentQty, safeProd.stockQty);
        if (nextQty === null) return prev;
        const nextLine = buildMergedCartItem(safeProd, nextQty);
        if (!nextLine) return prev;
        const exists = prev.some((i) => i.product.id === safeProd.id);
        if (!exists) return [...prev, nextLine];
        let replaced = false;
        const next: CartItem[] = [];
        for (const item of prev) {
          if (item.product.id === safeProd.id) {
            if (!replaced) {
              next.push(nextLine);
              replaced = true;
            }
          } else {
            next.push(item);
          }
        }
        return next;
      }

      const prevQty = getPrevSteppedQty(unit, currentQty);
      if (prevQty <= 0) {
        return prev.filter((item) => item.product.id !== safeProd.id);
      }
      const nextLine = buildMergedCartItem(safeProd, prevQty);
      if (!nextLine) {
        return prev.filter((item) => item.product.id !== safeProd.id);
      }
      let replaced = false;
      const next: CartItem[] = [];
      for (const item of prev) {
        if (item.product.id === safeProd.id) {
          if (!replaced) {
            next.push(nextLine);
            replaced = true;
          }
        } else {
          next.push(item);
        }
      }
      return next;
    });
  }, []);

  const setPackItemCount = useCallback(
    (product: Product, packMultiplier: number, packCount: number) => {
      const nextCount = Math.round(packCount);
      if (!Number.isFinite(packMultiplier) || packMultiplier <= 0 || nextCount <= 0) {
        setProductQty(product, 0);
        return;
      }
      const mergedTotal = Number((packMultiplier * nextCount).toFixed(3));
      setProductQty(product, mergedTotal);
    },
    [setProductQty]
  );

  const addOrUpdateItem = useCallback(
    (product: Product, qty: number) => {
      setProductQty(product, qty);
    },
    [setProductQty]
  );

  const removeLine = useCallback((lineKey: string) => {
    setItems((prev) =>
      prev.filter((i) => i.lineKey !== lineKey && i.product.id !== lineKey)
    );
  }, []);

  const removeItem = useCallback((idOrLineKey: string) => {
    setItems((prev) =>
      prev.filter((i) => i.lineKey !== idOrLineKey && i.product.id !== idOrLineKey)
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
      const mergedInput = mergeCartItemsByProduct(prev);
      let changed = mergedInput.length !== prev.length;
      const next: CartItem[] = [];
      for (const rawItem of mergedInput) {
        const live = byId.get(rawItem.product.id);
        if (!live || !live.inStock || !(Number(live.pricePerUnit) > 0)) {
          changed = true;
          continue;
        }
        const rebuilt = buildMergedCartItem(live, rawItem.qty);
        if (!rebuilt) {
          changed = true;
          continue;
        }
        if (
          live.pricePerUnit !== rawItem.product.pricePerUnit ||
          live.nameEn !== rawItem.product.nameEn ||
          live.unit !== rawItem.product.unit ||
          live.stockQty !== rawItem.product.stockQty ||
          live.inStock !== rawItem.product.inStock ||
          rawItem.lineKey !== rebuilt.lineKey ||
          rawItem.packLabel !== rebuilt.packLabel ||
          rawItem.qty !== rebuilt.qty ||
          rawItem.packMultiplier !== rebuilt.packMultiplier ||
          rawItem.packCount !== rebuilt.packCount
        ) {
          changed = true;
        }
        next.push(rebuilt);
      }
      return changed ? next : prev;
    });
  }, []);

  const loadRepeatOrder = useCallback((order: LocalOrderRecord, products: Product[]) => {
    const rawItems: CartItem[] = [];
    for (const oi of order.items) {
      const liveProd =
        products.find((p) => p.id === oi.productId) ??
        products.find((p) => p.nameEn.toLowerCase() === oi.nameEn.toLowerCase());
      const unit = normalizeProductUnit(liveProd?.unit ?? oi.unit);
      const totalQty =
        typeof oi.packMultiplier === 'number' &&
        oi.packMultiplier > 0 &&
        typeof oi.packCount === 'number' &&
        oi.packCount >= 1
          ? Number((oi.packMultiplier * Math.round(oi.packCount)).toFixed(3))
          : oi.qty > 0
          ? Number(oi.qty.toFixed(3))
          : getDefaultPackOption(unit).multiplier;

      if (liveProd) {
        if (liveProd.inStock) {
          rawItems.push({
            lineKey: liveProd.id,
            product: { ...liveProd, unit },
            qty: totalQty,
            packMultiplier: totalQty,
            packCount: 1,
            packLabel: formatPackShortLabel(totalQty, unit),
          });
        }
      } else if (products.length === 0) {
        rawItems.push({
          lineKey: oi.productId,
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
          packMultiplier: totalQty,
          packCount: 1,
          packLabel: formatPackShortLabel(totalQty, unit),
        });
      }
    }
    setItems(mergeCartItemsByProduct(rawItems));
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
        setProductQty,
        stepProductQty,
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
