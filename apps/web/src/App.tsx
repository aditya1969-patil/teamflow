import { useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { Toaster } from 'sonner';
import { LandingPage } from '@/pages/LandingPage';
import { LoginPage, RegisterPage, VerifyOtpPage, ForgotPasswordPage, ResetPasswordPage, VerifyEmailPage, AcceptInvitePage } from '@/pages/AuthPages';
import { OnboardingPage } from '@/pages/OnboardingPage';
import { DashboardPage } from '@/pages/DashboardPage';
import { ProjectsPage } from '@/pages/ProjectsPage';
import { BoardPage } from '@/pages/BoardPage';
import { CalendarPage } from '@/pages/CalendarPage';
import { TeamPage } from '@/pages/TeamPage';
import { AnalyticsPage } from '@/pages/AnalyticsPage';
import { NotificationsPage } from '@/pages/NotificationsPage';
import { SettingsPage } from '@/pages/SettingsPage';
import { ActivityPage } from '@/pages/ActivityPage';
import { BillingPage } from '@/pages/BillingPage';
import { ConfirmProvider } from '@/components/ConfirmProvider';
import { AppLayout } from '@/components/layout/AppLayout';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { useAppSelector } from '@/store';
import { applyTheme } from '@/store/uiSlice';

function NotFound() {
  return <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center"><h1 className="text-3xl font-bold">Page not found</h1><p className="text-muted-foreground">The page you are looking for does not exist.</p><a href="/" className="text-primary hover:underline">Go home</a></div>;
}
export function App() {
  const theme = useAppSelector((s) => s.ui.theme);
  useEffect(() => { applyTheme(theme); }, [theme]);
  useEffect(() => {
    if (theme !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => applyTheme('system');
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [theme]);
  const isDark = theme === 'dark' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  return (
    <ConfirmProvider>
      <Toaster richColors position="top-right" theme={isDark ? 'dark' : 'light'} />
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/verify-otp" element={<VerifyOtpPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/verify-email" element={<VerifyEmailPage />} />
        <Route path="/invite/accept" element={<AcceptInvitePage />} />
        <Route element={<ProtectedRoute />}>
          <Route path="/onboarding/create-workspace" element={<OnboardingPage />} />
          <Route path="/app" element={<AppLayout />}>
            <Route index element={<Navigate to="/app/dashboard" replace />} />
            <Route path="dashboard" element={<DashboardPage />} />
            <Route path="projects" element={<ProjectsPage />} />
            <Route path="projects/:projectId" element={<BoardPage />} />
            <Route path="calendar" element={<CalendarPage />} />
            <Route path="team" element={<TeamPage />} />
            <Route path="analytics" element={<AnalyticsPage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="activity" element={<ActivityPage />} />
            <Route path="billing" element={<BillingPage />} />
          </Route>
        </Route>
        <Route path="*" element={<NotFound />} />
      </Routes>
    </ConfirmProvider>
  );
}
