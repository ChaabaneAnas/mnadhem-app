import { Transform } from 'class-transformer';
import { IsBoolean, Length, Matches, MaxLength, ValidateIf } from 'class-validator';

const Trim = (): PropertyDecorator =>
  Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value));

/** Unlike `@IsOptional()`, still rejects an explicit null. */
const IfSent = (): PropertyDecorator => ValidateIf((_, value) => value !== undefined);

/**
 * An https address with the parcel number somewhere after the host, or blank for
 * none. https only: the dashboard opens this link, so `javascript:` must not pass.
 */
const TRACKING_URL = /^(https:\/\/[^\s{}/?#]+[/?#]\S*\{number\}\S*)?$/;

export class CreateManualCarrierDto {
  @Trim()
  @Length(1, 60, { message: 'CARRIER_NAME_INVALID' })
  name!: string;

  @IfSent()
  @Trim()
  @MaxLength(500, { message: 'TRACKING_URL_INVALID' })
  @Matches(TRACKING_URL, { message: 'TRACKING_URL_INVALID' })
  trackingUrlTemplate?: string;
}

/** Fields left out keep their value; a blank link removes it. */
export class UpdateManualCarrierDto {
  @IfSent()
  @Trim()
  @Length(1, 60, { message: 'CARRIER_NAME_INVALID' })
  name?: string;

  @IfSent()
  @Trim()
  @MaxLength(500, { message: 'TRACKING_URL_INVALID' })
  @Matches(TRACKING_URL, { message: 'TRACKING_URL_INVALID' })
  trackingUrlTemplate?: string;

  @IfSent()
  @IsBoolean()
  enabled?: boolean;
}
