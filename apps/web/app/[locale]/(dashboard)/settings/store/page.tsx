import { StoreDetails } from '../_components/store-details';
import { sectionTitle } from '../_components/section-title';

export const generateMetadata = sectionTitle('store');

/** Store details on its own, for the phone list; on desktop /settings shows it too. */
export default function StorePage() {
  return <StoreDetails />;
}
