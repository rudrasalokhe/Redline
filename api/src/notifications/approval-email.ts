function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
}
export function approvalEmail(assetName: string, number: number, clientName: string, url: string) {
  return {
    subject: `Redline ? Approved: ${assetName.replace(/[\r\n]/g, ' ')} — v${number}`,
    bodyText: `${clientName} approved version ${number} of ${assetName}.\n\nThis version is now locked for feedback.\n\nOpen the asset: ${url}`,
    bodyHtml: `<p>REDLINE</p><h1>Version approved</h1><p><strong>${escapeHtml(clientName)}</strong> approved <strong>v${number}</strong> of ${escapeHtml(assetName)}.</p><p>This version is now locked for feedback.</p><p><a href="${escapeHtml(url)}">Open the asset</a></p>`,
  };
}
