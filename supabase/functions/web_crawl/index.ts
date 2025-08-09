import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

interface WebCrawlRequest {
  url: string
  limit?: number
}

interface CrawledPage {
  url: string
  title: string
  markdown: string
  html?: string
}

serve(async (req) => {
  // Handle CORS
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    // Verify authentication
    const authHeader = req.headers.get('Authorization')!
    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: authHeader } } }
    )

    const { data: { user } } = await supabaseClient.auth.getUser()
    if (!user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Parse request
    const { url, limit = 50 }: WebCrawlRequest = await req.json()
    
    if (!url || !isValidUrl(url)) {
      return new Response(JSON.stringify({ error: 'Valid URL is required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const userId = user.id

    // Check if we have cached results for this URL
    const { data: existingResource } = await supabaseClient
      .from('resources')
      .select('*')
      .eq('user_id', userId)
      .eq('type', 'web')
      .eq('url', url)
      .single()

    if (existingResource && isRecentlyCached(existingResource.created_at)) {
      const cachedPages: CrawledPage[] = [{
        url: existingResource.url,
        title: existingResource.title || '',
        markdown: existingResource.metadata?.markdown || '',
        html: existingResource.metadata?.html || ''
      }]

      return new Response(JSON.stringify({ pages: cachedPages }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Simple web scraping using fetch
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; StudyBuddy/1.0; Educational purposes)',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      }
    })

    if (!response.ok) {
      return new Response(JSON.stringify({ 
        error: `Failed to fetch webpage: ${response.status}` 
      }), {
        status: response.status,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const html = await response.text()
    
    // Simple HTML parsing to extract title and text content
    const titleMatch = html.match(/<title[^>]*>([^<]*)<\/title>/i)
    const title = titleMatch ? titleMatch[1].trim() : 'Untitled'
    
    // Remove script and style tags, then extract text
    const cleanHtml = html
      .replace(/<script[^>]*>.*?<\/script>/gis, '')
      .replace(/<style[^>]*>.*?<\/style>/gis, '')
      .replace(/<nav[^>]*>.*?<\/nav>/gis, '')
      .replace(/<header[^>]*>.*?<\/header>/gis, '')
      .replace(/<footer[^>]*>.*?<\/footer>/gis, '')
    
    // Extract text content (basic markdown-like formatting)
    let markdown = cleanHtml
      .replace(/<h([1-6])[^>]*>/gi, (match, level) => '\n' + '#'.repeat(parseInt(level)) + ' ')
      .replace(/<\/h[1-6]>/gi, '\n\n')
      .replace(/<p[^>]*>/gi, '\n')
      .replace(/<\/p>/gi, '\n\n')
      .replace(/<br[^>]*>/gi, '\n')
      .replace(/<strong[^>]*>(.*?)<\/strong>/gi, '**$1**')
      .replace(/<b[^>]*>(.*?)<\/b>/gi, '**$1**')
      .replace(/<em[^>]*>(.*?)<\/em>/gi, '*$1*')
      .replace(/<i[^>]*>(.*?)<\/i>/gi, '*$1*')
      .replace(/<a[^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/gi, '[$2]($1)')
      .replace(/<[^>]*>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\n\s*\n\s*\n/g, '\n\n')
      .trim()

    // Limit content length to avoid huge texts
    if (markdown.length > 10000) {
      markdown = markdown.substring(0, 10000) + '\n\n... (content truncated)'
    }

    // Process the scraped data
    const page: CrawledPage = {
      url: url,
      title: title,
      markdown: markdown,
      html: html.substring(0, 5000) // Store limited HTML for reference
    }

    // Cache the result in database
    const resourceData = {
      user_id: userId,
      type: 'web',
      url: url,
      title: page.title,
      metadata: {
        markdown: page.markdown,
        html: page.html,
        description: markdown.substring(0, 200) + '...',
        crawled_at: new Date().toISOString()
      }
    }

    await supabaseClient
      .from('resources')
      .upsert(resourceData, { 
        onConflict: 'user_id,url' 
      })

    return new Response(JSON.stringify({ pages: [page] }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })

  } catch (error) {
    console.error('Error in web_crawl function:', error)
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})

function isValidUrl(string: string): boolean {
  try {
    const url = new URL(string)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch (_) {
    return false
  }
}

function isRecentlyCached(createdAt: string): boolean {
  const cacheExpiryHours = 24
  const createdDate = new Date(createdAt)
  const now = new Date()
  const hoursDiff = (now.getTime() - createdDate.getTime()) / (1000 * 60 * 60)
  return hoursDiff < cacheExpiryHours
}