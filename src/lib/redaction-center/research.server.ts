// Public scholarly metadata, not a claim to have read full texts or searched Google.
export interface ResearchSource { title: string; authors: string; year: string; url: string; publisher: string }
export async function researchSources(query: string, signal: AbortSignal): Promise<ResearchSource[]> {
  const url = new URL('https://api.crossref.org/works');
  url.searchParams.set('query.bibliographic', query.slice(0, 500));
  url.searchParams.set('rows', '8');
  url.searchParams.set('select', 'DOI,title,author,published,publisher');
  const response = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error('La recherche bibliographique est indisponible. Votre travail est conservé.');
  const data = await response.json() as { message?: { items?: { DOI?: string; title?: string[]; author?: { given?: string; family?: string }[]; published?: { 'date-parts'?: number[][] }; publisher?: string }[] } };
  return (data.message?.items ?? []).filter(item => item.DOI && item.title?.[0]).map(item => ({
    title: item.title?.[0] ?? '', authors: (item.author ?? []).map(a => [a.given, a.family].filter(Boolean).join(' ')).join(', '),
    year: String(item.published?.['date-parts']?.[0]?.[0] ?? ''), url: `https://doi.org/${encodeURI(item.DOI ?? '')}`, publisher: item.publisher ?? '',
  }));
}
