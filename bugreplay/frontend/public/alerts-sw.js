// Notification branding lives here. No page caching or request interception.
const brand = 'BugReplay';
self.addEventListener('push', event => {
  const data = event.data?.json() || {};
  const id = /^[a-zA-Z0-9_-]{1,100}$/.test(data.id || '') ? data.id : '';
  const severity = ['high','medium','low'].includes(data.severity) ? data.severity : '';
  event.waitUntil(self.registration.showNotification(brand, {
    body: data.test ? 'Your browser alerts are working.' :
      (severity ? 'New ' + severity + ' priority report.' : 'New report.') + ' Tap to view the diagnosis.',
    tag: id || 'alert-test', data: {id},
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const id = event.notification.data?.id;
  const url = new URL('/', self.location.origin);
  if(id) url.hash = 'report=' + encodeURIComponent(id);
  event.waitUntil(self.clients.openWindow(url.href));
});
