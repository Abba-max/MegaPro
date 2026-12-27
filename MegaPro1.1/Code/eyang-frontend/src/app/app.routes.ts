import { Routes } from '@angular/router';
import { LayoutComponent } from './components/layout/layout.component';
import { PublicLayoutComponent } from './components/public-layout/public-layout.component';
import { authGuard, adminGuard, ownerGuard } from './services/auth.guard';

export const routes: Routes = [
  // ── Standalone Auth routes (clean, modern full-page design) ─────────
  {
    path: 'login',
    loadComponent: () => import('./pages/auth/login/login.component').then(c => c.LoginComponent)
  },
  {
    path: 'signup',
    loadComponent: () => import('./pages/auth/signup/signup.component').then(c => c.SignupComponent)
  },
  {
    path: 'verify',
    loadComponent: () => import('./pages/auth/verify/verify.component').then(c => c.VerifyComponent)
  },
  {
    path: 'forgot-password',
    loadComponent: () => import('./pages/auth/forgot-password/forgot-password.component').then(c => c.ForgotPasswordComponent)
  },
  {
    path: 'reset-password',
    loadComponent: () => import('./pages/auth/reset-password/reset-password.component').then(c => c.ResetPasswordComponent)
  },

  // ── Public routes (no auth required) ──────────────────────────────
  {
    path: '',
    component: PublicLayoutComponent,
    children: [
      {
        path: '',
        loadComponent: () => import('./pages/home/home.component').then(c => c.HomeComponent)
      },
      {
        path: 'housing/:id',
        loadComponent: () => import('./pages/housing-detail/housing-detail.component').then(c => c.HousingDetailComponent)
      },
      {
        path: 'faq',
        loadComponent: () => import('./pages/faq/faq.component').then(c => c.FaqComponent)
      },
      {
        path: 'messages',
        loadComponent: () => import('./pages/messages/messages.component').then(c => c.MessagesComponent)
      },
      {
        path: 'contact',
        loadComponent: () => import('./pages/contact/contact.component').then(c => c.ContactComponent)
      },
      {
        path: 'privacy',
        loadComponent: () => import('./pages/legal/privacy.component').then(c => c.PrivacyComponent)
      },
      {
        path: 'terms',
        loadComponent: () => import('./pages/legal/terms.component').then(c => c.TermsComponent)
      },
      {
        path: 'verify-invoice/:id',
        loadComponent: () => import('./pages/verify-invoice/verify-invoice.component').then(c => c.VerifyInvoiceComponent)
      }
    ]
  },

  // ── Authenticated routes (any logged-in user) ─────────────────────
  // Both owners and visitors land here; DashboardComponent branches
  // internally using user.role === 'Owner' to show the correct view.
  {
    path: '',
    component: LayoutComponent,
    canActivate: [authGuard],
    children: [
      {
        path: 'dashboard',
        loadComponent: () => import('./pages/dashboard/dashboard.component').then(c => c.DashboardComponent)
      },
      {
        path: 'dashboard/reservations/:id',
        loadComponent: () => import('./pages/reservation-detail/reservation-detail.component').then(c => c.ReservationDetailComponent)
      },
      {
        path: 'dashboard/housing/new',
        loadComponent: () => import('./pages/housing-editor/housing-editor.component').then(c => c.HousingEditorComponent)
      },
      {
        path: 'dashboard/housing/:id/edit',
        loadComponent: () => import('./pages/housing-editor/housing-editor.component').then(c => c.HousingEditorComponent)
      },
      {
        path: 'profile',
        loadComponent: () => import('./pages/profile/profile.component').then(c => c.ProfileComponent)
      }

    ]
  },
  {
    path: 'map-search',
    loadComponent: () =>
      import('./pages/map-search/map.search.component')
        .then(c => c.MapSearchComponent),
 
  },
  // ── Admin-only routes ──────────────────────────────────────────────
  {
    path: 'app-admin',
    component: LayoutComponent,
    canActivate: [adminGuard],
    children: [
      { path: '', redirectTo: 'overview', pathMatch: 'full' }, 
      {
        path: 'overview',
        loadComponent: () => import('./pages/admin-overview/admin-overview.component').then(c => c.AdminOverviewComponent)
      },
      {
        path: 'analytics',
        loadComponent: () => import('./pages/admin-analytics/admin-analytics.component').then(c => c.AdminAnalyticsComponent)
      },
      {
        path: 'analytics/journey',
        loadComponent: () => import('./pages/admin-journey-detail/admin-journey-detail.component').then(c => c.AdminJourneyDetailComponent)
      },
      {
        path: 'users',
        loadComponent: () => import('./pages/admin-users/admin-users.component').then(c => c.AdminUsersComponent)
      },
      {
        path: 'users/:id/edit',
        loadComponent: () => import('./pages/admin-user-edit/admin-user-edit.component').then(c => c.AdminUserEditComponent)
      },
      {
        path: 'users/:id',
        loadComponent: () => import('./pages/admin-user-detail/admin-user-detail.component').then(c => c.AdminUserDetailComponent)
      },
      {
        path: 'verification',
        loadComponent: () => import('./pages/admin-verification/admin-verification.component').then(c => c.AdminVerificationComponent)
      },
      {
        path: 'logements',
        loadComponent: () => import('./pages/admin-logements/admin-logements.component').then(c => c.AdminLogementsComponent)
      },
      {
        path: 'logements/new',
        loadComponent: () => import('./pages/housing-editor/housing-editor.component').then(c => c.HousingEditorComponent)
      },
      {
        path: 'logements/:id/edit',
        loadComponent: () => import('./pages/housing-editor/housing-editor.component').then(c => c.HousingEditorComponent)
      },
      {
        path: 'bookings',
        loadComponent: () => import('./pages/admin-bookings/admin-bookings.component').then(c => c.AdminBookingsComponent)
      },
      {
        path: 'bookings/:id',
        loadComponent: () => import('./pages/admin-booking-detail/admin-booking-detail.component').then(c => c.AdminBookingDetailComponent)
      },
      {
        path: 'settings',
        loadComponent: () => import('./pages/admin-settings/admin-settings.component').then(c => c.AdminSettingsComponent)
      },
      {
        path: 'reports',
        loadComponent: () => import('./pages/admin-reports/admin-reports.component').then(c => c.AdminReportsComponent)
      },
      {
        path: 'reviews',
        loadComponent: () => import('./pages/admin-reviews/admin-reviews.component').then(c => c.AdminReviewsComponent)
      },
      {
        path: 'reviews/:id',
        loadComponent: () => import('./pages/admin-review-detail/admin-review-detail.component').then(c => c.AdminReviewDetailComponent)
      },
      {
        path: 'contacts',
        loadComponent: () => import('./pages/admin-contacts/admin-contacts.components').then(c => c.AdminContactsComponent)
      },
      {
        path: 'monitoring',
        loadComponent: () => import('./pages/admin-monitoring/admin-monitoring.component').then(c => c.AdminMonitoringComponent)
      },
      {
        path: 'logs',
        loadComponent: () => import('./pages/admin-logs/admin-logs.component').then(c => c.AdminLogsComponent)
      },
      {
        path: 'banned-words',
        loadComponent: () => import('./pages/admin-banned-words/admin-banned-words.component').then(c => c.AdminBannedWordsComponent)
      }
    ]
  },

  // ── Fallback ───────────────────────────────────────────────────────
  { path: '**', redirectTo: '' }
];




