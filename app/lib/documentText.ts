/**
 * The words of a PDF or Word document (WC-363, the Word cloud's Discovery),
 * read where the file is: in the browser, so nothing is uploaded or stored.
 * The readers (Mozilla's pdfjs-dist and mammoth) are loaded only when a
 * document is read, so no other page grows.
 */
import { MAX_FILE_BYTES } from "../../core/files.ts";

export type DocumentKind = "pdf" | "docx";

export function documentKind(name: string): DocumentKind | null {
  return /\.pdf$/i.test(name) ? "pdf" : /\.docx$/i.test(name) ? "docx" : null;
}

/** Why a chosen file cannot be a source, or null. Said after the file's name. */
export function documentProblem(file: { name: string; size: number }): string | null {
  if (!documentKind(file.name)) return "is not a .pdf or .docx file";
  if (file.size > MAX_FILE_BYTES) return `is over the ${Math.round(MAX_FILE_BYTES / (1024 * 1024))} MB limit`;
  return null;
}

async function pdfText(data: ArrayBuffer): Promise<string> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  if (typeof window !== "undefined") {
    pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
  }
  const task = pdfjs.getDocument({ data: new Uint8Array(data), verbosity: 0 });
  try {
    const pdf = await task.promise;
    const pages: string[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const { items } = await (await pdf.getPage(n)).getTextContent();
      pages.push(items.map((item) => ("str" in item ? item.str + (item.hasEOL ? "\n" : "") : "")).join(""));
    }
    return pages.join("\n\n");
  } finally {
    await task.destroy();
  }
}

type DocxElement = { type: string; value?: string; children?: DocxElement[] };

/** As mammoth's own extractRawText, which drops a line break and so glues the words either side of it. */
function elementText(element: DocxElement): string {
  if (element.type === "text") return element.value ?? "";
  if (element.type === "tab") return "\t";
  if (element.type === "break") return "\n";
  return (element.children ?? []).map(elementText).join("") + (element.type === "paragraph" ? "\n\n" : "");
}

async function docxText(data: ArrayBuffer): Promise<string> {
  const { default: mammoth } = await import("mammoth");
  let text = "";
  // mammoth reads `arrayBuffer` in a browser and `buffer` under Node (the tests).
  await mammoth.convertToHtml({ arrayBuffer: data, buffer: data } as unknown as { arrayBuffer: ArrayBuffer }, {
    // The words are taken from the document as read; nothing is left to turn into HTML.
    transformDocument: (document: DocxElement) => {
      text = elementText(document);
      return { ...document, children: [] };
    },
  } as Parameters<typeof mammoth.convertToHtml>[1]);
  return text;
}

/** The document's words, or why it cannot be read (said after its name). Never throws. */
export async function readDocumentText(file: { name: string; size: number; arrayBuffer: () => Promise<ArrayBuffer> }): Promise<{ text: string } | { problem: string }> {
  const problem = documentProblem(file);
  if (problem) return { problem };
  const kind = documentKind(file.name)!;
  try {
    const data = await file.arrayBuffer();
    // A password-protected Word file is not the zip a .docx is, but the old Office container.
    if (kind === "docx" && new Uint8Array(data, 0, Math.min(2, data.byteLength)).join() === "208,207") {
      return { problem: "is password-protected, or an old .doc file, so it could not be read" };
    }
    const text = kind === "pdf" ? await pdfText(data) : await docxText(data);
    if (!text.trim()) return { problem: kind === "pdf" ? "has no text to read: it looks like scanned pictures of pages" : "has no text to read" };
    return { text };
  } catch (err) {
    if (err instanceof Error && err.name === "PasswordException") return { problem: "is password-protected, so it could not be read" };
    console.error("word cloud discovery: could not read a document:", err);
    return { problem: "could not be read; it may be damaged" };
  }
}
