// Getting files off the page: the share sheet where the browser has one for files, plain downloads otherwise.

// Instagram, X, TikTok and Line open links in their own browsers, which can't save files.
export const inAppBrowser = ua => /\b(Instagram|FBAN|FBAV|Twitter|TikTok|musical_ly|BytedanceWebview|Line\/)/i.test(ua);

export async function saveFiles(files) {
  if (navigator.canShare?.({ files })) {
    try {
      await navigator.share({ files });
      return 'shared';
    } catch (e) {
      if (e.name === 'AbortError') return 'cancelled';
      // anything else (often an expired tap after a long export) falls through to a download
    }
  }
  for (const file of files) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    await new Promise(r => setTimeout(r, 300));   // browsers drop downloads fired in the same instant
  }
  return 'downloaded';
}
