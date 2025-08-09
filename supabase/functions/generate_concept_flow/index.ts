import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

interface ConceptFlowRequest {
  moduleId: string
}

interface ConceptItem {
  id: string
  title: string
  summary: string
  analogy: string
  example: string
  checkpoint: {
    question: string
    options: string[]
    answerIndex: number
    hint: string
  }
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const authHeader = req.headers.get('Authorization')!
    const supabaseClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: authHeader } } }
    )

    const { data: { user } } = await supabaseClient.auth.getUser()
    // For demo purposes, use a default UUID if no authenticated user
    const userId = user?.id || '00000000-0000-0000-0000-000000000001'

    const { moduleId }: ConceptFlowRequest = await req.json()

    if (!moduleId) {
      return new Response(JSON.stringify({ error: 'Module ID is required' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Get module information
    const { data: module, error: moduleError } = await supabaseClient
      .from('modules')
      .select('*')
      .eq('id', moduleId)
      .eq('user_id', userId)
      .single()

    if (moduleError || !module) {
      return new Response(JSON.stringify({ error: 'Module not found' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Get existing concepts for this module
    const { data: existingConcepts } = await supabaseClient
      .from('concepts')
      .select('*')
      .eq('module_id', moduleId)
      .eq('user_id', userId)
      .order('created_at')
    
    // Get uploaded slides/materials for this module
    const { data: uploads } = await supabaseClient
      .from('uploads')
      .select('*')
      .eq('module_id', moduleId)
      .eq('user_id', userId)
      .order('created_at')

    // Check if we have slide-based concepts to use
    let slideBasedConcepts: any[] = []
    let extractedText: string = ''
    
    if (uploads && uploads.length > 0) {
      console.log(`Found ${uploads.length} uploads for module ${moduleId}`)
      
      uploads.forEach(upload => {
        console.log(`Upload: ${upload.file_name}, extracted_concepts length: ${upload.extracted_concepts?.length || 0}`)
        
        if (upload.extracted_concepts && Array.isArray(upload.extracted_concepts)) {
          slideBasedConcepts = slideBasedConcepts.concat(upload.extracted_concepts)
        }
        
        // Also collect any extracted text for fallback concept generation
        if (upload.extracted_text && !upload.extracted_text.includes('Error extracting')) {
          extractedText += `\n\n--- From ${upload.file_name} ---\n${upload.extracted_text}`
        }
      })
      
      console.log(`Total slide-based concepts found: ${slideBasedConcepts.length}`)
      console.log(`Total extracted text length: ${extractedText.length}`)
    }

    // If we have existing concepts from slides that are already processed, return those
    if (slideBasedConcepts.length > 0 && existingConcepts && existingConcepts.length >= slideBasedConcepts.length) {
      console.log(`Using cached concepts: ${existingConcepts.length} existing concepts for ${slideBasedConcepts.length} slide concepts`)
      
      // Convert existing concepts to the expected format and return
      const conceptFlow = existingConcepts.map((concept, index) => ({
        id: concept.id,
        title: concept.title,
        summary: concept.summary,
        analogy: `Think of ${concept.title} like a real-world example that makes it easier to understand.`,
        example: `A practical example of ${concept.title} in ${module.subject}.`,
        checkpoint: {
          question: `What is the key aspect of ${concept.title}?`,
          options: [
            `It's about ${concept.title.split(' ')[0]}`,
            `It relates to ${concept.title}`,
            `It's unrelated to the topic`,
            `It's too complex to understand`
          ],
          answerIndex: 1,
          hint: `Remember that ${concept.title} is fundamental to understanding ${module.subject}.`
        }
      }))
      
      return new Response(JSON.stringify({ concepts: conceptFlow }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Prepare context for AI
    let contextText = `Module: ${module.name} (${module.subject})\nDescription: ${module.description}\n\n`
    
    if (existingConcepts && existingConcepts.length > 0) {
      contextText += "Existing Concepts:\n"
      existingConcepts.forEach(concept => {
        contextText += `- ${concept.title}: ${concept.summary} (Status: ${concept.status})\n`
      })
      contextText += "\n"
    }

    if (slideBasedConcepts.length > 0) {
      contextText += "Key Concepts Extracted from Slides:\n"
      slideBasedConcepts.forEach(concept => {
        contextText += `- ${concept.title}: ${concept.description} (Exam relevance: ${concept.examRelevance}/10)\n`
        if (concept.relatedTerms && concept.relatedTerms.length > 0) {
          contextText += `  Related terms: ${concept.relatedTerms.join(', ')}\n`
        }
      })
      contextText += "\n"
    }

    if (uploads && uploads.length > 0) {
      contextText += "Available Materials:\n"
      uploads.forEach(upload => {
        contextText += `- ${upload.file_name} (${upload.file_type})`
        if (upload.extracted_concepts && upload.extracted_concepts.length > 0) {
          contextText += ` - Contains ${upload.extracted_concepts.length} extracted concepts`
        }
        contextText += "\n"
        if (upload.extracted_text) {
          contextText += `  Text: ${upload.extracted_text.substring(0, 300)}...\n`
        }
      })
      contextText += "\n"
    }

    const anthropicApiKey = Deno.env.get('ANTHROPIC_API_KEY')
    
    if (!anthropicApiKey) {
      return new Response(JSON.stringify({ error: 'AI service not configured - no API key found' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // Generate concept flow using AI
    const prompt = `Based on the following module information, create an interactive learning concept flow that focuses on exam preparation and revision.

${contextText}

${slideBasedConcepts.length > 0 
  ? `PRIORITY: Extract and create learning concepts for EVERY concept found in the uploaded slides. Do not limit the number of concepts - include ALL concepts regardless of quantity. Create comprehensive coverage of every topic, subtopic, and key point mentioned in the slides. Focus on high-relevance concepts (relevance score 7+) first, but include ALL medium and low relevance concepts for complete coverage. Create quiz questions for each concept to ensure thorough exam readiness across all slide content.`
  : `Create comprehensive key concepts that cover ALL major topics and subtopics that would appear in a ${module.subject} course. Do not limit the number - include every important concept for thorough understanding.`
}

Create a JSON response with this structure:
{
  "concepts": [
    {
      "id": "concept_1",
      "title": "Clear, specific concept title",
      "summary": "Simple 2-3 sentence explanation suitable for students",
      "analogy": "A relatable real-world analogy that makes the concept intuitive",
      "example": "A concrete, practical example from the subject domain",
      "checkpoint": {
        "question": "A thought-provoking multiple choice question to test understanding",
        "options": ["Option A", "Option B", "Option C", "Option D"],
        "answerIndex": 1,
        "hint": "A helpful hint if they get it wrong"
      }
    }
  ]
}

Requirements:
- Concepts should build on each other progressively
- Use the actual module name "${module.name}" in titles where appropriate
- Make analogies relatable and memorable
- Examples should be concrete and from the ${module.subject} domain
- Questions should test conceptual understanding, not memorization
- Keep language clear and student-friendly

Focus on the core learning objectives for ${module.name} in ${module.subject}.`

    const anthropicResponse = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': anthropicApiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: 'claude-opus-4-1-20250805',
        max_tokens: 8000,
        messages: [
          {
            role: 'user',
            content: prompt
          }
        ]
      })
    })
    
    if (!anthropicResponse.ok) {
      const errorText = await anthropicResponse.text()
      console.error('Anthropic API error:', errorText)
      throw new Error(`Anthropic API error: ${anthropicResponse.status} - ${errorText}`)
    }

    const anthropicData = await anthropicResponse.json()
    const aiResponse = anthropicData.content[0].text

    let conceptFlow
    try {
      conceptFlow = JSON.parse(aiResponse)
    } catch (e) {
      // Fallback if JSON parsing fails
      conceptFlow = {
        concepts: [
          {
            id: 'concept_1',
            title: `Introduction to ${module.name}`,
            summary: `${module.description || 'Core principles and fundamentals you need to understand.'}`,
            analogy: 'Like learning to drive - you start with understanding the basics before tackling complex maneuvers.',
            example: `In ${module.subject}, this forms the foundation for more advanced topics.`,
            checkpoint: {
              question: `What is the main focus of ${module.name}?`,
              options: [
                'Memorizing facts and formulas',
                'Understanding core principles and their applications',
                'Completing assignments quickly',
                'Avoiding difficult problems'
              ],
              answerIndex: 1,
              hint: 'Think about what will help you in the long run - deep understanding or surface-level knowledge?'
            }
          }
        ]
      }
    }

    // Cache the generated concept flow
    const { error: cacheError } = await supabaseClient
      .from('explanations')
      .insert({
        user_id: userId,
        module_id: moduleId,
        query: 'concept_flow_generation',
        result: conceptFlow
      })

    if (cacheError) {
      console.error('Failed to cache concept flow:', cacheError)
    }

    return new Response(JSON.stringify(conceptFlow), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })

  } catch (error) {
    console.error('Error in generate_concept_flow function:', error)
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})