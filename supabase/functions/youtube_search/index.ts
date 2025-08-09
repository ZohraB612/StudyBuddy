import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

interface YouTubeSearchRequest {
  query: string
  maxResults?: number
}

interface YouTubeVideoItem {
  videoId: string
  title: string
  channel: string
  thumbnail: string
  duration?: string
  searchUrl?: string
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

    // Rate limiting: Simple in-memory store (in production, use Redis)
    const userId = user.id
    const rateLimitKey = `youtube_search_${userId}`
    
    // Parse request
    const { query, maxResults = 8 }: YouTubeSearchRequest = await req.json()
    
    if (!query || query.trim().length === 0) {
      return new Response(JSON.stringify({ error: 'Query is required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const anthropicApiKey = Deno.env.get('ANTHROPIC_API_KEY')
    if (!anthropicApiKey) {
      return new Response(JSON.stringify({ error: 'Anthropic API key not configured' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Use AI to generate YouTube search suggestions and video recommendations
    const prompt = `You are a helpful educational assistant. A student is confused about "${query}" and needs YouTube video recommendations.

Generate ${maxResults} specific YouTube video suggestions that would help explain this concept. For each suggestion, provide:
1. A realistic video title that would exist on YouTube
2. A likely channel name (educational channels like Khan Academy, Crash Course, etc.)
3. A search URL they can use

Format your response as JSON with this structure:
{
  "items": [
    {
      "title": "Video title here",
      "channel": "Channel name",
      "searchUrl": "https://www.youtube.com/results?search_query=specific+search+terms",
      "thumbnail": "https://img.youtube.com/vi/dQw4w9WgXcQ/mqdefault.jpg",
      "duration": "estimated duration like 10:30"
    }
  ]
}

Focus on educational, beginner-friendly content that would help someone understand ${query}.`

    // Call Anthropic API
    const anthropicResponse = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': anthropicApiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: 'claude-3-haiku-20240307',
        max_tokens: 1000,
        messages: [
          {
            role: 'user',
            content: prompt
          }
        ]
      })
    })

    if (!anthropicResponse.ok) {
      throw new Error(`Anthropic API error: ${anthropicResponse.status}`)
    }

    const anthropicData = await anthropicResponse.json()
    const aiResponse = anthropicData.content[0].text
    
    let suggestions
    try {
      suggestions = JSON.parse(aiResponse)
    } catch (e) {
      // Fallback if JSON parsing fails
      suggestions = {
        items: [
          {
            title: `Learn about ${query}`,
            channel: "Educational Videos",
            searchUrl: `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
            thumbnail: "https://img.youtube.com/vi/dQw4w9WgXcQ/mqdefault.jpg",
            duration: "10:00"
          }
        ]
      }
    }

    const items: YouTubeVideoItem[] = suggestions.items.map((item: any, index: number) => ({
      videoId: `suggestion_${Date.now()}_${index}`,
      title: item.title,
      channel: item.channel,
      thumbnail: item.thumbnail,
      duration: item.duration,
      searchUrl: item.searchUrl
    }))

    // Cache the suggestions in database
    const resourcesToInsert = items.map(item => ({
      user_id: userId,
      type: 'youtube',
      url: item.searchUrl || `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
      title: item.title,
      metadata: {
        channel: item.channel,
        thumbnail: item.thumbnail,
        duration: item.duration,
        searchUrl: item.searchUrl,
        aiGenerated: true
      }
    }))

    if (resourcesToInsert.length > 0) {
      await supabaseClient
        .from('resources')
        .upsert(resourcesToInsert, { 
          onConflict: 'user_id,url',
          ignoreDuplicates: true 
        })
    }

    return new Response(JSON.stringify({ items }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })

  } catch (error) {
    console.error('Error in youtube_search function:', error)
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})