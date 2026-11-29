import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  type BillingInvoice,
  type BillingInvoiceDetail,
  type BillingPlan,
  CheckoutInput,
  type QpayCallbackResponse,
  type SubscriptionInfo,
} from '@sanhuu/shared';
import { ZodPipe } from '../../common/zod.pipe';
import {
  Authenticated,
  type AuthUser,
  type CompanyContext,
  CurrentCompany,
  CurrentUser,
  TenantScoped,
} from '../../platform/auth/tenant';
import { BILLING_CHECKOUT_ROLES, BILLING_INVOICE_READ_ROLES } from './billing.common';
import { BillingInvoicesService } from './billing-invoices.service';
import { PlansService } from './plans.service';
import { SkipSubscriptionCheck } from './subscription-write.guard';
import { SubscriptionsService } from './subscriptions.service';

const invoiceIdPipe = new ParseUUIDPipe({
  exceptionFactory: () => new BadRequestException('Нэхэмжлэхийн дугаар (id) буруу байна'),
});

/** Endpoint-уудын тайлбар: packages/shared/src/contracts/billing.ts. Read-only компани ч төлбөрөө төлж чадна. */
@Controller('billing')
@SkipSubscriptionCheck()
export class BillingController {
  constructor(
    private readonly plans: PlansService,
    private readonly subscriptions: SubscriptionsService,
    private readonly invoices: BillingInvoicesService,
  ) {}

  @Get('plans')
  @Authenticated()
  listPlans(): Promise<BillingPlan[]> {
    return this.plans.listActive();
  }

  @Get('subscription')
  @TenantScoped()
  subscription(@CurrentCompany() company: CompanyContext): Promise<SubscriptionInfo> {
    return this.subscriptions.getInfo(company.id);
  }

  @Post('checkout')
  @TenantScoped(...BILLING_CHECKOUT_ROLES)
  checkout(
    @CurrentUser() user: AuthUser,
    @CurrentCompany() company: CompanyContext,
    @Body(new ZodPipe(CheckoutInput)) body: CheckoutInput,
  ): Promise<BillingInvoiceDetail> {
    return this.invoices.checkout(company.id, user.id, body);
  }

  @Get('invoices')
  @TenantScoped(...BILLING_INVOICE_READ_ROLES)
  listInvoices(@CurrentCompany() company: CompanyContext): Promise<BillingInvoice[]> {
    return this.invoices.list(company.id);
  }

  @Get('invoices/:id/status')
  @TenantScoped(...BILLING_INVOICE_READ_ROLES)
  invoiceStatus(
    @CurrentCompany() company: CompanyContext,
    @Param('id', invoiceIdPipe) id: string,
  ): Promise<BillingInvoiceDetail> {
    return this.invoices.status(company.id, id.toLowerCase());
  }

  /**
   * QPay callback (нийтийн, auth-гүй). Body-г уншихгүй — `payment/check`-ээр баталгаажуулна.
   * QPay callback-ийг аль method-оор дууддагийг албан ёсны баримтаас шалгах хүртэл GET-ийг ч хүлээн авна.
   */
  @Post('qpay/callback')
  @HttpCode(200)
  qpayCallback(@Query('invoice') invoice: unknown, @Query('token') token: unknown): Promise<QpayCallbackResponse> {
    return this.invoices.handleCallback(invoice, token);
  }

  @Get('qpay/callback')
  qpayCallbackGet(@Query('invoice') invoice: unknown, @Query('token') token: unknown): Promise<QpayCallbackResponse> {
    return this.invoices.handleCallback(invoice, token);
  }
}
