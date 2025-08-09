#!/bin/bash

# StudyBuddy Backend Deployment Script
# This script sets up the complete Supabase backend for StudyBuddy

set -e

echo "🚀 Starting StudyBuddy Backend Deployment..."

# Check if Supabase CLI is installed
if [ -f "./supabase_cli" ]; then
    SUPABASE_CMD="./supabase_cli"
    echo "✅ Using local Supabase CLI"
elif command -v supabase &> /dev/null; then
    SUPABASE_CMD="supabase"
    echo "✅ Using system Supabase CLI"
else
    echo "❌ Supabase CLI is not installed. Please install it first:"
    echo "   Visit: https://github.com/supabase/cli#install-the-cli"
    exit 1
fi

# Check if we're in the right directory
if [ ! -f "supabase/config.toml" ]; then
    echo "❌ Please run this script from the project root directory"
    exit 1
fi

echo "📋 Pre-deployment checklist:"
echo "   ✅ Supabase CLI installed"
echo "   ✅ In correct directory"

# Start local Supabase (if not already running)
echo "🔄 Starting Supabase local development..."
$SUPABASE_CMD start

# Run database migrations
echo "🗄️  Running database migrations..."
$SUPABASE_CMD db reset --debug

# Deploy Edge Functions
echo "⚡ Deploying Edge Functions..."
$SUPABASE_CMD functions deploy youtube_search --debug
$SUPABASE_CMD functions deploy web_crawl --debug  
$SUPABASE_CMD functions deploy explain --debug
$SUPABASE_CMD functions deploy concept_graph_generate --debug
$SUPABASE_CMD functions deploy track_confusion --debug

echo "✅ Local deployment complete!"
echo ""
echo "📝 Next steps:"
echo "1. Set up your API keys:"
echo "   echo 'your-youtube-api-key' | $SUPABASE_CMD secrets set YOUTUBE_API_KEY"
echo "   echo 'your-firecrawl-api-key' | $SUPABASE_CMD secrets set FIRECRAWL_API_KEY"
echo "   echo 'your-anthropic-api-key' | $SUPABASE_CMD secrets set ANTHROPIC_API_KEY"
echo ""
echo "2. Get your local credentials:"
echo "   $SUPABASE_CMD status"
echo ""
echo "3. Test the API endpoints:"
echo "   curl -X POST 'http://localhost:54321/functions/v1/youtube_search' \\"
echo "     -H 'Authorization: Bearer [ANON_KEY]' \\"
echo "     -H 'Content-Type: application/json' \\"
echo "     -d '{\"query\": \"test\", \"maxResults\": 5}'"
echo ""
echo "4. For production deployment:"
echo "   a. Create a Supabase project at https://app.supabase.com"
echo "   b. Run: $SUPABASE_CMD link --project-ref YOUR_PROJECT_REF"
echo "   c. Run: $SUPABASE_CMD db push"
echo "   d. Run: $SUPABASE_CMD functions deploy"
echo "   e. Set production API keys using $SUPABASE_CMD secrets set"
echo ""
echo "🎉 StudyBuddy backend is ready for development!"