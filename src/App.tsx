import React, { useState, useEffect } from 'react';
import { authService, AdminUser } from './services/authService';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { BackupTrackerPage } from './pages/BackupTrackerPage';
import { FinanceTrackerPage } from './pages/FinanceTrackerPage';
import { AmcTrackerPage } from './pages/AmcTrackerPage';
import { InvoiceTrackerPage } from './pages/InvoiceTrackerPage';
import { SettingsPage } from './pages/SettingsPage';
import { Navbar, AdminPageRoute } from './components/Navbar';
import { Loader2 } from 'lucide-react';

function resolveRouteFromLocation(): AdminPageRoute {
  const hash = window.location.hash.replace(/^#\/?/, '').toLowerCase();
  const path = window.location.pathname.replace(/^\/+/, '').toLowerCase();
  const token = hash || path;
  if (token === 'backups') return 'backups';
  if (token === 'amc') return 'amc';
  if (token === 'finance') return 'finance';
  if (token === 'invoices') return 'invoices';
  if (token === 'settings') return 'settings';
  return 'licenses';
}

export const App: React.FC = () => {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [currentPage, setCurrentPage] = useState<AdminPageRoute>(resolveRouteFromLocation);
  const [invoiceClinicKey, setInvoiceClinicKey] = useState<string>('');

  useEffect(() => {
    // Check saved theme
    const savedTheme = (localStorage.getItem('dental_admin_theme') as 'dark' | 'light') || 'dark';
    setTheme(savedTheme);
    document.documentElement.setAttribute('data-theme', savedTheme);

    // Sync with browser hash/popstate changes
    const handleRouteChange = () => {
      setCurrentPage(resolveRouteFromLocation());
    };
    window.addEventListener('hashchange', handleRouteChange);
    window.addEventListener('popstate', handleRouteChange);

    // Check auth with Firebase
    const unsubscribe = authService.checkAuth((adminUser) => {
      setUser(adminUser);
      setLoading(false);
    });

    // Clear sensitive localStorage caches on tab/window close (preserving theme preference)
    const handleTabClose = () => {
      authService.clearSensitiveCaches();
    };
    window.addEventListener('pagehide', handleTabClose);

    return () => {
      unsubscribe();
      window.removeEventListener('hashchange', handleRouteChange);
      window.removeEventListener('popstate', handleRouteChange);
      window.removeEventListener('pagehide', handleTabClose);
    };
  }, []);

  useEffect(() => {
    if (!user) return;
    let lastTouch = 0;
    const onActivity = () => {
      const now = Date.now();
      if (now - lastTouch > 15000) {
        lastTouch = now;
        authService.resetInactivityTimer();
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        authService.checkIdleTimeout().then((timedOut) => {
          if (timedOut) setUser(null);
        });
      }
    };
    window.addEventListener('mousemove', onActivity, { passive: true });
    window.addEventListener('keydown', onActivity, { passive: true });
    window.addEventListener('mousedown', onActivity, { passive: true });
    window.addEventListener('touchstart', onActivity, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('mousemove', onActivity);
      window.removeEventListener('keydown', onActivity);
      window.removeEventListener('mousedown', onActivity);
      window.removeEventListener('touchstart', onActivity);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [user]);

  const handleNavigate = (page: AdminPageRoute) => {
    setCurrentPage(page);
    window.location.hash = `#/${page}`;
  };

  const handleToggleTheme = () => {
    const nextTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    localStorage.setItem('dental_admin_theme', nextTheme);
    document.documentElement.setAttribute('data-theme', nextTheme);
  };

  const handleLogout = async () => {
    await authService.logout();
    setUser(null);
  };

  if (loading) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', backgroundColor: 'var(--color-background)' }}>
        <Loader2 size={36} color="var(--color-primary)" style={{ animation: 'spin 1s linear infinite' }} />
        <style>{`@keyframes spin { 100% { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  if (!user || !user.isAuthorizedAdmin) {
    return <LoginPage onLoginSuccess={(adminUser) => setUser(adminUser)} />;
  }

  return (
    <div style={{ minHeight: '100vh', backgroundColor: 'var(--color-background)' }}>
      <Navbar
        adminEmail={user.email}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onLogout={handleLogout}
        currentPage={currentPage}
        onNavigate={handleNavigate}
      />
      <main>
        {currentPage === 'licenses' ? (
          <DashboardPage
            onCreateInvoice={(clinic) => {
              setInvoiceClinicKey(clinic.licenseKey);
              handleNavigate('invoices');
            }}
          />
        ) : currentPage === 'backups' ? (
          <BackupTrackerPage onBackToLicenses={() => handleNavigate('licenses')} />
        ) : currentPage === 'amc' ? (
          <AmcTrackerPage onBackToLicenses={() => handleNavigate('licenses')} />
        ) : currentPage === 'finance' ? (
          <FinanceTrackerPage onBackToLicenses={() => handleNavigate('licenses')} />
        ) : currentPage === 'invoices' ? (
          <InvoiceTrackerPage initialLicenseKey={invoiceClinicKey} />
        ) : (
          <SettingsPage />
        )}
      </main>
    </div>
  );
};

export default App;
