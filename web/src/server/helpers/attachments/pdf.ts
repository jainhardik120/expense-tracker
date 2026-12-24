import type { OcrLine } from '@/lib/attachments/read';
import { extractPdfLines } from '@/server/statement-import/pdf/extract';

const PAGE_SPAN = 10_000;
const LINE_HEIGHT = 8;
const MAX_TEXT_LENGTH = 20_000;

export const readPdfLines = async (data: Uint8Array): Promise<OcrLine[]> => {
  const lines = await extractPdfLines(data).catch(() => []);
  return lines.flatMap((line) => {
    const top = line.page * PAGE_SPAN - line.y;
    return line.cells.map((cell) => ({
      text: cell.text,
      box: { left: cell.x, top, right: cell.x + cell.text.length, bottom: top + LINE_HEIGHT },
    }));
  });
};

export const pdfText = (lines: OcrLine[]) =>
  lines
    .map((line) => line.text)
    .join('\n')
    .slice(0, MAX_TEXT_LENGTH);
