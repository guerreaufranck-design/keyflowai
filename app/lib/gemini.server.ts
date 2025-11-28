import { GoogleGenerativeAI, HarmCategory, HarmBlockThreshold } from "@google/generative-ai";

export interface ProductInput {
  title: string;
  description?: string;
  vendor?: string;
  productType?: string;
  tags?: string[];
  variants?: Array<{ title: string; price: string; sku?: string }>;
  images?: Array<{ url: string; altText?: string }>;
}

export interface BrandVoice {
  tone?: string;
  targetAudience?: string;
  customInstructions?: string;
}

export interface GeneratedDescriptions {
  short: string;
  medium: string;
  long: string;
  metaTitle: string;
  metaDescription: string;
  keywords: string[];
}

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || "");

const safetySettings = [
  { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE },
  { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE },
  { category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE },
  { category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold: HarmBlockThreshold.BLOCK_MEDIUM_AND_ABOVE },
];

const generationConfig = {
  temperature: parseFloat(process.env.GEMINI_TEMPERATURE || "0.7"),
  topP: 0.95,
  topK: 40,
  maxOutputTokens: parseInt(process.env.GEMINI_MAX_TOKENS || "2048"),
  responseMimeType: "application/json",
};

export async function generateProductDescriptions(
  product: ProductInput,
  brandVoice?: BrandVoice,
  targetKeywords?: string[]
): Promise<GeneratedDescriptions> {
  const model = genAI.getGenerativeModel({
    model: process.env.GEMINI_MODEL || "gemini-2.5-flash-preview-05-20",
    safetySettings,
    generationConfig,
  });

  const prompt = buildPrompt(product, brandVoice, targetKeywords);

  try {
    const result = await model.generateContent(prompt);
    const response = result.response;
    const text = response.text();
    const parsed = JSON.parse(text);
    
    return {
      short: parsed.short || "",
      medium: parsed.medium || "",
      long: parsed.long || "",
      metaTitle: parsed.metaTitle || product.title.slice(0, 60),
      metaDescription: parsed.metaDescription || "",
      keywords: parsed.keywords || [],
    };
  } catch (error) {
    console.error("Gemini generation error:", error);
    throw new Error("Failed to generate product descriptions");
  }
}

function buildPrompt(
  product: ProductInput,
  brandVoice?: BrandVoice,
  targetKeywords?: string[]
): string {
  const productInfo = `
PRODUCT INFORMATION:
- Title: ${product.title}
- Current Description: ${product.description || "None"}
- Vendor/Brand: ${product.vendor || "Not specified"}
- Product Type: ${product.productType || "Not specified"}
- Tags: ${product.tags?.join(", ") || "None"}
${product.variants?.length ? `- Variants: ${product.variants.map(v => `${v.title} ($${v.price})`).join(", ")}` : ""}
`;

  const brandInfo = brandVoice ? `
BRAND VOICE GUIDELINES:
- Tone: ${brandVoice.tone || "professional"}
- Target Audience: ${brandVoice.targetAudience || "general consumers"}
${brandVoice.customInstructions ? `- Additional Instructions: ${brandVoice.customInstructions}` : ""}
` : "";

  const keywordsInfo = targetKeywords?.length 
    ? `\nTARGET KEYWORDS (incorporate naturally): ${targetKeywords.join(", ")}`
    : "";

  return `You are an expert e-commerce copywriter specializing in SEO-optimized product descriptions.

${productInfo}
${brandInfo}
${keywordsInfo}

Generate compelling product descriptions in THREE lengths, plus SEO metadata.

REQUIREMENTS:
1. SHORT (40-60 words): Punchy, benefit-focused
2. MEDIUM (80-120 words): Balanced features and benefits
3. LONG (180-250 words): Comprehensive, storytelling approach
4. META TITLE: Under 60 characters
5. META DESCRIPTION: 150-160 characters
6. KEYWORDS: Extract 5-8 relevant SEO keywords

GUIDELINES:
- Write in second person ("you", "your")
- Lead with benefits, support with features
- Use sensory and emotional language
- Natural keyword placement

Respond ONLY with valid JSON:
{
  "short": "...",
  "medium": "...",
  "long": "...",
  "metaTitle": "...",
  "metaDescription": "...",
  "keywords": ["keyword1", "keyword2", ...]
}`;
}

export async function generateBulkDescriptions(
  products: ProductInput[],
  brandVoice?: BrandVoice,
  targetKeywords?: string[],
  onProgress?: (completed: number, total: number) => void
): Promise<Map<string, GeneratedDescriptions>> {
  const results = new Map<string, GeneratedDescriptions>();
  const BATCH_SIZE = 5;
  const DELAY_MS = 1000;

  for (let i = 0; i < products.length; i += BATCH_SIZE) {
    const batch = products.slice(i, i + BATCH_SIZE);
    
    const batchResults = await Promise.allSettled(
      batch.map(product => generateProductDescriptions(product, brandVoice, targetKeywords))
    );

    batchResults.forEach((result, index) => {
      const product = batch[index];
      if (result.status === "fulfilled") {
        results.set(product.title, result.value);
      }
    });

    if (onProgress) {
      onProgress(Math.min(i + BATCH_SIZE, products.length), products.length);
    }

    if (i + BATCH_SIZE < products.length) {
      await new Promise(resolve => setTimeout(resolve, DELAY_MS));
    }
  }

  return results;
}
