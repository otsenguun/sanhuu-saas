import { RequiresModule } from '../../common/requires-module';
import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import {
  ActivateAssetInput,
  type Asset,
  type AssetCategory,
  AssetCategoryInput,
  AssetInput,
  AssetListQuery,
  AssetRegisterQuery,
  type AssetRegisterReport,
  type AssetSummary,
  CancelDisposalInput,
  DisposeAssetInput,
  type FixedAssetSettings,
  FixedAssetSettingsInput,
  type Paginated,
} from '@sanhuu/shared';
import { z } from 'zod';
import { ZodPipe } from '../../common/zod.pipe';
import { type AuthUser, type CompanyContext, CurrentCompany, CurrentUser, TenantScoped } from '../../platform/auth/tenant';
import { AssetsService } from './assets/assets.service';
import { CategoriesService } from './categories/categories.service';
import { FA_SETTINGS_ROLES, FA_WRITE_ROLES } from './fixed-assets.constants';
import { RegisterService } from './reports/register.service';
import { FaSettingsService } from './settings/fa-settings.service';

const CategoryListQuery = z.object({ includeInactive: z.enum(['true', 'false']).optional() });
type CategoryListQuery = z.infer<typeof CategoryListQuery>;

@RequiresModule('fixed_assets')
@Controller('fixed-assets')
export class FixedAssetsController {
  constructor(
    private readonly settings: FaSettingsService,
    private readonly categories: CategoriesService,
    private readonly assets: AssetsService,
    private readonly register: RegisterService,
  ) {}

  @Get('settings')
  @TenantScoped()
  getSettings(@CurrentCompany() c: CompanyContext): Promise<FixedAssetSettings> {
    return this.settings.get(c.id);
  }

  @Put('settings')
  @TenantScoped(...FA_SETTINGS_ROLES)
  updateSettings(@CurrentCompany() c: CompanyContext, @Body(new ZodPipe(FixedAssetSettingsInput)) body: FixedAssetSettingsInput): Promise<FixedAssetSettings> {
    return this.settings.update(c.id, body);
  }

  @Get('categories')
  @TenantScoped()
  listCategories(@CurrentCompany() c: CompanyContext, @Query(new ZodPipe(CategoryListQuery)) q: CategoryListQuery): Promise<AssetCategory[]> {
    return this.categories.list(c.id, q.includeInactive === 'true');
  }

  @Post('categories')
  @TenantScoped(...FA_SETTINGS_ROLES)
  createCategory(@CurrentCompany() c: CompanyContext, @Body(new ZodPipe(AssetCategoryInput)) body: AssetCategoryInput): Promise<AssetCategory> {
    return this.categories.create(c.id, body);
  }

  @Put('categories/:id')
  @TenantScoped(...FA_SETTINGS_ROLES)
  updateCategory(
    @CurrentCompany() c: CompanyContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(AssetCategoryInput)) body: AssetCategoryInput,
  ): Promise<AssetCategory> {
    return this.categories.update(c.id, id, body);
  }

  @Get('assets')
  @TenantScoped()
  listAssets(@CurrentCompany() c: CompanyContext, @Query(new ZodPipe(AssetListQuery)) q: AssetListQuery): Promise<Paginated<AssetSummary>> {
    return this.assets.list(c.id, q);
  }

  @Post('assets')
  @TenantScoped(...FA_WRITE_ROLES)
  createAsset(@CurrentCompany() c: CompanyContext, @CurrentUser() u: AuthUser, @Body(new ZodPipe(AssetInput)) body: AssetInput): Promise<Asset> {
    return this.assets.create(c.id, u.id, body);
  }

  @Get('assets/:id')
  @TenantScoped()
  getAsset(@CurrentCompany() c: CompanyContext, @Param('id', ParseUUIDPipe) id: string): Promise<Asset> {
    return this.assets.get(c.id, id);
  }

  @Put('assets/:id')
  @TenantScoped(...FA_WRITE_ROLES)
  updateAsset(@CurrentCompany() c: CompanyContext, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(AssetInput)) body: AssetInput): Promise<Asset> {
    return this.assets.update(c.id, id, body);
  }

  @Delete('assets/:id')
  @HttpCode(204)
  @TenantScoped(...FA_WRITE_ROLES)
  removeAsset(@CurrentCompany() c: CompanyContext, @Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.assets.remove(c.id, id);
  }

  @Post('assets/:id/activate')
  @TenantScoped(...FA_WRITE_ROLES)
  activate(
    @CurrentCompany() c: CompanyContext,
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(ActivateAssetInput)) body: ActivateAssetInput,
  ): Promise<Asset> {
    return this.assets.activate(c.id, u.id, id, body);
  }

  @Post('assets/:id/dispose')
  @TenantScoped(...FA_WRITE_ROLES)
  dispose(
    @CurrentCompany() c: CompanyContext,
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(DisposeAssetInput)) body: DisposeAssetInput,
  ): Promise<Asset> {
    return this.assets.dispose(c.id, u.id, id, body);
  }

  @Post('assets/:id/cancel-disposal')
  @TenantScoped(...FA_WRITE_ROLES)
  cancelDisposal(
    @CurrentCompany() c: CompanyContext,
    @CurrentUser() u: AuthUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(CancelDisposalInput)) body: CancelDisposalInput,
  ): Promise<Asset> {
    return this.assets.cancelDisposal(c.id, u.id, id, body);
  }

  @Get('reports/register')
  @TenantScoped()
  registerReport(@CurrentCompany() c: CompanyContext, @Query(new ZodPipe(AssetRegisterQuery)) q: AssetRegisterQuery): Promise<AssetRegisterReport> {
    return this.register.register(c.id, q);
  }
}
