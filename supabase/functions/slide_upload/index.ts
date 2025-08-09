import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

interface UploadRequest {
  fileName: string
  moduleId?: string
  fileType: string
  mimeType: string
}

interface ExtractedConcept {
  id: string
  title: string
  description: string
  pageNumber?: number
  importance: 'high' | 'medium' | 'low'
  examRelevance: number // 1-10 scale
  relatedTerms: string[]
}

async function extractConceptsFromText(text: string, fileName: string): Promise<ExtractedConcept[]> {
  const anthropicApiKey = Deno.env.get('ANTHROPIC_API_KEY')
  if (!anthropicApiKey) {
    console.warn('No Anthropic API key found, skipping concept extraction')
    return []
  }

  const prompt = `Analyze the following text extracted from a lecture slide file "${fileName}" and identify ALL concepts, topics, definitions, algorithms, processes, and learning points that students would need to know for comprehensive understanding and exam preparation.

Text content:
${text}

EXTRACT EVERY CONCEPT - do not limit the number. Include:
- Main concepts and topics
- Sub-concepts and detailed points
- Definitions and terminology
- Algorithms and processes described
- Examples and case studies mentioned
- Technical details and specifications
- Relationships between concepts
- Practical applications mentioned

For each concept, provide:
1. A clear, specific title
2. A detailed description of what students need to understand
3. How important this concept is for exams (high/medium/low)
4. A relevance score for exam preparation (1-10, where 10 is most likely to appear on exams)
5. Related terms or keywords
6. Any specific details, formulas, or algorithms mentioned

Return your analysis in this JSON format:
{
  "concepts": [
    {
      "id": "concept_1",
      "title": "Specific concept name",
      "description": "Comprehensive description of what students need to understand about this concept, including technical details",
      "importance": "high|medium|low",
      "examRelevance": 8,
      "relatedTerms": ["term1", "term2", "term3"]
    }
  ]
}

Be exhaustive - extract every single concept, no matter how small. The goal is complete coverage of all slide content for thorough exam preparation.`

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': anthropicApiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: 'claude-opus-4-1-20250805',
        max_tokens: 8000,
        messages: [{
          role: 'user',
          content: prompt
        }]
      })
    })

    if (!response.ok) {
      throw new Error(`Anthropic API error: ${response.status}`)
    }

    const data = await response.json()
    const aiResponse = data.content[0].text

    try {
      // Try to extract JSON from the response if it's embedded in text
      let jsonStr = aiResponse.trim()
      
      // Look for JSON block markers
      const jsonMatch = jsonStr.match(/```json\s*([\s\S]*?)\s*```/) || jsonStr.match(/\{[\s\S]*\}/)
      if (jsonMatch) {
        jsonStr = jsonMatch[1] || jsonMatch[0]
      }
      
      const parsed = JSON.parse(jsonStr)
      console.log(`Successfully extracted ${parsed.concepts?.length || 0} concepts from AI response`)
      return parsed.concepts || []
    } catch (parseError) {
      console.error('Failed to parse AI response:', parseError)
      console.error('AI Response preview:', aiResponse.substring(0, 200))
      
      // Return empty array instead of crashing
      return []
    }
  } catch (error) {
    console.error('Error extracting concepts:', error)
    return []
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

    if (req.method === 'POST') {
      const formData = await req.formData()
      const file = formData.get('file') as File
      const moduleId = formData.get('moduleId') as string
      
      if (!file) {
        return new Response(JSON.stringify({ error: 'No file provided' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }

      // Validate file type
      const allowedTypes = ['application/pdf', 'image/jpeg', 'image/png', 'image/gif']
      if (!allowedTypes.includes(file.type)) {
        return new Response(JSON.stringify({ error: 'Invalid file type. Only PDF and images are allowed.' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }

      // Validate file size (10MB limit)
      const maxSize = 10 * 1024 * 1024 // 10MB
      if (file.size > maxSize) {
        return new Response(JSON.stringify({ error: 'File too large. Maximum size is 10MB.' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }

      // Generate unique file path
      const timestamp = Date.now()
      const fileExtension = file.name.split('.').pop()
      const fileName = `${userId}/${timestamp}_${file.name}`
      const filePath = `uploads/${fileName}`

      // Upload file to Supabase Storage
      const fileBuffer = await file.arrayBuffer()
      const { data: uploadData, error: uploadError } = await supabaseClient.storage
        .from('slides')
        .upload(filePath, fileBuffer, {
          contentType: file.type,
          upsert: false
        })

      if (uploadError) {
        console.error('Storage upload error:', uploadError)
        return new Response(JSON.stringify({ error: 'Failed to upload file' }), {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }

      // Extract text and concepts from the file
      let extractedText = ''
      let extractedConcepts: any[] = []
      
      try {
        if (file.type === 'application/pdf') {
          // Extract text from PDF using doctr.io API
          console.log('Extracting text from PDF using doctr.io API')
          
          try {
            const formData = new FormData()
            formData.append('file', new Blob([fileBuffer], { type: 'application/pdf' }), file.name)
            
            const doctrResponse = await fetch('https://api.doctr.io/v1/document/ocr', {
              method: 'POST',
              body: formData
            })
            
            if (doctrResponse.ok) {
              const doctrData = await doctrResponse.json()
              
              // Extract text from doctr response
              if (doctrData.pages && Array.isArray(doctrData.pages)) {
                extractedText = doctrData.pages.map((page: any, index: number) => {
                  let pageText = `\n--- Page ${index + 1} ---\n`
                  
                  if (page.blocks && Array.isArray(page.blocks)) {
                    pageText += page.blocks.map((block: any) => {
                      if (block.lines && Array.isArray(block.lines)) {
                        return block.lines.map((line: any) => {
                          if (line.words && Array.isArray(line.words)) {
                            return line.words.map((word: any) => word.value || '').join(' ')
                          }
                          return ''
                        }).join('\n')
                      }
                      return ''
                    }).join('\n')
                  }
                  
                  return pageText
                }).join('\n')
                
                console.log(`Successfully extracted ${extractedText.length} characters from PDF using doctr.io`)
              } else {
                throw new Error('Invalid doctr.io response format')
              }
            } else {
              throw new Error(`Doctr.io API error: ${doctrResponse.status} ${doctrResponse.statusText}`)
            }
          } catch (doctrError) {
            console.error('Doctr.io extraction failed, falling back to alternative method:', doctrError)
            
            // Fallback: Basic PDF content extraction using Deno's built-in capabilities
            try {
              const decoder = new TextDecoder()
              const pdfText = decoder.decode(new Uint8Array(fileBuffer))
              
              // Extract readable text from PDF content (basic approach)
              const textMatches = pdfText.match(/\((.*?)\)/g)
              if (textMatches && textMatches.length > 0) {
                extractedText = textMatches
                  .map(match => match.replace(/^\(|\)$/g, '').trim())
                  .filter(text => text.length > 2 && /[a-zA-Z]/.test(text))
                  .join(' ')
                
                console.log(`Fallback extraction yielded ${extractedText.length} characters`)
              } else {
                extractedText = `Could not extract readable text from ${file.name}. The PDF may contain images or complex formatting.`
              }
            } catch (fallbackError) {
              console.error('All PDF extraction methods failed:', fallbackError)
              extractedText = `Failed to extract text from ${file.name}: ${fallbackError.message}`
            }
          }
        } else if (file.type.startsWith('image/')) {
          // Extract text from images using Claude Vision API
          const base64Data = btoa(String.fromCharCode(...new Uint8Array(fileBuffer)))
          
          const anthropicApiKey = Deno.env.get('ANTHROPIC_API_KEY')
          if (anthropicApiKey) {
            try {
              const visionResponse = await fetch('https://api.anthropic.com/v1/messages', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'x-api-key': anthropicApiKey,
                  'anthropic-version': '2023-06-01'
                },
                body: JSON.stringify({
                  model: 'claude-3-haiku-20240307',
                  max_tokens: 4000,
                  messages: [{
                    role: 'user',
                    content: [
                      {
                        type: 'text',
                        text: `Extract all text content from this image/slide. Include every word, definition, concept, algorithm, diagram description, code snippet, formula, bullet point, heading, and any other textual information visible in the image. Also describe any diagrams, charts, or visual elements that convey important information. Be comprehensive and precise - I need all the content for educational purposes.`
                      },
                      {
                        type: 'image',
                        source: {
                          type: 'base64',
                          media_type: file.type,
                          data: base64Data
                        }
                      }
                    ]
                  }]
                })
              })

              if (visionResponse.ok) {
                const visionData = await visionResponse.json()
                extractedText = visionData.content[0].text
                console.log('Successfully extracted text from image using Claude Vision')
              } else {
                console.error('Claude Vision API error:', await visionResponse.text())
                extractedText = `Unable to extract text from ${file.name}. Please ensure the image contains readable text.`
              }
            } catch (visionError) {
              console.error('Vision extraction error:', visionError)
              extractedText = `Unable to extract text from ${file.name}. Please ensure the image contains readable text.`
            }
          } else {
            extractedText = `No AI service available to extract text from ${file.name}. Please configure the Anthropic API key.`
          }
        }

        // Use AI to analyze the extracted text and identify key concepts
        if (extractedText && !extractedText.includes('Unable to extract') && !extractedText.includes('No AI service available')) {
          const concepts = await extractConceptsFromText(extractedText, file.name)
          extractedConcepts = concepts
        }
      } catch (error) {
        console.error('Text extraction error:', error)
        extractedText = `Error extracting text from ${file.name}: ${error.message}`
      }

      // Clean extracted text to avoid Unicode issues
      const cleanExtractedText = extractedText.replace(/\0/g, '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
      
      // Save file metadata to database
      const { data: dbData, error: dbError } = await supabaseClient
        .from('uploads')
        .insert({
          user_id: userId,
          module_id: moduleId || null,
          file_name: file.name,
          file_path: filePath,
          file_type: file.type.startsWith('image/') ? 'image' : 'pdf',
          file_size: file.size,
          mime_type: file.type,
          extracted_text: cleanExtractedText,
          extracted_concepts: extractedConcepts,
          metadata: {
            original_name: file.name,
            upload_date: new Date().toISOString(),
            file_extension: fileExtension,
            concepts_count: extractedConcepts.length
          }
        })
        .select()
        .single()

      if (dbError) {
        console.error('Database insert error:', dbError)
        // Try to clean up the uploaded file
        await supabaseClient.storage.from('slides').remove([filePath])
        
        return new Response(JSON.stringify({ error: 'Failed to save file metadata' }), {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }

      // Get signed URL for file access
      const { data: signedUrlData } = await supabaseClient.storage
        .from('slides')
        .createSignedUrl(filePath, 3600) // 1 hour expiry

      // Fix internal kong URL to public URL for local development
      let publicUrl = signedUrlData?.signedUrl
      if (publicUrl && publicUrl.includes('kong:8000')) {
        publicUrl = publicUrl.replace('http://kong:8000', 'http://127.0.0.1:54321')
      }

      return new Response(JSON.stringify({
        success: true,
        file: {
          id: dbData.id,
          fileName: file.name,
          filePath: filePath,
          fileType: dbData.file_type,
          fileSize: file.size,
          mimeType: file.type,
          extractedText: extractedText,
          signedUrl: publicUrl,
          createdAt: dbData.created_at
        }
      }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    // GET request to list user's uploaded files
    if (req.method === 'GET') {
      const url = new URL(req.url)
      const moduleId = url.searchParams.get('moduleId')
      
      let query = supabaseClient
        .from('uploads')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })

      if (moduleId) {
        query = query.eq('module_id', moduleId)
      }

      const { data: files, error } = await query

      if (error) {
        console.error('Database query error:', error)
        return new Response(JSON.stringify({ error: 'Failed to fetch files' }), {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        })
      }

      // Generate signed URLs for each file
      const filesWithUrls = await Promise.all(
        files.map(async (file) => {
          const { data: signedUrlData } = await supabaseClient.storage
            .from('slides')
            .createSignedUrl(file.file_path, 3600)

          // Fix internal kong URL to public URL for local development
          let publicUrl = signedUrlData?.signedUrl
          if (publicUrl && publicUrl.includes('kong:8000')) {
            publicUrl = publicUrl.replace('http://kong:8000', 'http://127.0.0.1:54321')
          }

          return {
            ...file,
            signedUrl: publicUrl
          }
        })
      )

      return new Response(JSON.stringify({ files: filesWithUrls }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })

  } catch (error) {
    console.error('Error in slide_upload function:', error)
    return new Response(JSON.stringify({ error: 'Internal server error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
})