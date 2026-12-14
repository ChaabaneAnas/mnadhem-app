-- ClientInfo.Version: 'v1.0' was inferred from the field's 4-character limit
-- before §4.1.1 of the Aramex manual was readable (the value sits in a
-- screenshot, so every text extraction of that section came back blank). The
-- manual gives 'v1', and Aramex's own WSDL namespace is .../ShippingAPI/v1/.
ALTER TABLE "CourierAccount" ALTER COLUMN "version" SET DEFAULT 'v1';

-- Rows still holding the old inferred default were never a merchant's choice --
-- nobody typed 'v1.0', it was our guess -- and no account carrying it has ever
-- authenticated against Aramex. Corrected in place. An account where someone
-- deliberately entered something else is left alone.
UPDATE "CourierAccount" SET "version" = 'v1' WHERE "version" = 'v1.0';
