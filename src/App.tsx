// v5 - Tokra Phase 2: sticky header, clean drawer, floating bottom-right cart, no bottom nav bar
import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Globe, Menu, Search, X } from 'lucide-react';
import { CustomerStorefront, type StorefrontViewMode } from './components/CustomerStorefront';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FloatingCartButton } from './components/FloatingCartButton';
import { Footer } from './components/Footer';
import { OfflineIndicator } from './components/PWAInstallBanner';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { CartProvider, useCart } from './contexts/CartContext';
import { LanguageProvider, useLanguage } from './contexts/LanguageContext';
import {
  fetchBusinessSettings,
  fetchProducts,
  getCachedProducts,
  getCachedSettings,
  hasCachedProducts,
} from './lib/apiService';
import type { BusinessSettings, LocalOrderRecord, Product } from './types';
import { calculateCartTotals } from './utils/calculations';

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

type RouteView =
  | { name: 'shop' }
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
  const { lang, toggleLang, t } = useLanguage();
  const { user, role, loading: authLoading, signOut } = useAuth();
  const { items } = useCart();

  const [route, setRoute] = useState<RouteView>(() => parseLocationRoute());
  const [storefrontView, setStorefrontView] = useState<StorefrontViewMode>('home');
  const [products, setProducts] = useState<Product[]>(() => getCachedProducts());
  const [settings, setSettings] = useState<BusinessSettings>(() => getCachedSettings());
  const [loadingProducts, setLoadingProducts] = useState<boolean>(() => !hasCachedProducts());
  const [cartOpen, setCartOpen] = useState(false);
  const [apiOffline, setApiOffline] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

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

  const loadPublicCatalog = useCallback(async (forceFresh = false) => {
    try {
      const [prodRes, setRes] = await Promise.all([
        fetchProducts(forceFresh),
        fetchBusinessSettings(forceFresh),
      ]);

      setProducts(prodRes.products);
      setSettings(setRes);
      setApiOffline(!prodRes.fromServer);
    } finally {
      setLoadingProducts(false);
    }
  }, []);

  useEffect(() => {
    void loadPublicCatalog(false);
  }, [loadPublicCatalog]);

  useEffect(() => {
    if (authLoading) return;

    if (route.name === 'login') {
      if (role === 'admin') navigateTo('/admin', { name: 'admin' });
      else if (role === 'rider') navigateTo('/rider', { name: 'rider' });
      else if (role === 'customer') navigateTo('/', { name: 'shop' });
    } else if (route.name === 'admin' && role !== 'admin') {
      if (role === 'rider') navigateTo('/rider', { name: 'rider' });
    } else if (route.name === 'rider' && role !== 'rider') {
      if (role === 'admin') navigateTo('/admin', { name: 'admin' });
    }
  }, [authLoading, role, route.name, navigateTo]);

  const cartTotals = useMemo(
    () =>
      calculateCartTotals(
        items,
        settings.standardDeliveryFee ?? settings.deliveryFee,
        settings.freeDeliveryAbove
      ),
    [items, settings.standardDeliveryFee, settings.deliveryFee, settings.freeDeliveryAbove]
  );

  const brandName =
    lang === 'ur' ? settings.businessNameUr || 'ٹوکرہ' : settings.businessNameEn || 'Tokra';

  const isStaffView = route.name === 'admin' || route.name === 'rider' || route.name === 'login';

  return (
    <div className="min-h-screen flex flex-col bg-white text-[#1A201C]">
      <OfflineIndicator apiOffline={apiOffline} />

      <header className="sticky top-0 z-50 bg-white border-b border-gray-200/90 no-print">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 py-3.5 min-h-[82px] sm:min-h-[90px] grid grid-cols-[auto_1fr_auto] items-center gap-2">
          {/* Left: Green square hamburger menu button */}
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label={lang === 'ur' ? 'مینو کھولیں' : 'Open menu'}
            aria-expanded={menuOpen}
            className="w-10 h-10 sm:w-11 sm:h-11 rounded-lg bg-[#15803d] hover:bg-[#166534] text-white flex items-center justify-center shrink-0 transition-colors active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#15803d] focus-visible:ring-offset-2"
          >
            <Menu className="w-5 h-5" aria-hidden="true" />
          </button>

          {/* Center: Prominent Tokra Logo + FRESH & CLEAN inside taller sticky top bar */}
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              setSearchQuery('');
              setSearchOpen(false);
              openStorefrontCategory('home');
            }}
            aria-label={brandName}
            className="flex flex-col items-center justify-center min-w-0 mx-auto group focus-visible:outline-none"
          >
            <img
              src="/tokra-logo.png"
              alt={brandName}
              width={220}
              height={100}
              referrerPolicy="no-referrer"
              className="h-11 sm:h-12 w-auto max-w-[175px] sm:max-w-[210px] object-contain mix-blend-multiply select-none"
            />
            <span className="mt-1 text-[9.5px] sm:text-[10.5px] font-semibold tracking-[0.26em] text-[#374151] whitespace-nowrap leading-none">
              {t.freshAndClean}
            </span>
          </a>

          {/* Right: Search icon + Urdu / English switcher (no Cart icon in header) */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 justify-end">
            <button
              type="button"
              onClick={handleToggleSearch}
              aria-label={lang === 'ur' ? 'تلاش کریں' : 'Toggle search'}
              aria-expanded={searchOpen}
              className={`w-10 h-10 rounded-lg flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#15803d] ${
                searchOpen
                  ? 'bg-emerald-50 text-[#15803d] border border-emerald-200'
                  : 'text-[#1A201C] hover:bg-gray-100'
              }`}
            >
              {searchOpen ? <X className="w-5 h-5" /> : <Search className="w-5 h-5" />}
            </button>

            <button
              type="button"
              onClick={toggleLang}
              aria-label="Toggle Urdu or English"
              className="min-h-[40px] px-2.5 sm:px-3 rounded-lg border border-gray-200 bg-white text-xs sm:text-sm font-semibold text-[#1A201C] hover:border-[#15803d] hover:text-[#15803d] transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Globe className="w-3.5 h-3.5 text-[#15803d] shrink-0" aria-hidden="true" />
              <span>{lang === 'en' ? 'اردو' : 'EN'}</span>
            </button>
          </div>
        </div>

        {/* Toggleable search bar directly inside sticky header */}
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
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t.searchPlaceholder}
                  aria-label={t.searchPlaceholder}
                  className="w-full min-h-[44px] ps-10 pe-10 py-2 rounded-xl border border-gray-200 bg-gray-50 focus:bg-white text-sm text-[#1A201C] placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-[#15803d] focus:border-transparent"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label={lang === 'ur' ? 'تلاش صاف کریں' : 'Clear search'}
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

      {/* Slide-out navigation drawer: ONLY Vegetables, Fruits, Your Orders (when customer logged in), Login/Logout */}
      {menuOpen && (
        <div className="fixed inset-0 z-50 no-print" role="dialog" aria-modal="true" aria-label={lang === 'ur' ? 'مینو' : 'Navigation Menu'}>
          <button
            type="button"
            aria-label={lang === 'ur' ? 'مینو بند کریں' : 'Close menu'}
            className="absolute inset-0 bg-black/40"
            onClick={() => setMenuOpen(false)}
          />

          <aside className="absolute top-0 start-0 h-full w-[82%] max-w-xs bg-white shadow-2xl flex flex-col">
            <div className="flex items-center justify-between px-5 h-16 border-b border-gray-200">
              <span className="text-lg font-bold text-[#111827] tracking-tight">{brandName}</span>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                aria-label={lang === 'ur' ? 'مینو بند کریں' : 'Close menu'}
                className="w-10 h-10 rounded-lg border border-gray-200 flex items-center justify-center text-[#1A201C] hover:bg-gray-50"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <nav className="flex-1 divide-y divide-gray-200 border-b border-gray-200">
              <button
                type="button"
                onClick={() => openStorefrontCategory('vegetables')}
                className="w-full text-start px-5 py-4 text-sm font-semibold text-[#1A201C] hover:bg-emerald-50/70 hover:text-[#15803d] transition-colors"
              >
                {t.vegetablesTab}
              </button>

              <button
                type="button"
                onClick={() => openStorefrontCategory('fruits')}
                className="w-full text-start px-5 py-4 text-sm font-semibold text-[#1A201C] hover:bg-emerald-50/70 hover:text-[#15803d] transition-colors"
              >
                {t.fruitsTab}
              </button>

              {role === 'customer' && (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    navigateTo('/history', { name: 'history' });
                  }}
                  className="w-full text-start px-5 py-4 text-sm font-semibold text-[#1A201C] hover:bg-emerald-50/70 hover:text-[#15803d] transition-colors"
                >
                  {t.yourOrders}
                </button>
              )}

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
                  {t.logout}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    navigateTo('/login', { name: 'login' });
                  }}
                  className="w-full text-start px-5 py-4 text-sm font-semibold text-[#1A201C] hover:bg-emerald-50/70 hover:text-[#15803d] transition-colors"
                >
                  {t.staffLogin}
                </button>
              )}
            </nav>
          </aside>
        </div>
      )}

      <main
        className={
          route.name === 'shop'
            ? 'flex-1 w-full'
            : 'flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 pt-5'
        }
      >
        {route.name === 'shop' && (
          <CustomerStorefront
            products={products}
            settings={settings}
            productsLoading={loadingProducts}
            viewMode={storefrontView}
            onChangeViewMode={setStorefrontView}
            searchQuery={searchQuery}
            onClearSearch={() => setSearchQuery('')}
          />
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
            <LazyLoginPage onBackToShop={() => openStorefrontCategory('home')} />
          </Suspense>
        )}

        {route.name === 'admin' &&
          (authLoading ? (
            <PanelSkeleton />
          ) : role === 'admin' ? (
            <Suspense fallback={<PanelSkeleton />}>
              <LazyAdminPanel
                products={products}
                settings={settings}
                onRefreshPublic={() => loadPublicCatalog(true)}
                onSettingsUpdated={setSettings}
              />
            </Suspense>
          ) : (
            <Suspense fallback={<PanelSkeleton />}>
              <LazyLoginPage onBackToShop={() => openStorefrontCategory('home')} />
            </Suspense>
          ))}

        {route.name === 'rider' &&
          (authLoading ? (
            <PanelSkeleton />
          ) : role === 'rider' ? (
            <Suspense fallback={<PanelSkeleton />}>
              <LazyRiderPanel />
            </Suspense>
          ) : (
            <Suspense fallback={<PanelSkeleton />}>
              <LazyLoginPage onBackToShop={() => openStorefrontCategory('home')} />
            </Suspense>
          ))}
      </main>

      {!isStaffView && <Footer settings={settings} />}

      {!isStaffView && !cartOpen && (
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
      <LanguageProvider>
        <AuthProvider>
          <CartProvider>
            <AppContent />
          </CartProvider>
        </AuthProvider>
      </LanguageProvider>
    </ErrorBoundary>
  );
}
