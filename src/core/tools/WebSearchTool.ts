/**
 * Web search integration for Claudian.
 * Supports Tavily and Serper APIs.
 */

export interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
}

export type WebSearchProvider = 'tavily' | 'serper';

const SEARCH_TIMEOUT_MS = 15_000;

/**
 * Search the web using the configured provider.
 */
export async function searchWeb(
  query: string,
  apiKey: string,
  provider: WebSearchProvider = 'tavily',
): Promise<WebSearchResult[]> {
  switch (provider) {
    case 'tavily':
      return searchTavily(query, apiKey);
    case 'serper':
      return searchSerper(query, apiKey);
    default:
      throw new Error(`Unknown search provider: ${provider}`);
  }
}

async function searchTavily(query: string, apiKey: string): Promise<WebSearchResult[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), SEARCH_TIMEOUT_MS);

  try {
    const response = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: apiKey,
        query,
        search_depth: 'basic',
        max_results: 5,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Tavily API error: ${response.status} ${response.statusText}`);
    }

    const data = await response.json() as {
      results: Array<{ title: string; url: string; content: string }>;
    };

    return (data.results ?? []).map((r) => ({
      title: r.title,
      url: r.url,
      snippet: r.content?.slice(0, 300) ?? '',
    }));
  } finally {
    clearTimeout(timeout);
  }
}

async function searchSerper(query: string, apiKey: string): Promise<WebSearchResult[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), SEARCH_TIMEOUT_MS);

  try {
    const response = await fetch('https://google.serper.dev/search', {
      method: 'POST',
      headers: {
        'X-API-KEY': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ q: query, num: 5 }),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Serper API error: ${response.status} ${response.statusText}`);
    }

    const data = await response.json() as {
      organic: Array<{ title: string; link: string; snippet: string }>;
    };

    return (data.organic ?? []).map((r) => ({
      title: r.title,
      url: r.link,
      snippet: r.snippet?.slice(0, 300) ?? '',
    }));
  } finally {
    clearTimeout(timeout);
  }
}
