import type { BusinessSettings } from '../types';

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
};
