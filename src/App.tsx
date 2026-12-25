// v5 - Tokra Phase 2: sticky header, clean drawer, floating bottom-right cart, no bottom nav bar
import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LogOut, Menu, RefreshCw, Search, X } from 'lucide-react';
import { CustomerStorefront, type StorefrontViewMode } from './components/CustomerStorefront';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FloatingCartButton } from './components/FloatingCartButton';
import { Footer } from './components/Footer';
import { OfflineIndicator, PWAInstallBanner } from './components/PWAInstallBanner';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { CartProvider, useCart } from './contexts/CartContext';
import {
  fetchBusinessSettings,
  fetchProducts,
  getCachedProducts,
  getCachedSettings,
  hasCachedProducts,
} from './lib/apiService';
import type { BusinessSettings, LocalOrderRecord, Product } from './types';
import { calculateCartTotals } from './utils/calculations';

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

type RouteView =
  | { name: 'shop' }
  | { name: 'reviews' }
  | { name: 'history' }
  | { name: 'order_status'; orderId: string }
  | { name: 'confirmation'; order: LocalOrderRecord }
  | { name: 'login' }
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
  if (path === '/admin') return { name: 'admin' };
  if (path === '/rider') return { name: 'rider' };

  return { name: 'shop' };
}

function PanelSkeleton() {
  return (
    <div className="max-w-3xl mx-auto py-8 px-4 space-y-4 animate-pulse">
      <div className="h-8 bg-stone-200 rounded-xl w-48" />
      <div className="h-44 bg-stone-200 rounded-3xl" />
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
  const [cartOpen, setCartOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [returnToReviewsAfterLogin, setReturnToReviewsAfterLogin] = useState(false);
  const [staffRefreshNonce, setStaffRefreshNonce] = useState(0);
  const [headerSpinning, setHeaderSpinning] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const navigateTo = useCallback((nextPath: string, nextRoute: RouteView) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setRoute(nextRoute);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const openStorefrontCategory = useCallback(
    (mode: StorefrontViewMode) => {
      setMenuOpen(false);
      setStorefrontView(mode);
      if (route.name !== 'shop') {
        navigateTo('/', { name: 'shop' });
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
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

  const isStaffView = route.name === 'admin' || route.name === 'rider' || route.name === 'login';

  const isRiderScreen = route.name === 'rider' && effectiveRole === 'rider';

  const triggerStaffRefresh = useCallback(() => {
    setStaffRefreshNonce((n) => n + 1);
    setHeaderSpinning(true);
    window.setTimeout(() => setHeaderSpinning(false), 700);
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

  return (
    <div className="min-h-screen flex flex-col bg-white text-[#111827]">
      <header className="sticky top-0 z-50 bg-white border-b border-[#E5E7EB] no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-[80px] sm:h-[86px] grid grid-cols-[96px_1fr_96px] items-center gap-2">
          {/* Left: Compact Log Out pill (Rider Panel Page 33 — NO hamburger) OR Green square hamburger (Storefront & Admin) */}
          <div className="flex items-center justify-start">
            {isRiderScreen ? (
              <button
                type="button"
                onClick={async () => {
                  await signOut();
                  navigateTo('/login', { name: 'login' });
                }}
                aria-label="Log Out"
                className="min-h-[36px] px-3 rounded-lg border border-[#E5E7EB] bg-white hover:bg-gray-50 text-xs font-semibold text-gray-800 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <LogOut className="w-3.5 h-3.5 text-gray-600" aria-hidden="true" />
                <span>Log Out</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                aria-label="Open menu"
                aria-expanded={menuOpen}
                className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-[#0D6E3E] hover:bg-[#0A5A32] text-white flex items-center justify-center shrink-0 transition-colors active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D6E3E] focus-visible:ring-offset-2"
              >
                <Menu className="w-5 h-5" aria-hidden="true" />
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
            <span className="mt-1 text-[9.5px] sm:text-[10px] font-bold tracking-[0.24em] text-[#0D6E3E] whitespace-nowrap leading-none">
              FRESH &amp; CLEAN
            </span>
          </a>

          {/* Right: Standalone minimalist dark charcoal Refresh icon (Admin & Rider) OR Search icon (Storefront) */}
          <div className="flex items-center justify-end">
            {isAdminScreen || isRiderScreen ? (
              <button
                type="button"
                onClick={triggerStaffRefresh}
                aria-label="Refresh data"
                className="w-10 h-10 flex items-center justify-center text-gray-800 hover:text-gray-950 transition-colors focus-visible:outline-none"
              >
                <RefreshCw
                  className={`w-5 h-5 ${headerSpinning ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
              </button>
            ) : (
              route.name !== 'login' && (
                <button
                  type="button"
                  onClick={handleToggleSearch}
                  aria-label="Toggle search"
                  aria-expanded={searchOpen}
                  className={`w-10 h-10 rounded-xl flex items-center justify-center transition-colors focus-visible:outline-none ${
                    searchOpen
                      ? 'bg-[#E8F5EE] text-[#0D6E3E]'
                      : 'text-gray-800 hover:text-gray-950'
                  }`}
                >
                  {searchOpen ? <X className="w-5 h-5" /> : <Search className="w-5 h-5" />}
                </button>
              )
            )}
          </div>
        </div>

        {/* Toggleable search bar directly inside sticky header (storefront only) */}
        {searchOpen && route.name === 'shop' && (
          <div className="border-t border-gray-100 bg-white">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5">
              <div className="relative flex items-center">
                <Search
                  className="w-4 h-4 text-gray-400 absolute start-3.5 pointer-events-none"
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
                  className="w-full min-h-[44px] ps-10 pe-10 py-2 rounded-xl border border-gray-200 bg-gray-50 focus:bg-white text-sm text-[#1A201C] placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-[#1B7F4B] focus:border-transparent"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute end-2 w-8 h-8 rounded-lg flex items-center justify-center text-gray-500 hover:bg-gray-200/70"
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

      {/* Slide-out navigation drawer: Admin menu OR Customer/Guest clean storefront menu */}
      {menuOpen && (
        <div className="fixed inset-0 z-50 no-print" role="dialog" aria-modal="true" aria-label="Navigation Menu">
          <button
            type="button"
            aria-label="Close menu"
            className="absolute inset-0 bg-black/40"
            onClick={() => setMenuOpen(false)}
          />

          <aside className="absolute top-0 start-0 h-full w-[82%] max-w-xs bg-white shadow-2xl flex flex-col">
            <div className="flex items-center justify-between px-5 h-16 border-b border-gray-100">
              <div className="flex items-center gap-3 min-w-0">
                <img
                  src="/tokra-icon.png"
                  alt=""
                  width={44}
                  height={44}
                  className="w-11 h-11 object-contain shrink-0 select-none"
                />
                <div className="min-w-0">
                  <p className="text-base font-extrabold text-[#111827] tracking-tight leading-none truncate">
                    {isAdminScreen ? `${brandName} Admin` : brandName}
                  </p>
                  <p className="mt-0.5 text-[9.5px] font-semibold tracking-[0.2em] text-[#1B7F4B] leading-none">
                    {isAdminScreen ? 'ADMIN MENU' : 'FRESH & CLEAN'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                aria-label="Close menu"
                className="w-10 h-10 rounded-xl bg-gray-50 flex items-center justify-center text-[#1A201C] hover:bg-gray-100 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {isAdminScreen ? (
              <nav className="flex-1 divide-y divide-gray-200 border-b border-gray-200" aria-label="Admin Navigation">
                {adminNavItems.map((item) => {
                  const isActive = adminTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setAdminTab(item.id);
                        setMenuOpen(false);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className={`w-full text-start px-5 py-4 text-sm font-semibold transition-colors flex items-center justify-between ${
                        isActive
                          ? 'bg-emerald-50 text-[#1B7F4B] border-s-4 border-s-[#1B7F4B]'
                          : 'text-[#1A201C] hover:bg-emerald-50/60 hover:text-[#1B7F4B]'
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
                  className="w-full text-start px-5 py-4 text-sm font-semibold text-red-700 hover:bg-red-50 transition-colors"
                >
                  Log Out
                </button>
              </nav>
            ) : (
              <nav className="flex-1 divide-y divide-gray-200 border-b border-gray-200" aria-label="Storefront Navigation">
                <button
                  type="button"
                  onClick={() => openStorefrontCategory('vegetables')}
                  className="w-full text-start px-5 py-4 text-sm font-semibold text-[#1A201C] hover:bg-emerald-50/70 hover:text-[#1B7F4B] transition-colors"
                >
                  Vegetables
                </button>

                <button
                  type="button"
                  onClick={() => openStorefrontCategory('fruits')}
                  className="w-full text-start px-5 py-4 text-sm font-semibold text-[#1A201C] hover:bg-emerald-50/70 hover:text-[#1B7F4B] transition-colors"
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
                      ? 'bg-emerald-50 text-[#1B7F4B] border-s-4 border-s-[#1B7F4B]'
                      : 'text-[#1A201C] hover:bg-emerald-50/70 hover:text-[#1B7F4B]'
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
                      ? 'bg-emerald-50 text-[#1B7F4B] border-s-4 border-s-[#1B7F4B]'
                      : 'text-[#1A201C] hover:bg-emerald-50/70 hover:text-[#1B7F4B]'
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
                    className="w-full text-start px-5 py-4 text-sm font-semibold text-red-700 hover:bg-red-50 transition-colors"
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
                    className="w-full text-start px-5 py-4 text-sm font-semibold text-[#1A201C] hover:bg-emerald-50/70 hover:text-[#1B7F4B] transition-colors"
                  >
                    Login
                  </button>
                )}
              </nav>
            )}
          </aside>
        </div>
      )}

      <main
        className={
          route.name === 'shop'
            ? 'flex-1 w-full'
            : 'flex-1 w-full max-w-7xl mx-auto px-3 sm:px-6 pt-4 pb-8'
        }
      >
        {route.name === 'shop' && (
          <>
            <div className="max-w-7xl mx-auto px-3 sm:px-6 pt-3">
              <PWAInstallBanner />
            </div>
            <CustomerStorefront
              products={products}
              settings={settings}
              productsLoading={loadingProducts}
              viewMode={storefrontView}
              onChangeViewMode={setStorefrontView}
              searchQuery={searchQuery}
              onClearSearch={() => setSearchQuery('')}
            />
          </>
        )}

        {route.name === 'reviews' && (
          <Suspense fallback={<PanelSkeleton />}>
            <LazyCustomerReviews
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

      {!isStaffView && <Footer settings={settings} />}

      {!isStaffView && !cartOpen && route.name !== 'confirmation' && items.length > 0 && (
        <FloatingCartButton
          itemCount={items.length}
          cartTotal={cartTotals.subtotal}
          onOpenCart={() => setCartOpen(true)}
        />
      )}

      {cartOpen && (
        <Suspense fallback={null}>
          <LazyCheckoutModal
            open={cartOpen}
            onClose={() => setCartOpen(false)}
            settings={settings}
            onOrderSuccess={(ord) => {
              setCartOpen(false);
              setRoute({ name: 'confirmation', order: ord });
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
