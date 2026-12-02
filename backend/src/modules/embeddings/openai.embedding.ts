import OpenAI from 'openai';
import { EmbeddingProvider } from './embedding.interface';

export class OpenAIEmbeddingProvider implements EmbeddingProvider {
  private client: OpenAI;
  private model: string;
  private dimensions?: number;

  /**
   * @param baseURL     OpenAI-compatible host (e.g. Gemini); empty = api.openai.com
   * @param dimensions  requested vector size; must match the Pinecone index
   */
  constructor(apiKey: string, model: string = 'text-embedding-3-small', baseURL?: string, dimensions?: number) {
    this.client = new OpenAI({ apiKey, ...(baseURL ? { baseURL } : {}) });
    this.model = model;
    this.dimensions = dimensions;
  }

  async embedChunks(chunks: string[]): Promise<number[][]> {
    const result = await this.client.embeddings.create({
      model: this.model,
      input: chunks,
      ...(this.dimensions ? { dimensions: this.dimensions } : {}),
      // The SDK otherwise asks for base64 and always decodes it; compatible
      // hosts that ignore that and send floats would yield garbage vectors.
      encoding_format: 'float',
    });

    return result.data.map(d => d.embedding);
  }

  async embedQuery(query: string): Promise<number[]> {
    const result = await this.client.embeddings.create({
      model: this.model,
      input: query,
      ...(this.dimensions ? { dimensions: this.dimensions } : {}),
      // The SDK otherwise asks for base64 and always decodes it; compatible
      // hosts that ignore that and send floats would yield garbage vectors.
      encoding_format: 'float',
    });

    return result.data[0].embedding;
  }

  getDimensions(): number {
    if (this.dimensions) return this.dimensions;
    // text-embedding-3-small: 1536, text-embedding-3-large: 3072, text-embedding-ada-002: 1536
    switch (this.model) {
      case 'text-embedding-3-small':
      case 'text-embedding-ada-002':
        return 1536;
      case 'text-embedding-3-large':
        return 3072;
      default:
        return 1536;
    }
  }

  getModelName(): string {
    return this.model;
  }
}
