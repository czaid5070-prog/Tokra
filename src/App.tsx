// v6 - Tokra Silent Luxury Shell: #F8F6F0 canvas, open #1E2420 icons, untouched official logo, staff-only PWA install
import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LogOut, Menu, RefreshCw, Search, ShoppingBag, X } from 'lucide-react';
import { AnnouncementMarquee } from './components/AnnouncementMarquee';
import { CustomerStorefront, type StorefrontViewMode } from './components/CustomerStorefront';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FloatingCartButton } from './components/FloatingCartButton';
import { Footer } from './components/Footer';
import { OfflineIndicator, StaffPWAInstallControl } from './components/PWAInstallBanner';
import { WelcomeSplash, readInitialWelcomeResolution } from './components/WelcomeSplash';
import { FlatPanelSkeleton } from './components/ui/FlatSkeleton';
import { ModalPortal, useBodyScrollLock } from './components/ui/ModalPortal';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { CartProvider, useCart } from './contexts/CartContext';
import { HERO_IMAGE_URL } from './data/seedData';
import {
  fetchBusinessSettings,
  fetchProducts,
  getCachedProducts,
  getCachedSettings,
  hasCachedProducts,
} from './lib/apiService';
import type { BusinessSettings, LocalOrderRecord, Product } from './types';
import { buildAnnouncementMarqueeText, calculateCartTotals } from './utils/calculations';

import type { AdminTab } from './components/AdminPanel';

const LazyAdminPanel = React.lazy(() =>
  import('./components/AdminPanel').then((m) => ({ default: m.AdminPanel }))
);
const LazyRiderPanel = React.lazy(() =>
  import('./components/RiderPanel').then((m) => ({ default: m.RiderPanel }))
);
const LazyLoginPage = React.lazy(() =>
  import('./components/LoginPage').then((m) => ({ default: m.LoginPage }))
);
const LazyCheckoutModal = React.lazy(() => import('./components/CheckoutModal'));
const LazyOrderConfirmationView = React.lazy(() => import('./components/OrderConfirmationView'));
const LazyOrderHistoryPage = React.lazy(() => import('./components/OrderHistoryPage'));
const LazyOrderStatusPage = React.lazy(() => import('./components/OrderStatusPage'));
const LazyCustomerReviews = React.lazy(() => import('./components/CustomerReviews'));
const LazyOwnerVaultRecoveryPage = React.lazy(() => import('./components/OwnerVaultRecoveryPage'));

type RouteView =
  | { name: 'shop' }
  | { name: 'reviews' }
  | { name: 'history' }
  | { name: 'order_status'; orderId: string }
  | { name: 'confirmation'; order: LocalOrderRecord }
  | { name: 'login' }
  | { name: 'owner_vault_recovery' }
  | { name: 'admin' }
  | { name: 'rider' };

function parseLocationRoute(): RouteView {
  const path = window.location.pathname;

  if (path.startsWith('/order/')) {
    const orderId = decodeURIComponent(path.slice(7).split('/')[0] || '');
    if (orderId) return { name: 'order_status', orderId };
  }

  if (path === '/reviews') return { name: 'reviews' };
  if (path === '/history') return { name: 'history' };
  if (path === '/login') return { name: 'login' };
  if (path === '/owner-vault-recovery') return { name: 'owner_vault_recovery' };
  if (path === '/admin') return { name: 'admin' };
  if (path === '/rider') return { name: 'rider' };

  return { name: 'shop' };
}

function PanelSkeleton() {
  return (
    <div className="w-full max-w-[1160px] mx-auto py-4">
      <FlatPanelSkeleton withKpis={false} rows={4} />
    </div>
  );
}

