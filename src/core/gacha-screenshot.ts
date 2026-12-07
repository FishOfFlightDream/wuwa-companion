import * as Tesseract from 'tesseract.js'

export interface GachaScreenshotPool {
  name: string
  total: number | null
  average: number | null
  extra: number | null
  averageLabel: string
  extraLabel: string
}

export interface GachaScreenshotSummary {
  pools: GachaScreenshotPool[]
  rawText: string
  confidence: number
  imageSize: { width: number; height: number }
  createdAt: string
}

type OcrWord = { text: string; bbox: Tesseract.Bbox }
type OcrLine = { words: OcrWord[]; bbox: Tesseract.Bbox }

const POOL_META = [
  { name: '角色活动唤取', averageLabel: '每 UP 角色', extraLabel: '不歪概率' },
  { name: '武器活动唤取', averageLabel: '每 UP 武器', extraLabel: '五星数' },
  { name: '角色常驻唤取', averageLabel: '每金花费', extraLabel: '五星数' },
  { name: '武器常驻唤取', averageLabel: '每金花费', extraLabel: '五星数' },
]

function normalize(text: string) {
  return text.replace(/\s+/g, '')
}

function lineText(line: OcrLine) {
  return line.words.map((word) => word.text).join('')
}

function centerY(line: OcrLine) {
  return (line.bbox.y0 + line.bbox.y1) / 2
}

function collectLines(page: Tesseract.Page): OcrLine[] {
  const lines: OcrLine[] = []
  for (const block of page.blocks || []) {
    for (const paragraph of block.paragraphs || []) {
      for (const line of paragraph.lines || []) {
        if (line.words?.length) lines.push({ words: line.words, bbox: line.bbox })
      }
    }
  }
  return lines
}

function numericValue(words: OcrWord[], minRatio: number, maxRatio: number, width: number) {
  for (const word of words) {
    const center = (word.bbox.x0 + word.bbox.x1) / 2 / width
    if (center < minRatio || center > maxRatio) continue
    const cleaned = word.text.replace(/[^\d.%]/g, '')
    if (!cleaned || cleaned === '.') continue
    const value = Number.parseFloat(cleaned)
    if (Number.isFinite(value)) return value
  }
  return null
}

async function prepareCanvas(file: File) {
  const bitmap = await createImageBitmap(file)
  const scale = Math.max(2, 1100 / bitmap.width)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  const context = canvas.getContext('2d')
  if (!context) throw new Error('浏览器不支持 Canvas 2D')
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  context.filter = 'contrast(1.25) saturate(0.9)'
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return canvas
}

export async function parseGachaScreenshot(file: File): Promise<GachaScreenshotSummary> {
  const canvas = await prepareCanvas(file)
  const worker = await Tesseract.createWorker('chi_sim+eng')
  try {
    const result = await worker.recognize(canvas, {}, { blocks: true, text: true })
    const page = result.data
    const lines = collectLines(page)
    const anchors = lines
      .filter((line) => normalize(lineText(line)).includes('总抽卡'))
      .sort((a, b) => centerY(a) - centerY(b))

    if (anchors.length < 4) {
      throw new Error(`只识别到 ${anchors.length} 个卡池汇总，请使用更清晰的完整截图后再试`)
    }

    const pools = anchors.slice(0, 4).map((anchor, index) => {
      const anchorCenter = centerY(anchor)
      const maxDistance = Math.max(70, canvas.height * 0.12)
      const numberLine = lines
        .filter((line) => {
          const distance = anchorCenter - centerY(line)
          return distance > 4 && distance < maxDistance
        })
        .sort((a, b) => Math.abs(anchorCenter - centerY(a)) - Math.abs(anchorCenter - centerY(b)))[0]

      const words = numberLine?.words || []
      return {
        ...POOL_META[index],
        total: numericValue(words, 0.28, 0.48, canvas.width),
        average: numericValue(words, 0.5, 0.72, canvas.width),
        extra: numericValue(words, 0.73, 0.96, canvas.width),
      }
    })

    return {
      pools,
      rawText: page.text || '',
      confidence: page.confidence || 0,
      imageSize: { width: canvas.width, height: canvas.height },
      createdAt: new Date().toISOString(),
    }
  } finally {
    await worker.terminate()
  }
}
