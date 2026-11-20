// One-click install: registers the service worker, and shows every [data-install-app] button when the browser can install the app.
// Chrome, Edge and Android show the real install prompt on click. iPhone and iPad have no prompt, so the button explains Add to Home Screen.

export type InstallState = 'installed' | 'prompt' | 'ios' | 'none';

/** What the install button should do right now. */
export function installState(o: { standalone: boolean; hasPrompt: boolean; ios: boolean }): InstallState {
    if (o.standalone) return 'installed';
    if (o.hasPrompt) return 'prompt';
    if (o.ios) return 'ios';
    return 'none';
}

export const IOS_HINT = 'To install: tap the Share button in Safari, then "Add to Home Screen".';

export function initInstall(notify: (message: string) => void) {
    const nav = navigator as any;
    const standalone = () => window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true;
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && nav.maxTouchPoints > 1);
    let deferred: any = null;

    const sync = () => {
        const state = installState({ standalone: standalone(), hasPrompt: !!deferred, ios });
        document.querySelectorAll<HTMLElement>('[data-install-app]').forEach((b) => { b.hidden = state === 'installed' || state === 'none'; });
    };

    if ('serviceWorker' in navigator && location.protocol === 'https:') {
        window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => { /* installing still works in most browsers without it */ }); });
    }
    window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; sync(); });
    window.addEventListener('appinstalled', () => { deferred = null; sync(); notify('PRVAIL is installed. Open it from your home screen or app list.'); });

    document.addEventListener('click', async (e) => {
        const btn = (e.target as HTMLElement).closest?.('[data-install-app]');
        if (!btn) return;
        if (deferred) {
            const p = deferred; deferred = null;
            p.prompt();
            try { await p.userChoice; } catch { /* closed */ }
            sync();
        } else if (ios) notify(IOS_HINT);
    });
    // The user menu is drawn after sign-in, so buttons can appear later: keep them in step.
    new MutationObserver(sync).observe(document.body, { childList: true, subtree: true });
    sync();
}
