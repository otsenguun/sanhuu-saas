import { createBrowserRouter } from 'react-router';
import { FullPageLoader, PublicOnly, RequireAuth, RequireCompany } from '@/auth/guards';
import { AppLayout } from '@/layout/AppLayout';
import { NotFoundPage, RouteErrorPage } from '@/pages/ErrorPages';

/**
 * Хуудсууд route-ийн `lazy`-гаар тусдаа chunk болж ачаалагдана (эхний bundle-ийг багасгана).
 * Guard, layout нь үндсэн bundle-д үлдэнэ.
 */
export const router = createBrowserRouter([
  {
    errorElement: <RouteErrorPage />,
    hydrateFallbackElement: <FullPageLoader />,
    children: [
      {
        // Нэвтэрсэн эсэхээс үл хамааран нээгдэнэ; хуудас өөрөө нэвтрэх шаардлагатайг шийднэ
        path: '/invite/:token',
        lazy: () => import('@/pages/members/InvitePage').then((m) => ({ Component: m.InvitePage })),
      },
      {
        // Нэвтэрсэн хэрэглэгч ч нээж чадна (имэйлийн линк)
        path: '/reset-password',
        lazy: () => import('@/pages/auth/ResetPasswordPage').then((m) => ({ Component: m.ResetPasswordPage })),
      },
      {
        element: <PublicOnly />,
        children: [
          { path: '/login', lazy: () => import('@/pages/auth/LoginPage').then((m) => ({ Component: m.LoginPage })) },
          { path: '/forgot-password', lazy: () => import('@/pages/auth/ForgotPasswordPage').then((m) => ({ Component: m.ForgotPasswordPage })) },
          { path: '/register', lazy: () => import('@/pages/auth/RegisterPage').then((m) => ({ Component: m.RegisterPage })) },
        ],
      },
      {
        element: <RequireAuth />,
        children: [
          {
            path: '/companies',
            lazy: () => import('@/pages/companies/CompanySelectPage').then((m) => ({ Component: m.CompanySelectPage })),
          },
          {
            // Платформын админ (компанийн layout-аас гадуур; AdminLayout өөрөө эрх, 2FA шалгана)
            path: '/admin',
            lazy: () => import('@/pages/admin/AdminLayout').then((m) => ({ Component: m.AdminLayout })),
            children: [
              { index: true, lazy: () => import('@/pages/admin/AdminOverviewPage').then((m) => ({ Component: m.AdminOverviewPage })) },
              { path: 'companies', lazy: () => import('@/pages/admin/AdminCompaniesPage').then((m) => ({ Component: m.AdminCompaniesPage })) },
              { path: 'companies/:id', lazy: () => import('@/pages/admin/AdminCompanyDetailPage').then((m) => ({ Component: m.AdminCompanyDetailPage })) },
              { path: 'users', lazy: () => import('@/pages/admin/AdminUsersPage').then((m) => ({ Component: m.AdminUsersPage })) },
            ],
          },
          {
            // Хэрэглэгчийн түвшин (компани сонгоогүй ч нээгдэнэ)
            element: <AppLayout />,
            children: [
              {
                path: '/account/security',
                lazy: () => import('@/pages/account/SecurityPage').then((m) => ({ Component: m.SecurityPage })),
              },
            ],
          },
          {
            element: <RequireCompany />,
            children: [
              {
                element: <AppLayout />,
                children: [
                  { path: '/', lazy: () => import('@/pages/DashboardPage').then((m) => ({ Component: m.DashboardPage })) },
                  { path: '/journal', lazy: () => import('@/pages/journal/JournalListPage').then((m) => ({ Component: m.JournalListPage })) },
                  {
                    path: '/journal/recurring',
                    lazy: () => import('@/pages/journal/RecurringListPage').then((m) => ({ Component: m.RecurringListPage })),
                  },
                  {
                    path: '/journal/recurring/new',
                    lazy: () => import('@/pages/journal/RecurringFormPage').then((m) => ({ Component: m.RecurringFormPage })),
                  },
                  {
                    path: '/journal/recurring/:id',
                    lazy: () => import('@/pages/journal/RecurringDetailPage').then((m) => ({ Component: m.RecurringDetailPage })),
                  },
                  {
                    path: '/journal/recurring/:id/edit',
                    lazy: () => import('@/pages/journal/RecurringFormPage').then((m) => ({ Component: m.RecurringFormPage })),
                  },
                  {
                    path: '/journal/new',
                    lazy: () => import('@/pages/journal/JournalEntryFormPage').then((m) => ({ Component: m.JournalEntryFormPage })),
                  },
                  {
                    path: '/journal/:id',
                    lazy: () => import('@/pages/journal/JournalEntryDetailPage').then((m) => ({ Component: m.JournalEntryDetailPage })),
                  },
                  {
                    path: '/journal/:id/edit',
                    lazy: () => import('@/pages/journal/JournalEntryFormPage').then((m) => ({ Component: m.JournalEntryFormPage })),
                  },
                  { path: '/accounts', lazy: () => import('@/pages/accounts/AccountsPage').then((m) => ({ Component: m.AccountsPage })) },
                  { path: '/periods', lazy: () => import('@/pages/periods/PeriodsPage').then((m) => ({ Component: m.PeriodsPage })) },
                  {
                    path: '/exchange-rates',
                    lazy: () => import('@/pages/fx/ExchangeRatesPage').then((m) => ({ Component: m.ExchangeRatesPage })),
                  },
                  {
                    path: '/year-end-close',
                    lazy: () => import('@/pages/closing/YearEndClosePage').then((m) => ({ Component: m.YearEndClosePage })),
                  },
                  {
                    path: '/fx-revaluation',
                    lazy: () => import('@/pages/fx/FxRevaluationPage').then((m) => ({ Component: m.FxRevaluationPage })),
                  },
                  { path: '/partners', lazy: () => import('@/pages/partners/PartnersPage').then((m) => ({ Component: m.PartnersPage })) },
                  {
                    path: '/treasury/accounts',
                    lazy: () => import('@/pages/treasury/CashAccountsPage').then((m) => ({ Component: m.CashAccountsPage })),
                  },
                  {
                    path: '/treasury/documents',
                    lazy: () => import('@/pages/treasury/CashDocumentsPage').then((m) => ({ Component: m.CashDocumentsPage })),
                  },
                  {
                    path: '/treasury/documents/new',
                    lazy: () => import('@/pages/treasury/CashDocumentFormPage').then((m) => ({ Component: m.CashDocumentFormPage })),
                  },
                  {
                    path: '/treasury/documents/:id',
                    lazy: () => import('@/pages/treasury/CashDocumentDetailPage').then((m) => ({ Component: m.CashDocumentDetailPage })),
                  },
                  {
                    path: '/treasury/documents/:id/edit',
                    lazy: () => import('@/pages/treasury/CashDocumentFormPage').then((m) => ({ Component: m.CashDocumentFormPage })),
                  },
                  {
                    path: '/treasury/bank-statements',
                    lazy: () => import('@/pages/treasury/BankStatementsPage').then((m) => ({ Component: m.BankStatementsPage })),
                  },
                  {
                    path: '/treasury/bank-rules',
                    lazy: () => import('@/pages/treasury/BankRulesPage').then((m) => ({ Component: m.BankRulesPage })),
                  },
                  {
                    path: '/treasury/templates',
                    lazy: () => import('@/pages/treasury/TemplatesPage').then((m) => ({ Component: m.TemplatesPage })),
                  },
                  {
                    path: '/treasury/cash-book',
                    lazy: () => import('@/pages/treasury/CashBookPage').then((m) => ({ Component: m.CashBookPage })),
                  },
                  {
                    path: '/reports/trial-balance',
                    lazy: () => import('@/pages/reports/TrialBalancePage').then((m) => ({ Component: m.TrialBalancePage })),
                  },
                  {
                    path: '/reports/general-ledger',
                    lazy: () => import('@/pages/reports/GeneralLedgerPage').then((m) => ({ Component: m.GeneralLedgerPage })),
                  },
                  {
                    path: '/arap',
                    lazy: () => import('@/pages/arap/ArapOverviewPage').then((m) => ({ Component: m.ArapOverviewPage })),
                  },
                  {
                    path: '/arap/receivables',
                    lazy: () => import('@/pages/arap/OpenItemsPage').then((m) => ({ Component: m.ReceivablesPage })),
                  },
                  {
                    path: '/arap/payables',
                    lazy: () => import('@/pages/arap/OpenItemsPage').then((m) => ({ Component: m.PayablesPage })),
                  },
                  {
                    path: '/reports/partner-balances',
                    lazy: () => import('@/pages/reports/PartnerBalancesPage').then((m) => ({ Component: m.PartnerBalancesPage })),
                  },
                  {
                    path: '/reports/financial-position',
                    lazy: () => import('@/pages/statements/FinancialPositionPage').then((m) => ({ Component: m.FinancialPositionPage })),
                  },
                  {
                    path: '/reports/equity-changes',
                    lazy: () => import('@/pages/statements/EquityChangesPage').then((m) => ({ Component: m.EquityChangesPage })),
                  },
                  {
                    path: '/reports/cash-flow',
                    lazy: () => import('@/pages/statements/CashFlowPage').then((m) => ({ Component: m.CashFlowPage })),
                  },
                  {
                    path: '/reports/income-statement',
                    lazy: () => import('@/pages/statements/IncomeStatementPage').then((m) => ({ Component: m.IncomeStatementPage })),
                  },
                  {
                    path: '/reports/statement-mapping',
                    lazy: () => import('@/pages/statements/AccountMappingPage').then((m) => ({ Component: m.AccountMappingPage })),
                  },
                  {
                    path: '/settings/opening-balances',
                    lazy: () => import('@/pages/statements/OpeningBalancesPage').then((m) => ({ Component: m.OpeningBalancesPage })),
                  },
                  {
                    path: '/settings/import',
                    lazy: () => import('@/pages/settings/DataImportPage').then((m) => ({ Component: m.DataImportPage })),
                  },
                  {
                    path: '/settings/billing',
                    lazy: () => import('@/pages/billing/BillingPage').then((m) => ({ Component: m.BillingPage })),
                  },
                  {
                    path: '/sales/invoices',
                    lazy: () => import('@/pages/invoicing/InvoicesPage').then((m) => ({ Component: m.SalesInvoicesPage })),
                  },
                  {
                    path: '/sales/invoices/new',
                    lazy: () => import('@/pages/invoicing/InvoiceFormPage').then((m) => ({ Component: m.SalesInvoiceFormPage })),
                  },
                  {
                    path: '/sales/invoices/:id',
                    lazy: () => import('@/pages/invoicing/InvoiceDetailPage').then((m) => ({ Component: m.SalesInvoiceDetailPage })),
                  },
                  {
                    path: '/sales/invoices/:id/edit',
                    lazy: () => import('@/pages/invoicing/InvoiceFormPage').then((m) => ({ Component: m.SalesInvoiceFormPage })),
                  },
                  {
                    path: '/purchases/invoices',
                    lazy: () => import('@/pages/invoicing/InvoicesPage').then((m) => ({ Component: m.PurchaseInvoicesPage })),
                  },
                  {
                    path: '/purchases/invoices/new',
                    lazy: () => import('@/pages/invoicing/InvoiceFormPage').then((m) => ({ Component: m.PurchaseInvoiceFormPage })),
                  },
                  {
                    path: '/purchases/invoices/:id',
                    lazy: () => import('@/pages/invoicing/InvoiceDetailPage').then((m) => ({ Component: m.PurchaseInvoiceDetailPage })),
                  },
                  {
                    path: '/purchases/invoices/:id/edit',
                    lazy: () => import('@/pages/invoicing/InvoiceFormPage').then((m) => ({ Component: m.PurchaseInvoiceFormPage })),
                  },
                  {
                    path: '/inventory/items',
                    lazy: () => import('@/pages/inventory/ItemsPage').then((m) => ({ Component: m.ItemsPage })),
                  },
                  {
                    path: '/inventory/warehouses',
                    lazy: () => import('@/pages/inventory/WarehousesPage').then((m) => ({ Component: m.WarehousesPage })),
                  },
                  {
                    path: '/inventory/documents',
                    lazy: () => import('@/pages/inventory/DocumentsPage').then((m) => ({ Component: m.InventoryDocumentsPage })),
                  },
                  {
                    path: '/inventory/documents/new',
                    lazy: () => import('@/pages/inventory/DocumentFormPage').then((m) => ({ Component: m.InventoryDocumentFormPage })),
                  },
                  {
                    path: '/inventory/documents/:id',
                    lazy: () => import('@/pages/inventory/DocumentDetailPage').then((m) => ({ Component: m.InventoryDocumentDetailPage })),
                  },
                  {
                    path: '/inventory/documents/:id/edit',
                    lazy: () => import('@/pages/inventory/DocumentFormPage').then((m) => ({ Component: m.InventoryDocumentFormPage })),
                  },
                  {
                    path: '/inventory/opening-balances',
                    lazy: () => import('@/pages/inventory/OpeningBalancesPage').then((m) => ({ Component: m.InventoryOpeningPage })),
                  },
                  {
                    path: '/inventory/reports/balance',
                    lazy: () => import('@/pages/inventory/ReportPages').then((m) => ({ Component: m.StockBalancePage })),
                  },
                  {
                    path: '/inventory/reports/summary',
                    lazy: () => import('@/pages/inventory/ReportPages').then((m) => ({ Component: m.StockSummaryPage })),
                  },
                  {
                    path: '/inventory/reports/item-card',
                    lazy: () => import('@/pages/inventory/ReportPages').then((m) => ({ Component: m.ItemCardPage })),
                  },
                  {
                    path: '/fixed-assets/assets',
                    lazy: () => import('@/pages/fixed-assets/AssetsPage').then((m) => ({ Component: m.AssetsPage })),
                  },
                  {
                    path: '/fixed-assets/assets/new',
                    lazy: () => import('@/pages/fixed-assets/AssetFormPage').then((m) => ({ Component: m.AssetFormPage })),
                  },
                  {
                    path: '/fixed-assets/assets/:id',
                    lazy: () => import('@/pages/fixed-assets/AssetDetailPage').then((m) => ({ Component: m.AssetDetailPage })),
                  },
                  {
                    path: '/fixed-assets/assets/:id/edit',
                    lazy: () => import('@/pages/fixed-assets/AssetFormPage').then((m) => ({ Component: m.AssetFormPage })),
                  },
                  {
                    path: '/fixed-assets/depreciation',
                    lazy: () => import('@/pages/fixed-assets/DepreciationPages').then((m) => ({ Component: m.DepreciationRunsPage })),
                  },
                  {
                    path: '/fixed-assets/depreciation/:id',
                    lazy: () => import('@/pages/fixed-assets/DepreciationPages').then((m) => ({ Component: m.DepreciationRunDetailPage })),
                  },
                  {
                    path: '/fixed-assets/reports/register',
                    lazy: () => import('@/pages/fixed-assets/ReportPages').then((m) => ({ Component: m.AssetRegisterPage })),
                  },
                  {
                    path: '/fixed-assets/reports/depreciation',
                    lazy: () => import('@/pages/fixed-assets/ReportPages').then((m) => ({ Component: m.AssetDepreciationReportPage })),
                  },
                  {
                    path: '/settings/fixed-assets',
                    lazy: () => import('@/pages/fixed-assets/FixedAssetSettingsPage').then((m) => ({ Component: m.FixedAssetSettingsPage })),
                  },
                  {
                    path: '/payroll/employees',
                    lazy: () => import('@/pages/payroll/EmployeesPage').then((m) => ({ Component: m.EmployeesPage })),
                  },
                  {
                    path: '/payroll/runs',
                    lazy: () => import('@/pages/payroll/RunsPages').then((m) => ({ Component: m.PayrollRunsPage })),
                  },
                  {
                    path: '/payroll/advances',
                    lazy: () => import('@/pages/payroll/AdvancesPages').then((m) => ({ Component: m.PayrollAdvancesPage })),
                  },
                  {
                    path: '/payroll/advances/new',
                    lazy: () => import('@/pages/payroll/AdvancesPages').then((m) => ({ Component: m.PayrollAdvanceFormPage })),
                  },
                  {
                    path: '/payroll/advances/:id',
                    lazy: () => import('@/pages/payroll/AdvancesPages').then((m) => ({ Component: m.PayrollAdvanceDetailPage })),
                  },
                  {
                    path: '/payroll/runs/:id',
                    lazy: () => import('@/pages/payroll/RunsPages').then((m) => ({ Component: m.PayrollRunDetailPage })),
                  },
                  {
                    path: '/payroll/runs/:id/payslips/:employeeId',
                    lazy: () => import('@/pages/payroll/PayslipPage').then((m) => ({ Component: m.PayslipPage })),
                  },
                  {
                    path: '/payroll/reports/annual',
                    lazy: () => import('@/pages/payroll/AnnualReportPage').then((m) => ({ Component: m.AnnualPayrollReportPage })),
                  },
                  {
                    path: '/settings/payroll',
                    lazy: () => import('@/pages/payroll/PayrollSettingsPage').then((m) => ({ Component: m.PayrollSettingsPage })),
                  },
                  {
                    path: '/settings/inventory',
                    lazy: () => import('@/pages/inventory/InventorySettingsPage').then((m) => ({ Component: m.InventorySettingsPage })),
                  },
                  {
                    path: '/reports/receivables-aging',
                    lazy: () => import('@/pages/reports/AgingPage').then((m) => ({ Component: m.ReceivablesAgingPage })),
                  },
                  {
                    path: '/reports/payables-aging',
                    lazy: () => import('@/pages/reports/AgingPage').then((m) => ({ Component: m.PayablesAgingPage })),
                  },
                  {
                    path: '/reports/statement',
                    lazy: () => import('@/pages/reports/StatementOfAccountPage').then((m) => ({ Component: m.StatementOfAccountPage })),
                  },
                  {
                    path: '/reports/vat-register',
                    lazy: () => import('@/pages/reports/VatRegisterPage').then((m) => ({ Component: m.VatRegisterPage })),
                  },
                  {
                    path: '/settings/invoicing',
                    lazy: () => import('@/pages/invoicing/InvoicingSettingsPage').then((m) => ({ Component: m.InvoicingSettingsPage })),
                  },
                  {
                    path: '/settings/ebarimt',
                    lazy: () => import('@/pages/ebarimt/EbarimtSettingsPage').then((m) => ({ Component: m.EbarimtSettingsPage })),
                  },
                  {
                    path: '/ebarimt/receipts',
                    lazy: () => import('@/pages/ebarimt/ReceiptsPage').then((m) => ({ Component: m.ReceiptsPage })),
                  },
                  {
                    path: '/settings/members',
                    lazy: () => import('@/pages/members/MembersPage').then((m) => ({ Component: m.MembersPage })),
                  },
                  {
                    path: '/audit-log',
                    lazy: () => import('@/pages/audit/AuditLogPage').then((m) => ({ Component: m.AuditLogPage })),
                  },
                  { path: '*', element: <NotFoundPage /> },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
]);