function AppContent() {
  const { user, role, loading: authLoading, signOut } = useAuth();
  const { items } = useCart();

  const [route, setRoute] = useState<RouteView>(() => parseLocationRoute());
  const [storefrontView, setStorefrontView] = useState<StorefrontViewMode>('home');
  const [adminTab, setAdminTab] = useState<AdminTab>('orders');
  const [products, setProducts] = useState<Product[]>(() => getCachedProducts());
  const [settings, setSettings] = useState<BusinessSettings>(() => getCachedSettings());
  const [loadingProducts, setLoadingProducts] = useState<boolean>(() => !hasCachedProducts());
  const [catalogFetched, setCatalogFetched] = useState<boolean>(() => hasCachedProducts());
  const [heroBannerReady, setHeroBannerReady] = useState<boolean>(false);
  const [splashDone, setSplashDone] = useState<boolean>(
    () => !readInitialWelcomeResolution().shouldShow
  );
  const [cartOpen, setCartOpen] = useState(false);
  const [cartMounted, setCartMounted] = useState(false);
  const [checkoutStep, setCheckoutStep] = useState<'cart' | 'checkout'>('cart');
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuMounted, setMenuMounted] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [returnToReviewsAfterLogin, setReturnToReviewsAfterLogin] = useState(false);
  const [staffRefreshNonce, setStaffRefreshNonce] = useState(0);
  const [headerSpinning, setHeaderSpinning] = useState(false);

  useBodyScrollLock(menuMounted);

  useEffect(() => {
    let active = true;
    const img = new Image();
    const markReady = () => {
      if (active) setHeroBannerReady(true);
    };
    img.onload = markReady;
    img.onerror = markReady;
    img.src = HERO_IMAGE_URL;
    if (img.complete) markReady();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (menuOpen) {
      setMenuMounted(true);
      return;
    }
    if (!menuMounted) return;
    const t = window.setTimeout(() => setMenuMounted(false), 260);
    return () => window.clearTimeout(t);
  }, [menuOpen, menuMounted]);

  useEffect(() => {
    if (cartOpen) {
      setCartMounted(true);
      return;
    }
    if (!cartMounted) return;
    const t = window.setTimeout(() => setCartMounted(false), 260);
    return () => window.clearTimeout(t);
  }, [cartOpen, cartMounted]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, [route.name, storefrontView, adminTab]);

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const navigateTo = useCallback((nextPath: string, nextRoute: RouteView) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setRoute(nextRoute);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  const openStorefrontCategory = useCallback(
    (mode: StorefrontViewMode) => {
      setMenuOpen(false);
      setStorefrontView(mode);
      if (route.name !== 'shop') {
        navigateTo('/', { name: 'shop' });
      } else {
        window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
      }
    },
    [navigateTo, route.name]
  );

  const handleToggleSearch = useCallback(() => {
    if (route.name !== 'shop') {
      navigateTo('/', { name: 'shop' });
      setSearchOpen(true);
      window.setTimeout(() => searchInputRef.current?.focus(), 100);
      return;
    }

    setSearchOpen((prev) => {
      const next = !prev;
      if (next) {
        window.setTimeout(() => searchInputRef.current?.focus(), 60);
      } else {
        setSearchQuery('');
      }
      return next;
    });
  }, [navigateTo, route.name]);

  useEffect(() => {
    const onPopState = () => setRoute(parseLocationRoute());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [menuOpen]);

  const { syncCartWithProducts } = useCart();

  const loadPublicCatalog = useCallback(async (forceFresh = false) => {
    try {
      const [prodRes, setRes] = await Promise.all([
        fetchProducts(forceFresh),
        fetchBusinessSettings(forceFresh),
      ]);

      setProducts(prodRes.products);
      if (prodRes.products.length > 0) {
        syncCartWithProducts(prodRes.products);
      }
      setSettings(setRes);
    } finally {
      setLoadingProducts(false);
      setCatalogFetched(true);
    }
  }, [syncCartWithProducts]);

  useEffect(() => {
    void loadPublicCatalog(false);
  }, [loadPublicCatalog]);

  const effectiveRole = role ?? user?.role ?? null;
  const isAdminScreen = route.name === 'admin' && effectiveRole === 'admin';
  const isCustomerLoggedIn = Boolean(user && effectiveRole === 'customer');

  useEffect(() => {
    if (authLoading) return;

    if (route.name === 'login') {
      if (effectiveRole === 'admin') {
        setAdminTab('orders');
        navigateTo('/admin', { name: 'admin' });
      } else if (effectiveRole === 'rider') {
        navigateTo('/rider', { name: 'rider' });
      } else if (effectiveRole === 'customer') {
        if (returnToReviewsAfterLogin) {
          setReturnToReviewsAfterLogin(false);
          navigateTo('/reviews', { name: 'reviews' });
        } else {
          navigateTo('/', { name: 'shop' });
        }
      }
    } else if (route.name === 'admin' && effectiveRole !== 'admin') {
      if (effectiveRole === 'rider') navigateTo('/rider', { name: 'rider' });
    } else if (route.name === 'rider' && effectiveRole !== 'rider') {
      if (effectiveRole === 'admin') navigateTo('/admin', { name: 'admin' });
    }
  }, [authLoading, effectiveRole, route.name, navigateTo, returnToReviewsAfterLogin]);

  const cartTotals = useMemo(
    () =>
      calculateCartTotals(
        items,
        settings.standardDeliveryFee ?? settings.deliveryFee,
        settings.freeDeliveryAbove
      ),
    [items, settings.standardDeliveryFee, settings.deliveryFee, settings.freeDeliveryAbove]
  );

  const brandName = settings.businessNameEn || 'Tokra';

  const isInternalRoute =
    route.name === 'admin' ||
    route.name === 'rider' ||
    route.name === 'owner_vault_recovery';
  const isStaffView = isInternalRoute || route.name === 'login';
  const isRiderScreen = route.name === 'rider' && effectiveRole === 'rider';

  const marqueeText = useMemo(
    () => buildAnnouncementMarqueeText(settings),
    [settings]
  );

  const isCheckoutOpen = cartOpen && checkoutStep === 'checkout';
  const isCartDrawerOpen = cartOpen && checkoutStep === 'cart';
  // Floating circular WhatsApp support stays visible on all customer-facing routes & Cart Drawer; hidden ONLY on Checkout + internal routes
  const showFloatingWhatsApp = !isInternalRoute && !isCheckoutOpen;
  // Compact Cart Pill stays on customer storefront/secondary routes when cart is non-empty and drawer/checkout is closed
  const showFloatingCart =
    !isInternalRoute &&
    !cartOpen &&
    route.name !== 'confirmation' &&
    route.name !== 'login' &&
    items.length > 0;
  const showFloatingDock = showFloatingWhatsApp || showFloatingCart;

  const triggerStaffRefresh = useCallback(() => {
    setStaffRefreshNonce((n) => n + 1);
    setHeaderSpinning(true);
    window.setTimeout(() => setHeaderSpinning(false), 650);
    if (isAdminScreen) {
      void loadPublicCatalog(true);
    }
  }, [isAdminScreen, loadPublicCatalog]);

  const adminNavItems: { id: AdminTab; label: string }[] = useMemo(
    () => [
      { id: 'orders', label: 'Orders' },
      { id: 'items', label: 'Items & Daily Rates' },
      { id: 'expenses', label: 'Khata Book' },
      { id: 'reports', label: 'Sales & Profit' },
      { id: 'riders', label: 'Riders & Deliveries' },
      { id: 'reviews', label: 'Reviews & Ratings' },
      { id: 'customers', label: 'Customers' },
      { id: 'watchdog', label: 'Site Health & Security' },
      { id: 'settings', label: 'Settings' },
    ],
    []
  );

  const storefrontReady = catalogFetched && heroBannerReady;

  return (
    <div className="min-h-screen w-full flex flex-col bg-[#F8F6F0] text-[#1E2420]">
      <WelcomeSplash
        storefrontReady={storefrontReady}
        onComplete={() => setSplashDone(true)}
      />

      {/* Dynamic Top Announcement Marquee Bar (WAAPI-driven smooth infinite scroll, 100% live Admin Settings driven) */}
      {!isStaffView && <AnnouncementMarquee text={marqueeText} />}

      <header className="sticky top-0 z-50 w-full bg-[#F8F6F0] border-b border-[#E4DFD3] no-print">
        <div className="w-full max-w-[1160px] mx-auto px-4 md:px-7 h-[80px] sm:h-[86px] grid grid-cols-[88px_1fr_88px] sm:grid-cols-[96px_1fr_96px] items-center gap-2">
          {/* Left: Compact Log Out pill (Rider Panel) OR Open Minimalist #1E2420 Menu Icon (Storefront & Admin) */}
          <div className="flex items-center justify-start">
            {isRiderScreen ? (
              <button
                type="button"
                onClick={async () => {
                  await signOut();
                  navigateTo('/login', { name: 'login' });
                }}
                aria-label="Log Out"
                className="min-h-[36px] px-3 rounded-lg border border-[#E4DFD3] bg-[#F8F6F0] hover:bg-[#F1EDE4] text-xs font-semibold text-[#1E2420] inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5 text-[#5B635D]" aria-hidden="true" />
                <span>Log Out</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                aria-label="Open menu"
                aria-expanded={menuOpen}
                className="w-10 h-10 rounded-lg text-[#1E2420] hover:text-[#2E7D32] hover:bg-[#F1EDE4]/70 flex items-center justify-center shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E7D32]"
              >
                <Menu className="w-6 h-6 stroke-[1.9]" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Center: Existing Official Tokra Logo Asset (/tokra-icon.png) + FRESH & CLEAN (100% Untouched) */}
          <a
            href={isAdminScreen ? '/admin' : isRiderScreen ? '/rider' : '/'}
            onClick={(e) => {
              e.preventDefault();
              if (isAdminScreen) {
                setAdminTab('orders');
                window.scrollTo({ top: 0, behavior: 'smooth' });
                return;
              }
              if (isRiderScreen) {
                window.scrollTo({ top: 0, behavior: 'smooth' });
                return;
              }
              setSearchQuery('');
              setSearchOpen(false);
              openStorefrontCategory('home');
            }}
            aria-label={`${brandName} — FRESH & CLEAN`}
            className="inline-flex flex-col items-center justify-center min-w-0 mx-auto group focus-visible:outline-none"
          >
            <img
              src="/tokra-icon.png"
              alt={brandName}
              width={50}
              height={50}
              className="h-[50px] w-[50px] object-contain shrink-0 select-none"
            />
            <span className="mt-1 text-[9.5px] sm:text-[10px] font-bold tracking-[0.24em] text-[#2E7D32] whitespace-nowrap leading-none">
              FRESH &amp; CLEAN
            </span>
          </a>

          {/* Right: Open Minimalist #1E2420 Refresh icon (Admin & Rider) OR Search + Cart icons (Storefront) */}
          <div className="flex items-center justify-end gap-1">
            {isAdminScreen || isRiderScreen ? (
              <button
                type="button"
                onClick={triggerStaffRefresh}
                aria-label="Refresh data"
                className="w-10 h-10 rounded-lg flex items-center justify-center text-[#1E2420] hover:text-[#2E7D32] hover:bg-[#F1EDE4]/70 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E7D32]"
              >
                <RefreshCw
                  key={staffRefreshNonce}
                  className={`w-5 h-5 ${headerSpinning ? 'tokra-spin-once' : ''}`}
                  aria-hidden="true"
                />
              </button>
            ) : (
              route.name !== 'login' &&
              route.name !== 'owner_vault_recovery' && (
                <>
                  <button
                    type="button"
                    onClick={handleToggleSearch}
                    aria-label="Toggle search"
                    aria-expanded={searchOpen}
                    className={`w-10 h-10 rounded-lg flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E7D32] ${
                      searchOpen
                        ? 'bg-[#EBF2EC] text-[#2E7D32]'
                        : 'text-[#1E2420] hover:text-[#2E7D32] hover:bg-[#F1EDE4]/70'
                    }`}
                  >
                    {searchOpen ? <X className="w-5 h-5" /> : <Search className="w-5 h-5 stroke-[1.9]" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => setCartOpen(true)}
                    aria-label={items.length > 0 ? `Open cart (${items.length} items)` : 'Open cart'}
                    data-testid="header-cart-button"
                    className="relative w-10 h-10 rounded-lg flex items-center justify-center text-[#1E2420] hover:text-[#2E7D32] hover:bg-[#F1EDE4]/70 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2E7D32]"
                  >
                    <ShoppingBag className="w-5 h-5 stroke-[1.9]" aria-hidden="true" />
                    {items.length > 0 && (
                      <span
                        data-testid="header-cart-badge"
                        className="absolute top-1 right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-[#2E7D32] text-[#F8F6F0] text-[9.5px] font-bold leading-none flex items-center justify-center tabular-nums"
                      >
                        {items.length}
                      </span>
                    )}
                  </button>
                </>
              )
            )}
          </div>
        </div>

        {/* Toggleable search bar directly inside sticky header (storefront only) */}
        {searchOpen && route.name === 'shop' && (
          <div className="border-t border-[#E4DFD3] bg-[#F8F6F0]">
            <div className="w-full max-w-[1160px] mx-auto px-4 md:px-7 py-2">
              <div className="relative flex items-center">
                <Search
                  className="w-4 h-4 text-[#5B635D] absolute start-1 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  ref={searchInputRef}
                  type="search"
                  maxLength={80}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search vegetables & fruits..."
                  aria-label="Search vegetables & fruits"
                  className="w-full min-h-[42px] ps-8 pe-9 py-2 bg-transparent border-0 border-b border-[#CFC8B8] focus:border-[#2E7D32] rounded-none text-sm text-[#1E2420] placeholder:text-[#5B635D] focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute end-0 w-8 h-8 rounded-lg flex items-center justify-center text-[#5B635D] hover:bg-[#F1EDE4] hover:text-[#1E2420]"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </header>

      <OfflineIndicator />

      {/* Slide-out navigation drawer: Portaled into document.body above all sticky layers */}
      {menuMounted && (
        <ModalPortal>
          <div
            className="fixed inset-0 z-[9999] no-print"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation Menu"
          >
            <button
              type="button"
              data-no-press="true"
              aria-label="Close menu"
              className={`absolute inset-0 bg-[#1E2420]/35 ${
                menuOpen ? 'tokra-backdrop-in' : 'tokra-backdrop-out'
              }`}
              onClick={() => setMenuOpen(false)}
            />

            <aside
              className={`absolute z-[10000] top-0 start-0 h-full w-[82%] max-w-xs bg-[#F8F6F0] border-e border-[#E4DFD3] flex flex-col ${
                menuOpen ? 'tokra-drawer-in-left' : 'tokra-drawer-out-left'
              }`}
            >
              <div className="flex items-center justify-between px-5 h-16 border-b border-[#E4DFD3]">
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src="/tokra-icon.png"
                    alt=""
                    width={44}
                    height={44}
                    className="w-11 h-11 object-contain shrink-0 select-none"
                  />
                  <div className="min-w-0">
                    <p className="text-base font-extrabold text-[#1E2420] tracking-tight leading-none truncate">
                      {isAdminScreen ? `${brandName} Admin` : brandName}
                    </p>
                    <p className="mt-0.5 text-[9.5px] font-semibold tracking-[0.2em] text-[#2E7D32] leading-none">
                      {isAdminScreen ? 'ADMIN MENU' : 'FRESH & CLEAN'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMenuOpen(false)}
                  aria-label="Close menu"
                  className="w-9 h-9 rounded-lg flex items-center justify-center text-[#5B635D] hover:text-[#1E2420] hover:bg-[#F1EDE4] shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {isAdminScreen ? (
                <>
                  <nav
                    className="flex-1 overflow-y-auto divide-y divide-[#E4DFD3] border-b border-[#E4DFD3]"
                    aria-label="Admin Navigation"
                  >
                    {adminNavItems.map((item) => {
                      const isActive = adminTab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            setAdminTab(item.id);
                            setMenuOpen(false);
                            window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
                          }}
                          className={`w-full text-start px-5 py-3.5 text-sm font-semibold transition-colors flex items-center justify-between ${
                            isActive
                              ? 'bg-[#EBF2EC]/70 text-[#2E7D32] border-s-2 border-[#2E7D32]'
                              : 'text-[#1E2420] hover:bg-[#F1EDE4]/70 hover:text-[#2E7D32]'
                          }`}
                        >
                          <span>{item.label}</span>
                        </button>
                      );
                    })}

                    <button
                      type="button"
                      onClick={async () => {
                        setMenuOpen(false);
                        setAdminTab('orders');
                        await signOut();
                        navigateTo('/', { name: 'shop' });
                      }}
                      className="w-full text-start px-5 py-3.5 text-sm font-semibold text-[#A63A3A] hover:bg-[#F9EFEF] transition-colors"
                    >
                      Log Out
                    </button>
                  </nav>

                  {/* Staff-Only PWA Install Control (strictly inside Admin Menu Drawer) */}
                  <div className="p-4 border-t border-[#E4DFD3] bg-[#F8F6F0] shrink-0">
                    <StaffPWAInstallControl />
                  </div>
                </>
              ) : (
                <nav
                  className="flex-1 overflow-y-auto divide-y divide-[#E4DFD3] border-b border-[#E4DFD3]"
                  aria-label="Storefront Navigation"
                >
                  <button
                    type="button"
                    onClick={() => openStorefrontCategory('vegetables')}
                    className="w-full text-start px-5 py-4 text-sm font-semibold text-[#1E2420] hover:bg-[#F1EDE4]/70 hover:text-[#2E7D32] transition-colors"
                  >
                    Vegetables
                  </button>

                  <button
                    type="button"
                    onClick={() => openStorefrontCategory('fruits')}
                    className="w-full text-start px-5 py-4 text-sm font-semibold text-[#1E2420] hover:bg-[#F1EDE4]/70 hover:text-[#2E7D32] transition-colors"
                  >
                    Fruits
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      navigateTo('/history', { name: 'history' });
                    }}
                    className={`w-full text-start px-5 py-4 text-sm font-semibold transition-colors ${
                      route.name === 'history'
                        ? 'bg-[#EBF2EC]/70 text-[#2E7D32] border-s-2 border-[#2E7D32]'
                        : 'text-[#1E2420] hover:bg-[#F1EDE4]/70 hover:text-[#2E7D32]'
                    }`}
                  >
                    {isCustomerLoggedIn ? 'Your Orders' : 'Track / Your Orders'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      navigateTo('/reviews', { name: 'reviews' });
                    }}
                    className={`w-full text-start px-5 py-4 text-sm font-semibold transition-colors ${
                      route.name === 'reviews'
                        ? 'bg-[#EBF2EC]/70 text-[#2E7D32] border-s-2 border-[#2E7D32]'
                        : 'text-[#1E2420] hover:bg-[#F1EDE4]/70 hover:text-[#2E7D32]'
                    }`}
                  >
                    Customer Reviews
                  </button>

                  {user ? (
                    <button
                      type="button"
                      onClick={async () => {
                        setMenuOpen(false);
                        await signOut();
                        navigateTo('/', { name: 'shop' });
                      }}
                      className="w-full text-start px-5 py-4 text-sm font-semibold text-[#A63A3A] hover:bg-[#F9EFEF] transition-colors"
                    >
                      Log Out
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setReturnToReviewsAfterLogin(false);
                        setMenuOpen(false);
                        navigateTo('/login', { name: 'login' });
                      }}
                      className="w-full text-start px-5 py-4 text-sm font-semibold text-[#1E2420] hover:bg-[#F1EDE4]/70 hover:text-[#2E7D32] transition-colors"
                    >
                      Login
                    </button>
                  )}
                </nav>
              )}
            </aside>
          </div>
        </ModalPortal>
      )}

      <main
        className={
          route.name === 'shop'
            ? 'flex-1 w-full'
            : 'flex-1 w-full max-w-[1160px] mx-auto px-4 md:px-7 pt-4 pb-8'
        }
      >
        {route.name === 'shop' && (
          <CustomerStorefront
            products={products}
            settings={settings}
            productsLoading={loadingProducts}
            entranceReady={splashDone}
            viewMode={storefrontView}
            onChangeViewMode={setStorefrontView}
            searchQuery={searchQuery}
            onClearSearch={() => setSearchQuery('')}
          />
        )}

        {route.name === 'reviews' && (
          <Suspense fallback={<PanelSkeleton />}>
            <LazyCustomerReviews
              hasFloatingCart={showFloatingCart}
              onBackToShop={() => openStorefrontCategory('home')}
              onGoToLogin={() => {
                setReturnToReviewsAfterLogin(true);
                navigateTo('/login', { name: 'login' });
              }}
              onGoToAdminReviews={() => {
                setAdminTab('reviews');
                navigateTo('/admin', { name: 'admin' });
              }}
            />
          </Suspense>
        )}

        {route.name === 'confirmation' && (
          <Suspense fallback={<PanelSkeleton />}>
            <LazyOrderConfirmationView
              order={route.order}
              settings={settings}
              products={products}
              onViewOrders={() => navigateTo('/history', { name: 'history' })}
              onRepeatToCart={() => {
                openStorefrontCategory('home');
                setCartOpen(true);
              }}
              onBackToShop={() => openStorefrontCategory('home')}
            />
          </Suspense>
        )}

        {route.name === 'order_status' && (
          <Suspense fallback={<PanelSkeleton />}>
            <LazyOrderStatusPage
              orderId={route.orderId}
              settings={settings}
              products={products}
              onRepeatToCart={() => {
                openStorefrontCategory('home');
                setCartOpen(true);
              }}
              onViewOrders={() => navigateTo('/history', { name: 'history' })}
              onBack={() => openStorefrontCategory('home')}
            />
          </Suspense>
        )}

        {route.name === 'history' && (
          <Suspense fallback={<PanelSkeleton />}>
            <LazyOrderHistoryPage
              products={products}
              settings={settings}
              onRepeatToCart={() => {
                openStorefrontCategory('home');
                setCartOpen(true);
              }}
              onBackToShop={() => openStorefrontCategory('home')}
            />
          </Suspense>
        )}

        {route.name === 'login' && (
          <Suspense fallback={<PanelSkeleton />}>
            <LazyLoginPage onBackToShop={() => openStorefrontCategory('home')} whatsappNumber={settings.whatsappNumber} />
          </Suspense>
        )}

        {route.name === 'owner_vault_recovery' && (
          <Suspense fallback={<PanelSkeleton />}>
            <LazyOwnerVaultRecoveryPage onGoToLogin={() => navigateTo('/login', { name: 'login' })} />
          </Suspense>
        )}

        {route.name === 'admin' &&
          (authLoading ? (
            <PanelSkeleton />
          ) : effectiveRole === 'admin' ? (
            <Suspense fallback={<PanelSkeleton />}>
              <LazyAdminPanel
                activeTab={adminTab}
                onSelectTab={setAdminTab}
                refreshNonce={staffRefreshNonce}
                products={products}
                settings={settings}
                onRefreshPublic={() => loadPublicCatalog(true)}
                onSettingsUpdated={setSettings}
              />
            </Suspense>
          ) : (
            <Suspense fallback={<PanelSkeleton />}>
              <LazyLoginPage onBackToShop={() => openStorefrontCategory('home')} whatsappNumber={settings.whatsappNumber} />
            </Suspense>
          ))}

        {route.name === 'rider' &&
          (authLoading ? (
            <PanelSkeleton />
          ) : effectiveRole === 'rider' ? (
            <Suspense fallback={<PanelSkeleton />}>
              <LazyRiderPanel refreshNonce={staffRefreshNonce} />
            </Suspense>
          ) : (
            <Suspense fallback={<PanelSkeleton />}>
              <LazyLoginPage onBackToShop={() => openStorefrontCategory('home')} whatsappNumber={settings.whatsappNumber} />
            </Suspense>
          ))}
      </main>

      {!isStaffView && (
        <Footer
          settings={settings}
          hasFloatingCart={showFloatingCart}
          hasFloatingDock={showFloatingDock}
        />
      )}

      {showFloatingDock && (
        <FloatingCartButton
          itemCount={items.length}
          cartTotal={cartTotals.subtotal}
          settings={settings}
          onOpenCart={() => setCartOpen(true)}
          showCartPill={showFloatingCart}
          showWhatsApp={showFloatingWhatsApp}
          elevatedForCartDrawer={isCartDrawerOpen}
        />
      )}

      {cartMounted && (
        <Suspense fallback={null}>
          <LazyCheckoutModal
            open={cartOpen}
            onClose={() => {
              setCartOpen(false);
              setCheckoutStep('cart');
            }}
            onStepChange={setCheckoutStep}
            settings={settings}
            onOrderSuccess={(ord) => {
              setCartOpen(false);
              setCheckoutStep('cart');
              setRoute({ name: 'confirmation', order: ord });
              window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
            }}
          />
        </Suspense>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <CartProvider>
          <AppContent />
        </CartProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
