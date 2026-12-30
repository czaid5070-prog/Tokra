// v4 - Clean storefront hero & category metadata using compressed local WebP assets
import type { StorefrontCategoryKey } from '../types';

export {
  DEFAULT_CATEGORY_AVAILABILITY,
  DEFAULT_SETTINGS,
  normalizeCategoryAvailability,
  resolveStorefrontCategory,
} from './defaultSettings';

export const HERO_IMAGE_URL = '/assets/storefront/hero-vegetables.webp';

export interface StorefrontHeroSlide {
  key: StorefrontCategoryKey;
  title: string;
  headline: string;
  imageUrl: string;
  alt: string;
  bgColor: string;
}

export const STOREFRONT_HERO_SLIDES: StorefrontHeroSlide[] = [
  {
    key: 'vegetables',
    title: 'Vegetables',
    headline: 'Fresh Vegetables, Picked Daily',
    imageUrl: '/assets/storefront/hero-vegetables.webp',
    alt: 'Fresh handpicked vegetables basket from Arifwala mandi',
    bgColor: '#EAECE0',
  },
  {
    key: 'fruits',
    title: 'Fruits',
    headline: 'Seasonal Fruits, Sweet & Clean',
    imageUrl: '/assets/storefront/hero-fruits.webp',
    alt: 'Fresh seasonal fruits basket delivered in Arifwala',
    bgColor: '#F2E3CF',
  },
  {
    key: 'meat',
    title: 'Meat',
    headline: 'Fresh Hygienic Halal Meat',
    imageUrl: '/assets/storefront/hero-meat.webp',
    alt: 'Fresh clean halal meat cuts in wooden bowl',
    bgColor: '#E9DDD5',
  },
  {
    key: 'dairy_eggs',
    title: 'Dairy & Eggs',
    headline: 'Pure Farm Dairy & Fresh Eggs',
    imageUrl: '/assets/storefront/hero-dairy-eggs.webp',
    alt: 'Fresh milk, yogurt, farm eggs, and pure desi ghee',
    bgColor: '#EEE8D4',
  },
];

export interface StorefrontCategoryMeta {
  key: StorefrontCategoryKey;
  label: string;
  imageUrl: string;
  alt: string;
  darkSurface: boolean;
  bgColor: string;
  upcomingDescription: string;
}

export const STOREFRONT_CATEGORIES: StorefrontCategoryMeta[] = [
  {
    key: 'vegetables',
    label: 'Vegetables',
    imageUrl: '/assets/storefront/cat-vegetables.webp',
    alt: 'Fresh Vegetables',
    darkSurface: false,
    bgColor: '#E3F0D4',
    upcomingDescription:
      'Daily handpicked sabziyan straight from Arifwala mandi will be available here shortly.',
  },
  {
    key: 'fruits',
    label: 'Fruits',
    imageUrl: '/assets/storefront/cat-fruits.webp',
    alt: 'Fresh Fruits',
    darkSurface: false,
    bgColor: '#FBE6C9',
    upcomingDescription:
      'Seasonal fresh fruits hand-sorted for Arifwala families will be available here shortly.',
  },
  {
    key: 'meat',
    label: 'Meat',
    imageUrl: '/assets/storefront/cat-meat.webp',
    alt: 'Fresh Meat',
    darkSurface: false,
    bgColor: '#F9DFDC',
    upcomingDescription:
      'We are finalizing hygienic, fresh-cut halal meat sourcing for doorstep delivery across Arifwala.',
  },
  {
    key: 'dairy_eggs',
    label: 'Dairy & Eggs',
    imageUrl: '/assets/storefront/cat-dairy-eggs.webp',
    alt: 'Dairy and Eggs',
    darkSurface: true,
    bgColor: '#1E5238',
    upcomingDescription:
      'Pure farm milk, fresh dahi, desi ghee, and farm eggs are launching soon in Arifwala.',
  },
];
