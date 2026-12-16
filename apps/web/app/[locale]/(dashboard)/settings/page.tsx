import { StoreDetails } from './_components/store-details';
import { SettingsLinks } from './_components/settings-tabs';
import { settingsAccess } from './_components/settings-access';

/** Phones and tablets: the grouped list of sections. Desktop: store details, next to the side menu. */
export default async function SettingsPage() {
  const access = await settingsAccess();
  return (
    <>
      <div className="lg:hidden">
        <SettingsLinks variant="list" {...access} />
      </div>
      <div className="max-lg:hidden">
        <StoreDetails />
      </div>
    </>
  );
}
