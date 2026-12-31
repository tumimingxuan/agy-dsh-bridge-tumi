// taskkill exit status does not distinguish access denied from a missing PID.
// Accept only a complete, localized permission-denial diagnostic.
const encodings = {
  437: 'windows-1252', 850: 'windows-1252', 936: 'gbk', 950: 'big5',
  1200: 'utf-16le', 1201: 'utf-16be', 1252: 'windows-1252', 65001: 'utf-8',
};
const denied = /^(?:(?:ERROR|Reason)[ \t]*:[ \t]*Access is denied\.?|(?:错误|錯誤|原因|理由)[ \t]*[:：][ \t]*(?:拒绝访问|拒絕存取)[。.]?)$/i;

export function taskkillAccessDenied(bytes, systemCodePages = []) {
  const candidates = new Set(['utf-8', ...systemCodePages.map((page) => encodings[page]).filter(Boolean)]);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) candidates.add('utf-16le');
  if (bytes[0] === 0xfe && bytes[1] === 0xff) candidates.add('utf-16be');
  for (const encoding of candidates) {
    try {
      const lines = new TextDecoder(encoding, { fatal: true }).decode(bytes).split(/\r\n|\n|\r/);
      if (lines.some((line) => denied.test(line.replace(/^[ \t]+|[ \t]+$/g, '')))) return true;
    }
    catch { /* An unknown or malformed encoding provides no denial evidence. */ }
  }
  return false;
}

// This fixture denies PROCESS_TERMINATE on its own process object until
// the stdin pipe closes. It leaves all other process objects untouched.
export const denyFixtureTermination = String.raw`
  $ErrorActionPreference = 'Stop'
  Add-Type -TypeDefinition @'
  using System;
  using System.Runtime.InteropServices;

  public static class BridgeStopFixture {
    [DllImport("kernel32.dll")]
    private static extern IntPtr GetCurrentProcess();

    [DllImport("kernel32.dll")]
    private static extern IntPtr LocalFree(IntPtr memory);

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool ConvertStringSecurityDescriptorToSecurityDescriptor(
        string sddl, uint revision, out IntPtr descriptor, IntPtr size);

    [DllImport("advapi32.dll", SetLastError = true)]
    private static extern bool SetKernelObjectSecurity(IntPtr handle, uint flags, IntPtr descriptor);

    public static bool DenyTerminate() {
      const uint dacl = 4;
      IntPtr descriptor;
      if (!ConvertStringSecurityDescriptorToSecurityDescriptor(
          "D:P(D;;0x0001;;;WD)(A;;GA;;;OW)(A;;GA;;;SY)", 1, out descriptor, IntPtr.Zero)) return false;
      try { return SetKernelObjectSecurity(GetCurrentProcess(), dacl, descriptor); }
      finally { LocalFree(descriptor); }
    }
  }
'@
  if (![BridgeStopFixture]::DenyTerminate()) { exit 2 }
  $locale = (Get-WinSystemLocale).TextInfo
  [Console]::Out.WriteLine("READY $($locale.OEMCodePage) $($locale.ANSICodePage)")
  [void][Console]::In.ReadLine()
`;
