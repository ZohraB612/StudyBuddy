import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

interface ConceptGraphRequest {
  module_id: string
  text?: string
}

interface ConceptNode {
  title: string
  summary: string
}

interface ConceptEdge {
  parent: string
  child: string
  relation: string
}

interface ConceptGraphResponse {
  nodes: ConceptNode[]
  edges: ConceptEdge[]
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
    const { module_id, text }: ConceptGraphRequest = await req.json()
    
    if (!module_id) {
      return new Response(JSON.stringify({ error: 'Module ID is required' }), {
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

    const userId = user.id

    // Verify user owns the module
    const { data: module, error: moduleError } = await supabaseClient
      .from('modules')
      .select('*')
      .eq('id', module_id)
      .eq('user_id', userId)
      .single()

    if (moduleError || !module) {
      return new Response(JSON.stringify({ error: 'Module not found or access denied' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Gather context for concept generation
    let contextText = text || ''

    // If no text provided, gather from existing module content
    if (!contextText) {
      // Get module notes
      const { data: notes } = await supabaseClient
        .from('notes')
        .select('content')
        .eq('module_id', module_id)
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(10)

      // Get existing explanations for this module
      const { data: explanations } = await supabaseClient
        .from('explanations')
        .select('query, result')
        .eq('module_id', module_id)
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(5)

      // Combine context
      if (notes && notes.length > 0) {
        contextText += '\n\nNotes:\n' + notes.map(n => n.content).join('\n\n')
      }

      if (explanations && explanations.length > 0) {
        contextText += '\n\nPrevious Explanations:\n'
        explanations.forEach(exp => {
          contextText += `Query: ${exp.query}\n`
          if (exp.result && typeof exp.result === 'object' && exp.result.explanation) {
            contextText += `Explanation: ${exp.result.explanation}\n\n`
          }
        })
      }

      // If still no context, use module info
      if (!contextText.trim()) {
        contextText = `Module: ${module.name}\nSubject: ${module.subject}\nDescription: ${module.description}`
      }
    }

    // Prepare Claude prompt for concept graph generation
    const prompt = `You are an expert educational assistant. Based on the following content, please generate a concept graph that shows the key concepts and their relationships.

Module: ${module.name}
Subject: ${module.subject || 'General'}
Description: ${module.description || ''}

Content:
${contextText}

Please analyze this content and create a concept graph in the following JSON format:
{
  "nodes": [
    {"title": "Concept Name", "summary": "Brief description of the concept"},
    ...
  ],
  "edges": [
    {"parent": "Parent Concept", "child": "Child Concept", "relation": "relationship type"},
    ...
  ]
}

Guidelines:
- Identify 5-15 key concepts from the content
- Create meaningful relationships between concepts (e.g., "prerequisite", "part of", "leads to", "applies to", etc.)
- Each concept should have a clear, concise title and summary
- Focus on the most important concepts that would help a student understand the topic
- Ensure concepts are specific to the subject matter

Return only the JSON response.`

    // Call Claude API
    const claudeResponse = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': anthropicApiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: 'claude-3-sonnet-20240229',
        max_tokens: 3000,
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
      console.error('Claude API error:', errorText)
      return new Response(JSON.stringify({ error: 'Failed to generate concept graph' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const claudeData = await claudeResponse.json()
    const responseText = claudeData.content[0].text

    // Parse Claude's response
    let conceptGraph: ConceptGraphResponse
    try {
      // Extract JSON from response
      const jsonMatch = responseText.match(/```json\n([\s\S]*?)\n```/) || responseText.match(/({[\s\S]*})/)
      if (jsonMatch) {
        conceptGraph = JSON.parse(jsonMatch[1] || jsonMatch[0])
      } else {
        conceptGraph = JSON.parse(responseText)
      }
    } catch (parseError) {
      console.error('Failed to parse concept graph response:', parseError)
      return new Response(JSON.stringify({ error: 'Failed to parse concept graph' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Validate and clean the response
    if (!conceptGraph.nodes || !Array.isArray(conceptGraph.nodes)) {
      conceptGraph.nodes = []
    }
    if (!conceptGraph.edges || !Array.isArray(conceptGraph.edges)) {
      conceptGraph.edges = []
    }

    // Insert or update concepts in database
    const conceptsToUpsert = conceptGraph.nodes.map(node => ({
      user_id: userId,
      module_id: module_id,
      title: node.title,
      summary: node.summary,
      status: 'unknown'
    }))

    if (conceptsToUpsert.length > 0) {
      const { data: upsertedConcepts, error: conceptError } = await supabaseClient
        .from('concepts')
        .upsert(conceptsToUpsert, { 
          onConflict: 'user_id,module_id,title',
          ignoreDuplicates: false 
        })
        .select('id, title')

      if (conceptError) {
        console.error('Error upserting concepts:', conceptError)
      }

      // Create concept links
      if (conceptGraph.edges.length > 0 && upsertedConcepts) {
        // Create a map of concept titles to IDs
        const conceptTitleToId = new Map<string, string>()
        upsertedConcepts.forEach(concept => {
          conceptTitleToId.set(concept.title, concept.id)
        })

        // Create concept links
        const linksToInsert = conceptGraph.edges
          .map(edge => {
            const parentId = conceptTitleToId.get(edge.parent)
            const childId = conceptTitleToId.get(edge.child)
            
            if (parentId && childId && parentId !== childId) {
              return {
                user_id: userId,
                module_id: module_id,
                parent_id: parentId,
                child_id: childId,
                relation: edge.relation
              }
            }
            return null
          })
          .filter(link => link !== null)

        if (linksToInsert.length > 0) {
          // Delete existing links for this module to avoid duplicates
          await supabaseClient
            .from('concept_links')
            .delete()
            .eq('user_id', userId)
            .eq('module_id', module_id)

          // Insert new links
          await supabaseClient
            .from('concept_links')
            .insert(linksToInsert)
        }
      }
    }

    return new Response(JSON.stringify(conceptGraph), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })

  } catch (error) {
    console.error('Error in concept_graph_generate function:', error)
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})