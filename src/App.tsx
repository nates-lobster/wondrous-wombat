import React, { useEffect, useState } from 'react';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import { PortalProvider } from './components/ui/Portal';
import { ToastProvider, useToast } from './components/ui/ToastProvider';
import { OsmosisProvider, useOsmosis } from './context/OsmosisContext';
import { api } from './core/storage';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { MobileDock } from './components/MobileDock';
import { DashboardView } from './components/DashboardView';
import { StudyView } from './components/StudyView';
import { FrqSynthesisView } from './components/FrqSynthesisView';
import { FlashcardsView } from './components/FlashcardsView';
import { LibraryView } from './components/LibraryView';
import { StatisticsView } from './components/StatisticsView';
import { SettingsView } from './components/SettingsView';
import { AdminInboxView } from './components/AdminInboxView';
import { RunSetupModal } from './components/RunSetupModal';
import { AuthModal } from './components/AuthModal';
import { MergeWizardModal } from './components/MergeWizardModal';
import { ShareBankModal } from './components/ShareBankModal';
import { SharePreviewView } from './components/SharePreviewView';
import { CitationViewerModal } from './components/CitationViewerModal';
import { PdfUploadQuoteModal } from './components/PdfUploadQuoteModal';
import { CreditsModal } from './components/CreditsModal';
import { Modal } from './components/ui/Modal';
import { CalendarWidget } from './components/ui/CalendarWidget';
import { BetaFeedbackWidget } from './components/BetaFeedbackWidget';
import { WelcomeTour } from './components/WelcomeTour';
import { OfflineSyncIndicator } from './components/OfflineSyncIndicator';
import { ConfirmDialog } from './components/ui/ConfirmDialog';
import { PWAInstallPromptModal } from './components/PWAInstallPromptModal';
import { ConfettiBurst } from './components/ui/ConfettiBurst';
import { RewardCelebrationModal } from './components/ui/RewardCelebrationModal';
import { CommunityLibraryView } from './components/CommunityLibraryView';
import { initPWA } from './core/pwa';

