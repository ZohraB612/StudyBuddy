-- StudyBuddy Initial Schema Migration
-- Creates all tables, RLS policies, indexes, and views

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Profiles table (extends auth.users)
CREATE TABLE profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    display_name TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Modules table
CREATE TABLE modules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    subject TEXT,
    description TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Notes table
CREATE TABLE notes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    module_id UUID NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Study sessions table
CREATE TABLE study_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    module_id UUID NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    started_at TIMESTAMPTZ DEFAULT NOW(),
    duration_minutes INTEGER,
    progress_percent INTEGER DEFAULT 0
);

-- Concepts table
CREATE TABLE concepts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    module_id UUID NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    summary TEXT,
    status TEXT DEFAULT 'unknown' CHECK (status IN ('unknown', 'learning', 'understood')),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Concept links table (for concept graph relationships)
CREATE TABLE concept_links (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    module_id UUID NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    parent_id UUID NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
    child_id UUID NOT NULL REFERENCES concepts(id) ON DELETE CASCADE,
    relation TEXT
);

-- Resources table (YouTube videos, web pages)
CREATE TABLE resources (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    module_id UUID REFERENCES modules(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    type TEXT NOT NULL CHECK (type IN ('youtube', 'web')),
    url TEXT NOT NULL,
    title TEXT,
    metadata JSONB,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Explanations table (LLM generated explanations)
CREATE TABLE explanations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    module_id UUID REFERENCES modules(id) ON DELETE SET NULL,
    concept_id UUID REFERENCES concepts(id) ON DELETE SET NULL,
    query TEXT NOT NULL,
    result JSONB NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Confusion events table (track when users are confused)
CREATE TABLE confusion_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    module_id UUID NOT NULL REFERENCES modules(id) ON DELETE CASCADE,
    concept_id UUID REFERENCES concepts(id) ON DELETE SET NULL,
    query TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Create indexes for better performance
CREATE INDEX idx_modules_user_id ON modules(user_id);
CREATE INDEX idx_notes_module_id ON notes(module_id);
CREATE INDEX idx_notes_user_id ON notes(user_id);
CREATE INDEX idx_study_sessions_module_id ON study_sessions(module_id);
CREATE INDEX idx_study_sessions_user_id ON study_sessions(user_id);
CREATE INDEX idx_concepts_module_id ON concepts(module_id);
CREATE INDEX idx_concepts_user_id ON concepts(user_id);
CREATE INDEX idx_concept_links_parent_id ON concept_links(parent_id);
CREATE INDEX idx_concept_links_child_id ON concept_links(child_id);
CREATE INDEX idx_resources_user_id ON resources(user_id);
CREATE INDEX idx_resources_url_user_id ON resources(user_id, url);
CREATE INDEX idx_explanations_user_id ON explanations(user_id);
CREATE INDEX idx_explanations_created_at ON explanations(user_id, created_at DESC);
CREATE INDEX idx_confusion_events_user_id ON confusion_events(user_id);

-- Create unique constraint for resources to prevent duplicates per user
ALTER TABLE resources ADD CONSTRAINT unique_resource_per_user UNIQUE (user_id, url);

-- Create module stats view
CREATE VIEW module_stats AS
SELECT 
    m.id AS module_id,
    m.user_id,
    COUNT(DISTINCT n.id) AS notes_count,
    MAX(GREATEST(n.created_at, ss.started_at)) AS last_studied
FROM modules m
LEFT JOIN notes n ON m.id = n.module_id
LEFT JOIN study_sessions ss ON m.id = ss.module_id
GROUP BY m.id, m.user_id;

-- Function to update module updated_at timestamp
CREATE OR REPLACE FUNCTION update_module_timestamp()
RETURNS TRIGGER AS $$
BEGIN
    UPDATE modules 
    SET updated_at = NOW() 
    WHERE id = COALESCE(NEW.module_id, OLD.module_id);
    RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

-- Triggers to update module timestamp when related data changes
CREATE TRIGGER update_module_on_note_change
    AFTER INSERT OR UPDATE OR DELETE ON notes
    FOR EACH ROW EXECUTE FUNCTION update_module_timestamp();

CREATE TRIGGER update_module_on_concept_change
    AFTER INSERT OR UPDATE OR DELETE ON concepts
    FOR EACH ROW EXECUTE FUNCTION update_module_timestamp();

CREATE TRIGGER update_module_on_session_change
    AFTER INSERT OR UPDATE OR DELETE ON study_sessions
    FOR EACH ROW EXECUTE FUNCTION update_module_timestamp();