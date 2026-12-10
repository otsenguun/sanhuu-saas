import { Module } from '@nestjs/common';
import { ArapModule } from '../arap/arap.module';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';

/** Эзэмшигч: dashboard агент. Удирдлагын хянах самбар — зөвхөн унших. */
@Module({ imports: [ArapModule], controllers: [DashboardController], providers: [DashboardService], exports: [DashboardService] })
export class DashboardModule {}
