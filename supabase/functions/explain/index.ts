import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

interface ExplainRequest {
  query: string
  sources?: 'youtube' | 'web' | 'both'
  videoIds?: string[]
  urls?: string[]
  module_id?: string
}

interface ExplanationResult {
  explanation: string
  key_points: string[]
  step_by_step: string[]
  prerequisites: string[]
  follow_up_questions: string[]
  example_problems: string[]
  extracted_concepts: { title: string; summary: string }[]
  sources: {
    youtube?: any[]
    web?: any[]
  }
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
    // For demo purposes, use a default UUID if no authenticated user
    const userId = user?.id || '00000000-0000-0000-0000-000000000001'

    // Parse request
    const { query, sources = 'both', videoIds, urls, module_id }: ExplainRequest = await req.json()
    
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

    // Check for cached explanation with timeout
    console.log('Checking cache for query:', query)
    try {
      const { data: existingExplanation } = await Promise.race([
        supabaseClient
          .from('explanations')
          .select('*')
          .eq('user_id', userId)
          .eq('query', query)
          .order('created_at', { ascending: false })
          .limit(1)
          .single(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Cache query timeout')), 5000))
      ]) as any

      if (existingExplanation && isRecentlyCached(existingExplanation.created_at)) {
        console.log('Returning cached result')
        return new Response(JSON.stringify(existingExplanation.result), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }
    } catch (error) {
      console.log('Cache check failed, proceeding without cache:', error.message)
    }

    let contextSources = []

    // Gather context from specified sources
    if (sources === 'youtube' || sources === 'both') {
      // If specific video IDs provided, use them
      if (videoIds && videoIds.length > 0) {
        const { data: youtubeResources } = await supabaseClient
          .from('resources')
          .select('*')
          .eq('user_id', userId)
          .eq('type', 'youtube')
          .in('metadata->>videoId', videoIds)

        contextSources.push(...(youtubeResources || []))
      } else {
        // Search for relevant YouTube videos
        const youtubeSearchUrl = `${Deno.env.get('SUPABASE_URL')}/functions/v1/youtube_search`
        const youtubeResponse = await fetch(youtubeSearchUrl, {
          method: 'POST',
          headers: {
            'Authorization': authHeader,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ query, maxResults: 5 })
        })

        if (youtubeResponse.ok) {
          const youtubeData = await youtubeResponse.json()
          contextSources.push(...youtubeData.items.map((item: any) => ({
            type: 'youtube',
            title: item.title,
            metadata: item
          })))
        }
      }
    }

    if (sources === 'web' || sources === 'both') {
      // If specific URLs provided, crawl them
      if (urls && urls.length > 0) {
        const webCrawlUrl = `${Deno.env.get('SUPABASE_URL')}/functions/v1/web_crawl`
        
        for (const url of urls.slice(0, 3)) { // Limit to 3 URLs
          try {
            const webResponse = await fetch(webCrawlUrl, {
              method: 'POST',
              headers: {
                'Authorization': authHeader,
                'Content-Type': 'application/json'
              },
              body: JSON.stringify({ url })
            })

            if (webResponse.ok) {
              const webData = await webResponse.json()
              contextSources.push(...webData.pages.map((page: any) => ({
                type: 'web',
                title: page.title,
                url: page.url,
                content: page.markdown
              })))
            }
          } catch (error) {
            console.warn('Failed to crawl URL:', url, error)
          }
        }
      } else {
        // Search for relevant web resources in cache
        const { data: webResources } = await supabaseClient
          .from('resources')
          .select('*')
          .eq('user_id', userId)
          .eq('type', 'web')
          .order('created_at', { ascending: false })
          .limit(3)

        contextSources.push(...(webResources || []))
      }
    }

    // Build context string for Claude
    let context = ""
    const sourcesForResponse = { youtube: [], web: [] }

    contextSources.forEach((source, index) => {
      if (source.type === 'youtube') {
        context += `\n\nYouTube Video ${index + 1}: ${source.title}\n`
        context += `Channel: ${source.metadata?.channel || 'Unknown'}\n`
        sourcesForResponse.youtube.push(source.metadata || source)
      } else if (source.type === 'web') {
        context += `\n\nWeb Source ${index + 1}: ${source.title}\n`
        context += `URL: ${source.url || source.metadata?.url || ''}\n`
        if (source.content || source.metadata?.markdown) {
          context += `Content: ${(source.content || source.metadata?.markdown).substring(0, 1500)}...\n`
        }
        sourcesForResponse.web.push({
          title: source.title,
          url: source.url || source.metadata?.url || ''
        })
      }
    })

    // Get module context if available
    let moduleContext = ""
    if (module_id) {
      const { data: module } = await supabaseClient
        .from('modules')
        .select('name, subject, description')
        .eq('id', module_id)
        .eq('user_id', userId)
        .single()
      
      if (module) {
        moduleContext = `Module: ${module.name} (${module.subject})\nDescription: ${module.description}\n\n`
      }
    }

    // Prepare Claude prompt
    const prompt = `You are an expert Operating Systems professor and educational assistant. You specialize in IN1011 Operating Systems and provide comprehensive, detailed explanations suitable for university-level students preparing for exams.

${moduleContext}Query: ${query}

Context Sources:${context}

Please provide a comprehensive, detailed explanation that includes:
1. Clear, specific explanations with technical details
2. Real-world examples and analogies
3. Step-by-step breakdowns when applicable
4. Practical code examples or pseudocode when relevant
5. Common exam questions and scenarios
6. Connections to other OS concepts

Please provide your response in the following JSON format:
{
  "explanation": "A detailed, comprehensive explanation with specific technical details, examples, and practical applications. Include code examples, diagrams descriptions, and real-world scenarios. Make it thorough enough for exam preparation.",
  "key_points": ["Specific technical point 1", "Specific technical point 2", "Specific technical point 3", "Specific technical point 4", "Specific technical point 5"],
  "step_by_step": ["Detailed step 1 with specifics", "Detailed step 2 with specifics", "Detailed step 3 with specifics"],
  "prerequisites": ["Specific prerequisite concept 1", "Specific prerequisite concept 2"],
  "follow_up_questions": ["Detailed follow-up question 1", "Detailed follow-up question 2", "Detailed follow-up question 3", "Detailed follow-up question 4", "Detailed follow-up question 5"],
  "example_problems": ["Practical problem scenario 1", "Practical problem scenario 2", "Practical problem scenario 3"],
  "extracted_concepts": [{"title": "Specific concept 1", "summary": "Detailed technical summary"}, {"title": "Specific concept 2", "summary": "Detailed technical summary"}]
}

Focus on Operating Systems concepts like process management, memory management, file systems, scheduling, synchronization, deadlocks, virtual memory, system calls, interrupts, and security. Provide university-level depth suitable for exam preparation.`

    // Call Claude API
    const claudeResponse = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': anthropicApiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: 'claude-opus-4-1-20250805',
        max_tokens: 4000,
        messages: [
          {
            role: 'user',
            content: prompt
          }
        ]
      })
    })

    if (!claudeResponse.ok) {
      const errorText = await claudeResponse.text()
      console.error('Claude API error:', claudeResponse.status, claudeResponse.statusText, errorText)
      return new Response(JSON.stringify({ error: `Claude API error: ${claudeResponse.status} - ${errorText}` }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const claudeData = await claudeResponse.json()
    const responseText = claudeData.content[0].text

    // Parse Claude's response
    let explanation: any
    try {
      // Extract JSON from response (Claude might wrap it in markdown)
      const jsonMatch = responseText.match(/```json\n([\s\S]*?)\n```/) || responseText.match(/({[\s\S]*})/)
      if (jsonMatch) {
        explanation = JSON.parse(jsonMatch[1] || jsonMatch[0])
      } else {
        explanation = JSON.parse(responseText)
      }
    } catch (parseError) {
      // Fallback if parsing fails
      explanation = {
        explanation: responseText,
        key_points: [],
        step_by_step: [],
        prerequisites: [],
        follow_up_questions: [],
        example_problems: [],
        extracted_concepts: []
      }
    }

    // Add sources to response
    const result: ExplanationResult = {
      ...explanation,
      sources: sourcesForResponse
    }

    // Save explanation to database with timeout
    console.log('Attempting to save explanation to database')
    try {
      await Promise.race([
        supabaseClient
          .from('explanations')
          .insert({
            user_id: userId,
            module_id: module_id || null,
            query,
            result
          }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('Database save timeout')), 5000))
      ])
      console.log('Successfully saved explanation to database')

      // Optionally extract and save concepts to the module
      if (module_id && result.extracted_concepts.length > 0) {
        const conceptsToInsert = result.extracted_concepts.map(concept => ({
          user_id: userId,
          module_id,
          title: concept.title,
          summary: concept.summary,
          status: 'learning'
        }))

        await Promise.race([
          supabaseClient
            .from('concepts')
            .upsert(conceptsToInsert, { 
              onConflict: 'user_id,module_id,title',
              ignoreDuplicates: true 
            }),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Concepts save timeout')), 5000))
        ])
        console.log('Successfully saved concepts to database')
      }
    } catch (error) {
      console.log('Database save failed, continuing anyway:', error.message)
    }

    return new Response(JSON.stringify(result), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })

  } catch (error) {
    console.error('Error in explain function:', error)
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})

function isRecentlyCached(createdAt: string): boolean {
  const cacheExpiryHours = 24
  const createdDate = new Date(createdAt)
  const now = new Date()
  const hoursDiff = (now.getTime() - createdDate.getTime()) / (1000 * 60 * 60)
  return hoursDiff < cacheExpiryHours
}