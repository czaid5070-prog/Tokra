import type {
  BusinessSettings,
  CategoryAvailabilityMap,
  ProductCategory,
  StorefrontCategoryKey,
} from '../types';

export const DEFAULT_CATEGORY_AVAILABILITY: CategoryAvailabilityMap = {
  vegetables: 'available',
  fruits: 'available',
  meat: 'upcoming',
  dairy_eggs: 'upcoming',
};

export function normalizeCategoryAvailability(raw?: unknown): CategoryAvailabilityMap {
  let obj: Record<string, unknown> | null = null;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        obj = parsed as Record<string, unknown>;
      }
    } catch {
      obj = null;
    }
  } else if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    obj = raw as Record<string, unknown>;
  }

  const pick = (key: StorefrontCategoryKey): 'available' | 'upcoming' => {
    const val = obj?.[key];
    if (val === 'available' || val === 'upcoming') return val;
    return DEFAULT_CATEGORY_AVAILABILITY[key];
  };

  return {
    vegetables: pick('vegetables'),
    fruits: pick('fruits'),
    meat: pick('meat'),
    dairy_eggs: pick('dairy_eggs'),
  };
}

export function resolveStorefrontCategory(category: ProductCategory | string): StorefrontCategoryKey {
  if (category === 'fruits') return 'fruits';
  if (category === 'meat') return 'meat';
  if (category === 'dairy_eggs') return 'dairy_eggs';
  return 'vegetables';
}

export const DEFAULT_SETTINGS: BusinessSettings = {
  businessNameEn: 'Tokra',
  businessNameUr: 'ٹوکرہ',
  whatsappNumber: '',
  facebookUrl: '',
  tiktokUrl: '',
  deliveryFee: 50,
  standardDeliveryFee: 50,
  freeDeliveryAbove: 0,
  minimumOrderAmount: 0,
  urgentDeliveryFee: 100,
  onlinePaymentEnabled: false,
  onlinePaymentMode: 'personal',
  onlineAccountName: '',
  onlineAccountNumber: '',
  onlineBusinessName: '',
  onlineQrCode: '',
  onlineTillId: '',
  backupWebhookUrl: '',
  categoryAvailability: { ...DEFAULT_CATEGORY_AVAILABILITY },
};
