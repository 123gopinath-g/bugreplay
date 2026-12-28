export function siteOrigin(value) {
  const url = new URL(value.trim());
  const local = ['localhost','127.0.0.1','[::1]'].includes(url.hostname);
  if (url.username || url.password || url.hostname.includes('*') ||
      !(url.protocol==='https:' || (local && url.protocol==='http:'))) throw Error('Invalid site');
  return url.origin;
}

export function siteSnippet(api, project) {
  const endpoint = api.href.replace(/\/$/,'')+'/bugs/ingest/'+encodeURIComponent(project.id);
  const quote = value => JSON.stringify(value).replaceAll('<','\\u003c');
  return `<script src="${api.origin}/sdk/bugreplay.js" referrerpolicy="no-referrer"></script>
<script>
  window.BugReplay?.init({
    endpoint: ${quote(endpoint)},
    apiKey: ${quote(project.apiKey)},
    consentGranted: false,
    setupCheck: true
  });
</script>`;
}
