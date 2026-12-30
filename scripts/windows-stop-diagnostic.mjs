// taskkill exit status does not distinguish access denied from a missing PID.
// The harness accepts only an exact localized Reason line as a fallback.
const encodings = {
  437: 'windows-1252', 850: 'windows-1252', 936: 'gbk', 950: 'big5',
  1200: 'utf-16le', 1201: 'utf-16be', 1252: 'windows-1252', 65001: 'utf-8',
};
const denied = /(?:^|\r?\n)[ \t]*(?:Reason[ \t]*:[ \t]*Access is denied\.?|(?:原因|理由)[ \t]*[:：][ \t]*(?:拒绝访问|拒絕存取)[。.]?)[ \t]*(?:\r?\n|$)/i;

export function taskkillAccessDenied(bytes, systemCodePages = []) {
  const candidates = new Set(['utf-8', ...systemCodePages.map((page) => encodings[page]).filter(Boolean)]);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) candidates.add('utf-16le');
  if (bytes[0] === 0xfe && bytes[1] === 0xff) candidates.add('utf-16be');
  for (const encoding of candidates) {
    try { if (denied.test(new TextDecoder(encoding, { fatal: true }).decode(bytes))) return true; }
    catch { /* An unknown or malformed encoding provides no denial evidence. */ }
  }
  return false;
}
