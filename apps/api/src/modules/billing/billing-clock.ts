import { Injectable } from '@nestjs/common';

/** Billing-ийн "одоо" — тестэд `overrideProvider(BillingClock)`-оор цагийг удирдана */
export abstract class BillingClock {
  abstract now(): Date;
}

@Injectable()
export class SystemBillingClock extends BillingClock {
  now(): Date {
    return new Date();
  }
}
