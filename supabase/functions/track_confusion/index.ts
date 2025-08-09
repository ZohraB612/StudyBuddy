import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

interface TrackConfusionRequest {
  module_id: string
  concept_title?: string
  concept_id?: string
  query: string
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

    // Check if using service role (for demo/development)
    const isServiceRole = authHeader?.includes('eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSI')
    
    let userId: string
    
    if (isServiceRole) {
      // Service role token - use default demo user
      userId = '00000000-0000-0000-0000-000000000001'
    } else {
      // Regular user token - authenticate normally  
      const { data: { user } } = await supabaseClient.auth.getUser()
      if (!user) {
        return new Response(JSON.stringify({ error: 'Unauthorized' }), {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }
      userId = user.id
    }

    // Parse request
    const { module_id, concept_title, concept_id, query }: TrackConfusionRequest = await req.json()
    
    if (!module_id || !query) {
      return new Response(JSON.stringify({ error: 'Module ID and query are required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }


    // Verify user owns the module
    const { data: module, error: moduleError } = await supabaseClient
      .from('modules')
      .select('id')
      .eq('id', module_id)
      .eq('user_id', userId)
      .single()

    if (moduleError || !module) {
      return new Response(JSON.stringify({ error: 'Module not found or access denied' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Resolve concept_id if concept_title is provided but concept_id is not
    // Also check if concept_id is not a valid UUID format
    let resolvedConceptId = concept_id
    
    const isValidUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(concept_id || '')

    if ((concept_title && !concept_id) || (concept_id && !isValidUUID)) {
      const { data: concept } = await supabaseClient
        .from('concepts')
        .select('id')
        .eq('module_id', module_id)
        .eq('user_id', userId)
        .eq('title', concept_title)
        .single()

      if (concept) {
        resolvedConceptId = concept.id
      } else {
        // If no matching concept found, set to null
        resolvedConceptId = null
      }
    }

    // Insert confusion event
    const { data: confusionEvent, error: insertError } = await supabaseClient
      .from('confusion_events')
      .insert({
        user_id: userId,
        module_id: module_id,
        concept_id: resolvedConceptId || null,
        query: query
      })
      .select('id, created_at')
      .single()

    if (insertError) {
      console.error('Error inserting confusion event:', insertError)
      return new Response(JSON.stringify({ error: 'Failed to track confusion event' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Update concept status to 'unknown' if concept was identified
    if (resolvedConceptId) {
      await supabaseClient
        .from('concepts')
        .update({ status: 'unknown' })
        .eq('id', resolvedConceptId)
        .eq('user_id', userId)
    }

    // Optionally trigger an explanation generation asynchronously
    // Note: In a production environment, you might want to use a queue system
    try {
      const explainUrl = `${Deno.env.get('SUPABASE_URL')}/functions/v1/explain`
      
      // Fire and forget - don't wait for the explanation
      fetch(explainUrl, {
        method: 'POST',
        headers: {
          'Authorization': authHeader,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ 
          query: query,
          module_id: module_id,
          sources: 'both'
        })
      }).catch(error => {
        console.warn('Failed to trigger explanation:', error)
      })
    } catch (error) {
      console.warn('Failed to trigger explanation:', error)
    }

    return new Response(JSON.stringify({
      id: confusionEvent.id,
      created_at: confusionEvent.created_at
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })

  } catch (error) {
    console.error('Error in track_confusion function:', error)
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})