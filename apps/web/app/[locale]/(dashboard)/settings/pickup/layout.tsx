import { sectionTitle } from '../_components/section-title';

// The page is a client component, which cannot export metadata.
export const generateMetadata = sectionTitle('pickup');

export default function PickupLayout({ children }: { children: React.ReactNode }) {
  return children;
}
