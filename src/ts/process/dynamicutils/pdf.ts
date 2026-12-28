import * as pdfjs from 'pdfjs-dist'
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker?worker&url'

pdfjs.GlobalWorkerOptions.workerSrc = pdfjsWorker

export async function convertPdfToImages(pdfBuffer: ArrayBuffer, options?: {
    scale?: number
    format?: 'png' | 'jpeg'
    quality?: number
}): Promise<string[]> {
    const { scale = 1.5, format = 'png', quality = 0.8 } = options || {}
    
    const loadingTask = pdfjs.getDocument({
        data: pdfBuffer,
        cMapUrl: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.0.379/cmaps/',
        cMapPacked: true
    })
    try {
        const pdf = await loadingTask.promise
        const images: string[] = []
        
        for (let i = 1; i <= pdf.numPages; i++) {
            const page = await pdf.getPage(i)
            const viewport = page.getViewport({ scale })
            
            const canvas = document.createElement('canvas')
            const context = canvas.getContext('2d')!
            
            canvas.height = viewport.height
            canvas.width = viewport.width
            
            const renderContext = {
                canvasContext: context,
                viewport: viewport
            }
            
            await page.render(renderContext).promise
            
            const imageData = canvas.toDataURL(`image/${format}`, quality)
            images.push(imageData)
            // Frees the page's decoded pictures and fonts before the next page.
            page.cleanup()
        }
        
        return images
    } finally {
        // Each document has its own worker, which stays alive with the whole
        // file in memory until it is destroyed.
        await loadingTask.destroy()
    }
}

export async function extractPdfText(pdfBuffer: ArrayBuffer): Promise<string[]> {
    const loadingTask = pdfjs.getDocument({
        data: pdfBuffer,
        cMapUrl: 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.0.379/cmaps/',
        cMapPacked: true
    })
    try {
        const pdf = await loadingTask.promise
        const texts: string[] = []
        
        for (let i = 1; i <= pdf.numPages; i++) {
            const page = await pdf.getPage(i)
            const content = await page.getTextContent()
            const items = content.items as { str: string }[]
            
            for (const item of items) {
                texts.push(item.str)
            }
        }
        
        return texts
    } finally {
        // See convertPdfToImages: ends the document's worker.
        await loadingTask.destroy()
    }
}