function OsmosisShell() {
  const {
    ready,
    view,
    shareToken,
    calendarModalOpen,
    closeCalendarModal,
    activeWorkspace,
    refreshAccount,
    openAuthModal,
    pendingLeaveView,
    confirmLeaveSession,
    cancelLeaveSession,
  } = useOsmosis();
  const { pushToast } = useToast();

  // Hash-route auth confirmation flows (#/reset-password/:token & #/verify-email/:token)
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [resetBusy, setResetBusy] = useState(false);

  useEffect(() => {
    initPWA({
      onOfflineReady: () => {
        pushToast('Osmosis is cached and ready to work offline.', 'success', 4000);
      },
      onNeedRefresh: () => {
        pushToast('A new version of Osmosis is available. Reload to update.', 'info', 6000);
      },
    });
  }, [pushToast]);

  useEffect(() => {
    const checkHash = () => {
      const hash = window.location.hash || '';
      const resetMatch = hash.match(/^#\/reset-password\/([A-Za-z0-9_-]{8,256})$/);
      if (resetMatch) {
        setResetToken(resetMatch[1]);
        return;
      }
      const verifyMatch = hash.match(/^#\/verify-email\/([A-Za-z0-9_-]{8,256})$/);
      if (verifyMatch) {
        const token = verifyMatch[1];
        window.location.hash = '';
        api
          .confirmVerification(token)
          .then(async (res) => {
            await refreshAccount();
            if (res?.eduBonusGranted) {
              pushToast('Academic email verified! +50 free trial credits added.', 'success');
            } else {
              pushToast('Email verified.', 'success');
            }
          })
          .catch((err) => {
            pushToast((err as Error).message || 'Verification link is invalid or expired.', 'error');
          });
      }
    };
    checkHash();
    window.addEventListener('hashchange', checkHash);
    return () => window.removeEventListener('hashchange', checkHash);
  }, [pushToast, refreshAccount]);

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetToken || newPassword.length < 8) return;
    setResetBusy(true);
    try {
      await api.confirmReset(resetToken, newPassword);
      setResetToken(null);
      setNewPassword('');
      window.location.hash = '';
      pushToast('Password updated. You can sign in now.', 'success');
      openAuthModal('login');
    } catch (err) {
      pushToast((err as Error).message || 'Reset link invalid or expired.', 'error');
    } finally {
      setResetBusy(false);
    }
  };

  if (!ready) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-canvas)] text-sm text-[var(--text-muted)]">
        Loading Osmosis...
      </div>
    );
  }

  if (shareToken) {
    return (
      <>
        <SharePreviewView token={shareToken} />
        <CitationViewerModal />
        <BetaFeedbackWidget />
        <OfflineSyncIndicator />
      </>
    );
  }

  return (
    <div className="flex min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <Sidebar mobileOpen={false} onCloseMobile={() => {}} />

      <div className="flex min-w-0 flex-1 flex-col">
        <TopBar />
        <main className="flex-1 pt-[env(safe-area-inset-top)] pb-28 xl:pt-0 xl:pb-0">
          {view === 'dashboard' && <DashboardView />}
          {view === 'study' && <StudyView />}
          {view === 'frq' && <FrqSynthesisView />}
          {view === 'flashcards' && <FlashcardsView />}
          {view === 'library' && <LibraryView />}
          {view === 'marketplace' && <CommunityLibraryView />}
          {view === 'statistics' && <StatisticsView />}
          {view === 'settings' && <SettingsView />}
          {view === 'admin' && <AdminInboxView />}
        </main>
      </div>

      {/* Unified portaled global overlays */}
      <RunSetupModal />
      <AuthModal />
      <MergeWizardModal />
      <ShareBankModal />
      <CitationViewerModal />
      <PdfUploadQuoteModal />
      <CreditsModal />
      <Modal
        open={calendarModalOpen}
        onClose={closeCalendarModal}
        title="Study calendar"
        description="Review past sessions and look ahead toward your exam date."
        size="md"
      >
        <CalendarWidget
          sessions={activeWorkspace.sessions}
          examDate={activeWorkspace.settings.targetExamDate || activeWorkspace.settings.examDate || null}
        />
      </Modal>
      <Modal
        open={Boolean(resetToken)}
        onClose={() => {
          setResetToken(null);
          setNewPassword('');
          window.location.hash = '';
        }}
        title="Set a new password"
        description="Choose a password of at least 8 characters for your Osmosis account."
        size="sm"
      >
        <form onSubmit={(e) => void handleConfirmReset(e)} className="space-y-4">
          <label className="block text-xs font-medium text-[var(--text-secondary)]">
            New password
            <input
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              data-autofocus
              className="glass-input mt-1.5 w-full px-3 py-2 text-sm"
            />
          </label>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setResetToken(null);
                setNewPassword('');
                window.location.hash = '';
              }}
              className="glass-button px-3.5 py-2 text-sm"
            >
              Cancel
            </button>
            <button type="submit" disabled={resetBusy} className="btn-primary px-4 py-2 text-sm disabled:opacity-50">
              {resetBusy ? 'Updating...' : 'Update password'}
            </button>
          </div>
        </form>
      </Modal>
      <BetaFeedbackWidget />
      <WelcomeTour />
      <OfflineSyncIndicator />
      <PWAInstallPromptModal />
      <ConfettiBurst />
      <RewardCelebrationModal />
      <ConfirmDialog
        open={Boolean(pendingLeaveView)}
        title="Leave study session?"
        message="Are you sure you want to leave? Your in-progress session will be discarded."
        confirmLabel="Leave & discard"
        cancelLabel="Stay"
        destructive
        onConfirm={confirmLeaveSession}
        onCancel={cancelLeaveSession}
      />
      <MobileDock />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <PortalProvider>
        <ToastProvider>
          <OsmosisProvider>
            <OsmosisShell />
          </OsmosisProvider>
        </ToastProvider>
      </PortalProvider>
    </ErrorBoundary>
  );
}

