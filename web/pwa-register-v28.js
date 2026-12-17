/* Public offline resources only. Notification permission requires an explicit user action. */
if (window.isSecureContext && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js', {scope:'/', updateViaCache:'none'})
        .catch(() => console.warn('Offline support is unavailable in this browser.'));
}
