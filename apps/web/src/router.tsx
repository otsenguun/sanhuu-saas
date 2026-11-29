import { createBrowserRouter } from 'react-router';
import { PublicOnly, RequireAuth, RequireCompany } from '@/auth/guards';
import { AppLayout } from '@/layout/AppLayout';
import { LoginPage } from '@/pages/auth/LoginPage';
import { RegisterPage } from '@/pages/auth/RegisterPage';
import { CompanySelectPage } from '@/pages/companies/CompanySelectPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { AccountsPage } from '@/pages/accounts/AccountsPage';
import { JournalListPage } from '@/pages/journal/JournalListPage';
import { JournalEntryFormPage } from '@/pages/journal/JournalEntryFormPage';
import { JournalEntryDetailPage } from '@/pages/journal/JournalEntryDetailPage';
import { PeriodsPage } from '@/pages/periods/PeriodsPage';
import { TrialBalancePage } from '@/pages/reports/TrialBalancePage';
import { GeneralLedgerPage } from '@/pages/reports/GeneralLedgerPage';
import { NotFoundPage, RouteErrorPage } from '@/pages/ErrorPages';

export const router = createBrowserRouter([
  {
    errorElement: <RouteErrorPage />,
    children: [
      {
        element: <PublicOnly />,
        children: [
          { path: '/login', element: <LoginPage /> },
          { path: '/register', element: <RegisterPage /> },
        ],
      },
      {
        element: <RequireAuth />,
        children: [
          { path: '/companies', element: <CompanySelectPage /> },
          {
            element: <RequireCompany />,
            children: [
              {
                element: <AppLayout />,
                children: [
                  { path: '/', element: <DashboardPage /> },
                  { path: '/journal', element: <JournalListPage /> },
                  { path: '/journal/new', element: <JournalEntryFormPage /> },
                  { path: '/journal/:id', element: <JournalEntryDetailPage /> },
                  { path: '/journal/:id/edit', element: <JournalEntryFormPage /> },
                  { path: '/accounts', element: <AccountsPage /> },
                  { path: '/periods', element: <PeriodsPage /> },
                  { path: '/reports/trial-balance', element: <TrialBalancePage /> },
                  { path: '/reports/general-ledger', element: <GeneralLedgerPage /> },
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
