import { Global, Module } from '@nestjs/common';
import { AuthGuard, CompanyGuard } from './auth/tenant';

/** Эзэмшигч: platform агент. Auth, companies, membership, RLS setup. */
@Global()
@Module({
  providers: [AuthGuard, CompanyGuard],
  exports: [AuthGuard, CompanyGuard],
})
export class PlatformModule {}
