import { randomUUID } from 'node:crypto'
import { rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { app, BrowserWindow } from 'electron'
import { printDocument, type PrintLayout } from '@vvpost/core/docs/theme'

// O documento de impressão mora no core (a Página paginada e o teste de paridade usam o mesmo).
export { printDocument }

/** HTML maior que isto não é documento, é acidente (ou abuso do IPC). */
export const MAX_PDF_HTML_BYTES = 24 * 1024 * 1024

/**
 * Imprime o HTML em PDF numa janela oculta, sem JavaScript e sem navegação, e devolve
 * os bytes. A página vai por um arquivo temporário (um data: URL grande falha).
 */
export async function htmlToPdf(html: string, layout: PrintLayout): Promise<Buffer> {
  const file = join(app.getPath('temp'), `vvpost-docs-${randomUUID()}.html`)
  await writeFile(file, html, 'utf8')
  const win = new BrowserWindow({
    show: false,
    width: 1024,
    height: 1400,
    webPreferences: { javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false }
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  try {
    await win.loadFile(file)
    return await win.webContents.printToPDF({
      pageSize: layout.pdf.pageSize,
      landscape: layout.pdf.landscape,
      printBackground: true,
      margins: layout.pdf.margins,
      displayHeaderFooter: layout.pdf.headerFooter !== false,
      preferCSSPageSize: layout.pdf.preferCSSPageSize === true,
      headerTemplate: layout.headerTemplate,
      footerTemplate: layout.footerTemplate,
      generateDocumentOutline: true,
      generateTaggedPDF: true
    })
  } finally {
    win.destroy()
    await rm(file, { force: true })
  }
}
