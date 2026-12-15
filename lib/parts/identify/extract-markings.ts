import { GoogleGenerativeAI } from '@google/generative-ai'
import { GEMINI_VISION_CONFIGURATION_MESSAGE } from './types'
import type { VisualExtraction } from './types'
import { sanitizeVisualExtraction } from './text'

const INSTRUCTIONS = `You transcribe appliance-part photos for an inventory clerk.
Return only JSON with this shape:
{"markings":[{"text":"","kind":"possible_identifier","uncertain":false,"uncertainty_note":null}],"component_type":null,"component_type_note":null}
Rules:
- Copy only characters you can see. Keep leading zeros, hyphens, and suffixes.
- If a character is unclear, put ? in its place, set uncertain to true, and say which character is unclear. Do not guess a replacement character.
- kind is one of possible_identifier, logo, casting, housing, supplier_code, other.
- A logo, casting number, housing number, or supplier code is not a confirmed part number. Use those kinds instead of possible_identifier.
- component_type is a short name of the object when its shape is recognizable, otherwise null. Do not invent a part number, manufacturer, URL, or compatibility list.
- Do not use an appliance brand unless those exact letters are visible.`

export async function extractPartMarkings(
  imageBase64: string,
  mimeType: string,
): Promise<
  | { ok: true; visual: VisualExtraction }
  | { ok: false; error: string; code: 'unconfigured' | 'failed' }
> {
  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey) {
    return { ok: false, error: GEMINI_VISION_CONFIGURATION_MESSAGE, code: 'unconfigured' }
  }

  try {
    const model = new GoogleGenerativeAI(apiKey).getGenerativeModel({
      model: 'gemini-2.5-flash',
      systemInstruction: INSTRUCTIONS,
      generationConfig: { responseMimeType: 'application/json' },
    })
    const result = await model.generateContent([
      'Transcribe the markings on this part photo. Do not invent hidden characters.',
      { inlineData: { data: imageBase64, mimeType: mimeType || 'image/jpeg' } },
    ])
    const text = result.response.text().replace(/```json|```/g, '').trim()
    const visual = sanitizeVisualExtraction(JSON.parse(text))
    if (!visual) {
      return {
        ok: false,
        error: 'The photo was read, but the transcription was not usable. The photo is still attached.',
        code: 'failed',
      }
    }
    return { ok: true, visual }
  } catch {
    return {
      ok: false,
      error: 'The photo could not be read. The photo is still attached, and you can type the number yourself.',
      code: 'failed',
    }
  }
}
