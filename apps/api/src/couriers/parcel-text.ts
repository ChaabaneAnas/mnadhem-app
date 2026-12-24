import type { AwbRequest } from './carrier.types';

/** "Livré " → "livre", so names and states match whatever their accents, case or spacing. */
export function foldText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/’/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** Governorates are written with and without the article: "Kef", "Le Kef", "La Manouba", "Mannouba". */
export const governorateKey = (name: string) => foldText(name).replace(/^(le|la) /, '').replace('nn', 'n');

/**
 * Exactly 8 digits, as Tunisian carriers want it. Accepts the usual ways a number is
 * typed (spaces, dashes, a +216 / 00216 prefix); null when it cannot be one.
 */
export function tunisianPhone(phone: string): string | null {
  const digits = phone.replace(/\D/g, '').replace(/^(00)?216(?=\d{8}$)/, '');
  return /^\d{8}$/.test(digits) ? digits : null;
}

/** An office prints as sender; the store name in front tells the customer whose parcel it is. */
export const parcelDescription = ({ brand, items }: AwbRequest): string =>
  [brand, items.map((i) => `${i.quantity}x ${i.name}`).join(', ') || 'Articles'].filter(Boolean).join(' · ').slice(0, 200);

export const pieceCount = ({ items }: AwbRequest): number => items.reduce((sum, item) => sum + item.quantity, 0) || 1;
