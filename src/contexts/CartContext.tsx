// v2
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { CartItem, LocalOrderRecord, Product, SavedCustomerProfile } from '../types';

const CART_KEY = 'tokra_cart_v1';
const PROFILE_KEY = 'tokra_customer_profile_v2';
const HISTORY_KEY = 'tokra_order_history_v1';

interface CartContextValue {
  items: CartItem[];
  addOrUpdateItem: (product: Product, qty: number) => void;
  removeItem: (productId: string) => void;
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

export const CartProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<CartItem[]>(() => {
    try {
      const raw = localStorage.getItem(CART_KEY);
      return raw ? (JSON.parse(raw) as CartItem[]) : [];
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

  const addOrUpdateItem = (product: Product, qty: number) => {
    setItems((prev) => {
      if (qty <= 0) {
        return prev.filter((item) => item.product.id !== product.id);
      }
      const existing = prev.find((i) => i.product.id === product.id);
      if (existing) {
        return prev.map((i) => (i.product.id === product.id ? { product, qty } : i));
      }
      return [...prev, { product, qty }];
    });
  };

  const removeItem = (productId: string) => {
    setItems((prev) => prev.filter((i) => i.product.id !== productId));
  };

  const clearCart = () => setItems([]);

  const syncCartWithProducts = useCallback((products: Product[]) => {
    if (!Array.isArray(products) || products.length === 0) return;
    const byId = new Map<string, Product>();
    for (const p of products) {
      if (p?.id) byId.set(p.id, p);
    }
    setItems((prev) => {
      if (prev.length === 0) return prev;
      let changed = false;
      const next: CartItem[] = [];
      for (const item of prev) {
        const live = byId.get(item.product.id);
        if (!live) {
          changed = true;
          continue;
        }
        if (!live.inStock || !(Number(live.pricePerUnit) > 0)) {
          changed = true;
          continue;
        }
        let nextQty = item.qty;
        if (live.stockQty != null && Number.isFinite(Number(live.stockQty))) {
          const avail = Number(live.stockQty);
          if (avail <= 0) {
            changed = true;
            continue;
          }
          if (nextQty > avail) {
            nextQty = Number(avail.toFixed(3));
            changed = true;
          }
        }
        if (
          live.pricePerUnit !== item.product.pricePerUnit ||
          live.nameEn !== item.product.nameEn ||
          live.unit !== item.product.unit ||
          live.stockQty !== item.product.stockQty ||
          live.inStock !== item.product.inStock
        ) {
          changed = true;
        }
        next.push({ product: live, qty: nextQty });
      }
      return changed ? next : prev;
    });
  }, []);

  const loadRepeatOrder = (order: LocalOrderRecord, products: Product[]) => {
    const nextItems: CartItem[] = [];
    for (const oi of order.items) {
      const liveProd =
        products.find((p) => p.id === oi.productId) ??
        products.find((p) => p.nameEn.toLowerCase() === oi.nameEn.toLowerCase());
      if (liveProd) {
        if (liveProd.inStock) {
          nextItems.push({ product: liveProd, qty: oi.qty });
        }
      } else if (products.length === 0) {
        nextItems.push({
          product: {
            id: oi.productId,
            nameEn: oi.nameEn,
            nameUr: oi.nameUr,
            category: 'everyday',
            unit: oi.unit,
            pricePerUnit: oi.pricePerUnit,
            imageUrl: '',
            inStock: true,
            showOnHome: true,
            sortOrder: 0,
          },
          qty: oi.qty,
        });
      }
    }
    setItems(nextItems);
  };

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
        addOrUpdateItem,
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
