// Phone and tablet: the quote PDF is made on the device, so it works without a connection.
// "Vis" opens the system's own preview (which can also print and save); "Del" opens the
// share sheet. Kept out of the web bundle by the .ts/.web.ts split.
import * as FileSystem from 'expo-file-system/legacy';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { buildQuotePdf, quotePdfFilename, type JsPdfConstructor, type QuotePdfInput } from './quotePdf';

async function writePdf(input: QuotePdfInput): Promise<string> {
  // Loaded on first use, not at app start. A plain require, because Hermes cannot parse
  // the async chunk that import() makes (see db/react/open.ts).
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { jsPDF } = require('jspdf') as { jsPDF: JsPdfConstructor };
  const dataUri = buildQuotePdf(jsPDF, input).output('datauristring');
  const uri = `${FileSystem.cacheDirectory}${quotePdfFilename(input)}`;
  await FileSystem.writeAsStringAsync(uri, dataUri.slice(dataUri.indexOf('base64,') + 7), {
    encoding: FileSystem.EncodingType.Base64,
  });
  return uri;
}

export async function showQuotePdf(input: QuotePdfInput): Promise<void> {
  const uri = await writePdf(input);
  try {
    await Print.printAsync({ uri });
  } catch (err) {
    // iOS reports closing the preview without printing as an error; it is not one.
    if (!/did not complete/i.test(String(err))) throw err;
  }
}

export async function shareQuotePdf(input: QuotePdfInput): Promise<void> {
  await Sharing.shareAsync(await writePdf(input), { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: quotePdfFilename(input) });
}
