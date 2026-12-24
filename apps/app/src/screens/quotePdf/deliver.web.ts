// Web: the same PDF, opened in a new tab or shared. A browser that cannot share files
// downloads it instead. Kept out of the native bundle by the .ts/.web.ts split.
import { buildQuotePdf, quotePdfFilename, type JsPdfConstructor, type QuotePdfInput } from './quotePdf';

async function makePdf(input: QuotePdfInput): Promise<File> {
  // Loaded on first use, so the generator is not part of the app's startup bundle.
  const { jsPDF } = await import('jspdf');
  const blob = buildQuotePdf(jsPDF as unknown as JsPdfConstructor, input).output('blob');
  return new File([blob], quotePdfFilename(input), { type: 'application/pdf' });
}

/** An address for the file. Released after a minute, when the tab or download has read it. */
function urlFor(file: File): string {
  const url = URL.createObjectURL(file);
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return url;
}

function download(file: File): void {
  const a = document.createElement('a');
  a.href = urlFor(file);
  a.download = file.name;
  a.click();
}

export async function showQuotePdf(input: QuotePdfInput): Promise<void> {
  const file = await makePdf(input);
  // A popup blocker returns null; the document must still reach the user.
  if (!window.open(urlFor(file), '_blank')) download(file);
}

export async function shareQuotePdf(input: QuotePdfInput): Promise<void> {
  const file = await makePdf(input);
  if (!navigator.canShare?.({ files: [file] })) return download(file);
  try {
    await navigator.share({ files: [file], title: file.name });
  } catch (err) {
    // AbortError: the user closed the sheet. Anything else, such as a browser that finds the
    // click too old because the generator had to load first: the file is still ready to save.
    if ((err as Error).name !== 'AbortError') download(file);
  }
}
