// v3 - Tokra mobile-first human header + footer
import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import {
  Clock,
  Globe,
  KeyRound,
  Menu,
  MessageCircle,
  Search,
  ShoppingBasket,
  Sprout,
  X,
} from 'lucide-react';
import { CustomerStorefront } from './components/CustomerStorefront';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FloatingWhatsAppButton } from './components/FloatingWhatsAppButton';
import { Footer } from './components/Footer';
import { OfflineIndicator } from './components/PWAInstallBanner';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { CartProvider, useCart } from './contexts/CartContext';
import { LanguageProvider, useLanguage } from './contexts/LanguageContext';
import {
  fetchBusinessSettings,
  fetchColonies,
  fetchProducts,
  getCachedColonies,
  getCachedProducts,
  getCachedSettings,
  hasCachedColonies,
  hasCachedProducts,
} from './lib/apiService';
import type { BusinessSettings, Colony, LocalOrderRecord, Product } from './types';
import { buildWhatsAppContactUrl, calculateCartTotals, formatRs } from './utils/calculations';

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
  | { name: 'shop'; colonySlug?: string }
  | { name: 'history' }
  | { name: 'order_status'; orderId: string }
  | { name: 'confirmation'; order: LocalOrderRecord }
  | { name: 'login' }
  | { name: 'admin' }
  | { name: 'rider' };

function parseLocationRoute(): RouteView {
  const path = window.location.pathname;

  if (path.startsWith('/c/')) {
    const slug = decodeURIComponent(path.slice(3).split('/')[0] || '');
    return { name: 'shop', colonySlug: slug || undefined };
  }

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
  const { role, loading: authLoading } = useAuth();
  const { items, savedProfile } = useCart();

  const [route, setRoute] = useState<RouteView>(() => parseLocationRoute());
  const [products, setProducts] = useState<Product[]>(() => getCachedProducts());
  const [colonies, setColonies] = useState<Colony[]>(() => getCachedColonies());
  const [settings, setSettings] = useState<BusinessSettings>(() => getCachedSettings());
  const [loadingProducts, setLoadingProducts] = useState<boolean>(() => !hasCachedProducts());
  const [loadingColonies, setLoadingColonies] = useState<boolean>(() => !hasCachedColonies());
  const [rootColonySlug, setRootColonySlug] = useState<string>('');
  const [cartOpen, setCartOpen] = useState(false);
  const [logoError, setLogoError] = useState(false);
  const [apiOffline, setApiOffline] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const navigateTo = useCallback((nextPath: string, nextRoute: RouteView) => {
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setRoute(nextRoute);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const scrollToSection = useCallback(
    (sectionId: string) => {
      setMenuOpen(false);

      const runScroll = () => {
        const el = document.getElementById(sectionId);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } else {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      };

      if (route.name !== 'shop') {
        navigateTo('/', { name: 'shop' });
        window.setTimeout(runScroll, 180);
      } else {
        runScroll();
      }
    },
    [navigateTo, route.name]
  );

  useEffect(() => {
    const onPopState = () => setRoute(parseLocationRoute());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const loadPublicCatalog = useCallback(async (forceFresh = false) => {
    try {
      const [prodRes, colRes, setRes] = await Promise.all([
        fetchProducts(forceFresh),
        fetchColonies(),
        fetchBusinessSettings(),
      ]);

      setProducts(prodRes.products);
      setColonies(colRes.colonies);
      setSettings(setRes);
      setApiOffline(!prodRes.fromServer && !colRes.fromServer);
    } finally {
      setLoadingProducts(false);
      setLoadingColonies(false);
    }
  }, []);

  useEffect(() => {
    void loadPublicCatalog(false);
  }, [loadPublicCatalog]);

  useEffect(() => {
    if (authLoading) return;

    if (route.name === 'login') {
      if (role === 'admin' || role === 'sub_admin') navigateTo('/admin', { name: 'admin' });
      else if (role === 'rider') navigateTo('/rider', { name: 'rider' });
    } else if (route.name === 'admin' && role !== 'admin' && role !== 'sub_admin') {
      if (role === 'rider') navigateTo('/rider', { name: 'rider' });
    } else if (route.name === 'rider' && role !== 'rider') {
      if (role === 'admin' || role === 'sub_admin') navigateTo('/admin', { name: 'admin' });
    }
  }, [authLoading, role, route.name, navigateTo]);

  const lockedColonySlug = route.name === 'shop' ? route.colonySlug : undefined;

  const selectedColony = useMemo<Colony | null>(() => {
    const active = colonies.filter((c) => c.active);

    if (lockedColonySlug) {
      return active.find((c) => c.slug === lockedColonySlug) ?? null;
    }

    if (rootColonySlug) {
      const chosen = active.find((c) => c.slug === rootColonySlug);
      if (chosen) return chosen;
    }

    if (savedProfile?.colonySlug) {
      const remembered = active.find((c) => c.slug === savedProfile.colonySlug);
      if (remembered) return remembered;
    }

    return active[0] ?? null;
  }, [lockedColonySlug, rootColonySlug, savedProfile?.colonySlug, colonies]);

  const cartTotals = useMemo(
    () => calculateCartTotals(items, settings.deliveryFee, settings.freeDeliveryAbove),
    [items, settings.deliveryFee, settings.freeDeliveryAbove]
  );

  const brandName = lang === 'ur'
    ? settings.businessNameUr || 'ٹوکرہ'
    : settings.businessNameEn || 'Tokra';

  const isStaffView = route.name === 'admin' || route.name === 'rider' || route.name === 'login';
  const whatsappUrl = buildWhatsAppContactUrl(settings.whatsappNumber);

  const openLoginOrPanel = () => {
    setMenuOpen(false);
    if (role === 'admin' || role === 'sub_admin') navigateTo('/admin', { name: 'admin' });
    else if (role === 'rider') navigateTo('/rider', { name: 'rider' });
    else navigateTo('/login', { name: 'login' });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF9F6] text-[#1A201C]">
      <OfflineIndicator apiOffline={apiOffline} />

      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-stone-200/80 no-print">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-[68px] flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setMenuOpen(true)}
            aria-label={lang === 'ur' ? 'مینو کھولیں' : 'Open menu'}
            className="w-11 h-11 rounded-2xl border border-stone-200 bg-white flex items-center justify-center text-[#1A201C] hover:bg-stone-50 active:scale-95 transition"
          >
            <Menu className="w-5 h-5" />
          </button>

          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              navigateTo('/', { name: 'shop' });
            }}
            aria-label={brandName}
            className="inline-flex items-center justify-center min-w-0 flex-1"
          >
            {!logoError ? (
              <img
                src="/assets/aistudio/IMG-20261207-WA0000_ff8500eb.jpg"
                alt={brandName}
                width={220}
                height={64}
                referrerPolicy="no-referrer"
                onError={() => setLogoError(true)}
                className="h-12 sm:h-14 w-auto max-w-[172px] sm:max-w-[230px] object-contain mix-blend-multiply select-none"
              />
            ) : (
              <span className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#15803d] whitespace-nowrap">
                {brandName}
              </span>
            )}
          </a>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => scrollToSection('tokra-search')}
              aria-label={lang === 'ur' ? 'تلاش کریں' : 'Search'}
              className="w-11 h-11 rounded-2xl border border-stone-200 bg-white flex items-center justify-center text-[#1A201C] hover:bg-stone-50 active:scale-95 transition"
            >
              <Search className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={toggleLang}
              aria-label="Toggle Urdu or English"
              className="min-h-[44px] px-3 rounded-2xl border border-stone-200 bg-white text-xs font-extrabold text-[#1A201C] hover:bg-stone-50 flex items-center gap-1.5 whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5 text-[#15803d]" />
              <span>{lang === 'en' ? 'اردو' : 'EN'}</span>
            </button>
          </div>
        </div>

        {menuOpen && (
          <div className="fixed inset-0 z-50">
            <button
              type="button"
              aria-label={lang === 'ur' ? 'مینو بند کریں' : 'Close menu'}
              className="absolute inset-0 bg-black/35"
              onClick={() => setMenuOpen(false)}
            />

            <aside className="absolute top-0 start-0 h-full w-[82%] max-w-sm bg-[#FAF9F6] shadow-2xl border-e border-stone-200 p-5 flex flex-col">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#15803d] uppercase tracking-wide">
                    Fresh &amp; Clean
                  </p>
                  <p className="text-2xl font-extrabold text-[#1A201C] truncate">{brandName}</p>
                </div>

                <button
                  type="button"
                  onClick={() => setMenuOpen(false)}
                  className="w-10 h-10 rounded-2xl bg-white border border-stone-200 flex items-center justify-center"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="mt-6 grid gap-2">
                <button
                  type="button"
                  onClick={() => scrollToSection('vegetables-section')}
                  className="w-full text-start rounded-2xl bg-white border border-stone-200 px-4 py-3 font-bold text-[#1A201C]"
                >
                  {lang === 'ur' ? 'سبزیاں' : 'Vegetables'}
                </button>

                <button
                  type="button"
                  onClick={() => scrollToSection('fruits-section')}
                  className="w-full text-start rounded-2xl bg-white border border-stone-200 px-4 py-3 font-bold text-[#1A201C]"
                >
                  {lang === 'ur' ? 'پھل' : 'Fruits'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    navigateTo('/history', { name: 'history' });
                  }}
                  className="w-full text-start rounded-2xl bg-white border border-stone-200 px-4 py-3 font-bold text-[#1A201C]"
                >
                  {lang === 'ur' ? 'میرے آرڈرز' : 'Your Orders'}
                </button>

                <button
                  type="button"
                  onClick={openLoginOrPanel}
                  className="w-full text-start rounded-2xl bg-white border border-stone-200 px-4 py-3 font-bold text-[#1A201C]"
                >
                  {role === 'admin'
                    ? t.adminPanel
                    : role === 'sub_admin'
                    ? t.subAdminPanel
                    : role === 'rider'
                    ? t.riderPanel
                    : lang === 'ur'
                    ? 'لاگ اِن'
                    : 'Login'}
                </button>
              </div>

              <div className="mt-auto pt-6 space-y-3">
                {whatsappUrl && (
                  <a
                    href={whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full rounded-2xl bg-[#15803d] text-white px-4 py-3 font-extrabold flex items-center justify-center gap-2"
                  >
                    <MessageCircle className="w-5 h-5" />
                    {lang === 'ur' ? 'واٹس ایپ مدد' : 'Help on WhatsApp'}
                  </a>
                )}

                <p className="text-xs text-[#5C665F] leading-relaxed">
                  {lang === 'ur'
                    ? 'تازہ منڈی سبزیاں اور پھل اریف والا میں آپ کے گھر تک۔'
                    : 'Fresh mandi vegetables and fruits delivered in Arifwala.'}
                </p>
              </div>
            </aside>
          </div>
        )}
      </header>

      <main className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 pt-4">
        {route.name === 'shop' && (
          <CustomerStorefront
            products={products}
            selectedColony={selectedColony}
            lockedColonySlug={lockedColonySlug}
            onGoHome={() => navigateTo('/', { name: 'shop' })}
            settings={settings}
            productsLoading={loadingProducts}
            coloniesLoading={loadingColonies}
            onOpenCart={() => setCartOpen(true)}
          />
        )}

        {route.name === 'confirmation' && (
          <Suspense fallback={<PanelSkeleton />}>
            <LazyOrderConfirmationView
              order={route.order}
              settings={settings}
              onTrackOrder={(oid) => navigateTo(`/order/${oid}`, { name: 'order_status', orderId: oid })}
              onBackToShop={() => navigateTo('/', { name: 'shop' })}
            />
          </Suspense>
        )}

        {route.name === 'order_status' && (
          <Suspense fallback={<PanelSkeleton />}>
            <LazyOrderStatusPage
              orderId={route.orderId}
              settings={settings}
              onBack={() => navigateTo('/', { name: 'shop' })}
            />
          </Suspense>
        )}

        {route.name === 'history' && (
          <Suspense fallback={<PanelSkeleton />}>
            <LazyOrderHistoryPage
              products={products}
              onRepeatToCart={() => {
                navigateTo('/', { name: 'shop' });
                setCartOpen(true);
              }}
              onTrackOrder={(oid) => navigateTo(`/order/${oid}`, { name: 'order_status', orderId: oid })}
              onBackToShop={() => navigateTo('/', { name: 'shop' })}
            />
          </Suspense>
        )}

        {route.name === 'login' && (
          <Suspense fallback={<PanelSkeleton />}>
            <LazyLoginPage onBackToShop={() => navigateTo('/', { name: 'shop' })} />
          </Suspense>
        )}

        {route.name === 'admin' && (
          authLoading ? (
            <PanelSkeleton />
          ) : role === 'admin' || role === 'sub_admin' ? (
            <Suspense fallback={<PanelSkeleton />}>
              <LazyAdminPanel
                products={products}
                colonies={colonies}
                settings={settings}
                onRefreshPublic={() => loadPublicCatalog(true)}
                onSettingsUpdated={setSettings}
              />
            </Suspense>
          ) : (
            <Suspense fallback={<PanelSkeleton />}>
              <LazyLoginPage onBackToShop={() => navigateTo('/', { name: 'shop' })} />
            </Suspense>
          )
        )}

        {route.name === 'rider' && (
          authLoading ? (
            <PanelSkeleton />
          ) : role === 'rider' ? (
            <Suspense fallback={<PanelSkeleton />}>
              <LazyRiderPanel />
            </Suspense>
          ) : (
            <Suspense fallback={<PanelSkeleton />}>
              <LazyLoginPage onBackToShop={() => navigateTo('/', { name: 'shop' })} />
            </Suspense>
          )
        )}
      </main>

      {!isStaffView && (
        <Footer
          settings={settings}
          onGoVegetables={() => scrollToSection('vegetables-section')}
          onGoFruits={() => scrollToSection('fruits-section')}
          onGoOrders={() => navigateTo('/history', { name: 'history' })}
        />
      )}

      {!isStaffView && !cartOpen && (
        <FloatingWhatsAppButton settings={settings} selectedColony={selectedColony} />
      )}

      {!isStaffView && (
        <nav
          aria-label="Mobile Navigation"
          className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-white/95 backdrop-blur-md border-t border-stone-200 grid grid-cols-4 items-center no-print"
        >
          <button
            type="button"
            onClick={() => navigateTo('/', { name: 'shop' })}
            className={`flex flex-col items-center justify-center h-full gap-0.5 ${
              route.name === 'shop' ? 'text-[#15803d]' : 'text-[#5C665F]'
            }`}
          >
            <Sprout className="w-5 h-5" />
            <span className="text-[11px] font-semibold">{t.shop}</span>
          </button>

          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className={`flex flex-col items-center justify-center h-full gap-0.5 ${
              items.length > 0 ? 'text-[#15803d]' : 'text-[#5C665F]'
            }`}
          >
            <ShoppingBasket className="w-5 h-5" />
            <span className="text-[11px] font-semibold tabular-nums">
              {items.length > 0 ? `${items.length} · ${formatRs(cartTotals.total)}` : t.checkout}
            </span>
          </button>

          <button
            type="button"
            onClick={() => navigateTo('/history', { name: 'history' })}
            className={`flex flex-col items-center justify-center h-full gap-0.5 ${
              route.name === 'history' ? 'text-[#15803d]' : 'text-[#5C665F]'
            }`}
          >
            <Clock className="w-5 h-5" />
            <span className="text-[11px] font-semibold">{t.orderHistory}</span>
          </button>

          <button
            type="button"
            onClick={openLoginOrPanel}
            className={`flex flex-col items-center justify-center h-full gap-0.5 ${
              isStaffView ? 'text-[#15803d]' : 'text-[#5C665F]'
            }`}
          >
                      <KeyRound className="w-5 h-5" />
          <span className="text-[11px] font-semibold">
            {role === 'admin'
              ? t.adminPanel
              : role === 'sub_admin'
              ? t.subAdminPanel
              : role === 'rider'
              ? t.riderPanel
              : t.staffLogin}
          </span>
        </button>
      </nav>
      )}

      {cartOpen && (
        <Suspense fallback={null}>
          <LazyCheckoutModal
            open={cartOpen}
            onClose={() => setCartOpen(false)}
            selectedColony={selectedColony}
            colonies={colonies}
            onSelectColony={(col) => {
              setRootColonySlug(col.slug);

              if (lockedColonySlug && lockedColonySlug !== col.slug) {
                const nextPath = `/c/${col.slug}`;
                if (window.location.pathname !== nextPath) {
                  window.history.replaceState({}, '', nextPath);
                }
                setRoute({ name: 'shop', colonySlug: col.slug });
              }
            }}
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

        
